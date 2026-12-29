# LAIM 현장 도구 — 네이티브 빌드 · 앱스토어 출시 로드맵

작성일: 2026-12-25 (대표님 지시: 앱스토어/TestFlight 등록 시점에 다시 안내하고 반영)

## 현재 미니앱에서 완성된 9종 (`라임 현장 도구`, `f9fb844b-c1ad-47d2-8981-ec5dc4e200bf`)
1. **워터마크 캠** (날짜·시간·현장명·공정명·위치 각인 + 공유 시트)
2. **현장 은어 사전** (48종, 초성 검색, 공정 필터, AI 미등록 용어 요청)
3. **일당·정산** (공수 0.5~2.0품, 식대, 3.3% 원천징수 / VAT +10%, 카톡 요약)
4. **계단·경사** (단수, 단높이 R, 디딤판 T, 경사각/도, 2R+T 보폭 지수, SVG 단면도)
5. **타일 분할** (600×600/300×600/600×1200/800×800, 줄눈, 대칭 첫장, 100mm 미만 경고)
6. **평·헤베·루베** (mm/cm/m 자동 환산, 1톤 트럭 참고, 평↔㎡ 역환산)
7. **수평·각도** (레이저 빔 + 0.0° LEVEL LOCK + 버블 튜브)
8. **물량 계산** (도배·타일·강마루·페인트·석고보드 + 로스율)
9. **컬러 스포이드** (사진 픽셀 HEX/RGB 실시간 추출, 인테리어 톤 분류, 히스토리)

## 네이티브 전환 시점(EAS Build / TestFlight / App Store)에 반영할 업그레이드
1. **수평·각도 (`expo-sensors` 네이티브)** — iOS/Android 기기 자이로/가속도계 직접 연동 + 0.0° 햅틱 피드백
2. **워터마크 캠 (`expo-camera` + `expo-location` 역지오코딩 + `expo-media-library` + `expo-sharing`)** — 실시간 카메라 뷰파인더 촬영, 좌표→도로명/동네 자동 변환, 갤러리 즉시 저장/카톡 공유
3. **AI 3D 공간 스캔 · 견적 카메라 (iPhone 17 Pro LiDAR + `Apple RoomPlan` / `ARKit`)** — 방 스캔 → 치수 자동 추출 → 마감재 교체 → 수공간 견적 스튜디오 연결 (Android는 ARCore 두 점 측정 + 사진+치수 입력 공통 플로우)
4. **현장 은어 사전 AI 자동 추가 (`D1 field_dict` + `POST /api/dict/ai-lookup`)** — 없는 용어 검색 시 AI가 뜻/예문/팁 자동 응답 후 공용 사전에 누적
5. **컬러 스포이드 (네이티브 이미지 픽셀 추출)** — 미니앱에서는 HTML `<canvas>`로 작동 중; React Native 네이티브에선 이미지 디코더 모듈 연동 후 `tools.tsx`에 편입
6. **앱 디자인 스킨**: `laim-app` `src/theme/tokens.ts`에 추가된 `laser` 스킨(`a3164ca`) 함께 빌드·검수

## 앱스토어 심사 정책 참고 (핵심)
- **네이티브 기능/권한 추가** (`expo-sensors`, `expo-camera`, `RoomPlan`/LiDAR, `Info.plist` 권한 문구 등): **반드시 새 바이너리 빌드 + App Store 재심사 필요** (EAS Update/OTA로는 불가능).
- **순수 JS/UI 수정·계산기 로직·은어 사전 데이터 추가**: **재심사 없이 OTA 업데이트 / 서버 DB 반영 가능** (단, 애플 가이드라인 범위 내 기존 목적과 동일한 기능에 한함).
- **권장 전략**: 네이티브 권한·카메라·센서·LiDAR 도구는 **출시 전 TestFlight 테스트 앱에 한꺼번에 넣고** 한 번에 본심사 통과시키는 것이 가장 빠르고 안전함.

## 신뢰 배지 · 실전 이력 누적 (입소문·신뢰 엔진 — 2026-12-25 대표님 선택)
- **업체/발주자 배지:** `당일·정시 정산 인증`, `재의뢰율 80%+`, `현장 실명 인증`
- **작업자/반장님 배지:** `연속 출근 10회`, `현장 평점 4.8+`, `주력 공정 마스터(예: 목공·타일)`, `노쇼 0건`
- **확산 포인트:** 프로필/채팅/지원서 상단에 배지 노출 → 잘하는 반장님·믿을 만한 업체가 자기 이름을 걸고 주변 동료에게 라임 링크를 먼저 공유하게 유도.
- **무료 공유 루프(`laim.co.kr/tools/`):** 1초 공유 버튼(`은어 사전` 개별 용어·전체, `일당 정산표`) 하단에 항상 `https://laim.co.kr/tools/` 포함.

