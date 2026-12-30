# 온디바이스 3D 스캔 설계 — LiDAR 메시 + 사진 텍스처 + AR 보기 (설계서)

작성일: 2026-12-30 · 상태: 설계 → **M1 + 원격 보기(공유 링크) 빌드 25 구현·반영(2026-12-30)**
대표님 결정: GPU 서버(SaladCloud COLMAP+gsplat) 과금 방식을 주력에서 빼고 **폰 안에서 끝나는(서버 0원) 3D 스캔**으로 전환. "확실하게 될 수 있는 방안"으로 단계마다 Go/No-Go 관문을 둔다.
2026-12-30 12:2x 통화에서 M1 승인 + **"그 현장에 없어도 그 AR을 이미지로 볼 수 있는 것"(원격 보기)까지 같이** 넣기로 했다 → M1 에 **토큰 공유 링크(`https://laim.co.kr/s/<token>`)** 를 편입(§5-M1).

관련 문서: `docs/WALK-SCAN-치수·경로-설계.md`, `docs/SPACE-DESIGN-스캔-마감재-교체-설계.md`, `docs/NATIVE_TOOLS_ROADMAP.md`
아이디어 노트 연결: `notes/라임-아이디어-노트.md` — 「2026-12-26 · 걷으며 3D 스캔 — 전체 공간 360도 가이드 스캔」(노트는 수정하지 않음. 이 설계가 그 항목의 구현 경로다 — §10 참고)

---

## 1. 한 줄 결정

**폰 안에서 ARKit/RoomPlan·LiDAR로 구조(벽·바닥·천장·가구 박스)와 카메라 포즈를 잡고 → 찍은 사진을 텍스처로 입혀 텍스처 메시(USDZ)를 만들고 → AR Quick Look / RealityKit으로 실제 공간에 띄워 걸어 다니며 본다. 3DGS는 방 단위 "사진 퀄리티" 선택 옵션으로만 남긴다. 서버 GPU·건당 과금 0원.**

---

## 2. 목표 / 비목표

| 목표 (한다) | 비목표 (이번 범위 아님) |
|---|---|
| 건물 전체(여러 방·복층)를 방마다 찍어 하나의 3D로 결합 | 한 번의 영상으로 건물 전체 자동 복원 |
| 폰 안에서 처리(서버 0원·오프라인) | 검색·목록에 공개되는 3D 갤러리(공유는 토큰 링크만) |
| **현장 밖에서도 토큰 공유 링크로 3D·AR 보기 (빌드 25 · M1 에 편입)** | 공유 링크에 위치·사용자 정보 노출, 로그인 없는 목록·검색 |
| AR로 실제 공간에 겹쳐 놓고 걸어 다니며 보기 | AR 안에서 실시간 편집(마감재 교체는 별도 문서 `SPACE-DESIGN`) |
| 실측 치수·2D 평면도·물량/견적 연동(기존 기능 유지) | 가구 뒤 실제 복원(본 만큼만 + 가구 박스로 크기 표시) |
| 사용자가 원하는 지점에서 스캔 끊기·구역 자르기 | 3DGS 주력화(옵션 M4만) |

**정직한 한계 2가지(문서 전체에 전제)**: ① 가구 뒤처럼 카메라·LiDAR가 실제로 본 적 없는 면은 복원 못 한다(RoomPlan이 가구를 박스로 잡아 "무엇이·얼마나 큰지"만 표시). ② RoomPlan·LiDAR 메시는 **LiDAR 있는 iPhone Pro만**. 일반 아이폰은 §6의 최소 대안.

---

## 3. 지금 있는 것 / 없는 것 (2026-12-30 코드 확인 기준)

### 있는 것
| 자산 | 위치 | 확인된 사실 |
|---|---|---|
| RoomPlan 스캔 | `expo-roomplan` 1.3.3 (MIT, `node_modules/expo-roomplan`) + `app.json` 플러그인 + `src/components/ScanTool.tsx` `useRoomPlan` | iOS 17+에서 `RoomCaptureSession` → USDZ + JSON 내보내기. 내보낸 USDZ·JSON은 `laim-scans/` 문서 폴더에 복사·보관(`src/domain/scanStorage.ts`), Share 시트로 공유. 내보내기 방식 `Parametric`/`Model`(iOS 17+) 선택 |
| RoomPlan 다중 방(코드상 존재) | `expo-roomplan/ios/RoomPlanCaptureViewController.swift` | iOS 17+ `RoomBuilder`로 방마다 `CapturedRoom`을 모아 `StructureBuilder.capturedStructure(from:)`로 합쳐 USDZ/JSON 내보냄. 화면에 「방 추가로 스캔하기」 버튼 있음. **앱 UI에서 켜 본 적 없음(실기기 확인 필요)** |
| RoomPlan 2D 평면도·물량 | `src/domain/roomplan.ts`, `RoomPlanDiagram.tsx` | JSON 파싱 → 바닥 면적·둘레·벽 면적·문·창·평수, 물량/견적 연결 |
| 걷기 스캔 네이티브 | `modules/laim-walk` (로컬 Expo 모듈, iOS 17.0, `LaimWalkModule.swift` + `WalkCaptureView.swift` + `DocumentOCR.swift`) | ARKit `ARWorldTrackingConfiguration`(+`ARSCNView`), 0.5×/1×/망원·줌, 360° 가이드(`onGuide`), AR 줄자 |
| 걷기 스캔 저장물 | `WalkCaptureView.swift` `startWalk`/`stopWalk` | 앱 캐시 `laim-walk/<scanId>/`에 ① `frames/frame_0001.jpg…`(기본 maxEdge 1280·품질 0.72, 최대 2000·0.95) ② `path.json`(프레임별 4×4 카메라 pose·intrinsics·yaw·sector) ③ `meta.json` ④ `planes.json`(ARPlaneAnchor 최대 64개, wall/floor/ceiling/door/table… 분류) ⑤ `mesh.json`(**prop `mesh` 켜고 LiDAR Pro일 때만**: ARMeshAnchor별 vertices·faces·transform, ARKit 월드 좌표 m) ⑥ `worldmap.arexperience`(ARWorldMap 아카이브) |
| 기존 3DGS 경로 | `WalkScanModal.tsx` → `WalkSplatStore` → `laim.co.kr/api/splat` → SaladCloud GPU → `laim-web/splat/viewer.html` | 그대로 남김이 옵션(방 단위). 이번 설계에서는 주력에서 뺌 |
| 빌드·권한 | `app.json`, `eas.json`, TestFlight 빌드 24 제출 | 번들 `kr.co.laim.app`, deploymentTarget 17.0, 카메라 권한 문구·RoomPlan 플러그인 이미 포함, `expo-sharing`·`expo-file-system`·`expo-web-browser`·`react-native-webview` 설치됨, 유료 Apple Developer 계정 |
| Splat 뷰어 | `projects/laim-web/splat/viewer.html` | `.splat` WebGL2 뷰어(USDZ는 못 엶) |

