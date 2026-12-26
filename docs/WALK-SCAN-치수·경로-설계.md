# 걷며 3D 스캔 — 치수·경로 정렬 설계 (빌드 21, 2026-12-26)

대표님 방향: "화면을 들고 다니면서 공간 전체를 스캔 — 시작 지점에서 문을 열고 들어가고 계단을 올라가서, 사람이 공간 안에
들어간 것처럼 손으로 터치해 가며 구석구석 볼 수 있고, 보면서 '여기서 여기 치수 뭐지?' 하면 알려 주고, AI 가 안 찍은 데를
가이드." 이 문서는 그중 **치수·경로**의 뼈대와 아직 남은 서버 쪽 한 조각을 적어 둔다.

## 지금(빌드 21) 동작하는 것

| 단계 | 어디서 | 상태 |
| --- | --- | --- |
| 걷는 동안 프레임 자동 캡처 (0.8초/0.15m 간격, 빌드 23에서 120장 상한 해제 — 하드 안전 상한 1000장) | `modules/laim-walk` (Swift, ARKit + AVCapture 폴백) | 빌드 21에 포함 · 빌드 23에서 상한 해제 |
| 프레임별 ARKit 카메라 자세(월드 좌표 m, 4x4) → `path.json` | 같은 모듈 · 캐시 `laim-walk/<id>/path.json` | 포함 |
| `ARWorldMap` 저장 → `worldmap.arexperience` | 같은 모듈 (`getCurrentWorldMap` → `NSKeyedArchiver`) | 포함 |
| 멀티파트 업로드 → Modal 복원 → 상태 폴링 | 앱 `WalkScanModal` → `laim.co.kr/api/splat/jobs`(Pages Functions) → Modal `laim-splat-gpu` | 포함(서버는 미배포) |
| 걸어 들어가듯 둘러보기 (드래그·바퀴/버튼·두 손가락 밀기·핀치, 시선 방향으로 걷기) | `laim.co.kr/splat/viewer` (WebGL2, WebView) | 배포됨 |
| 장면 자동 맞춤(가우시안 중앙값=방 한가운데, 크기에서 범위·속도) | 뷰어 `fitScene()` | 배포됨 |
| 두 지점 재기(탭 2점 → 가우시안 중심 3D 점 → 거리, 핀 표시) + 실제 거리 입력으로 눈금 보정 | 뷰어 [치수] 패널 | 배포됨 |
| 이름으로 묻기 — 앱이 붙인 RoomPlan 실측 치수(문·창문·벽·천장·바닥)에서 검색 | 뷰어 [치수] 패널 ← `LaimSplatViewer.setDims()` ← `buildViewerDims(scans[0].summary)` | 배포됨 |
| AR 두 점 측정(raycast `.estimatedPlane`, SceneKit 점·선) | `modules/laim-walk` (`measureAtCenter`/`undoMeasure`/`resetMeasure`) | 네이티브는 포함 · 앱 화면(UI)은 다음 OTA |

## 남은 한 조각 — ARKit 경로 ↔ 스플랫 좌표 정렬 (Umeyama)

gsplat `simple_trainer` 는 `normalize_world_space`(기본 true) 로 장면을 원점 중심으로 정규화하므로,
스플랫 좌표계는 **임의의 방향·눈금(단위)** 이다. 반면 `path.json` 은 ARKit 월드(중력 정렬, 미터)다.
둘을 잇는 유사변환(similarity: 회전 R · 배율 s · 이동 t)만 알면

- 경로 재생("걸어 들어가기" 자동 산책 — 계단·문 통과)이 정확히 되고,
- 두 점 거리가 **미터**로 바로 나오며 (ARKit 드리프트만큼만 오차 — "추정" 표시),
- 뷰어에서 찍은 점을 ARKit 좌표로 되돌려 `ARWorldMap` 앵커와 대조할 수 있다.

정렬은 서버가 이미 갖고 있는 두 좌표계의 같은 카메라 중심들로 계산한다.

1. 앱이 프레임을 `frame_0001.jpg…` 순서로 올리므로, COLMAP 에 등록된 이미지 i 의 카메라 중심 `C_i`(정규화 후 좌표)와
   `path.json` 의 `poses[i-1]`(ARKit m) 가 1:1 이다. (등록 안 된 프레임은 건너뛰고 쌍을 유지)
