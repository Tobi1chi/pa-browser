#!/usr/bin/env bash
set -euo pipefail
export PATH=$HOME/.local/node/bin:$PATH npm_config_cache=/data/pa-work/.cache/npm TMPDIR=/data/pa-work/tmp

scope="$(cd "$(dirname "$0")" && pwd)"
base="$(dirname "$scope")"
trial="$base/../trial"
node_path="$(readlink -f "$(command -v node)")"
mkdir -p "$scope/home" "$scope/tmp" "$scope/raw"
export HOME="$scope/home" TMPDIR="$scope/tmp" XDG_RUNTIME_DIR="$scope/tmp"
mounts=(
  --die-with-parent --unshare-user --unshare-pid --as-pid-1 --unshare-ipc
  --ro-bind /usr /usr --symlink usr/lib /lib --symlink usr/lib64 /lib64 --symlink usr/bin /bin
  --proc /proc --dev /dev --tmpfs /dev/shm --tmpfs /tmp
  --ro-bind "$node_path" "$node_path"
  --ro-bind "$base/host" "$base/host"
  --ro-bind "$base/panel" "$base/panel"
  --ro-bind "$trial" "$trial"
  --bind "$scope" "$scope"
)
for source in /etc/ld.so.cache /etc/fonts /etc/passwd /etc/group /etc/hosts /etc/nsswitch.conf /etc/resolv.conf /etc/ssl /etc/localtime /var/cache/fontconfig; do
  if [[ -e "$source" ]]; then mounts+=(--ro-bind "$source" "$source"); fi
done
if [[ ${ATTACH_HOST_NETWORK:-0} != 1 ]]; then mounts+=(--unshare-net); fi
exec /usr/bin/bwrap "${mounts[@]}" --chdir "$scope" "$node_path" attach.mjs "$@"