### 없는 것 (이번에 새로 만드는 것)
- **AR Quick Look으로 USDZ 여는 코드**: 앱 `src`·`laim-walk` 어디에도 QuickLook/RealityKit/ARQuickLook 참조 없음.
- **RealityKit AR 뷰**(실제 공간에 모델 겹쳐 보기), **ARWorldMap 재로컬라이즈**(`initialWorldMap` 사용 코드 없음).
- **텍스처 베이크**(사진 → 메시 텍스처), **메시 → USDZ 내보내기**.
- **열린 공간 구역 자르기(커스텀 경계)·청크 분할/다시 잇기**.
- **일반 iPhone(LiDAR 없음)용 3D 경로**: 현재는 RoomPlan(Pro 전용) 또는 서버 3DGS(과금)뿐.

---

## 4. 채택 구조 — 스캔 → 저장 → 뷰어 → AR

```
[스캔]  RoomPlan 스캔(LiDAR Pro)  ──►  방마다 CapturedRoom(+USDZ·JSON)
        걷기 스캔(LiDAR Pro)      ──►  frames/ + path.json + mesh.json + worldmap.arexperience
        (일반 iPhone: 걷기 스캔 프레임만 — §6)
              │
[저장]  로컬 전용(서버 0).  laim-scans/ (USDZ·JSON)  +  laim-walk/<id>/ (프레임·메시·포즈)
        +  scan.json (매니페스트: 방·층·청크·경계·면적·버전)
        → AsyncStorage `laim:scans:v1` 목록(기존)
              │
[뷰어]  앱 안 2D 평면도(기존 RoomPlanDiagram) + RealityKit 3D 뷰(USDZ 로드)
        + (선택) 웹 `.splat` 뷰어는 방 단위 3DGS 결과만
              │
[AR]    AR Quick Look(빠른 1차: 실제 바닥에 1:1로 세워 둘러보기)
        → RealityKit AR 뷰(2차: ARWorldMap 재로컬라이즈로 같은 자리에 겹치기, LiDAR 오클루전)
```

### 데이터 포맷
| 파일 | 내용 | 비고 |
|---|---|---|
| `<name>.usdz` (RoomPlan) | 방/구조 3D. `Parametric`(도면용 단순)·`Model`(실제 질감, iOS 17+)·`Mesh` | 기존 그대로. AR Quick Look·RealityKit이 직접 읽음 |
| `<name>.json` (RoomPlan) | `CapturedRoom`(iOS 16)/`CapturedStructure`(iOS 17+) — 벽·문·창·가구 박스·치수 | 기존 `roomplan.ts` 파서 그대로 |
| `mesh.json` (LaimWalk) | `{version, unit:"m", coordinateSpace:"arkit_world", anchors:[{id, vertices[], faces[], transform[16]}]}` | 기존. 텍스처 베이크(M3) 입력 |
| `frames/frame_####.jpg` + `path.json` | 프레임 사진 + 프레임별 카메라 pose/intrinsics | 기존. 텍스처 베이크 입력 |
| `worldmap.arexperience` | ARWorldMap 아카이브(ARKit 월드 좌표계) | 기존 저장. 재로컬라이즈에 쓰려면 `initialWorldMap` 로드 코드 추가(M3) |
| `planes.json` | ARPlaneAnchor(분류·면적·중심) | 기존 |
| **`scan.json` (신규 매니페스트)** | `{version:1, unit:"m", siteId, floor, chunks:[{id, kind:"roomplan"|"lidar-mesh"|"photo-3dgs", usdz, json?, mesh?, frames?, areaSqm, bounds:{min[3],max[3]}, boundary:[[x,z]…], createdAt}], order:[…]}` | 청크(조각) 목록·열린 구역 경계·다시 잇기 정보의 단일 진실 |

