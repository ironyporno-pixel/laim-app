#!/bin/sh
# 지점 3링 합성 샘플(PPM) 만들기 — run-core-tests.sh 와 같은 호스트 Swift 사용
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
CORE="$REPO/modules/laim-walk/ios/WalkPointCaptureCore.swift"
OUTDIR="${1:-/workspace/tmp/roadview-point-sample}"
mkdir -p "$OUTDIR"
OUT="$OUTDIR/sampleRun"
if command -v swiftc >/dev/null 2>&1; then
  TMP=$(mktemp -d); swiftc -O "$CORE" "$HERE/sampleRun.swift" -o "$TMP/sampleRun"; "$TMP/sampleRun" "$OUTDIR"; rm -rf "$TMP"
elif [ -f /workspace/tmp/swift/build.sh ]; then
  export PATH=/workspace/tmp/swift/swift-6.1.2-RELEASE-debian12/usr/bin:$PATH
  export LD_LIBRARY_PATH=/workspace/tmp/swift/libs:/workspace/tmp/swift/swift-6.1.2-RELEASE-debian12/usr/lib/swift/linux
  sh /workspace/tmp/swift/build.sh "$OUT" "$CORE" "$HERE/sampleRun.swift"
  "$OUT" "$OUTDIR"
fi
