# OG HindiMaster

A voice-only Alexa Custom Skill (`en-IN`) built for a screenless **Echo Plus** that teaches spoken Hindi to an 8-year-old across **10 Levels (1,200 words, 150 Shorts)** through 3-to-5-minute daily adventures.

> **For AI Agents & Developers:** See [AGENT.md](./AGENT.md) for full architecture, AWS/Alexa wiring, deployment commands, and troubleshooting.

---

## Voice Commands (Quick Guide for Humans)

### Starting the Skill
- **"Alexa, open o g hindi master"** — Smart Launch (resumes where he left off, starts the Boss Quiz if ready, or introduces the next Short).
- **"Open magic doors as admin profile"** — Switches to the isolated Admin profile (allows jumping to any Level/Short).
- **"Switch to default profile"** — Switches back to the kid's default profile.

### Gameplay Modes
- **"Play magic doors"** *(or **"Yes"**)* — Starts/resumes the current Short (10 teaching scenes + 4 Recall Lock questions).
- **"Test mode"** / **"Quiz me"** / **"Test me"** — Launches a 10-word English-to-Hindi quiz from words learned so far.
- **"Revision mode"** / **"Revise level 2"** / **"Revise all"** — Hands-free audio flashcards in batches of 5 (*"Next"*, *"Repeat"*, *"Stop"*).

### Helpful Controls
- **"What does that mean?"** / **"Meaning"** — Translates the Hindi praise Alexa just said without losing your place.
- **"Repeat"** — Replays the current prompt without counting a miss.
- **"Reset progress to level 1 short 1"** — Resets progress backwards (requires *"Yes"* confirmation; Admin profile can jump forward or backward).
- **"Stop"** / **"Goodbye"** — Saves progress and exits.