---

## 5. 단계별 마일스톤과 Go/No-Go 관문

각 단계는 **EAS 빌드 1회 + 실기기 확인**이 끝나야 다음 단계로 간다. 관문에서 떨어지면 그 단계의 폴백으로 내려서 계속 진행한다.

### M1 — RoomPlan USDZ → 앱 안 AR Quick Look + 원격 공유 링크 (0.5~1일)
**무엇**: 지금 이미 만들어 저장되는 USDZ를 앱 안 버튼 「AR로 보기」로 띄운다. + **현장 밖에서도 보는 토큰 공유 링크**로 같이 넣는다.
- Swift: `modules/laim-walk`에 함수 1개 추가(새 모듈 불필요·새 의존성 없음) — `import QuickLook`(시스템) `QLPreviewController`(또는 `ARKit.ARQuickLookPreviewController`)로 USDZ URL을 모달 표시. `LaimWalk.podspec` frameworks에 `QuickLook` 추가(또는 ARKit에 포함된 `ARQuickLookPreviewController` 사용).
  · 구현(빌드 25): `presentQuickLook(url)` — `QLPreviewController` + `ARQuickLookPreviewItem(fileAt:)` dataSource, 파일 없음·USDZ 아님·AR 미지원·카메라 권한 거부(`AVCaptureDevice.authorizationStatus`)·띄울 화면 없음을 `{ok:false, reason}` 으로 돌려준다(크래시 없음).
- Expo 연결: `LaimWalkModule.swift` `AsyncFunction("presentQuickLook") { (url: String) -> Bool }` → JS `index.ts` `presentQuickLook(url)` → `ScanTool.tsx` 「3D 스캔」 결과·저장 목록에 「AR로 보기」 버튼.
  · 구현(빌드 25): 결과 카드·저장 목록 '보내기' 패널의 「AR로 보기」 → 호출 전 `expo-camera` 로 카메라 권한 확인(거부면 [설정 열기]·[공유 시트로 내보내기] 안내) → 실패 시 기존 Share 시트 폴백.
- **원격 보기 — 토큰 공유 링크 (2026-12-30 편입 · `laim-web`)**
  · 앱: 결과 카드·저장 목록 '보내기' 패널의 「링크 공유 (현장 밖에서 보기)」 → 로그인 토큰(Authorization: Bearer)으로 본인 스캔 USDZ 업로드 → 링크 복사·공유 시트·열기·링크 끊기. 만든 링크는 저장 스캔(`StoredScan.share`)에 기억한다.
  · 올리기: `POST /api/scans/shares {label, bytes}` → `POST /api/scans/shares/:token/chunk?seq=N`(768KB 조각 원시 바이트 · `expo-file-system` FileHandle 로 조각씩 읽음) → `POST /api/scans/shares/:token/complete`. 상한 **60MB**(§8 USDZ 상한과 같음) · 조각 수 ceil(bytes/786432) · 재전송은 덮어쓰기(멱등).
  · 보관: R2 가 아직 비활성이라 기존 splat 결과 보관과 같은 **D1 조각(base64 1,048,575자 = 768KB) 보관** — `migrations/0027_scan_shares.sql`(`scan_shares` · `scan_share_chunks`, 첫 요청 지연 생성). 내려줄 때는 조각 4개씩만 읽어 `FixedLengthStream` 으로 스트림(Content-Length 유지 · 단일 Range 206 지원).
  · 링크: **추측 불가능한 128비트 토큰** `https://laim.co.kr/s/<32자리 hex>` — 토큰 가진 사람만 로그인 없이 열람(검색·목록·robots noindex, Referrer-Policy no-referrer, no-store). 페이지에는 사용자 정보·위치를 넣지 않고, 라벨은 사용자가 이름 붙인 경우만. 페이지의 Apple AR Quick Look 링크(`<a rel="ar" href="/s/:token/model.usdz"><img …></a>`)를 아이폰 사파리에서 누르면 실제 공간에 1:1 크기로 뜬다. iOS 가 아니면 내려받기 안내.
  · 권한: 만들기·목록·상세·조각·마감·삭제는 **로그인한 본인(owner)만**(남의 토큰은 404 — 존재 여부 미노출). 링크를 끊으면(DELETE) 조각까지 지워 바로 열리지 않는다. "링크 공유" 예약(실시간·만료)은 이번 범위 아님.
- **EAS 빌드 필요(네이티브)** — 빌드 25 후보. OTA 불가.
- 폴백: 실패 시 지금처럼 Share 시트로 USDZ 내보내기(파일 앱 → 길게 눌러 AR Quick Look).
- **Go/No-Go 관문 (아이폰 Pro·iOS 17+, 빌드 25)**
  - [ ] 현재 3D 스캔으로 방 하나 스캔 → 저장 목록 → 「AR로 보기」 → 3초 안에 AR Quick Look이 뜬다
  - [ ] 실제 바닥에 1:1 크기로 서고, 걸어 다니며 안팎을 볼 수 있다(스케일 체감 일치)
  - [ ] 앱을 껐다 켜서 `laim-scans/`의 USDZ로 다시 열어도 뜬다
  - [ ] 카메라 권한 거부·USDZ 없음·LiDAR 없는 기기에서 크래시 없이 안내만 나온다
  - [ ] `Model`(iOS 17+)과 `Parametric` 둘 다 열린다 — 어느 쪽이 AR에서 볼 만한지 화면 비교(어떤 내보내기에서 질감이 보이는지는 실기기 확인 필요)
  - [ ] 「링크 공유」 → 링크 복사 → 다른 아이폰(로그인 안 함) 사파리에서 `https://laim.co.kr/s/<token>` 열기 → 「AR로 보기」로 실제 공간에 뜬다
  - → 통과면 M2. 떨어지면 Share 시트 폴백 유지 + QuickLook 원인 조사 1회.

