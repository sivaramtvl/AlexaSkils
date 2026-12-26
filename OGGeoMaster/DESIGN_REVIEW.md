# OG GeoMaster — 6-Page Detailed Design & Review Document

**Locale:** `en-IN`  
**Invocation Name:** `"o g geo master"`  
**Target Device:** Screenless Amazon Echo Plus  
**Runtime:** AWS Lambda (Node.js 22.x, `us-east-1`) + Amazon DynamoDB (`OGGeoMasterProgress`)

---

## Page 1: Executive Summary & "Passport Explorer" Vision

### 1.1 Product Vision
**OG GeoMaster** is a voice-only Alexa Custom Skill for an 8-year-old who already knows the basics of world geography. Instead of slow, classroom-style teaching, it delivers a **snappy, game-show experience** on a screenless Echo Plus where every correct answer earns a **passport stamp** toward all **195 UN-recognized sovereign states**.

### 1.2 Why Separate From OG HindiMaster
- **Clean Voice Invocation:** *"Alexa, open o g geo master"* is short and distinct.
- **ASR Accuracy:** `OGHindiMaster` biases Alexa's speech recognizer toward 1,200 Hindi words; keeping geography separate prevents recognition collisions.
- **Independent Progress & Free Tier:** Separate Lambda + DynamoDB table, still **$0/month** on AWS Free Tier.

---

## Page 2: 195-State Dataset & Adaptive Tiers (`data/countries.json`)

### 2.1 Complete World Coverage
All **195 sovereign states** (193 UN members + 2 observer states: Vatican City and Palestine) across 6 continents:
- **Asia (48)** · **Europe (44)** · **Africa (54)** · **North America (23)** · **South America (12)** · **Oceania (14)**

