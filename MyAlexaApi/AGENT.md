# AGENT.md — MyAlexaApi

Developer & deployment notes for `MyAlexaApi/`.

---

## AWS Resources (`us-east-1`)
- **Lambda:** `MyAlexaApi` (`nodejs22.x`, handler `src/apiHandler.handler`, role `OGHindiMasterLambdaRole`)
- **API Gateway HTTP API:** `MyAlexaHttpApi`, ID `mwms9rxcea` (`https://mwms9rxcea.execute-api.us-east-1.amazonaws.com`)
- **Cognito User Pool:** `MyAlexaUsers`, ID `us-east-1_g5IQowUPi`, Public App Client `2ej9i0ub66o9698mgq9j4pap8t` (self-registration disabled)
- **Household Users:** `Sivaram` (`admin`) and `Pavithraa` (`member`), both mapped to `householdId: "home"` in `MyAlexaConfig`.

## Critical Gotchas
1. **Explicit HTTP API Routes for CORS (NO `ANY` with JWT!):**
   - Never use `ANY /v1/{proxy+}` with a JWT authorizer — API Gateway rejects browser `OPTIONS` preflight requests with `401`.
   - Always keep explicit JWT-authorized routes for `GET`, `PUT`, `POST`, and `DELETE` `/v1/{proxy+}` so `OPTIONS` returns `HTTP 204` via `CorsConfiguration`.
2. **Per-Skill Alexa `userId` Fallback:**
   - Alexa generates a distinct `amzn1.ask.account...` ID per skill, so `MyAlexaConfig.alexa_user_id` only matches one skill.
   - `src/services/skillsService.js` tries `GetCommand` first and falls back to `ScanCommand` (picking the item with the most attribute keys) — safe for a single-household table.
3. **`authContext.js` Import Path:** Must be `require('./db')` (same `src/` directory).
4. **Return `paid` in `GET /v1/milk`:** `milkService.getMilkRange()` fetches `PAID#YYYY-MM` so reloading SPV Alexa restores paid-month badges.
5. **Preserve `price_at_date`:** `putMilkDate()` only applies `default_price_per_packet` (default `22`) when creating a brand-new `DATE#` row.

## Build & Deploy (Local → CloudShell)
1. **Local Mac:**
   ```bash
   cd /Users/siva/Documents/Programs/AlexaSkils/MyAlexaApi && rm -f myalexa_backend.zip && zip -qr myalexa_backend.zip package.json src
   ```
2. **CloudShell:** Delete old `~/myalexa_backend.zip`, upload the new zip, then merge with `node_modules/` and deploy:
   ```bash
   test -f ~/myalexa_backend.zip || { echo "Upload myalexa_backend.zip first!"; exit 1; }
   rm -rf /tmp/myalexafix && mkdir -p /tmp/myalexafix
   unzip -qo ~/myalexa_api_full.zip -d /tmp/myalexafix
   rm -rf /tmp/myalexafix/src
   unzip -qo ~/myalexa_backend.zip -d /tmp/myalexafix
   rm -f ~/myalexa_api_full_new.zip
   (cd /tmp/myalexafix && zip -qr ~/myalexa_api_full_new.zip package.json node_modules src)
   mv ~/myalexa_api_full_new.zip ~/myalexa_api_full.zip
   aws lambda update-function-code --function-name MyAlexaApi \
     --zip-file fileb://$HOME/myalexa_api_full.zip --region us-east-1 > /dev/null
   ```
