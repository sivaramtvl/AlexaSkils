# OG HindiMaster — Product Specification

## Product Summary: **OG HindiMaster**

**OG HindiMaster** is a voice-only Alexa Custom Skill (built for a screenless **Echo Plus**, `en-IN` locale) that teaches spoken Hindi to an 8-year-old through short, game-like **5-minute daily sessions**. The goal is to build a strong vocabulary foundation first (moving from **~100 known words → 600 core words → 1,200 total words across 10 levels**) before transitioning into full sentence formation and open conversation.

* **Invocation Name:** `"o g hindi master"` (or `"hindi master"` if you want something shorter for voice recognition)
* **Primary Platform:** Screenless Alexa Echo Plus (zero graphics required; audio-only UX)
* **Target User:** 8-year-old who knows Hindi letters and ~100 basic words, fluent in English (learning spoken Hindi via English prompts)

---

### Multi-Mode Architecture

OG HindiMaster is designed as a multi-mode voice app. Only **Mode 1** is built for **v1**; the remaining modes plug into the same word bank later:

| Mode | Short Voice Command | Status | Purpose |
| --- | --- | --- | --- |
| **Mode 1: Magic Doors** *(Voice-Locked Mini Adventures)* | *"Play Magic Doors"* | **v1 (Build First)** | Vocabulary & 2-word "Magic Keys" embedded inside short audio quests |
| **Mode 2: Echo & Swap** | *"Play Echo Swap"* | Planned (v2) | Fast repeat-and-substitute drills to wire sentence patterns |
| **Mode 3: Silly Robot** | *"Play Silly Robot"* | Planned (v3) | Reverse-teacher mode where the kid corrects a goofy character's Hindi mistakes |
| **Mode 4: Phone Call** | *"Play Phone Call"* | Planned (v4) | 60-second, 3-to-4-turn real-world roleplays (fruit shop, playground, home) |

---

### Mode 1 Deep Dive: **Magic Doors**

**Core Mechanic — "Whisper → Unlock → Recall":**
The player is on a mini adventure guided by a talking **Parrot** companion. Obstacles block the path (rocks, rivers, locked gates, cheeky monkeys), and each obstacle can only be cleared by speaking the Hindi **Magic Word**.

1. **Teach & Immediate Unlock (Scenes 1–10):**
   * Obstacle appears → Parrot whispers the Hindi word (using SSML `hi-IN` Devanagari pronunciation) → Kid repeats the word → Obstacle clears and story advances.
2. **Recall Lock (4 Final Questions):**
   * At the end of the adventure, 4 obstacles return **without** the Parrot giving the word upfront. The kid must recall and speak the Hindi word from memory to escape.
   * *v1 word set:* `patthar` (rock), `nadi` (river), `koodo` (jump), `darwaza` (door), `roshni` (light), `pul` (bridge), `ped` (tree), `ruko` (stop), `chaabi` (key), `khazana` (treasure).
   * *Final 4 recall words:* `patthar`, `roshni`, `ruko`, `chaabi`.

---

### Voice-Only UX Rules

1. **One-Breath Rule:** Every Alexa response stays under **10 seconds** of speech and **always ends with a clear prompt/question**.
2. **3-Step Gentle Rescue (Never say "Wrong"):**
   * *Attempt 1 miss/silence:* Phonetic or first-letter hint.
   * *Attempt 2 miss:* 2-option choice or re-whisper the word.
   * *Attempt 3 miss:* Cheerfully model it and advance so the child never gets stuck.
3. **Strict Audio-First Limits:** Never present more than 2–3 menu choices at once.
4. **State Management (v1):** Database-free using Alexa session attributes (`mode`, `scene_index`, `attempt_count`, `score`).
