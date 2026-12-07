#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/harmony-env.sh
if [[ ! -x "$HARMONY_TOOLS_DIR/bin/hvigorw" || ! -x "$HARMONY_TOOLS_DIR/bin/ohpm" ]]; then
  echo 'Missing Huawei Command Line Tools. See docs/device-demo.md.' >&2
  exit 1
fi
output_dir="${1:-artifacts}"
mkdir -p artifacts "$output_dir"
exec 9>artifacts/.release-build.lock
flock 9
HAPPY_HARMONY_DISTRIBUTION=appgallery npm run build
(
  cd harmony
  export PATH="$DEVECO_NODE_HOME/bin:$PATH"
  "$HARMONY_TOOLS_DIR/bin/ohpm" install
  "$HARMONY_TOOLS_DIR/bin/hvigorw" --mode project -p product=default -p buildMode=release assembleApp --no-daemon
)
python3 scripts/release_artifacts.py harmony/build/outputs/default/harmony-default-unsigned.app "$output_dir/happy-harmony-unsigned.app"
sha256sum "$output_dir"/happy-harmony-unsigned.{hap,app}
