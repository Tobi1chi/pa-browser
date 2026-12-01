#!/usr/bin/env bash
set -euo pipefail
export PATH="$HOME/.local/node/bin:$PATH" npm_config_cache=/data/pa-work/.cache/npm TMPDIR=/data/pa-work/tmp
base=/data/pa-work/pa-browser
scope="$base/ego/mobile-mix"
cd "$scope"
entry="${1:?Specify mobile-novnc.mjs or mix-nostealth.mjs}"
case "$entry" in
  mobile-novnc.mjs|mix-nostealth.mjs) ;;
  *) exit 2 ;;
esac
node_path="$(command -v node)"
run="$(mktemp -d "$scope/tmp-${entry%.mjs}.XXXXXX")"
mkdir -p "$run"/{home,cache,config,data,state,sockets,dsh}
mkdir -p "$scope/raw"
export HOME="$run/home" XDG_CACHE_HOME="$run/cache" XDG_CONFIG_HOME="$run/config"
export XDG_DATA_HOME="$run/data" XDG_STATE_HOME="$run/state" DSH_HOME="$run/dsh"
export AGENT_BROWSER_SOCKET_DIR="$run/sockets" EGO_CONTINUATION_RUN="$run"
export DISPLAY=:71
unset WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS XDG_RUNTIME_DIR XAUTHORITY
mounts=(
  --die-with-parent --unshare-user --unshare-net --unshare-pid --as-pid-1
  --ro-bind /usr /usr --symlink usr/lib /lib --symlink usr/lib64 /lib64 --symlink usr/bin /bin
  --proc /proc --dev /dev --tmpfs /dev/shm --tmpfs /tmp --setenv TMPDIR /tmp
  --ro-bind "$node_path" "$node_path"
  --ro-bind "$base/trial" "$base/trial"
  --ro-bind "$base/ego/host" "$base/ego/host"
  --bind "$scope" "$scope"
)
for file in /etc/ld.so.cache /etc/fonts /etc/passwd /etc/group /etc/hosts /etc/nsswitch.conf /etc/resolv.conf /etc/ssl /etc/localtime /var/cache/fontconfig; do
  if [[ -e "$file" ]]; then mounts+=(--ro-bind "$file" "$file"); fi
done
exec /usr/bin/bwrap "${mounts[@]}" --chdir "$scope" /usr/bin/bash -c '
  set -euo pipefail
  mkdir -m 1777 /tmp/.X11-unix
  LD_LIBRARY_PATH="$1/usr/lib/x86_64-linux-gnu" \
    "$1/usr/bin/Xvfb" "$DISPLAY" -screen 0 1280x900x24 -nolisten tcp -fp built-ins \
    >"$EGO_CONTINUATION_RUN/xvfb.log" 2>&1 &
  xvfb=$!
  trap "kill $xvfb 2>/dev/null || true; wait $xvfb 2>/dev/null || true" EXIT
  for attempt in {1..100}; do
    if [[ -S /tmp/.X11-unix/X71 ]]; then break; fi
    kill -0 "$xvfb"
    sleep 0.05
  done
  test -S /tmp/.X11-unix/X71
  "$2" "$3"
' mobile-mix "$base/trial/deps/x11" "$node_path" "$entry"