### M2 — 다중 방·건물 전체 결합 (1~2일)
**무엇**: 방마다 찍어 층별 하나의 USDZ/JSON으로 합친다.
- 1차(빌드 불필요 검증): 이미 설치된 `expo-roomplan` 1.3.3의 네이티브 UI 「방 추가로 스캔하기」를 `useRoomPlan` 흐름에서 써 본다(코드상 StructureBuilder 합침 존재 — 실기기 확인 필요). 앱은 지금 `useRoomPlan`만 쓰므로, 부족하면 `RoomPlanView`/`useRoomPlanView`의 `addAnotherTrigger`를 `ScanTool`에 연결(JS·OTA 가능).
- 2차(필요 시 네이티브): 커스텀 Swift RoomPlan 세션(방 목록·층 태그·진행 상태를 JS로 직접) — `RoomCaptureSession`+`RoomBuilder`+`StructureBuilder`(모두 Apple 시스템, 라이선스 무료). 기존 `LaimWalk`에 RoomPlan을 넣는 대신 별 모듈 `modules/laim-roomplan`로 분리 제안(오류 격리). EAS 빌드 필요.
- 층(복층): 한 세션 = 한 층. 층마다 `floor` 태그로 따로 저장하고, 뷰어에서 층 전환. 층간 정합이 필요하면 계단참 기준점(공통 지점 2점 탭 정렬 또는 ARWorldMap)으로 정렬(M3에서).
- 폴백: 다중 방 합침이 실패하면 방별 USDZ로 저장하고 `scan.json`에 `chunks`로 나열(뷰어에서 방 목록으로 선택·보기).
- **Go/No-Go 관문**
  - [ ] 방 3개(거실+방2개)를 한 세션에서 연달아 스캔 → USDZ 1개·JSON 1개로 내보내짐
  - [ ] AR Quick Look에서 3개 방이 올바른 상대 위치·치수로 보인다(방 사이 간격이 실제와 맞음)
  - [ ] 방별 면적이 단독 스캔 대비 ±5% 이내
  - [ ] 단일 층 186㎡(56평) 이하에서 완료된다. 초과 시 안내(§7-4)가 뜬다
  - [ ] 두 번째 층은 별도 스캔·`floor` 태그로 저장되고, 층 전환 목록에 나온다
  - → 통과면 M3. 떨어지면 "방별 저장 + 방 선택 보기"로 확정(건물 전체 합침은 방 하나씩 이어 붙이기로 대체).

### M3 — LiDAR 메시 + 사진 텍스처 → RealityKit AR 보기 (3~5일)
**무엇**: 걷기 스캔이 이미 저장하는 `mesh.json`(LiDAR Pro)과 `frames/`·`path.json`으로 사진을 메시에 입혀 **텍스처 USDZ**를 만들고, 실제 공간에 겹쳐 걸어 다니며 본다.
- Swift/기능(모두 Apple 시스템: ARKit·RealityKit·ModelIO·Metal·CoreImage, 추가 라이선스 없음):
  1. **텍스처 베이크**: 각 메시 삼각형을 가시 프레임(`path.json` pose·intrinsics)에 투영해 색을 샘플 → 아틀라스 텍스처(예: 2048²/청크). 가시성·가림(가구)·노출 가중 평균. 참고 선례: 온디바이스 오픈소스 **ScanJu·Forma·Tilda·Vista**(선행 조사에서 macOS/iOS 구현 확인 — **실제 코드를 가져오기 전에 각 저장소 LICENSE 원문 확인 필요**; 라이선스 표기는 선행 조사 기준이며 여기서 재확인 안 함).
  2. **USDZ 내보내기**: `ModelIO`(`MDLAsset`·`MDLMesh`·`MDLTexture`)로 메시+아틀라스 묶어 `.usdz` 쓰기. (또는 RealityKit `MeshResource`로 직접 띄우기)
  3. **AR 뷰**: 로컬 모듈에 `RealityKit` 뷰(`ARView`) 추가 — USDZ 로드, `ARWorldTrackingConfiguration`, 가능하면 `initialWorldMap = worldmap.arexperience` 재로컬라이즈로 스캔과 같은 좌표계에 놓기, LiDAR `sceneReconstruction = .meshWithClassification` + 오클루전.
  - Expo 연결: `modules/laim-walk` 확장(또는 `modules/laim-reality` 분리), config plugin 변화 없음(카메라 권한 기존). `app.json` iOS deploymentTarget 17.0 그대로.
  - **EAS 빌드 필요(네이티브, 1~2회)**. Swift 컴파일은 이 작업 환경(Linux)에서 검증 불가 → 빌드 후 실기기 확인 필수.
