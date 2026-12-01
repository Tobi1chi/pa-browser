#!/usr/bin/env bash
set -euo pipefail
export PATH="$HOME/.local/node/bin:$PATH" npm_config_cache=/data/pa-work/.cache/npm TMPDIR=/data/pa-work/tmp

root="$(cd "$(dirname "$0")" && pwd)"
trial=/data/pa-work/pa-browser/trial
mode="${1:-full}"
port="${2:-48761}"
run="$(mktemp -d "$root/host-run-$mode.XXXXXX")"
cli="$root/host/node_modules/.bin/dsh"
chrome="$trial/deps/chrome/chrome-linux64/chrome"
skill="$root/host/node_modules/dsh-ego-browser/runtime/skills/ego-browser/SKILL.md"
mkdir -p "$run"/{home,tmp,work,raw}
node "$root/host-patch.mjs" "$run/patch.yml" "$port" "$chrome" "$mode" "$root/host-policy.mjs"

run_env=(
  "HOME=$run/home" "PATH=$PATH" "TMPDIR=$run/tmp" "XDG_RUNTIME_DIR=$run/tmp" "LANG=C.UTF-8"
  "DSH_HOME=$run/state" "DSH_TELEMETRY_DISABLED=1" "DSH_TELEMETRY_MODE=OFF"
  "EGO_LINUX_STATE_DIR=$run/browser" "EGO_LINUX_HEADLESS=0"
  "EGO_FIXTURE_POLICY_LOG=$run/raw/policy.jsonl" "EGO_FIXTURE_SKILL_FILE=$skill"
)
env -i "${run_env[@]}" "$cli" sdk --dump-config > "$run/composed.yml"
ln -s "$root/host/node_modules" "$run/state/profiles/sdk/node_modules"
if [[ "$mode" == 'skill' ]]; then
  mkdir -p "$run/work/.agents/skills"
  ln -s "$(dirname "$skill")" "$run/work/.agents/skills/ego-browser"
fi
if [[ "$mode" == 'approval' ]]; then
  run_env+=("DISPLAY=${DISPLAY:?Set DISPLAY to the dedicated Xvfb}")
fi
printf 'RUN %s\n' "$run"
cd "$run/work"
env -i "${run_env[@]}" node "$root/host-fixture.mjs" "$PWD" "$cli" "$run/patch.yml" "$mode" "$port" "$run/raw/host.json"
