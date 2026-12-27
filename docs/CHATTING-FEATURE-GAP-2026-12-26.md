# 💬 라임 채팅 기능 격차 분석 — 카카오톡 · 당근마켓 벤치마크

- 작성: 2026-12-26 (조사 전용 — 코드 수정·빌드·배포·과금 없음)
- 목적: **빌드 22(iOS 유료 네이티브 빌드 1회)에 실제로 넣을 것**을 고르기 위한 자료. 카카오톡·당근마켓 채팅 기능을 빠짐없이 정리하고, 우리 앱 **라임(LAIM)** 채팅의 현재 구현과 격차, 채팅 AI 활용안을 함께 정리했다.
- 대표님 지시(2026-12-26 21:10 통화): "카카오톡이나 당근마켓은 들어가 있는 기능 다 분석해 봐." / "빌드에 집어넣을 거." / "그리고 AI를 좀 잘 활용하려면."
- 조사 기준 코드:
  - `laim-app` `origin/main` `7cc804b`(= 작업 브랜치 worktree `worktrees/wt-build22-walk`, `build22-walk-lens`). 채팅 관련 파일(`chats.tsx`·`room/[roomId].tsx`·`AppStore.tsx`·`utils/push.ts`·`PostActionSheet.tsx`·`api/client.ts`·`app.json`·`package.json`)은 `projects/laim-app` main과 **바이트 동일**임을 확인.
  - `laim-web` HEAD `faedcf7` (Cloudflare Pages Functions `/api/*` + D1 `laim-db` + Durable Object Worker `laim-ws`).
  - `laim.co.kr`의 정적 웹(`index.html`) 채팅 화면은 **시드 데이터 데모**(서버 `/api/rooms*` 호출 없음) — 실사용 채팅은 **네이티브 앱에만** 있다.

---

## 0. 한눈에 (결론 요약)

1. 라임 채팅은 이미 **1:1 방 · 텍스트 · WebSocket 실시간 · 읽음 표시 · 작업 확정/완료/후기/취소 카드(서버) · 신고·차단 버튼 · Expo 푸시 발송 코드 · 방별 안읽음**까지 있다.
2. 빠진 핵심:
   - **푸시를 눌러도 해당 채팅방으로 안 열림** (알림 응답 리스너 없음) · **앱 아이콘 배지 없음** · 방별 알림 끄기 없음
   - **사진/동영상/음성/파일 없음**(텍스트 전용, 서버 스키마에 미디어 컬럼 없음) · 답장(인용)·공지 고정·검색 없음
   - **차단이 실제로 작동하지 않음**(앱은 로컬 목록만, 서버 `user_blocks`는 커뮤니티 글 목록 필터에만 사용)
   - **채팅·커뮤니티 글 신고가 실서버에서 400으로 막히는 버그** (앱 사유 문구 ≠ 서버 허용 문구)
   - 그룹(단톡방)·오픈채팅 없음 — 채팅방은 `지원(application)` 단위 1:1만 존재
   - AI 기능 0개 (답장 추천은 규칙 기반 문구 4개뿐)
3. **빌드 22에 넣을 네이티브: 필수 3 + 선택 2** (§1)
   - **필수 ①** 푸시 마감 세트 — APNs 자격증명(EAS) 확인·등록 + `expo-notifications` 플러그인 네이티브 설정 + `Info.plist` `UIBackgroundModes: remote-notification`
   - **필수 ②** 음성 인식 — `expo-speech-recognition` + `NSSpeechRecognitionUsageDescription` ("말로 쓰는" 채팅·AI 음성 입력)
   - **필수 ③** Universal Links — `applinks:laim.co.kr`(Associated Domains) + AASA (카톡 공유 링크 → 앱 공고/채팅방 직행)
   - (선택 ④) Live Activity — `NSSupportsLiveActivities`, 작업 확정 약속 잠금화면 카운트다운
   - (선택 ⑤) 연락처 초대 — `expo-contacts` + `NSContactsUsageDescription` (단톡방을 붙일 때만)
4. **빌드 22에 넣지 않아도 되는 것**(이미 빌드 20·21 바이너리에 모듈이 들어 있음 → **OTA로 가능**): 알림 탭 딥링크, 앱 배지, 햅틱, 사진 촬영·첨부, 음성메시지 녹음(포그라운드), 캘린더 저장, 로컬 알림(약속 30분 전), 방별 음소거, 답장·공지·검색 UI, AI 요약·답장 추천·번역·사기 경고, Gemini Live 음성 비서 연동. (§1-2)
5. **AI**: 카톡은 '대화 요약'·'카나나 인 카카오톡'·'하츠(카나나 스페이스)'로 요약·답장·음성 비서를 이미 서비스 중이고, 당근은 AI 글쓰기·가격 찾기·**사기 패턴 감지 AI 에이전트**·**당근이(AI 에이전트, 베타)**·알바 AI·**말로 쓰기**까지 붙였다. 라임에는 이미 `GEMINI_API_KEY`(Live·Vision)와 Workers AI(whisper·llama) 인프라가 있어 **요약/답장 추천/사기 경고/음성 받아쓰기/사진 분석/번역/견적 초안**을 서버+OTA만으로 붙일 수 있다. (§6)

---

## 1. 빌드 22에 넣을 네이티브 항목 (권장 우선순위 — 맨 앞)

### 1-1. 빌드 22에 꼭 넣을 것 3~5개

