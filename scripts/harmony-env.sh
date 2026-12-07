# Source this file before invoking Huawei command-line tools directly.
export HARMONY_TOOLS_DIR="${HARMONY_TOOLS_DIR:-$HOME/.local/share/harmony-sdk/command-line-tools}"
if [[ -z "${JAVA_HOME:-}" ]]; then
  javac_path="$(command -v javac)" || { echo 'JDK 17 is required. Set JAVA_HOME to its installation directory.' >&2; return 1; }
  JAVA_HOME="$(dirname "$(dirname "$(readlink -f "$javac_path")")")"
fi
export JAVA_HOME
export DEVECO_SDK_HOME="$HARMONY_TOOLS_DIR/sdk"
export DEVECO_NODE_HOME="$HARMONY_TOOLS_DIR/tool/node"
export PATH="$HARMONY_TOOLS_DIR/bin:$DEVECO_SDK_HOME/default/openharmony/toolchains:$JAVA_HOME/bin:$PATH"
