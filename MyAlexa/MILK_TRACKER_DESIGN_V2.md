# MyAlexa — Milk Tracker: v2 Design & Review Document

**Product:** Milk Tracker (Voice + Unified Mobile/Web UI)  
**Region:** `us-east-1` · **Timezone:** `Asia/Kolkata` (`IST`)  
**Default Rate:** `₹22 / packet` (configurable; applies to future entries only)  
**Runtime:** AWS Lambda (Node.js 22.x) + Amazon DynamoDB + API Gateway HTTP API + Amazon Cognito

---

## 1. Architecture & Security Summary

```text
[Echo Plus (en-IN)]                         [MyAlexa UI (Web / Android)]
       │                                                 │
       ▼                                                 ▼  HTTPS + Bearer JWT
[Alexa Skill: My Milk Tracker]              [API Gateway: MyAlexaHttpApi]
  • Lambda: MilkTrackerSkill                  • JWT Authorizer (Cognito User Pool)
       │                                      • CORS: Authorization, Content-Type
       │                                                 │
       │                                                 ▼
       │                                    [Lambda: MyAlexaApi (Node.js 22.x)]
       │                                      • authContext.js (JWT sub -> householdId)
       │                                      • milkService.js + skillsService.js
       └──────────────────┬──────────────────────────────┘
                          ▼
             [DynamoDB: MilkTracker (us-east-1)]
               • PK: householdId ("home") | SK: DATE#YYYY-MM-DD | CONFIG | PAID#YYYY-MM
```

- **Zero Embedded Keys:** No IAM keys in client code; Cognito self-signup is disabled.
- **CORS:** Configured on `MyAlexaHttpApi` for `Authorization`, `Content-Type`, and `GET, PUT, POST, DELETE, OPTIONS`.

---

## 2. DynamoDB Schema (`MilkTracker`)

| Record Type | `sk` | Attributes |
| :--- | :--- | :--- |
| **Daily Log** | `DATE#2026-12-26` | `{ packets, price_at_date, source: "alexa" \| "ui", updated_at }` |
| **Config** | `CONFIG` | `{ default_price_per_packet: 22, last_settled_date }` |
| **Paid Month** | `PAID#2026-12` | `{ month, total_packets, amount, payment_method, payment_note, paid_at }` |

- **Rate Immutability:** Updating `default_price_per_packet` via `PUT /v1/milk/config` applies **only to future newly logged entries**. Historical entries retain their `price_at_date` so past months are never retroactively rewritten.

---

## 3. REST API Contract (`/v1`)

All routes require `Authorization: Bearer <AccessToken>`:

- `GET /v1/milk?from=YYYY-MM-DD&to=YYYY-MM-DD` *(defaults to current IST month if omitted)*
- `PUT /v1/milk/{date}` — `{ packets: 0..20 }`
- `POST /v1/milk/bulk` — `{ from, to, packets, only_unlogged }`
- `POST /v1/milk/pay-month` — `{ month: "YYYY-MM", payment_method, payment_note }`
- `DELETE /v1/milk/pay-month/{month}` — Unmarks `PAID#YYYY-MM`
- `PUT /v1/milk/config` — `{ default_price_per_packet }`

---

## 4. Alexa Voice Skill (`MilkTrackerSkill`)

- **Invocation:** `"my milk tracker"` (`en-IN`)
- **`LogMilkIntent`:** `"log 1 packet today"`, `"2 packets yesterday"`, `"no milk today"` (omitted `packets` slot defaults to `0`; omitted `date` defaults to `todayIST()`).

---

## 5. Frontend UI (`MyAlexa` Hub + Milk Tracker)

- **Dark-Mode Emerald Theme:** `#0a0a0a` background, `#141414` cards, `#262626` borders, `#34d399` emerald accents.
- **Merged Header Card:** Month switcher (`‹ December 2026 ›`), editable rate pill (`₹22/pkt ✎`), `PAID ✓` badge, and live `pkts` / `₹` totals.
- **Quick-Log & Any-Day Picker:** `Today` | `Yesterday` | `Date Picker` + `0 / 1 / 2 / 3`.
- **Interactive Calendar:** Spacious 7-column grid with rounded color-coded badges (`0`, `1`, `2`, `3+`, `?`), emerald ring on `today`, and bottom-sheet Day Editor showing `(alexa)` / `(ui)` source.
- **WhatsApp Bill & Paid Toggle:** Shares total + `Skipped:` + `Extra:` dates; **Mark Month PAID** / **Unmark (with confirmation)**.
