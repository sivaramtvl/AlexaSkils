# My Train Reminder (`TrainReminderSkill`)

Voice-only `en-IN` Alexa Custom Skill for IRCTC booking window alerts (**Normal 60-day ARP @ 8 AM**, **Tatkal AC @ 10 AM**, **Tatkal Non-AC @ 11 AM**), sharing the `TrainReminders` DynamoDB table with **SPV Alexa** (`MyAlexa/` + `MyAlexaApi/`).

- **Invocation:** `"my train reminder"` (`en-IN`)
- **Lambda:** `TrainReminderSkill` (`nodejs22.x`, `us-east-1`)
- **DynamoDB Table:** `TrainReminders` (`PK: householdId`, `SK: sk`)
- **Timezone:** `Asia/Kolkata` (IST)
- **Echo Alert:** Uses the official Alexa Reminders API (`alexa::alerts:reminders:skill:readwrite`) with ~20-second spoken callout text.