| 순위 | 항목 | 왜 지금 (효과) | 바꾸는 곳 (파일/설정) | 종류 | 리스크 · 비고 |
|---|---|---|---|---|---|
| **필수 1** | **푸시 마감 세트** — APNs 자격증명 + `expo-notifications` 네이티브 설정 + `UIBackgroundModes: remote-notification` | 푸시 코드는 다 있지만(발송·토큰 등록) 알림이 실제로 잠금화면에 오려면 EAS에 **APNs 인증 키(.p8)**가 있어야 함. 플러그인 옵션·백그라운드 모드는 Info.plist/entitlement에 새겨지는 값이라 **이번 빌드에서만** 넣을 수 있음 | ① EAS 자격증명: `npx eas-cli credentials -p ios`에서 Push Key 등록·확인 ② `app.json` `"expo-notifications"`을 문자열 → 옵션 객체(icon·color·defaultChannel) ③ `ios.infoPlist.UIBackgroundModes: ["remote-notification"]` | **B(빌드)** + EAS 자격증명(빌드 아님) | ①의 등록 여부는 **미확인**(이 조사에서 EAS 계정 확인 안 함). 이미 Push Notifications capability는 빌드 17/18에서 프로파일 갱신 완료(빌드 15 `aps-environment` 실패 원인 해소). `remote-notification`은 표시 알림에는 불필요·무음 푸시로 배지/안읽음 동기화용 — 심사 리스크 낮음 |
| **필수 2** | **음성 인식 "말로 쓰기"** — `expo-speech-recognition` + `NSSpeechRecognitionUsageDescription`(한국어) | 당근 '말로 쓰기'(2026, 음성 후기), 카톡 '하츠'(음성으로 메시지 작성·전송). 인테리어 현장은 장갑·분진·소음으로 타이핑이 어렵고, 시니어 반장님 비중이 큼. 음성 **메시지**(녹음)는 OTA로 되지만, **말이 바로 텍스트로 들어가는 입력**은 iOS Speech 프레임워크라 네이티브 | `package.json`에 모듈 추가 → config plugin이 Info.plist에 `NSSpeechRecognitionUsageDescription` 추가(마이크 문구 `NSMicrophoneUsageDescription`은 이미 있음) ② 앱 UI: 채팅 입력바 마이크 버튼 + 받아쓰기 미리보기(편집 가능) | **B(빌드)** (앱 UI는 OTA) | 새 네이티브 모듈 1개. 실기기 ko-KR 온디바이스 인식 확인 필요. 권한 거부 시 키보드 받아쓰기 안내 폴백. 기존 `expo-audio`(빌드 20 포함)와 Gemini Live 스택 재사용 가능 |
| **필수 3** | **Universal Links** — `ios.associatedDomains: ["applinks:laim.co.kr"]` + 서버 `/.well-known/apple-app-site-association` | 현장 일자리 유입의 대부분은 **카카오톡 공유**. 지금 공유 링크는 웹(`laim.co.kr`)으로 열리는데 웹은 정적 데모라 채팅·지원이 안 됨. 링크를 누르면 **앱 공고 상세/채팅방으로 바로** 들어가게 해야 카톡 → 앱 전환과 재방문이 산다 | `app.json` `ios.associatedDomains`(+ 필요 시 `expo-router` https 라우팅) · `laim-web`에 AASA 파일(Team ID·bundle `kr.co.laim.app`) · 공유 링크에 `/job/<id>`, `/room/<roomId>` 경로 | **B(빌드)** + **C(서버 파일)** | Associated Domains entitlement는 네이티브. 커스텀 스킴 `laim://`은 이미 있어서 **푸시 탭 딥링크는 OTA**로 가능(별개) |
| (선택 4) | **Live Activity** — `NSSupportsLiveActivities` + ActivityKit 위젯 타깃 | 작업 확정 카드(날짜·시간·장소·조건)를 잠금화면/다이나믹 아일랜드에 카운트다운 + `도착 보고` 버튼 딥링크. 당근 '약속 잡기', 배달앱 UX | Expo 관리형에 위젯 확장 타깃을 붙이는 config plugin 필요 + `NSSupportsLiveActivities` | **B(빌드)** | **위험**: 위젯 타깃 플러그인 성숙도 편차 → 유료 빌드 1회를 쓰는 입장에서 검증 부담 큼. 여유 없으면 빌드 23 이후 권장 |
| (선택 5) | **연락처 초대** — `expo-contacts` + `NSContactsUsageDescription` | 단톡방(현장 그룹 채팅)에 동료 반장·업체를 주소록에서 초대 | 모듈 + 권한 문구 + 초대 UI | **B(빌드)** + C | **지금은 효용 없음** — 채팅방이 지원 단위 1:1뿐. 단톡방을 다음 릴리스에 붙일 때 함께 |

#### 지금 빌드 22에 함께 들어가야 한다고 알려진 "빌드 22 브랜치"와의 관계
- 같은 브랜치(`build22-walk-lens` `7cc804b`)에 **걸으며 3D 스캔 초광각(0.5×)·수동 줌·LiDAR 메시**가 이미 준비돼 있음(병렬 작업 `📐 빌드 22 초광각·수동 줌 카메라 준비`).
- **백그라운드 오디오 녹음**(`expo-audio` `enableBackgroundRecording`)은 별도 병렬 작업이 검토 중 — 채팅 음성메시지·매핑 Live 통화와 겹치므로 **결론을 합쳐서 한 번에** 빌드할 것.
- 위 §1-1의 B 항목은 모두 `app.json`·플러그인·`modules/` 추가라 서로 충돌하지 않음. 단, **빌드 직전 `expo config --type introspect`로 Info.plist 합쳐진 값**(권한 문구·UIBackgroundModes·associatedDomains)과 `tsc --noEmit`을 확인할 것.

### 1-2. "네이티브인 줄 알았는데 이미 OTA로 되는 것" (빌드 22에 넣을 필요 없음)

빌드 20(`ad78c76`)에 네이티브 12종·권한이 이미 들어갔고, 빌드 21(`ff67e97`)·22 브랜치에 이어짐. 아래는 **바이너리 재빌드 없이(무료 OTA/서버)** 된다.

| 항목 | 이미 바이너리에 있는 것 (근거) | 어디서 할 일 |
|---|---|---|
| 알림 누르면 해당 채팅방 열기 | `expo-notifications` 빌드 20+ 포함. **지금 코드에 응답 리스너가 없어서** 누르면 앱 첫 화면만 열림 | **A(OTA)** — `Notifications.addNotificationResponseReceivedListener` + 앱 종료 후 실행 대비 `getLastNotificationResponseAsync` → `router.push('/room/'+roomId)` (data.type `chat`/`confirm`/`complete`/`review`/`cancel` 모두 `roomId` 포함해 서버가 이미 보냄) |
| 앱 아이콘 배지 숫자 | `expo-notifications` 포함. 현재 `shouldSetBadge:false`(`src/utils/push.ts:20`), `setBadgeCountAsync` 호출 없음(탭 안 배지는 `TabBar.tsx:91`의 `unreadTotal`) | **A + C** — 앱: `setBadgeCountAsync(unreadTotal)` / 서버: Expo 푸시 payload에 `badge` |
| 햅틱 | `expo-haptics` 빌드 20 포함(채팅방 확정·후기 성공 햅틱 이미 사용) | **A(OTA)** |
| 사진 촬영·보관함 첨부 | `expo-camera`·`expo-image-picker`·`expo-media-library` + `NSCameraUsageDescription`·`NSPhotoLibraryUsageDescription` 이미 있음(`src/utils/photoPicker.ts`에 카메라/보관함 선택 시트 구현됨) | **C + A** — 서버에 메시지 미디어(업로드/URL) 필드 추가 + 앱 입력바 `+` 버튼 |
| 음성 메시지 녹음(포그라운드) | `expo-audio` 빌드 20 포함, 마이크 문구 있음 | **C + A** — 서버 미디어 필드 + 앱 녹음 UI. (백그라운드 녹음만 B, 별도 작업) |
| 약속 30분 전 리마인더 같은 로컬 알림 | `expo-notifications` `scheduleNotificationAsync` | **A(OTA)** |
| 약속을 폰 캘린더에 추가 | `expo-calendar` 빌드 20 포함 + 권한 문구 있음 | **A(OTA)** |
| 방별 알림 끄기·알림 ON/OFF | — | **C + A** |
| 답장(인용)·공지 고정·검색 | — | **C + A** |
| AI 요약·답장 추천·번역·사기 감지 | 서버 AI 호출 | **C + A** |
| Gemini Live 음성 비서 (채팅방 안 "라임 AI") | Live 토큰 API(`/api/mapping/live-token`) + `expo-audio` + WebSocket 클라이언트(`GeminiLiveCoachModal`·`geminiLive.ts`) 이미 있음 | **C + A** — 채팅방에서 Live 코치 모달 재사용 |

