# SPV Alexa — Notification & Alarm Architecture Review

**Scope:** Deep technical review of **how reminder configurations map to Android firing pipelines** across **IRCTC Train Booking Reminders** and **Household Reminders** (including background `WorkManager` sync, catch-up firing, exact alarms, floating overlays, full-screen ringing UI, dual snooze, and OxygenOS/OnePlus 13 reliability).  
**Target Platform:** Sideloaded **SPV Alexa** Android APK (`app.myalexa.android`, `minSdk 24`, `targetSdk 35`, `compileSdk 35`), tested against Android 14/15 on **OnePlus 13**.  
**Identifiers:** AWS Account ID, API Gateway ID, Cognito Pool/Client IDs, and Skill IDs are redacted.  
**Timezone:** All server schedules and UI previews run strictly in **`Asia/Kolkata` (`+05:30`)**.

---

## Page 1 — Executive Overview & End-to-End Firing Pipeline

SPV Alexa uses a **local-first, defense-in-depth alarm engine**. Even when created from outside the phone (Echo Plus voice or Gemini Tasks via Google Tasks → Apps Script), reminders converge in DynamoDB and are pulled into Android's native `AlarmManager` subsystem so they can wake deep Doze mode without relying on WebView JavaScript running in the background.

### End-to-End Architecture (3 Creation Paths → 1 Reliable Firing Engine)

```text
  Creation Paths
   ├── 1. SPV Alexa UI (preview.html) ──► POST/PUT /v1/trains | /v1/reminders (immediate syncAlarms)
   ├── 2. Echo Plus Voice Skills      ──► DynamoDB: TrainReminders | HouseholdReminders
   └── 3. Gemini / AI Tasks Bus       ──► Google Tasks → Apps Script (5m) → POST /v1/external/reminders
                                                         │
                                                         ▼
                                            DynamoDB (us-east-1, PK: householdId)
                                                         │
                                  ┌──────────────────────┴──────────────────────┐
                                  │                                             │
                     Foreground App Open / Edit                    Background (App Closed)
                     syncFromAWS() → AlarmBridge                   AlarmSyncWorker (WorkManager, 15m)
                                  │                                 ├── Cognito REFRESH_TOKEN_AUTH on 401
                                  │                                 └── 30-min Catch-Up Window (+5s fire)
                                  └──────────────────────┬──────────────────────┘
                                                         ▼
                                          AlarmBridge.replace*Alarms()
                                          (SharedPreferences: spv_alexa_alarms)
                                                         │
                                                         ▼
                                    AlarmManager.setAlarmClock() (RTC, wakes Doze)
                                    [Fallback: setAndAllowWhileIdle(RTC_WAKEUP)]
                                                         │
                       ┌─────────────────────────────────┴─────────────────────────────────┐
                       ▼                                                                   ▼
         TrainReminders: AlarmReceiver                                     HouseholdReminders: GenericAlarmReceiver
          ├── Layer 1: BookingNotificationHelper (#4201)                    ├── Layer 1: GenericNotificationHelper (#4301)
          ├── Layer 2: FloatingBannerService (#4202, FGS)                   ├── Layer 2: GenericBannerService (#4302, FGS)
          └── Layer 3: AlarmRingActivity (TYPE_ALARM)                       └── Layer 3: GenericAlarmRingActivity (TYPE_ALARM)
```

### Why Native APIs Instead of WebView Notifications
- Android freezes background WebView JS timers within seconds of screen lock or app swipe.
- `WorkManager` alone can be delayed several minutes by Doze mode — **good for polling DynamoDB**, **not good for ringing a 7:55 AM IRCTC alarm**.
- Therefore **SPV Alexa splits responsibilities cleanly:**
  - **`WorkManager` (`AlarmSyncWorker`)** fetches reminders from AWS every **15 minutes**.
  - **`AlarmManager.setAlarmClock()`** fires each individual reminder at the **exact millisecond**, waking the CPU from deep sleep and bypassing most OEM battery throttles.

---

## Page 2 — Reminder Configurations & Channel Matrix

### A. IRCTC Train Booking Reminders (`TrainReminders` / `/v1/trains`)

Designed around exact Indian Railways booking windows with a **fixed, escalating 3-stage cascade**:

| Booking Type | Opening Time (IST) | Date Formula | Configurable Flags |
| :--- | :--- | :--- | :--- |
| **`NORMAL`** (ARP) | `08:00 AM` | `travel_date - 60 days` | `stage1_mode` (`DAY_BEFORE_9AM` / `EVENING_8PM`), toggle each stage |
| **`TATKAL_AC`** | `10:00 AM` | `travel_date - 1 + origin_offset_days` | `origin_offset_days` (`0` or `-1` day), `stage1_mode`, toggle stages |
| **`TATKAL_NON_AC`** | `11:00 AM` | `travel_date - 1 + origin_offset_days` | `origin_offset_days` (`0` or `-1` day), `stage1_mode`, toggle stages |
| **`CUSTOM`** | Direct | User-picked IST timestamp | Direct date/time, toggle stages |

#### Train Stage → Android Delivery Mapping (`AlarmReceiver.kt`)

| Stage Key | Trigger Time | Layer 1: Notification (`4201`) | Layer 2: Floating Banner (`4202`) | Layer 3: Full-Screen Ring | Snooze Duration |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `day_before_9am` | Prev day `09:00` *(or `20:00`)* | Non-ongoing (`IMPORTANCE_HIGH`) | Off | Off | N/A |
| `minus_30m` | `T - 30 min` | **Ongoing** + `Open IRCTC` | **Amber (`#D97706`)** + `IRCTC` / `✕` | On (`USAGE_ALARM`) | **`2 min`** |
| `minus_5m` | `T - 5 min` | **Ongoing** + `Open IRCTC` | **Red (`#DC2626`)** + `IRCTC` / `✕` | On (`USAGE_ALARM`) | **`5 min`** |
| `snooze` | `+2m` or `+5m` | **Ongoing** + `Open IRCTC` | Off | On (`USAGE_ALARM`) | **`5 min`** |

---

### B. Household Reminders (`HouseholdReminders` / `/v1/reminders` & `/v1/external/reminders`)

Designed for irregular bills, renewals, deadlines, errands, and external AI alerts with **per-category defaults, multi-select alert channels, month-based recurrence, and configurable dual snooze**:

#### Category Templates & Default Checkboxes

| Category | Default Repeat | `notif` | `banner` | `alarm` | `echo_callout` | Generated Stages |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **`BILL`** | `MONTHLY` | ✓ | ✓ | — | — | `day_before_9am` (`notif` only) → `due_day_10am` (user `channels`) |
| **`DEADLINE`** | `NONE` | ✓ | ✓ | ✓ | ✓ | `minus_30m` (no `alarm`) → `minus_5m` (full user `channels`) |
| **`ERRAND`** | `NONE` | ✓ | — | — | — | `minus_15m` (user `channels`) |
| **`CUSTOM`** | `NONE` | ✓ | — | — | — | `at_time` (exact `target_datetime_ist`, user `channels`) |

#### Multi-Select Channel Rules (`reminderService.js`)
- `channels`: `{ notif: boolean, banner: boolean, alarm: boolean }`.
- **Safety floor:** If a caller unchecks all three local channels, `sanitizeChannels()` forces `notif: true` so a reminder can never be saved completely silent.
- **Backward-compatible `delivery` derivation:** `alarm → FULL_ALARM (#DC2626)`, `banner → BANNER (#D97706)`, else `NOTIF (#10B981)`.
- **Recurrence (`repeat` + `repeat_months`):** `NONE`, `DAILY`, `WEEKLY`, `MONTHLY`, `EVEN_MONTHS` (`[2,4,6,8,10,12]`), `ODD_MONTHS` (`[1,3,5,7,9,11]`), `CUSTOM_MONTHS` (sorted unique `1..12` with `anchor_day` clamping: `Jan 31 → Feb 28 / leap Feb 29 → Mar 31`).
- **Dual Snooze (`snooze_minutes`):** `15` / `60` (default) / `240` / `1440` min (`5..10080` clamped), always paired with **`1 day`** (`1440`) unless primary is already `1 day`.
- **External AI Bus note:** Google Tasks → Apps Script posts `category: 'CUSTOM'` so immediate alerts fire at the exact `target_datetime_ist` (rather than `BILL`'s `10:00 AM` or `DEADLINE`'s `T-30m`, which would already be in the past).

---

## Page 3 — Exact Android Scheduling & Isolation Mechanics

### 1. Primary Scheduler: `AlarmManager.setAlarmClock()` ([AlarmBridge.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/AlarmBridge.kt))

