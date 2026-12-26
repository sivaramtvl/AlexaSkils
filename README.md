# AlexaSkils — Personal Echo Plus Suite & SPV Alexa Hub

A private suite of `en-IN` Amazon Echo Plus skills paired with a unified Android/web companion app (**SPV Alexa**) backed by a single AWS serverless architecture (`us-east-1`, `nodejs22.x`, DynamoDB, Cognito, API Gateway HTTP API).

---

## Architecture (3 Clean Layers)

```text
  [Echo Plus (en-IN)] ──► Voice Skills Layer (4 Lambdas, ask-sdk-core)
                             ├── OGHindiMaster     ──► OGHindiMasterProgress
                             ├── OGGeoMaster       ──► OGGeoMasterProgress
                             ├── OGMathsMaster     ──► OGMathsMasterProgress
                             └── MilkTrackerSkill  ──► MilkTracker
                                                            ▲
  [SPV Alexa Android] ──► HTTPS + Bearer JWT ──► MyAlexaHttpApi ──► MyAlexaApi (Shared API Layer)
  (WebView APK / PWA)     (Cognito User Pool)     (HTTP API v2)      ├── MyAlexaConfig (user map)
                                                                     └── reads/writes all tables
```

- **Layer 1 — Voice Skills (`OGHindiMaster/`, `OGGeoMaster/`, `OGMathsMaster/`, `MilkTrackerSkill/`):** Standalone Alexa Custom Skills deployed as individual AWS Lambdas (`nodejs22.x`).
- **Layer 2 — Shared API Backend (`MyAlexaApi/`):** Single REST API Lambda (`MyAlexaApi`) behind API Gateway HTTP API (`MyAlexaHttpApi`, JWT authorizer via Cognito `MyAlexaUsers`). Exposes JSON endpoints for Milk Tracker CRUD and read-only progress summaries for the 3 learning skills.
- **Layer 3 — Unified UI & Android App (`MyAlexa/` — SPV Alexa):** Single-file mobile-first web UI (`web/preview.html`) styled with Kaapu design tokens, packaged as both a PWA and an Android WebView APK (`app.myalexa.android`).

---

## Package Directory

| Folder | Name | Layer | Invocation / Access | Lambda (`us-east-1`) | DynamoDB Table |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `OGHindiMaster/` | **OG HindiMaster** | Voice Skill | `"o g hindi master"` | `OGHindiMaster` | `OGHindiMasterProgress` |
| `OGGeoMaster/` | **World Explorer** *(OG GeoMaster)* | Voice Skill | `"world explorer"` | `OGGeoMaster` | `OGGeoMasterProgress` |
| `OGMathsMaster/` | **OG MathsMaster** | Voice Skill | `"o g maths master"` | `OGMathsMaster` | `OGMathsMasterProgress` |
| `MilkTrackerSkill/` | **My Milk Tracker** | Voice Skill | `"my milk tracker"` | `MilkTrackerSkill` | `MilkTracker` |
| `MyAlexaApi/` | **MyAlexaApi** | Shared API | HTTP API (`mwms9rxcea`) | `MyAlexaApi` | `MyAlexaConfig` + all above |
| `MyAlexa/` | **SPV Alexa** | UI / Android APK | `app-debug.apk` / `localhost:8090` | — | — |

---

## Quick Start

- **Preview UI locally:**
  ```bash
  cd /Users/siva/Documents/Programs/AlexaSkils/MyAlexa/web && python3 -m http.server 8090
  ```
  Open `http://localhost:8090/preview.html`.
- **Rebuild SPV Alexa Android APK:**
  ```bash
  /Users/siva/Documents/Programs/AlexaSkils/MyAlexa/scripts/build_apk.sh
  ```
- **Deploy Lambdas:** Always package `node_modules/` in AWS CloudShell (`nodejs22.x`). See [AGENT.md](AGENT.md) and each package's `README.md` / `AGENT.md`.

**Timezone:** All streak calculations, milk date keys, and monthly summaries use `Asia/Kolkata` (IST).
