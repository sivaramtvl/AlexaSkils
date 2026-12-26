# Household Reminders (`GenericReminderSkill`) — Detailed Design Review (v1)

**Scope:** Standalone, domain-agnostic household reminder system covering **SPV Alexa** (Web UI + isolated native Android `AlarmManager` / Overlay / Notification / Dual-Snooze stack), **`MyAlexaApi`** (`GET/POST/PUT/DELETE /v1/reminders` + `/done`), DynamoDB (`HouseholdReminders`), and **`GenericReminderSkill`** (`en-IN` Alexa Reminders API ~18–22s Echo callouts).  
**Target Devices:** Amazon Echo Plus (`en-IN`) + sideloaded **SPV Alexa** Android APK (OnePlus 13 / OxygenOS).  
**Identifiers:** AWS Account ID, Lambda ARNs, API Gateway ID, and Alexa Skill IDs are redacted for safe sharing.  
**Timezone:** All schedules, stage timestamps, recurrence rollovers, and UI previews run strictly in **`Asia/Kolkata` (IST, `+05:30`)**.

---

## Page 1 — Executive Summary, Isolation Boundary & 3-Layer Architecture

Real household obligations follow irregular, multi-month cycles that standard phone alarms handle poorly:
- **EB Bill:** bi-monthly (`EVEN_MONTHS` or `ODD_MONTHS`)
- **Municipal / Property Tax:** semi-annual (`CUSTOM_MONTHS`: e.g., `Apr & Oct`)
- **School Fees:** 3 times a year (`CUSTOM_MONTHS`: e.g., `Jan / Jun / Oct`)
- **Insurance Renewals:** annual or custom months (e.g., `Jan & Nov`)
- **Critical Deadlines & Errands:** one-time multi-stage alerts with optional must-dismiss alarm and Echo callout

**Household Reminders** delivers all of these **strictly isolated** from the frozen **IRCTC Train Booking Reminders** feature so neither system can ever overwrite the other's data, alarms, notifications, banners, or snoozes.

### Strict Separation Boundary (vs. Frozen Train Reminders)

| Layer | Shared Infrastructure | Train Reminders (Frozen) | Household Reminders (New & Isolated) |
| :--- | :--- | :--- | :--- |
| **Auth & Gateway** | Cognito (`MyAlexaUsers`), `MyAlexaHttpApi` | `/v1/trains` | `/v1/reminders` |
| **DynamoDB** | `us-east-1`, `householdId = "home"` | `TrainReminders` | `HouseholdReminders` (`PK: householdId`, `SK: REM#<id>`) |
| **Notification Channel** | `IMPORTANCE_HIGH`, `VISIBILITY_PUBLIC` | `spv_train_alerts` | `spv_generic_alerts` (*Household Reminders*) |
| **Notification IDs** | — | `4201` (alert), `4202` (FGS) | `4301` (alert), `4302` (FGS) |
| **`SharedPreferences`** | `spv_alexa_alarms` | `scheduled_alarms_json`, `active_snooze_id` | `scheduled_generic_alarms_json`, `active_generic_snooze_id` |
| **`PendingIntent` Codes** | `FLAG_UPDATE_CURRENT \| FLAG_IMMUTABLE` | Hash-based (trains) | `20010–29999` (`genericRequestCode()`), actions reserved `20001–20004` |
| **Alexa Skill** | `OGHindiMasterLambdaRole`, Reminders API | `TrainReminderSkill` (`"my train reminder"`) | `GenericReminderSkill` (`"my household reminder"`) |
| **Web UI (`preview.html`)** | Kaapu tokens, 4-chip permission UX | `#tab-trains`, `#trainSheet` | `#tab-reminders`, `#reminderSheet` |

### 3-Layer Architecture

