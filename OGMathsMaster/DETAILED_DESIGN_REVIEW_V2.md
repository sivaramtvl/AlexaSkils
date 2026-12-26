# OG MathsMaster — Detailed Design Review (v2)

**Scope:** Revised end-to-end architecture covering the **Echo Plus (`en-IN`) Voice Skill**, **900-question curated bank (Levels 1–4)**, **`mastered_ids` non-repeat tracking**, **`MyAlexaApi` REST integration**, and the upgraded **SPV Alexa Companion Dashboard** (`MyAlexa/`).  
**Target Device:** Screenless Amazon Echo Plus (`en-IN`) + Android WebView APK / PWA (**SPV Alexa**).  
**Identifiers:** AWS Account ID, Lambda ARN, and Alexa Skill ID are redacted for safe sharing.

---

## Page 1 — Executive Summary & 3-Layer Architecture

**OG MathsMaster** delivers brisk mental-math practice on Echo Plus using the **Sprint** (10-question round) and **Champ** theme—distinct from *World Explorer*'s *Flight / Captain* theme and *OG HindiMaster*'s *Magic Doors*.

### 3-Layer Architecture

```text
  [Echo Plus (en-IN)] ──► OGMathsMaster Lambda (nodejs22.x, ask-sdk-core)
                                  │
                                  ▼
                     DynamoDB: OGMathsMasterProgress
                     (PK: id | xp, rank, level 1–4, mastered_ids, mode_stats)
                                  ▲
  [SPV Alexa APK/PWA] ──► MyAlexaHttpApi (JWT) ──► MyAlexaApi Lambda
  (Home / Skills / Help)  (Cognito: MyAlexaUsers)   └── GET /v1/maths/summary
```

### Runtime Stack & Redacted AWS Resources
| Component | Value |
| :--- | :--- |
| Invocation Phrase | `"o g maths master"` (`en-IN`) |
| Lambda Function | `OGMathsMaster` (`nodejs22.x`, `us-east-1`, ARN: `arn:aws:lambda:us-east-1:<ACCOUNT_ID>:function:OGMathsMaster`) |
| DynamoDB Table | `OGMathsMasterProgress` (partition key `id` String, env var `DYNAMODB_PERSISTENCE_TABLE_NAME`) |
| Skill ID | `amzn1.ask.skill.<REDACTED_SKILL_ID>` |
| IAM Role | `OGHindiMasterLambdaRole` (shared across household Lambdas) |
| Dependencies | `ask-sdk-core`, `ask-sdk-dynamodb-persistence-adapter`, `aws-sdk` (explicitly bundled for Node.js 22.x) |
| Timezone | `Asia/Kolkata` (IST) for all `last_played_date`, streak & weekly freeze calculations |

---

## Page 2 — 900-Question Curated Bank & Non-Repeat Engine

### Curated Bank Distribution (`data/curated_*.json`)
All three Sprint modes now share a balanced **300-question finite bank** across **Levels 1–4** (**900 unique curated questions total**), validated with zero duplicate IDs or prompts:

| Mode | File | L1 | L2 | L3 | L4 | Total |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: |
| **Speed Math** | `curated_speed_arithmetic.json` | 20 | 50 | 80 | 150 | **300** |
| **Money Mode** | `curated_money_change.json` | 20 | 50 | 80 | 150 | **300** |
| **Bluff Buster** | `curated_bluff_buster.json` | 20 | 50 | 80 | 150 | **300** |
| **Total Curated** | | **60** | **150** | **240** | **450** | **900** |

- **Addition Marathon** is the only intentionally endless mode (100% dynamically generated via `nextMarathonAddend()`).

### Level Scaling (1–4)
- **Level 1 (Warm-up):** Add/sub within 50; tables 2, 3, 4, 5, 10; doubles up to 20; money totals/change from ₹50/₹100; basic T/F & round to nearest 10.
- **Level 2 (Explorer):** Add/sub within 100; tables 6–9; reverse tables; halves of evens up to 100; 2–3 item change from ₹100/₹200; off-by-1/2 T/F traps & 2-choice estimation.
- **Level 3 (Stretch):** Add/sub within 250; tables up to 12; clean division; doubles up to 75; multi-unit buys & change from ₹500 + shortfall; multi-step T/F & 2-digit estimation.
- **Level 4 (Mastery):** 3-digit add/sub up to 1,000; tables 13–25; larger clean divisions; squares `11²–25²`; doubles/halves up to 920; ₹1,000 change, discounts, bill-splitting & 3-digit estimation traps.