```kotlin
try {
    am.setAlarmClock(AlarmManager.AlarmClockInfo(triggerMs, showPi), pi)
} catch (_: SecurityException) {
    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerMs, pi)
}
```

| Aspect | Behavior |
| :--- | :--- |
| **Doze Mode** | `setAlarmClock()` wakes the CPU out of deep Doze and fires **on time** (unlike `WorkManager` or `set()`). |
| **Status Bar** | Android automatically shows the system alarm clock icon in the status bar while an alarm is queued. |
| **Fallback** | If exact alarm permission is ever revoked (`SecurityException`), degrades safely to `setAndAllowWhileIdle(RTC_WAKEUP)`. |
| **Tap Target** | `AlarmClockInfo.showIntent` opens `MainActivity` when the user taps the alarm clock icon in the quick panel. |
| **Broadcast Target** | `AlarmReceiver` (trains) or `GenericAlarmReceiver` (household). |

### 2. Strict Isolation Boundary (Zero Cross-Feature Collisions)

| Resource | Train Reminders | Household Reminders |
| :--- | :--- | :--- |
| `SharedPreferences` file | `spv_alexa_alarms` | `spv_alexa_alarms` (separate keys) |
| Stored JSON key | `scheduled_alarms_json` | `scheduled_generic_alarms_json` |
| Active Snooze key | `active_snooze_id` | `active_generic_snooze_id` |
| `PendingIntent` `requestCode` | `10000 + ((id.hashCode() and 0x7fffffff) % 9990)` (`10000–19989`) | `20010 + ((id.hashCode() and 0x7fffffff) % 9990)` (`20010–29999`) |
| Reserved Action `requestCode`s | `10` (open app), `11` (IRCTC) | `20001` (open app), `20002` (reserved), `20003` (snooze primary), `20004` (snooze 1d) |
| `PendingIntent` Flags | `FLAG_UPDATE_CURRENT \| FLAG_IMMUTABLE` | `FLAG_UPDATE_CURRENT \| FLAG_IMMUTABLE` |
| Notification Channel ID | `spv_train_alerts` | `spv_generic_alerts` |
| Alert Notification ID | `4201` | `4301` |
| Foreground Service Notif ID | `4202` | `4302` |

> **All 10 `PendingIntent` call sites** across `AlarmBridge.kt`, `AlarmRingActivity.kt`, `BookingNotificationHelper.kt`, and `GenericNotificationHelper.kt` enforce `PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE` (mandatory on Android 12+ / API 31+).

### 3. Background Polling: `WorkManager` ([AlarmSyncWorker.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/AlarmSyncWorker.kt))

