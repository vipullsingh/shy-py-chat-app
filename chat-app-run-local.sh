#!/usr/bin/env bash
# Runs ShyPy locally: LiveKit media server + Go API (dev mode, embedded PostgreSQL, OTP 123456) + Expo app
# on an Android emulator.
#
#   ./chat-app-run-local.sh                # from Git Bash, at the repo root
#   AVD=Resizable_Experimental_API_35 ./chat-app-run-local.sh
#
# Optional env: AVD (emulator name), API_PORT (default 8080), METRO_PORT (default: first free from 8081).
# Ctrl+C stops Metro and the API this script started. The emulator is left open.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOGS="$ROOT/.logs"
API_PORT="${API_PORT:-8080}"
API_HEALTH="http://localhost:$API_PORT/v1/health"
mkdir -p "$LOGS"

say()  { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
fail() { printf '\n\033[1;31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }

port_busy() { netstat -ano 2>/dev/null | grep -Eq "[:.]$1[[:space:]].*LISTEN"; }
api_up()    { curl -s -m 2 -o /dev/null -f "$API_HEALTH"; }

# ---- tools ---------------------------------------------------------------------------------------
command -v go   >/dev/null || fail "Go is not on PATH"
command -v node >/dev/null || fail "Node.js is not on PATH"

SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-${LOCALAPPDATA:-$HOME/AppData/Local}/Android/Sdk}}"
SDK="${SDK//\\//}"
EXE=""; case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) EXE=".exe" ;; esac
ADB="$SDK/platform-tools/adb$EXE"
EMULATOR="$SDK/emulator/emulator$EXE"
[ -x "$ADB" ]      || fail "adb not found at $ADB (install Android SDK Platform-Tools in Android Studio)"
[ -x "$EMULATOR" ] || fail "emulator not found at $EMULATOR (install Android Emulator in Android Studio)"
export ANDROID_HOME="$SDK"