### `mastered_ids` Non-Repeat Tracking (`src/generators.js` + `src/engine.js`)
- On every **correct** curated answer matching `/^(arith|money|bluff)_l\d+_\d+$/`, the question ID is appended to `state.mastered_ids`.
- **Missed questions are NOT added**, so they automatically resurface in future Sprints until mastered.
- `generateSprint(mode, level, masteredIds)` filters out `mastered_ids` first, Fisher-Yates shuffles unseen curated questions, and takes up to 10.
- If fewer than 10 unseen curated items remain in that `(mode, level)`, the remaining slots are filled with freshly generated dynamic questions (deduped by prompt) so Sprints never return fewer than 10 questions or hit an empty error.

---

## Page 3 — Voice UX, Game Modes, Thinking Wait & Progression

### 1. The 4 Game Modes
| Mode | Voice Triggers | Rescue Rule |
| :--- | :--- | :--- |
| **Speed Math** | `"speed math"`, `"arithmetic"`, `"quick math"` | 2-step clean repeat (Attempt 1 repeats with no shortcut tips; Attempt 2 reveals & advances). |
| **Money Mode** | `"money"`, `"money mode"`, `"shopping math"`, `"rupees"` | Same 2-step clean repeat. Always speaks `"rupees"`, never `"₹"`. |
| **Bluff Buster** | `"bluff buster"`, `"play bluff buster"`, `"bluff"`, `"true or false"`, `"math traps"` | **Immediate reveal** on wrong guess (skips Attempt 1 on 50/50 questions). Accepts True/False, Yes/No, or Bluff. |
| **Addition Marathon** | `"addition marathon"`, `"marathon"`, `"play marathon"` | Endless running sum (`+5 XP` per hit); ends on first miss and saves `best_marathon`. |

### 2. Thinking Wait Experience (~28–40 Seconds)
- **Normal Question (`thinkingReprompt`):**
  - `0–8s`: Initial Echo Plus listening window (zero delay when answering fast).
  - `8–16s`: Silent `<break time="8s"/>` pause.
  - `16–20s`: Gentle reminder: *"Take your time, Champ! \<prompt\>"*.
  - `20–28s`: Second 8-second listening window.
- **`WaitIntent` (`"wait"`, `"hold on"`, `"give me a second"`, `"more time"`, `"still thinking"`):**
  - Speaks *"Take your time, Champ!"* + `<break time="10s"/>` + *"Ready? \<prompt\>"* + full `thinkingReprompt`, giving **~40 seconds total** (and can be repeated).

### 3. Anti-Repeat Champ Praise Pool (`pickPraise`)
Replaced hardcoded `"Nice!"` with **15 rotating Champ praises** avoiding the last 4 used:
- *Boom!, Nailed it!, Spot on!, Lightning fast!, Sharp!, Bullseye!, Crushed it!, Super sharp!, Brilliant!, Awesome, Champ!, Way to go!, Too easy!, On fire!, Bingo!, Genius!*
- Tracks `session.run_streak` and announces **`"3 in a row!"`**, **`"6 in a row!"`**, **`"9 in a row!"`**.

### 4. XP, Ranks, Auto-Promotion & Badges
- **XP Sources (no hard cap):** `+10 XP` per first-try Sprint hit · `+25 XP` bonus for `10/10` · `+15 XP` first Sprint of the IST day · `+5 XP` per Marathon hit.
- **Rank Ladder:** `0` Rookie → `200` Spark → `500` Solver → `900` Strategist → `1,400` Calculator → `2,000` Math Wizard → **`3,000` Grandmaster**.
- **Auto-Promotion:** 2 consecutive Sprints with `score >= 8` promotes `current_level + 1` (up to **Level 4**). Verbal switching (`"level 1"`–`"level 4"`) resets `consecutive_high_scores = 0`.
- **IST Streak Freeze:** Missing 1 day (`diffDays === 2`) auto-consumes a weekly freeze (`streak_freeze_used_week`) to preserve `streak_days`.
- **7 Badges:** `first_gold` (`9+/10`), `shopkeeper` (50 Money hits), `lie_detector` (50 Bluff hits), `hat_trick` (3 Sprints ≥ 8), `iron_streak_7`, `iron_streak_30`, `level_3_unlocked`.

