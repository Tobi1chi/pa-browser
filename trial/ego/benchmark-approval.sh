#!/usr/bin/env bash
set -euo pipefail
export PATH=$HOME/.local/node/bin:$PATH npm_config_cache=/data/pa-work/.cache/npm TMPDIR=/data/pa-work/tmp
base=/data/pa-work/pa-browser
root="$base/ego"
scope="$root/benchmark"
cd "$scope"
node_path="$(command -v node)"
mkdir -p "$scope/home" "$scope/tmp" "$scope/raw"
export HOME="$scope/home" TMPDIR="$scope/tmp"
mounts=(
  --die-with-parent --unshare-user --unshare-net --unshare-pid --as-pid-1
  --ro-bind /usr /usr --symlink usr/lib /lib --symlink usr/lib64 /lib64 --symlink usr/bin /bin
  --proc /proc --dev /dev --tmpfs /dev/shm --tmpfs /tmp
  --ro-bind "$node_path" "$node_path"
  --ro-bind "$base/trial" "$base/trial"
  --bind "$root" "$root"
)
for source in /etc/ld.so.cache /etc/fonts /etc/passwd /etc/group /etc/hosts /etc/nsswitch.conf /etc/resolv.conf /etc/ssl /etc/localtime /var/cache/fontconfig; do
  if [[ -e "$source" ]]; then mounts+=(--ro-bind "$source" "$source"); fi
done
exec /usr/bin/bwrap "${mounts[@]}" --chdir "$root" /usr/bin/bash -c '
  set -euo pipefail
  export DISPLAY=:68
  mkdir -m 1777 /tmp/.X11-unix
  display_log="$(mktemp "$1/raw/approval-xvfb.XXXXXX")"
  LD_LIBRARY_PATH="$(dirname "$2")/../lib/x86_64-linux-gnu" \
    "$2" "$DISPLAY" -screen 0 1024x768x24 -nolisten tcp -fp built-ins >"$display_log" 2>&1 &
  xvfb=$!
  trap "kill $xvfb 2>/dev/null || true; wait $xvfb 2>/dev/null || true" EXIT
  for attempt in {1..60}; do
    if [[ -S /tmp/.X11-unix/X68 ]]; then break; fi
    kill -0 "$xvfb"
    sleep 0.05
  done
  test -S /tmp/.X11-unix/X68
  bash ./host-run.sh approval 48768
' approval "$scope" "$base/trial/deps/x11/usr/bin/Xvfb"
