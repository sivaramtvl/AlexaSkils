# IRCTC Train Booking Reminders — Detailed Design Review (v1)

**Scope:** End-to-end architecture across **SPV Alexa** (Web UI + Native Android `AlarmManager` bridge), **`MyAlexaApi`** (`GET/POST/PUT/DELETE /v1/trains`), DynamoDB (`TrainReminders`), and **`TrainReminderSkill`** (Alexa Reminders API ~20-second Echo callouts).  
**Identifiers:** AWS Account ID, Lambda ARNs, and Skill IDs are redacted for safe sharing.  
**Timezone:** All booking-window math and stage timestamps run strictly in **`Asia/Kolkata` (IST)**.

---

## Page 1 — Executive Summary & 3-Layer Architecture

```text
  [SPV Alexa APK] ──► HTTPS + Bearer JWT ──► MyAlexaHttpApi ──► MyAlexaApi Lambda
   ├── WebView UI (Train Reminders)                                │
   └── Kotlin AlarmBridge (AlarmManager.setAlarmClock())           ▼
                                                         DynamoDB: TrainReminders
                                                         (PK: householdId, SK: REM#<id>)
                                                                   ▲
  [Echo Plus (en-IN)] ──► TrainReminderSkill Lambda ───────────────┘
   └── Official Alexa Reminders API (~20s spoken callout)
```

### Dual Alert Guarantee
- **Android Phone (Must-Dismiss Alarm):** `AlarmManager.setAlarmClock()` wakes the device out of Doze/DND, displays a full-screen `AlarmRingActivity` with looping alarm audio + vibration, **Dismiss**, **Snooze 2 min**, and **Open IRCTC** (`cris.org.in.prs.ima` or web fallback).
- **Echo Plus (~20-Second Callout):** Uses the official Alexa Reminders API (`POST /v1/alerts/reminders`, permission `alexa::alerts:reminders:skill:readwrite`) with ~45–55 word spoken text so Echo announces key route & UPI prep details twice (~18–22 seconds).

---

## Page 2 — IRCTC Booking Rules & 3-Stage Cascade

| Booking Type | Opening Time (IST) | Formula |
| :--- | :--- | :--- |
| **Normal (ARP)** | **8:00 AM IST** | `travel_date - 60 days` (`arp_days` defaults to `60`) |
| **Tatkal — AC** | **10:00 AM IST** | `travel_date - 1 day + origin_offset_days` |
| **Tatkal — Non-AC** | **11:00 AM IST** | `travel_date - 1 day + origin_offset_days` |
| **Custom** | Direct | User-specified IST date & time |

### 3-Stage Reminder Cascade
1. **Stage 1 (`day_before_9am`):** 1 day prior at **9:00 AM IST** (or optional `EVENING_8PM`) — confirm train #, passengers, UPI balance.
2. **Stage 2 (`minus_30m`):** 30 minutes before opening (`7:30` / `9:30` / `10:30 AM`).
3. **Stage 3 (`minus_5m`):** Final 5-minute launch alarm (`7:55` / `9:55` / `10:55 AM`).

- **Past-stage skipping:** Any stage whose `epoch_ms <= now` is automatically marked `enabled: false, skipped: true` instead of failing or firing immediately.
- **Origin-departure offset (`-1 day`):** Checkbox for Tatkal trains departing their originating station a day before mid-route boarding.

---

## Page 3 — Shared Backend (`MyAlexaApi`) & DynamoDB Schema

### Table: `TrainReminders` (`us-east-1`)
- **Partition Key:** `householdId` (String, `"home"`)
- **Sort Key:** `sk` (String, `"REM#<id>"`)

```json
{
  "householdId": "home",
  "sk": "REM#rem_1798290000_abcd",
  "id": "rem_1798290000_abcd",
  "label": "Chennai → Tirunelveli (Pongal)",
  "train_no": "12631",
  "booking_type": "NORMAL",
  "travel_date": "2027-03-15",
  "origin_offset_days": 0,
  "stage1_mode": "DAY_BEFORE_9AM",
  "booking_datetime_ist": "2027-01-14T08:00:00+05:30",
  "booking_epoch_ms": 1799893800000,
  "stages": {
    "day_before_9am": { "enabled": true, "requested_enabled": true, "skipped": false, "at": "2027-01-13T09:00:00+05:30", "epoch_ms": 1799811000000, "alexa_alert_token": null },
    "minus_30m":      { "enabled": true, "requested_enabled": true, "skipped": false, "at": "2027-01-14T07:30:00+05:30", "epoch_ms": 1799892000000, "alexa_alert_token": null },
    "minus_5m":       { "enabled": true, "requested_enabled": true, "skipped": false, "at": "2027-01-14T07:55:00+05:30", "epoch_ms": 1799893500000, "alexa_alert_token": null }
  },
  "status": "ACTIVE",
  "source": "ui"
}
```

### REST Endpoints (`MyAlexaApi/src/apiHandler.js` + `services/trainService.js`)
- `GET /v1/trains` — Active first, sorted by next upcoming stage trigger.
- `POST /v1/trains` — Computes booking date & 3 stages server-side and saves.
- `PUT /v1/trains/{id}` — Edits reminder and recomputes stages.
- `POST /v1/trains/{id}/booked` — Sets `status: "BOOKED"` and disables all remaining stages.
- `DELETE /v1/trains/{id}` — Deletes reminder record.