## 다음 네이티브 빌드(2027-01) 후보 — 대표님 2026-12-26 18:25 요청
- **걸으며 3D 스캔 초광각(0.5x) 렌즈 모드**: 현재 `modules/laim-walk/ios/WalkCaptureView.swift`는 `AVCaptureDevice.default(.builtInWideAngleCamera)`·`ARWorldTrackingConfiguration` 한 가지로 고정. OTA로는 렌즈를 못 바꾼다. 다음 빌드에 ①설정에서 표준/초광각 렌즈 선택 또는 ②기본 초광각 항목을 추가한다. 목적: 좁은 방에서도 화면에 넓게 담기. 주의: 초광각은 주변부 왜곡이 커서 COLMAP 복원 품질이 떨어질 수 있으니 기본은 표준을 두고 선택 사항으로.

## 빌드 22 준비 — 걸으며 3D 스캔: 초광각(0.5×)·수동 줌 (2026-12-26, 대표님 "광각 기능이랑 손으로 카메라 렌즈 조정")

> 상태: **코드 준비 완료 (브랜치 `build22-walk-lens`)**. `tsc --noEmit` · `tests/walkScan.test.mjs` 통과.
> Swift 는 이 작업 환경(리눅스)에 Xcode 가 없어 컴파일 검증을 못 했다 — **`eas build` 후 실제 기기(아이폰)에서 확인이 필요하다. 아직 빌드·배포 안 함.**

- **무엇이 바뀌었나 (`modules/laim-walk`)** — `WalkCaptureView.swift`(네이티브 뷰), `LaimWalkModule.swift`, `index.ts`
  - **렌즈 칩 0.5× / 1× / 2×(망원)**: `AVCaptureDevice.DiscoverySession` 으로 이 기기의 후면 렌즈(`.builtInUltraWideCamera`·`.builtInWideAngleCamera`·`.builtInTelephotoCamera`)를 찾아 있는 것만 노출. 망원 칩 숫자는 화각(FOV) 비로 계산(2×·3×·5×).
  - **엔진은 한 번에 하나**: iOS 는 ARSession 이 카메라를 독점하므로 두 세션을 동시에 못 돌린다.
    - `1× 표준(wide)` = ARKit 월드 트래킹(카메라 위치 pose · 걸은 거리 · ARWorldMap · AR 줄자 raycast). 기본값 — COLMAP 정확도에 유리.
    - `0.5× 초광각` · `망원` · `1× 라도 배율(zoom)을 1.0 이외로` = `AVCaptureSession` 카메라 엔진. 프레임만 모으고 AR 추적은 멈춘다(`arPaused` → 힌트 `ar_paused`). `1×` 칩을 누르면 배율 1.0 으로 돌아가며 AR 추적을 다시 켠다.
    - 전환 순서: `ARSession.pause()` → 카메라 세션 정리 → 새 엔진 시작. ARKit 이 카메라를 놓기까지 잠깐 걸릴 수 있어 카메라 입력 추가를 0.2초 간격으로 최대 8회 재시도(크래시·무한 대기 없음). 같은 카메라 엔진 안에서 렌즈만 바꿀 때는 세션 입력만 갈아 끼운다(미리보기 깜빡임 없음).
    - iOS 가 월드 트래킹용 초광각 비디오 포맷(`ARWorldTrackingConfiguration.supportedVideoFormats` 의 `captureDeviceType == .builtInUltraWideCamera`)을 제공하는 기기에서는 0.5× 도 AR 로 돈다(현재 아이폰 월드 트래킹은 wide 포맷만 제공 — 확인 결과 0.5× 는 카메라 엔진 경로).
  - **수동 줌**: 미리보기 위 두 손가락 핀치(`UIPinchGestureRecognizer`) + JS `zoom` prop. `AVCaptureDevice.videoZoomFactor` 를 `lockForConfiguration()` 안에서 `[minAvailableVideoZoomFactor, min(maxAvailableVideoZoomFactor, 5.0)]` 로 자르고, 실제 배율(광학 × 상대)도 5.0× 이하로 제한(망원 2× → 상대 2.5배까지). `ramp` 대신 즉시 설정해 화면 표시 배율과 실제 프레임 배율을 일치시킨다. AR 추적 중 핀치하면 wide 렌즈의 카메라 엔진으로 바꿔 배율을 적용한다.
  - **새 JS API**: `getWalkCameraCapabilities()` → `{ arSupported, lenses: [{ id, chipLabel, opticalFactor, minZoom, maxZoom, arCapable }] }` (빌드 21 바이너리에는 이 함수·prop·이벤트가 없어도 크래시하지 않고 빈 목록으로 동작). View props `lens`·`zoom`, event `onLens`(`{ lens, zoom, effectiveZoom, engine, arRunning, arPaused, lenses }`).
