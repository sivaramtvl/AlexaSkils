# OG HindiMaster — How the Skill Works (Review Guide)

**OG HindiMaster** is a voice-only Alexa Custom Skill (`en-IN` locale) designed for a screenless **Echo Plus**. It teaches spoken Hindi to an 8-year-old across **10 Levels (1,200 words, 150 Shorts)** using short, 3-to-5-minute daily adventures.

---

## Page 1: Architecture & Smart Daily Launch Flow

### 1. Project & Data Architecture
* **Entrypoint (`src/index.js`):** An AWS Lambda / Alexa-Hosted handler using `ask-sdk-core` and `DynamoDbPersistenceAdapter`. It routes Alexa intents (`LaunchRequest`, `PlayMagicDoorsIntent`, `PlayTestModeIntent`, `AnswerIntent`, `ExplainAppreciationIntent`, `AMAZON.FallbackIntent`, `AMAZON.HelpIntent`, `Cancel`/`Stop`/`NavigateHome`) to pure-logic functions in `src/engine.js`.
* **Game Engine (`src/engine.js`):** Loads all 10 word banks (`data/words_level_1..10.json`, 120 words each) and all 150 Shorts (`data/shorts/l1_s01..l10_s15.json`). Manages both **session state** (current turn) and **persistent state** (DynamoDB across days).
* **Phonetic & Fuzzy Matcher (`src/matcher.js`):** Normalizes spoken input and checks it against `transliteration`, `devanagari`, and `accepted_phonetics[]` using exact/substring matching plus Levenshtein distance (`<= 1` for short words `<= 4` chars, `<= 2` for longer words).
* **Interaction Model (`alexa/interactionModel.json`):** Configured for `en-IN` with invocation name `"o g hindi master"`, a 600-word `HindiWordSlot` custom slot type (with phonetic synonyms), and `AMAZON.SearchQuery` fallback.

### 2. Smart Daily Launch Flow (`handleLaunch`)
Every time your son says *"Alexa, open o g hindi master"*, the skill updates `streak_days` and `last_played_date`, then routes him automatically:
1. **Boss Quiz Ready (`pending_level_quiz: true`):**
   *"Shabash! You finished all 15 Shorts of Level X! Before Level Y opens, let's do the 10-word Boss Quiz—English to Hindi. Say Play Magic Doors when ready!"*
2. **Interrupted Session (`resume_state.in_progress: true`):**
   *"Welcome back! You left off at Scene/Recall Lock X of `<Title>`. Say Play Magic Doors to pick up right there!"*
3. **Fresh Day / Next Short:**
   *"Namaste! You're on Level X, Short Y of 15—`<Title>`. Say Play Magic Doors to start, or Exit."*

---

## Page 2: Magic Doors Gameplay, Gentle Rescue & Appreciations

### 3. Magic Doors Gameplay (`startMagicDoors` & `handleAnswer`)
Each Short is a self-contained mini-adventure:
* **10 Teaching Scenes (`MAGIC_DOORS_TEACH`):** An obstacle appears, the Parrot whispers the Hindi word in `<lang xml:lang="hi-IN"><prosody rate="90%">Devanagari</prosody></lang>` SSML, and the child speaks it to unlock the path. (~20% of scenes are spaced-repetition reviews marked `is_review: true`.)
* **4 Recall Lock Questions (`MAGIC_DOORS_RECALL`):** At the end of the Short, 4 obstacles return **without** the Parrot whispering the Hindi word upfront.
* **Wrap-Up:** Marks the Short complete in `completed_shorts`, increments `current_short` (or sets `pending_level_quiz = true` after Short 15), and keeps the mic open (`shouldEndSession: false`) so he can say *"Play Magic Doors"* or *"Goodbye"*.

### 4. 3-Step Gentle Rescue (Never Traps the Child)
If Alexa doesn't hear a match:
* **Attempt 1:** Plays `hint_ssml` (in Recall) or the word's `hint` (e.g., *"Starts with na-mas..."*).
* **Attempt 2:** Plays `choice_hint_ssml` (in Recall) or re-whispers the Hindi word in Devanagari SSML.
* **Attempt 3:** Records a miss in `word_mastery`, reveals the answer (`reveal_ssml`), and **automatically advances** so he never gets stuck in a loop.

### 5. Hindi Appreciation Bank (`data/appreciations.json` & `ExplainAppreciationIntent`)
* On every correct answer, Alexa picks a random praise from 16 Hindi phrases (e.g., *शाबाश!*, *कमाल कर दिया!*, *ज़बरदस्त!*), avoiding the last 3 used, and speaks it in Devanagari SSML without auto-translating.
* If he asks *"what does that mean?"* or *"what did you say?"*, `ExplainAppreciationIntent` translates `last_appreciation_id` into English and re-prompts the current question **without** advancing or counting a miss.

---

## Page 3: Boss Quiz, Anytime Test Mode & Deployment

### 6. 10-Word Boss Quiz (Level-Up Gate)
* Triggers after Short 15 of any Level.
* Pure English-to-Hindi: *"Question 1 of 10: How do you say water in Hindi?"*
* **Smart Selection:** Levels 1–2 pull 10 weakest words from the completed Level; Level 3+ pulls **7** from the completed Level + **3** weakest review words from `passed_levels`.
* **Passing:** **7/10 or higher** unlocks `current_level + 1` (`current_short = 1`). Under 7/10 lets him retry gently.

### 7. Anytime Test Mode (`PlayTestModeIntent`)
* At any time, he can say *"test mode"*, *"play test mode"*, *"start test"*, *"quiz me"*, or *"test me"*.
* Pulls up to **10 words** he has already encountered in `word_mastery` (prioritizing words with the most misses / fewest hits) and runs an English-to-Hindi recall quiz, updating `word_mastery` as he answers.

### 8. Deployment Checklist (Provision Your Own — AWS Lambda + DynamoDB)
1. In the [Alexa Developer Console](https://developer.amazon.com/alexa/console/ask), create a **Custom** skill (`en-IN`) and choose **Provision your own** (Amazon stopped supporting new Alexa-hosted skills on Dec 8, 2026).
2. Paste `alexa/interactionModel.json` into the **JSON Editor** and click **Build Model**.
3. Deploy `package.json`, `src/`, and `data/` to an **AWS Lambda** function (Node.js 18+/20+) with an **Alexa Skills Kit** trigger, and set `DYNAMODB_PERSISTENCE_TABLE_NAME` to your DynamoDB table.
4. Paste the Lambda ARN into the **Endpoint** tab in the Developer Console, then set **Test** to **Development**—your Echo Plus is ready!
