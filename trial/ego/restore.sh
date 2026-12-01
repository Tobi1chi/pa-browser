#!/usr/bin/env bash
set -euo pipefail
export PATH="$HOME/.local/node/bin:$PATH" npm_config_cache=/data/pa-work/.cache/npm TMPDIR=/data/pa-work/tmp

scope=/data/pa-work/pa-browser/ego/restore
trial=/data/pa-work/pa-browser/trial
node_path="$(command -v node)"
mkdir -p "$scope"/{home,tmp,raw}
export HOME="$scope/home" TMPDIR="$scope/tmp"
unset DISPLAY WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS XDG_RUNTIME_DIR
mounts=(
  --die-with-parent --unshare-user --unshare-net --unshare-pid --unshare-ipc
  --ro-bind /usr /usr --symlink usr/lib /lib --symlink usr/lib64 /lib64 --symlink usr/bin /bin
  --proc /proc --dev /dev --tmpfs /dev/shm --tmpfs /tmp
  --ro-bind "$node_path" "$node_path"
  --ro-bind "$trial" "$trial"
  --bind "$scope" "$scope"
)
for source in /etc/ld.so.cache /etc/fonts /etc/passwd /etc/group /etc/hosts /etc/nsswitch.conf /etc/localtime /var/cache/fontconfig; do
  if [[ -e "$source" ]]; then mounts+=(--ro-bind "$source" "$source"); fi
done
exec /usr/bin/bwrap "${mounts[@]}" --chdir "$scope" "$node_path" "$scope/restore.mjs" "$@"