- 폴백: 텍스처 베이크/AR 뷰 실패 시 → M1·M2의 RoomPlan USDZ를 Quick Look으로 계속 + 텍스처 없는 메시 뷰.
- **Go/No-Go 관문**
  - [ ] 걷기 스캔(LiDAR 켬) 1방 → 텍스처 USDZ가 만들어지고 AR Quick Look/RealityKit에서 벽·바닥·문이 사진 질감으로 보인다(면적의 80% 이상에 텍스처)
  - [ ] 베이크 시간: 1방(프레임 ≤140장) **30초 이내**, 메모리 1GB 이하, 발열 중단 없음
  - [ ] 산출 USDZ 한 덩이 ≤ 60MB(§7-5)
  - [ ] AR 뷰: 같은 자리에서 다시 열면 모델이 실제 벽에 겹쳐 보임(눈대중 ±10cm 이내), ARWorldMap 재로컬라이즈 성공(상태 이벤트 `limited`→`normal` 복귀 확인)
  - [ ] 재로컬라이즈가 안 되면: 모델을 바닥에 수동 놓기(탭 1번)로 대체해도 통과로 인정(정합은 "좋아지는 기능"으로 분류)
  - → 통과면 M3 완료(주력 완성). 떨어지면 원인 1회 규명 후 텍스처 파이프라인만 재시도, AR 뷰는 Quick Look으로 유지.

### M4 (선택) — 방 단위 온디바이스 3DGS "사진 퀄리티 모드" (5~10일, 대표님 승인 후)
- `Splatelier`(Apache-2.0) / `MetalSplatter`(MIT) / `msplat`(**라이선스 표기 없음 → 쓰기 전 허가 확인**). 단일 방·상한(§7-10) 안에서만. 1방 학습 5~10분·2~3GB·열 스로틀링 감수.
- **Go/No-Go**: 1방 100~200장 → 온디바이스 학습 10분 이내·메모리 3GB 이하·결과가 M3 텍스처보다 눈에 띄게 좋음 → 채택, 아니면 보류.
- 3DGS는 **서버 아님·과금 없음** 전제. 서버 GPU 옵션은 이 설계에서 되살리지 않는다.

---

## 6. LiDAR 없는 일반 iPhone 최소 대안

| 단계 | 일반 iPhone에서 되는 것 | 안 되는 것 |
|---|---|---|
| 지금 | **2D 도면+사진**: RoomPlan은 LiDAR 필요 → 대신 걷기 스캔의 `planes.json`(ARKit 평면, LiDAR 없어도 동작·분류는 약함) + 프레임 사진 + AR 줄자 → 2D 평면도·치수·물건/견적 | RoomPlan USDZ, LiDAR mesh 텍스처 |
| 최소 대안 | **걷기 스캔 프레임 → 방 단위 3DGS(온디바이스, M4와 같은 학습 모듈)** 또는 **360° 로드뷰 투어**(이미 있음, 무료·즉시) / **2D 도면+사진 모음** | 건물 전체 하나의 메시 |
| 구현 순서 | M4를 일반 기기에서 방 1개 제한으로 허용 → 결과는 `.splat` 뷰어 | — |
- 앱 동작: `getWalkCameraCapabilities().lidarMeshSupported`(이미 있음)·`RoomCaptureSession.isSupported`로 기기 확인 후 버튼을 숨기지 말고 **"이 기기는 사진 모드로 스캔돼요"** 안내.

---

## 7. 변수(비상 상황) 대응표

각 변수: ① 미리 막는 법 ② 생겼을 때 폴백 ③ 사용자 안내 문구 예시. **단계별 관문에도 포함(M1 관문: 1·2·7·8·12, M2: 4·6, M3: 3·5·9·10·11).**

