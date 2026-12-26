# MyAlexaApi — Shared Serverless REST Backend

Single AWS Lambda REST API (`MyAlexaApi`, `nodejs22.x`, `us-east-1`) sitting behind API Gateway HTTP API (`MyAlexaHttpApi`) and Amazon Cognito JWT authentication (`MyAlexaUsers`), serving the **SPV Alexa** companion app (`MyAlexa/`).

---

## Architecture & Auth Flow

```text
SPV Alexa (Android APK / Web PWA)
  └─► HTTPS + Authorization: Bearer <Cognito AccessToken>
        └─► API Gateway HTTP API (mwms9rxcea) [JWT Authorizer]
              └─► Lambda MyAlexaApi (src/apiHandler.handler)
                    ├─► MyAlexaConfig (USER#<sub> -> householdId, role, alexa_user_id)
                    ├─► MilkTracker (CRUD + monthly paid snapshots + config)
                    ├─► OGHindiMasterProgress (summary read)
                    ├─► OGGeoMasterProgress (summary read)
                    └─► OGMathsMasterProgress (summary read)
```

---

## API Endpoints

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/v1/milk?from=YYYY-MM-DD&to=YYYY-MM-DD` | Returns `{ config, range, entries, summary, paid }` (defaults to current IST month) |
| `PUT` | `/v1/milk/{YYYY-MM-DD}` | Upserts `{ packets }` (`source: "ui"`), preserving existing `price_at_date` |
| `POST` | `/v1/milk/bulk` | Bulk update date range (`from`, `to`, `packets`, `only_unlogged`) |
| `POST` | `/v1/milk/pay-month` | Writes `PAID#YYYY-MM` snapshot with totals |
| `DELETE` | `/v1/milk/pay-month/{YYYY-MM}` | Removes `PAID#YYYY-MM` snapshot |
| `POST` | `/v1/milk/settle` | Legacy settlement endpoint |
| `PUT` | `/v1/milk/config` | Updates `{ default_price_per_packet }` for future entries |
| `GET` | `/v1/hindi/summary` | Level, Short, streak, learned/mastered/struggling words, completed Shorts |
| `GET` | `/v1/geo/summary` | Stamped count (`/195`), best streak, missed count |
| `GET` | `/v1/maths/summary` | Level, XP, rank, streak, total Sprints, badges, mode stats, marathon best |

---

## Structure

```text
MyAlexaApi/
├── package.json              # @aws-sdk/client-dynamodb, @aws-sdk/lib-dynamodb
└── src/
    ├── apiHandler.js         # HTTP API v2 route dispatcher
    ├── authContext.js        # Reads JWT sub -> looks up MyAlexaConfig
    ├── db.js                 # DynamoDBDocumentClient singleton
    ├── utils/dates.js        # Asia/Kolkata IST helpers
    └── services/
        ├── milkService.js    # MilkTracker CRUD, rate immutability, PAID#YYYY-MM
        └── skillsService.js  # Read summaries for Hindi, World Explorer, Maths
```