- **API:** `PeriodicWorkRequestBuilder<AlarmSyncWorker>(15, TimeUnit.MINUTES)` (15 minutes is Android `WorkManager`'s minimum periodic interval).
- **Policy:** `enqueueUniquePeriodicWork("spv_alexa_alarm_sync", ExistingPeriodicWorkPolicy.KEEP, req)` with `NetworkType.CONNECTED`.
- **Auth Refresh:** Uses `java.net.HttpURLConnection` (zero third-party HTTP libraries). On HTTP `401`, calls Cognito `InitiateAuth` (`AuthFlow: REFRESH_TOKEN_AUTH`) using stored `sync_refresh_token` + `sync_client_id`, updates `sync_access_token`, and retries once.
- **30-Minute Catch-Up Window (`CATCHUP_WINDOW_MS = 30 * 60_000L`):**
  - If a newly created remote reminder (e.g., an immediate `+2 min` Google Tasks alert) passed *between* two 15-minute `WorkManager` ticks, the worker does **not** silently drop it.
  - Any `ACTIVE` enabled stage with `nowMs - 30m < epoch <= nowMs` that isn't already in the ordered JSON array `sync_catchup_fired_json` (trimmed from index `0` at max 200 IDs — replaces unordered `StringSet`) is scheduled for **`nowMs + 5_000L`** so it fires once right away.
- **Snooze Preservation & Race-Condition Guard:** `AlarmSyncWorker` captures `sync_revision` before HTTP calls and passes `preserveSnooze = snoozeStillActive, expectedRevision = startRev` into `@Synchronized replace*Alarms()`. Active snoozes survive 15-minute polls unless the reminder is no longer `ACTIVE` in DynamoDB, and stale HTTP responses are ignored if the user edited/cleared alarms in the foreground while the request was in flight.
- **Reboot Survival ([BootReceiver.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/BootReceiver.kt)):** On `Intent.ACTION_BOOT_COMPLETED`, re-arms **both** `KEY_ALARMS` and `KEY_GENERIC_ALARMS` from `SharedPreferences` and calls `AlarmSyncWorker.enqueuePeriodic(context)`.

---

## Page 4 — Deep Dive: Android Delivery APIs (4 Layers)

### Layer 1 — System Notification (`NotificationManager` / `NotificationCompat`)
Implemented in [BookingNotificationHelper.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/BookingNotificationHelper.kt) and [GenericNotificationHelper.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/GenericNotificationHelper.kt):

| API Setting | Train (`4201`) | Household (`4301`) | Purpose |
| :--- | :--- | :--- | :--- |
| `NotificationChannel` importance | `IMPORTANCE_HIGH` | `IMPORTANCE_HIGH` | Enables heads-up drop-down + sound/vibration. |
| `lockscreenVisibility` / `setVisibility` | `VISIBILITY_PUBLIC` | `VISIBILITY_PUBLIC` | Displays full title & message on locked screen. |
| `setCategory` | `CATEGORY_ALARM` | `CATEGORY_REMINDER` | Signals OS urgency / DND classification. |
| `setOngoing` | `true` on `T-30m` / `T-5m` | `true` when `banner` or `alarm` | Harder to accidentally swipe away during active window. |
| Action Buttons | **`Open IRCTC`** (`cris.org.in.prs.ima` or web fallback) | **`Snooze <interval>`** (`20003`) + **`Snooze 1 day`** (`20004`) | Direct action from shade / lock screen via `PendingIntent.getBroadcast`. |

### Layer 2 — Top-of-Screen Floating Banner (`WindowManager` Overlay + Android 14+ FGS)
Implemented in [FloatingBannerService.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/FloatingBannerService.kt) and [GenericBannerService.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/GenericBannerService.kt):

- **Background-safe launch (Android 12–15):** `AlarmReceiver` / `GenericAlarmReceiver` launches the service via `ContextCompat.startForegroundService(context, intent)` (never plain `startService()`), avoiding `IllegalStateException`.
- **Android 14+ `specialUse` FGS contract:** Manifest declares `FOREGROUND_SERVICE_SPECIAL_USE`, `android:foregroundServiceType="specialUse"`, and `<property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE" android:value="..." />`. Service calls `startForeground(fgNotifId, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)` on API 34+ inside `onStartCommand()`.
- **Overlay Window API:**
  - `WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY` (API 26+; legacy `TYPE_PHONE` below).
  - Flags: `FLAG_NOT_FOCUSABLE or FLAG_LAYOUT_IN_SCREEN` (lets the user keep interacting with apps underneath, e.g., IRCTC or WhatsApp).
  - Positioning: `gravity = Gravity.TOP` and **`y = resources.getDimensionPixelSize(status_bar_height)`** (fallback `72px`) so the strip clears the OnePlus 13 camera cutout/status bar dynamically.
- **Clean Shutdown:** `hide(context)` calls `context.stopService(...)` directly (never `startForegroundService` for hiding, avoiding `ForegroundServiceDidNotStartInTimeException`). Dismiss `✕` button calls `removeBanner()`, `stopForeground(STOP_FOREGROUND_REMOVE)`, and `stopSelf()`.

### Layer 3 — Full-Screen Must-Dismiss Alarm (`ComponentActivity`)
Implemented in [AlarmRingActivity.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/AlarmRingActivity.kt) and [GenericAlarmRingActivity.kt](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/java/app/myalexa/android/GenericAlarmRingActivity.kt):

- **Lock-screen wake APIs & Edge-to-Edge:** `setShowWhenLocked(true)` + `setTurnScreenOn(true)` (API 27+; legacy flags below) + `FLAG_KEEP_SCREEN_ON`, plus `ViewCompat.setOnApplyWindowInsetsListener(root)` with `WindowInsetsCompat.Type.systemBars()` padding for Android 15 (`targetSdk 35`) edge-to-edge compliance.
- **10s Receiver WakeLock Handoff:** Both `AlarmReceiver.onReceive()` and `GenericAlarmReceiver.onReceive()` acquire a 10-second `PowerManager.PARTIAL_WAKE_LOCK` (`spv:*_alarm_handoff`) before launching the foreground service and ringing activity.
- **Alarm Audio Stream:** `RingtoneManager.getDefaultUri(TYPE_ALARM)` with `AudioAttributes.USAGE_ALARM` (plays on the **Alarm volume channel**, bypassing silent/vibrate media settings) and `ringtone.isLooping = true` (API 28+).
- **Vibration:** `VibratorManager.defaultVibrator` (API 31+) / `Vibrator` with `VibrationEffect.createWaveform(longArrayOf(0, 600, 400, 600, 400), 0)` (infinite repeat until stopped in `stopAlarm()` / `onDestroy()`).

### Layer 4 — Zero-Code OS Fallback (`+ Clock`)
Tapping **`+ Clock`** on any active card fires `Intent(AlarmClock.ACTION_SET_ALARM)` with `EXTRA_HOUR`, `EXTRA_MINUTES`, `EXTRA_MESSAGE`, and `EXTRA_SKIP_UI = false`. Because the system Clock app is permanently whitelisted by OxygenOS/ColorOS, it provides independent fallback insurance even if SPV Alexa were ever force-stopped.

---

## Page 5 — Snooze State Machine, Dismissal & Cleanup

```text
  [Alarm Fires] ──► User Taps:
   ├── DISMISS (Ring UI)        ──► stopAlarm() + cancel*Snooze() + hideBanner() + cancelAll(notifId, fgId)
   ├── OPEN IRCTC (Train Ring)  ──► stopAlarm() + hideBanner() + cancelAll(4201, 4202) + launch cris.org.in.prs.ima
   ├── SNOOZE (Ring / Banner / Notif Action)
   │    ├── Train:   minus_5m / snooze = +5 min | minus_30m = +2 min → stores KEY_SNOOZE_ID
   │    └── Generic: configured snooze_minutes (15m/1h/4h/1d) OR +1 day (1440m)
   │                 → cancels previous generic snooze, stores KEY_GENERIC_SNOOZE_ID,
   │                 → hides banner & cancels notif, arms setAlarmClock(now + mins)
   │                 → NOTE: Generic SNOOZE intentionally escalates to Notif + Ring on wake
   ├── Mark Booked ✓ (Train UI) ──► POST /v1/trains/{id}/booked + replaceTrainAlarms() + clearActiveAlerts()
   └── Mark Done ✓ (Generic UI) ──► POST /v1/reminders/{id}/done (rolls forward if recurring)
                                    + replaceGenericAlarms() + clearGenericAlerts()
```

### Important State Guarantees
- **No ghost snooze rings (and active snoozes survive background sync):** Explicit `Mark Booked ✓`, `Mark Done ✓`, `DISMISS`, and WebView `syncAlarms()`/`syncGenericAlarms()` always cancel the stored snooze `PendingIntent`. Background `AlarmSyncWorker` preserves active snoozes (`preserveSnooze = true`) unless the snoozed reminder is no longer `ACTIVE` on the server.
- **No cross-feature wipe:** `clearActiveAlerts()` cancels only Train IDs (`4201`, `4202`, `FloatingBannerService`, `KEY_SNOOZE_ID`). `clearGenericAlerts()` cancels only Generic IDs (`4301`, `4302`, `GenericBannerService`, `KEY_GENERIC_SNOOZE_ID`).
- **Recurring rollover cleanup:** Marking a recurring `BILL` (`EVEN_MONTHS`, `CUSTOM_MONTHS`, etc.) **Done ✓** advances DynamoDB to the next cycle, clears any active snooze/banner from the current cycle, and arms the next cycle's future stages immediately.
- **Single-snooze slot per queue:** Each queue tracks one active snooze key (`active_snooze_id` / `active_generic_snooze_id`); snoozing a second reminder within the same queue cleanly replaces the prior snooze `PendingIntent`.

---

## Page 6 — Permissions, OxygenOS Safeguards & Review Checklist

### Manifest Permissions ([AndroidManifest.xml](file:///Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/src/main/AndroidManifest.xml))

| Permission | API Scope | Used By | Why Required |
| :--- | :--- | :--- | :--- |
| `INTERNET` | All | `MainActivity`, `AlarmSyncWorker` | Calls `MyAlexaHttpApi` and Cognito token refresh. |
| `SCHEDULE_EXACT_ALARM` | API 31+ | `AlarmBridge` | Allows `AlarmManager.setAlarmClock()` exact timing. |
| `USE_EXACT_ALARM` | API 33+ | `AlarmBridge` | Alarm-category exact alarm eligibility (sideloaded APK). |
| `WAKE_LOCK` | All | `AlarmManager` / `WorkManager` | Keeps CPU awake briefly while receiver/worker finishes. |
| `VIBRATE` | All | `*AlarmRingActivity` | Looping vibration waveform on urgent alarms. |
| `RECEIVE_BOOT_COMPLETED` | All | `BootReceiver` | Re-arms both alarm queues and `WorkManager` after reboot. |
| `POST_NOTIFICATIONS` | API 33+ | `*NotificationHelper` | Required runtime permission to show notifications & FGS notif. |
| `USE_FULL_SCREEN_INTENT` | API 29–35 | `AlarmReceiver` / `*RingActivity` | Allows launching full-screen ring UI over lock screen. |
| `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` | API 23+ | `AlarmBridge` | One-tap exemption dialog against Doze/OxygenOS app freezing. |
| `SYSTEM_ALERT_WINDOW` | API 23+ | `*BannerService` | Draws persistent top-of-screen floating banner over other apps. |
| `FOREGROUND_SERVICE` | API 28+ | `*BannerService` | Keeps banner overlay alive on Android 12–15. |
| `FOREGROUND_SERVICE_SPECIAL_USE` | API 34+ | `*BannerService` | Mandatory typed FGS permission for `targetSdk 35`. |

### 5-Chip Live Permission UX (`#trainPermCard` & `#remPermCard`)
Both screens query `window.SpvAlarm.getPermissionStatus()` and render 1-tap chips for any missing permission, auto-refreshing on `window.focus` / `visibilitychange` and **auto-hiding once all 5 are granted**:
1. **`Exact Alarms`** → `Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM` (fallback: `ACTION_APPLICATION_DETAILS_SETTINGS`)
2. **`Battery Unrestricted`** → `Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` (fallback: `ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS`)
3. **`Notifications`** → `ActivityCompat.requestPermissions([POST_NOTIFICATIONS], 1001)`
4. **`Top Banner`** → `Settings.ACTION_MANAGE_OVERLAY_PERMISSION`
5. **`Full-Screen Alarm`** → `NotificationManager.canUseFullScreenIntent()` (API 34+) → `Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT` (fallback: `ACTION_APPLICATION_DETAILS_SETTINGS`)

### Known Edge Cases & Technical Review Items
1. **Lock-screen privacy (`VISIBILITY_PUBLIC`):** Titles and notes are visible without unlocking the phone — avoid putting full card/account numbers in reminder `title` (also documented in `openapi-external.yaml`).
2. **Android 14+ `USE_FULL_SCREEN_INTENT` runtime toggle:** On fresh Android 14/15 installs, sideloaded apps usually get this granted, but if a locked-screen alarm ever only shows a banner/notification instead of opening `AlarmRingActivity`, check **Settings → Apps → SPV Alexa → Special app access → Full-screen notifications**.
3. **OnePlus 13 / OxygenOS background killing:** Even with `Battery Unrestricted`, **locking the SPV Alexa card in Recents** prevents ColorOS/OxygenOS "Clear all" from force-stopping `AlarmSyncWorker`.
4. **Simultaneous banner stacking:** If a Train banner and a Household banner trigger at the exact same moment, both anchor at `y = status_bar_height`; tapping `✕` on the top strip reveals the one underneath.
5. **Single-slot snooze key per queue:** If two different Household Reminders are snoozed back-to-back, only the most recent `snoozeId` is tracked in `active_generic_snooze_id` for cancellation on `Mark Done ✓`.
6. **External `AlarmSyncWorker` latency:** Remote reminders (Echo / Gemini Google Tasks) arm within **0–15 minutes** (plus 5s catch-up if they landed within the last 30 mins). If sub-minute remote wake-up is ever needed, add a **Firebase Cloud Messaging (FCM)** high-priority data push inside `createReminder()`.
7. **Token refresh prerequisite:** After installing the APK build containing `AlarmSyncWorker`, the user must **sign out and sign back in once** so Cognito's `RefreshToken` is persisted in `spv_alexa_alarms`.
8. **Notification → `AlarmBridge` coupling for immediate UI edits:** Opening/editing in **SPV Alexa** calls `syncAlarms()` / `syncGenericAlarms()` immediately, bypassing the 15-minute `WorkManager` wait.
