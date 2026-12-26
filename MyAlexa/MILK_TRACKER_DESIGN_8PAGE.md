# MyAlexa — Milk Tracker: 8-Page Detailed Design & Review Document

**Product:** Milk Tracker (Voice + Unified Mobile/Web UI)  
**Region:** `us-east-1` · **Timezone:** `Asia/Kolkata` (`IST`)  
**Default Rate:** `₹22 / packet` (configurable)  
**Runtime:** AWS Lambda (Node.js 22.x) + Amazon DynamoDB + API Gateway HTTP API + Amazon Cognito

---

## Page 1: Executive Summary & User Journeys

### 1.1 Problem & Solution
Tracking daily milk packets on paper or generic lists breaks down on skipped days, extra-packet days, mid-month rate changes, and periodic settlements. **Milk Tracker** solves this with **two thin surfaces sharing one DynamoDB table**:
- **Voice Surface (Echo Plus):** 2-second morning logging (*"Alexa, ask my milk tracker to log 1 packet today"* or *"no milk today"*).
- **UI Surface (MyAlexa Hub):** Dark-mode emerald mobile/web dashboard for retroactive edits, monthly calendar heatmaps, bulk vacation skips, WhatsApp bill sharing, and marking months **PAID**.

### 1.2 Core User Journeys
1. **Morning Voice Log:** Say *"1 packet today"* → DynamoDB upserts `DATE#YYYY-MM-DD` with `source: "alexa"`.
2. **Retroactive Fix:** Tap any date on the calendar or pick a date in Quick-Log → overwrites `DATE#YYYY-MM-DD` cleanly (`source: "ui"`).
3. **Vacation Pause:** Bulk-mark a date range as `0` packets in one API call (`POST /v1/milk/bulk`).
4. **Monthly Settlement:** Share formatted WhatsApp bill (`pkts × ₹22`), mark month **PAID**, or unmark with confirmation if tapped by mistake.

---

## Page 2: System Architecture & Connectivity

```text
[Echo Plus (en-IN)]                         [MyAlexa UI (Web / Android)]
       │                                                 │
       ▼                                                 ▼  HTTPS + Bearer JWT
[Alexa Skill: My Milk Tracker]              [API Gateway: MyAlexaHttpApi]
  • Skill ID: de72a56f...                     • Endpoint: mwms9rxcea.execute-api.us-east-1...
  • Lambda: MilkTrackerSkill                  • JWT Authorizer: Cognito (us-east-1_g5IQowUPi)
       │                                                 │
       │                                                 ▼
       │                                    [Lambda: MyAlexaApi (Node.js 22.x)]
       │                                      • authContext.js (JWT sub -> householdId)
       │                                      • milkService.js
       └──────────────────┬──────────────────────────────┘
                          ▼
             [DynamoDB: MilkTracker (us-east-1)]
               • PK: householdId ("home") | SK: DATE#YYYY-MM-DD | CONFIG | PAID#YYYY-MM
```

---

## Page 3: Security Protocol (Cognito + API Gateway + DynamoDB)

1. **Zero Embedded AWS Keys:** The UI never stores IAM credentials.
2. **Amazon Cognito User Pool (`us-east-1_g5IQowUPi`):**
   - Self-registration **disabled**; admin provisions household accounts.
   - Public App Client (`2ej9i0ub66o9698mgq9j4pap8t`) with `USER_PASSWORD_AUTH` / `USER_SRP_AUTH` and `REFRESH_TOKEN_AUTH`.
3. **API Gateway JWT Authorizer:** Validates token signature, issuer, and audience *before* invoking `MyAlexaApi` (`401 Unauthorized` at gateway).
4. **Household Mapping (`MyAlexaConfig`):** `authContext.js` extracts `claims.sub` from the verified JWT and resolves `householdId` (`"home"`). Unmapped users receive `403 Forbidden`.

---

## Page 4: DynamoDB Schema (`MilkTracker`)

- **Partition Key:** `householdId` (String, e.g. `"home"`)
- **Sort Key:** `sk` (String)

| Record Type | `sk` | Attributes |
| :--- | :--- | :--- |
| **Daily Log** | `DATE#2026-12-26` | `{ packets, price_at_date, source: "alexa" \| "ui", updated_at }` |
| **Config** | `CONFIG` | `{ default_price_per_packet: 22, last_settled_date }` |
| **Paid Month** | `PAID#2026-12` | `{ month, total_packets, amount, payment_method, payment_note, paid_at }` |
| **Settlement** | `SETTLE#2026-12-26` | `{ from, to, total_packets, amount, settled_at }` |