| # | 변수 | ① 미리 막는 법 | ② 생겼을 때 폴백/대안 | ③ 사용자 안내 문구 예시 |
|---|---|---|---|---|
| 1 | **LiDAR 없는 일반 아이폰** | 시작 전 `RoomCaptureSession.isSupported`·`lidarMeshSupported` 확인. 버튼 숨기지 말고 모드 분기 | 사진 기반 최소 대안(§6): 걷기 스캔 → 360° 로드뷰 / 방 단위 3DGS / 2D 도면+사진 | "이 기기는 LiDAR가 없어서 사진 모드로 스캔할게요. 사진으로 공간을 이어 붙여 보여 드려요." |
| 2 | **구형 기기 (iOS 17 미만)** | 앱 deploymentTarget 17.0 — iOS 16 이하는 설치 자체가 안 됨(이미 사실). 지원 기기 목록 안내 | 설치 불가 → 웹 `/tools` 2D 도구 사용 | "라임 3D 스캔은 iOS 17 이상에서 동작해요." |
| 3 | **어둡거나 흔들림/사진 부족** | 스캔 전 "천천히, 화면을 벽에 대고" 안내. 프레임 품질 검사(블러: 라플라시안 분산, 어두움: 평균 밝기) → 부족 프레임 제외 | 어두운 방: 손전등(이미 있음, `setWalkTorch` 깜빡임) 안내. 부족하면 "이 부분 다시 찍기" 재캡처 유도. 텍스처는 있는 프레임만 사용, 빈 면은 단색 | "방이 어두워요. 손전등을 켜거나 불을 켜고 한 번 더 돌아 주세요." / "흔들린 사진 12장은 뺐어요. 벽을 2초씩 비춰 주세요." |
| 4 | **넓은 방·복층·층간 이동: 합치기 실패/드리프트** | 한 세션=한 층·186㎡ 이하 권장(RoomPlan 권장). 방 경계마다 문·복도에서 시작/끝. 층은 따로 스캔·`floor` 태그 | 합치기 실패 → 방별 USDZ로 저장(§5-M2 폴백). 드리프트 → 층별 분리 저장 → AR 뷰에서 방 조각을 층별로 따로 보기. 층간 정합은 계단참 공통점 2점 수동 정렬 | "이 층 스캔이 커서 방별로 나눠 저장했어요. 층마다 따로 찍으면 더 정확해요." / "계단에서 이어 찍는 대신, 위층은 [새 층 스캔]으로 한 번 더 찍어 주세요." |
| 5 | **스캔 도중 앱 종료·발열 중단·배터리 부족** | 진행 중 5초마다 체크포인트 저장(프레임·pose를 이미 파일로 씀 → `meta.json`에 `state: capturing`). 발열: `ProcessInfo.thermalState` 감시, `serious`면 품질 낮춰 자동 저장·일시정지 권고. 배터리 20% 이하 경고(keep-awake는 있음) | 앱 재실행 시 `laim-walk/<id>/meta.json`의 `state:"capturing"`을 보고 "이어 찍기" 제안(같은 좌표계 이어 찍기는 `initialWorldMap` 로드로 M3에서). 이미 모은 프레임으로 텍스처/2D만 만들기 허용 | "스캔을 저장해 뒀어요. [이어 찍기]로 계속하거나, 지금까지 찍은 것으로 만들 수 있어요." / "폰이 뜨거워요. 잠깐 쉬었다가 이어 찍을게요." |
| 6 | **저장 공간 부족 / 모델이 너무 큼** | 저장 전 여유 공간 확인(`expo-file-system`). 프레임 maxEdge·quality 조절(걷기 스캔 파라미터 이미 있음: 1280·0.72). 청크 상한(§8 표)으로 USDZ ≤60MB 유지 | 공간 부족 → 오래된 `laim-walk/` 캐시 폴더부터 정리(완료된 스캔 결과 USDZ는 보존). 모델 큼 → 메시 데시메이트(삼각형 50%)·텍스처 2048→1024 | "저장 공간이 부족해요. 완료된 예전 스캔의 임시 사진(320MB)을 정리해서 계속할게요." |
| 7 | **USDZ 변환·텍스처 베이크 실패** | 변환은 백그라운드 Task + 타임아웃(방당 60초). 실패 원인 기록(`scan.json` `error`) | 1차: 텍스처 없이 RoomPlan Parametric USDZ로 저장(항상 가능). 2차: 2D 평면도+사진 모음. 3차: 프레임 원본 보존해 재시도 버튼 | "3D 파일을 만드는 데 실패했어요. 도면(USDZ)과 2D 평면도는 저장됐고, 사진으로 다시 시도할 수 있어요." |
| 8 | **AR 정합 어긋남·재로컬라이즈 실패** | AR 뷰 진입 전 "같은 자리에서 시작" 안내. ARWorldMap 재로컬라이즈 상태(`limited`)를 화면에 표시 | 자동 정합 실패 → 바닥에 탭해서 수동 놓기(1탭) + 회전 핸들. Quick Look(AR)은 세계 정합 없이 바닥에만 놓아도 동작 | "자리가 조금 어긋났어요. 바닥을 한 번 탭해서 원하는 곳에 놓아 주세요." / "조명이 바뀌어 위치를 다시 잡는 중이에요. 방을 한 바퀴 둘러봐 주세요." |
| 9 | **서버/네트워크 없이 되는지** | 설계 전 구간이 기기 로컬(USDZ·mesh·frames·AsyncStorage). 통신 0 | 네트워크 없이 스캔·저장·보기·AR 전부 동작. 클라우드 공유는 나중 옵션(이번 아님) | "인터넷 없이도 스캔되고 저장돼요. 요금도 없어요." |
| 10 | **넓은 열린 공간에서 원하는 지점에서 끊기** (아래 §8 상세) | 스캔 중 상시 「여기서 끊기」 버튼. 면적·시간·프레임이 상한 80%에 닿으면 "여기서 끊을까요?" 카드. RoomPlan이 방으로 인식 못 하는 열린 공간은 걷기 스캔+구역 경계로 전환 | 「여기서 끊기」 → 그 자리에서 끝내고 지금까지 모은 부분만 저장(가짜 벽 안 만듦). 끊은 경계는 반투명 절단면으로 표시. 경계는 바닥 탭 3점 이상 또는 2D 위에서 손가락으로 긋기로 잘라내기. 나중에 조각(chunk) 다시 잇기 | "여기까지 찍은 부분만 저장할게요. 더 찍으려면 [이어 찍기]를 누르세요." / "지금 38㎡(약 11평)예요. 여기서 끊을까요?" |
| 11 | **RoomPlan 방 인식 실패 (벽으로 안 닫힌 공간)** | 스캔 전에 "벽이 다 보이는 방/구역으로 나눠 찍기" 안내. 열린 공간은 RoomPlan 대신 걷기 스캔 모드(§8) | RoomPlan 결과가 비거나 이상하면 걷기 스캔 mesh+경계로 저장. 방별로 문 위치에서 끊어 찍기 | "이 공간은 사방이 벽으로 닫혀 있지 않아서, 걷기 스캔으로 구역을 정해 찍을게요." |
| 12 | **카메라·LiDAR 권한 거부** | 앱 이미 `NSCameraUsageDescription`·expo-roomplan 플러그인 문구 있음. 첫 요청 전에 이유 설명 | 권한 꺼짐 → 설정으로 보내는 버튼(`Linking.openSettings`) | "스캔하려면 카메라 권한이 필요해요. 설정에서 라임 카메라를 허용해 주세요." |

