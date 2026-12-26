# OG HindiMaster — 6-Page Detailed Design & Review Document

**Version:** 2.0 (Self-Hosted AWS Lambda + DynamoDB)  
**Locale:** `en-IN` (with `<lang xml:lang="hi-IN">` Devanagari SSML)  
**Invocation Name:** `"o g hindi master"`  
**Target Device:** Screenless Amazon Echo Plus  
**Target Learner:** 8-year-old fluent in English, building spoken Hindi vocabulary (1,200 words across 10 Levels)

---

## Page 1: Executive Summary & Curriculum Hierarchy

### 1.1 Product Vision
**OG HindiMaster** is a voice-only Alexa Custom Skill designed to build a strong spoken Hindi foundation through **3-to-5-minute daily audio adventures**. Rather than overwhelming a child with grammar rules upfront, it follows a **Vocabulary-First** progression:
- **Levels 1–5 (Words 1–600):** Core survival, home/family, school/nature/play, adjectives/connectors, and adventure glue.
- **Levels 6–10 (Words 601–1,200):** Deeper household, spices/food, science/living world, health/professions/city life, nuanced traits/verbs, and culture/critical thinking.

### 1.2 Content Hierarchy
```text
App (OG HindiMaster)
 └── Mode 1: Magic Doors (Voice-Locked Mini Adventures)
      └── Level (1 to 10)
           └── Short (1 to 15 per Level — 150 total)
                ├── Scene (1 to 10 per Short — Teach & Unlock)
                └── Recall Lock (4 final questions per Short)
                     └── Word (120 unique per Level — 1,200 total)
```

### 1.3 Spaced Repetition (~20% Overlap)
Each Level contains 15 Shorts:
- **Shorts 1–12:** Introduce the 120 unique words for that Level (10 per Short).
- **Shorts 13–15:** Review ~30 high-value words from the current and earlier Levels (`is_review: true`), ensuring words move into long-term memory.

---

## Page 2: System Architecture & File Map

### 2.1 Why Self-Hosted AWS Lambda + DynamoDB
As of **December 8, 2026**, Amazon discontinued creating new **Alexa-hosted skills**. **OG HindiMaster** uses **Provision your own** with:
- **AWS Lambda (Node.js 18+/20+):** Serverless execution, $0/month on AWS Free Tier for personal Echo traffic.
- **Amazon DynamoDB:** Single-table user persistence (`DYNAMODB_PERSISTENCE_TABLE_NAME`), $0/month on AWS Free Tier.

### 2.2 Repository Structure
```text
OGHindiMaster/
├── package.json                  # ask-sdk-core, ask-sdk-dynamodb-persistence-adapter, aws-sdk
├── alexa/
│   └── interactionModel.json     # en-IN model + 1,200-word HindiWordSlot + built-in intents
├── data/
│   ├── appreciations.json        # 16 Hindi praise phrases (Devanagari + English meaning)
│   ├── words_level_1..10.json    # 120 words each (id, level, transliteration, devanagari, meaning, accepted_phonetics, hint)
│   └── shorts/
│       └── l1_s01..l10_s15.json  # 150 Shorts (10 scenes + 4 recall_lock each)
├── scripts/
│   ├── import_words.py           # Parses 1,200-word list -> JSON + updates HindiWordSlot
│   └── import_shorts.py          # Parses Level 1..10 markdown -> 150 Short JSONs
├── src/
│   ├── index.js                  # Lambda entrypoint & Alexa intent handlers
│   ├── engine.js                 # State machine (Launch, Magic Doors, Boss Quiz, Test Mode, Rescue)
│   └── matcher.js                # Phonetic + Devanagari + Levenshtein fuzzy matcher
└── test/
    └── engine.test.js            # Unit tests for matcher, resume, Boss Quiz, and Gentle Rescue
```

---

## Page 3: Smart Daily Launch & Persistence Schema

### 3.1 Smart Daily Launch Flow (`handleLaunch`)
When the child says *"Alexa, open o g hindi master"*, `handleLaunch` updates `streak_days` using **`Asia/Kolkata` (IST)** timezone (preventing UTC midnight miscounts and same-day double-counting) and routes automatically:
1. **Boss Quiz Ready (`pending_level_quiz === true`):**
   *"Shabash! You finished Level X! Ready for the 10-word Boss Quiz to unlock Level Y?"*
2. **Interrupted Session (`resume_state.in_progress === true`):**
   *"Welcome back! You left off at Scene/Recall Lock X of `<Title>`. Say Play Magic Doors to pick up right there!"*
3. **Fresh Day / Next Short:**
   *"Namaste! You're on Level X, Short Y of 15—`<Title>`. Say Play Magic Doors to start, or Exit."*

### 3.2 DynamoDB Persistent Schema
Saved on **every turn** (`savePersistent: true`) so an unexpected Echo timeout mid-Short never loses progress:
```json
{
  "current_level": 1,
  "current_short": 4,
  "resume_state": {
    "in_progress": true,
    "short_id": "l1_s04",
    "phase": "scene",
    "index": 5,
    "score": 4
  },
  "completed_shorts": ["l1_s01", "l1_s02", "l1_s03"],
  "pending_level_quiz": false,
  "passed_levels": [],
  "streak_days": 3,
  "last_played_date": "2026-12-24",
  "last_appreciation_id": "app_04",
  "recent_appreciations": ["app_01", "app_11", "app_04"],
  "word_mastery": {
    "namaste": { "hits": 4, "misses": 0, "last_seen": "2026-12-24" }
  }
}
```

