# tests/native/walk3d — 「3D 라이다」 면별 사진 UV 텍스처 베이커 호스트 검증 (빌드 29)

`modules/laim-walk/ios/WalkOnDevice3DCore.swift` 는 UIKit·ARKit 없이 Foundation + Swift 표준 SIMD 만 쓰는
순수 계산부다(투영·회전 매핑, 깊이 버퍼 가림, 프레임 점수, 아틀라스 배분/패킹, 면 패치 어파인 재샘플,
이웃 색 채움, USD/USDZ). 그래서 iOS 와 **같은 파일을** 호스트 Swift 로 컴파일해 수치로 검증할 수 있다.

| 파일 | 하는 일 |
|---|---|
| `coreTests.swift` | 단위 테스트 71개 — 합성 pose·intrinsics·이미지로 투영 좌표(세로 회전 포함)·가림·프레임 선택·패킹 겹침·UV=슬롯 모서리·패치 재샘플(UV 로 읽은 텍셀 = 그 점의 사진 색)·이웃 색 채움·다층(층별 y)·USD st·USDZ 64바이트 정렬 |
| `sampleRun.swift` | 합성 스캔으로 전체 파이프라인 실행 → `atlas.rgba` · `scene.usda` · `stats.txt`, 그리고 `zip` 모드로 `lidar3d.usdz` 생성 |
| `sample_gen.py` | 합성 2층 스캔(mesh.json·path.json·frames/*.jpg·호스트 입력) 생성 |
| `sample_validate.py` | 아틀라스 JPEG 인코드 → USDZ 구조/64바이트 정렬 확인 · USD 의 st 로 텍스처를 읽어 '진짜 무늬' 와 오차 측정 · 가상 시점 렌더 프리뷰 |
| `run-core-tests.sh` | swiftc 로 `coreTests.swift` 컴파일·실행 (swiftc 없으면 건너뜀) |
| `walkViewTests.swift` | 빌드 31 「3D로 보기」 1인칭 로드뷰(`Walk3DWalkCore.swift`) 단위 테스트 118개 — 시작 카메라 자세→시선·걷기 방향, 피치 ±60° 제한, 눈높이 1.5m·Y 고정, 바운딩 박스 자르기, 카메라 쿼터니언(R_y·R_x), 천장 꼭짓점/삼각형 판별 |
| `run-walkview-tests.sh` | swiftc 로 `Walk3DWalkCore.swift` + `walkViewTests.swift` 컴파일·실행 (swiftc 없으면 건너뜀) |

## 실행
```sh
# 1) 코어 단위 테스트 · 1인칭 로드뷰 계산(walkViewTests) 단위 테스트
sh tests/native/walk3d/run-core-tests.sh
sh tests/native/walk3d/run-walkview-tests.sh

# 2) 합성 스캔 전체 파이프라인 (Python: numpy · Pillow 필요)
cd tests/native/walk3d
python3 sample_gen.py                 # scan/ · host/ 생성
swiftc -O ../../../modules/laim-walk/ios/WalkOnDevice3DCore.swift sampleRun.swift -o /tmp/sampleRun
/tmp/sampleRun bake host out 4096     # out/atlas.rgba · scene.usda · stats.txt
python3 sample_validate.py            # out/texture.jpg · lidar3d.usdz · atlas_preview.png · view_*.png · validate.json
```

## 빌드 29 실측 결과 (2026-12-31, 호스트 Swift 6.1.2 · 리눅스 x86_64)
- 코어 단위 테스트 **71/71 통과**
- 합성 2층(1,600 삼각형 · 60 프레임 · atlas 4096²) → 질감 면적 커버리지 **85.9%** · 밀도 352 텍셀/m ·
  ground truth 대비 면별 MAE **평균 2.67 / 중앙값 1.29 / p90 5.53 / p99 23.3** (0..255)
- USDZ 1.39MB (`scene.usda` 180KB + `texture.jpg` 1.18MB), stored ZIP · 모든 데이터 64바이트 정렬 ✓

## 빌드 31 실측 결과 (2026-12-31, 호스트 Swift 6.1.2 · 리눅스 x86_64)
- `walkViewTests.swift` **118/118 통과** (1인칭 로드뷰 시작 자세·시선·걷기·피치 제한·Y 고정·카메라 쿼터니언·천장 판별)
