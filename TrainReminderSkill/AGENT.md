# AGENT.md — TrainReminderSkill

Developer & deployment notes for `TrainReminderSkill/`.

- **Shared Table:** `TrainReminders` (`householdId: "home"`, `sk: "REM#<id>"`).
- **Permissions Required:** Enable **Reminders** (`alexa::alerts:reminders:skill:readwrite`) inside the Alexa Developer Console under **Build → Permissions**, and grant consent once inside the Alexa mobile app.
- **Sync Pattern:** Voice-created reminders schedule Echo Reminders immediately; UI-created reminders arm native Android `AlarmManager.setAlarmClock()` immediately and can be pushed to Echo via `"Alexa, ask my train reminder to sync reminders"`.
- **CloudShell Packaging:** Bundle `node_modules/` with `npm install --omit=dev` inside CloudShell (`nodejs22.x`).
