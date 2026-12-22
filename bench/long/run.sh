#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
root="$PWD"
unset FLOW_RECORD_DIR
if [[ "${FLOW_RECORD:-0}" == 1 ]]; then
  [[ "${FLOW_ONLY:-}" == game2048 ]] || { echo 'Recording requires FLOW_ONLY=game2048' >&2; exit 2; }
  mkdir -p "$root/.local"
  FLOW_RECORD_DIR=$(mktemp -d "$root/.local/board-takes-XXXXXXXX")
  export FLOW_RECORD_DIR
  echo "TAKES $FLOW_RECORD_DIR"
fi
cli="${DSH_CLI:-/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh}"
credential="${DSH_HOME:-$HOME/.dsh}/.credentials.yaml"
work=$(mktemp -d /private/tmp/desktop-long.XXXXXXXX)
trap 'rm -rf -- "$work"' EXIT
export DSH_HOME="$work/home" DSH_PERMISSION_MODE=read-only
mkdir -p "$work/empty"
"$cli" plugin --profile headless add "${FLOW_PACKAGE:-$root}"
cat > "$work/test.yml" <<EOF2
- id: headless-runner
  disabled: true
- id: credentials
  disabled: false
  config:
    path: $(node -p 'JSON.stringify(process.argv[1])' "$credential")
    watch: false
- id: llm-deepseek
  config:
    reasoningEffort: 'off'
- insert:
    - id: computer-use
      name: '@deepseek-ai/dsh-computer-use'
    - id: cua-macos
      name: '@deepseek-ai/dsh-cua-macos'
    - id: long-bench
      name: $(node -p 'JSON.stringify(process.argv[1])' "$root/bench/long/host.js")
EOF2
cd "$work/empty"
"$cli" headless --patch "$work/test.yml" "Isolated long-horizon browser benchmark"
