# OG HindiMaster — Detailed Design Review (v2)

**Scope:** Revised end-to-end architecture covering the **Echo Plus (`en-IN`) Voice Skill**, **`MyAlexaApi` REST integration**, and the new **SPV Alexa Companion Dashboard** (`MyAlexa/`).  
**Target Device:** Screenless Amazon Echo Plus (`en-IN`) + Android WebView APK / PWA (**SPV Alexa**).  
**Identifiers:** AWS Account ID, Lambda ARN, and Alexa Skill ID are redacted for safe sharing.

---

## Page 1 — Executive Summary & 3-Layer Architecture

**OG HindiMaster** teaches spoken Hindi vocabulary through short, interactive audio adventures (*Magic Doors*), backed by spaced-repetition quizzes, rotating Hindi appreciations, dual profiles (Kid Default vs. Admin), and a rich companion dashboard in **SPV Alexa**.

### 3-Layer Architecture

```text
  [Echo Plus (en-IN)] ──► OGHindiMaster Lambda (nodejs22.x, ask-sdk-core)
                                  │
                                  ▼
                     DynamoDB: OGHindiMasterProgress
                     (PK: id | Dual profiles: default + profiles.admin)
                                  ▲
  [SPV Alexa APK/PWA] ──► MyAlexaHttpApi (JWT) ──► MyAlexaApi Lambda
  (Home / Skills / Help)  (Cognito: MyAlexaUsers)   ├── src/data/hindi_words.json (1,195 words)
                                                    └── GET /v1/hindi/summary
```

### Core Design Principles
- **Voice-first speed:** Fast, encouraging game loop on Echo Plus (One-Breath Rule, gentle phonetic hints, no clutter).
- **Screen-complementary UI:** **SPV Alexa** renders what a speaker cannot show—the 15-Short progress map, **Words to Revise** with Devanagari script, and the Trophy Room.
- **Zero-risk testing:** Separate `profiles.admin` record lets parents jump directly to any Level/Short/Scene without touching Vinay's daily progress.
- **Timezone discipline:** Every `last_played_date` and streak check uses `Asia/Kolkata` (IST).

### Runtime Stack & Redacted AWS Resources
| Component | Value |
| :--- | :--- |
| Invocation Phrase | `"o g hindi master"` (`en-IN`) |
| Lambda Function | `OGHindiMaster` (`nodejs22.x`, `us-east-1`, ARN: `arn:aws:lambda:us-east-1:<ACCOUNT_ID>:function:OGHindiMaster`) |
| DynamoDB Table | `OGHindiMasterProgress` (partition key `id` String, env var `DYNAMODB_PERSISTENCE_TABLE_NAME`) |
| Skill ID | `amzn1.ask.skill.<REDACTED_SKILL_ID>` |
| IAM Role | `OGHindiMasterLambdaRole` (shared across household Lambdas) |
| Dependencies | `ask-sdk-core`, `ask-sdk-dynamodb-persistence-adapter`, `aws-sdk` (explicitly bundled for Node.js 22.x) |

---

## Page 2 — Curriculum, Content Pipeline & SSML

### Content Scale
- **Word Bank:** **1,195 indexed words** across **10 levels** (`data/words_level_1.json` through `words_level_10.json`, ~120 words per level).
- **Magic Doors Shorts:** **150 Shorts** (15 Shorts per level × 10 levels), stored under `data/shorts/l<level>_s<short>.json`.
- **Appreciations:** **40 Hindi praise phrases** (`data/appreciations.json`, `app_01`–`app_40`) with English meanings for *"What does that mean?"*.

### Structure of Each Short
1. **10 Teaching Scenes:** Parrot-whisper style Hindi introductions embedding Devanagari inside `<lang xml:lang="hi-IN">` SSML tags with slowed prosody (`90%`) and breathing pauses:
   ```xml
   <break time="300ms"/><lang xml:lang="hi-IN"><prosody rate="90%">नमस्ते</prosody></lang><break time="300ms"/>
   ```
