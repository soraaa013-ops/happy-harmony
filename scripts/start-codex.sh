#!/usr/bin/env bash
set -euo pipefail
if (( $# > 1 )); then
  echo '用法: start-codex.sh [开发目录]' >&2
  exit 2
fi
exec "$(dirname "$0")/start-engine.sh" codex "$@"