- **앱 화면 (`src/components/WalkScanModal.tsx`, `src/domain/walkScan.ts`)**
  - 미리보기 오른쪽에 세로 렌즈 칩(`0.5×`·`1×`·`2×` — 이 기기에 있는 렌즈만), 아래에 배율 막대(− / + 0.1× 스텝 · 드래그 · 현재 배율 `1.0×` 표시). 스캔 전 시트와 스캔 중 화면 모두에서 조절 가능.
  - `0.5×`·줌 상태에서는 "AR 추적 일시 중지 · 프레임만 모아요 (1× 를 누르면 복귀)" 안내, 스캔 중에는 힌트 배너(`WALK_HINTS.ar_paused`)로 알림.
  - 결과 확인 화면은 `walkCaptureSummary()` 로 "AR 카메라(1×)로 위치와 함께 / 초광각(0.5×) 렌즈로 프레임만 / 섞어서 모음"을 구분해 표시.
  - `path.json`·`meta.json` 에 `lens`·`zoom`·`arFrames`·`cameraFrames`·`mode: "mixed"` 추가(프레임별 entry 에도 그때의 `lens`·`zoom`. 카메라 엔진 프레임은 `cameraOnly: true`).
  - 안내 문구: 스캔 도중 렌즈를 바꾸면 서로 다른 화각이 섞여 3D 복원(COLMAP 공유 초점거리) 품질이 떨어질 수 있으니 **시작 전에 렌즈를 고르는 것을 권장**.
- **같은 빌드에 얹은 선택 기능 — LiDAR 메시 저장 (기본 켜짐, 아이폰 프로 LiDAR 에서만)**: prop `mesh` + `getCameraCapabilities().lidarMeshSupported`. AR 세션을 `ARWorldTrackingConfiguration.sceneReconstruction = .mesh` 로 돌려 `ARMeshAnchor` 를 모으고, `stopWalk` 때 AR 월드 좌표(미터) 그대로 `mesh.json`(anchor 별 vertices · faces · transform)으로 저장한다. 스캔 전 시트에 "LiDAR 메시도 함께 저장" 체크 토글로 끌 수 있다. LiDAR 미지원 기기에서는 자동으로 꺼진 채 동작(코드 경로 안 탐). 결과 `mesh: true/false`, `meshFile`.
- **같은 빌드에 더 필요한 것 검토 결과**: ① **RoomPlan/LiDAR 룸 스캔은 이미 빌드 20·21 바이너리에 포함**(`expo-roomplan` 의존성 + `app.json` 플러그인 + `tools.tsx` `useRoomPlan`) — 새 작업 불필요. ② **ARKit 카메라 자세 export 는 빌드 21부터 있음**(`path.json` poses 4×4 + `worldmap.arexperience`) — 빌드 22에서 프레임별 `lens`·`zoom` 만 덧붙임. ③ ARKit 월드 트래킹은 초광각 비디오 포맷을 제공하지 않아(확인) 0.5× 는 AVCaptureSession 경로가 맞다.
- **빌드 후 아이폰에서 확인할 것**: ① 0.5×·1×·2× 전환 시 크래시/검은 화면 없이 미리보기가 바뀌는지 ② 핀치·막대 배율이 실제 저장 프레임에 반영되는지 ③ 1× (AR) 와 0.5× (카메라) 를 오가며 스캔했을 때 `path.json` 의 pose/`cameraOnly`·`worldMap` 저장 여부 ④ AR 줄자(measure) 기존 동작 유지 ⑤ (LiDAR 기기) 스캔 후 `mesh.json` 생성·크기와 `sceneReconstruction = .mesh` 로도 AR 추적·프레임 저장이 정상인지.

