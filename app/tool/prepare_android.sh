#!/usr/bin/env bash
# Generates the Android project around lib/ and applies the settings SMART QUEST needs.
# Run from the app/ directory with Flutter installed:  bash tool/prepare_android.sh
set -euo pipefail

flutter create --platforms=android --org id.smartquest --project-name smart_quest --overwrite . >/dev/null

MANIFEST=android/app/src/main/AndroidManifest.xml
GRADLE=""
for f in android/app/build.gradle.kts android/app/build.gradle; do
  if [ -f "$f" ]; then GRADLE="$f"; break; fi
done
[ -n "$GRADLE" ] || { echo "No android/app/build.gradle(.kts) found" >&2; exit 1; }

# 1. Network access in release builds (the template only grants it to debug builds).
if ! grep -q 'android.permission.INTERNET' "$MANIFEST"; then
  sed -i 's#<manifest xmlns:android="http://schemas.android.com/apk/res/android">#&\n    <uses-permission android:name="android.permission.INTERNET"/>#' "$MANIFEST"
fi

# 2. Friendly launcher name.
sed -i 's#android:label="[^"]*"#android:label="Smart Quest"#' "$MANIFEST"

# 3. flutter_secure_storage needs minSdk 23 (Android 6.0+).
case "$GRADLE" in
  *.kts) sed -i 's#minSdk = flutter.minSdkVersion#minSdk = 23#' "$GRADLE" ;;
  *)     sed -i 's#minSdkVersion flutter.minSdkVersion#minSdkVersion 23#' "$GRADLE" ;;
esac

# 4. Optional: allow plain-http servers on a LAN for testing only (never for production).
if [ "${ALLOW_CLEARTEXT:-0}" = "1" ]; then
  sed -i 's#<application#<application android:usesCleartextTraffic="true"#' "$MANIFEST"
fi

echo "Android project prepared. Verify: grep -n 'INTERNET\|minSdk' $MANIFEST $GRADLE"
grep -n 'INTERNET' "$MANIFEST" || { echo "INTERNET permission missing" >&2; exit 1; }
grep -n 'minSdk' "$GRADLE" || true
