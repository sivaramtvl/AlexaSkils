# AGENT.md — OG MathsMaster

Developer & deployment notes for `OGMathsMaster/`.

---

## Runtime & AWS Wiring
- **Lambda:** `OGMathsMaster` (`nodejs22.x`, `us-east-1`), role `OGHindiMasterLambdaRole`
- **DynamoDB:** `OGMathsMasterProgress` (`id` String), env var `DYNAMODB_PERSISTENCE_TABLE_NAME=OGMathsMasterProgress`
- **Skill ID:** `amzn1.ask.skill.5ef74a52-edd3-4234-97a6-53a7a52e9bb1`
- **Dependencies:** `ask-sdk-core`, `ask-sdk-dynamodb-persistence-adapter`, `aws-sdk` (explicitly listed since Node.js 22.x does not pre-bundle AWS SDK v2).

## CloudShell Deploy / Code Update
```bash
rm -f ~/maths_code.zip # upload fresh zip with package.json, src/, data/
rm -rf /tmp/mathsfix && mkdir -p /tmp/mathsfix
unzip -qo ~/ogmathsmaster_full.zip -d /tmp/mathsfix
rm -rf /tmp/mathsfix/src /tmp/mathsfix/data
unzip -qo ~/maths_code.zip -d /tmp/mathsfix
(cd /tmp/mathsfix && zip -qr ~/ogmathsmaster_full.zip package.json node_modules src data)
aws lambda update-function-code --function-name OGMathsMaster \
  --zip-file fileb://$HOME/ogmathsmaster_full.zip --region us-east-1
```

## Key Design Rules & Gotchas
1. **No `"₹"` in SSML:** Always write `"rupees"` in prompts and reveals.
2. **Rescue Behavior:** `SPEED_ARITHMETIC` and `MONEY_CHANGE` repeat cleanly on Attempt 1 (no shortcut tips); `BLUFF_BUSTER` skips Attempt 1 and reveals immediately.
3. **Include `data/` in Zip:** All three `curated_*.json` files must be present in the Lambda zip (`src/generators.js` loads them at cold start).
4. **IST Dates Only:** All streak and weekly freeze calculations use `Asia/Kolkata`.
5. **Companion UI:** `MyAlexaApi/src/services/skillsService.js` reads `OGMathsMasterProgress` for `GET /v1/maths/summary` (with a `ScanCommand` fallback because Alexa issues a separate `userId` per skill).
6. **Local Node Caveat:** Do not run `npm install` or `node --test` locally on macOS Node v26.3.1 (`SIGABRT`); package/test inside CloudShell (`nodejs22.x`).