### 1-3. 빌드 22에 넣지 말 것 (지금은 비용 대비 낮음)

- **Notification Service Extension**(푸시에 발신자 아바타 삽입·스레드 그룹화): 확장 타깃·인증서·Expo 관리형 제약 → 부담 대비 낮음.
- **커스텀 알림음**: 기본음으로 충분. 사운드 번들은 네이티브 추가.
- **CallKit / PushKit**(당근전화·보이스톡류): 통화 기능 자체가 없음.
- **백그라운드 WebSocket 유지**: iOS 정책상 불가. 푸시로 대체가 정답.
- **`UIBackgroundModes: audio`(백그라운드 오디오)**: 채팅과 무관 — 별도 병렬 작업에서 판단.

---

## 2. 카카오톡 채팅 기능 분류표

> 확인 표시: **공식** = 카카오 고객센터·공식 안내/보도, **정리글** = 고객센터를 정리한 2차 자료(공식 재확인 필요), **미확인** = 이번 조사에서 공식 근거 못 찾음.

| 분류 | 기능 | 내용 | 확인 |
|---|---|---|---|
| 방 종류 | 1:1 채팅 | 기본 대화방 | 공식 |
| | 그룹(단톡방) | 3인 이상, 초대·방 이름 변경, 조용히 나가기·초대 거부 | 공식(정리글) |
| | 오픈채팅 | 익명·프로필 기반 공개 방 | 정리글 |
| | 비밀채팅 | 종단간 암호화, 기기에만 저장, 사진·동영상만, 공지·투표 없음 | 정리글 |
| | 팀채팅 | 방장·부방장, 톡클라우드 구독자 개설 | 정리글 |
| | 채팅방 서랍 | 방에서 오간 사진·동영상·파일·링크 모아보기 | 정리글(나무위키) |
| 메시지 종류 | 텍스트 | | 공식 |
| | 사진·동영상 | 앨범·카메라로 바로 찍어 보내기 | 정리글(나무위키) |
| | 파일 | 파일 전송·공유(일부 형식 제외) | 정리글(나무위키) |
| | 음성메시지 | 직접 녹음해 보내기 | 정리글(나무위키·영상) |
| | 이모티콘 | 카카오 이모티콘, 더블탭 전송 | 정리글 |
| | 반응(이모지) | 말풍선에 하트·엄지척 등 | 정리글 |
| | 위치 공유 | — | **미확인** (공식 도움말 근거 미확보) |
| | 연락처·송금 | 카카오페이 송금 / 선물하기 연동(하츠가 송금까지) | 정리글·보도 |
| 대화 편의 | 답장(인용) | 메시지 길게 눌러 답장, 밀어서 바로 답장, 원본으로 점프 | 정리글 |
| | 공지하기(고정) | 메시지를 공지로 등록, 상단 고정, 26.10부터 최대 10개, 목록·내리기 | 공식(정리글) |
| | 읽음(안 읽은 수) | 내 말풍선 옆 숫자 = 안 읽은 인원(1:1은 1) | 정리글(나무위키) |
| | 입력 중 표시 | 설정 > 채팅 > "메시지 입력 중 상태 보기" (PC 25.4 실험실) | 공식(정리글) |
| | 투표 | 텍스트·날짜·사진, 익명·복수·항목 추가·자동 마감(3시간~7일) | 공식(정리글) |
| | 일정(톡캘린더) | 채팅방 멤버 일정 초대, 참석 여부 | 정리글 |
| | 톡보드(옛 톡게시판) | 방 공지·글 정리, 26.10 개편 | 공식(정리글) |
| | 검색 | 채팅 목록 전체 검색(메시지·파일) | 정리글 |
| | 채팅방 폴더·정렬 | 안읽음·즐겨찾기 정렬, 폴더 분류 | 정리글 |
| | 채팅방 잠금 | 비밀번호·생체 인증 | 정리글 |
| | 예약 메시지 | 시간 지정 전송(1분 전까지 수정) | 정리글 |
| | 메시지 수정·삭제 | 24시간 내 수정("수정됨"), 모두에게서 삭제 | 정리글 |
| 알림 | 푸시·알림음·배지 | | 공식 |
| | 방별 알림 끄기·조용한 채팅방 | 알림만 끄고 보관함으로, 채널 채팅방 알림 끄기 | 공식 |
| | 방해금지 | 설정 > 알림 | 정리글 |
| | 새 그룹 채팅방 알림 끄기 | | 정리글 |
| 안전 | 신고·차단 | 방·사용자 신고, 친구 차단(별도 경로) | 정리글 |
| | 안심번호·신고번호 | — | **미확인** |
| 나가기 | 채팅방 나가기·조용히 나가기·초대 거부 | 나가면 백업 안 한 대화 삭제 | 공식(정리글) |
| 백업 | 대화 백업/복원 | 기기 변경용 수동 백업(미디어 제외, 14일) | 공식 FAQ·정리글 |
| | 톡클라우드(옛 톡서랍) | 유료 클라우드 자동 백업·동기화, 종단간 암호화 | 정리글 |
| 계정 | 프로필 | 프로필 사진·이름·상태메시지 | 공식 |
| AI | **대화 요약** | 채팅방 안 '대화 요약' 버튼(카톡 26.6.0+) — 쌓인 메시지 핵심 정리 | 보도(정리글) |
| | **카나나 인 카카오톡** | 대화 맥락 분석 '선톡'(일정·장소 추천), 온디바이스 AI | 보도 |
| | **하츠(카나나 스페이스)** | 2026-12-29 CBT 예정. 두 손가락 스와이프로 소환: 안 읽은 메시지 요약, 메시지 작성·전송, 친구/대화 검색, 일정, 선물 추천, 송금, 알림 설정 변경. 되돌리기 어려운 작업은 사용자 확인 필수, 분석 대화는 처리 후 삭제 | 보도 |
| | 톡톡박사 / 챗GPT 포 카카오 | 공공·생활 연계(기차표·증명서), ChatGPT Q&A·글쓰기 | 보도 |

---

## 3. 당근마켓(당근) 채팅 기능 분류표

