#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
work="$PWD"
export PATH="$HOME/.local/node/bin:$PATH" npm_config_cache=/data/pa-work/.cache/npm TMPDIR=/data/pa-work/tmp
export HOME="$work/deps/home" XDG_CACHE_HOME="$work/deps/cache" XDG_CONFIG_HOME="$work/deps/config"
export npm_config_cache="$work/deps/npm-cache" TMPDIR="$work/tmp"
export CI=1 DO_NOT_TRACK=1 npm_config_audit=false npm_config_fund=false
mkdir -p "$HOME" "$XDG_CACHE_HOME" "$XDG_CONFIG_HOME" "$npm_config_cache" "$TMPDIR" deps/downloads raw
chmod +x chrome.sh

pids=()
for lock in locks/*.json; do
  dir="deps/$(basename "$lock" .json)"
  if [[ -e "$dir/node_modules/.package-lock.json" ]] && cmp -s "$lock" "$dir/package-lock.json"; then continue; fi
  (
    mkdir -p "$dir"
    node -e 'const fs=require("fs");const p=JSON.parse(fs.readFileSync(process.argv[1]));fs.writeFileSync(process.argv[2],JSON.stringify({private:true,dependencies:p.packages[""].dependencies},null,2)+"\n")' "$lock" "$dir/package.json"
    cp "$lock" "$dir/package-lock.json"
    npm install --ignore-scripts --prefix "$dir" > "raw/npm-$(basename "$dir").log" 2>&1
  ) &
  pids+=("$!")
done

download_dir=deps/downloads
if [[ ! -x deps/chrome/chrome-linux64/chrome ]]; then
  (
    curl -fsSL --max-time 90 https://googlechromelabs.github.io/chrome-for-testing/known-good-versions-with-downloads.json -o "$download_dir/chrome-index.json"
    chrome_url=$(node -e 'const x=require("./deps/downloads/chrome-index.json");console.log(x.versions.find(v=>v.version==="158.0.8127.88").downloads.chrome.find(c=>c.platform==="linux64").url)')
    curl -fsSL --retry 1 --max-time 300 -D "$download_dir/chrome-headers.txt" "$chrome_url" -o "$download_dir/chrome-linux64.zip"
    mkdir -p deps/chrome
    unzip -qo "$download_dir/chrome-linux64.zip" -d deps/chrome
  ) &
  pids+=("$!")
fi

revision=e815299b0bcbac849fa540c768ef21845365c9eb
(
  hf="https://huggingface.co/deepseek-ai/DeepSeek-V3/resolve/$revision"
  if [[ ! -s "$download_dir/deepseek-tokenizer.json" ]]; then
    if curl -fsSL --max-time 90 -D "$download_dir/deepseek-headers.txt" "$hf/tokenizer.json" -o "$download_dir/deepseek-tokenizer.pending"; then
      mv "$download_dir/deepseek-tokenizer.pending" "$download_dir/deepseek-tokenizer.json"
    else
      printf 'DeepSeek tokenizer unavailable. Using o200k_base only.\n' > raw/deepseek-download.log
    fi
  fi
  if [[ ! -s "$download_dir/deepseek-tokenizer-config.json" ]]; then
    if curl -fsSL --max-time 30 -D "$download_dir/deepseek-config-headers.txt" "$hf/tokenizer_config.json" -o "$download_dir/deepseek-tokenizer-config.pending"; then
      mv "$download_dir/deepseek-tokenizer-config.pending" "$download_dir/deepseek-tokenizer-config.json"
    fi
  elif [[ ! -s "$download_dir/deepseek-config-headers.txt" ]]; then
    curl -fsSLI --max-time 20 "$hf/tokenizer_config.json" -o "$download_dir/deepseek-config-headers.txt" || true
  fi
) &
pids+=("$!")
if [[ ! -x deps/x11/usr/bin/xdotool || ! -s raw/apt-sources.log ]]; then
  (
    mkdir -p deps/apt deps/x11
    cd deps/apt
    packages=(xvfb x11vnc xdotool libxdo3 libvncserver1 libvncclient1)
    apt-get --print-uris download "${packages[@]}" > "$work/raw/apt-sources.log"
    apt-get download "${packages[@]}" > "$work/raw/apt-download.log" 2>&1
    for file in ./*.deb; do dpkg -x "$file" ../x11; done
    for executable in Xvfb x11vnc xdotool; do
      LD_LIBRARY_PATH="$work/deps/x11/usr/lib/x86_64-linux-gnu" ldd "../x11/usr/bin/$executable"
    done > "$work/raw/apt-libraries.log"
  ) &
  pids+=("$!")
fi
failed=0
for pid in "${pids[@]}"; do wait "$pid" || failed=1; done
exit "$failed"
