# IRCTC Train Booking Reminders — Detailed Design Review (v2)

**Scope:** End-to-end architecture across **SPV Alexa** (Web UI + Native Android `AlarmManager` bridge + Floating Overlay + Pinned Notification + 1-Tap Permission Checklist), **`MyAlexaApi`** (`GET/POST/PUT/DELETE /v1/trains`), DynamoDB (`TrainReminders`), and **`TrainReminderSkill`** (`en-IN` Alexa Reminders API ~20-second Echo callouts).  
**Target Devices:** Amazon Echo Plus (`en-IN`) + sideloaded **SPV Alexa** Android APK (tested profile: OnePlus 13 / OxygenOS / ColorOS).  
**Identifiers:** AWS Account ID, Lambda ARNs, API Gateway ID, and Alexa Skill IDs are redacted for safe sharing.  
**Timezone:** All booking-window math, stage timestamps, and UI previews run strictly in **`Asia/Kolkata` (IST)**.  
**Supersedes:** [DETAILED_DESIGN_REVIEW_V1.md](file:///Users/siva/Documents/Programs/AlexaSkils/TrainReminderSkill/DETAILED_DESIGN_REVIEW_V1.md).

---

## Page 1 — Executive Summary, Problem Statement & 3-Layer Architecture

Missing an IRCTC booking window by even two minutes during peak seasons (e.g., Chennai → Tirunelveli festive rushes) turns confirmed tickets into long waitlists. Browser/PWA notifications cannot reliably ring through Android Doze mode or OEM battery killing, and third-party Alexa skills cannot emit arbitrary 20-second unprompted sirens.

**v2** solves both constraints with a **dual-surface, defense-in-depth alert stack**:
- **Phone (Primary — Unmissable & Must-Dismiss):** Native Kotlin `AlarmManager.setAlarmClock()` wake-up + `IMPORTANCE_HIGH` lock-screen ongoing notification + `TYPE_APPLICATION_OVERLAY` top-of-screen floating banner (amber at `T-30m`, red at `T-5m`) + full-screen `AlarmRingActivity` + 1-tap **+ Clock** OS fallback (`ACTION_SET_ALARM`).
- **Echo Plus (Secondary — Room-Level Spoken Callout):** Official **Alexa Reminders API** (`POST /v1/alerts/reminders`, `alexa::alerts:reminders:skill:readwrite`) using ~40–45 word spoken prompts (~18–22 seconds of natural Echo speech).
- **Single Source of Truth:** Shared DynamoDB table `TrainReminders` in `us-east-1` (`householdId = "home"`).

### 3-Layer Architecture

```text
  [SPV Alexa Android APK (app.myalexa.android)]
   ├── WebView UI (MyAlexa/web/preview.html) ──► HTTPS + Bearer JWT ──► MyAlexaHttpApi
   │     ├── Home Card + #tab-trains + #trainSheet                             │
   │     ├── #trainPermCard (4-chip live permission check)                     ▼
   │     └── + Clock / Mark Booked ✓ / Delete                         MyAlexaApi Lambda
   └── Kotlin Bridge (window.SpvAlarm / AlarmBridge.kt)                └── services/trainService.js
         ├── AlarmManager.setAlarmClock() (Exact, wakes Doze)                  │
         ├── BootReceiver (re-arms on ACTION_BOOT_COMPLETED)                   ▼
         ├── BookingNotificationHelper (spv_train_alerts, #4201)     DynamoDB: TrainReminders
         ├── FloatingBannerService (TYPE_APPLICATION_OVERLAY)        (PK: householdId, SK: REM#<id>)
         └── AlarmRingActivity (looping TYPE_ALARM + IRCTC)                    ▲
                                                                               │
  [Echo Plus (en-IN)] ──► TrainReminderSkill Lambda (nodejs22.x) ──────────────┘
   └── Official Alexa Reminders API (alexa::alerts:reminders:skill:readwrite)
       ├── Voice create schedules Echo alerts immediately
       └── SyncRemindersIntent pushes UI-created reminders to Echo
```

### Runtime Stack & Redacted AWS Resources

| Component | Value |
| :--- | :--- |
| Invocation Phrase | `"my train reminder"` (`en-IN`) |
| Shared REST API | `MyAlexaApi` (`nodejs22.x`, `us-east-1`, `arn:aws:lambda:us-east-1:<ACCOUNT_ID>:function:MyAlexaApi`) |
| API Gateway | `MyAlexaHttpApi` (`https://<API_ID>.execute-api.us-east-1.amazonaws.com`, explicit `GET/PUT/POST/DELETE /v1/{proxy+}` JWT routes) |
| Voice Skill Lambda | `TrainReminderSkill` (`nodejs22.x`, `us-east-1`, `arn:aws:lambda:us-east-1:<ACCOUNT_ID>:function:TrainReminderSkill`) |
| DynamoDB Table | `TrainReminders` (`PAY_PER_REQUEST`, PK `householdId` S, SK `sk` S, env `TRAINS_TABLE`) |
| Skill ID | `amzn1.ask.skill.<REDACTED_SKILL_ID>` |
| IAM Role | `OGHindiMasterLambdaRole` (shared across household Lambdas) |
| Android Package | `app.myalexa.android` (`SPV Alexa`, WebView asset host `https://appassets.androidplatform.net/assets/preview.html`) |

---

## Page 2 — IRCTC Booking Window Rules (IST), 3-Stage Cascade & Edge Cases

All booking-date calculations run strictly in **`Asia/Kolkata` (`+05:30`)**, ignoring the phone's local timezone. Date arithmetic uses UTC midnight anchor strings (`new Date(dateStr + "T00:00:00Z")`) plus `setUTCDate(...)` so DST or host timezone can never introduce off-by-one errors.

### Booking Window Rules

| Booking Type | `booking_type` Key | Opening Time (IST) | Exact Formula |
| :--- | :--- | :--- | :--- |
| **Normal (ARP)** | `NORMAL` | **08:00 AM IST** | `travel_date - arp_days` (`DEFAULT_ARP_DAYS = 60`, configurable parameter) |
| **Tatkal — AC** (`1A/2A/3A/3E/CC/EC`) | `TATKAL_AC` | **10:00 AM IST** | `travel_date - 1 + origin_offset_days` |
| **Tatkal — Non-AC** (`SL/2S/FC`) | `TATKAL_NON_AC` | **11:00 AM IST** | `travel_date - 1 + origin_offset_days` |
| **Custom** | `CUSTOM` | Direct | User-provided `booking_datetime_ist` (`YYYY-MM-DDTHH:mm[:ss]+05:30`) |

**Worked Example (`NORMAL`, `arp_days = 60`):**
- Journey Date: **`2027-03-15`** → `addDays("2027-03-15", -60)` → **`2027-01-14T08:00:00+05:30`**
- `day_before_9am`: `2027-01-13T09:00:00+05:30` (or `20:00:00+05:30` if `stage1_mode = "EVENING_8PM"`)
- `minus_30m`: `2027-01-14T07:30:00+05:30`
- `minus_5m`: `2027-01-14T07:55:00+05:30`

### The 3-Stage Reminder Cascade

| Stage Key | Normal (8 AM) | Tatkal AC (10 AM) | Tatkal Non-AC (11 AM) | Android Behavior | Echo Callout |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`day_before_9am`** | Prev day 09:00 *(or 20:00)* | Prev day 09:00 *(or 20:00)* | Prev day 09:00 *(or 20:00)* | Non-ongoing notification only (no ring / no overlay) | ~10s prep heads-up |
| **`minus_30m`** | 07:30 | 09:30 | 10:30 | Ongoing notification + **Amber (`#D97706`)** top banner + `AlarmRingActivity` | ~18s reminder (repeated) |
| **`minus_5m`** | 07:55 | 09:55 | 10:55 | Ongoing notification + **Red (`#DC2626`)** top banner + `AlarmRingActivity` | ~20s urgent callout (repeated) |

### Key Edge Cases Handled
1. **Past-stage skipping:** Every stage checks `isPast = ms <= nowMs`. When true, the stage is stored as `enabled: false, requested_enabled: true, skipped: true` instead of failing validation or firing immediately on save. The UI renders `(past)` on the stage pill.
2. **Tatkal mid-route origin offset (`origin_offset_days: -1`):** Trains departing their originating station the day before a past-midnight boarding date open Tatkal **2 days prior** to the boarding date. Supported in both `trainService.js` and `#trainSheet` (`#trOriginOffset`).
3. **Flexible Stage 1 timing (`stage1_mode`):** Backend (`trainService.js`), voice helper (`trainMath.js`), and `#trainSheet` (`#trStage1Mode`) all support `DAY_BEFORE_9AM` (default) or `EVENING_8PM`.
4. **Multiple bookings on the same day:** Sort keys use unique generated IDs (`REM#rem_<epoch>_<4-char-rand>`), so primary and backup trains for the exact same opening window never collide.
5. **Custom reminders:** Bypass `travel_date` validation and compute `minus_30m` and `minus_5m` relative to the custom timestamp.

---

## Page 3 — Shared Backend (`MyAlexaApi`) & DynamoDB Schema

All REST math lives in [trainService.js](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexaApi/src/services/trainService.js) and is wired in [apiHandler.js](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexaApi/src/apiHandler.js).

### DynamoDB Table: `TrainReminders` (`us-east-1`)
- **Billing:** `PAY_PER_REQUEST`
- **Partition Key:** `householdId` (`String`, `"home"`)
- **Sort Key:** `sk` (`String`, `"REM#<id>"`)

```json
{
  "householdId": "home",
  "sk": "REM#rem_1798290000_abcd",
  "id": "rem_1798290000_abcd",
  "label": "Chennai → Tirunelveli (Pongal)",
  "train_no": "12631",
  "booking_type": "NORMAL",
  "input_mode": "TRAVEL_DATE",
  "travel_date": "2027-03-15",
  "origin_offset_days": 0,
  "stage1_mode": "DAY_BEFORE_9AM",
  "booking_datetime_ist": "2027-01-14T08:00:00+05:30",
  "booking_epoch_ms": 1799893800000,
  "stages": {
    "day_before_9am": {
      "enabled": true,
      "requested_enabled": true,
      "skipped": false,
      "at": "2027-01-13T09:00:00+05:30",
      "epoch_ms": 1799811000000,
      "alexa_alert_token": null
    },
    "minus_30m": {
      "enabled": true,
      "requested_enabled": true,
      "skipped": false,
      "at": "2027-01-14T07:30:00+05:30",
      "epoch_ms": 1799892000000,
      "alexa_alert_token": "<ALEXA_ALERT_TOKEN_OR_NULL>"
    },
    "minus_5m": {
      "enabled": true,
      "requested_enabled": true,
      "skipped": false,
      "at": "2027-01-14T07:55:00+05:30",
      "epoch_ms": 1799893500000,
      "alexa_alert_token": "<ALEXA_ALERT_TOKEN_OR_NULL>"
    }
  },
  "status": "ACTIVE",
  "source": "ui",
  "updated_at": "2026-12-26T13:30:00.000Z"
}
```

### REST API Endpoints (`MyAlexaApi/src/apiHandler.js`)

| Method & Path | Behavior | Auth |
| :--- | :--- | :--- |
| `GET /v1/trains` | Queries `householdId = :hid AND begins_with(sk, "REM#")`. Sorts `ACTIVE` items first, then by `nextTriggerMs()` (earliest enabled future stage, falling back to `booking_epoch_ms`). Returns `{ reminders: [...] }`. | Cognito JWT |
| `POST /v1/trains` | Runs `computeBookingWindow()` + `buildStages()`, generates `rem_<ts>_<rand>`, saves with `status: "ACTIVE"`, `source: "ui"`. Returns created item. | Cognito JWT |
| `PUT /v1/trains/{id}` | Loads existing item (`404` if missing), merges payload, recomputes booking window & stages, preserves untouched `alexa_alert_token`s if passed in `payload.stages`. | Cognito JWT |
| `POST /v1/trains/{id}/booked` | Sets `status: "BOOKED"`, stamps `booked_at`, flips `enabled: false` on all stages so phone sync cancels remaining alarms. | Cognito JWT |
| `DELETE /v1/trains/{id}` | Deletes `REM#<id>` from DynamoDB and returns `{ id, deleted: true }`. | Cognito JWT |

### Backend Review Observations
- **Label & train # sanitization:** `label` truncated to 80 chars, `train_no` truncated to 12 chars.
- **CORS compliance:** API Gateway uses explicit `GET`, `PUT`, `POST`, `DELETE` JWT routes (not `ANY`) so `OPTIONS` preflights always return `204` + CORS headers.
- **Code parity gap (low risk):** `TrainReminderSkill/src/trainMath.js` duplicates the core math of `MyAlexaApi/src/services/trainService.js` because each Lambda deploys as its own standalone zip. Keep `DEFAULT_ARP_DAYS` (`60`) and `buildStages()` in sync across both files whenever rules change.
- **Alexa token cleanup on delete/booked:** Currently `markTrainBooked` and `deleteTrain` update DynamoDB only; any already-scheduled Echo reminder requires either cancelling inside Alexa app or running cleanup from `TrainReminderSkill` (which holds the `apiAccessToken`).

---

## Page 4 — Native Android Reliability & Visibility Stack

All native components live under `MyAlexa/android/app/src/main/java/app/myalexa/android/` and are registered in [AndroidManifest.xml](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/AndroidManifest.xml).

### Layered Defense Architecture

```text
  AlarmManager.setAlarmClock()     ──► Wakes CPU out of Doze; status-bar alarm icon
           │
           ▼
  AlarmReceiver.onReceive()
   ├── 1. BookingNotificationHelper.show()   (Channel: spv_train_alerts, ID: 4201)
   │      IMPORTANCE_HIGH · VISIBILITY_PUBLIC · Ongoing on T-30m / T-5m · "Open IRCTC" action
   ├── 2. FloatingBannerService.show()       (minus_30m / minus_5m, if overlay granted)
   │      TYPE_APPLICATION_OVERLAY · Amber #D97706 (T-30m) / Red #DC2626 (T-5m) · IRCTC + ✕
   └── 3. AlarmRingActivity                  (minus_30m / minus_5m / snooze)
          setShowWhenLocked + setTurnScreenOn · Looping TYPE_ALARM + vibration
          DISMISS (clears banner & notif) · SNOOZE 2 MIN · OPEN IRCTC (clears & launches)
```

### Component Breakdown

| File | Key APIs / Constants | Responsibility |
| :--- | :--- | :--- |
| [AlarmBridge.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/AlarmBridge.kt) | `window.SpvAlarm`, `PREFS_NAME = "spv_alexa_alarms"`, `KEY_ALARMS`, `KEY_SNOOZE_ID = "active_snooze_id"` | Cancels prior `PendingIntent`s (and any active `+2 min` snooze via `cancelSnooze()`), persists JSON, arms future stages via `setAlarmClock()` (falls back to `setAndAllowWhileIdle()` on `SecurityException`). Uses `FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE` on every scheduled and snoozed `PendingIntent`. Exposes permission getters/requesters, `clearActiveAlerts()`, and `addToSystemClock()`. |
| [AlarmReceiver.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/AlarmReceiver.kt) | `BroadcastReceiver` (`exported="false"`) | Orchestrates the 3 alert layers on trigger: notification always; floating banner & full-screen ring on `minus_30m` / `minus_5m` (plus ring on `snooze`). |
| [BookingNotificationHelper.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/BookingNotificationHelper.kt) | `CHANNEL_ID = "spv_train_alerts"`, `NOTIF_ID = 4201`, `FG_NOTIF_ID = 4202` | `IMPORTANCE_HIGH`, `CATEGORY_ALARM`, `VISIBILITY_PUBLIC` lock-screen notification via shared `buildNotification()`. Ongoing (`setOngoing(true)`) for `minus_30m`/`minus_5m`. Includes **Open IRCTC** action (`cris.org.in.prs.ima` or web fallback). `cancelAll()` clears both `4201` and `4202`. |
| [FloatingBannerService.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/FloatingBannerService.kt) | `TYPE_APPLICATION_OVERLAY`, `foregroundServiceType="specialUse"`, dynamic `status_bar_height` | Starts as a foreground service (`ContextCompat.startForegroundService()` + `startForeground(4202, ..., FOREGROUND_SERVICE_TYPE_SPECIAL_USE)` on API 34+) so Android 12–15 never throws `IllegalStateException` from background `AlarmReceiver`. Thin full-width strip pinned below the real status bar height over all apps (**Amber `#D97706`** for `T-30m`, **Red `#DC2626`** for `T-5m`) with **IRCTC** launch and **✕** dismiss buttons (`stopService()` in `hide()`). |
| [AlarmRingActivity.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/AlarmRingActivity.kt) | `USAGE_ALARM`, `isLooping = true`, `VibrationEffect` waveform | Full-screen dark (`#0B0B0C`) lock-screen-bypassing UI. **DISMISS** and **OPEN IRCTC** stop ringtone/vibration and call `FloatingBannerService.hide()` + `BookingNotificationHelper.cancelAll()`. **SNOOZE 2 MIN** schedules a `snooze` alarm via `setAlarmClock()` (+2 min) and stores `KEY_SNOOZE_ID` so `Mark Booked ✓` / `syncAlarms()` cancels it cleanly. |
| [BootReceiver.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/BootReceiver.kt) | `ACTION_BOOT_COMPLETED` | Reads `KEY_ALARMS` from `SharedPreferences` and calls `AlarmBridge.scheduleAll()` after every device reboot. |

### Zero-Code OS Fallback (`+ Clock`)
Tapping **`+ Clock`** on any active card calls `AlarmBridge.addToSystemClock(hour, minute, "IRCTC: <label>")`, firing Android's `AlarmClock.ACTION_SET_ALARM` intent (`EXTRA_SKIP_UI = false`) pre-filled with the `minus_5m` IST time. Because the system Clock app is OEM-whitelisted, this provides independent insurance even if SPV Alexa were ever force-stopped.

### Manifest Permissions
`INTERNET`, `SCHEDULE_EXACT_ALARM`, `USE_EXACT_ALARM`, `WAKE_LOCK`, `VIBRATE`, `RECEIVE_BOOT_COMPLETED`, `POST_NOTIFICATIONS`, `USE_FULL_SCREEN_INTENT`, `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`, `SYSTEM_ALERT_WINDOW`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE`.

### Native Review Hardening (Applied in v2)
- **Android 14+ foreground service compliance:** `FloatingBannerService` declares `android:foregroundServiceType="specialUse"` with `PROPERTY_SPECIAL_USE_FGS_SUBTYPE` in `AndroidManifest.xml`, launches via `ContextCompat.startForegroundService()`, promotes immediately via `startForeground(4202, ..., FOREGROUND_SERVICE_TYPE_SPECIAL_USE)` on API 34+, and stops cleanly via `stopService()`.
- **Dynamic status-bar clearance:** Replaced hardcoded `y = 72` with `resources.getIdentifier("status_bar_height", "dimen", "android")` (fallback `72`) so the floating strip clears the OnePlus 13 status bar/cutout cleanly.
- **Snooze cancellation on `Mark Booked ✓`:** `AlarmRingActivity.scheduleSnooze()` stores `KEY_SNOOZE_ID`, and both `AlarmBridge.clearActiveAlerts()` and `syncAlarms()` call `cancelSnooze(context)` so a snoozed alarm never rings after booking.
- **Android 12+ `PendingIntent` flags:** Every scheduled and snoozed `PendingIntent` uses `PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE`.

---

## Page 5 — Permission Management & OnePlus / OxygenOS Safeguards

Following the clean permission-UX pattern inspected in `bg-video-recorder` (`REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` + runtime `POST_NOTIFICATIONS`), **SPV Alexa** surfaces live system permission state directly inside `#tab-trains` without burying users in settings menus.

### 1-Tap 4-Chip Permission Checklist (`#trainPermCard`)

Rendered by `renderTrainPermissions()` in [preview.html](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/web/preview.html#L2105-L2135):
- **In browser preview (`preview.html`):** Hidden automatically (`!window.SpvAlarm?.getPermissionStatus`).
- **In Android APK:** Calls `window.SpvAlarm.getPermissionStatus()`, which returns JSON `{ exactAlarm, batteryUnrestricted, notifications, overlay }`.
- **Auto-hide when complete:** Once all 4 flags are `true`, `#trainPermCard` sets `display: none` so the screen stays uncluttered.
- **Live auto-refresh:** Listeners on `window.focus` and `document.visibilitychange` (`!document.hidden`) re-query Android immediately when the user returns from system Settings.

| Chip Label | Android Check (`AlarmBridge.kt`) | 1-Tap Intent Triggered | Why It Matters on OxygenOS / OnePlus 13 |
| :--- | :--- | :--- | :--- |
| **`Exact Alarms`** | `AlarmManager.canScheduleExactAlarms()` (API 31+) | `ACTION_REQUEST_SCHEDULE_EXACT_ALARM` (fallback: `ACTION_APPLICATION_DETAILS_SETTINGS`) | Prevents alarms from being batched or shifted minutes late. |
| **`Battery Unrestricted`** | `PowerManager.isIgnoringBatteryOptimizations(pkg)` (API 23+) | `ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` (fallback: `ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS`) | Stops OxygenOS/ColorOS from freezing the app and dropping background receivers. |
| **`Notifications`** | `ContextCompat.checkSelfPermission(POST_NOTIFICATIONS)` (API 33+) | `ActivityCompat.requestPermissions(...)` (`REQ_NOTIFICATIONS = 1001`) | Required to display the `spv_train_alerts` pinned ongoing notification & heads-up alert. |
| **`Top Banner`** | `Settings.canDrawOverlays(context)` (API 23+) | `ACTION_MANAGE_OVERLAY_PERMISSION` | Enables the amber/red floating bar over YouTube, WhatsApp, Chrome, and IRCTC. |

### One-Time Manual OxygenOS Tip
In addition to the 4 in-app permissions, lock the **SPV Alexa** card in **Recents** if ColorOS/OxygenOS ever aggressively kills background processes after reboot.

### Future Option: Closing the Voice → Phone Sync Gap
Right now, **UI-created** reminders arm `AlarmManager` immediately, while **voice-created** reminders (added on Echo when the phone app hasn't been opened) arm on the phone at the next `SPV Alexa` open/refresh. If zero-open sync is ever needed:
- **Option A (Current — Zero extra infra):** Echo Plus reminder serves as the guaranteed room-level alert; opening **SPV Alexa** reconciles `GET /v1/trains` → `syncAlarms()`.
- **Option B (Future upgrade):** Emit a high-priority **FCM data message** from `TrainReminderSkill` (or AWS EventBridge Scheduler) to wake `SPV Alexa` and arm `AlarmManager` silently in the background.

---

## Page 6 — SPV Alexa Web UI & Alexa Voice Skill (`TrainReminderSkill`)

### SPV Alexa Web UI (`MyAlexa/web/preview.html`)
Built with the **Kaapu** design-token system (6 themes + dark/light, SVG icons, bottom sheets, bottom toasts — zero browser `alert`/`confirm`/`prompt`):
- **Home Card (`Household` section):** Displays active count pill (`#hubTrainPill`) and next reminder route + countdown (`#hubTrainSub`).
- **Train Reminders Screen (`#tab-trains`):**
  - Header with **`← Back`** and **`+ Train Reminder`**.
  - Live `#trainPermCard` (auto-hides once all 4 permissions are granted).
  - Card list (`#trainsList`): Active cards first (sorted by soonest stage), `Booked ✓` cards dimmed (`opacity: 0.68`).
  - Stage pills: `Day-1`, `T-30m`, `T-5m`, appending `(past)` when skipped.
  - Actions on active cards: **`Mark Booked ✓`** (calls `POST /v1/trains/{id}/booked`, re-syncs alarms, **calls `clearActiveAlerts()`** to clear any active overlay/notification), **`+ Clock`** (launches OS Clock fallback), **`Delete`**.
- **Create Bottom Sheet (`#trainSheet`):**
  - Mode chips: `Normal (8 AM)` · `Tatkal AC (10 AM)` · `Tatkal Non-AC (11 AM)` · `Custom`.
  - Label/Route + Train # inputs.
  - Journey Date picker (defaults to `+65 days` IST) + `-1 day` Tatkal origin-offset checkbox (`#trOffsetWrap`).
  - Live computed IST preview (`#trPreviewText`), e.g., *"Booking opens 2027-01-14 at 8:00 AM IST (60 days prior)"*.
  - 3 stage checkboxes (all ON by default) plus `#trStage1Mode` dropdown (`Day before · 9 AM` / `Evening before · 8 PM`).
- **Voice Commands & Help (`#tab-help`):** Full `HELP_GUIDE.trains` entry accessible from the Help page and hyperlinks.

### Alexa Voice Skill (`TrainReminderSkill/`)
- **Invocation:** `"my train reminder"` (`en-IN`).
- **Interaction Model ([interactionModel.json](file:///Users/siva/Documents/Programs/AlexaSkils/TrainReminderSkill/alexa/interactionModel.json)):**

| Intent | Slots | Example Utterances |
| :--- | :--- | :--- |
| `SetNormalBookingIntent` | `travelDate` (`AMAZON.DATE`), `route` (`AMAZON.SearchQuery`) | *"set a normal booking for {travelDate} {route}"* |
| `SetTatkalIntent` | `travelDate` (`AMAZON.DATE`), `coachType` (`CoachTypeSlot`: `AC` / `NON_AC`) | *"set tatkal {coachType} for {travelDate}"* |
| `ListBookingsIntent` | — | *"what bookings are coming up"*, *"list reminders"* |
| `CancelBookingIntent` | `route` (`AMAZON.SearchQuery`) | *"cancel the {route} reminder"*, *"delete {route}"* |
| `SyncRemindersIntent` | — | *"sync reminders"*, *"sync to echo"*, *"sync alarms"* |
| Built-ins | — | `HelpIntent`, `StopIntent`, `CancelIntent`, `NavigateHomeIntent`, `FallbackIntent` |

- **`CoachTypeSlot` `en-IN` Synonyms:** `AC` (`a c`, `ac`, `first ac`, `second ac`, `third ac`, `chair car`); `NON_AC` (`sleeper`, `non ac`, `non a c`, `second sitting`).
- **~20-Second Echo Spoken Callout (`buildCalloutText(label, bookingType, stageKey, trainNo)` in [trainMath.js](file:///Users/siva/Documents/Programs/AlexaSkils/TrainReminderSkill/src/trainMath.js), ~50–55 words):**
  > *"Train booking alert! Your `<route>` `<booking type>` [for train number `<train_no>`] opens in 5 minutes. Please open IRCTC, log in now, select your coach and seat preference, and keep your UPI app and master passenger list ready. Repeating: `<route>` [for train number `<train_no>`] `<booking type>` opens in 5 minutes!"*
- **Reminders API Permission:** Requires `alexa::alerts:reminders:skill:readwrite` enabled in Developer Console (**Build → Permissions**) and consented once in the Alexa app.
- **Bidirectional Sync:**
  - *Echo → Phone:* Voice creation writes to `TrainReminders` immediately; phone arms on next open/refresh.
  - *Phone → Echo:* Saving in **SPV Alexa** writes to `TrainReminders` and arms Android immediately; saying `"Alexa, ask my train reminder to sync reminders"` runs `SyncRemindersIntent`, schedules any stage missing `alexa_alert_token`, and persists the tokens back to DynamoDB.

---

## Page 7 — Deployment Runbook & 8-Item Verification Checklist

> **Build Hold Reminder:** Do **not** rebuild the APK or re-upload zips until ready — the latest Android overlay, notification, and permission edits are saved in source and waiting for an explicit build trigger.

### 1. Create DynamoDB Table (`us-east-1`, CloudShell)
```bash
aws dynamodb create-table --table-name TrainReminders \
  --attribute-definitions AttributeName=householdId,AttributeType=S AttributeName=sk,AttributeType=S \
  --key-schema AttributeName=householdId,KeyType=HASH AttributeName=sk,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST --region us-east-1
```

### 2. Deploy Updated `MyAlexaApi` (CloudShell)
Reuse existing `node_modules/` (run `npm install --omit=dev` only if `package.json` changes — never run locally on macOS due to Node v26 `SIGABRT`):
```bash
test -f ~/myalexa_backend.zip || { echo "Upload myalexa_backend.zip first!"; exit 1; }
rm -rf /tmp/myalexafix && mkdir -p /tmp/myalexafix && \
unzip -qo ~/myalexa_api_full.zip -d /tmp/myalexafix && \
rm -rf /tmp/myalexafix/src && \
unzip -qo ~/myalexa_backend.zip -d /tmp/myalexafix && \
rm -f ~/myalexa_api_full_new.zip && \
(cd /tmp/myalexafix && zip -qr ~/myalexa_api_full_new.zip package.json node_modules src) && \
mv ~/myalexa_api_full_new.zip ~/myalexa_api_full.zip && \
aws lambda update-function-code --function-name MyAlexaApi \
  --zip-file fileb://$HOME/myalexa_api_full.zip --region us-east-1 > /dev/null && \
echo "MyAlexaApi updated!"
```

### 3. Create `TrainReminderSkill` Lambda & Alexa Skill (CloudShell + Console)
> **IAM Policy Check:** Verify `OGHindiMasterLambdaRole` grants `dynamodb:GetItem`, `PutItem`, `UpdateItem`, `Query`, and `DeleteItem` on `arn:aws:dynamodb:us-east-1:<ACCOUNT_ID>:table/TrainReminders` before invoking.
```bash
# Bundle node_modules in CloudShell (nodejs22.x)
test -f ~/train_skill.zip || { echo "Upload train_skill.zip first!"; exit 1; }
rm -rf /tmp/trainbuild && mkdir -p /tmp/trainbuild && \
unzip -qo ~/train_skill.zip -d /tmp/trainbuild && \
(cd /tmp/trainbuild && npm install --omit=dev && zip -qr ~/train_skill_full.zip package.json node_modules src) && \
aws lambda create-function --function-name TrainReminderSkill \
  --runtime nodejs22.x \
  --handler src/index.handler \
  --role arn:aws:iam::<ACCOUNT_ID>:role/OGHindiMasterLambdaRole \
  --environment "Variables={TRAINS_TABLE=TrainReminders,HOUSEHOLD_ID=home}" \
  --timeout 15 --memory-size 256 \
  --zip-file fileb://$HOME/train_skill_full.zip --region us-east-1
```
In **Alexa Developer Console (`en-IN`, Custom → Provision your own):**
1. Paste [interactionModel.json](file:///Users/siva/Documents/Programs/AlexaSkils/TrainReminderSkill/alexa/interactionModel.json) into **Build → Interaction Model → JSON Editor** → Save → Build Model.
2. Enable **Reminders** (`alexa::alerts:reminders:skill:readwrite`) under **Build → Permissions**.
3. Set **Build → Endpoint** to the `TrainReminderSkill` Lambda ARN (add Alexa Skills Kit trigger on the Lambda).
4. Grant **Reminders** permission once inside the **Alexa mobile app** for the household account.

### 4. Rebuild SPV Alexa APK (When Ready)
Run [build_apk.sh](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/scripts/build_apk.sh) (uses OpenJDK 21 + Android SDK + Gradle) and sideload `app-debug.apk` onto the phone.

### 5. 8-Item End-to-End Verification Checklist
- [ ] **1. Normal 60-Day ARP Math:** Journey date `2027-03-15` computes `2027-01-14T08:00:00+05:30` with stages `Jan 13 09:00`, `Jan 14 07:30`, `Jan 14 07:55`.
- [ ] **2. Tatkal `-1` Origin Offset:** Enabling *origin day earlier* shifts `TATKAL_AC` (`10 AM`) / `TATKAL_NON_AC` (`11 AM`) back 1 extra day in both live preview and DynamoDB.
- [ ] **3. Past-Stage Skipping:** Creating a booking for tomorrow marks past `Day-1` as `enabled: false, skipped: true` with `(past)` badge and no immediate alarm misfire.
- [ ] **4. 4-Chip Permission Flow:** Fresh install shows `#trainPermCard` with all 4 chips; granting each and returning auto-refreshes via `visibilitychange` and hides `#trainPermCard` when all 4 are granted.
- [ ] **5. Locked-Screen Full Alert Test:** Create a `CUSTOM` reminder 32 min out (or `T-5m` test window 2 min out) with screen locked on OnePlus 13 — confirm pinned ongoing notification (`spv_train_alerts`), floating amber/red top banner clearing the status bar dynamically (`status_bar_height`), looping `AlarmRingActivity`, **Snooze 2 min**, **Dismiss** (clears banner + notif), and **Open IRCTC**.
- [ ] **6. `+ Clock` Fallback & Reboot Persistence:** Tap **`+ Clock`** to confirm pre-filled `ACTION_SET_ALARM` time matches `minus_5m` IST; reboot phone and confirm `BootReceiver` re-arms upcoming alarms.
- [ ] **7. Mark Booked Cleanup:** While a banner/notification is active, tap **`Mark Booked ✓`** — confirm DynamoDB flips to `BOOKED`, `syncAlarms()` cancels remaining stages, and `clearActiveAlerts()` removes the overlay and notification immediately.
- [ ] **8. Echo ~20s Callout & Sync:** Create a booking via `"Alexa, ask my train reminder..."` and also say `"sync reminders"` for a UI-created booking — confirm `alexa_alert_token` is populated in DynamoDB, time the Echo announcement (~18–22 seconds), and remember to clear orphaned Echo alerts in the Alexa app after marking booked/deleting in UI.
