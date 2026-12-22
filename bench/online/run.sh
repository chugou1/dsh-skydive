#!/bin/bash
# Explicit opt-in. This benchmark uses billable calls through the official DSH model route.
set -euo pipefail
cd "$(dirname "$0")/../.."
root="$PWD"
cli="${DSH_CLI:-/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh}"
credential="${DSH_HOME:-$HOME/.dsh}/.credentials.yaml"
work=$(mktemp -d /private/tmp/desk-trial.XXXXXXXX)
pid=
cleanup() {
  if [[ -n "$pid" ]]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT
export DSH_HOME="$work/home" DSH_PERMISSION_MODE=read-only
dir="$work/FlowDesk.app/Contents"
mkdir -p "$dir/MacOS" "$work/empty"
swiftc bench/online/main.swift -o "$dir/MacOS/FlowDesk"
cat > "$dir/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.dsh.flow.desk</string>
<key>CFBundleName</key><string>FlowDesk</string>
<key>CFBundleExecutable</key><string>FlowDesk</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSUIElement</key><true/>
</dict></plist>
PLIST
if [[ "${FLOW_SUITE:-}" == interaction ]]; then
  export FLOW_FIXTURE_ID="local.dsh.flow.desk.$(node -p "require('node:crypto').randomBytes(16).toString('hex')")"
  plutil -replace CFBundleIdentifier -string "$FLOW_FIXTURE_ID" "$dir/Info.plist"
fi
codesign --force --sign - "$work/FlowDesk.app"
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
    - id: online-bench
      name: $(node -p 'JSON.stringify(process.argv[1])' "$root/bench/online/host.js")
EOF2
"$dir/MacOS/FlowDesk" "$work" &
pid=$!
cd "$work/empty"
"$cli" headless --patch "$work/test.yml" "Isolated UI benchmark"
