#!/usr/bin/env bash
set -euo pipefail
export PATH=$HOME/.local/node/bin:$PATH npm_config_cache=/data/pa-work/.cache/npm TMPDIR=/data/pa-work/tmp
cd /data/pa-work/pa-browser/ego/benchmark
base=/data/pa-work/pa-browser
node_path="$(command -v node)"
mkdir -p home tmp cache config data state sockets raw
export HOME="$PWD/home" TMPDIR="$PWD/tmp" XDG_CACHE_HOME="$PWD/cache"
export XDG_CONFIG_HOME="$PWD/config" XDG_DATA_HOME="$PWD/data" XDG_STATE_HOME="$PWD/state"
export DSH_HOME="$PWD/home/dsh" EGO_TRIAL_SCOPE="$PWD" AGENT_BROWSER_SOCKET_DIR="$PWD/sockets"
unset DISPLAY WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS XDG_RUNTIME_DIR
mounts=(
  --die-with-parent --unshare-user --unshare-net --unshare-pid --as-pid-1
  --ro-bind /usr /usr --symlink usr/lib /lib --symlink usr/lib64 /lib64
  --proc /proc --dev /dev --tmpfs /dev/shm --tmpfs /tmp
  --ro-bind "$node_path" "$node_path"
  --ro-bind "$base/ego/host" "$base/ego/host"
  --ro-bind "$base/trial" "$base/trial"
  --bind "$PWD" "$PWD"
)
for source in /etc/ld.so.cache /etc/fonts /etc/passwd /etc/group /etc/hosts /etc/nsswitch.conf /etc/ssl /etc/localtime /var/cache/fontconfig; do
  if [[ -e "$source" ]]; then mounts+=(--ro-bind "$source" "$source"); fi
done
exec /usr/bin/bwrap "${mounts[@]}" --chdir "$PWD" "$node_path" benchmark.mjs "$@"
