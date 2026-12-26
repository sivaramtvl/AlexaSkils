# AGENT.md — OG HindiMaster Operations & Architecture Guide

This document is the canonical reference for AI agents and developers working on **OG HindiMaster** (`/Users/siva/Documents/Programs/AlexaSkils/OGHindiMaster`).

---

## 1. System Overview & How Everything Connects

```text
[Echo Plus (en-IN)]
       │  (Voice → ASR → Intent + Slots)
       ▼
[Alexa Developer Console]
  • Skill ID: amzn1.ask.skill.30af2710-35cc-48db-b186-ff2d2c56a51e
  • Invocation: "o g hindi master"
  • Interaction Model: alexa/interactionModel.json (1,200-word HindiWordSlot + AMAZON.SearchQuery)
  • Endpoint: AWS Lambda ARN (us-east-1)
       │
       ▼
[AWS Lambda: OGHindiMaster (Node.js 22.x, us-east-1)]
  • ARN: arn:aws:lambda:us-east-1:552129240290:function:OGHindiMaster
  • Handler: src/index.handler
  • Env Var: DYNAMODB_PERSISTENCE_TABLE_NAME=OGHindiMasterProgress
       │
       ▼
[Amazon DynamoDB: OGHindiMasterProgress (us-east-1)]
  • Partition Key: id (String)
  • Stores user progress (Default profile at top level; Admin profile at persistent.profiles.admin)
```

---

## 2. Repository Map

| Path | Purpose |
| :--- | :--- |
| `src/index.js` | Lambda entrypoint, Alexa intent handlers, DynamoDB persistence adapter, Admin/Default profile routing |
| `src/engine.js` | State machine: Smart Launch (IST), Magic Doors (10 teach + 4 recall), 3-Step Gentle Rescue, Boss Quiz, Test Mode, Revision Mode, Backward Reset / Admin Jump |
| `src/matcher.js` | Phonetic normalization (`sh`→`s`, `bh`→`b`, etc.) + Levenshtein (`<= 2`) for `> 4` char words; exact/token match for `<= 4` char words |
| `data/words_level_1..10.json` | 1,200 Hindi words (120/level) with `id`, `level`, `transliteration`, `devanagari`, `meaning`, `accepted_phonetics[]`, `hint` |
| `data/shorts/l1_s01..l10_s15.json` | 150 Shorts (15/level × 10 `scenes` + 4 `recall_lock`) |
| `data/appreciations.json` | 40 Hindi praise phrases (`app_01`–`app_40`) |
| `alexa/interactionModel.json` | Full `en-IN` interaction model |
| `scripts/import_words.py` | Regenerates `words_level_1..10.json` and updates `HindiWordSlot` in `interactionModel.json` |
| `scripts/import_shorts.py` | Regenerates `data/shorts/l{level}_s{nn}.json` from `data/level_{level}_shorts.md` |

---

## 3. Deployment Workflow (Mac → CloudShell → Lambda & Alexa)

### A. Updating Backend Code or Data (`src/` or `data/`)
1. **On Mac:**
   ```bash
   cd /Users/siva/Documents/Programs/AlexaSkils/OGHindiMaster
   zip -qr data.zip data src
   ```
2. **In AWS CloudShell (`us-east-1`):**
   - Run `rm -f ~/data.zip`
   - Upload `data.zip` via **Actions → Upload file**
   - Run:
     ```bash
     cd /tmp/ogfix && unzip -oq ~/data.zip && \
     zip -qr ~/oghindimaster_full.zip package.json node_modules src data && \
     aws lambda update-function-code \
       --function-name OGHindiMaster \
       --zip-file fileb://$HOME/oghindimaster_full.zip \
       --region us-east-1
     ```

### B. Updating Interaction Model (`alexa/interactionModel.json`)
1. Open [Alexa Developer Console](https://developer.amazon.com/alexa/console/ask) → **OG HindiMaster** → **Interaction Model → JSON Editor**.
2. Upload/paste `alexa/interactionModel.json`.
3. Click **Save** → **Build skill** (must finish with **0 errors, 0 warnings**).

---

## 4. Gotchas & Troubleshooting

1. **Alexa-Hosted Skills Deprecated (Dec 8, 2026):** Never choose Alexa-Hosted. Always use **Provision your own** (AWS Lambda + DynamoDB in `us-east-1`).
2. **CloudShell `data.zip` already exists:** CloudShell refuses to overwrite existing files on upload. Always run `rm -f ~/data.zip` before uploading.
3. **`Cannot find module 'ask-sdk-core'`:** `node_modules/` was missing from the zip. Run `npm install --omit=dev` inside `/tmp/ogfix` before zipping.
4. **`AMAZON.SearchQuery` bare `{word}` error:** Alexa rejects `"{word}"` without a carrier phrase. Keep `"answer {word}"` for `AMAZON.SearchQuery` and `"{hindiWord}"` for `HindiWordSlot`.
5. **Resolved vs. Raw Slot Value:** Alexa often transcribes `"shubh prabhat"` as `"Suprabhat"` and resolves it in `slot.resolutions.resolutionsPerAuthority[0].values[0].value.name`. `src/index.js` reads the resolved value first.
6. **Viewing Live Logs:**
   ```bash
   aws logs tail /aws/lambda/OGHindiMaster --since 5m --region us-east-1
   ```
7. **Resetting DynamoDB Progress:**
   ```bash
   aws dynamodb scan --table-name OGHindiMasterProgress --attributes-to-get id --region us-east-1 --output text --query 'Items[*].id.S' | tr '\t' '\n' | while read id; do
     [ -n "$id" ] && aws dynamodb delete-item --table-name OGHindiMasterProgress --key "{\"id\":{\"S\":\"$id\"}}" --region us-east-1
   done
   ```