| 분류 | 기능 | 내용 | 확인 |
|---|---|---|---|
| 방 종류 | 1:1 거래 채팅 | 게시글 [채팅하기] → 첫 메시지 보내면 방 열림, 대화 후 [대화중인 채팅] | 고객센터 정리글 |
| | 모임 단체 채팅방 | 모임 전체방, 방별 알림 소리·진동 끄기 | 고객센터 정리글 |
| | 비즈프로필(가게) 채팅 | 가게 문의 | 공식 서비스 소개 |
| | 당근알바·부동산 등 | 서비스별 채팅 | 보도·정리글 |
| 거래 흐름 | 거래 상태 카드 | 판매중 / 예약중 / 거래완료 (약속 잡으면 자동 예약중) | 정리글 |
| | **약속 잡기** | 날짜·시간·장소 알림, **약속 30분 전 알림**(나에게만), 약속 시간 기준 ±1시간 통화 가능, 약속 불이행 비매너 평가 | 고객센터 정리글 |
| | 거래 희망 장소 공유 | 약속 장소 공유 | 보도(10주년) |
| | **당근전화(050 안심번호)** | 개인 번호 없이 통화, 약속 시각 기준 1시간 전후(최대 2시간) | 언론(2021) |
| | 후기·매너온도 | 거래 후 후기·평가 → 매너온도 반영(3~7일 뒤), 비매너 평가 | 고객센터 정리글 |
| | 당근페이·안심결제·바로구매 | 안심결제(구매확정 후 정산), 안심보상, 바로구매 | 보도·정리글 |
| 메시지 | 텍스트 | | 정리글 |
| | 사진·카메라 | | 정리글 |
| | 이모티콘 | 당근 이모티콘 | 정리글 |
| | 자주 쓰는 문구 | 상용구 저장 | 정리글 |
| | 음성메시지·파일 | — | **미확인** |
| | 읽음 | '전송됨' → '읽음' 표시 | 정리글(블로그·지식iN) |
| | 입력 중 표시 | — | **미확인** |
| 알림 | 알림 및 소리 | 채팅·키워드·중고거래·동네생활·모임·혜택 등 항목별 ON/OFF | 고객센터 정리글 |
| | 방해금지 시간 | 시작·종료 시간 설정 | 고객센터 정리글 |
| | 방별 알림 끄기 | 모임 전체방 소리·진동만 끄기 | 고객센터 정리글 |
| 안전 | 차단 | 차단 상대는 채팅 발신·내 글 열람 불가, 상대 글 홈에서 숨김. **최근 거래 상대는 일정 기간 차단 불가** | 고객센터 정리글 |
| | 글 보지 않기 | 게시글만 숨김 | 고객센터 정리글 |
| | 신고 | 프로필·채팅방 우상단 점 3개 > 신고하기 | 고객센터 정리글 |
| | **사기 방지 AI** | 사기 이력 계좌·전화번호 채팅 공유 시 자동 삭제(+우회 입력 차단) + 경고, 선입금 요구 자동 경고, 피싱 URL 차단, 게시글·채팅·동네인증·기기 정보 종합 분석 AI 에이전트 → 모니터링 인력 확인 | 공식 보도자료(2025-09-08) |
| | 계정 대여 경고 | 새 기기 로그인 시 문자·알림톡·이메일 경고 | 공식 보도자료 |
| 나가기 | 채팅방 나가기/삭제 | 나간 방 대화 복구 불가, 1년 이내 상대는 챗봇으로 재연결 요청 | 고객센터 정리글 |
| 기타 | PC 채팅(베타) | QR 인증으로 기존 방 이어 쓰기(글쓰기·동네인증은 앱만) | 정리글 |
| | "소중한 사람"(신뢰) | — | **미확인** (공식 근거 못 찾음) |
| AI | **AI 글쓰기** | 사진 올리면 제목·카테고리·상태·설명 자동 작성(2025-05) | 공식 보도자료 |
| | **내 물건 가격 찾기** | 사진 찍으면 품목 분석·예상 판매가 제안(2025-07) | 공식 보도자료 |
| | 여러 물건 글쓰기 | 사진 최대 30장 → 품목별 글 자동 생성(2025-10) | 공식 보도자료 |
| | 알바 AI | 구직자 자기소개 질문·완성, 구인자 공고 작성 도움, LLM 정책 위반 모니터링 | 보도(2026-06) |
| | **'말로 쓰기'** | AI가 질문 → 음성 답변 → 텍스트 후기 완성(동네 가게 후기), 베타 재이용률 43% | 보도(2026-06) |
| | **당근이(AI 에이전트)** | 2026-12 베타. 인사·날씨, 판매글·가격 제안(확인 후 등록), 구매자 메시지 추천·발송, 맞춤 매물·알바·부동산·커뮤니티 탐색, 주문·페이 혜택 안내 — HITL(사람 확인) 구조 | 보도(2026-12-03) |

---

## 4. 라임(LAIM) 채팅 현재 구현 — 코드 근거

표시: ▣ 있음 · ◐ 부분 · ▢ 없음. 경로는 `laim-app/src/...`(앱), `laim-web/functions/...`(서버) 기준.

