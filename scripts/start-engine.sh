#!/usr/bin/env bash
set -euo pipefail
if (( $# < 1 || $# > 2 )); then
  echo '用法: start-engine.sh codex|claude|agy|gemini|openclaw [开发目录]' >&2
  exit 2
fi
engine=$1
case "$engine" in
  claude) args=(claude --happy-starting-mode remote) ;;
  codex|agy|gemini|openclaw) args=("$engine") ;;
  *) echo "未知的开发助手: $engine" >&2; exit 2 ;;
esac
cli=${HAPPY_HARMONY_CLI:-happy}
if [[ "$cli" != happy && "$cli" != /* ]]; then
  echo 'HAPPY_HARMONY_CLI 需要 Happy CLI 的绝对路径。' >&2
  exit 2
fi
if ! command -v "$cli" >/dev/null || [[ "$cli" == /* && ! -x "$cli" ]]; then
  echo '未找到可执行的 Happy CLI，请检查 PATH 或 HAPPY_HARMONY_CLI。' >&2
  exit 127
fi

export HAPPY_HOME_DIR="${HAPPY_HARMONY_HOME:-${XDG_STATE_HOME:-$HOME/.local/state}/happy-harmony}"
if [[ "$HAPPY_HOME_DIR" != /* ]]; then HAPPY_HOME_DIR="$PWD/$HAPPY_HOME_DIR"; fi
cd -- "${2:-.}"
mkdir -p -m 700 -- "$HAPPY_HOME_DIR"
if [[ "$engine" == agy ]]; then
  # Older Happy builds forward unknown subcommands to Claude.
  help=$("$cli" --help) || exit 1
  if ! grep -Eq '(^|[[:space:]])happy agy([[:space:]]|$)' <<<"$help"; then
    echo '这个 Happy CLI 没有在帮助中声明 happy agy。请使用支持 Antigravity 的版本，见 docs/weekly-device-e2e.md。' >&2
    exit 2
  fi
fi
exec "$cli" "${args[@]}"
