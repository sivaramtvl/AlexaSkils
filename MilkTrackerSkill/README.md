# My Milk Tracker (`MilkTrackerSkill`)

Voice-only `en-IN` Alexa Custom Skill for logging daily household milk deliveries directly into the shared DynamoDB `MilkTracker` table used by **SPV Alexa** (`MyAlexa/`).

---

## Quick Facts

- **Invocation Name:** `"my milk tracker"` (`en-IN`)
- **Lambda Function:** `MilkTrackerSkill` (`nodejs22.x`, `us-east-1`)
- **DynamoDB Table:** `MilkTracker` (`PK: householdId` String, `SK: sk` String)
- **Timezone:** `Asia/Kolkata` (IST) for all `DATE#YYYY-MM-DD` keys

---

## Voice Commands

- `"Alexa, open my milk tracker"`
- `"Alexa, ask my milk tracker to log 1 packet today"`
- `"2 packets yesterday"`
- `"No milk today"` (logs `0` packets)
- `"Log 2 packets"`

All voice entries write `source: "alexa"` and preserve any existing `price_at_date` when updating an already-logged day. New entries lock the active `CONFIG.default_price_per_packet` (default `22`).

---

## Shared DynamoDB Schema (`MilkTracker`)

| PK (`householdId`) | SK (`sk`) | Purpose |
| :--- | :--- | :--- |
| `home` | `CONFIG` | `{ default_price_per_packet: 22, last_settled_date }` |
| `home` | `DATE#YYYY-MM-DD` | `{ packets, price_at_date, source: "alexa" \| "ui", updated_at }` |
| `home` | `PAID#YYYY-MM` | Monthly paid snapshot `{ month, total_packets, amount, paid_at }` |
