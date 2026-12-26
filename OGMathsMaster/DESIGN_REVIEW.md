# OG MathsMaster — 6-Page Detailed Design & Review Document

**Skill Name:** OG MathsMaster  
**Locale:** `en-IN` · **Invocation Name:** `"o g maths master"`  
**Theme:** **Sprint** (10-question round) · **Champ** (player title)  
**Runtime:** AWS Lambda (Node.js 22.x, `us-east-1`) + Amazon DynamoDB (`OGMathsMasterProgress`)  
**Timezone:** `Asia/Kolkata` (`IST`)

---

## Page 1: Executive Summary & Core Game Modes

### 1.1 Product Vision
**OG MathsMaster** is a fast, voice-only mental math arena on a screenless Echo Plus. It keeps prompts under 10 seconds (One-Breath Rule) and tracks long-term progression via **XP**, **7 Ranks**, **7 Badges**, and an automatic **Weekly Streak Freeze**.

### 1.2 The 4 Game Modes
1. **Speed Arithmetic (`SPEED_ARITHMETIC` — 10-Question Sprint):**
   - *"Speed math"*, *"Quick math"* (also default on *"Yes"* at launch).
   - Addition, subtraction, multiplication, reverse tables, clean integer division, doubles, and halves.
   - **2-Step Rescue (No Shortcut Hints):** Attempt 1 repeats cleanly (*"Almost, Champ! Try again..."*); Attempt 2 reveals the answer and advances.
2. **Real-World Money & Change (`MONEY_CHANGE` — 10-Question Sprint):**
   - *"Money mode"*, *"Rupees"*, *"Shopping math"*.
   - Practical ₹ Rupee totals, change from ₹50/₹100/₹200/₹500, and shortfall problems (spoken as `"rupees"`, never `"₹"`).
3. **Estimation & Bluff Buster (`BLUFF_BUSTER` — 10-Question Sprint):**
   - *"Bluff buster"*, *"True or false"*, *"Estimation"*.
   - Mixes True/False math traps and 2-choice estimation (*"Is 39 plus 44 closer to 80 or 90?"*).
   - **Immediate Reveal:** Skips Attempt 1 on wrong answers—reveals immediately and advances.
4. **Addition Marathon (`ADDITION_MARATHON` — Endless):**
   - *"Addition marathon"*, *"Marathon"*.
   - Starts at a random number and chains `nextMarathonAddend(level)` (*"Start at 12. Plus 7?"* → *"Plus 9?"*) until a miss, tracking `best_marathon` and awarding `+5 XP` per hit.

---

## Page 2: Curated Question Banks & Difficulty Scaling

### 2.1 450 Curated Questions (`data/`)
- `data/curated_speed_arithmetic.json` — **150 questions** (L1: 20, L2: 50, L3: 80)
- `data/curated_money_change.json` — **150 questions** (L1: 20, L2: 50, L3: 80)
- `data/curated_bluff_buster.json` — **150 questions** (L1: 20, L2: 50, L3: 80)
- `src/generators.js` shuffles and draws 10 unique questions per Sprint from the curated bank for the active level, with dynamic generation as fallback.

### 2.2 Levels 1–3 & Auto-Promotion
- **Level 1 (Warm-up):** Add/sub within 50; tables 2, 3, 4, 5, 10; doubles up to 20; ₹50/₹100 multiples of 10.
- **Level 2 (Explorer):** Add/sub within 100; tables 6–9; reverse tables; halves of evens up to 100; ₹100/₹200 multiples of 5.
- **Level 3 (Stretch):** Add/sub within 250; tables up to 12; clean division; doubles up to 75; ₹500 multi-unit change + shortfall.
- **Verbal Switching:** *"Level 1"*, *"Level 2"*, *"Level 3"*.
- **Auto-Promotion:** 2 consecutive Sprints with `score >= 8` promotes `current_level + 1` (capped at Level 3).

---

## Page 3: XP, Ranks, Badges & IST Streak Freeze (`src/progress.js`)

### 3.1 XP & Ranks (Never Decrease)
- `+10 XP` per first-try correct answer
- `+25 XP` bonus for a `10/10` Gold Medal Sprint
- `+15 XP` daily streak bonus on the first Sprint of the IST day
- `+5 XP` per Addition Marathon hit
- **Ranks:** `0` Rookie → `200` Spark → `500` Solver → `900` Strategist → `1400` Calculator → `2000` Math Wizard → `3000` Grandmaster.

### 3.2 Starter Badges (`badges[]`)
- `first_gold` (`10/10` Sprint) · `shopkeeper` (50 Money hits) · `lie_detector` (50 Bluff Buster hits) · `hat_trick` (3 consecutive `>= 8`) · `iron_streak_7` · `iron_streak_30` · `level_3_unlocked`.

### 3.3 IST Streak & Weekly Streak Freeze
- Dates computed in `Asia/Kolkata`. Missing 1 calendar day consumes 1 automatic weekly freeze (`streak_freeze_used_week` as ISO week `YYYY-Www`) instead of resetting `streak_days`.

---

## Page 4: Architecture & DynamoDB Schema

```text
[Echo Plus (en-IN)] ──► [Alexa Console: OG MathsMaster] ──► [Lambda: OGMathsMaster (Node 22.x)]
                                                                       │
                                                                       ▼
                                                        [DynamoDB: OGMathsMasterProgress]
```

- **State Saved Every Turn:** `current_level`, `consecutive_high_scores`, `xp`, `rank`, `streak_days`, `last_played_date`, `streak_freeze_used_week`, `best_streak`, `best_marathon`, `total_sprints`, `last_mode`, `last_mode_scores`, `badges[]`, `mode_stats`.

---

## Page 5: Interaction Model & Routing Guards

- **Custom Intents:** `PlaySpeedMathIntent`, `PlayMoneyModeIntent`, `PlayBluffBusterIntent`, `PlayMarathonIntent`, `SetLevelIntent`, `AnswerNumberIntent` (`AMAZON.NUMBER`), `TrueFalseIntent` (`TrueFalseSlot`).
- **Routing Guards (`src/index.js`):**
  - `AMAZON.YesIntent` → `true` and `AMAZON.NoIntent` → `false` **only** when `active_mode === "BLUFF_BUSTER"` and `currentQuestion.kind === "TRUE_FALSE"`.
  - `AMAZON.RepeatIntent` replays the current question without incrementing `attempt_count`.

---

## Page 6: Testing & Deployment Checklist

- **Unit Tests (`test/engine.test.js`):** Covers all 3 Sprint modes, 2-step rescue, Bluff Buster immediate reveal, `Repeat`, auto-promotion, XP/Ranks/Badges, and IST Streak Freeze.
- **Deployment (`us-east-1`):**
  - Lambda: `OGMathsMaster` (`nodejs22.x`, `DYNAMODB_PERSISTENCE_TABLE_NAME=OGMathsMasterProgress`)
  - Alexa Console: `en-IN`, **Provision your own**, `Build skill` (0 errors), `Test: Development`.
