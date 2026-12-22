#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d "${TMPDIR:-/tmp}/voice-probe.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
swiftc bench/voice/Probe.swift src/voice/Transcriber.swift -o "$work/probe"
measure_phrase() {
  say -v "$1" -o "$work/$4.aiff" "$3"
  "$work/probe" "$work/$4.aiff" "$2" "$3"
}
measure_phrase Tingting zh-CN '把名称改为松树，然后保存。' 1
measure_phrase Tingting zh-CN '把名称改为北京，然后保存。' 2
measure_phrase Tingting zh-CN '停止' 3
measure_phrase Samantha en-US 'Stop' 4
