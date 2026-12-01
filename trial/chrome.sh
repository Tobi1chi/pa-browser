#!/usr/bin/env bash
set -eu
ulimit -c 0
root="$(cd "$(dirname "$0")" && pwd)"
chrome="$root/deps/chrome/chrome-linux64/chrome"
scope="${TRIAL_SCOPE:?TRIAL_SCOPE is required}"
case "$scope" in "$root"/tmp/*) ;; *) exit 2 ;; esac
mkdir -p "$scope/home" "$scope/tmp" "$scope/config" "$scope/cache"
export HOME="$scope/home" TMPDIR="$scope/tmp"
export XDG_CONFIG_HOME="$scope/config" XDG_CACHE_HOME="$scope/cache"
unset DBUS_SESSION_BUS_ADDRESS XDG_RUNTIME_DIR

filtered_args=()
override_requested=false
for arg in "$@"; do
  case "$arg" in
    --disable-blink-features=*)
      if [[ ",${arg#*=}," != *,AutomationControlled,* ]]; then
        filtered_args+=("$arg")
        continue
      fi
      override_requested=true
      IFS=, read -r -a features <<< "${arg#*=}"
      allowed_features=()
      for feature in "${features[@]}"; do
        [[ "$feature" == AutomationControlled ]] || allowed_features+=("$feature")
      done
      if [[ ${#allowed_features[@]} -gt 0 ]]; then
        kept=$(IFS=,; printf '%s' "${allowed_features[*]}")
        filtered_args+=("--disable-blink-features=$kept")
      fi
      ;;
    *) filtered_args+=("$arg") ;;
  esac
done
if [[ -f "$scope/launch-audit-request" ]]; then
  override_forwarded=false
  for arg in "${filtered_args[@]}"; do
    if [[ "$arg" == --disable-blink-features=* && ",${arg#*=}," == *,AutomationControlled,* ]]; then
      override_forwarded=true
    fi
  done
  (umask 077; printf '{"overrideRequested":%s,"overrideForwarded":%s}\n' "$override_requested" "$override_forwarded" > "$scope/launch-audit.json")
fi

flags=(
  --remote-debugging-address=127.0.0.1 --no-first-run --no-default-browser-check
  --disable-background-networking --disable-component-update --disable-sync
  --disable-domain-reliability --metrics-recording-only --disable-crash-reporter
)
if [[ "${TRIAL_CHROME_SANDBOX:-bwrap}" == native ]]; then
  exec "$chrome" "${flags[@]}" "${filtered_args[@]}"
fi
mounts=(
  --die-with-parent --unshare-user --unshare-pid --as-pid-1
  --ro-bind /usr /usr --symlink usr/lib /lib --symlink usr/lib64 /lib64
  --proc /proc --dev /dev --tmpfs /dev/shm --tmpfs /tmp --setenv TMPDIR /tmp
  --ro-bind "$root/deps/chrome/chrome-linux64" "$root/deps/chrome/chrome-linux64"
  --bind "$scope" "$scope"
)
for source in /etc/ld.so.cache /etc/fonts /etc/passwd /etc/group /etc/hosts /etc/nsswitch.conf /etc/resolv.conf /etc/ssl /etc/localtime /var/cache/fontconfig; do
  if [[ -e "$source" ]]; then mounts+=(--ro-bind "$source" "$source"); fi
done
if [[ -n "${TRIAL_X11_SOCKET_DIR:-}" ]]; then
  mounts+=(--ro-bind "$TRIAL_X11_SOCKET_DIR" /tmp/.X11-unix)
fi
if [[ -n "${TRIAL_XAUTHORITY:-}" ]]; then
  mounts+=(--ro-bind "$TRIAL_XAUTHORITY" "$TRIAL_XAUTHORITY")
fi
if [[ -n "${TRIAL_EXTENSION_DIR:-}" ]]; then
  mounts+=(--ro-bind "$TRIAL_EXTENSION_DIR" "$TRIAL_EXTENSION_DIR")
fi
exec bwrap "${mounts[@]}" --chdir "$scope" "$chrome" --no-sandbox "${flags[@]}" "${filtered_args[@]}"
