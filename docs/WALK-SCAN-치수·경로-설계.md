# 걷며 3D 스캔 — 치수·경로 정렬 설계 (빌드 21, 2026-12-26)

대표님 방향: "화면을 들고 다니면서 공간 전체를 스캔 — 시작 지점에서 문을 열고 들어가고 계단을 올라가서, 사람이 공간 안에
들어간 것처럼 손으로 터치해 가며 구석구석 볼 수 있고, 보면서 '여기서 여기 치수 뭐지?' 하면 알려 주고, AI 가 안 찍은 데를
가이드." 이 문서는 그중 **치수·경로**의 뼈대와 아직 남은 서버 쪽 한 조각을 적어 둔다.

## 지금(빌드 21) 동작하는 것

| 단계 | 어디서 | 상태 |
| --- | --- | --- |
| 걷는 동안 프레임 자동 캡처 (0.8초/0.15m 간격, 최대 50/90/120장) | `modules/laim-walk` (Swift, ARKit + AVCapture 폴백) | 빌드 21에 포함 |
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