| 기능 | 상태 | 코드 근거 |
|---|---|---|
| 1:1 방 | ▣ | `rooms`가 `application_id UNIQUE`(`laim-web/migrations/0001_init.sql:88-92`) → 지원 1건당 방 1개, 발주자·지원자 2인. 방 생성 `functions/api/jobs/[id]/apply.ts:52` |
| 그룹·오픈채팅 | ▢ | 위 스키마상 2인 전용. `contractor_id`/`applicant_id` 컬럼뿐 |
| 텍스트 메시지 | ▣ | `POST /api/rooms/:roomId/messages` 1~500자(`functions/api/rooms/[roomId]/messages.ts:30`, 500자 제한 앱 `room/[roomId].tsx:346` `maxLength={500}`) |
| 사진·동영상·파일·음성·이모티콘 | ▢ | `messages.kind CHECK IN ('text','system','confirm','review')`, 미디어 컬럼 없음(`migrations/0001_init.sql:104-113`). 앱 입력바는 텍스트 `TextInput`+전송 버튼뿐(`room/[roomId].tsx:337-360`) |
| 답장(인용) | ▢ | `ChatMessage`에 인용 필드 없음(`src/domain/types.ts:238`) |
| 읽음 표시 | ▣ | `room_reads.last_read_at`(`0001:130`), `POST /api/rooms/:roomId/read` → 상대에게 `read` 이벤트 푸시(`read.ts`). 앱: 내 마지막 텍스트 옆 `전송 중→전송됨→읽음`(`room/[roomId].tsx:165-168, 503-520`) |
| 입력 중 표시 | ▢ | 검색해도 없음(서버 `RoomHub`는 ping/pong만 처리 `ws/src/index.js:143-160`) |
| 실시간 WebSocket | ▣ | Durable Object `RoomHub` 사용자별 1개(`ws/src/index.js`), 60초 1회용 티켓(`api/ws-ticket.ts`), `wss://laim.co.kr/api/ws`(`api/ws.ts`). 앱 `AppStore.tsx:860-1077`: 25초 ping, 지수 백오프 재연결, 포그라운드 복귀 시 재연결·동기화. 끊기면 채팅방 4초·목록 8초 폴링 폴백(`room/[roomId].tsx:148-156`, `chats.tsx:41-50`) |
| 푸시 발송(서버) | ▣ | Expo Push API `sendPushToUser`(`functions/_lib/push.ts`), `push_tokens` D1(`migrations/0011`), 토큰 등록 `POST/DELETE /api/push/register`. 메시지·확정·완료·취소·지원 시 발송(`messages.ts:67`, `confirm.ts`, `complete.ts`, `cancel.ts`, `apply.ts`) |
| 푸시 수신(앱) | ◐ | `expo-notifications`(빌드 20+ 포함), `src/utils/push.ts` 로그인 시 권한·Expo 토큰 등록, 포그라운드 핸들러 배너·사운드 ON. **알림 응답(탭) 리스너 없음** — `addNotificationResponseReceivedListener`/`getLastNotificationResponseAsync` 미사용 → 누르면 앱만 열림 |
| 앱 아이콘 배지 | ▢ | `shouldSetBadge:false`(`utils/push.ts:20`), `setBadgeCountAsync` 없음. 화면 안 탭 배지만 `TabBar.tsx:91`(`unreadTotal`) |
| 알림 화면 | ▣ | `notifications.tsx` — `notices` D1(`0001:151`) + 탭하면 읽음 처리만(방 이동 없음) |
| 방별 알림 끄기 | ▢ | 해당 없음. 알림 설정 시트(`AlertSheet.tsx`)는 **공고 키워드·공정·반경 알림 기준용** |
| 공지·고정 | ▢ | 공지 개념 없음. 방 상단 공고 배너(`room/[roomId].tsx:262-285`)가 유사 역할 |
| 검색 | ▢ | 채팅 목록·방 내 검색 없음 |
| 나가기·삭제·수정 | ▢ | 없음(작업완료·취소 방은 읽기 전용 `messages.ts:23-26`) |
| 신고 | ◐ | UI `PostActionSheet.tsx`(채팅방 상단 `…` → 시트). 서버 `POST /api/reports`(`functions/api/reports/index.ts`, 증거 사진 `evidenceUrl` 필드 있음). **버그 2건**: ① 앱 사유 `욕설·비방·허위 정보·부적절한 사진·스팸·광고·기타`(`PostActionSheet.tsx:20`) vs 서버 허용 `임금체불·노쇼·비매너·허위공고·기타`(`reports/index.ts:6`, `vEnum` `http.ts:132`) → 실서버에서 **400** ② 증거 사진 첨부 UI 없음 |
| 차단 | ▢(사실상 미작동) | `AppStore.tsx:2187` `blockUser`는 앱 로컬 상태만 바꾸고 **`/api/blocks`를 호출하지 않음**. 서버 `user_blocks`는 커뮤니티 글 목록 필터에만 사용(`functions/api/community/index.ts:70`) → 채팅 차단·메시지 차단 없음 |
| 작업 확정/완료/후기 카드 | ▣ | 확정 `confirm.ts`(날짜·시간·장소·조건 + 공고 마감), 완료 `complete.ts`(양쪽 신뢰도 +1.0°), 후기 `review.ts`(태그 1~5 + 메모, 신뢰도 반영), 시스템 메시지. 앱 시트 `RoomConfirmSheet`·`ReviewSheet`(`room/[roomId].tsx:568-757`) |
| 취소·노쇼 | ◐ | 서버 `POST /api/rooms/:roomId/cancel`(`cancel.ts`, 노쇼 시 신고 자동 접수) 있음. **앱 화면·API 클라이언트 미연결** |
| 빠른 문구 | ◐(규칙) | `src/domain/replies.ts` 규칙 기반 4개(`주소|일정|급여|자재|?` 패턴) + `[현장 도착]`/`[완료 보고]` 칩(`room/[roomId].tsx:306-326`, 자동 문구 2개) |
| 일정(약속) | ◐ | 확정 카드에 날짜·시간 텍스트만. 캘린더 저장·리마인더 알림 없음 |
| 위치 공유·안심번호 통화 | ▢ | 주소는 텍스트 입력(`room/[roomId].tsx:637`) |
| 미디어 백업·오프라인 | ▢ | 서버 D1에 영구 저장(기기 백업 불필요). `expo-sqlite` 있으나 채팅 미사용 |
| 신뢰도·등급 표시 | ▣ | 채팅 목록·헤더에 `LevelBadge`·온도(`chats.tsx:83-84`, `room/[roomId].tsx:218-219`) + 단골 별표 토글 |
| AI | ▢ | 서버·앱 어디에도 채팅 AI 없음. `replies.ts` 주석에 "서버를 붙일 때 AI 추천으로 바꿀 수 있다" |

---

## 5. 격차 종합표 (카톡 · 당근 · 라임 · 어디서 · 추천)

분류: **A** = OTA(JS만, 재빌드 없음) · **B** = 빌드 22 네이티브 필요 · **C** = 서버/웹(D1·Workers·Pages) 작업. 우선순위 P0(빌드 22와 함께 즉시) → P3.

| 기능 | 카톡 | 당근 | 라임 | 할 곳 | 우선 |
|---|---|---|---|---|---|
| 푸시 자격증명·플러그인·백그라운드 무음 푸시 | (기본) | (기본) | ◐ 자격증명 미확인 | **B + EAS** | **P0** |
| 푸시 탭 → 해당 채팅방 열기 | ▣ | ▣ | ▢ | **A** | **P0** |
| 앱 아이콘 배지(안읽음) | ▣ | ▣ | ▢ | **A + C** | **P0** |
| 채팅 신고 400 버그(사유 문구 통일) | ▣ | ▣ | ◐ 버그 | **A + C** | **P0** |
| 차단 실제 적용(채팅 차단·메시지 차단) | ▣ | ▣ | ▢ | **A + C** | **P0** |
| 사진·카메라 첨부 | ▣ | ▣ | ▢ | **C + A** | P1 |
| 방별 알림 끄기·알림 종류 ON/OFF | ▣ | ▣ | ▢ | **C + A** | P1 |
| AI 대화 요약(작업 정리 카드) | ▣ 대화 요약 | ◐(당근이) | ▢ | **C + A** | P1 |
| 맥락형 답장 추천(AI) | ▣(하츠) | ▣(메시지 추천) | ◐ 규칙 4개 | **C + A** | P1 |
| 사기·위험 메시지 경고(연락처·계좌·외부링크·선입금) | ◐ | ▣ AI 에이전트 | ▢ | **C + A** | P1 |
| 답장(인용) | ▣ | ▢(미확인) | ▢ | **C + A** | P2 |
| 공지·고정(확정 카드 상단 고정) | ▣ | ▣ 거래 상태 카드 | ▢ | **C + A** | P2 |
| 음성 메시지 녹음 | ▣ | 미확인 | ▢ | **C + A** | P2 |
| 음성 인식 "말로 쓰기" | ▣(하츠) | ▣ 말로 쓰기 | ▢ | **B + A + C** | P1(네이티브) |
| 약속 리마인더 로컬 알림·캘린더 저장 | ▣ 톡캘린더 | ▣ 약속 30분 전 | ▢ | **A** | P2 |
| 채팅 → 확정 카드 자동 채우기(AI) | — | ▣(당근이) | ▢ | **C + A** | P2 |
| 채팅 검색 | ▣ | 미확인 | ▢ | **C + A** | P2 |
| 취소·노쇼 UI(서버 이미 있음) | — | ▣ | ◐ 서버만 | **A** | P1 |
| 거래 상태 카드(진행 단계) | — | ▣ | ▣ 확정/완료 카드 | — | — |
| 후기·신뢰도(매너온도) | — | ▣ | ▣ 시공 온도·추천 태그 | — | — |
| Universal Links(공유 링크 → 앱) | — | ▣ | ▢ | **B + C** | P1(네이티브) |
| Live Activity 약속 카운트다운 | — | ◐ 알림 | ▢ | **B** | P3(선택) |
| 그룹(단톡방·현장 그룹) | ▣ | ▣ 모임방 | ▢ | **C + A (+B 연락처)** | P3 |
| 위치 공유(현장 약도) | 미확인 | ▣ 거래 희망 장소 | ▢ | **C + A** | P3 |
| 안심번호 통화 | 미확인 | ▣ 050 | ▢ | **C + B(CallKit)** | P3 |
| AI 글쓰기(공고·구직·후기) | ▣(챗GPT) | ▣ | ◐(견적 메모만) | **C + A** | P2 |
| AI 에이전트(자연어로 일자리 찾기) | ▣ 하츠 | ▣ 당근이 | ▢ | **C + A** | P3 |
| 번역(외국인 근로자) | — | — | ▢ | **C + A** | P2 |
| 백업·클라우드 | ▣ | ▣ | ▣(서버 D1) | — | — |

