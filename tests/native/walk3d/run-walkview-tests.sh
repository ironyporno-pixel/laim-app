#!/bin/sh
# Walk3DWalkCore.swift 호스트 단위 테스트 (macOS · Linux, swiftc 필요 — 없으면 건너뜀)
#   실행: sh tests/native/walk3d/run-walkview-tests.sh
#  ※ 테스트 파일에 최상위 코드(main)가 있어 임시 폴더에 main.swift 로 복사해 함께 컴파일한다
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
CORE="$REPO/modules/laim-walk/ios/Walk3DWalkCore.swift"
if ! command -v swiftc >/dev/null 2>&1; then
  echo "swiftc 없음 — Walk3DWalkCore 단위 테스트를 건너뜁니다 (tests/native/walk3d/README.md 참고)"
  exit 0
fi
TMP=$(mktemp -d)
cp "$CORE" "$TMP/Walk3DWalkCore.swift"
cp "$HERE/walkViewTests.swift" "$TMP/main.swift"
(cd "$TMP" && swiftc -O Walk3DWalkCore.swift main.swift -o walkViewTests)
"$TMP/walkViewTests"
rm -rf "$TMP"
