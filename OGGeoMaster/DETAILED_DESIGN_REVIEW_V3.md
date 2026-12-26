# World Explorer (`OGGeoMaster`) — Detailed Design Review (v3)

**Scope:** Revised end-to-end architecture covering the **Echo Plus (`en-IN`) Voice Skill**, **`MyAlexaApi` REST integration**, and the upgraded **SPV Alexa Companion Dashboard** (`MyAlexa/`).  
**Target Device:** Screenless Amazon Echo Plus (`en-IN`) + Android WebView APK / PWA (**SPV Alexa**).  
**Identifiers:** AWS Account ID, Lambda ARN, and Alexa Skill ID are redacted for safe sharing.

---

## Page 1 — Executive Summary & 3-Layer Architecture

**World Explorer** (folder `OGGeoMaster/`) tests knowledge of all **195 UN-recognized sovereign states** and their capitals using a snappy **Passport / Captain** theme—pairing a **Completion Challenge** (`0 → 195` stamps), **Smart Revision** (`Revise Missed`), and an endless **Rapid Fire Challenge** on known countries.

### 3-Layer Architecture

```text
  [Echo Plus (en-IN)] ──► OGGeoMaster Lambda (nodejs22.x, ask-sdk-core)
                                  │
                                  ▼
                     DynamoDB: OGGeoMasterProgress
                     (PK: id | country_mastery, best_streak, rapid_fire_best)
                                  ▲
  [SPV Alexa APK/PWA] ──► MyAlexaHttpApi (JWT) ──► MyAlexaApi Lambda
  (Home / Skills / Help)  (Cognito: MyAlexaUsers)   ├── src/data/geo_countries.json (195 countries)
                                                    └── GET /v1/geo/summary
```

### Runtime Stack & Redacted AWS Resources
| Component | Value |
| :--- | :--- |
| Invocation Phrase | `"world explorer"` (`en-IN`, renamed from `"o g geo master"`) |
| Lambda Function | `OGGeoMaster` (`nodejs22.x`, `us-east-1`, ARN: `arn:aws:lambda:us-east-1:<ACCOUNT_ID>:function:OGGeoMaster`) |
| DynamoDB Table | `OGGeoMasterProgress` (partition key `id` String, env var `DYNAMODB_PERSISTENCE_TABLE_NAME`) |
| Skill ID | `amzn1.ask.skill.<REDACTED_SKILL_ID>` |
| IAM Role | `OGHindiMasterLambdaRole` (shared across household Lambdas) |
| Dependencies | `ask-sdk-core`, `ask-sdk-dynamodb-persistence-adapter`, `aws-sdk` (explicitly bundled for Node.js 22.x) |

---

## Page 2 — 195-Country Dataset, Tiers & 2026 Accuracy

### Continent Breakdown (`data/countries.json`)
| Continent | Countries |
| :--- | ---: |
| **Asia** | 48 |
| **Europe** | 44 |
| **Africa** | 54 |
| **North America** | 23 |
| **South America** | 12 |
| **Oceania** | 14 |
| **Total** | **195** (193 UN members + Holy See / Vatican City & Palestine) |