---

## 6. AI 활용 — 카톡·당근 벤치마크와 라임 적용안

### 6-1. 경쟁 앱의 AI 기능 (조사 결과 요약)

| 앱 | AI 기능 | 핵심 방식 | 출처 |
|---|---|---|---|
| 카카오톡 | **대화 요약** | 채팅방 안 버튼 → 쌓인 메시지 핵심 정리(26.6.0+) | 보도·정리글 |
| | 카나나 인 카카오톡 | 대화 맥락 분석 '선톡'(일정·장소 추천), 온디바이스 처리 | kanana.kakao.com·보도 |
| | 하츠(카나나 스페이스) | 두 손가락 스와이프 소환, 음성·텍스트로 안 읽은 메시지 요약·메시지 작성/전송·일정·검색·송금·설정 변경. **되돌리기 어려운 작업은 사용자 확인**, 분석 대화는 즉시 삭제 | 보도(2026-10~12) |
| | 챗GPT 포 카카오 / 톡톡박사 | Q&A·글쓰기 / 공공·생활 연계 | 보도 |
| 당근 | **사기 패턴 감지 AI 에이전트** | 게시글·채팅·동네인증·기기 정보 종합 분석 → 위험도 평가 → 사람 확인·제재. 사기 계좌·전화번호 채팅서 자동 삭제, 선입금 경고, 피싱 URL 차단 | 공식 보도자료 2025-09-08 |
| | AI 글쓰기·가격 찾기·여러 물건 글쓰기 | 사진 → 판매글·예상 가격·품목별 글 | 공식 보도자료 2025 |
| | 알바 AI | 구직자 자기소개 질문·완성, 구인자 공고 작성 | 보도 2026-06 |
| | 말로 쓰기 | AI 질문 → 음성 답변 → 텍스트 후기 | 보도 2026-06 |
| | 당근이(에이전트) | 인사·날씨, 판매글·가격 제안, 구매 메시지 추천·발송, 매물·알바 탐색. **확인 후 실행(HITL)** | 보도 2026-12-03 |

> 공통 패턴 3가지: ① **초안은 AI, 실행·전송·등록은 사람 확인(HITL)** ② **음성 입력**을 적극 활용 ③ **안전(사기·위험) 감지**는 사용자에게 보이지 않게 서버에서 돌리다 경고만 표면에 띄움.

### 6-2. 라임이 이미 가진 AI 인프라 (재사용 가능성)

| 인프라 | 위치 | 현재 용도 | 채팅에 재사용 |
|---|---|---|---|
| **Gemini API 키** (Pages Secret `GEMINI_API_KEY`) | `laim-web` production Secret | 매핑 AI 진단·Live 토큰 | 모든 Gemini 호출의 키 — 새 시크릿 불필요 |
| **Gemini Live 임시 토큰** `POST /api/mapping/live-token` | `functions/api/mapping/live-token.ts` (`models/gemini-live-1`, 1회용 토큰, 키는 앱에 안 내려감) | 매핑 음성 코치 | 채팅방 "라임 AI에게 말로 묻기"(Live 음성 비서) — **엔드포인트를 범용화(`/api/ai/live-token`)하거나 그대로 재사용** |
| **Gemini Vision 진단** `POST /api/mapping/diagnose` | `functions/api/mapping/diagnose.ts` (`gemini-3.5-flash-lite`, 이미지 → JSON) | 프로젝터 매핑 사진 진단 | 채팅 사진 분석("현장 사진에서 공정·자재·하자 정리"), 견적 참고 사진 해석 |
| **Workers AI 받아쓰기** `POST /api/quote/transcribe` | `functions/api/quote/transcribe.ts` (`@cf/openai/whisper-large-v3-turbo` → `@cf/meta/llama-3.3-70b-instruct-sd`) | 견적 상담 녹음 → 상담 메모 | **음성 메시지 받아쓰기·요약**, 후기 '말로 쓰기' — 코드 거의 그대로 이식 |
| **Workers AI 도면 읽기** `POST /api/quote/plan` | `functions/api/quote/plan.ts` (Gemma 3 12B 등 비전 폴백 체인) | 평면도 → 상담 메모 | 채팅에 평면도 사진 붙이면 견적 메모 초안 |
| **채팅 D1·실시간·푸시** | `messages`·`rooms`·`push.ts`·`RoomHub` | 채팅 | AI 결과를 `kind:'summary'` 카드·푸시로 밀어 주기 |
| 앱 Live 오디오 스택 | `GeminiLiveCoachModal.tsx`·`domain/geminiLive.ts`(PCM16 16k·카메라 프레임·한국어 목소리) | 매핑 코치 | 채팅방 안 음성 비서 모달 — expo-audio가 빌드 20에 있어 **OTA** |
| 견적 스튜디오 `/quote/` | 상담 메모 형식 | 견적 초안 | 채팅 확정 카드·대화 요약 → 견적 상담 메모로 넘기기 |

### 6-3. 라임 채팅·견적 흐름 AI 아이디어 (할 곳 구분)