Using `DATE#YYYY-MM-DD` as the sort key guarantees **idempotent overwrites** between Alexa and the UI.

---

## Page 5: Backend REST API Contract (`MyAlexaApi`)

All routes require `Authorization: Bearer <AccessToken>`:

- **`GET /v1/milk?from=YYYY-MM-DD&to=YYYY-MM-DD`**  
  Returns `{ config, range, entries, summary: { total_packets, skipped_days, total_amount } }`.
- **`PUT /v1/milk/{date}`**  
  Body: `{ packets: 0..20 }`. Upserts `DATE#YYYY-MM-DD` with `source: "ui"`.
- **`POST /v1/milk/bulk`**  
  Body: `{ from, to, packets, only_unlogged }`. Bulk-updates a date range (e.g., Vacation).
- **`POST /v1/milk/pay-month`**  
  Body: `{ month: "YYYY-MM", payment_method, payment_note }`. Writes `PAID#YYYY-MM`.
- **`DELETE /v1/milk/pay-month/{month}`**  
  Deletes `PAID#YYYY-MM` (unmarks a month if marked by mistake).
- **`PUT /v1/milk/config`**  
  Body: `{ default_price_per_packet }`. Updates the active rate.

---

## Page 6: Alexa Voice Skill (`MilkTrackerSkill`)

- **Invocation Name:** `"my milk tracker"` (`en-IN`)
- **Intents:**
  - `LogMilkIntent` (`packets`: `AMAZON.NUMBER`, `date`: `AMAZON.DATE`):
    - *"log 1 packet today"*, *"2 packets yesterday"*, *"log 2 packets on {date}"*, *"no milk today"* (defaults omitted `packets` slot to `0`).
  - `AMAZON.StopIntent` / `AMAZON.CancelIntent` / `AMAZON.HelpIntent`.
- **IST Date Handling:** Defaults omitted `date` slot to `todayIST()` (`Asia/Kolkata`).

---

## Page 7: Frontend UI (`MyAlexa` Hub + Milk Tracker)

### 7.1 Design Language
- **Dark-Mode Emerald Theme:** `#0a0a0a` background, `#141414` cards, `1px solid #262626` borders, `#34d399` emerald accents.
- **Unified Hub:** Home screen displays **Milk Tracker** (active) alongside Echo skill cards (**OG HindiMaster**, **World Explorer**, **OG MathsMaster**).

### 7.2 Milk Tracker Screen
- **Merged Top Header Card:** Month switcher (`‹ December 2026 ›`), editable rate pill (`₹22/pkt ✎`), `PAID ✓` badge, and live `pkts` / `₹` totals.
- **Quick-Log Card:** `Today` | `Yesterday` | `Date Picker` + `0 · None` | `1` | `2` | `3` buttons.
- **Interactive Monthly Calendar:** Spacious 7-column grid with rounded color-coded badges (`0` slate, `1` emerald, `2` sky blue, `3+` indigo, `?` dashed amber) and an emerald ring on `today`. Tapping any day opens a bottom-sheet editor.
- **Actions:** **Share WhatsApp** + **Mark Month PAID** (with confirmation on unmark).

---

## Page 8: Deployment, Testing & Verification

### 8.1 Verification Commands (CloudShell `us-east-1`)
1. **Check Lambdas & Tables:** `aws lambda list-functions` & `aws dynamodb list-tables`.
2. **Test Live API:**
   ```bash
   curl -s -H "Authorization: Bearer $TOKEN" \
     https://mwms9rxcea.execute-api.us-east-1.amazonaws.com/v1/milk
   ```
3. **Update `MyAlexaApi`:**
   ```bash
   rm -rf /tmp/myalexafix && mkdir -p /tmp/myalexafix && cd /tmp/myalexafix && \
   unzip -oq ~/myalexa_backend.zip && npm install --omit=dev && \
   zip -qr ~/myalexa_api_full.zip package.json node_modules src && \
   aws lambda update-function-code --function-name MyAlexaApi \
     --zip-file fileb://$HOME/myalexa_api_full.zip --region us-east-1
   ```
4. **Local UI Preview:** `open /Users/siva/Documents/Programs/AlexaSkils/MyAlexa/web/preview.html`