## 빌드 22 추가 보강 — AR 평면 · intrinsics · 손전등(토치) · 채팅 알림 딥링크 · 백그라운드 녹음 (2026-12-26 21:xx)

> 모두 `build22-walk-lens` 브랜치에 반영(아직 push·빌드 안 함). Swift 는 Xcode 없이 수정·검토만 했으므로 **eas build 후 아이폰에서 확인 필수**.

### 걸으며 3D 스캔 (`modules/laim-walk`)
- **AR 평면 저장(`planes.json`)**: `ARPlaneAnchor` 를 걷기 스캔 AR 엔진에서 항상 수집(LiDAR 없어도 AR 되는 기기면 동작). 큰 면부터 최대 64개 — `transform`·`center`·`width`·`height`·`rotationOnYAxis`(iOS 16 `planeExtent`)·`areaSqm`·`classification`(wall/floor/ceiling/table/seat/window/door/unknown). stopWalk 결과에 `planes`·`planesFile`·`planeCount`·`planeClasses` 추가, `meta.json` 에 `planeCapture`·`planeAnchors` 추가. LiDAR 기기에서는 `plane.classification` 이 채워져 문·창·벽 분류가 서버 면 나누기에 바로 쓰인다. → 뷰어의 "면 선택 → 마감재 교체"의 면 후보.
- **카메라 내부 파라미터**: AR 프레임 entry 에 `intrinsics`(3×3 열 우선 — `[[fx,0,cx],[0,fy,cy],[0,0,1]]`)·`imageWidth`·`imageHeight`(`ARCamera.intrinsics`/`imageResolution`) 추가. 카메라 엔진(0.5×·망원·줌) 프레임엔 `fov`(그 렌즈 포맷의 기본 화각, 도) 추가, `getCameraCapabilities().lenses[].fovDegrees` 도 노출. 서버가 COLMAP 초점거리·렌즈 구간 보정에 쓴다.
- **컴파일 오류 2건 수정(빌드 22 1차 커밋분)**: `opticalFactor()` Float→CGFloat 반환 오류, `ARMeshAnchor.geometry.vertices` 를 subscript 로 읽던 것 → `buffer.contents()` + offset/stride 로 읽도록 수정(ARGeometrySource 는 subscript 없음 · `faces` subscript 는 `[Int32]` 반환이라 기존 for-in 유효).
- **손전등(토치)**: 모듈 `Function("setTorch")` / `Function("getTorchState")` → `AVCaptureDevice.default(for: .video)` + `lockForConfiguration` → `setTorchModeOn(level: maxAvailableTorchLevel)` / `torchMode = .off`. 카메라·AR 세션과 별개로 동작. JS `setWalkTorch(on)`·`getWalkTorchState()`·`isWalkTorchAvailable()`. `WalkScanModal` 상단 버튼(끔→켬→깜빡임→끔 순환), 깜빡임은 JS 350ms 인터벌로 네이티브 `setTorch` 를 번갈아 호출(네이티브 타이머 없음). 스캔 종료·다시 찍기·모달 닫힘 시 자동 끔. 빌드 22 이전 바이너리에서는 `isWalkTorchAvailable() === false` 로 버튼이 안 보이고 크래시 없음.
- **Live AI 도구 연결(미구현 · OTA/서버 영역)**: Gemini Live setup 은 `laim-web/functions/api/mapping/live-token.ts` 가 `bidiGenerateContentSetup` 으로 토큰에 잠근다. "불 켜줘" 같은 음성 명령으로 토치를 제어하려면 ① 서버 payload 에 `tools: [{ functionDeclarations: [{ name: 'set_torch', parameters: { on: BOOLEAN, blink: BOOLEAN } }] }]` 추가 + systemInstruction 에 도구 설명, ② 앱 `geminiLive.ts` `parseLiveServerMessage` 에 `toolCall` 이벤트 파싱 추가, ③ `GeminiLiveCoachModal` 에서 `toolCall.functionCalls` 를 받아 `setWalkTorch(on)`(깜빡임은 화면 타이머) 실행 후 WebSocket 으로 `{ toolResponse: { functionResponses: [{ id, name, response: { result: 'ok' } }] } }` 회신. 서버 배포 + OTA 로 가능해 이번 네이티브 빌드 범위에는 넣지 않았다.