---

## Page 4 — Native Android Alarm Bridge (`app.myalexa.android`)

| Component | Role |
| :--- | :--- |
| `AlarmBridge.kt` | Exposed to WebView as `window.SpvAlarm.syncAlarms(json)`. Persists JSON in `SharedPreferences`, cancels old `PendingIntent`s, and arms all future active stages via `AlarmManager.setAlarmClock()`. |
| `AlarmReceiver.kt` | Broadcast receiver launched by `AlarmManager`; starts `AlarmRingActivity` with `FLAG_ACTIVITY_NEW_TASK`. |
| `AlarmRingActivity.kt` | Full-screen lock-screen-bypassing alarm UI (`setShowWhenLocked`, `setTurnScreenOn`), looping `TYPE_ALARM` ringtone + vibration pattern, **DISMISS**, **SNOOZE 2 MIN**, and **OPEN IRCTC** buttons. |
| `BootReceiver.kt` | Listens for `ACTION_BOOT_COMPLETED` and re-arms all stored future alarms after a phone reboot. |

### Manifest Permissions
`INTERNET`, `SCHEDULE_EXACT_ALARM`, `USE_EXACT_ALARM`, `WAKE_LOCK`, `VIBRATE`, `RECEIVE_BOOT_COMPLETED`, `POST_NOTIFICATIONS`, `USE_FULL_SCREEN_INTENT`.

### OnePlus / ColorOS Reliability Note
The **Train Reminders** screen includes a tip reminding the user to set **SPV Alexa → Battery → Unrestricted** so OxygenOS/ColorOS never delays exact alarms.

---

## Page 5 — SPV Alexa UI & Alexa Voice Skill (`TrainReminderSkill`)

### SPV Alexa UI (`MyAlexa/web/preview.html`)
- **Home Card:** Right under **Household** (below *Milk Tracker*) showing active count and next countdown.
- **Train Reminders Screen (`#tab-trains`):** Live countdown badges (`In 2d 13h`), stage pills (`Day-1`, `T-30m`, `T-5m`, `(past)`), **Mark Booked ✓**, **Delete**, and **+ Train Reminder** sheet.
- **Create Sheet (`#trainSheet`):** Mode chips (`Normal 8 AM`, `Tatkal AC 10 AM`, `Tatkal Non-AC 11 AM`, `Custom`), route/train #, journey date + `-1 day` Tatkal origin checkbox, live computed booking-date preview, and 3 stage checkboxes.
- **Voice Commands & Help:** Full **My Train Reminder** section added to `#tab-help`.

### Alexa Voice Skill (`TrainReminderSkill/`)
- **Invocation:** `"my train reminder"` (`en-IN`).
- **Intents:** `SetNormalBookingIntent`, `SetTatkalIntent`, `ListBookingsIntent`, `CancelBookingIntent`, `SyncRemindersIntent`.
- **Reminders API Permission:** Enable `alexa::alerts:reminders:skill:readwrite` in Alexa Developer Console (**Build → Permissions**) and consent once in the Alexa app.
- **Echo ↔ UI Sync:** Voice-created reminders schedule Echo alerts immediately. UI-created reminders arm the phone alarm immediately; saying `"Alexa, ask my train reminder to sync reminders"` pushes them onto Echo.

---

## Page 6 — Deployment & Verification Checklist

### 1. Create DynamoDB Table (`us-east-1`)
```bash
aws dynamodb create-table --table-name TrainReminders \
  --attribute-definitions AttributeName=householdId,AttributeType=S AttributeName=sk,AttributeType=S \
  --key-schema AttributeName=householdId,KeyType=HASH AttributeName=sk,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST --region us-east-1
```

### 2. Deploy `MyAlexaApi` & `TrainReminderSkill`
- Package `MyAlexaApi/myalexa_backend.zip` (`package.json`, `src`) and update `MyAlexaApi` Lambda in CloudShell.
- Create `TrainReminderSkill` Lambda (`nodejs22.x`, role `OGHindiMasterLambdaRole`), run `npm install --omit=dev` in CloudShell, upload `train_skill.zip` (`package.json`, `src`), create the Alexa skill (**Provision your own**), upload `alexa/interactionModel.json`, enable **Reminders** permission, and link the Lambda ARN.

### 3. Verification Checklist
- [ ] **Normal 60-day Math:** Journey date `2027-03-15` computes `2027-01-14T08:00:00+05:30` (stages `Jan 13 09:00`, `Jan 14 07:30`, `Jan 14 07:55`).
- [ ] **Tatkal `-1` Origin Offset:** Enabling origin `-1 day` shifts Tatkal booking 1 additional day earlier.
- [ ] **Past Stage Skipping:** Creating a booking for tomorrow marks past `Day-1` stage `skipped: true` without failing.
- [ ] **Mark Booked:** Tapping **Mark Booked ✓** flips status to `BOOKED`, cancels phone alarms, and updates DynamoDB.
- [ ] **Phone Alarm Ring:** Set a Custom reminder 2 minutes out on Android — verify full-screen ringing alarm, Snooze 2m, Dismiss, and Open IRCTC.
- [ ] **Echo Callout:** Create/sync a reminder via `"my train reminder"` and verify Echo speaks the ~20-second reminder.