| # | 아이디어 | 벤치마크 | 동작 | 할 곳 | 우선 | 인프라 |
|---|---|---|---|---|---|---|
| AI-1 | **작업 정리 카드 (대화 요약)** | 카톡 '대화 요약' | 방 헤더 `정리` 버튼 → 최근 100개 메시지 + 공고·확정 카드 → "일정 / 장소 / 금액 / 요청사항 / 아직 안 정한 것" 5줄 카드. 카드로 저장해 방에 고정 | **C + A** | **P1** | Workers AI llama(무료) 우선, 품질 부족 시 Gemini flash |
| AI-2 | **맥락형 답장 추천 3개** | 카톡 하츠·당근이 | 기존 `replies.ts` 규칙 4개를 서버 LLM 추천으로 승격(마지막 3개 메시지+방 상태+확정 카드). 실패 시 규칙 문구 폴백 | **C + A** | **P1** | Workers AI llama / Gemini |
| AI-3 | **사기·위험 메시지 경고** | 당근 사기 감지 AI | 서버에서 발송 메시지 검사: 계좌번호·전화번호·외부 링크("카톡 주세요")·선입금 요구·전형적 사기 문구 → 방에 경고 배너 + `신고하기` 바로가기. 반복·고위험은 관리 콘솔 목록으로 | **C + A** | **P1** | 규칙(정규식) 1차 + LLM 보조. `reports`·`/ops-k9m2` 신고/분쟁 탭과 연결 |
| AI-4 | **채팅 → 확정 카드 자동 채우기** | 당근이(가격·글 확인 후 등록) | "내일 9시 잠실 25만원" 같은 대화에서 날짜·시간·장소·조건 추출 → `RoomConfirmSheet` 미리 채움(사람이 확인·수정 후 전송) | **C + A** | P2 | Gemini flash JSON 스키마 / llama |
| AI-5 | **음성 메시지 받아쓰기·요약** | 당근 말로 쓰기·카톡 하츠 | 녹음 전송 → 서버 whisper → 말풍선 아래 받아쓰기 텍스트 + 1줄 요약 | **C + A** | P2 | `quote/transcribe` 재사용 |
| AI-6 | **사진 AI 메모** | 당근 AI 글쓰기·가격 찾기 | 채팅 사진에 "이 사진으로 정리" → 공정·자재·치수·하자 요약(수정 가능) | **C + A** | P2 | `mapping/diagnose` 패턴(Gemini Vision) |
| AI-7 | **'말로 쓰기' 후기·공고** | 당근 말로 쓰기·AI 글쓰기 | 후기 시트/공고 등록에서 말로 답하면 추천 태그·메모 초안 완성; 공고 사진 → 제목·공정·조건 초안 | **C + A (+B 음성 인식)** | P2 | whisper + llama / Gemini Vision |
| AI-8 | **채팅·현장자료 → 견적 초안** | (수공간 견적 스튜디오 연동) | 방의 확정 카드(날짜·장소·조건) + 현장 사진·음성 메모 → `/quote/` 상담 메모 형식으로 넘겨 견적 초안 생성 | **C + A** | P2 | `quote/transcribe`·`quote/plan`·`/quote/` 이미 존재 |
| AI-9 | **외국인 근로자 번역** | (경쟁 앱에 없음 — 차별화) | 방 메시지 길게 눌러 "번역"(한↔베트남·중국·우즈베크·태국), 원문·번역 병기 | **C + A** | P2 | LLM 호출 1번. 외국인 근로자 많은 인테리어 현장 특성 |
| AI-10 | **라임 AI 비서(음성)** | 카톡 하츠·당근이 | 채팅방·홈에서 "라임아, 내일 중랑구 목공 일자리 있어?" "이 대화 정리해줘" — Live 음성 대화 또는 텍스트 | **C + A** (음성 입력은 B) | P3 | `mapping/live-token` 범용화 + `GeminiLiveCoachModal` 재사용 |
| AI-11 | **공고 자연어 검색** | 당근이 | 말·글로 조건 → 공고 필터·랭킹 | **C + A** | P3 | LLM 구조화 + D1 쿼리 |
| AI-12 | **은어 사전 AI**(이미 로드맵) | — | 채팅에서 모르는 현장 은어 밑줄 → 뜻 풀이 | C + A | P3 | `NATIVE_TOOLS_ROADMAP.md` 로드맵과 동일 |

**추천 실행 순서 (AI)**: AI-1 정리 카드 → AI-2 답장 추천 → AI-3 위험 경고 → (같은 미디어 파이프라인으로) AI-5 받아쓰기·AI-6 사진 메모·AI-7 말로 쓰기 → AI-8 견적 연결. **전부 서버+OTA**라 빌드 22와 무관하게 올릴 수 있고, 네이티브가 필요한 것은 **음성 인식 입력(B)** 하나뿐이다.

**주의(신뢰·개인정보)**
- AI 결과는 **참고 카드**로만 띄우고 전송·확정·신고 같은 실행은 사람이 누르게(HITL) — 카톡 하츠·당근이와 같은 원칙.
- 채팅 원문은 이용자가 `정리`/`요약`을 누른 방의 최근 메시지만, 목적 달성 후 서버에 저장하지 않는 것을 기본으로. 약관·개인정보처리방침의 "제한적 대화 열람" 조항과 별개로 **AI 처리 고지** 문구 필요.
- 위험 경고는 오탐 시 불편이 크므로 "경고 배너 + 무시 가능"으로. 자동 삭제는 당근처럼 "사기 이력이 확인된 번호" 같은 확실한 경우만.

---

## 7. 부록 — OTA(A) · 서버(C) 작업 권장 목록 (빌드 22 뒤, 또는 빌드 22와 병행)

빌드 22를 기다리지 않고 **지금 OTA로** 올릴 수 있는 것들. 위에서부터.

| 순 | 작업 | 내용 | 할 곳 | 공수(대략) |
|---|---|---|---|---|
| 1 | **푸시 탭 → 채팅방 이동** | `push.ts`에 알림 응답 리스너 + 앱 콜드스타트 `getLastNotificationResponseAsync` → `router.push('/room/'+data.roomId)`. data.type `chat/confirm/complete/review/cancel` 모두 `roomId` 포함(서버 확인) | A | 30분~1시간 |
| 2 | **앱 아이콘 배지** | `setBadgeCountAsync(unreadTotal)` + `shouldSetBadge` 처리, 서버 Expo 푸시 payload에 `badge`(상대 안읽음 수) 추가 | A + C | 1시간 |
| 3 | **신고 400 버그 수정** | `PostActionSheet.tsx` 사유를 서버 `REPORT_REASONS`(임금체불·노쇼·비매너·허위공고·기타)에 맞추거나 서버에 `욕설·비방·허위 정보·부적절한 사진·스팸·광고` 추가(양쪽 매핑표). 증거 사진 첨부 UI(`evidenceUrl`) 추가 | A + C | 1시간 |
| 4 | **차단 서버 연동** | `blockUser`가 `POST /api/blocks` 호출(+`GET /api/blocks`로 목록 동기화, `DELETE` 해제). 서버: 차단 관계면 방 메시지 발송 403·목록에서 방 숨김/읽기 전용, 상대 글도 필터 | A + C | 2~3시간 |
| 5 | **취소·노쇼 UI** | 서버에 이미 있는 `POST /api/rooms/:roomId/cancel`(노쇼 시 신고 자동 접수)을 방 메뉴·확정 카드 아래에 연결 | A | 1~2시간 |
| 6 | **방별 알림 끄기 + 알림 종류 설정** | D1 `room_mutes(user_id, room_id)` + 앱 방 설정 토글, 서버 `sendPushToUser` 전에 확인. 알림 화면에 채팅/지원/확정/공지 종류별 ON/OFF | C + A | 2~3시간 |
| 7 | **사진 첨부** | D1 `messages.media_url`/`media_kind`(또는 R2 바인딩 추가·Cloudflare Images 업로드 API), 앱 입력바 `+` → `photoPicker`(카메라/보관함 이미 구현) → 압축 업로드 → 말풍선 이미지. `ChatMessageKind`에 `image` 추가 | C + A | 반나절~1일 |
| 8 | **AI-1 정리 카드 + AI-2 답장 추천** | `POST /api/rooms/:roomId/ai-summary`, `POST /api/rooms/:roomId/ai-replies` (Workers AI llama → Gemini 폴백). 앱: 방 헤더 `정리` 버튼·말풍선 위 추천 칩("AI 추천" 표시) | C + A | 1일 |
| 9 | **AI-3 위험 경고** | `messages.ts` 발송 시 규칙 검사(전화번호·계좌·URL·"카톡/텔레그램"·선입금) → 응답에 `warning` 얹기, 앱 배너 + 신고 바로가기 | C + A | 반나절 |
| 10 | **약속 리마인더·캘린더** | 확정 시 로컬 알림 예약(약속 30분 전, `expo-notifications`) + "캘린더에 추가"(`expo-calendar`, 권한 문구 이미 있음) | A | 2시간 |
| 11 | **답장(인용)·공지 고정** | `messages.reply_to_id`, 방 상단 고정 메시지(확정 카드 자동 고정) | C + A | 반나절~1일 |
| 12 | **음성 메시지 + 받아쓰기** | 녹음(`expo-audio`) 업로드 → whisper(`quote/transcribe` 재사용) → 받아쓰기 말풍선. 사진과 같은 미디어 파이프라인 | C + A | 1일 |
| 13 | **AI-7 말로 쓰기 후기** | 후기 시트에 "말로 쓰기" → 녹음 → 태그·메모 초안 | C + A | 반나절 |
| 14 | **채팅 검색** | 서버 `messages` FTS(LIKE) + 앱 목록 검색 | C + A | 반나절 |
| 15 | **그룹(현장 단톡방)** | `rooms` 2인 고정 스키마 변경 필요(room_members 테이블) — 가장 큰 서버 작업 | C + A | 2~3일 |