---

## Page 4 — `en-IN` ASR Engineering Lessons

1. **Never Score `AMAZON.FallbackIntent` as Wrong:**
   - Previously `FallbackIntent` routed into `AnswerIntentHandler` with `input = ""`, which caused Bluff Buster (immediate reveal) to mark every unrecognized utterance wrong and skip ahead.
   - Now `FallbackIntentHandler` is separate and re-prompts cleanly (*"I didn't quite catch that — say True or False, or Yes or No."*) without burning the question.
2. **Canonical Slot Resolution (`getResolvedSlotValue`):**
   - Always reads `resolutionsPerAuthority[0].values[0].value.name` before falling back to raw slot text, so synonyms resolve reliably.
3. **`en-IN` Bluff Buster Synonyms & Samples:**
   - `TrueFalseSlot` includes `true` (`right`, `correct`, `yes`, `yeah`, `yep`, `truth`, `through`) and `false` (`wrong`, `incorrect`, `no`, `nope`, `bluff`, `lie`, `falls`, `fault`, `faults`).
   - `PlayBluffBusterIntent` expanded with `"play bluff buster"`, `"bluff blaster"`, `"bluff master"`, `"bluff"`, `"math traps"`.
   - `AMAZON.YesIntent` / `NoIntent` map to `true` / `false` **only** when `active_mode === 'BLUFF_BUSTER'` and `currentQ.kind === 'TRUE_FALSE'`.
4. **No `"₹"` in SSML:**
   - Always write `"rupees"` in prompts and reveals so `en-IN` TTS never reads the symbol awkwardly.

---

## Page 5 — DynamoDB Schema, `MyAlexaApi` & SPV Alexa Dashboard

### DynamoDB Schema (`OGMathsMasterProgress`)
```json
{
  "id": "amzn1.ask.account.<REDACTED_USER_ID>",
  "attributes": {
    "current_level": 2,
    "consecutive_high_scores": 0,
    "xp": 335,
    "rank": "Spark",
    "streak_days": 1,
    "best_streak": 1,
    "last_played_date": "2026-12-26",
    "streak_freeze_used_week": null,
    "total_sprints": 3,
    "total_correct": 30,
    "total_answered": 31,
    "last_mode": "MONEY_CHANGE",
    "last_mode_scores": { "SPEED_ARITHMETIC": 10, "MONEY_CHANGE": 9, "BLUFF_BUSTER": null },
    "best_marathon": 10,
    "badges": ["first_gold"],
    "mastered_ids": ["arith_l2_01", "money_l2_04"],
    "mode_stats": {
      "SPEED_ARITHMETIC": { "correct": 11, "answered": 11 },
      "MONEY_CHANGE": { "correct": 19, "answered": 20 },
      "BLUFF_BUSTER": { "correct": 0, "answered": 0 }
    }
  }
}
```

### `MyAlexaApi` Integration (`GET /v1/maths/summary`)
- Reads `OGMathsMasterProgress` with `GetCommand` → `ScanCommand` fallback (for per-skill Alexa `userId`).
- Computes `mastered_counts`:
  ```json
  {
    "SPEED_ARITHMETIC": 11,
    "MONEY_CHANGE": 19,
    "BLUFF_BUSTER": 0,
    "total": 30,
    "bank_total": 900,
    "per_mode_total": 300,
    "mode_totals": {
      "SPEED_ARITHMETIC": 300,
      "MONEY_CHANGE": 300,
      "BLUFF_BUSTER": 300
    }
  }
  ```