2. Umeyama 최소자승 유사변환: `C_i ≈ s · R · P_i + t` → `{ s, R(9), t(3), rmsError, pairs }`.
3. Modal 잡 결과에 `result/walk_align.json` 으로 저장하고 `GET /api/splat/jobs/{id}` 응답에 `walk_align_url` 로 노출.
4. 뷰어는 `walk_align.json` 이 있으면:
   - `path` = `s·R·P+t` 로 변환해 "경로 따라 걷기"(≈1 m/s, 계단의 y 변화 포함)를 켜고,
   - `metricScale = 1/s` 로 눈금을 자동 설정(보정 전 "추정 단위" → 자동 보정),
   - 없으면 지금처럼 "추정" 표시 + 수동 눈금 보정.

**서버에서 해야 할 일(미구현, 배포 시 함께)** — `laim-splat-gpu/modal_app.py`:
- `POST /jobs` multipart 에 `walk` (path.json 업로드) 필드를 받아 `input/walk.json` 으로 저장,
- `_stage_export` 뒤에 `walk.json` 이 있으면 COLMAP 카메라 중심(정규화 좌표)과 Umeyama 정렬을 계산해 `result/walk_align.json` 기록,
- 상태 응답에 `walk_align_url` 추가.
- (대안: `ARWorldMap` 을 `ARWorldTrackingConfiguration.initialWorldMap` 로 다시 불러 같은 좌표계에서 측정 — 이건 앱 안에서
  스캔을 '이어 찍기'할 때 쓴다. `worldmap.arexperience` 는 이미 앱 캐시에 저장되고 있다.)

## 미리 넣어 둔 것

- `src/domain/walkScan.ts` — `buildViewerDims(RoomPlanSummary)` 로 실측 치수 목록 생성, `distanceBetween`/`measureSegments`/`formatMeasureMeters`(AR 줄자 계산).
- `WalkScanModal` 은 `stopResult` 로 `{ frames, path, worldMap, distance, elapsed, mode }` 를 받는다 — 업로드 시 `path.json` 파일 URI 도 함께 보낼 수 있게 확장만 하면 된다.
- 뷰어 `window.LaimSplatViewer`: `setDims`, `setMeasureMode`, `openDims`, `askByName`, `getMeasurements`, `loadJob` — 경로 재생·자동 눈금은 여기에 `setWalk({ scale, path })` 로 붙인다.

---

## 빌드 23 — 360° 가이드 스캔 (노란 야간 투시 가이드 · 회전 캡처)

대표님 확정(2026-12-26 밤): 걷기 스캔을 **전체 공간을 360도로 빼놓지 않고 담는 가이드 스캔**으로 바꾼다.
카메라 화면 위에 **노란색 적외선 / 야간 투시경 스타일** 가이드 오버레이를 띄우고, 아직 안 담긴 방향을
안내하며, **다 찍어서 채운 구역은 노란색을 지워 투명하게**(그냥 카메라 화면) 해서 "전체를 다 찍었다"는 확인이
노란색이 점점 사라지는 모습으로 보이게 한다. 가이드는 화면에서 **껐다 켰다** 할 수 있다(꺼도 캡처는 계속).

### 커버리지 판정 (채택한 MVP)

네이티브 `WalkCoverage`(WalkCaptureView.swift) 와 JS `src/domain/walkScan.ts` 의 같은 규칙:

| 항목 | 값 | 설명 |
| --- | --- | --- |
| 방향 섹터 | 12개 × 30° | 스캔 시작 때 보던 방향 = 0°, 시계 방향(오른쪽)으로 30°씩. 프레임 yaw 가 가장 가까운 섹터에 한 장씩 쌓인다 |
| 섹터 채움 | 2장 이상 | 12/12 면 그 위치 칸의 360° 완료 |
| 위치 칸 | 2m 격자 (XZ) | `floor(x/2), floor(z/2)` + 층 `level`(1.5m 마다) — 칸마다 섹터 12개를 따로 센다 |
| 회전 캡처 | yaw 15° 마다, 0.25s 간격 | 제자리에서 돌아도 프레임이 쌓인다 (기존 이동 캡처 0.15m·0.8s 는 그대로) |
| 머무름 캡처 | 0.8s 간격 | 지금 보는 섹터가 아직 덜 찼으면 같은 방향으로 한 장 더 |
| 프레임 수 | 하드 안전 상한 1000장 (평소엔 닿지 않음) | 한 바퀴에 약 24장(15°×24) · 지하~위층을 이어 걸어도 자동 종료되지 않는다 |