2. **4 Recall Lock Questions (Shuffled):** Immediately after Scene 10, 4 words from the Short are tested in **randomized order on every run** so memorization relies on real recall rather than fixed sequencing.

### Anti-Repeat Appreciation Engine (`pickAppreciation`)
- Tracks `recent_appreciations` (last 3 IDs used) in DynamoDB.
- Selects a fresh Hindi praise phrase from the remaining 37 entries and stores `last_appreciation_id` so asking *"What does that mean?"* translates the exact phrase just spoken.

---

## Page 3 — Voice UX, Game Modes & Admin Super-Privilege

### 1. Default Kid Profile (`Vinay`)
Every `"Alexa, open o g hindi master"` enters the default profile automatically.

| Mode / Intent | Trigger Examples | Behavior |
| :--- | :--- | :--- |
| **Smart Daily Launch** | `"open o g hindi master"` | Greets with IST streak, resumes mid-Short, launches next Short, or cues the **Boss Quiz** after Short 15. |
| **Magic Doors** | `"play magic doors"`, `"yes"` | 10 teaching scenes + 4 shuffled Recall Lock questions. Marks Short completed and advances `current_short`. |
| **Revision Mode** | `"revise level 1"`, `"revise all"` | Hands-free 5-word audio flashcards. |
| **Test Mode** | `"test mode"`, `"quiz me"` | 10-word recall quiz prioritizing **highest `misses` first**. |
| **Boss Quiz** | Auto-queued after Short 15 (`pending_level_quiz: true`) | 10-word level gate sorting weakly recalled words first; passing unlocks the next level and appends to `passed_levels`. |
| **Helpful Controls** | `"repeat"`, `"what does that mean?"`, `"stop"` | Replays prompt, explains last Hindi appreciation, or saves and exits cleanly. |
| **Backward-Only Reset** | `"reset progress to level 1 short 1"` | Only allows backward resets and requires explicit `"Yes"` / `"No"` confirmation. |

### 2. Admin Profile (Super-Privilege Testing)
- **Activation:** `"admin profile"` or `"open magic doors as admin profile"`.
- **Isolation:** `src/index.js` returns and saves the entire `raw.profiles.admin` object independently, scoping `current_level`, `current_short`, `word_mastery`, `completed_shorts`, `recent_appreciations`, `last_played_date`, and `streak_days` completely away from Vinay's top-level `attributes`.
- **Unrestricted Jump:** Can jump forward or backward to **any Level (1–10), Short (1–15), or specific leaf/scene** immediately with zero confirmation (e.g., `"jump to level 7 short 5"`).
- **Exit:** `"switch to default profile"`.

### 3. Workspace Code Layout
```text
OGHindiMaster/
├── package.json
├── alexa/interactionModel.json
├── data/
│   ├── appreciations.json
│   ├── words_level_1.json ... words_level_10.json
│   └── shorts/l1_s01.json ... l10_s15.json
├── src/
│   ├── index.js        # Handlers, dual-profile routing, persistence wrapper
│   ├── engine.js       # State machine (Magic Doors, Boss, Test, Revision, Admin)
│   └── matcher.js      # Canonical + phonetic normalization matcher
└── test/engine.test.js
```

---

## Page 4 — ASR Matching & `en-IN` Engineering Lessons

Several hard-won Echo Plus (`en-IN`) issues shaped the current matcher and interaction model:

1. **Read Canonical Slot Resolution First (`HindiWordSlot`):**
   - Always check `resolutionsPerAuthority[0].values[0].value.name` before falling back to raw slot text, so Alexa's synonym normalization works reliably.
2. **`AMAZON.SearchQuery` Carrier Phrase Requirement:**
   - Bare `"{word}"` with `AMAZON.SearchQuery` fails interaction model build validation. Always wrap with a carrier phrase such as `"answer {word}"`.