### 2.2 3-Tier Adaptive Difficulty
- **Tier 1 (`T1` — Warm-up):** Well-known countries (India, USA, UK, China, France, Japan). Retired automatically after 2 clean hits so the child isn't bored.
- **Tier 2 (`T2` — Explorer):** Mid-tier staples (Egypt, Thailand, Poland, Peru, Kenya).
- **Tier 3 (`T3` — Captain's Traps):** Lesser-known countries and **decoy-city traps** (Australia → *Canberra* vs. Sydney, Canada → *Ottawa* vs. Toronto, Brazil → *Brasília* vs. Rio, Türkiye → *Ankara* vs. Istanbul, Switzerland → *Bern* vs. Zurich, Morocco → *Rabat* vs. Casablanca, UAE → *Abu Dhabi* vs. Dubai).

### 2.3 2026 Accuracy & Aliases
- **Equatorial Guinea:** *Ciudad de la Paz* (official Jan 2, 2026), with *Malabo* in `capital_aliases[]`.
- **Multi-capital / Alternate Names:** South Africa (*Pretoria, Cape Town, Bloemfontein*), Sri Lanka (*Sri Jayawardenepura Kotte, Colombo*), Bolivia (*Sucre, La Paz*), Eswatini (*Mbabane, Lobamba*), Kazakhstan (*Astana*), Türkiye (*Turkey*), Czechia (*Czech Republic*).

---

## Page 3: System Architecture & File Map

### 3.1 Architecture
```text
[Echo Plus (en-IN)]
       │  (Voice → ASR → Intent + Slots)
       ▼
[Alexa Developer Console: OG GeoMaster]
  • Built-in Slots: AMAZON.City, AMAZON.Country, AMAZON.SearchQuery
  • Custom Slots: ContinentSlot, TrueFalseSlot
       │
       ▼
[AWS Lambda: OGGeoMaster (Node.js 22.x, us-east-1)]
  • Handler: src/index.js
  • Env Var: DYNAMODB_PERSISTENCE_TABLE_NAME=OGGeoMasterProgress
       │
       ▼
[Amazon DynamoDB: OGGeoMasterProgress (us-east-1)]
  • Partition Key: id (String)
  • Stores per-country mastery: { country_mastery: { [id]: { hits, misses } } }
```

### 3.2 Repository Structure
```text
OGGeoMaster/
├── package.json                  # ask-sdk-core, ask-sdk-dynamodb-persistence-adapter, aws-sdk
├── alexa/
│   └── interactionModel.json     # en-IN model (13 intents, 5 slot types)
├── data/
│   └── countries.json            # 195 sovereign states with tiers, aliases, decoys, and facts
├── src/
│   ├── index.js                  # Lambda handler & intent routing
│   ├── engine.js                 # Adaptive quiz engine (4 modes + 2-step rescue + streaks)
│   └── matcher.js                # Accent-insensitive + exact/fuzzy matcher
└── test/
    └── engine.test.js            # Unit tests (Iran/Iraq, Mali/Malé, NFD, Bluff Buster)
```

---

## Page 4: Core Game Modes & 2-Step Gentle Rescue

### 4.1 The 4 Core Game Modes (10 Questions per Flight)
1. **Quick Flight (Default):** *"Quick flight"* — Adaptive 10-question quiz prioritizing unmastered countries and retiring `T1` after 2 hits.
2. **Flip Mode:** *"Flip mode"* — Reverses direction (*"Your plane landed in Ottawa. Which country are you in?"*).
3. **Bluff Buster:** *"Bluff buster"* — True/False traps (*"True or false: Zurich is the capital of Switzerland?"*) with 1-line "Did You Know?" facts on traps and misses. Accepts both *True/False* and *Yes/No* (only when `active_mode === "BLUFF_BUSTER"`).
4. **Continent Challenge:** *"Quiz me on Europe"* / *"Africa tour"* — Focuses on one continent at a time.

### 4.2 2-Step Gentle Rescue & Streaks
- **Quick Flight / Flip Mode / Continent Challenge:**
  - *Attempt 1:* Gives a **continent + first-letter clue** (*"Clue: it's in South America and starts with Qu. Try again!"*).
  - *Attempt 2:* Reveals the answer + 1-line fact (if available) and advances automatically.
- **Bluff Buster:** Skips Attempt 1—immediately reveals the answer + 1-line fact on a miss and advances.
- **Speed Streak:** Celebrates every 5 consecutive hits (*"5 in a row!"*, *"10 in a row!"*).
- **`AMAZON.RepeatIntent`:** Replays the current question without counting a miss.

---

## Page 5: Speech Recognition & Edge-Case Guards

### 5.1 Accent-Insensitive & Safe Short-Word Matching (`src/matcher.js`)
- **NFD Accent Stripping:** Automatically normalizes *Brasília* → `brasilia`, *São Tomé* → `sao tome`, *Chișinău* → `chisinau`.
- **Short Words (`<= 4` chars):** Uses **exact or word-boundary token matching only** (no Levenshtein fuzzy matching), preventing false positives between **Iran vs. Iraq**, **Mali vs. Malé**, **Peru**, **Cuba**, **Togo**, **Laos**, **Oman**, **Chad**, and **Fiji**.
- **Longer Words (`> 4` chars):** Allows substring matching and **Levenshtein distance `<= 2`**.

### 5.2 Slot Separation
- `TrueFalseIntent` uses slot `tfAnswer` (`TrueFalseSlot`) while `AnswerIntent` uses `answer` (`AMAZON.SearchQuery` with carrier `"answer {answer}"`), `city` (`AMAZON.City`), and `country` (`AMAZON.Country`).

---

## Page 6: Deployment, Testing & Troubleshooting

### 6.1 Unit Tests (`test/engine.test.js`)
Verifies:
- `Iran` ≠ `Iraq` and `Mali` ≠ `Malé`
- NFD accent stripping (`Brasilia` → `Brasília`, `Chisinau` → `Chișinău`)
- Bluff Buster immediate reveal on wrong answer

### 6.2 Deployment Workflow (Mac → CloudShell → Lambda)
1. **On Mac:** `cd /Users/siva/Documents/Programs/AlexaSkils/OGGeoMaster && zip -qr geodata.zip package.json src data`
2. **In CloudShell (`us-east-1`):**
   ```bash
   rm -f ~/geodata.zip
   # Upload geodata.zip via Actions -> Upload file
   rm -rf /tmp/geofix && mkdir -p /tmp/geofix && cd /tmp/geofix && \
   unzip -oq ~/oggeomaster_full.zip && \
   unzip -oq ~/geodata.zip && \
   zip -qr ~/oggeomaster_full.zip package.json node_modules src data && \
   aws lambda update-function-code \
     --function-name OGGeoMaster \
     --zip-file fileb://$HOME/oggeomaster_full.zip \
     --region us-east-1
   ```
3. **View Live Logs:** `aws logs tail /aws/lambda/OGGeoMaster --since 5m --region us-east-1`