### SPV Alexa Dashboard (`MyAlexa/web/preview.html`)
1. **Hero Card:** **`335 XP`**, `Level 2` pill, rank & streak (`Spark · 1d streak`), and **next-rank progress bar** (`335 / 500 XP · 165 XP to Solver`).
2. **3-Column KPI Strip:** **Bank** (`30/900`, falls back to `Math.max(mastered_ids, Math.min(correct, modeTotal))` for pre-tracking Sprints) · **Accuracy** (`97%`) · **Sprints** (`3`).
3. **Mode Progress Card (All 4 Modes):**
   - **Speed Math**, **Money Mode**, **Bluff Buster** — colored dot, `Last: X/10` pill, `correct / answered (pct%) · Bank: X / 300`, and color-coded accuracy bar.
   - **Addition Marathon** — `Best: 10 in a row`.
4. **Trophy Room (7 Badges, 2-Column Grid):** Human-readable cards highlighting unlocked badges in emerald (`✓ Unlocked`) and showing live progress hints on locked ones (`19 / 50 Money hits`, `0 / 50 Bluff hits`, `1 / 7 days`, `Currently Level 2`).
5. **Voice Commands & Help:** Dedicated button opens `#tab-help` scrolled directly to **OG MathsMaster**.

---

## Page 6 — Operations, Deployment & Verification Checklist

### 1. Alexa Developer Console Status
- Already updated and built cleanly (**16 intents**, **0 errors / 0 warnings**, `Latest (3)`, includes `WaitIntent` and expanded `PlayBluffBusterIntent` / `TrueFalseIntent` / `TrueFalseSlot` synonyms).

### 2. AWS CloudShell Deployment (`nodejs22.x`)
- Keep `aws-sdk` explicitly in `OGMathsMaster/package.json` `dependencies`.
- Re-run `npm install --omit=dev` inside `/tmp/mathsfix` whenever `package.json` changes.
- Always include the full `data/` directory (`curated_speed_arithmetic.json`, `curated_money_change.json`, `curated_bluff_buster.json`) in the zip.
- Safe update pattern:
  ```bash
  rm -f ~/maths_update.zip   # before uploading fresh zip
  rm -rf /tmp/mathsfix && mkdir -p /tmp/mathsfix
  unzip -qo ~/ogmathsmaster_full.zip -d /tmp/mathsfix
  rm -rf /tmp/mathsfix/src /tmp/mathsfix/data
  unzip -qo ~/maths_update.zip -d /tmp/mathsfix
  (cd /tmp/mathsfix && zip -qr ~/ogmathsmaster_full.zip package.json node_modules src data)
  aws lambda update-function-code --function-name OGMathsMaster \
    --zip-file fileb://$HOME/ogmathsmaster_full.zip --region us-east-1
  ```

### 3. Verification Checklist Before Freezing v2
- [ ] **900-Question Integrity:** All 3 JSON files parse cleanly with exact counts (`L1: 20, L2: 50, L3: 80, L4: 150` each) and zero duplicate IDs or prompts.
- [ ] **Non-Repeat (`mastered_ids`):** Answering 2 consecutive Sprints in the same `(mode, level)` serves fresh unseen curated questions first and fills any remainder dynamically.
- [ ] **Thinking Wait & `WaitIntent`:** Pausing silently gives ~28–30s; saying `"hold on"` / `"wait"` grants ~40s total.
- [ ] **Bluff Buster Matching:** `"play bluff buster"` launches reliably; `"true"`/`"false"`/`"bluff"`/`"yes"`/`"no"` score accurately; unrecognized speech hits `FallbackIntentHandler` without marking wrong.
- [ ] **Level 4 Switching:** Saying `"level 4"` switches cleanly across all 3 Sprint modes (`Speed Math`, `Money Mode`, `Bluff Buster`).
- [ ] **Praise Rotation & Marathon:** Hits rotate across all 15 Champ praises with `3/6/9 in a row!` callouts; Marathon updates `best_marathon` and awards `+5 XP` per hit.
- [ ] **SPV Alexa Parity:** After deploying updated `OGMathsMaster` and `MyAlexaApi`, confirm `Bank: X/900`, `X / 300` per mode, Rank XP bar, and Trophy Room render live with zero errors.
