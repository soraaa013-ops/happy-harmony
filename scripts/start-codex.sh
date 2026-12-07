#!/usr/bin/env bash
set -euo pipefail
if (( $# > 1 )); then
  echo '用法: start-codex.sh [开发目录]' >&2
  exit 2
fi
if ! command -v happy >/dev/null; then
  echo '未找到 happy。请安装 Happy CLI 并将它加入 PATH，详见 docs/device-demo.md。' >&2
  exit 127
fi
# Keep this phone's Happy login independent of other sessions on the server.
export HAPPY_HOME_DIR="${HAPPY_HARMONY_HOME:-${XDG_STATE_HOME:-$HOME/.local/state}/happy-harmony}"
if [[ "$HAPPY_HOME_DIR" != /* ]]; then HAPPY_HOME_DIR="$PWD/$HAPPY_HOME_DIR"; fi
cd -- "${1:-.}"
mkdir -p -m 700 -- "$HAPPY_HOME_DIR"
exec happy codex