### 채팅·알림 (JS/OTA 영역 · 빌드 22 브랜치에 포함)
- **알림 탭 딥링크**: `src/utils/pushLinks.ts` (`routeForNotificationData`) — 서버 푸시 data `{ type:'chat'|'apply'|'confirm'|'complete'|'cancel', roomId }` → `/room/[roomId]`, `notice`·`verification`·`report` → `/notifications`. `app/_layout.tsx` 의 `useNotificationDeepLinks()` 가 `addNotificationResponseReceivedListener` + `getLastNotificationResponse()`(앱 꺼져 있다가 탭으로 열린 경우)를 처리.
- **앱 아이콘 배지**: `useIconBadge()` 가 안 읽은 알림 수를 `setBadgeCountAsync` 로 동기화. `push.ts` 권한 요청에 `allowBadge: true` 추가. (서버 푸시 payload 에 `badge` 숫자를 넣으면 앱이 닫혀 있을 때도 배지가 갱신된다 — 서버 후속 작업.)
- **apns 자격증명**: 푸시가 실제 도달하려면 EAS/Expo 대시보드에 iOS APNs Key(p8) 업로드가 필요(EAS build 후 자동 안내). `expo-notifications` 플러그인은 app.json 에 문자열로 이미 등록(기본값으로 aps-environment entitlement 추가).

### 백그라운드 오디오
- `app.json` expo-audio `enableBackgroundRecording: true` (대표님 지시) → 플러그인이 iOS `UIBackgroundModes: ["audio"]` 추가. 용도: 화면이 꺼진 채로 매핑 Gemini Live 통화 유지, 채팅 음성메시지 녹음. **심사 리스크**: 백그라운드 오디오 모드를 선언했는데 백그라운드에서 실제 소리(재생·녹음)가 없으면 Guideline 2.5.4 로 반려될 수 있다 — Live 통화·음성 녹음이 실제로 쓰이도록 앱에서 진입로를 제공해야 한다.

### 다음 빌드로 미룬 후보 (이번 빌드 위험을 낮추려고 보류)
1. LiDAR sceneDepth (`frameSemantics = [.sceneDepth]`, 프레임별 depthMap 256×192 → uint16 mm) — mesh.json 이 이미 월드 기하를 주므로 후순위. 있으면 가구/사람 제거·면 라벨링이 쉬워진다.
2. 탭 초점·노출 + AE/AWB 고정(카메라 엔진) — 색·명암 일관성(마감재 색 판단)에 도움. 기기 테스트 필요.
3. ARWorldMap 이어 찍기(`initialWorldMap` 으로 재개) — 배터리/층 이동으로 끊긴 스캔을 같은 좌표계로 이어 붙이기.
4. CoreMotion 수평계 표시(카메라 엔진 구간) · 열/배터리 상태 이벤트 · Speech 프레임워크 음성 인식(NSpeechRecognitionUsageDescription 필요, 채팅 음성 입력).
5. 서버 쪽 프레임 품질(블러) 검사 · 사람 제거(Vision 세그멘테이션) — 네이티브가 아니라 Modal 서버에서 처리 권장.
6. 채팅 기능 중 JS/서버 영역: 사진·동영상 촬영 전송(expo-image-picker — 권한 문구는 이미 있음), 음성 메시지(expo-audio), 답장(인용), 입력 중 표시, 메시지 복사(expo-clipboard), 공유 — 네이티브 설정 추가 없이 JS/서버 작업.

## 빌드 23 준비 — 문서 스캔 + OCR (2026-12-26, 브랜치 `feat/build23-docscan` · 워크트리 `wt-build23-docscan`)

> 상태: **코드 준비 완료.** `tsc --noEmit` 0에러 · `tests/*.test.mjs` 289개 통과(새 `tests/docScanStore.test.mjs` 포함). Swift(OCR)는 Xcode 없이 작성·검토만 했으므로 `eas build` 후 아이폰에서 확인 필요. **아직 push·빌드·배포 안 함.**