```text
  [SPV Alexa Android APK (app.myalexa.android)]
   ├── WebView UI (MyAlexa/web/preview.html) ──► HTTPS + Bearer JWT ──► MyAlexaHttpApi
   │     ├── Home Card + #tab-reminders + #reminderSheet                       │
   │     ├── #remPermCard (reuses 4-chip live permission check)                ▼
   │     └── Month Presets + Multi-Channel Checkboxes + Snooze Interval  MyAlexaApi Lambda
   └── Kotlin Bridge (window.SpvAlarm / AlarmBridge.kt)                  └── services/reminderService.js
         ├── syncGenericAlarms() / clearGenericAlerts()                        │
         ├── GenericAlarmReceiver (ACTION_SNOOZE_GENERIC)                      ▼
         ├── GenericNotificationHelper (spv_generic_alerts, #4301)   DynamoDB: HouseholdReminders
         ├── GenericBannerService (specialUse FGS, #4302)            (PK: householdId, SK: REM#<id>)
         └── GenericAlarmRingActivity (dual snooze buttons)                    ▲
                                                                               │
  [Echo Plus (en-IN)] ──► GenericReminderSkill Lambda (nodejs22.x) ────────────┘
   └── Official Alexa Reminders API (alexa::alerts:reminders:skill:readwrite)
       ├── SetReminderIntent schedules Echo alert immediately
       └── SyncRemindersIntent pushes UI-created Echo stages to Echo Plus
```

### Runtime Stack & Redacted AWS Resources

| Component | Value |
| :--- | :--- |
| Invocation Phrase | `"my household reminder"` (`en-IN`) |
| Shared REST API | `MyAlexaApi` (`nodejs22.x`, `us-east-1`, `arn:aws:lambda:us-east-1:<ACCOUNT_ID>:function:MyAlexaApi`) |
| API Gateway | `MyAlexaHttpApi` (`https://<API_ID>.execute-api.us-east-1.amazonaws.com`, explicit `GET/PUT/POST/DELETE /v1/{proxy+}` JWT routes) |
| Voice Skill Lambda | `GenericReminderSkill` (`nodejs22.x`, `us-east-1`, `arn:aws:lambda:us-east-1:<ACCOUNT_ID>:function:GenericReminderSkill`) |
| DynamoDB Table | `HouseholdReminders` (`PAY_PER_REQUEST`, PK `householdId` S, SK `sk` S, env `REMINDERS_TABLE`) |
| Skill ID | `amzn1.ask.skill.<REDACTED_SKILL_ID>` |
| IAM Role | `OGHindiMasterLambdaRole` (shared; requires `HouseholdReminders` table ARN policy) |

---

## Page 2 — Category Templates, Multi-Select Alert Channels & Recurrence Engine

### 1. Category Default Check Matrix

Selecting a category chip in `#reminderSheet` pre-fills smart defaults for **repeat schedule** and **alert channels**, while allowing the user to freely check or uncheck any combination before saving:

| Category | Default Repeat | Notification | Persistent Banner | Must-Dismiss Alarm | Echo Plus Callout | Generated Stages |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **`BILL`** | `MONTHLY` | ✓ | ✓ | — | — | `day_before_9am` (gentle `notif` only) → `due_day_10am` (user channels) |
| **`DEADLINE`** | `NONE` | ✓ | ✓ | ✓ | ✓ | `minus_30m` (no alarm yet) → `minus_5m` (full user channels) |
| **`ERRAND`** | `NONE` | ✓ | — | — | — | `minus_15m` (user channels) |
| **`CUSTOM`** | `NONE` | ✓ | — | — | — | `at_time` (user channels) |

### 2. Multi-Select Alert Channels (`channels`)
- Every reminder stores `{ notif, banner, alarm }` plus `echo_callout` (`true`/`false`).
- `sanitizeChannels()` enforces a safety floor: if a user unchecks all three local channels (`notif`, `banner`, `alarm`), it forces `notif: true` so a reminder can never be saved completely silent.
- `deliveryFromChannels()` derives backward-compatible `delivery` (`FULL_ALARM` / `BANNER` / `NOTIF`) and accent color (`#DC2626` red for alarm, `#D97706` amber for banner, `#10B981` emerald for notification).
- **Stage escalation:** `BILL`'s day-before prep stays gentle (`notif` only); `DEADLINE`'s `T-30m` warning omits ringing alarm so only `T-5m` rings persistently.

### 3. Month-Based Recurrence Engine (`advanceDateIst`)