---

## 8. 넓은 열린 공간 — "여기는 끝나는 벽이 아닌데 여기까지만" 끊기

대표님 요구: 넓은 공간에서 실제 벽이 아닌 지점에서 멈추고 싶다.

### 8-1. 끊는 방법 (3가지, 앞의 것부터)
1. **「여기서 끊기」 버튼 (필수·1차)**: 걷기 스캔 화면에 「스캔 끝내기」가 이미 있음 — 이름을 「여기서 끊기」로 바꾸고 확인 카드에 지금까지 면적·프레임 수를 보여 준다. 누르면 그 자리에서 즉시 종료, 지금까지 모은 것만 저장. **끝을 가짜 벽으로 막지 않는다.**
2. **경계선 굵게 그려 잘라내기 (커스텀 경계)**: 종료 후 2D 위 평면(바닥 격자+걸어온 `path.json` 경로)에서 손가락으로 선을 긋거나, AR 화면에서 바닥을 3점 이상 탭해 다각형을 만든다 → 그 안의 메시 삼각형만 남긴다. 경계는 `scan.json`의 `boundary:[[x,z]…]`에 저장. 뷰어에서는 자른 곳을 **반투명 절단면**으로 보여 주고, 원하면 「가벽으로 닫아 보기」 토글(편집용 가짜 벽, 원본 아님).
3. **자동 안내**: 면적 추정(바닥 평면·메시)이 **40㎡(약 12평) / 5분 / 프레임 300장** 중 먼저 닿는 80%에서 "여기서 끊을까요? [계속 찍기] [여기서 끊기]" 카드.

### 8-2. 상한과 자동 분할(청크) 기준 — 화면에 먼저 안내
| 항목 | 권장(청크 1개) | 상한(넘으면 자동 분할 안내) | 비고 |
|---|---|---|---|
| 면적 | ~40㎡ | 80㎡ | RoomPlan 단일 층 권장 186㎡와 별개로 우리 청크 기준 |
| 걷기 프레임 | ~140장 | 300장/청크 | `WALK_MAX_FRAMES` 1000장은 세션 안전 상한 |
| 메시 삼각형 | ~15만 | 25만/청크 | 넘으면 데시메이트 |
| USDZ 파일 | ~30MB | 60MB | |
| 텍스처 아틀라스 | 2048² | 2048²×2장 | |
| (M4) 3DGS 가우시안 | ~40만 | 60만/청크 | 1방 학습 5~10분 전제 |
| 걸은 시간 | ~5분 | 10분 | 발열 감시와 함께 |
- 80% 도달 → 배너 "여기서 끊을까요?" → 사용자가 [계속] 누르면 다음 상한까지 계속, [끊기] 누르면 청크 마감하고 **같은 자리에서 "겹치는 지점" 표시 후 [이어 찍기]** 로 새 청크 시작.
- 청크는 `scan.json` `chunks[]`에 `chunkId`·`order`·겹침 지점(`overlapPoint`)과 함께 남는다.

### 8-3. 나중에 다시 붙이기 / 원하는 만큼만 보기
- 뷰어(2D·3D)에서 청크를 목록으로 보고 「이 조각만 보기 / 전체 보기」 토글.
- 「이어 붙이기」: 겹침 지점 기준 자동 정렬(ARWorldMap 있으면 그 좌표계로), 안 되면 2D에서 조각을 드래그·회전해 2점 맞추기.
- 열린 경계는 다른 조각과 맞닿으면 그 선을 이어 붙인다(절단면 제거).

---

## 9. 리스크 목록과 확정 여부

| 리스크 | 확정 여부 | 대응 |
|---|---|---|
| expo-roomplan 1.3.3 다중 방(StructureBuilder) 합침이 실제로 동작 | **코드상 존재 확인 · 실기기 확인 필요** | M2 첫날 3방 테스트. 안 되면 방별 저장 폴백 |
| USDZ가 앱 안 Quick Look(AR)에서 열림 | Apple 문서상 가능(QLPreviewController/ARQuickLookPreviewController) · **실기기 확인 필요** | M1 관문. 안 되면 Share 시트 |
| `Model`(iOS 17) 내보내기 질감 수준·`Parametric`/`Mesh` 차이 | **실기기 확인 필요** | M1에서 3종 화면 비교 |
| LiDAR mesh.json 크기·정확도, 메시가 벽을 뚫는 구멍 | **실기기 확인 필요** (저장 코드는 있음) | 데시메이트·홀 메우기, 텍스처는 있는 면만 |
| 텍스처 베이크 속도·발열·메모리(1방 30초/1GB 목표) | **실기기 확인 필요** | 미달 시 1024 아틀라스·프레임 100장으로 낮춤 |
| ARWorldMap 재로컬라이즈(`initialWorldMap`) 정확도 | **실기기 확인 필요**(저장만 되어 있고 로드 코드 없음) | 실패 시 바닥 탭 수동 배치 |
| 계단·복층(층간) RoomPlan 인식 | **추정**: RoomPlan은 계단을 잘 놓침(기존 한계 기록) | 층별 따로 스캔·수동 정렬 |
| 열린 공간 경계 자르기 품질 | **미구현 설계** | 2D 손긋기 → 다각형 클립(삼각형 단위) |
| 일반 iPhone(LiDAR 없음) 품질 | **추정**: 사진 기반은 방 1개·발열 | §6 최소 대안·M4 |
| 오픈소스 라이선스(ScanJu·Forma·Tilda·Vista, Splatelier Apache-2.0·MetalSplatter MIT·msplat 표기 없음) | 선행 조사 보고 기준 · **코드 도입 전 각 LICENSE 원문 재확인 필요** | 원문 확인 전 코드 복사 금지 |
| Swift 컴파일을 이 환경에서 검증 불가 | **확정**(Linux·Xcode 없음) | 빌드 25 컴파일 오류는 빌드에서 잡고 1회 수정 |
| 기존 서버 3DGS·COLMAP 자산 | 확정: 주력에서 뺌(과금·바늘 노이즈) | 방 단위 옵션으로만 잔존, 삭제 안 함 |