---

## 8. 출처 (확인일 2026-12-26)

**카카오톡**
- 카카오 고객센터: https://cs.kakao.com/helps_html/1073206551?locale=ko (FAQ: 대화 백업·복원 등) · https://cs.kakao.com/helps_html/8542984?locale=ko (채팅방 알림 끄기) · 도움말 일반채팅/비밀채팅/팀채팅 `cs.kakao.com/helps?service=8`
- 카카오 공식 쉬운 설명서: https://talktips.kakao.com/easyread/content/55 (채팅방 나가기)
- 단톡방 사용법 정리(고객센터 안내 기반): https://kakaotalk.download/kakao-group-chat/ (투표·공지·톡캘린더·조용히 나가기)
- 조용히 나가기·초대 거부·메시지 수정·비밀채팅·입력 중 표시·채팅방 보관 정리: https://bro.tjinmoney.com/kakaotalk-chatroom-help-cs/
- 숨은 기능 정리(예약 전송·익명 투표·폴더·잠금·30초/5분 삭제): https://5min-note.tistory.com/44
- 나무위키 카카오톡/기능: https://namu.wiki/w/카카오톡/기능 · PC 업데이트(25.4 입력 중 표시, 26.10 톡보드·공지 10개): https://namu.moe/w/카카오톡/업데이트/PC
- 50+ 세대 카톡(공지·반응): https://brunch.co.kr/@dotoritv-am5/158
- 카나나 인 카카오톡: https://kanana.kakao.com/
- 카나나 스페이스/하츠: https://www.etnews.com/20261013000083 · https://www.yna.co.kr/view/AKR20261013075951017 · https://www.aitimes.com/news/articleView.html?idxno=216206 · https://www.fnnews.com/news/202612220847592597 · https://www.edaily.co.kr/News/Read?mediaCodeNo=257&newsId=04831446645681800 · https://news.bizwatch.co.kr/article/mobile/2026/12/22/0023
- 대화 요약·ChatGPT for Kakao: https://shuman.kr/kakao-ai-work/ (보도 기반 정리)

**당근마켓**
- 당근 보도자료: 사기 패턴 감지 AI 에이전트(2025-09-08) https://about.daangn.com/company/pr/archive/당근-사기-패턴-감지하는-ai-에이전트-도입/ · AI 글쓰기(2025-05-07) https://about.daangn.com/company/pr/archive/당근-중고거래-ai-글쓰기-기능-도입/ · 내 물건 가격 찾기(2025-07-21) https://about.daangn.com/company/pr/archive/당근-ai-기반-내-물건-가격-찾기-기능-도입/ · 여러 물건 글쓰기(2025-10-24)
- 당근이(AI 에이전트): https://www.etnews.com/20261203000139 · https://www.ai-design.kr/articles/article-daangn-agent-danggeuni.html
- 당근 AI 확대(알바 AI·말로 쓰기): http://www.srtimes.kr/news/articleView.html?idxno=204454
- 당근전화 안심번호: https://www.yna.co.kr/view/AKR20210429040800017 · https://www.hani.co.kr/arti/economy/it/993177.html
- 고객센터 정리(알림·방해금지·차단·나간 방 복구·바로구매 차단): https://app.supportimes.com/2026/12/pc.html · https://bro.tjinmoney.com/daangn-help-cs/ · https://download.athatbuilding.com/danggeun-app/
- 약속 잡기·통화 시간: https://daangn.subsidy.kr/daangn-call · https://creatorjungbok.co.kr/digital/daangn-market/ · https://m.blog.naver.com/aloharala/222003261675 (거래 흐름·매너평가)
- 거래 희망 장소 공유: https://www.techm.kr/news/articleView.html?idxno=142203

**미확인(공식 근거 못 찾음)**: 카톡 위치 공유·안심번호/신고번호·채팅방 핀 고정, 당근 입력 중 표시·음성메시지·파일·"소중한 사람", **APNs 인증 키의 EAS 등록 여부**(EAS 계정 확인 필요).

---

## 9. 조사에 읽은 코드 (재현용)

- 앱: `src/app/(tabs)/chats.tsx`, `src/app/room/[roomId].tsx`, `src/app/notifications.tsx`, `src/store/AppStore.tsx`(실시간 WS 860-1077 · push 등록 1097-1103 · sendMessage 1802-1898 · markRoomRead 1900-1918 · blockUser 2187-2196 · submitReport 2202-2228), `src/utils/push.ts`, `src/components/PostActionSheet.tsx`, `src/components/TabBar.tsx`, `src/domain/replies.ts`, `src/domain/types.ts`, `src/api/client.ts`, `app.json`, `package.json`
- 서버: `laim-web/functions/api/rooms/*`, `functions/api/ws.ts`, `api/ws-ticket.ts`, `_lib/room.ts`, `_lib/realtime.ts`, `_lib/push.ts`, `ws/src/index.js`, `api/reports/index.ts`, `api/blocks/*`, `api/sync.ts`, `api/jobs/[id]/apply.ts`, `migrations/0001_init.sql`·`0011_push_tokens.sql`
- AI 인프라: `functions/api/mapping/live-token.ts`, `functions/api/mapping/diagnose.ts`, `functions/api/quote/transcribe.ts`, `functions/api/quote/plan.ts`, `src/domain/geminiLive.ts`, `src/components/GeminiLiveCoachModal.tsx`
- 이력: `memory/topics/laim-platform/TOPIC.md`, `memory/history/2026-12-26.jsonl`(빌드 15 `aps-environment` 실패 → 빌드 17/18에서 프로파일 갱신, 빌드 20 네이티브 12종 목록)
