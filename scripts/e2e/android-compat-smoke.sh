#!/usr/bin/env bash
set -euo pipefail
pkg=kz.duotech.mydoc
apk="$RUNNER_TEMP/duohealth.apk"
report="$RUNNER_TEMP/duohealth-android-evidence"
mkdir -p "$report"
exec > >(tee "$report/smoke.txt") 2>&1

api=$(adb shell getprop ro.build.version.sdk | tr -d '\r')
abis=$(adb shell getprop ro.product.cpu.abilist | tr -d '\r')
abi64=$(adb shell getprop ro.product.cpu.abilist64 | tr -d '\r')
printf 'Android API %s; supported ABI list: %s; 64-bit list: %s\n' "$api" "$abis" "$abi64"
test "$DUO_FORCE_ABI" = 1
if [[ ",$abis," != *,"$DUO_EXPECTED_ABI",* ]]; then
  printf 'NOT RUN: this emulator does not advertise translation for %s\n' "$DUO_EXPECTED_ABI"
  printf '### ARM smoke: NOT RUN\n\nEmulator supported ABI list: %s\n' "$abis" >> "$GITHUB_STEP_SUMMARY"
  exit 0
fi
adb shell input keyevent 82
adb install --abi "$DUO_EXPECTED_ABI" "$apk"
selected=$(adb shell dumpsys package "$pkg" | sed -n 's/.*primaryCpuAbi=\([^[:space:]]*\).*/\1/p' | head -1 | tr -d '\r')
printf 'Package ABI selected: %s\n' "$selected"
test "$selected" = "$DUO_EXPECTED_ABI"
adb logcat -c
adb shell am start -W -n "$pkg/.MainActivity" | tee "$report/activity.txt"
grep -q 'Status: ok' "$report/activity.txt"
rendered=false
for attempt in {1..12}; do
  sleep 4
  if adb shell uiautomator dump /sdcard/duohealth.xml >/dev/null 2>&1 &&
     adb pull /sdcard/duohealth.xml "$report/window.xml" >/dev/null 2>&1 &&
     grep -Eiq 'MyDoc Mobile|Каталог клиник|Войти как пациент|Войти как врач|Клиникалар|Пациент ретінде' "$report/window.xml"; then
    rendered=true
    break
  fi
done
test "$rendered" = true
adb shell pidof "$pkg"
adb shell dumpsys activity activities | grep -E 'mResumedActivity|topResumedActivity' | grep -F "$pkg" | head -2
adb logcat -b crash -d > "$report/crash.txt"
if grep -Fq "$pkg" "$report/crash.txt"; then
  cat "$report/crash.txt"
  exit 1
fi
adb exec-out screencap -p > "$report/startup.png"
printf 'PASS: verified APK installed, selected %s and rendered the DuoHealth welcome screen\n' "$DUO_EXPECTED_ABI"