Both [reminderService.js](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexaApi/src/services/reminderService.js) and [reminderMath.js](file:///Users/siva/Documents/Programs/AlexaSkils/GenericReminderSkill/src/reminderMath.js) share identical IST recurrence math (`UTC`-anchored date parts + `anchor_day` clamping):

| `repeat` Value | Schedule | Example Use Case | Rollover Rule |
| :--- | :--- | :--- | :--- |
| `NONE` | One-time | Call plumber, parcel pickup | `markReminderDone()` sets `status: "DONE"`, disables stages |
| `DAILY` | Every day | Medicine, daily check | `addDays(date, 1)` |
| `WEEKLY` | Every 7 days | Weekly chores | `addDays(date, 7)` |
| `MONTHLY` | All Months (`1..12`) | Maintenance, rent, broadband | Next month; clamps day `29/30/31` to last valid day |
| `EVEN_MONTHS` | `[2, 4, 6, 8, 10, 12]` | Bi-monthly EB bill (even cycle) | `Dec 15, 2026 → Feb 15, 2027` |
| `ODD_MONTHS` | `[1, 3, 5, 7, 9, 11]` | Bi-monthly EB bill (odd cycle) | `Jan 31, 2027 → Mar 31, 2027` |
| `CUSTOM_MONTHS` | Sorted unique subset of `1..12` | Municipal (`[4, 10]`), School (`[1, 6, 10]`), Insurance (`[1, 11]`) | Next month `> current` in year, else wraps to `months[0]` in `year + 1` |

**Anchor-Day Clamping (End-of-Month Edge Case):**  
- `2027-01-31` (`MONTHLY`, `anchor_day: 31`) → **`2027-02-28`** → **`2027-03-31`** (restores day `31`).  
- `2028-01-31` (`MONTHLY`, leap year) → **`2028-02-29`** → **`2028-03-31`**.  
- `2026-11-10` (`CUSTOM_MONTHS`, `[1, 11]`) → **`2027-01-10`** (clean year-wrap).

**Empty `CUSTOM_MONTHS` Guard:** `sanitizeRepeatMonths()` falls back to `[fallbackMonth]` (the target date's month) whenever `CUSTOM_MONTHS` arrives empty, ensuring `advanceDateIst()` always has a valid month list and never stalls.

**Past-Stage Skipping:** Any stage with `epoch_ms <= nowMs` is saved as `enabled: false, requested_enabled: true, skipped: true` and badged `(past)` in the UI instead of misfiring immediately.

---

## Page 3 — Shared Backend (`MyAlexaApi`) & DynamoDB Schema

Implementation: [reminderService.js](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexaApi/src/services/reminderService.js), wired in [apiHandler.js](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexaApi/src/apiHandler.js), tested in [reminderService.test.js](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexaApi/test/reminderService.test.js).

### DynamoDB Table: `HouseholdReminders` (`us-east-1`)
- **Billing:** `PAY_PER_REQUEST`
- **Partition Key:** `householdId` (`String`, `"home"`)
- **Sort Key:** `sk` (`String`, `"REM#<id>"`)

```json
{
  "householdId": "home",
  "sk": "REM#hrem_1798290000_ab12",
  "id": "hrem_1798290000_ab12",
  "category": "BILL",
  "title": "TNEB Electricity Bill",
  "notes": "Consumer #09-123-456",
  "target_datetime_ist": "2027-02-15T10:00:00+05:30",
  "target_epoch_ms": 1802665800000,
  "anchor_day": 15,
  "repeat": "EVEN_MONTHS",
  "repeat_months": [2, 4, 6, 8, 10, 12],
  "snooze_minutes": 60,
  "channels": { "notif": true, "banner": true, "alarm": false },
  "priority": "PERSISTENT",
  "echo_callout": false,
  "action": null, // reserved for future app/URL CTA use (v1 uses Dual-Snooze)
  "stages": [
    {
      "key": "day_before_9am",
      "label": "Due tomorrow (9:00 AM)",
      "at": "2027-02-14T09:00:00+05:30",
      "epoch_ms": 1802575800000,
      "channels": { "notif": true, "banner": false, "alarm": false },
      "delivery": "NOTIF",
      "color": "#10B981",
      "echo_callout": false,
      "echo_text": "",
      "alexa_alert_token": null,
      "enabled": true,
      "requested_enabled": true,
      "skipped": false
    },
    {
      "key": "due_day_10am",
      "label": "Due today (10:00 AM)",
      "at": "2027-02-15T10:00:00+05:30",
      "epoch_ms": 1802665800000,
      "channels": { "notif": true, "banner": true, "alarm": false },
      "delivery": "BANNER",
      "color": "#D97706",
      "echo_callout": false,
      "echo_text": "",
      "alexa_alert_token": null,
      "enabled": true,
      "requested_enabled": true,
      "skipped": false
    }
  ],
  "status": "ACTIVE",
  "source": "ui",
  "updated_at": "2026-12-26T14:15:00.000Z"
}
```

### REST API Endpoints (`MyAlexaApi/src/apiHandler.js`)

| Method & Path | Behavior | Auth |
| :--- | :--- | :--- |
| `GET /v1/reminders` | Queries `householdId = :hid AND begins_with(sk, "REM#")`. Sorts `ACTIVE` first, then by soonest enabled future trigger. Returns `{ reminders: [...] }`. | Cognito JWT |
| `POST /v1/reminders` | Validates title & IST date, sanitizes `channels`, `repeat_months`, and `snooze_minutes` (`5..10080`, default `60`), builds `stages[]`, skips past stages, writes to DynamoDB (`201`). | Cognito JWT |
| `PUT /v1/reminders/{id}` | Updates fields/stages (`404` if missing), recomputes `stages[]` while **preserving `alexa_alert_token`** on matching untouched stage keys. | Cognito JWT |
| `POST /v1/reminders/{id}/done` | If `repeat === "NONE"`, marks `status: "DONE"` and disables all stages. If recurring, advances `target_datetime_ist` forward until `> nowMs` (guard: `400` steps so even ignored `DAILY` reminders jump cleanly past `nowMs`), preserves `anchor_day`, `repeat_months`, and `snooze_minutes`, and rebuilds fresh stages. | Cognito JWT |
| `DELETE /v1/reminders/{id}` | Deletes `REM#<id>` and returns `{ id, deleted: true }`. | Cognito JWT |

### Unit Test Suite ([reminderService.test.js](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexaApi/test/reminderService.test.js))
Covers: non-leap `Jan 31 → Feb 28 → Mar 31`, leap `2028-01-31 → Feb 29 → Mar 31`, past-stage skipping, `updateReminder()` token preservation, recurring rollover vs. one-off `DONE`, `EVEN_MONTHS` (`Dec → Feb`), `ODD_MONTHS` (`Jan 31 → Mar 31`), `CUSTOM_MONTHS` (`[1, 11]` year-wrap & `[1, 6, 10]` school-fee cycle). *(Run via `node --test` in CloudShell — local macOS Node v26 hits `SIGABRT`.)*

---

## Page 4 — Isolated Native Android Alert & Dual-Snooze Stack

All Household Reminder native components live alongside (never overwriting) Train Reminders under `MyAlexa/android/app/src/main/java/app/myalexa/android/`.

### Dual-Snooze Design (No URL / App CTA Needed)
Every alert surface offers **two direct Snooze controls** (omitting the duplicate 1-day option if the user already configured `1 day` as their primary snooze):
1. **Primary Snooze:** Configured interval (`snooze_minutes`: `15m` / `1h` default / `4h` / `1d`), formatted as **`Snooze 1 hr`** (notification), **`+1h`** (floating banner), **`SNOOZE 1 HR`** (full-screen ring).
2. **Secondary Snooze:** **`Snooze 1 day`** / **`+1d`** / **`SNOOZE 1 DAY`** (`1440` min).

### Android Component Breakdown

| File | Isolated Identifiers & APIs | Responsibility |
| :--- | :--- | :--- |
| [AlarmBridge.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/AlarmBridge.kt) | `syncGenericAlarms()`, `clearGenericAlerts()`, `KEY_GENERIC_ALARMS`, `KEY_GENERIC_SNOOZE_ID`, `genericRequestCode()` (`20010–29999`), `scheduleGenericSnooze()` | Cancels prior generic `PendingIntent`s + active generic snooze, persists JSON, arms future stages via `setAlarmClock()` (fallback `setAndAllowWhileIdle()`), passes `useNotif`/`useBanner`/`useAlarm`/`snoozeMinutes`. |
| [GenericAlarmReceiver.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/GenericAlarmReceiver.kt) | `ACTION_SNOOZE_GENERIC` (`app.myalexa.android.SNOOZE_GENERIC`) | Intercepts notification snooze broadcasts (schedules snooze + clears banner/notif). On normal trigger, independently launches notification (`useNotif`), banner (`useBanner`), and ring (`useAlarm`). `SNOOZE` triggers intentionally escalate to notification + full-screen ring so a snoozed bill or errand isn't missed on follow-up. |
| [GenericNotificationHelper.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/GenericNotificationHelper.kt) | `CHANNEL_ID = "spv_generic_alerts"`, `NOTIF_ID = 4301`, `FG_NOTIF_ID = 4302`, actions `20003`/`20004` | `IMPORTANCE_HIGH`, `CATEGORY_REMINDER`, `VISIBILITY_PUBLIC`. Ongoing when banner or alarm is active. Two broadcast snooze actions (**`Snooze <label>`** + **`Snooze 1 day`**). |
| [GenericBannerService.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/GenericBannerService.kt) | `foregroundServiceType="specialUse"`, `PROPERTY_SPECIAL_USE_FGS_SUBTYPE`, dynamic `status_bar_height` | Starts via `ContextCompat.startForegroundService()` and calls `startForeground(4302, ..., FOREGROUND_SERVICE_TYPE_SPECIAL_USE)` on API 34+. Shows colored strip with **`+<short>`**, **`+1d`**, and **`✕`**. Stops cleanly via `stopService()` in `hide()`. |
| [GenericAlarmRingActivity.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/GenericAlarmRingActivity.kt) | `USAGE_ALARM`, `isLooping = true`, `VibrationEffect` waveform | Full-screen lock-screen-bypassing ring UI. **`DISMISS`** cancels generic snooze + banner + notif. **`SNOOZE <CONFIGURED>`** and **`SNOOZE 1 DAY`** call `AlarmBridge.scheduleGenericSnooze()` and clear active UI. |
| [BootReceiver.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/BootReceiver.kt) | `ACTION_BOOT_COMPLETED` | Re-arms **both** `KEY_ALARMS` (trains) and `KEY_GENERIC_ALARMS` (household reminders) after reboot. |

### Companion Update to Train Reminders (Last-Ring Snooze)
In [AlarmRingActivity.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/AlarmRingActivity.kt) (Train Reminders only), the final ring (`stage == "minus_5m"` or `"snooze"`) now displays **`SNOOZE 5 MIN`** and snoozes for **`+5 min`** (earlier stages keep **`+2 min`**). No other Train Reminder behavior changed.

### Android 12–15 Safety Confirmation
- **All 10 `PendingIntent` call sites** across both features carry `PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE`.
- Both overlay services (`FloatingBannerService` and `GenericBannerService`) declare `foregroundServiceType="specialUse"` + non-empty `PROPERTY_SPECIAL_USE_FGS_SUBTYPE` in [AndroidManifest.xml](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/AndroidManifest.xml).

---

## Page 5 — Permission UX, Coexistence Guarantees & Known Tradeoffs

### Shared 4-Chip Live Permission Checklist (`#remPermCard`)
Reuses the exact `window.SpvAlarm.getPermissionStatus()` contract built for Train Reminders (inspired by `bg-video-recorder`):
- **`Exact Alarms`** (`canScheduleExactAlarms()` → `ACTION_REQUEST_SCHEDULE_EXACT_ALARM`)
- **`Battery Unrestricted`** (`isIgnoringBatteryOptimizations()` → `ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`)
- **`Notifications`** (`POST_NOTIFICATIONS` runtime prompt)
- **`Top Banner`** (`Settings.canDrawOverlays()` → `ACTION_MANAGE_OVERLAY_PERMISSION`)
- Automatically refreshes on `window.focus` / `visibilitychange` and **auto-hides once all 4 permissions are granted** (also hidden in browser preview).

### Coexistence Matrix (Active Train + Active Household Reminder Simultaneously)

| Scenario | Train Reminder State | Household Reminder State | Result |
| :--- | :--- | :--- | :--- |
| Both fire near the same minute | `NOTIF_ID 4201`, `FG 4202`, `FloatingBannerService` | `NOTIF_ID 4301`, `FG 4302`, `GenericBannerService` | Both render independently; neither replaces the other. |
| User taps **Mark Done ✓** on EB Bill | `scheduled_alarms_json` & `active_snooze_id` untouched | Calls `clearGenericAlerts()` + `cancelGenericSnooze()` | Active IRCTC booking banner & alarm stay armed. |
| User taps **Mark Booked ✓** on Train | Calls `clearActiveAlerts()` + `cancelSnooze()` | `scheduled_generic_alarms_json` & `active_generic_snooze_id` untouched | Pending EB bill / school fee reminders stay armed. |
| User snoozes EB Bill (+1 hr) | Unaffected | Saved to `active_generic_snooze_id` (`20010–29999`) | Zero `PendingIntent` collision. |
| Phone reboots | `BootReceiver` re-arms `KEY_ALARMS` | `BootReceiver` re-arms `KEY_GENERIC_ALARMS` | Both queues restore cleanly. |

### Known Accepted Tradeoffs (v1)
1. **Voice → Phone Sync Gap:** Reminders created via `"my household reminder"` on Echo write to DynamoDB immediately; phone `AlarmManager` arms on the next **SPV Alexa** open/refresh (Echo acts as the immediate room-level alert in the meantime).
2. **Orphaned Echo Alert Tokens on UI Delete / Done:** Because `MyAlexaApi` does not hold Alexa's short-lived `apiAccessToken`, marking a reminder `DONE` or deleting it in the UI immediately clears phone alarms/banners/snoozes, while any already-scheduled Echo reminder must be cleared in the Alexa app (or via voice).
3. **`reminderMath.js` Parity:** Because `GenericReminderSkill` deploys as a standalone Lambda zip, keep `advanceDateIst()` and `sanitizeRepeatMonths()` in sync with `MyAlexaApi/src/services/reminderService.js`.
4. **Banner Vertical Stacking:** If a Train banner and a Household banner ever display simultaneously, both anchor at `y = status_bar_height`; tapping `✕` on the top strip reveals the second cleanly.

---

## Page 6 — SPV Alexa Web UI & Alexa Voice Skill (`GenericReminderSkill`)

### SPV Alexa Web UI ([preview.html](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/web/preview.html))
- **Home Card (`Household` section):** Positioned directly under **Train Reminders**, displaying `#hubRemPill` (active count) and `#hubRemSub` (soonest reminder title + live countdown).
- **Household Reminders Screen (`#tab-reminders`):**
  - `← Back` + `+ Reminder` header
  - Live `#remPermCard` (auto-hides when all 4 granted)
  - `#remindersList`: active cards first (sorted by soonest stage), `Done ✓` cards dimmed (`opacity: 0.68`).
  - Card badges show category, repeat label (`Even Months`, `Odd Months`, `Jan, Jun, Oct`, `All Months`), IST due timestamp, notes, and per-stage multi-channel tags (`Notif + Banner + Alarm + Echo`, `(past)` if skipped).
  - Actions on active cards: **`Mark Done ✓`** (calls `POST /v1/reminders/{id}/done`, re-syncs generic alarms, calls `clearGenericAlerts()`, shows rolled-forward date toast for recurring reminders), **`+ Clock`** (OS `ACTION_SET_ALARM` fallback), and **`Delete`**.
- **Create Bottom Sheet (`#reminderSheet`):**
  - Category chips: `Bill` · `Deadline` · `Errand` · `Custom`
  - Title + Notes inputs + IST `datetime-local` picker
  - `#remRepeat` dropdown: `One-time`, `Daily`, `Weekly`, `All Months (Monthly)`, `Even Months (EB: Feb/Apr/Jun...)`, `Odd Months (EB: Jan/Mar/May...)`, `Custom Months (Insurance, School, Tax...)`
  - `#remCustomMonthsWrap` (visible only for `CUSTOM_MONTHS`): presets **`6m: Apr & Oct`**, **`School: Jan/Jun/Oct`**, **`Jan & Nov`**, **`Annual`**, plus a **12-month toggle grid (`Jan`–`Dec`)**
  - Multi-select **Alert Channels** checkboxes: `#remChNotif`, `#remChBanner`, `#remChAlarm`, `#remEcho`
  - **`#remSnoozeMins`** selector: `15 mins`, `1 hour` (default), `4 hours`, `1 day`
- **Help Entry:** `HELP_GUIDE.reminders` wired into `#tab-help`.

### Alexa Voice Skill (`GenericReminderSkill/`)
- **Invocation:** `"my household reminder"` (`en-IN`).
- **Interaction Model ([interactionModel.json](file:///Users/siva/Documents/Programs/AlexaSkils/GenericReminderSkill/alexa/interactionModel.json)):**

| Intent | Slots | Example Utterances |
| :--- | :--- | :--- |
| `SetReminderIntent` | `title` (`AMAZON.SearchQuery`), `date` (`AMAZON.DATE`), `time` (`AMAZON.TIME`) | *"remind me to {title} on {date} at {time}"* |
| `ListRemindersIntent` | — | *"what reminders are coming up"*, *"list reminders"* |
| `CompleteReminderIntent` | `title` (`AMAZON.SearchQuery`) | *"mark {title} done"*, *"complete {title}"* |
| `DeleteReminderIntent` | `title` (`AMAZON.SearchQuery`) | *"delete {title}"*, *"remove reminder for {title}"* |
| `SyncRemindersIntent` | — | *"sync reminders"*, *"sync to echo"* |
| Built-ins | — | `HelpIntent`, `StopIntent`, `CancelIntent`, `NavigateHomeIntent`, `FallbackIntent` |

- **~14–19s Echo Callout (`buildEchoCallout` in [reminderMath.js](file:///Users/siva/Documents/Programs/AlexaSkils/GenericReminderSkill/src/reminderMath.js), ~30–40 words depending on title length):**
  > *"Household `<category>`! Your reminder for `<title>` is coming up: `<stageLabel>`. Please check the details in SPV Alexa and take care of it on time. Repeating: `<title>`, `<stageLabel>`. Please do not miss this reminder!"*
- **Permissions:** Requires `alexa::alerts:reminders:skill:readwrite` enabled under **Build → Permissions** and consented once in the Alexa app.
- **Bidirectional Sync:** Voice-created reminders schedule Echo alerts immediately. UI-created reminders with `echo_callout: true` sync to Echo whenever the user says `"Alexa, ask my household reminder to sync reminders"` (persisting `alexa_alert_token` back to `HouseholdReminders`).

---

## Page 7 — CloudShell Deployment Runbook & 8-Item Verification Checklist

> **Build Hold Reminder:** No APK or deployment zips have been rebuilt yet — run the steps below once ready to lift the hold.

### 1. Create DynamoDB Table (`us-east-1`, CloudShell)
```bash
aws dynamodb create-table --table-name HouseholdReminders \
  --attribute-definitions AttributeName=householdId,AttributeType=S AttributeName=sk,AttributeType=S \
  --key-schema AttributeName=householdId,KeyType=HASH AttributeName=sk,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST --region us-east-1
```

### 2. IAM Policy Check (`OGHindiMasterLambdaRole`)
Confirm the role grants `dynamodb:GetItem`, `PutItem`, `UpdateItem`, `Query`, and `DeleteItem` on:
- `arn:aws:dynamodb:us-east-1:<ACCOUNT_ID>:table/HouseholdReminders`
*(and `TrainReminders` if not already added).*

### 3. Deploy Updated `MyAlexaApi` & Run Unit Tests (CloudShell)
```bash
# Run unit tests in CloudShell (macOS local Node v26 crashes with SIGABRT)
node --test test/reminderService.test.js

# Update Lambda reusing node_modules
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

### 4. Create `GenericReminderSkill` Lambda & Alexa Skill (CloudShell + Console)
```bash
rm -rf /tmp/genrem && mkdir -p /tmp/genrem && \
unzip -qo ~/generic_reminder_skill.zip -d /tmp/genrem && \
(cd /tmp/genrem && npm install --omit=dev && zip -qr ~/generic_reminder_skill_full.zip package.json node_modules src) && \
aws lambda create-function --function-name GenericReminderSkill \
  --runtime nodejs22.x \
  --handler src/index.handler \
  --role arn:aws:iam::<ACCOUNT_ID>:role/OGHindiMasterLambdaRole \
  --environment "Variables={REMINDERS_TABLE=HouseholdReminders,HOUSEHOLD_ID=home}" \
  --timeout 15 --memory-size 256 \
  --zip-file fileb://$HOME/generic_reminder_skill_full.zip --region us-east-1
```
In **Alexa Developer Console (`en-IN`, Custom → Provision your own):**
1. Upload [interactionModel.json](file:///Users/siva/Documents/Programs/AlexaSkils/GenericReminderSkill/alexa/interactionModel.json) → Save → Build Model.
2. Enable **Reminders** (`alexa::alerts:reminders:skill:readwrite`) under **Build → Permissions**.
3. Set endpoint to `GenericReminderSkill` Lambda ARN (add Alexa Skills Kit trigger on Lambda).
4. Grant Reminders permission once inside the **Alexa mobile app**.

### 5. Rebuild & Sideload SPV Alexa APK (When Ready)
Run [build_apk.sh](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/scripts/build_apk.sh) (uses OpenJDK 21 + Android SDK + Gradle) and sideload `app-debug.apk` onto the phone.

### 6. 8-Item End-to-End & Coexistence Checklist
- [ ] **1. Unit Tests Pass in CloudShell:** `node --test test/reminderService.test.js` passes all 6 `test()` blocks covering 8 scenarios (`Jan 31` non-leap/leap, past stages, token preservation, recurring vs one-off `DONE`, `EVEN_MONTHS`, `ODD_MONTHS`, `CUSTOM_MONTHS` `[1, 11]` & `[1, 6, 10]`).
- [ ] **2. Category Default Checkboxes:** Switching `Bill` → `Deadline` → `Errand` → `Custom` updates repeat (`MONTHLY`/`NONE`) and all 4 channel checkboxes accurately.
- [ ] **3. Month-Based Rollover:** Create an `EVEN_MONTHS` EB bill (`Dec 15`) and a `CUSTOM_MONTHS` (`Jan, Jun, Oct`) school fee; tap **`Mark Done ✓`** and confirm target rolls cleanly to `Feb 15` / next term month.
- [ ] **4. Multi-Channel Alert Delivery (Screen Locked):** Create a `CUSTOM` reminder 2 min out with `Notif + Banner + Alarm` checked — verify ongoing notification (`4301`), floating top banner clearing `status_bar_height` (`4302`), and full-screen ringing UI.
- [ ] **5. Dual Snooze Actions:** Test **`Snooze 1 hr`** / **`+1h`** and **`Snooze 1 day`** / **`+1d`** from notification, banner, and ring UI; verify `active_generic_snooze_id` cancels cleanly when tapping **`Mark Done ✓`** within the snooze window.
- [ ] **6. Train Reminder Last-Ring Snooze:** Confirm Train Reminder's `minus_5m` ring shows **`SNOOZE 5 MIN`** and snoozes `+5 min`.
- [ ] **7. Train ↔ Household Coexistence:** Trigger a Train reminder and a Household reminder near the same window; confirm dismissing or completing one leaves the other's notification, banner, and pending alarm untouched — and verify reboot persistence restores both.
- [ ] **8. Echo Callout & Sync:** Create a reminder via `"Alexa, ask my household reminder..."` and run `"sync reminders"` for a UI reminder with Echo enabled; confirm `alexa_alert_token` is persisted and time the ~18–22s spoken announcement.
