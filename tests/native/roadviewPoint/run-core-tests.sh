#!/bin/sh
# WalkPointCaptureCore.swift 호스트 단위 테스트 (macOS · Linux, swiftc 필요 — 없으면 건너뜀)
#   실행: sh tests/native/roadviewPoint/run-core-tests.sh
#   이 컨테이너처럼 swiftc 가 PATH 에 없으면 /workspace/tmp/swift/build.sh 로 컴파일한다.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
CORE="$REPO/modules/laim-walk/ios/WalkPointCaptureCore.swift"
OUT="${TMPDIR:-/tmp}/laim-point-core-tests"
if command -v swiftc >/dev/null 2>&1; then
  TMP=$(mktemp -d)
  swiftc -O "$CORE" "$HERE/coreTests.swift" -o "$TMP/coreTests"
  "$TMP/coreTests"
  rm -rf "$TMP"
elif [ -f /workspace/tmp/swift/build.sh ]; then
  export PATH=/workspace/tmp/swift/swift-6.1.2-RELEASE-debian12/usr/bin:$PATH
  export LD_LIBRARY_PATH=/workspace/tmp/swift/libs:/workspace/tmp/swift/swift-6.1.2-RELEASE-debian12/usr/lib/swift/linux
  sh /workspace/tmp/swift/build.sh "$OUT" "$CORE" "$HERE/coreTests.swift"
  "$OUT"
else
  echo "swiftc 없음 — Swift 코어 단위 테스트를 건너뜁니다 (tests/native/roadviewPoint/README.md 참고)"
  exit 0
fi
