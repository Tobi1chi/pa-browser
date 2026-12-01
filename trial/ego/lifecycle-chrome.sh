#!/usr/bin/env bash
set -euo pipefail
exec /opt/chrome-for-testing/chrome \
  --disable-background-networking --disable-component-update --disable-sync \
  --metrics-recording-only --disable-crash-reporter \
  "$@" 2>>"${EGO_TRIAL_CHROME_LOG:?}"
