# 라임(LAIM) v1 — React Native (Expo) 네이티브 앱

> **Link. Architecture. Interior. Makers.**
> 인테리어·건축·시공 현장의 작업 공고와 기술자를 현장 가까이에서 잇는 매칭 앱.
> 경민님 아이폰 17의 **Expo Go (SDK 58)** 에서 바로 열어 보고, 이후 스토어 빌드로 그대로 이어 갈 수 있는 **Expo SDK 58 + Expo Router + TypeScript** 프로젝트입니다.

- 기준 문서: `projects/라임-앱/2026-12-22-v1-기획서.md`, `projects/laim-web/index.html`(색·톤·타이포 기준)
- 디자인 시안: `downloads/laim-app-v1-mockups/` (01-login · 02-home-v2 · 03-job-detail · 04-applicants-v2 · 05-chat)
- 샘플 데이터로 동작하는 **체험(데모) 모드** — 실제 백엔드(Supabase)·소셜 로그인·GPS·푸시는 2단계에서 연결합니다.

---

## 1. 아이폰 Expo Go에서 바로 열기 (가장 확실한 길)

준비물: **컴퓨터**(Mac/PC) + **아이폰 17**(Expo Go SDK 58 설치 완료) + **같은 Wi‑Fi** + **무료 Expo 계정**

1. 컴퓨터에 Node.js LTS 설치 (짝수 버전: 22.13+ / 24.3+ / 26 LTS). `node -v` 로 확인
2. 프로젝트 폴더에서 패키지 설치
   ```bash
   cd projects/laim-app
   npm install
   ```
