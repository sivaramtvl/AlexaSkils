# OG MathsMaster

Voice-only `en-IN` Alexa Custom Skill for fast mental math practice on an Echo Plus — built around the **Sprint** (10-question round) and **Champ** theme.

---

## Quick Facts

- **Invocation Name:** `"o g maths master"` (`en-IN`)
- **Lambda Function:** `OGMathsMaster` (`nodejs22.x`, `us-east-1`)
- **DynamoDB Table:** `OGMathsMasterProgress` (partition key `id` String)
- **Env Var:** `DYNAMODB_PERSISTENCE_TABLE_NAME=OGMathsMasterProgress`
- **Timezone:** `Asia/Kolkata` (IST) for `last_played_date` and weekly streak freeze

---

## Game Modes

1. **Speed Math (`SPEED_ARITHMETIC`):** 10-question mental arithmetic Sprint (add/sub, tables, reverse tables, division, doubles/halves). Attempt 1 repeats cleanly with no shortcut hints; Attempt 2 reveals and advances.
2. **Money Mode (`MONEY_CHANGE`):** Practical `₹` rupee problems (spoken as `"rupees"`, never `"₹"`). Same 2-step rescue.
3. **Bluff Buster (`BLUFF_BUSTER`):** True/False math traps and 2-choice estimation. Immediate reveal on wrong guesses.
4. **Addition Marathon (`ADDITION_MARATHON`):** Continuous addition climb tracking best run score.

---

## Levels & Progression

- **Levels 1–3:** Switch verbally (`"level 1"`, `"level 2"`, `"level 3"`). Two consecutive Sprints with `score >= 8` auto-promote up to Level 3.
- **Question Bank:** 450 curated questions under `data/` (`curated_speed_arithmetic.json`, `curated_money_change.json`, `curated_bluff_buster.json` — 150 per mode: `L1=20`, `L2=50`, `L3=80`).
- **Ranks & Badges:** XP climbs from `Rookie` → `Spark` → `Solver` → `Strategist` → `Calculator` → `Math Wizard` → `Grandmaster`, with 7 badges and an IST weekly streak freeze.

---

## Structure

```text
OGMathsMaster/
├── package.json
├── alexa/interactionModel.json
├── data/
│   ├── curated_speed_arithmetic.json
│   ├── curated_money_change.json
│   └── curated_bluff_buster.json
├── src/
│   ├── index.js        # Lambda handler & intent routing
│   ├── engine.js       # State machine (Sprint modes, Marathon, rescue, levels)
│   ├── generators.js   # Curated bank loader + dynamic fallback + nextMarathonAddend()
│   └── progress.js     # XP, ranks, badges, IST streak & weekly freeze
├── test/engine.test.js
└── DESIGN_REVIEW.md
```
