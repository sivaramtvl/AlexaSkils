# AGENT.md — GenericReminderSkill

- **Scope:** Standalone household reminders (`BILL`, `DEADLINE`, `ERRAND`, `CUSTOM`). Do **not** couple with or modify `TrainReminderSkill`, `TrainReminders`, or `/v1/trains`.
- **Timezone:** Always `Asia/Kolkata` (`+05:30`).
- **Monthly Rollover:** `advanceDateIst()` in `src/reminderMath.js` and `MyAlexaApi/src/services/reminderService.js` must stay aligned (`Jan 31` → `Feb 28`/`Feb 29`, preserving `anchor_day`).
- **Dependencies:** Always keep `aws-sdk` listed in `package.json` for `nodejs22.x` Lambda bundling in CloudShell.
- **Echo Callout:** `buildEchoCallout()` produces ~45–55 words (~18–22s speech) via the official Alexa Reminders API (`alexa::alerts:reminders:skill:readwrite`).
- **Android Build:** Never rebuild APKs or deployment zips unless explicitly requested.
