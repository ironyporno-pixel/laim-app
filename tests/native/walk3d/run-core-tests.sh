#!/bin/sh
# WalkOnDevice3DCore.swift 호스트 단위 테스트 (macOS · Linux, swiftc 필요 — 없으면 건너뜀)
#   실행: sh tests/native/walk3d/run-core-tests.sh
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
CORE="$REPO/modules/laim-walk/ios/WalkOnDevice3DCore.swift"
if ! command -v swiftc >/dev/null 2>&1; then
  echo "swiftc 없음 — Swift 코어 단위 테스트를 건너뜁니다 (tests/native/walk3d/README.md 참고)"
  exit 0
fi
TMP=$(mktemp -d)
swiftc -O "$CORE" "$HERE/coreTests.swift" -o "$TMP/coreTests"
"$TMP/coreTests"
rm -rf "$TMP"
