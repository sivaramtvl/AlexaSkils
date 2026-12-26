# AGENT.md — AlexaSkils Workspace Guide

This is the root guide for building, deploying, and maintaining the private Echo Plus (`en-IN`) Alexa skills, shared API backend (`MyAlexaApi`), and unified companion app (**SPV Alexa** under `MyAlexa/`) in `/Users/siva/Documents/Programs/AlexaSkils/`.

---

## 1. Workspace Inventory (3 Layers)

### Voice Skills Layer
| Folder | Skill Name | Invocation (`en-IN`) | Lambda (`us-east-1`) | DynamoDB Table |
| :--- | :--- | :--- | :--- | :--- |
| `OGHindiMaster/` | **OG HindiMaster** | `"o g hindi master"` | `OGHindiMaster` | `OGHindiMasterProgress` |
| `OGGeoMaster/` | **World Explorer** *(OG GeoMaster)* | `"world explorer"` | `OGGeoMaster` | `OGGeoMasterProgress` |
| `OGMathsMaster/` | **OG MathsMaster** | `"o g maths master"` | `OGMathsMaster` | `OGMathsMasterProgress` |
| `MilkTrackerSkill/` | **My Milk Tracker** | `"my milk tracker"` | `MilkTrackerSkill` | `MilkTracker` |

### Shared API & Unified UI Layers
| Folder | Component | Role | AWS Resources (`us-east-1`) |
| :--- | :--- | :--- | :--- |
| `MyAlexaApi/` | **MyAlexaApi** | REST API Lambda behind HTTP API + Cognito JWT auth | Lambda `MyAlexaApi`, HTTP API `MyAlexaHttpApi` (`mwms9rxcea`), Cognito `MyAlexaUsers`, Table `MyAlexaConfig` |
| `MyAlexa/` | **SPV Alexa** | Unified mobile-first Web/PWA + Android WebView APK (`app.myalexa.android`) | Calls `MyAlexaHttpApi` with Cognito `Bearer` JWT |

Shared IAM Role for all Lambdas: `OGHindiMasterLambdaRole` (`AWSLambdaBasicExecutionRole` + `AmazonDynamoDBFullAccess`).

---

## 2. How to Add a New Skill

1. **Create a new folder** under `/Users/siva/Documents/Programs/AlexaSkils/<NewSkillName>/` with `package.json`, `src/index.js`, `src/engine.js`, `data/`, `alexa/interactionModel.json`, `README.md`, and `AGENT.md`.
2. **Create DynamoDB Table (`us-east-1`):**
   ```bash
   aws dynamodb create-table --table-name <TableName> \
     --attribute-definitions AttributeName=id,AttributeType=S \
     --key-schema AttributeName=id,KeyType=HASH \
     --billing-mode PAY_PER_REQUEST --region us-east-1
   ```
3. **Create Lambda (`nodejs22.x`, `us-east-1`):**
   - Package `package.json`, `node_modules/` (via `npm install --omit=dev`), `src/`, `data/` in CloudShell.
   - Reuse `OGHindiMasterLambdaRole`.
   - Set env var `DYNAMODB_PERSISTENCE_TABLE_NAME=<TableName>`.
4. **Create Skill in Alexa Developer Console:**
   - Choose **Custom** + **Provision your own** (Alexa-Hosted skills are discontinued as of Dec 8, 2026).
   - Upload `alexa/interactionModel.json` → **Save** → **Build skill**.
   - Add Alexa trigger on Lambda:
     ```bash
     aws lambda add-permission --function-name <FuncName> --statement-id alexa-trigger \
       --action lambda:InvokeFunction --principal alexa-appkit.amazon.com \
       --event-source-token <SkillId> --region us-east-1
     ```
   - Paste Lambda ARN into **Endpoint → Default Region** → **Save**.
   - Set **Test** to **Development** (live on Echo Plus immediately).
5. **Optional — Expose in SPV Alexa UI:**
   - Add a reader/writer service in `MyAlexaApi/src/services/` and route in `MyAlexaApi/src/apiHandler.js`.
   - Add a card + detail view + Voice Commands & Help section in `MyAlexa/web/preview.html`.

---

## 3. Workspace-Wide Gotchas

1. **Alexa-Hosted Skills Deprecated:** Always use **Provision your own** (AWS Lambda + DynamoDB in `us-east-1`).
2. **Node.js 22.x & `aws-sdk`:** Node.js 22.x does not pre-bundle AWS SDK v2 — always list `aws-sdk` in `package.json` for `ask-sdk-dynamodb-persistence-adapter` skills and include `node_modules/` from `npm install --omit=dev`.
3. **API Gateway HTTP API v2 CORS Preflight:** Never attach a JWT authorizer to `ANY /v1/{proxy+}` — API Gateway rejects browser `OPTIONS` preflights with `401`. Always create explicit JWT-authorized routes for `GET`, `PUT`, `POST`, and `DELETE` `/v1/{proxy+}` so `OPTIONS` is handled by `CorsConfiguration` (`204`).
4. **Per-Skill Alexa `userId`:** Alexa generates a **different** `amzn1.ask.account...` ID for every skill. `MyAlexaApi/src/services/skillsService.js` tries `GetCommand` first and falls back to `ScanCommand` (picking the richest record) for single-household tables.
5. **`AMAZON.SearchQuery` Carrier Phrase:** Never use bare `"{slot}"` with `AMAZON.SearchQuery`; always use a carrier like `"answer {slot}"`.
6. **Unique Slot Names Across Intents:** Two intents cannot share the same slot name with different slot types.
7. **Short-Word Matching (`<= 4` chars):** Never use Levenshtein fuzzy matching on `<= 4` char words (causes false positives like *Iran* ↔ *Iraq*, *Mali* ↔ *Malé*). Use exact/token matching + explicit `aliases[]`.
8. **Avoid `en-IN` Misheard Invocations:** `"o g geo master"` was misheard as `"Jio"` — always test invocation phrases on a real Echo Plus (renamed to `"world explorer"`).
9. **Local Mac Node.js Crash (`SIGABRT`):** Node v26.3.1 on this Mac aborts on `npm install` / `node --test`. Install/zip `node_modules/` in AWS CloudShell (`nodejs22.x`), and use `python3` locally for the preview HTTP server and sanity checks.
10. **CloudShell Hygiene:** CloudShell clears `/tmp/` between sessions and refuses to overwrite existing files on upload. Always `rm -f ~/your.zip` before uploading and `rm -rf /tmp/workdir` before unzipping.
11. **Android APK Build Tooling:** `MyAlexa/scripts/build_apk.sh` uses Homebrew JDK 21 (`/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home`) and `~/Library/Android/sdk` (`compileSdk 35`). Do **not** rebuild the APK unless explicitly requested.