---

## Page 4: Magic Doors Gameplay, Gentle Rescue & Appreciations

### 4.1 Magic Doors ("Whisper → Unlock → Recall")
- **Scenes 1–10 (`MAGIC_DOORS_TEACH`):** An obstacle blocks the path. The Parrot whispers the Hindi word in `<lang xml:lang="hi-IN"><prosody rate="90%">Devanagari</prosody></lang>` SSML. Speaking it unlocks the obstacle and advances.
- **Recall Lock (`MAGIC_DOORS_RECALL`):** 4 obstacles return **without** the Parrot whispering the Hindi word upfront.
- **Wrap-Up:** Marks the Short in `completed_shorts`, increments `current_short` (or sets `pending_level_quiz = true` after Short 15), and keeps the mic open (`shouldEndSession: false`) for *"Play Magic Doors"* or *"Goodbye"*.

### 4.2 3-Step Gentle Rescue (Zero Dead-Ends)
Never says *"Wrong"*. On any miss:
- **Attempt 1:** Plays `hint_ssml` (in Recall) or `word.hint` (e.g., *"Starts with na..."*).
- **Attempt 2:** Plays `choice_hint_ssml` (in Recall) or re-whispers the Hindi word in Devanagari SSML.
- **Attempt 3:** Records a miss in `word_mastery`, reveals the answer (`reveal_ssml`), and **automatically advances**.
- **`AMAZON.RepeatIntent`:** Saying *"Repeat"* replays the current prompt without counting a miss.

### 4.3 Hindi Appreciation Bank (`ExplainAppreciationIntent`)
- On every correct answer, Alexa speaks one of 16 Hindi praises (e.g., *शाबाश!*, *कमाल कर दिया!*) in Devanagari SSML, avoiding the last 3 used.
- If the child asks *"what does that mean?"*, `ExplainAppreciationIntent` translates `last_appreciation_id` and re-prompts the current scene **without** advancing `scene_index` or counting a miss.

---

## Page 5: Speech Recognition, Boss Quiz & Anytime Test Mode

### 5.1 Phonetic & Fuzzy Matcher (`src/matcher.js`)
Alexa in `en-IN` transcribes Hindi loosely. `isMatch(userSpeech, wordEntry)` handles this safely:
- **Short words (`<= 4` chars, e.g. `do`, `ek`, `na`, `ko`):** Require **exact or word-boundary token match** so *"I don't know"* never falsely matches `"do"`.
- **Longer words (`> 4` chars):** Allow substring matching and **Levenshtein distance `<= 2`** against `transliteration`, `devanagari`, and `accepted_phonetics[]`.
- **`HindiWordSlot`:** All **1,200 words** (plus phonetic variants) are loaded into `HindiWordSlot` in `alexa/interactionModel.json` to bias Alexa's ASR toward Hindi vocabulary.

### 5.2 10-Word Boss Quiz (Level-Up Gate)
- Triggers after Short 15 (`pending_level_quiz: true`).
- Pure English-to-Hindi: *"Question 1 of 10: How do you say water in Hindi?"*
- **Word Selection:** Levels 1–2 pull 10 weakest words from the completed Level; Level 3+ pulls **7** from the completed Level + **3** weakest review words from `passed_levels`.
- **Passing:** **7/10 or higher** unlocks `current_level + 1` (`current_short = 1`). Under 7/10 lets him retry gently.

### 5.3 Anytime Test Mode (`PlayTestModeIntent`)
- Saying *"test mode"*, *"quiz me"*, or *"test me"* at any time launches a 10-word English-to-Hindi recall quiz from `word_mastery` (prioritizing weakest words).
- **Empty-State Guard:** If he has 0 words in `word_mastery` on Day 1, Alexa gently starts Short 1 first.

---

## Page 6: Voice-Only UX Rules & Deployment Checklist

### 6.1 Voice-Only UX Rules
- **One-Breath Rule:** Prompts stay under 10 seconds and always end with a clear question/prompt.
- **Natural Child Inputs:** `AMAZON.YesIntent`, `AMAZON.NoIntent`, `AMAZON.RepeatIntent`, `AMAZON.HelpIntent`, `AMAZON.StopIntent`, `AMAZON.CancelIntent`, and `AMAZON.NavigateHomeIntent` are all handled.
- **Zero Custom Audio Files:** Uses native `hi-IN` SSML with `<prosody rate="90%">` for clear pronunciation.

### 6.2 Step-by-Step Deployment Checklist (AWS Lambda + DynamoDB)
1. **Create DynamoDB Table:** In AWS Console, create a table (e.g., `OGHindiMasterProgress`) with partition key `id` (String).
2. **Create AWS Lambda Function:**
   - Runtime: **Node.js 20.x**.
   - Upload a `.zip` of `package.json`, `node_modules/`, `src/`, and `data/`.
   - Add **Alexa Skills Kit** as a trigger.
   - Set environment variable `DYNAMODB_PERSISTENCE_TABLE_NAME=OGHindiMasterProgress` and attach DynamoDB read/write permissions to the Lambda execution role.
3. **Configure Alexa Developer Console:**
   - Create a **Custom** skill (`en-IN`), choose **Provision your own**.
   - Paste `alexa/interactionModel.json` into the **JSON Editor** and click **Build Model**.
   - Paste your Lambda ARN into the **Endpoint** tab.
   - Enable **Development** in the **Test** tab—ready to play on your Echo Plus!
