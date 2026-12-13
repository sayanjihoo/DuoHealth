#!/usr/bin/env bash
set -euo pipefail
pkg=kz.duotech.mydoc
apk="$RUNNER_TEMP/duohealth.apk"
report="$RUNNER_TEMP/duohealth-android-evidence"
mkdir -p "$report"
exec > >(tee "$report/smoke.txt") 2>&1

diagnose() {
  local status=$?
  trap - EXIT
  if (( status != 0 )); then
    adb logcat -b all -d > "$report/device-log.txt" 2>&1 || true
    adb exec-out screencap -p > "$report/final-screen.png" || true
    adb shell dumpsys activity activities > "$report/activities.txt" || true
    printf 'Relevant Android startup messages\n'
    grep -Ei 'FATAL EXCEPTION|Fatal signal|kz\.duotech\.mydoc|libndk_translation|native.bridge|UnsatisfiedLinkError|dlopen failed' "$report/device-log.txt" | tail -110 || true
    if [[ "$DUO_EXPECTED_ABI" = arm64-v8a ]]; then
      printf 'Control: the previous ARM64 competition APK on the same bridge\n'
      old="$RUNNER_TEMP/duohealth-arm64-control.apk"
      if curl -qfsSL --max-time 45 https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Android-jury-arm64.apk > "$old" &&
        printf '%s  %s\n' d2fbc506e2c4e10f08b8cecacdd0d5197c9d59db5c6b3bdc6a1c0075fe6e301c "$old" | sha256sum -c; then
        adb uninstall "$pkg" || true
        adb install --abi arm64-v8a "$old" || true
        adb logcat -c
        adb shell am start -W -n "$pkg/.MainActivity" || true
        sleep 8
        adb shell pidof "$pkg" || true
        adb shell dumpsys activity activities | grep -E 'mResumedActivity|topResumedActivity' || true
        adb logcat -b all -d > "$report/control-log.txt" 2>&1 || true
        grep -Ei 'FATAL EXCEPTION|Fatal signal|kz\.duotech\.mydoc|libndk_translation|native.bridge|UnsatisfiedLinkError|dlopen failed' "$report/control-log.txt" | tail -80 || true
      fi
    fi
  fi
  return "$status"
}
trap diagnose EXIT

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