---

## 10. 아이디어 노트 연결

`notes/라임-아이디어-노트.md` 「2026-12-26 · 걷으며 3D 스캔 — 전체 공간 360도 가이드 스캔」:
- "ARKit 방 매시(공간 표면)로 커버리지를 표시 + 카메라 자세(yaw)와 장소로 보간한 커버리지 카운터" → 지금 `WalkCoverage`가 pose 기반 MVP이고, **확장 지점 주석**(`applyCoverage`·`computeGuide`를 `ARMeshAnchor` 표면 커버리지로 교체)이 코드에 이미 있다. 이 설계 M3가 그 메시(`mesh.json`)를 쓰는 첫 단계다.
- "제자리에서 돌아도 회전 각도로 프레임 찍기" → 빌드 23에 이미 들어감(15°마다).
- "문 밖으로 나가기, 계단 올라가기까지 건물 하나 전체" → M2(방 추가·층 태그·층 전환)와 §8(끊기·청크·이어 붙이기)가 이 항목을 담당.
- 노트는 수정하지 않는다. 이 문서가 노트 항목의 구현 설계다.

---

## 11. 일정 추정 (대표님 개발 페이스 기준, 작업일)

| 단계 | 개발 | 빌드·확인 | 계 |
|---|---|---|---|
| M1 AR Quick Look + 원격 공유 링크 | 0.5일 | EAS 빌드 1회(빌드 대기·TestFlight 포함 반나절) + 실기기 15분 | **0.5~1일** |
| M2 다중 방 | 1일(JS 연결만이면 0.5일) | 필요 시 빌드 1회 | **1~2일** |
| M3 텍스처+RealityKit AR | 3일 | 빌드 1~2회 + 실기기 | **3~5일** |
| 변수 대응(끊기·경계·청크·오프라인 안내) 포함 | M1에 끊기 버튼 이름 변경·상한 안내, M3에 경계 자르기 | | M1~M3 안에 포함 |
| M4 온디바이스 3DGS(선택) | 5~10일 | 승인 후 | 별도 |
| **M1~M3 합계** | | | **약 5~8일(이번 주~다음 주 초)** |

---

## 12. "확실히 된다"고 말할 수 있는 기준

단계마다 **실기기에서 아래를 직접 보고 통과하면** "된다"고 말한다. 하나라도 안 되면 그 단계는 "된다"고 말하지 않고 폴백으로 내린다.
1. **M1**: 새 빌드 아이폰에서 방 스캔 → 「AR로 보기」 → 3초 내 AR Quick Look에 1:1로 서고 걸어 다닐 수 있음. 앱 재시작 후에도 열림. 비지원 기기 무크래시.
2. **M2**: 3방 연속 스캔 → USDZ 1개·JSON 1개, 상대 위치·치수 맞음, 방별 면적 ±5%, 186㎡ 초과 안내 동작.
3. **M3**: 걷기 스캔 1방 → 30초 내 텍스처 USDZ(≤60MB), 면적 80% 이상 질감, AR에서 같은 자리에 겹쳐 보임(±10cm) 또는 수동 배치로 놓임. 발열·메모리·저장 공간·베이크 실패·오프라인 안내가 §7 표대로 뜸.
4. **변수**: §7 표의 12개 상황을 실기기에서 한 번씩 만들어 보고, 각각 ②폴백 + ③안내 문구가 실제로 나오는지 확인.

---

## 13. 대표님이 직접 해 주실 것

1. **아이폰 모델·iOS 버전 확인**: 설정 > 일반 > 정보 > 모델 이름에 "iPhone … Pro"이고 iOS 17 이상인지 (12-07 통화에서 "프로"라고 하셨음 — 확인만).
2. **빌드 24(TestFlight) 설치** 후, 지금 기능 기준선 확인: 3D 스캔 → 방 스캔(LiDAR) 한 번 → `Model`(실제 질감)로 내보내 → 공유 시트 → 파일 앱에서 USDZ 길게 눌러 AR Quick Look으로 열리는지 30초 확인(이게 M1의 기기 기준선).
3. **M1 빌드 25 진행 승인** ("M1 시작해" 한 마디면 됨).
