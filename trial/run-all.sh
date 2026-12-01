#!/usr/bin/env bash
set -euo pipefail
export PATH="$HOME/.local/node/bin:$PATH" npm_config_cache=/data/pa-work/.cache/npm TMPDIR=/data/pa-work/tmp
cd "$(dirname "$0")"
module="${1:-all}"
export TRIAL_RUN_ID="trial-run-$$"
bash setup.sh
trap 'node infrastructure.mjs cleanup' EXIT

case "$module" in
  all)
    trap 'node infrastructure.mjs cleanup; node infrastructure.mjs audit; node report.mjs' EXIT
    node infrastructure.mjs sandbox
    node infrastructure.mjs m1
    node infrastructure.mjs m3
    for metric in m2 m6 m7 m8; do node lifecycle.mjs "$metric"; done
    node lifecycle.mjs m7-control
    node lifecycle.mjs m8 chrome-slim file-popup-first
    for metric in m4 m5 m9 m10; do node tasks.mjs "$metric"; done
    node opencli.mjs
    ;;
  m1|m3) node infrastructure.mjs "$@" ;;
  m2|m6|m7|m7-control) node lifecycle.mjs "$@" ;;
  m8)
    node lifecycle.mjs "$@"
    if [[ "${2:-chrome-slim}" == chrome-slim && $# -lt 3 ]]; then
      node lifecycle.mjs m8 chrome-slim file-popup-first
    fi
    ;;
  m4|m5|m9|m10) node tasks.mjs "$@" ;;
  opencli) node opencli.mjs ;;
  continuation)
    trap 'node infrastructure.mjs cleanup; node infrastructure.mjs audit; node report.mjs' EXIT
    node opencli-n1.mjs
    node opencli-pipe.mjs
    node opencli-audit.mjs
    node opencli-audit.mjs o2-trace
    node cdp-defaults.mjs
    node workers.mjs
    node tasks.mjs n3-snapshot
    node token-budget.mjs
    node routing.mjs n4
    node routing.mjs n5
    node recording.mjs record
    node recording.mjs verify
    ;;
  n1)
    node opencli-n1.mjs "${@:2}"
    if [[ $# -eq 1 ]]; then
      node opencli-pipe.mjs
      node opencli-audit.mjs
      node opencli-audit.mjs o2-trace
      node cdp-defaults.mjs
    fi
    ;;
  n2) node workers.mjs "${@:2}" ;;
  n3) node tasks.mjs n3-snapshot "${@:2}"; node token-budget.mjs ;;
  n4|n5) node routing.mjs "$@" ;;
  n6)
    if [[ $# -ge 2 ]]; then
      node recording.mjs "$2"
    else
      node recording.mjs record
      node recording.mjs verify
    fi
    ;;
  *) printf 'Unknown module %s\n' "$module" >&2; exit 2 ;;
esac
