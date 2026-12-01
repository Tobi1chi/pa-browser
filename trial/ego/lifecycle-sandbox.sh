#!/usr/bin/env bash
set -euo pipefail
scope="$(cd "$(dirname "$0")" && pwd)"
base="$(dirname "$scope")"
chrome="$base/../trial/deps/chrome/chrome-linux64"
node="$(readlink -f "$(command -v node)")"
mkdir -p "$scope"/{scratch,isolated-user}
mounts=(
  --die-with-parent --unshare-user --unshare-pid --unshare-ipc
  --ro-bind /usr /usr --symlink usr/lib /lib --symlink usr/lib64 /lib64
  --proc /proc --dev /dev --tmpfs /dev/shm
  --bind "$scope/scratch" /tmp --setenv TMPDIR /tmp
  --bind "$scope/isolated-user" "$HOME"
  --bind "$scope" "$scope"
  --ro-bind "$node" /opt/ego-trial-node
  --ro-bind "$chrome" /opt/chrome-for-testing
  --ro-bind "$base/audit/package" /opt/ego-package
  --unsetenv DISPLAY --unsetenv DBUS_SESSION_BUS_ADDRESS --unsetenv XDG_RUNTIME_DIR
)
for source in /etc/ld.so.cache /etc/fonts /etc/passwd /etc/group /etc/hosts /etc/nsswitch.conf /etc/resolv.conf /etc/ssl /etc/localtime /var/cache/fontconfig; do
  if [[ -e "$source" ]]; then mounts+=(--ro-bind "$source" "$source"); fi
done
if [[ -e "$base/host/node_modules/@deepseek-ai/dsh/package.json" ]]; then
  mounts+=(--ro-bind "$base/host" /opt/dsh-host)
fi
exec bwrap "${mounts[@]}" --chdir "$scope" /opt/ego-trial-node "$@"
