# AGENT.md — OG GeoMaster Operations & Architecture Guide

Canonical reference for AI agents and developers working on **OG GeoMaster** (`/Users/siva/Documents/Programs/AlexaSkils/OGGeoMaster`).

---

## 1. System Overview & How Everything Connects

```text
[Echo Plus (en-IN)]
       │  (Voice → ASR → Intent + Slots)
       ▼
[Alexa Developer Console]
  • Skill ID: amzn1.ask.skill.cc595aac-df08-42d5-bb5d-2aaaab80e77f
  • Invocation: "world explorer"
  • Interaction Model: alexa/interactionModel.json
  • Endpoint: AWS Lambda ARN (us-east-1)
       │
       ▼
[AWS Lambda: OGGeoMaster (Node.js 22.x, us-east-1)]
  • ARN: arn:aws:lambda:us-east-1:552129240290:function:OGGeoMaster
  • Handler: src/index.handler
  • Env Var: DYNAMODB_PERSISTENCE_TABLE_NAME=OGGeoMasterProgress
       │
       ▼
[Amazon DynamoDB: OGGeoMasterProgress (us-east-1)]
  • Partition Key: id (String)
  • Stores per-country mastery: { country_mastery: { [id]: { hits, misses } } }
```

---

## 2. Deployment Workflow (Mac → CloudShell → Lambda & Alexa)

### A. Updating Backend Code or Data (`src/` or `data/`)
1. **On Mac:**
   ```bash
   cd /Users/siva/Documents/Programs/AlexaSkils/OGGeoMaster && zip -qr geodata.zip package.json src data
   ```
2. **In AWS CloudShell (`us-east-1`):**
   - Run `rm -f ~/geodata.zip`
   - Upload `geodata.zip` via **Actions → Upload file**
   - Run:
     ```bash
     rm -rf /tmp/geofix && mkdir -p /tmp/geofix && cd /tmp/geofix && \
     unzip -oq ~/oggeomaster_full.zip && \
     unzip -oq ~/geodata.zip && \
     zip -qr ~/oggeomaster_full.zip package.json node_modules src data && \
     aws lambda update-function-code \
       --function-name OGGeoMaster \
       --zip-file fileb://$HOME/oggeomaster_full.zip \
       --region us-east-1
     ```

### B. Updating Interaction Model (`alexa/interactionModel.json`)
1. Open [Alexa Developer Console](https://developer.amazon.com/alexa/console/ask) → **OG GeoMaster** → **Interaction Model → JSON Editor**.
2. Upload/paste `alexa/interactionModel.json`, click **Save** → **Build skill**.

---

## 3. Gotchas & Troubleshooting
1. **Short-word false matches (`<= 4` chars):** `src/matcher.js` uses exact/token matching only for `<= 4` chars so *Iran* ≠ *Iraq* and *Mali* ≠ *Malé*. Add `en-IN` mishearings to `aliases[]` (e.g., `"malay"`, `"maale"` for *Malé*).
2. **Slot collision:** `TrueFalseIntent` uses `tfAnswer` (`TrueFalseSlot`), while `AnswerIntent` uses `answer` (`AMAZON.SearchQuery` with carrier `"answer {answer}"`).
3. **CloudShell `/tmp/` resets:** Always keep `~/oggeomaster_full.zip` in `~/` and run `rm -rf /tmp/geofix` before unzipping.
4. **View Logs:** `aws logs tail /aws/lambda/OGGeoMaster --since 5m --region us-east-1`
