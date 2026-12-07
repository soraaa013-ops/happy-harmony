#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
rev=e00cdde6ff787f801361ff85ed085775c775d4c5
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
curl -fsSL "https://codeload.github.com/slopus/tailcat/tar.gz/$rev" | tar xz -C "$tmp"
cd "$tmp/tailcat-$rev"
mkdir harmony
cp "$root/client/tailcat/"*.go harmony/
export GOOS=js GOARCH=wasm GOTOOLCHAIN=go1.27.2
go build -trimpath -tags "$(cat build-tags.txt)" -ldflags='-s -w' -o "$tmp/agent.wasm" ./harmony
python3 "$root/scripts/package-tailcat.py" "$tmp/agent.wasm" "$(go env GOROOT)/lib/wasm/wasm_exec.js" "$root/harmony/entry/src/main/resources/rawfile/tailcat-runtime.js"