3. **Short-Word Phonetic Normalization (`<= 4` chars):**
   - `en-IN` ASR frequently transliterates short Hindi words into English homophones or doubled vowels (e.g., **`hum` ↔ `home`**, **`mera` ↔ `meraa`**, **`tera` ↔ `thera`**).
   - `phoneticNormalize` runs on all word lengths alongside controlled 1-edit token matching for 3–4 char words (paired with curated `accepted_phonetics[]` per word) rather than blind fuzzy matching.
4. **Data-Import Guardrails (`import_shorts.py`):**
   - Bold markdown markers (`**word**`) must be matched *before* stripping `*` during Short generation, ensuring target words aren't silently dropped from scenes.
5. **Shuffled Recall Lock:**
   - Recall questions shuffle on every run so repeated Short attempts test memory instead of position.
6. **Weak-Spot Feedback Loop:**
   - Every miss increments `word_mastery[id].misses` and keeps the word at the top of **Boss Quiz** and **Test Mode** sorting queues until consistently recalled.

---

## Page 5 — DynamoDB Schema, `MyAlexaApi` & SPV Alexa Dashboard

### DynamoDB Schema (`OGHindiMasterProgress`)
```json
{
  "id": "amzn1.ask.account.<REDACTED_USER_ID>",
  "attributes": {
    "current_level": 1,
    "current_short": 5,
    "streak_days": 2,
    "last_played_date": "2026-12-26",
    "pending_level_quiz": false,
    "passed_levels": [],
    "completed_shorts": ["l1_s01", "l1_s02", "l1_s03", "l1_s04"],
    "last_appreciation_id": "app_14",
    "recent_appreciations": ["app_07", "app_23", "app_14"],
    "word_mastery": {
      "namaste": { "hits": 3, "misses": 0, "last_seen": "2026-12-24" },
      "alvida":  { "hits": 1, "misses": 2, "last_seen": "2026-12-26" }
    },
    "profiles": {
      "admin": {
        "current_level": 1,
        "current_short": 6,
        "streak_days": 0,
        "last_played_date": null,
        "completed_shorts": [],
        "recent_appreciations": [],
        "word_mastery": {}
      }
    }
  }
}
```

### `MyAlexaApi` Integration (`GET /v1/hindi/summary`)
- **Word Metadata Lookup:** Compact [hindi_words.json](../MyAlexaApi/src/data/hindi_words.json) (**1,195 entries**, ~122 KB) built directly from `words_level_*.json` maps `word_id → { meaning, devanagari, transliteration, level }`.
- **Per-Skill `userId` Resilience:** Because Alexa issues a different `amzn1.ask.account...` ID per skill, `skillsService.js` tries `GetCommand` first and falls back to `ScanCommand` (picking the richest record) for single-household tables.
- **Response Payload:**
  ```json
  {
    "current_level": 1,
    "current_short": 5,
    "streak_days": 2,
    "mastered_words": 13,
    "learned_words": 39,
    "completed_shorts": 4,
    "completed_short_ids": ["l1_s01", "l1_s02", "l1_s03", "l1_s04"],
    "passed_levels": [],
    "review_words": [
      { "id": "alvida", "meaning": "goodbye", "devanagari": "अलविदा", "transliteration": "alvida", "level": 1, "misses": 2, "hits": 1 }
    ],
    "struggling": 12,
    "pending_level_quiz": false
  }
  ```

