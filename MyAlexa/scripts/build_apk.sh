#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if [ -z "${JAVA_HOME:-}" ] && [ -d "/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home" ]; then
  export JAVA_HOME="/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home"
fi
: "${JAVA_HOME:?Set JAVA_HOME to JDK 17 or 21}"

if [ -z "${ANDROID_HOME:-}" ] && [ -d "$HOME/Library/Android/sdk" ]; then
  export ANDROID_HOME="$HOME/Library/Android/sdk"
fi
: "${ANDROID_HOME:?Set ANDROID_HOME (e.g. ~/Library/Android/sdk)}"

GRADLE_BIN="/opt/homebrew/bin/gradle"
if [ ! -x "$GRADLE_BIN" ]; then
  GRADLE_BIN="/Users/siva/Documents/Programs/InvestmentAutomation/kaapu/gradlew"
fi

echo "[1/2] Building MyAlexa debug APK..."
"$GRADLE_BIN" -p android :app:assembleDebug

APK_PATH="android/app/build/outputs/apk/debug/app-debug.apk"
echo "[2/2] Done! APK built at:"
ls -lh "$APK_PATH"
echo "Install on USB-connected phone via:"
echo "  \"$ANDROID_HOME/platform-tools/adb\" install -r \"$APK_PATH\""