# ---- cleanup -------------------------------------------------------------------------------------
API_PID=""
LIVEKIT_PID=""
cleanup() {
  if [ -n "$LIVEKIT_PID" ] && kill -0 "$LIVEKIT_PID" 2>/dev/null; then
    say "Stopping LiveKit"
    if [ -n "$EXE" ] && [ -r "/proc/$LIVEKIT_PID/winpid" ]; then
      taskkill //PID "$(cat "/proc/$LIVEKIT_PID/winpid")" //T //F >/dev/null 2>&1 || true
    else
      kill "$LIVEKIT_PID" 2>/dev/null || true
    fi
  fi
  if [ -n "$API_PID" ] && kill -0 "$API_PID" 2>/dev/null; then
    say "Stopping API"
    if [ -n "$EXE" ] && [ -r "/proc/$API_PID/winpid" ]; then
      # Tree kill, so the embedded PostgreSQL child goes too.
      taskkill //PID "$(cat "/proc/$API_PID/winpid")" //T //F >/dev/null 2>&1 || true
    else
      kill "$API_PID" 2>/dev/null || true
    fi
  fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM

# ---- 0. media server -----------------------------------------------------------------------------
# Calls and live rooms carry real audio through LiveKit (first run downloads it into .tools/).
# A development build uses LiveKit's native module; Expo Go carries the call through a WebView.
if port_busy 7880; then
  say "LiveKit already running on :7880, reusing it"
else
  say "Starting LiveKit media server on :7880 (log: .logs/livekit.log)"
  (cd "$ROOT" && API_PORT="$API_PORT" exec node tools/livekit.mjs) >"$LOGS/livekit.log" 2>&1 &
  LIVEKIT_PID=$!
  for i in $(seq 1 90); do
    port_busy 7880 && break
    kill -0 "$LIVEKIT_PID" 2>/dev/null || { tail -n 20 "$LOGS/livekit.log" >&2; echo "    LiveKit did not start: calls will have no audio (see .logs/livekit.log)."; LIVEKIT_PID=""; break; }
    sleep 1
  done
fi

# ---- 1. backend ----------------------------------------------------------------------------------
if api_up; then
  say "API already running on :$API_PORT, reusing it"
else
  port_busy "$API_PORT" && fail "Port $API_PORT is used by something that is not the ShyPy API. Free it or set API_PORT."
  say "Building API"
  mkdir -p "$ROOT/backend/bin"
  (cd "$ROOT/backend" && go build -o "bin/api$EXE" ./cmd/api)

  say "Starting API on :$API_PORT (log: .logs/api.log)"
  (cd "$ROOT/backend" && PORT="$API_PORT" exec "./bin/api$EXE") >"$LOGS/api.log" 2>&1 &
  API_PID=$!

  for i in $(seq 1 120); do
    api_up && break
    kill -0 "$API_PID" 2>/dev/null || { tail -n 30 "$LOGS/api.log" >&2; fail "API exited during start (see .logs/api.log)"; }
    sleep 1
  done
  api_up || { tail -n 30 "$LOGS/api.log" >&2; fail "API did not become healthy within 120 s"; }
  say "API is up: $API_HEALTH"
fi

# ---- 2. emulator ---------------------------------------------------------------------------------
"$ADB" start-server >/dev/null 2>&1 || true
device() { "$ADB" devices | awk 'NR>1 && $2=="device" {print $1; exit}'; }

if [ -n "$(device)" ]; then
  say "Android device already connected: $(device)"
else
  AVDS="$("$EMULATOR" -list-avds 2>/dev/null | tr -d '\r' | grep -v '^INFO' || true)"
  [ -n "$AVDS" ] || fail "No Android virtual device. Create one in Android Studio > Device Manager."
  if [ -z "${AVD:-}" ]; then
    AVD="$(printf '%s\n' "$AVDS" | grep -vi 'resizable' | head -n 1 || true)"
    [ -n "$AVD" ] || AVD="$(printf '%s\n' "$AVDS" | head -n 1)"
  fi
  say "Starting emulator: $AVD (log: .logs/emulator.log)"
  "$EMULATOR" -avd "$AVD" -netdelay none -netspeed full >"$LOGS/emulator.log" 2>&1 &
  disown || true

  say "Waiting for Android to boot"
  for i in $(seq 1 180); do
    if [ -n "$(device)" ] && [ "$("$ADB" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; then break; fi
    sleep 2
  done
  [ "$("$ADB" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] \
    || { tail -n 20 "$LOGS/emulator.log" >&2; fail "Emulator did not boot within 6 min (see .logs/emulator.log)"; }
  say "Emulator is ready: $(device)"
fi

# ---- 3. app --------------------------------------------------------------------------------------
[ -d "$ROOT/mobile/node_modules" ] || { say "Installing mobile dependencies"; (cd "$ROOT/mobile" && npm install); }

if [ -z "${METRO_PORT:-}" ]; then
  METRO_PORT=8081
  while port_busy "$METRO_PORT"; do METRO_PORT=$((METRO_PORT + 1)); done
fi

# The app finds the API on the machine that serves the bundle (emulator and real phone on the same
# Wi-Fi alike), so only the port is passed. Set EXPO_PUBLIC_API_URL to point it somewhere else.
export EXPO_PUBLIC_API_PORT="$API_PORT"

say "Starting Expo on :$METRO_PORT and opening the app on Android (API: ${EXPO_PUBLIC_API_URL:-this machine, port $API_PORT})"
echo "    Sign in with any phone number and code 123456."
cd "$ROOT/mobile"
# With a development build installed (npx expo run:android) the app opens in it, with real calls.
# Without one it opens in Expo Go, where calls are real too, through a WebView.
if "$ADB" shell pm list packages 2>/dev/null | tr -d '\r' | grep -qx "package:in.shypy.app"; then
  npx expo start --android --dev-client --port "$METRO_PORT"
else
  echo "    No development build on the emulator: using Expo Go (calls run through a WebView)."
  npx expo start --android --go --port "$METRO_PORT"
fi
