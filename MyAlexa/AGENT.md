# AGENT.md — SPV Alexa (`MyAlexa/`)

Developer & build notes for the unified **SPV Alexa** web/PWA and Android WebView app.

---

## Key Architecture Decisions
1. **Single-Source Web UI Bundled in APK:** `web/preview.html`, `web/manifest.json`, and `web/spv-logo.svg` are synced into the Android APK assets by Gradle's `bundleWebUi` task and served securely via `WebViewAssetLoader` at `https://appassets.androidplatform.net/assets/preview.html`.
2. **Design Tokens:** Reuse the exact Kaapu palette/tokens from `/Users/siva/Documents/Programs/InvestmentAutomation/kaapu/web/src/styles/tokens.css`. Never introduce raw emojis or browser `alert()`/`prompt()`/`confirm()` dialogs — use SVG icons, bottom sheets (`.sheet-handle` + `Close` pill), and `#toast`.
3. **Auth & API:** Direct Cognito `USER_PASSWORD_AUTH` against `us-east-1_g5IQowUPi` (client `2ej9i0ub66o9698mgq9j4pap8t`) → `localStorage.myalexa_token` → `Bearer` token to `https://mwms9rxcea.execute-api.us-east-1.amazonaws.com`. No IAM keys or secrets in client code.
4. **Honest Sync State:** `#authStatus` must only show `● Live` after a successful AWS response; display exact errors in `#errBanner` on failure.
5. **Legacy Compose Skeleton:** Earlier unused Compose/OkHttp stubs live safely outside `src/main/java` in `android/legacy_compose_skeleton/com/` so Gradle builds cleanly without Compose dependencies.

## Build & Tooling Gotchas
- **Do NOT rebuild the APK unless explicitly requested** — iterate against `http://localhost:8090/preview.html` first.
- **Java & Android SDK:** `scripts/build_apk.sh` sets:
  - `JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home`
  - `ANDROID_HOME=$HOME/Library/Android/sdk` (`compileSdk 35`, `build-tools 35.0.0`)
  - Uses `/opt/homebrew/bin/gradle` (falls back to `kaapu/gradlew`).
- **Adding Assets:** Whenever adding a new static file under `web/`, add its filename to the `include(...)` list inside `bundleWebUi` in `android/app/build.gradle.kts`.
- **Adding New Skills to UI:**
  1. Add card in `#tab-home` and `#tab-skills`, plus detail branch in `openSkill()`.
  2. Add voice command section to `HELP_GUIDE` so it automatically appears in the **Jump to Skill** TOC and full-page **Voice Commands & Help** screen (`#tab-help`).