- **도구함 그리드**: 위 묶음 `카메라·센서 계기` 끝에 **문서 스캔**(`docscan`, 3번째 줄 오른쪽 칸 — 6칸 = 2·2·2). `ToolGlyph` 에 종이+글줄+스캔선+₩ 글리프. 처음 안내 3줄 · 설명서 6줄 · 주의 1줄.
- **스캔 카메라(VisionKit VNDocumentCameraViewController)**: 새 Swift 없이 이미 설치된 **expo-camera 58.0.15 의 `CameraView.scanDocumentAsync({ requestPdf: true, quality: 0.9 })`** 사용 (`src/utils/documentScanner.ts`). 테두리 자동 감지·펴기·다중 쪽·PDF 를 캐시 폴더(`DocumentScanner/`)에 써서 `pages: file://…` · `pdfUri` 를 돌려준다. 카메라 권한은 이미 있는 `NSCameraUsageDescription` 하나만 쓴다 — **새 Info.plist 문구·새 권한 없음**(VNDocumentCamera 전용 문구 없음 · 사진 보관함 접근 안 함).
  - 빌드 22 바이너리에도 expo-camera 58.0.15 가 들어 있어 스캔 자체는 OTA 로도 열릴 가능성이 크다(미확인).
- **글자 인식(OCR · 빌드 23 네이티브)**: `modules/laim-walk/ios/DocumentOCR.swift` 새 파일 + `LaimWalkModule.swift` `AsyncFunction("recognizeDocument")`. Vision `VNRecognizeTextRequest`(accurate · `VNRecognizeTextRequestRevision3` · `usesLanguageCorrection` · `minimumTextHeight 0.005`)에 **`ko-KR` 우선 + `en-US`** — 이 기기가 지원하는 언어만 골라 넣고, 최대 12쪽. 페이지마다 `{ uri, ok, text, lineCount, lines:[{ text, confidence, x, y, w, h }], width, height }` + 전체 `text` 를 돌려준다 (상자 좌표는 0~1 · 왼쪽 위 기준으로 뒤집어서). `LaimWalk.podspec` frameworks 에 `Vision` 추가. **번역 없음.**
  - JS: `isDocumentOcrAvailable()` · `recognizeDocumentPages(uris, languages = ['ko-KR','en-US'])`. 빌드 23 이전 바이너리는 `{ ok:false, reason:'unsupported' }` → 스캔 이미지·PDF 만 저장·공유하고 OCR 안내.
- **도구 화면(`src/components/DocScanTool.tsx`)** — `/tool/docscan` ToolFrame 안:
  1. 「문서 스캔 시작」 → 스캔 → OCR → 저장(진행 카드: 카메라 준비 / OCR / 저장).
  2. 결과 카드: 제목(OCR 첫 글줄 또는 `문서 12/26 14:05`) · 날짜 · `2쪽 · 글줄 24 · 금액 3` · 쪽 썸네일(눌러 크게 보기) · **복사 · 글 공유 · PDF 공유** · 「새로 스캔」.
  3. 「금액 · 숫자」 카드: 금액처럼 보이는 토큰(원·₩·천 단위 콤마)을 **큰 금액부터** 칩으로. 「읽은 글」 카드: 쪽별 OCR 글에 **숫자·금액 라임색 강조** (`splitNumberSegments`), 길게 눌러 선택 복사.
  4. 「최근 스캔」 목록(이 기기 로컬 · AsyncStorage `laim:doc-scans:v1`, 최대 30건): 다시 열기·삭제(확인 알림). 페이지 JPEG·PDF 는 앱 문서 폴더 `laim-doc-scans/` 로 복사해 보관(`src/domain/docScanStorage.ts` · 순수 로직 `src/domain/docScanStore.ts`).
- **실기기 확인점**: ① 첫 실행 카메라 권한 → 스캐너가 뜨는지 ② 페이지 여러 장 + 자동 테두리·펴기 → 「저장」 후 썸네일·PDF ③ OCR 한국어 인식 품질(영수증·견적서·명함), 숫자 강조·금액 칩 ④ 복사·글 공유·PDF 공유 시트 ⑤ 앱 재시작 후 최근 스캔 다시 열기·삭제 ⑥ 빌드 22 이전 바이너리에 OTA 했을 때 크래시 없이 안내만 나오는지.
- **남은 위험**: Swift 컴파일을 이 환경에서 못 해 시그니처 오류가 있으면 빌드가 떨어진다(`VNRecognizeTextRequest.supportedRecognitionLanguages(for:revision:)`·`VNRecognizeTextRequestRevision3` 는 Apple 문서로 확인함). Vision OCR 은 기기 종류·iOS 17 에서 첫 실행 시 모델 준비로 몇 초 걸릴 수 있다(최대 12쪽). 인식 품질은 사진 상태에 좌우된다(주의 문구 안내).