- ARKit 에서 쓰는 것: 카메라 pose(방위 yaw·위치), ARPlaneAnchor 분류(`.door` → "문 밖으로" 안내), 높이(층).
- **확장 지점**: ARKit 방 메시(`ARMeshAnchor`)·`ARWorldMap` feature points 로 "안 본 표면 면적"을 재려면
  `applyCoverage(key:sector:)` · `computeGuide(...)` 를 mesh 표면 커버리지로 바꿔 끼우면 된다.
  지금은 새 권한·LiDAR 없이 모든 AR 기기에서 도는 pose 기반 MVP.
- 한계: AR 추적(1× 표준 렌즈)일 때만 커버리지 가이드가 돈다. 0.5×·망원·줌(카메라 엔진)에서는 프레임만 모으고
  가이드 오버레이는 숨는다(AR 세션이 새 좌표계로 다시 시작되면 커버리지도 처음부터 다시 센다).

### 안내(hint) — 네이티브가 정하고 JS 가 문구를 만든다

| hint | 언제 | 화면 문구 |
| --- | --- | --- |
| `hold_still` | 지금 보는 섹터가 덜 찼다 | 여기서 머무르세요 — 지금 방향을 잠깐 비춰 주세요. |
| `turn_right` / `turn_left` | 다음 빈 섹터가 오른쪽/왼쪽 n° | 여기서 머무르세요 — 오른쪽으로 40°만 더 돌아 주세요. |
| `move_door` | 현재 칸 360° 완료 + 문(ARPlaneAnchor .door) 감지 | 이 구역은 360° 다 찍었어요 — 문 밖으로 나가 계속 진행해 보세요. |
| `move_next` | 현재 칸 360° 완료 | 이 구역은 360° 다 찍었어요 — 오른쪽으로 45° 틀어 1~2m 이동해 보세요. (옆 빈 칸 방향, 없으면 "문 밖이나 계단 쪽으로") |
| `move_stairs` | 위층(level≠0)에서 칸 완료 | 이 구역은 360° 다 찍었어요 — 계단으로 올라가 보세요. |
| `limited` `slow_down` `ar_paused` `camera_mode` | 기존과 같음 | 기존 문구 |

### 이벤트 · 화면

- 네이티브 `onGuide` (10Hz): `{ ar, hint, yaw, delta, turnDeg, targetSector, targetYaw, arrowDeg, hasArrow,
  sectors[12], minFrames, filled, total, cellComplete, cellsVisited, cellsComplete, doors, level, moveDeg? }`
- `onWalk.coverage` 에 같은 스냅샷을 싣는다. `stopWalk` 결과·`meta.json` 에 `coverage { cellsVisited, cellsComplete, sectorsFilled, sectorsTotal }`.
- `path.json` 프레임 자세에 `yaw`(시작 기준 시계방향 도) · `sector` · `capture`(`move` | `turn` | `hold`) 를 더한다.
- `src/components/WalkGuideOverlay.tsx`: 화면 가운데 12섹터 링(노란 반투명 + 스캔라인). 채운 섹터는 투명(페이드 아웃),
  꼭대기 흰 눈금 = 지금 보는 방향, 깜빡이는 노란 화살표 = 다음에 돌/이동할 방향, 가운데 조준점은 머무름일 때 커진다.
- `WalkScanModal.tsx`: 상단 '가이드' 토글(노란 알약) — 끄면 오버레이·안내 배너를 숨기고 카메라만 깨끗하게(캡처·회전 캡처는 그대로).
  확인 화면에 "360° 가이드 — 360° 다 찍은 구역 2/3 · 방향 28/36".

### 빌드 23에 들어가는 파일

- Swift: `modules/laim-walk/ios/WalkCaptureView.swift`, `modules/laim-walk/ios/LaimWalkModule.swift` (Events 에 `onGuide` 추가)
- JS/TS: `modules/laim-walk/index.ts`, `src/domain/walkScan.ts`, `src/components/WalkGuideOverlay.tsx`(신규), `src/components/WalkScanModal.tsx`, `tests/walkScan.test.mjs`
- `app.json`·플러그인·CocoaPods·권한 변경 없음 (ARKit·기존 Camera 권한 그대로, 새 파일 없음 — podspec `source_files` glob 이 그대로 잡는다).
- **OTA 불가** — Swift 이벤트/캡처 변경이라 새 네이티브 빌드(빌드 23)에 포함해야 동작한다. (빌드 22 이하에서 이 JS 가 내려가도 `onGuide` 가 안 올 뿐 크래시 없다.)