### SPV Alexa Dashboard (`MyAlexa/web/preview.html`)
1. **Hero Card:** **`39 Learned`**, `Level 1 · S5` (or **`Boss Quiz Ready`**) pill, IST streak, and **`4 / 15 Shorts`** progress bar.
2. **3-Column KPI Strip:** **Learned** (`39`) · **Mastered** (`13`, emerald) · **To Revise** (`12`, amber).
3. **Level Shorts Map (`S1`–`S15`):** 5×3 visual grid showing completed Shorts (`✓` emerald), current Short (ringed amber), and upcoming Shorts (dimmed).
4. **Words to Revise Card:** Top 20 struggled words showing **English · Transliteration**, **Devanagari pill**, level, and miss count—ideal for a 30-second visual glance before voice practice.
5. **Trophy Room (6 Badges, 2-Column Grid):** `First Short`, `10 Mastered`, `50 Mastered`, `Level 1 Boss`, `3-Day Streak`, and `7-Day Streak`.
6. **Voice Commands & Help:** Dedicated button opens the full-page Help screen scrolled straight to the **OG HindiMaster** section.

---

## Page 6 — Operations, Deployment & Review Checklist

### Deployment Hygiene (AWS CloudShell, `nodejs22.x`)
- **Why CloudShell?** Local macOS Node v26.3.1 crashes with `SIGABRT` during `npm install` / `node --test`. Always install/bundle `node_modules/` in CloudShell.
- **Node.js 22.x SDK Rule:** Explicitly keep `aws-sdk` in `OGHindiMaster/package.json` `dependencies` because Node.js 22.x does not pre-bundle AWS SDK v2.
- **Note:** Re-run `npm install --omit=dev` inside `/tmp/hindifix` whenever `package.json` changes so `node_modules/` doesn't go stale.
- **Safe Update Pattern:**
  ```bash
  rm -f ~/hindi_update.zip   # before uploading fresh zip
  rm -rf /tmp/hindifix && mkdir -p /tmp/hindifix
  unzip -qo ~/oghindimaster_full.zip -d /tmp/hindifix
  rm -rf /tmp/hindifix/src /tmp/hindifix/data
  unzip -qo ~/hindi_update.zip -d /tmp/hindifix
  (cd /tmp/hindifix && zip -qr ~/oghindimaster_full.zip package.json node_modules src data)
  aws lambda update-function-code --function-name OGHindiMaster \
    --zip-file fileb://$HOME/oghindimaster_full.zip --region us-east-1
  ```

### Known Edge Cases & Future Polish Candidates
1. **`completed_shorts` Key Format Across Levels:** Confirm whether `completed_shorts` stores `"l1_s01"` vs `"1-1"` consistently across all 10 levels (the SPV Alexa Shorts Map currently accepts both formats defensively).
2. **Mastered Threshold (Fixed):** Updated `MyAlexaApi/src/services/skillsService.js` to require `hits >= 2 && hits > misses` so words with more misses than hits no longer count as **Mastered**.
3. **Admin Leaf-Jump Coverage:** Periodically verify jumping to any level/short/scene inside `profiles.admin` confirms `raw.current_level` / `raw.current_short` remain untouched.
4. **Audio Pronunciation in SPV Alexa (Optional):** Add a tiny browser/Android TTS play button next to each row in **Words to Revise** (`hi-IN` voice) for quick phone-based revision.

### Verification Checklist Before Calling v2 Frozen
- [ ] **Default Launch:** `"Alexa, open o g hindi master"` resumes the exact Level/Short and speaks the IST streak.
- [ ] **Recall Lock Shuffle:** Running the same Short twice in Admin mode serves the 4 Recall Lock questions in a different order.
- [ ] **Appreciation Translation:** Saying `"what does that mean?"` explains the exact last Hindi phrase spoken.
- [ ] **Admin Isolation:** Jumping to Level 7 Short 5 in Admin mode does not affect Vinay's default card in **SPV Alexa**.
- [ ] **Backward-Only Reset:** Forward reset requests are rejected; backward resets ask for explicit Yes/No confirmation.
- [ ] **Weak-Spot Sorting:** A word with higher `misses` surfaces first in **Test Mode** and **Boss Quiz**.
- [ ] **Dashboard Parity:** After deploying updated `MyAlexaApi`, **SPV Alexa** renders the full `S1`–`S15` Shorts Map, Devanagari **Words to Revise** rows, and unlocked Trophy Room badges with zero errors.