### Tiering & Decoy Traps
- **Tier 1 (Warm-up):** Well-known countries (India, USA, UK, France, Japan, China). Retired quickly after 2 clean hits so flights stay challenging.
- **Tier 2 (Explorer):** Mid-tier staples (Argentina, Egypt, Thailand, Poland, South Korea, Kenya).
- **Tier 3 (Captain's Traps):** Lesser-known capitals and classic decoy-city traps (*Australia* Canberra vs. Sydney, *Canada* Ottawa vs. Toronto, *Brazil* Brasília vs. Rio, *Türkiye* Ankara vs. Istanbul, *Switzerland* Bern vs. Zurich, *Morocco* Rabat vs. Casablanca, *UAE* Abu Dhabi vs. Dubai).

### 2026 Accuracy & Alias Notes
- **Equatorial Guinea:** **Ciudad de la Paz** (official capital as of Jan 2, 2026; Malabo noted as historical context).
- **Indonesia:** **Jakarta** remains the official capital while Nusantara is under construction.
- **Multi-capital / alternate answers:** Accepted via `capital_aliases[]` for *South Africa*, *Sri Lanka*, *Bolivia*, *Eswatini*, and *Kazakhstan* (*Astana*).

### Record Schema (`data/countries.json`)
```json
{
  "id": "afghanistan",
  "country": "Afghanistan",
  "capital": "Kabul",
  "continent": "Asia",
  "tier": "T2",
  "country_aliases": [],
  "capital_aliases": [],
  "decoy_city": null,
  "fact": null
}
```

---

## Page 3 — Voice UX & All 6 Game Modes

### Core Modes
| Mode | Voice Trigger | Behavior |
| :--- | :--- | :--- |
| **Quick Flight** *(default)* | `"quick flight"`, `"play"`, `"yes"` | 10-question mixed flight prioritizing unmastered & highest-miss countries (T1 retired after 2 hits). |
| **Flip Mode** | `"flip mode"`, `"reverse mode"` | Capital → Country reverse quiz (*"Your plane landed in Ottawa. Which country are you in?"*). |
| **Bluff Buster** | `"bluff buster"`, `"true or false"` | True/False decoy-city traps with **immediate reveal** (no retry clue on 50/50 questions) + 1-line memory fact. |
| **Continent Challenge** | `"quiz me on Europe"`, `"Africa tour"` | Focuses on one continent to clear out its stamps. |
| **Revise Missed** *(new)* | `"revise missed"`, `"review missed"`, `"revision"` | Drills **only** countries with `misses > 0 && hits <= misses` sorted by highest misses, lowest hits, then alphabetical (falls back to least-hit if `< 10` to review). |
| **Rapid Fire** *(new)* | `"rapid fire"`, `"speed round"` | Endless streak round pulling from **already-stamped countries** (falls back to T1/T2 if `< 10` stamped). No clues, no retries; tracks `rapid_fire_best` and celebrates every 5 in a row. |

### Anti-Repeat Captain Praise Pool (`pickPraise`)
Replaced hardcoded `"Stamped!"` with **15 rotating Captain praises** avoiding the last 4 used:
- *Stamped!, Touchdown!, Smooth landing!, Spot on, Captain!, Cleared for takeoff!, Passport stamped!, Sharp navigation!, First class!, Right on course!, Nailed it!, Bullseye!, Brilliant, Captain!, World class!, Direct hit!, Boom!*

### Persistent `best_streak` Fix
Previously `session.streak` was only stored inside the active session and never persisted. `OGGeoMaster/src/engine.js` now saves:
```js
persistent.best_streak = Math.max(persistent.best_streak || 0, session.streak);
```
on every correct answer (including Rapid Fire).

### Workspace Code Layout
```text
OGGeoMaster/
├── package.json
├── alexa/interactionModel.json
├── data/countries.json
├── src/
│   ├── index.js        # Intent routing (incl. ReviseMissedIntent, RapidFireIntent)
│   ├── engine.js       # 6 modes, clues, praises, streak & rapid_fire_best tracking
│   └── matcher.js      # NFD accent stripping + exact short-word guard
└── test/engine.test.js
```

---

## Page 4 — `en-IN` ASR Engineering Lessons

1. **Invocation Rename (`"o g geo master"` → `"world explorer"`):**
   - `en-IN` Alexa routinely heard `"geo"` as **`"Jio"`** and failed to launch the skill. `"world explorer"` resolves cleanly on Echo Plus.
2. **Separate Slot Names Across Intents:**
   - `TrueFalseIntent` uses `tfAnswer` (`TrueFalseSlot`), while `AnswerIntent` uses `city`, `country`, and `answer` (`AMAZON.SearchQuery`).
3. **`AMAZON.SearchQuery` Carrier Phrase:**
   - Always wrap `AMAZON.SearchQuery` in a carrier phrase (`"answer {answer}"`), never bare `"{answer}"`.
4. **Scoped `AMAZON.YesIntent` / `AMAZON.NoIntent`:**
   - `Yes`/`No` map to `true`/`false` **only** when `session.active_mode === 'BLUFF_BUSTER'`. Outside Bluff Buster, `"Yes"` starts a Quick Flight and `"No"` exits cleanly.
5. **NFD Accent Stripping & Exact Short-Word Matching (`<= 4` chars):**
   - Strips diacritics (`Brasília` → `brasilia`, `Chișinău` → `chisinau`).
   - Short words `<= 4` chars use **exact / word-boundary matching only** to eliminate false positives like **`Iran` ↔ `Iraq`** and **`Mali` ↔ `Malé`**.
   - Genuine `en-IN` pronunciations (e.g., **Malé** → `"malay"`, `"maale"`) live explicitly inside `capital_aliases[]`.

---

## Page 5 — DynamoDB Schema, `MyAlexaApi` & SPV Alexa Dashboard

### DynamoDB Schema (`OGGeoMasterProgress`)
```json
{
  "id": "amzn1.ask.account.<REDACTED_USER_ID>",
  "attributes": {
    "best_streak": 6,
    "rapid_fire_best": 12,
    "country_mastery": {
      "india": { "hits": 3, "misses": 0 },
      "australia": { "hits": 0, "misses": 2 },
      "morocco": { "hits": 1, "misses": 1 }
    }
  }
}
```

### `MyAlexaApi` Integration (`GET /v1/geo/summary`)
- **Dataset Bundle:** [geo_countries.json](../MyAlexaApi/src/data/geo_countries.json) (copy of all 195 countries).
- **Stamped vs. To Review Rules:** A country is **Stamped** when `hits >= 1`; it appears in **To Review** when `misses > 0 && hits <= misses` (so it graduates cleanly out of revision once `hits > misses`). Tie-breaker: highest `misses`, lowest `hits`, then alphabetical.
- **Per-Skill `userId` Resilience:** `skillsService.js` tries `GetCommand` first and falls back to `ScanCommand` (selecting the richest record) for single-household tables.
- **Response Payload:**
  ```json
  {
    "stamped_count": 2,
    "total_countries": 195,
    "best_streak": 6,
    "rapid_fire_best": 12,
    "missed_count": 8,
    "continents": {
      "Asia": { "stamped": 2, "total": 48 },
      "Europe": { "stamped": 0, "total": 44 },
      "Africa": { "stamped": 0, "total": 54 },
      "North America": { "stamped": 0, "total": 23 },
      "South America": { "stamped": 0, "total": 12 },
      "Oceania": { "stamped": 0, "total": 14 }
    },
    "review_list": [
      { "country": "Australia", "capital": "Canberra", "continent": "Oceania", "misses": 2 }
    ]
  }
  ```

### SPV Alexa Dashboard (`MyAlexa/web/preview.html`)
1. **Hero Card:** **`X / 195`** stamps (`%`), **Explorer Rank** pill (`Cadet 0` → `Navigator 15` → `Pilot 40` → `Captain 80` → `Globe Trotter 130` → `World Master 195`), best streak, and progress bar.
2. **3-Column KPI Strip:** **Stamped** (`X/195`) · **To Review** (`misses > 0 && hits <= misses`, amber) · **Rapid Fire** (`rapid_fire_best`).
3. **Continent Progress Card:** 6 color-coded progress bars (`Asia /48`, `Europe /44`, `Africa /54`, `North America /23`, `South America /12`, `Oceania /14`).
4. **Countries to Review Card:** Top 20 missed countries showing **`Country`**, continent + miss count, and **`Capital`** pill for quick revision before saying `"Revise missed"` on the Echo.
5. **Trophy Room (6 Explorer Badges, 2-Column Grid):**
   - `First Stamp` (`>= 1` stamp)
   - `Asia Master` (`48 / 48`)
   - `Europe Master` (`44 / 44`)
   - `Africa Master` (`54 / 54`)
   - `Americas & Oceania` (`49 / 49`)
   - `Rapid Fire 10+` (`rapid_fire_best >= 10`)
6. **Voice Commands & Help:** Dedicated button opens `#tab-help` scrolled directly to **World Explorer**.

---

## Page 6 — Operations, Deployment & Verification Checklist

### 1. Alexa Developer Console Update
Upload/paste the updated [OGGeoMaster/alexa/interactionModel.json](alexa/interactionModel.json) (adds `ReviseMissedIntent` and `RapidFireIntent`) → **Save** → **Build skill**.

### 2. AWS CloudShell Deployment (`nodejs22.x`)
- Keep `aws-sdk` explicitly in `OGGeoMaster/package.json` `dependencies`.
- Re-run `npm install --omit=dev` inside `/tmp/geofix` whenever `package.json` changes.
- Whenever `OGGeoMaster/data/countries.json` changes, copy it to `MyAlexaApi/src/data/geo_countries.json` before redeploying `MyAlexaApi`.
- Safe update pattern:
  ```bash
  rm -f ~/geo_update.zip   # before uploading fresh zip
  rm -rf /tmp/geofix && mkdir -p /tmp/geofix
  unzip -qo ~/oggeomaster_full.zip -d /tmp/geofix
  rm -rf /tmp/geofix/src /tmp/geofix/data
  unzip -qo ~/geo_update.zip -d /tmp/geofix
  (cd /tmp/geofix && zip -qr ~/oggeomaster_full.zip package.json node_modules src data)
  aws lambda update-function-code --function-name OGGeoMaster \
    --zip-file fileb://$HOME/oggeomaster_full.zip --region us-east-1
  ```

### 3. Verification Checklist Before Freezing v3
- [ ] **Launch & Invocation:** `"Alexa, open world explorer"` launches cleanly (never heard as `"Jio"`).
- [ ] **Quick Flight & Praise Rotation:** Verify hits rotate across the 15 Captain praises and persist `best_streak`.
- [ ] **Flip Mode & Bluff Buster:** Verify Flip Mode matches country names cleanly and Bluff Buster reveals immediately on wrong answers with scoped `Yes`/`No` handling.
- [ ] **Revise Missed:** Verify saying `"revise missed"` prioritizes the exact countries shown under **Countries to Review** in **SPV Alexa**.
- [ ] **Rapid Fire:** Verify no clues/retries, continuous play on correct answers, clean end + `rapid_fire_best` save on miss, and that saying `"stop"` mid-run preserves the updated `rapid_fire_best`.
- [ ] **Exact Short-Word Guard:** Confirm `Iran` ≠ `Iraq` and `Mali` ≠ `Malé` (while `"malay"`/`"maale"` match Malé).
- [ ] **SPV Alexa Parity:** After deploying updated `MyAlexaApi`, confirm all 6 Continent Progress bars and the **Countries to Review** `Country → Capital` list render live with zero errors.
