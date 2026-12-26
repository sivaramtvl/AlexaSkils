# SPV Alexa (`MyAlexa/`)

Unified mobile-first household hub (**SPV Alexa**) pairing with all 4 Echo Plus skills through `MyAlexaApi` — delivered as a zero-build PWA (`web/preview.html`) and an Android WebView APK (`app.myalexa.android`).

---

## Features & Screens

- **Kaapu-Inspired Design System:** Exact tokens from `InvestmentAutomation/kaapu/web/src/styles/tokens.css`, 6 switchable accent themes (**Graphite**, **Tulsi**, **Neel**, **Jamun**, **Kesar**, **Samudra**), Dark/Light toggle, SVG icons, bottom sheets (no browser `alert`/`prompt`/`confirm`), and bottom toasts.
- **Custom Brand Identity:** Overlapping **SPV** monogram logo (`web/spv-logo.svg`) that adapts dynamically to the active theme and mode.
- **Personalized Greeting:** Shows **`Hello, <UserName>`** (`Sivaram` / `Pavithraa`) at the top of the Home tab.
- **Bottom Nav (`Home` · `Milk` · `+` FAB · `Skills` · `More`):**
  - **Home:** Milk Tracker hero card + 3 learning skill cards with progress bars.
  - **Milk:** Month switcher, immutable rate editor sheet (`₹22/pkt`), color-coded 7-column calendar, day editor sheet (shows `source: alexa | ui`), WhatsApp bill share (includes skipped/extra dates), and Mark/Unmark Month PAID (with confirmation sheet).
  - **`+` Quick Log FAB:** 1-tap Milk logging for Today/Yesterday from any screen.
  - **Skills:** Live summary cards and detail screens for **OG HindiMaster**, **World Explorer**, and **OG MathsMaster**.
  - **More (`⋯`):** Appearance/themes, default milk rate, **Voice Commands & Help** page, AWS sync, and account sign out.
- **Full-Page Voice Commands & Help (`#tab-help`):** Dedicated screen with `← Back` button, **Jump to Skill** smooth-scroll hyperlinks, structured command guides for all 4 skills, and `Open ›` links. Accessible via top-bar `?`, **More**, and each skill detail view.

---

## Structure

```text
MyAlexa/
├── web/
│   ├── preview.html              # Complete SPV Alexa UI (zero-build, live AWS wired)
│   ├── manifest.json             # Standalone PWA manifest
│   └── spv-logo.svg              # Overlapping SPV monogram icon
├── android/
│   ├── settings.gradle.kts
│   ├── build.gradle.kts          # AGP 8.7.3, Kotlin 2.1.0
│   ├── gradle.properties
│   ├── legacy_compose_skeleton/  # Archived earlier Compose skeleton (unused)
│   └── app/
│       ├── build.gradle.kts      # Syncs web/ assets into APK (compileSdk 35, minSdk 24)
│       └── src/main/
│           ├── AndroidManifest.xml          # App label: "SPV Alexa"
│           └── java/app/myalexa/android/MainActivity.kt
├── scripts/
│   └── build_apk.sh              # Builds android/app/build/outputs/apk/debug/app-debug.apk
├── MILK_TRACKER_DESIGN_8PAGE.md
└── MILK_TRACKER_DESIGN_V2.md
```

---

## Run & Build

- **Local Web Preview:**
  ```bash
  cd /Users/siva/Documents/Programs/AlexaSkils/MyAlexa/web && python3 -m http.server 8090
  ```
  Open `http://localhost:8090/preview.html`.
- **Build Android Debug APK:**
  ```bash
  /Users/siva/Documents/Programs/AlexaSkils/MyAlexa/scripts/build_apk.sh
  ```
  Output: `android/app/build/outputs/apk/debug/app-debug.apk` (**~2.4 MB**).
- **Install on USB Phone:**
  ```bash
  /Users/siva/Library/Android/sdk/platform-tools/adb install -r /Users/siva/Documents/Programs/AlexaSkils/MyAlexa/android/app/build/outputs/apk/debug/app-debug.apk
  ```