3. **Expo 계정으로 터미널 로그인** (없으면 <https://expo.dev/signup> 에서 무료 가입)
   ```bash
   npx expo login
   ```
4. 아이폰 **Expo Go** 앱 → 오른쪽 위 **계정 아이콘** → 3번과 **같은 계정**으로 로그인
   > iOS 실기기는 Expo CLI와 Expo Go가 **같은 Expo 계정**에 로그인돼 있어야 프로젝트가 열립니다. (Expo 공식 정책)
5. 개발 서버 실행
   ```bash
   npx expo start
   ```
   터미널에 뜬 **QR 코드를 아이폰 기본 카메라 앱**으로 비추면 Expo Go에서 라임 앱이 열립니다.
   (Expo Go 홈 탭에 같은 계정으로 실행 중인 프로젝트가 뜨면 그것을 눌러도 됩니다.)
6. 네트워크가 달라 연결이 안 되면 터널 모드
   ```bash
   npx expo start --tunnel     # 처음 한 번: npm i -g @expo/ngrok
   ```

### 다른 경로는 왜 추천하지 않나요?
- **Snack (`snack.expo.dev`)**: 여러 파일·의존성은 지원하지만 이 프로젝트는 `src/app/` 폴더 라우팅(Expo Router) + 이미지 17장이라 Snack UI에 파일을 일일이 손으로 올려야 하고, Expo Router 프로젝트 가져오기가 `App.js` 요구로 실패하는 알려진 이슈가 있습니다(Expo/snack #459, #613). 권장하지 않습니다.
- **EAS Update**: Expo 계정 + 빌드(개발 빌드/스토어 빌드)가 먼저 있어야 하고, Expo Go 자체에는 배포할 수 없습니다. 2단계 스토어 빌드 때 쓰는 경로입니다.
- **스토어 빌드**: 지금 코드 그대로 `npx eas-cli build`로 iOS/Android 앱을 만들 수 있게 `app.json`(번들 ID `kr.co.laim.app`, 스킴 `laim`, 아이콘·스플래시)까지 준비해 두었습니다.

---

## 2. 실행/검증 명령

| 명령 | 하는 일 |
| --- | --- |
| `npm start` | Expo 개발 서버 (`npx expo start`) |
| `npm run typecheck` | `tsc --noEmit` 정적 타입 검사 (오류 0) |
| `npx expo export --platform ios` | iOS 번들(Metro + Hermes) 빌드 검증 |
| `npx expo-doctor` | 프로젝트·의존성 건강 검사 (20/20 통과) |

이번 제작에서 확인한 결과
- `npx tsc --noEmit` → **오류 0건** (typed routes `.expo/types/router.d.ts` 생성 후에도 0건)
- `npx expo export --platform ios` → **성공** (`entry-*.hbc` 약 3.2MB)
- `npx expo-doctor` → **20/20 checks passed**
- 웹 정적 export + 헤드리스 크롬(390×844) 스모크 테스트로 **로그인 → 홈 → 상세 → 지원 → 내 작업 → 지원자 목록 → 채팅 → 작업 확정 → 작업 완료 → 후기 → 마이 → 동네/반경 변경 → ＋등록** 전 흐름을 눌러 보며 **런타임 오류 0/콘솔 오류 0** 확인 (결과 화면: `docs/preview-web/`)

---

## 3. 화면 지도

| 경로 | 화면 | 핵심 |
| --- | --- | --- |
| `/` (`src/app/index.tsx`) | 온보딩 · 로그인 | `라임 LAIM` · `Link. Architecture. Interior. Makers.` · 카카오/네이버/Apple 버튼(시안 모드 안내) · **둘러보기 / 바로 시작** → 홈 |
| `/(tabs)/home` | 홈 | `잠실동 ⌄` · `반경 5km` · `날짜 전체`(변경 시트), 공정 7칸(전체·목공·전기·타일·도배·설비·철거), `추천순·가까운 순·급구만`, 작업 카드(급구 배지 · 일당/도급 18 Bold · 거리·시작일 · 찜), **＋ 등록 FAB** |
| `/job/[id]` | 공고 상세 · 지원하기 | 사진 · 핵심 정보 카드 · 발주자(사업자 인증·시공 온도·응답률) · 작업 내용/현장 정보 · 하단 `지원하기` → **지원 프로필 요약 바텀시트**(한마디·가능 날짜) → `지원 완료 · 채팅 보기` |
| `/(tabs)/work` | 내 작업 | 세그먼트 `지원한 작업 · 올린 공고 · 찜` → 올린 공고에서 `지원자 N명 보기` |
| `/applicants/[jobId]` | 지원자 목록 | `지원자 목록 (N)` · 공고 요약 바 · 카드(시공 온도 36.5°~86.4° · 등급 배지 루키/레귤러/PRO/마스터/장인 · 추천 태그 · 한마디) · `채팅하기` / `다음에` / `작업 확정` → 확정 카드 작성 시트 |
| `/(tabs)/chats` · `/room/[roomId]` | 채팅 | 채팅방 목록(안읽음 배지) · 1:1 대화 · 공고 배너(`작업 확정` → `작업 완료` → `후기 남기기`) · 빠른 문구 · 확정 카드 · 추천 태그 후기(시공 온도 반영 시뮬레이션) |
| `/(tabs)/my` | 마이 | 통합 계정 프로필 · 시공 온도 게이지(40/55/70/85° 눈금) · 등급 진행바(`프로까지 작업 4건 · 재요청 1회 · 온도 12.2°`) · 받은 추천 태그 · 등급 안내 · 프로필 편집 · 이용약관/위치기반서비스 이용약관 · 체험 데이터 초기화 · 로그아웃 |
| `/register` | 작업 등록 | 공정 · 제목 · 금액(일당/도급 원 단위 + 빠른 금액) · 동네 · 시작일 · 급구 스위치 · 현장명 · 메모 → 홈 피드 **최상단**에 즉시 등록 |
| `/profile` | 간편 지원 프로필 편집 | 닉네임 · 동네 · 주력 공정(최대 3) · 경력 스테퍼 · 자기소개 · 보유 장비/차량 |
| `/terms/[slug]` | 약관 자리 표시 | `이용약관` · `위치기반서비스 이용약관` (출시 전 전문 교체 안내 포함) |

### 체험 시나리오 (처음 열었을 때 추천 순서)
1. 로그인 화면에서 **둘러보기 / 바로 시작**
2. 홈에서 `현관 중문·붙박이장 프레임 설치` 등 열린 공고 → `지원하기` → `지원 보내기` → 홈 카드에 `지원 완료` 칩, `내 작업 > 지원한 작업`, `채팅`에 새 방
3. `내 작업 > 올린 공고` → 아파트 거실 간접등 박스 시공 `지원자 보기` → 김준호(PRO 64.8°)·박성민(레귤러 42.5°)·이도현(루키 36.5°)
4. `채팅하기` → 메시지 전송(자동 답장) → `작업 확정` → 시트에서 `확정 카드 보내기` → 대화에 **작업 확정 카드**
5. `작업 완료` → 시공 온도 +1.0° → `후기 남기기` → 추천 태그 선택(예: `시간 약속을 잘 지켜요` + `다시 부르고 싶어요` = +3.0°) → 잠시 뒤 상대도 나에게 태그를 남겨 **내 시공 온도가 오릅니다**
6. `마이`에서 온도·등급 진행바·받은 태그 확인 → 홈 `＋ 등록`으로 새 공고를 올리면 홈 피드 맨 위에 나타납니다
- 시드 그대로도 `채팅` 탭에 3개 방(대성인테리어 채팅중·안읽음 2 / 잠실홈케어 **작업확정** — 바로 `작업 완료`→후기 체험 가능 / 반포필름 지원완료)이 있습니다.
- 새로고침(앱 재시작)하면 처음 상태로 돌아갑니다. `마이 > 체험 데이터 초기화`로도 되돌릴 수 있습니다.

---

## 4. 디자인 기준 (v1 기획서 §8 · laim-web 계승)

| 토큰 | 값 |
| --- | --- |
| 배경 · 카드 | `#0E0F10` · `#181A1C` (`surface2 #202327`, `surface3 #2A2E33`) |
| 텍스트 | `#FFFFFF` / `#D9DDE1` / `#C4CAD0` / `#B8BEC5` |
| 포인트 | 애시드 라임 `#C8FF3E` (`lime2 #D8FF6A`, `limeDim rgba(200,255,62,.14)`) · 위험 `#FF8072` |
| 타이포 | 화면 제목 26/35 Bold · 헤더 20/27 Bold · 카드 제목·일당 18/24 Bold · 본문 16/24 · 칩 14/19 · 보조 13/18 · 작은 태그 12/16 · 하단 탭 12.5 · 최소 배지 11 |
| 글꼴 | iOS/Android 시스템 기본 글꼴 (`Apple SD Gothic Neo` / `Noto Sans KR`). Text의 `allowFontScaling` 기본값을 유지해 **OS 글씨 크기 설정**을 따릅니다 |

- 등급 배지: 루키(회색 외곽선) · 레귤러(밝은 회색 외곽선) · **PRO(라임 채움)** · 마스터(골드 채움) · 장인(검정+라임 외곽선 `◆ 장인`)
- 등급 규칙은 `src/domain/levels.ts` 한 곳에 모여 있습니다 (기획서 §4-B: 레귤러 40°/3건 · 프로 55°/10건/재호출 2 · 마스터 70°/30건/추천 20 · 장인 85°/60건/재호출 5 · 노쇼 0).
- 온도 변화식: 작업 완료 `+1.0°`, 추천 태그 `+0.5°~+1.5°`(태그 수 기준), "다시 부르고 싶어요" 재호출 `+2.0°`.

---

## 5. 폴더 구조

```
projects/laim-app/
├── app.json                  # Expo 설정 (라임 LAIM · kr.co.laim.app · 스킴 laim · 아이콘/스플래시)
├── package.json              # Expo SDK 58 · RN 0.88.2 · React 19.3 · expo-router 58
├── tsconfig.json             # strict, @/* → src/*
├── assets/
│   ├── images/               # 아이콘 · 스플래시 · 어댑티브 아이콘 (icon-512에서 생성)
│   ├── jobs/                 # 현장 사진 16장 (laim-web/img 복사)
│   └── hero/hero-arch.jpg    # 로그인 히어로
├── docs/preview-web/         # 웹 export 스모크 테스트 화면 (참고용, iOS Expo Go 아님)
└── src/
    ├── app/                  # Expo Router 라우트
    │   ├── _layout.tsx       # 루트 Stack + AppProvider + 폰트(아이콘) 로딩
    │   ├── index.tsx         # 온보딩 · 로그인
    │   ├── (tabs)/_layout.tsx  # 하단 4탭 (커스텀 TabBar)
    │   ├── (tabs)/home.tsx · work.tsx · chats.tsx · my.tsx
    │   ├── job/[id].tsx      # 공고 상세 + 지원하기 시트
    │   ├── applicants/[jobId].tsx  # 지원자 목록 + 상세 시트 + 작업 확정 시트
    │   ├── room/[roomId].tsx # 채팅방 + 확정 카드 + 후기 시트
    │   ├── register.tsx      # 작업 등록
    │   ├── profile.tsx       # 간편 지원 프로필 편집
    │   └── terms/[slug].tsx  # 이용약관 · 위치기반서비스 이용약관
    ├── components/           # TabBar · RegisterFab · JobCard · BottomSheet · Badges · TempGauge · Buttons · Avatar · ProcessIcon · LocationSheet · PressableScale
    ├── domain/               # types.ts · levels.ts(등급·온도 규칙) · format.ts(금액·날짜·거리)
    ├── data/                 # seed.ts(샘플 공고·지원자·채팅·약관) · images.ts
    ├── store/AppStore.tsx    # 전역 상태 + 액션(지원·등록·확정·완료·후기·채팅·프로필) + Toast
    └── theme/tokens.ts       # 색 · 간격 · 라운드 · SEED 타이포 스케일
```

### 상태 · 데이터 흐름
- `AppStore` 하나로 모든 화면이 같은 상태를 봅니다. 지원하면 `myApplications` + `rooms` + 홈 카드 칩이 동시에 갱신되고, `작업 확정`은 지원자 상태·공고 상태(마감)·채팅방에 확정 카드를 함께 남깁니다.
- 실서버(live) 모드에서는 `AppStore` 가 화면과 무관하게 WebSocket 하나를 유지합니다(`POST /api/ws-ticket` → `wss://…/api/ws?ticket=…`). 서버가 밀어 주는 채팅방 이벤트로 메시지·미리보기·안읽음·알림이 즉시 갱신되고, 연결 중에는 폴링을 멈춥니다. 끊기면 지수 백오프로 재연결하며 그동안은 기존 4초(채팅방)·8초(채팅 목록) 폴링으로 폴백합니다. 앱이 백그라운드에서 돌아오면 즉시 재연결/동기화합니다.
- 채팅 자동 답장은 방 상태에 따라 문구가 달라집니다(진행 중 / 확정 / 완료). 후기 제출 후 1.6초 뒤 상대가 나에게 태그를 남기는 시뮬레이션으로 내 온도가 오릅니다.
- 지원자 목록은 등급(프로 이상 우선) → 온도 순으로 정렬되고, `다음에`를 누르면 목록에서 내려갑니다.

---

## 6. 샘플 데이터 요약
- 공개 공고 14건 (`laim-web` 시드 계승: 잠실·가락·성내·대치·삼성·역삼·반포·압구정·천호·성수·분당) + **내가 올린 공고 3건**(목공 간접등 박스 시공 / 원룸 5개호 실크 도배 / 45평 전체 철거)
- 지원자 9명 — 김준호(PRO 64.8°) · 박성민(레귤러 42.5°) · 이도현(루키 36.5°) · 최유진(레귤러 47.2°) · 한지훈(루키 38.4°) · 정다은(PRO 56.1°) · 오현석(**장인 86.4°**) · 서지훈(**마스터 72.3°**) · 배수빈(레귤러 44.0°) → **5단계 등급 모두 등장**
- 내 계정: `수공간 경민`(통합 계정) · 시공 온도 42.8° · 레귤러 · 완료 6건 · 재호출 1회 · 사업자 인증
- 채팅방 3개: 대성인테리어(채팅중, 안읽음 2) · 잠실홈케어(작업 확정 — 확정 카드 포함) · 반포필름(지원 완료)

## 7. 다음 단계 (2단계)
- Supabase Auth(카카오·네이버·Apple) + Postgres(PostGIS 거리 검색) + Storage(시공 사진) + Realtime(채팅)
- `expo-location` 실제 GPS · `expo-notifications` 작업 전날/당일 알림
- 사업자 인증(사업자등록번호 검증) · 신고/노쇼 처리 · 커뮤니티 탭 자리(2차 확장용)

---

## 8. 2026-12-23 업데이트 — 모션 4종 · 커뮤니티 4탭 · 검색 · 마이

- **모션 4종**
  1. `PressableScale` — Reanimated 스프링 눌림(0.97) + `expo-haptics` (Light/Medium/Selection, 웹은 no-op). 모든 버튼·카드·탭·칩이 공용 사용.
  2. 슬라이딩 탭/필터 — `SlidingTabs` 공용 컴포넌트(홈 구인/구직, 커뮤니티 상단 4탭·중고장터 분류, 내 활동 세그먼트, 로그인/회원가입, 공정 바 타일 인디케이터, 하단 탭 바 인디케이터) + 끝에서 밀어 뒤로가기(`Stack` `gestureEnabled`, 웹은 `SwipeBack` 래퍼가 엣지 드래그 → `router.back()`).
  3. (번호 4) `BottomSheet` — 스프링 진입/퇴장 + 배경 딤드 페이드, 손잡이/헤더를 위아래로 끌면 손가락을 따라오고 아래로 튕기면 닫힘.
  4. (번호 6) 채팅방 — 새 말풍선 팝(아래→위, 0.92→1 스프링), 내 마지막 메시지 옆 `전송 중 → 전송됨 → 읽음` 상태 팝 전환, 부드러운 자동 스크롤.
- **커뮤니티 개편** — 상단 슬라이딩 탭 4개(`작업후기 · 기술공유 · 중고장터 · 셀프홍보`), 공정 선택 바텀시트(`전체 · 공정 선택 ▾`), 중고장터 분류 필터(`전체 · 남은 자재 · 중고 공구 · 기타`), 탭별 글쓰기 바텀시트(서버 변경 없이 `AppStore` 로컬 상태에 즉시 반영), 커뮤니티 검색(제목·내용·작성자·공정 + 지우기 ×).
- **검색** — 홈 검색어가 `구직` 탭(이름·제목·본문·공정·역할·동네)에도 적용되고 검색창에 지우기(×) 버튼 추가.
- **마이** — `개인정보처리방침`(`/terms/privacy`) 메뉴·문서 추가, `회원 탈퇴` 확인 시트(체험 모드는 초기화, 실서버 모드는 계정 삭제 API가 아직 없어 안내 + 로그아웃).

---

## 9. 2026-12-26 — 3D 스캔 후속 3종 (물량 계산기 · 2D 평면도 · 견적 스튜디오 연동)

- **순수 함수 분리** — `src/domain/roomplan.ts`: RoomPlan JSON(CapturedRoom iOS16 · CapturedStructure iOS17+) 파서 `parseRoomPlanExport`/`parseRoomPlanJson`, 요약 문구 `buildSummaryText`, 2D 세그먼트 `buildFloorPlan`(파서 내부), 화면 배치 `layoutFloorPlan`, 물량 계산기 시드 `buildCalcSeed`, 견적 스튜디오 주소 `buildQuoteStudioUrl`.
  - 벽은 `transform`(열 우선 4×4) 의 local X 축(열 0)과 `dimensions[0]`(가로)로 바닥 평면(XZ) 선분을 만든다. RoomPlan 의 벽 두께(`dimensions[2]`)는 0 이라 도면 벽 두께는 축척 기준 120mm 로 그린다.
  - 바닥 폴리곤(`polygonCorners`)은 평면의 두 축을 골라 shoelace 로 면적을 내고(좌표계가 `[x,0,z]` 든 `[x,y,0]` 이든 동일), `transform` 으로 월드 XZ 로 옮긴다. floors 가 없으면(예: iOS 16) 벽 중심 bounding box 로 추정(`floorEstimated`).
  - 샘플: `tests/sample-room-scan.json`(RoomPlan 형식의 5.4×3.8×2.45m 거실, 문·창문·개구부 각 1). 테스트: `node --test tests/roomplan.test.mjs` (14개).
- **2D 평면도** — `src/components/RoomPlanDiagram.tsx`: RN View 절대 위치 + `rotate`(추가 라이브러리 없음). 벽(흰/잉크 막대) · 문(라임) · 창문(골드) · 개구부(회색), 벽 가로 치수(mm) 라벨, 방 가운데 면적(평), 범례. 스캔 결과 카드의 "2D 평면도" 상자에 표시.
- **물량 계산기 자동 입력** — 스캔 결과의 "물량 계산기로 보내기" → 물량 계산 탭이 스캔 값으로 열린다. `입력 방식: 스캔 면적 그대로 / 가로×세로 직접` 칩이 생기고, 스캔 모드에서는 바닥 ㎡·벽면 ㎡(문·창문 미공제 겉면적)·평균 천장고·둘레·벽 면 수를 그대로 쓰며, 직접 모드에는 같은 면적·같은 둘레를 갖는 등가 직사각형(5.4×3.8 등)을 채워 결과가 일치한다. 스캔 값을 지우면 기존 기본값(4.5/3.6/2.35)으로 돌아간다.
- **수공간 견적 스튜디오 연동** — 스캔 결과의 "수공간 견적 스튜디오로 보내기" → `https://laim.co.kr/quote/?scan=1&fa=<바닥㎡>&wa=<벽㎡>&ch=<천장고m>&pm=<둘레m>&dn=<문>&wn=<창문>&on=<개구부>&wl=<벽 수>&rm=<방 수>[&fe=1]` 를 앱 안 브라우저 시트(`expo-web-browser`)로 연다. 받는 쪽(`laim-web/quote/index.html` 4b·SCAN 블록)은 요약만 검증해 `localStorage['iqp_scan_import']` 에 두고 주소에서 파라미터를 지운다 → 관리자 스튜디오 상단 "3D 스캔" 바(이 치수로 새 견적 시작 / 치수만으로 견적 다듬기 / 지우기) → `parseConsultation(text, { scan })` 가 상담 메모에 평형이 없을 때 스캔 면적으로 평형·면적·평당 추정을 채우고, 견적 초안에 `scan` 이 붙어 견적 다듬기(STEP 2) 카드에 치수와 "평형에 넣기/빼기"가 보인다.

---

## 10. 2026-12-26 — 앱 내 1:1 음성 통화 (빌드 22)

채팅방 헤더의 전화 버튼으로 1:1 채팅 상대에게 앱→앱 음성 통화를 건다. **새 네이티브 모듈 없이** 이미 있는 expo-audio 와 WebSocket 인프라를 재사용한다.

- **파일**
  - `src/domain/call.ts` — 순수 로직: `formatCallClock`(00:00 · 1:02:03) · `formatCallDuration`("2분 30초") · 신호 파서 `parseCallSignal` · 상태 전이 `reduceCallSession`(outgoing → connecting → active → ended / incoming → …) · `PcmChunkBuffer`(재생 조각 버퍼) · `streamBufferToPcm16`(AudioStream 버퍼 → 16kHz·16bit mono PCM) · `buildCallWavBytes`.
  - `src/call/callSignals.ts` — AppStore 실시간 WS 가 받은 `type:'call'` 메시지를 CallProvider 로 넘기는 얇은 발행/구독.
  - `src/call/CallProvider.tsx` — 통화 세션 상태머신 · 신호 API 호출 · 통화 오디오 WebSocket · 벨 45초/연결 15초 타임아웃 · 경과 시간 타이머.
  - `src/call/CallOverlay.tsx` — 통화 화면(발신자 이름 · 경과 시간 · 음소거 · 스피커/이어피스 · 빨간 통화 종료) + `CallAudioBridge`(마이크 `useAudioStream` · 재생 `createAudioPlaylist`).
  - `src/api/client.ts` — `apiCallState` · `apiCallSignal` · `apiCallWsEndpointBases` (`/api/call-ws`, 예비 `wss://laim-ws.km9008.workers.dev/api/call-ws`).
  - `src/app/_layout.tsx` — `<AppProvider><CallProvider><RootNavigator /><CallOverlay /></CallProvider></AppProvider>` (어느 화면에 있어도 수신 벨 오버레이).
  - `src/app/room/[roomId].tsx` — 헤더에 `call-outline` 통화 버튼 · 방에 들어오면 `syncRoomCall` 으로 놓친 벨 확인(WS 가 없으면 4초 폴링).
  - `src/store/AppStore.tsx` — 사용자 실시간 WS `onmessage` 에 `type === 'call' → publishCallSignal(data)` 한 줄 추가.
  - `patches/expo-audio+58.0.12.patch` — **네이티브 패치 1곳(2줄)**: `AudioStream.swift` 의 `start()` 가 AVAudioSession 을 `.record` 로 덮어쓰지 않고, 이미 `.playAndRecord`(setAudioModeAsync allowsRecording:true) 면 그대로 유지한다. 그래야 통화 때 마이크 녹음과 스피커 재생이 동시에 된다(전이중). Gemini Live 의 기존 반이중 동작은 세션이 `.playback` 일 때 그대로 `.record` 로 바뀌므로 영향 없다. 패치가 없는 빌드에서도 시작 직후 `setAudioModeAsync(allowsRecording:true)` 를 한 번 더 불러 보정한다.
- **흐름** — ① 채팅방 전화 버튼 → `POST /api/rooms/:roomId/call {action:'invite'}` → 상대: 실시간 WS `{type:'call', action:'invite'}` 수신 시 어느 화면에서든 수신 화면(거절/받기) / 앱이 꺼져 있으면 Expo 푸시(`data.type='call', roomId`) 탭 → `/room/[roomId]` → `syncRoomCall` 이 벨을 따라잡는다.
  ② 받기 → 양쪽이 `/api/ws-ticket`(1회용 60초) → `/api/call-ws?ticket=…&callId=…` WebSocket 연결 → 상대 소켓이 붙으면 `call-peers: 2` → 통화 시작.
  ③ 오디오 — 마이크 `AudioStream`(16kHz·int16·mono, 약 100ms=3200바이트 버퍼) → `streamBufferToPcm16` → 바이너리 WebSocket 프레임. 받은 PCM 은 `PcmChunkBuffer` 에 모아 첫 200ms · 이후 300ms 마다 44바이트 WAV 헤더를 붙여 캐시 폴더 임시 파일(`laim-call-N.wav`) → `createAudioPlaylist`(AVQueuePlayer)에 `add({uri})` 로 이어 붙여 끊김 없이 재생. 재생이 바닥나면(`didJustFinish`) 다음 조각에서 다시 `play()`, 24조각 넘게 이어졌으면 새 큐로 갈아탄다. 조각이 5개 넘게 밀리면 새 오디오를 버려 지연을 되돌린다(지터 버퍼 최대 1.5초).
  ④ 종료 — 빨간 버튼(또는 상대 소켓 끊김 `call-peer-left`) → `POST …/call {action:'end'}` → 서버가 통화 시간을 확정해 채팅에 **📞 통화 2분 30초** 카드. 거절은 **📞 통화 거절**, 45초 무응답·벨 중 취소는 **📞 부재중 통화** 카드.
- **타이밍 상수** — `CALL_RING_TIMEOUT_MS 45초` · `CALL_CONNECT_TIMEOUT_MS 15초` · `CALL_ENDED_DISMISS_MS 1.6초` · `CALL_JITTER_MAX_MS 1.5초` · `CALL_MAX_QUEUED_CHUNKS 5`.
- **스피커/이어피스** — 기본은 이어피스(`shouldRouteThroughEarpiece: true`). 스피커 버튼을 누르면 `setAudioModeAsync({ allowsRecording:true, playsInSilentMode:true, shouldPlayInBackground:true, interruptionMode:'doNotMix', shouldRouteThroughEarpiece:false })` 로 바꾼다. **음소거**는 마이크 스트림은 켜 둔 채 PCM 전송만 멈춘다.
- **서버(별도 저장소 laim-web)** — `functions/api/rooms/[roomId]/call.ts` · `functions/api/call-ws.ts` · `functions/_lib/calls.ts` · `migrations/0016_calls.sql` · `ws/src/index.js`(RoomHub `call:<callId>` 인스턴스가 두 소켓 사이 바이너리 중계).
- **테스트** — `node --experimental-strip-types --test tests/call.test.mjs` (18개 — 시간 표시 · 신호 파서 · 상태 전이 · PCM 버퍼 · PCM 변환 · WAV 헤더 · 신호 버스).
- **아직 안 한 것 / 한계** — ① 통화 녹음 저장(서버 조사상 앱 내 통화는 안내음 없이 조용히 녹음이 가능할 수 있음 — 로컬 저장 옵션은 다음 빌드) ② 앱이 백그라운드→포그라운드로 돌아오며 WS 가 끊겨 있던 동안 걸린 벨은 채팅방에 들어가야 따라잡는다(방 밖 전역 폴링은 없음) ③ 통화 중 전화 수신 등 AVAudioSession 인터럽션 처리 없음 ④ 통화 오디오 소켓은 끊기면 재연결하지 않고 통화를 종료한다 ⑤ 시뮬레이터에서는 마이크·스피커 확인 불가 — 실기기 확인 필요.

## 11. 2026-12-26 밤 — 걷으며 3D 스캔: 3D 서버 자동 켜기 · 이어하기 (빌드 22 OTA)

`도구 → 3D 스캔 → 걸으며 3D 스캔`(`WalkScanModal`)의 3D 복원 흐름을 대표님 원문 대로 이어 붙였다 — **"그냥 3D로 이렇게 하면은 바로 켜져서. 시간 되면은. 알아서 만들고. 그 다음에. 저장 딱 되면서 꺼지게 하자."**

- **흐름** — `[3D로 만들기]` → `POST https://laim.co.kr/api/splat/server/wake` (3D 서버가 꺼져 있으면 SaladCloud GPU 를 자동 start) → 앱이 `GET /api/splat/server` 을 4초마다 폴링하며 "3D 서버를 켜고 있어요 · 보통 4~7분 걸려요 · 지금 m:ss 지났어요 · 약 N분 남았어요" + 진행 막대(`splatWakeProgress`) → `state:'ready'`(게이트웨이 `/health` OK)가 되면 **다시 누르지 않아도 자동으로 업로드**(`POST /api/splat/jobs`) → 잡 상태 폴링 → 완성(`done`) 면 서버가 결과를 영구 보관한 뒤 GPU 를 끄고, 앱은 그대로 뷰어(`SplatViewerModal`)를 연다.
- **새 phase `waking`** — 기존 `confirm → uploading → processing → viewer/error` 앞에 붙었다. 12분(`SPLAT_WAKE_MAX_WAIT_SEC`)이 지나도 안 켜지면 오류로 안내(모은 프레임은 그대로 남아 [돌아가기] → [3D로 만들기] 재시도). 기동 중 · 변환 중 화면에 `잠시 닫기 (나중에 이어하기)` 버튼.
- **확인 화면** — 3D 서버 상태에 따라 안내 박스: "3D 서버가 꺼져 있어요. [3D로 만들기]를 누르면 자동으로 켜요 (보통 4~7분)." · 기동 중이면 "켜는 중이에요 — 누르면 준비되는 대로 이어서 올려요."
- **이어하기 (`src/utils/walkScanStorage.ts` · AsyncStorage `laim:walk:last:v1`)** — `stopWalk` 가 끝나면 모은 프레임 요약(주소 목록 · 장수 · 시간 · 거리 · 품질)을 기기에 저장한다(프레임 JPEG 은 원래 `캐시/laim-walk/walk-…/frames/` 에 남아 있다). 앱이 닫혔다 열리면(또는 화면을 닫고 다시 열면)
  - 진행 중이던 잡 ID 가 있으면 `processing` 으로 바로 이어서 폴링(완료 → 뷰어, 실패/404 → 프레임으로 다시 만들기),
  - 잡 ID 가 없으면 `confirm` 화면에 "지난번에 모은 프레임이에요" 안내와 함께 그 프레임으로 다시 [3D로 만들기].
  - 프레임 파일이 사라졌거나 2주(`WALK_SAVED_MAX_AGE_MS`)가 지난 저장은 건너뛴다. 뷰어를 닫거나 [다시 찍기] 를 누르면 저장을 지운다(다음에 열면 카메라부터).
- **도메인(`src/domain/walkScan.ts`) 추가** — `SPLAT_SERVER_URL` · `SPLAT_SERVER_WAKE_URL` · `parseSplatServerStatus` · `parseSplatJobsInfo` · `wakeElapsedSec` · `splatWakingTitle` · `splatWakingText` · `splatWakeProgress` · `splatWakeTimedOut` · `splatWakeTimeoutText` · `serializeWalkSavedScan` · `deserializeWalkSavedScan` · `walkSnapshotFromStop` · `splatErrorText` 에 `splat_waking` · `splat_power_unavailable` · `splat_wake_failed` · `parseSplatJobStatus` 에 `stored` · `storage` · `stopped`.
- **API(`src/utils/splatApi.ts`) 추가** — `fetchSplatJobsInfo` · `fetchSplatServer` · `wakeSplatServer`. `fetchSplatJob` 타임아웃 15초 → 60초(완료 응답은 서버가 결과 보관까지 끝내고 준다) · 서버 상태/기동 요청 25초.
- **네이티브 모듈 추가 없음** (`expo-file-system` · `@react-native-async-storage/async-storage` 기존 포함분만 사용) → **OTA 가능**. 서버 쪽은 `laim-web` `functions/api/splat/server/*` · `_lib/splatPower.ts` · `_lib/splatStore.ts` (README 3D 항목 참고).
- **테스트** — `node --experimental-strip-types --test tests/*.test.mjs` 290/290(새 `walkScan` 테스트 10개) · `tsc --noEmit` 0오류 · `npx expo export --platform ios` 성공(.hbc 5.7MB). 실기기 E2E(실제 GPU 켜기)는 배포 승인 뒤에 확인.

## 12. 2026-12-29 — 소셜 로그인 4종 (Apple · 카카오 · 네이버 · 구글, 네이티브 SDK)

- **네이티브 SDK**: `expo-apple-authentication@58.0.3` · `@react-native-seoul/kakao-login@7.2.0` · `@react-native-seoul/naver-login@6.0.0` · `@react-native-google-signin/google-signin@17.0.0`. 새 빌드(빌드 24)부터 동작하며, 웹(`laim.co.kr/app`)에는 소셜 버튼을 두지 않는다(웹은 휴대폰 번호 OTP 로그인만).
- **빌드 설정**: `oauth.config.js`(키) → `app.config.js` 가 config plugin(Info.plist URL scheme · `KAKAO_APP_KEY` · reversed client ID · entitlement `com.apple.developer.applesignin`)과 `expo.extra.oauth`(런타임 값)로 꽂는다. `app.json` 에 `ios.usesAppleSignIn: true`, `LSApplicationQueriesSchemes`(카카오) 추가. 키가 비면 그 공급자 플러그인은 꺼지고 버튼에 "준비 중" 배지가 붙는다 — 준비물: `notes/라임-소셜-로그인-준비물.md`.
- **흐름**: `src/auth/socialAuth.ts` 가 SDK 로 신원 증명(Apple identityToken + 첫 로그인 fullName · Google idToken · 카카오/네이버 accessToken)을 받아 `POST /api/auth/oauth/:provider` 로 보낸다. 서버가 검증해 이미 아는 계정이면 세션을 주고(`AppStore.startSocialLogin` → `enterLive`), 처음 보는 소셜이면 휴대폰 확인 티켓을 돌려준다(`AppStore.socialPending`) → `LoginSheet` 가 "활동명·휴대폰 번호 확인" 단계로 바뀌어 `verifyOtp(..., socialTicket)` 로 가입·연결을 마친다.
- **순수 규칙** `src/domain/socialAuth.ts` (`tests/socialAuth.test.mjs` 12개): 설정 파싱 · 공급자별 준비 여부 · 응답 해석 · 이름 힌트 · 오류 문구.
- **화면**: `src/components/SocialLoginButtons.tsx` — 같은 크기 2×2 타일(Apple 첫 자리 · 지침 4.8), 브랜드 색(카카오 노랑 · 네이버 초록 · 구글 흰색 · 애플 검정), 준비 중 배지. `src/app/index.tsx` 는 유리 카드 안에 소셜 타일 + "또는" + 휴대폰 번호 버튼, `LoginSheet.tsx` 는 시트 첫 단계에 같은 타일을 둔다.
- **개인정보처리방침**(`src/data/seed.ts` TERMS.privacy, `laim-web/privacy/index.html`): 소셜 로그인 수집 항목(계정 식별자 · 이메일 · 닉네임 · 프로필 사진)과 Apple·카카오·네이버·Google 항목 추가.

## 13. 2026-12-30 — 온디바이스 3D 스캔 M1: 앱 안 AR Quick Look + 원격 공유 링크 (빌드 25)

- **AR Quick Look (네이티브 · 빌드 25)** — `modules/laim-walk/ios/LaimWalkModule.swift` 에 `presentQuickLook(url)` 추가. `QLPreviewController` + `ARQuickLookPreviewItem(fileAt:)`로 RoomPlan USDZ(로컬 `file://…/laim-scans/<id>.usdz`)를 앱 안에서 띄운다. 파일 없음 · USDZ 아님 · AR 미지원 · 카메라 권한 거부(`AVCaptureDevice.authorizationStatus`) · 띄울 화면 없음은 `{ ok:false, reason }` 으로 돌려준다(크래시 없음). `LaimWalk.podspec` frameworks 에 `QuickLook` 추가.
  - JS: `modules/laim-walk/index.ts` — `isQuickLookAvailable()` · `presentQuickLook(url)`. 빌드 25 이전 바이너리에서는 `{ ok:false, reason:'unsupported' }` (크래시 없음).
  - 화면: `src/components/ScanTool.tsx` 결과 카드 · 저장 목록 '보내기' 패널의 **「AR로 보기」**. 누르기 전 `expo-camera` 로 카메라 권한을 확인하고 거부면 [설정 열기] · [공유 시트로 내보내기] 를 안내한다. 실패하면 기존 Share 시트 폴백.
- **원격 공유 링크** — 결과 카드 · 저장 목록 '보내기' 패널의 **「링크 공유 (현장 밖에서 보기)」** → 로그인 토큰으로 USDZ 를 768KB 조각으로 나눠 `POST https://laim.co.kr/api/scans/shares` → `/:token/chunk?seq=N` → `/:token/complete` → `https://laim.co.kr/s/<token>` 복사 · 공유 시트 · 열기 · 링크 끊기. 만든 링크는 `StoredScan.share` 에 저장되고(`scanStore.ts` `setScanShare` · `scanStorage.ts` `updateScanShareInStore`) 저장 목록에 `공유 중` 태그가 붙는다. 스캔을 삭제하면 원격 링크도 함께 끊는다(best effort).
  - 순수 함수 `src/domain/scanShare.ts` (조각 계산 · 라벨 정리 · 세션/마감 응답 해석 · 오류 문구) — `tests/scanShare.test.mjs` 11개.
  - 업로드 어댑터 `src/utils/scanShareApi.ts` — `expo-file-system` `FileHandle.readBytes` 로 조각씩만 읽고(전체를 메모리에 올리지 않음) 조각마다 2회 재시도, 중간 실패 시 만들던 세션을 지운다. 최대 60MB · 로그인 필요.
  - 웹 쪽(`laim-web`): `/api/scans/shares/*`(본인만) · 공개 `/s/:token` 페이지(`<a rel="ar">` Apple AR Quick Look) · `/s/:token/model.usdz`(D1 조각 스트림 · Range) · `migrations/0027_scan_shares.sql`.
- **검증**: `tsc --noEmit` 0오류 · `node --experimental-strip-types --test tests/*.test.mjs` **515/515** · `expo export --platform ios` 성공(6.6MB). Swift 컴파일은 이 환경(Linux)에서 검증 불가 — 빌드 25 에서 확인.

## 14. 2026-12-30 — 1:1 문의하기 (마이 → 문의 작성 · 내 문의 내역 · 답변 확인, JS/OTA)

- **화면** `src/app/inquiry.tsx` (`/inquiry`) — 헤더 · 탭 두 개(`문의하기` / `내 문의 내역`).
  - 문의하기: 유형 칩 4종(계정/로그인 · 공고/지원 · 오류/버그 · 제안/기타) · 제목(2~100자) · 내용(2~2000자) · 연락처 메모(선택, 200자) → **문의 보내기** → `POST /api/inquiries`. 보내면 내 문의 내역 탭으로 이동.
  - 내 문의 내역: `GET /api/inquiries/mine` — 답변 대기 / 답변 완료 / 종료 배지 · 운영팀 답변 카드(`adminReply`, `repliedAt`) · 답변 도착 배너.
  - 로그인 전(체험 모드)에는 로그인 안내 카드 + [로그인 · 가입하기] (`LoginSheet`).
- **마이 메뉴**: `MyPanel.tsx` — '안전 · 신고 센터' 아래 **`1:1 문의하기`**.
- **API 클라이언트**: `src/api/client.ts` `apiCreateInquiry` · `apiMyInquiries` · 순수 함수 `src/domain/inquiry.ts` (`tests/inquiry.test.mjs` 8개).
- **푸시 딥링크**: `pushLinks.ts` — `{ type: 'inquiry' }` → `/inquiry`.
- 네이티브 모듈 추가 없음 → **무료 OTA** 가능.
- **검증**: `tsc --noEmit` 0오류 · `node --experimental-strip-types --test tests/*.test.mjs` **524/524**.
