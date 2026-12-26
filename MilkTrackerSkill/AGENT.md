# AGENT.md — MilkTrackerSkill

Developer & deployment notes for `MilkTrackerSkill/`.

---

## Runtime & AWS Wiring
- **Lambda:** `MilkTrackerSkill` (`nodejs22.x`, `us-east-1`), role `OGHindiMasterLambdaRole`
- **DynamoDB:** `MilkTracker` (composite key: `householdId` HASH, `sk` RANGE)
- **Skill ID:** `amzn1.ask.skill.de72a56f-bdd7-4464-b0ce-984ebaed315b`
- **Shared Household Key:** Always uses `householdId: "home"` to match `MyAlexaConfig` and **SPV Alexa** (`MyAlexaApi`).

## Key Rules & Gotchas
1. **Idempotent Date Keys:** Upsert `DATE#YYYY-MM-DD` so logging twice for the same date overwrites cleanly with zero duplicates.
2. **Preserve `price_at_date`:** On updates to an existing `DATE#` item, preserve its stored `price_at_date` instead of overwriting with `CONFIG.default_price_per_packet` so historical bills never drift.
3. **IST Date Math:** Always resolve `"today"` and `"yesterday"` using `Asia/Kolkata`.
4. **`source` Field:** Write `source: "alexa"` from this Lambda; `MyAlexaApi` writes `source: "ui"`. The SPV Alexa calendar day editor displays the source.
5. **CloudShell Packaging:** Keep `aws-sdk` / `@aws-sdk/*` bundled in `node_modules/` when deploying to `nodejs22.x`.
