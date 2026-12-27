# 🎬 AI 영상 변환 — 품질 좋고 저렴한 오픈소스 파이프라인 조사

2026-12-26 22:30 작성. 대표님 지시: 직접 찍은 영상을 **얼굴 교체 · 목소리 교체 · 말투 변경 · 공간(배경) 변경** 해서 다시 만들되, **"품질 좋게, 비용 적게, 오픈소스 AI들을 묶어서."**

- 조사 시점: **2026-12-26 (KST)**, 자료는 모두 웹에서 그날 확인한 공개 페이지·1차 자료.
- 환율: **1 USD ≈ 1,335원** (2026-12-26 원/달러 1,332.8~1,339.4원) [57]
- 표기: 〔측정〕= 출처가 실제로 잰 값, 〔계산〕= 이 문서에서 단가 × 시간으로 계산, 〔추정〕= 출처가 없거나 편차가 커서 우리가 범위로 잡은 값. **지어낸 숫자 없음.**

---

## 0. 한 줄 결론

> **자막(Whisper) → 대본·말투 다듬기(LLM) → 목소리는 RVC로 톤만 바꿔 입모양 그대로 → 얼굴은 FaceFusion(HyperSwap/Ghost) → 공간은 BiRefNet·BEN2로 인물만 오려 새 배경 사진에 합성**
> 이 조합이 지금 나온 것 중 **품질·비용 최적**. 30분 1080p 한 편에 GPU **약 4~9시간 = $0.54~1.02(약 700~1,400원)**, 재시도 포함해도 2~3천 원. 같은 일을 상용(HeyGen·D-ID 등)으로 하면 30분에 **$29~$196(약 4~26만 원)**.

```text
[원본 10초 ~ 30분 영상]
   │
   ├─(0) Whisper large-v3-turbo ─ 자막(타임스탬프) → LLM으로 말투·문장 다듬기
   │        └ 자막만 바꾸고 목소리는 그대로 두면 → 여기서 끝 (가장 싸게 "말투"만 고치기)
   │
   ├─(1) 목소리  ─ A. RVC v2 : 원본 목소리의 톤만 목표 목소리로 (발음·속도·입모양 유지 → 립싱크 불필요) ★추천
   │               └ B. GPT-SoVITS / CosyVoice3 : 새 대본을 내 목소리 톤으로 새로 읽기
   │                      → (2) 립싱크: MuseTalk 1.5(빠름·MIT) 또는 LatentSync 1.6(고품질·18GB)
   │
   ├─(3) 얼굴 교체 ─ FaceFusion 3.10.1 : face_swapper(hyperswap_1a_256) → face_enhancer(gfpgan_1.4)
   │
   ├─(4) 공간 ─ BiRefNet/BEN2로 인물만 매팅 → 새 배경 사진(FLUX schnell / Qwen-Image로 생성)에 합성
   │
   └─(5) ffmpeg : 새 오디오·영상 합치기 + 자막(SRT) 얹기
```

---

## 1. 결론 — 추천 조합과 요금

### 1.1 추천 조합 3단계

| 조합 | 무엇을 바꾸나 | 도구 | 30분 GPU 시간 〔계산〕 | 30분 요금 〔계산〕 |
|---|---|---|---|---|
| **A. 최소 경로 ★ 첫 테스트 추천** | 얼굴 + 목소리 톤 + 공간 | RVC + FaceFusion + BiRefNet/BEN2 + ffmpeg | **약 4.3시간** | **약 720원** ($0.54) |
| **B. 표준 (말투·문장까지 바꿀 때)** | + 새 대본 → TTS → 립싱크 | 위 + Whisper·LLM + GPT-SoVITS/CosyVoice3 + MuseTalk 1.5 | 약 8.1시간 | 약 1,370원 ($1.02) |
| **C. 고품질** | + 더 선명한 512px 립싱크 | 위 + LatentSync 1.6 | 약 10.1시간 | 약 1,700원 ($1.28) |

- 기준: **SaladCloud RTX 3090 24GB · Low 우선순위 = $0.127/h(약 170원/h)** — 지금 우리가 쓰는 그 등급 [45].
- 4090 Low($0.253/h)는 약 2배 빠르고 단가도 2배라 **총액은 거의 같음**(A 조합 1분 25원 → 25원, 30분 722원 → 719원). 반복 테스트엔 4090, 30분 대량 작업엔 3090.
- Lowest 우선순위($0.09/h)로 내리면 30% 절감(30분 A조합 ≈ 510원)이지만 "중간에 끊길 수 있는" 배치 등급(preempt). 청크 저장 필수 [45].
- **실전 예산**: 재시도·실패·모델 로드 포함 30분 1편 **1,000~3,000원**으로 보면 안전.

### 1.2 단계별 시간·요금 (RTX 3090 Low, 1080p 30fps 기준)

| 단계 | 무엇 | 1분 영상 시간 | 1분 요금 | 30분 영상 시간 | 30분 요금 |
|---|---|---|---|---|---|
| Whisper large-v3-turbo | 자막 추출 | 1초 안팎 | 0.1원 | 약 30초 | 약 1원 |
| LLM 대본 다듬기 | Gemini·Claude API (GPU 아님) | — | 몇 원 | — | 몇십 원 |
| RVC v2 | 목소리 톤 변환 | 약 9초 | 0.4원 | 약 4.5분 | 약 13원 |
| (대안) GPT-SoVITS/CosyVoice3 | 새 대본 TTS | 약 30초~1분 (RTF 0.6 Qwen3-TTS·1.34 CosyVoice3) | 1.4원 | 약 15분 | 약 42원 |
| (대안) MuseTalk 1.5 | 립싱크 | 약 4분 | 11원 | 약 2시간 | 약 340원 |
| (대안) LatentSync 1.6 | 립싱크(고품질) | 약 8분 | 23원 | 약 4시간 | 약 680원 |
| FaceFusion 3.10.1 | 얼굴 교체+보정 | 약 5~10분(중간 7.5분) | 14~28원 | 약 2.5~5시간 | 약 425~850원 |
| BiRefNet 매 프레임 매팅 | 인물 오리기 | 약 4분 | 11원 | 약 2시간 | 약 340원 |
| 키프레임 마스크+RVM 합성 | 고정 카메라용 | 약 0.75분 | 2원 | 약 23분 | 약 64원 |
| ffmpeg | 합치기·인코딩 | 약 20초 | 1원 | 약 3분 | 약 9원 |

- **A 조합(최소) 합계**: 1분 **약 9분 → 25원** / 30분 **약 4.3시간 → 720원**
- **B 조합(표준) 합계**: 1분 **약 16분 → 46원** / 30분 **약 8.1시간 → 1,370원**
- **C 조합(고품질) 합계**: 1분 **약 20분 → 57원** / 30분 **약 10.1시간 → 1,700원**
- 10초 테스트 1편(1/6): **A 조합 약 1.5분 GPU → 4원**, B 조합 약 2.7분 → 8원. 모델 첫 로드·세팅 포함 1시간을 써도 170원.

### 1.3 지금 SaladCloud 크레딧 $4.98로 뭘 할 수 있나 [당일 기록: 스플랫 서버 배포 보고]

| 항목 | 값 |
|---|---|
| 계정 상태 | org `laim`, 컨테이너 그룹 `laim-splat-gpu` (RTX 3090 24GB, Low $0.127/h, disk 30GB, replicas 1) — **STOPPED, 과금 0** |
| 남은 크레딧 | **$4.98** (총 사용 $0.017, 자동충전 꺼짐) |
| 3090 Low로 쓸 수 있는 시간 | **약 39시간** ($0.09 Lowest면 55시간) |
| 30분 영상 A 조합 | 약 9편 / B 조합 약 5편 / C 조합 약 4편 |
| 10초 테스트 | 계산상 **4~8원/편**, 첫 세팅 포함 1시간 써도 170원 |
| 오늘 3D 스캔 1회(fast) | 약 $0.015~0.03 — 10초 영상 테스트는 그와 비슷하거나 더 적음 |

> ⚠️ 다만 지금의 `laim-splat-gpu` 그룹은 3D 스플랫 서버라서 FaceFusion·RVC·MuseTalk가 없다. **영상 변환용 컨테이너 그룹을 새로 하나** 만들어야 한다(§4.4). 이번 조사 작업에서는 인스턴스를 켜거나 결제·가입하지 않았다.

---

## 2. 파이프라인 — 어떻게 묶나

### 2.1 순서와 이유

1. **자막 먼저(Whisper)** → 무슨 말을 했는지·타임코드가 나오고, 대본 다듬기·자막·TTS의 입력이 된다.
2. **목소리를 먼저 확정**한다(영상 단계는 이 오디오에 맞춰 돌기 때문).
   - **톤만 바꾸면(권장)**: RVC. 원본의 발음·속도·억양을 그대로 두고 음색만 바꾸므로 **입모양이 이미 맞는다 → 립싱크 0원**. "목소리 교체 + 말투는 유지"라면 이게 끝.
   - **말투·문장까지 바꾸면**: Whisper 대본 → LLM 재작성 → GPT-SoVITS/CosyVoice3 TTS(내 목소리로) → **립싱크 필수**(MuseTalk/LatentSync).
3. **얼굴 교체(FaceFusion)**: face_swapper → face_enhancer. 립싱크를 쓸 때는 ① 얼굴 교체 → ② 립싱크 순으로(일반적) 하되, 립싱크가 얼굴을 다시 그리며 뭉갤 수 있어 10초 테스트에서 "립싱크 → 얼굴" 순서와 비교해 본다.
4. **공간 교체(매팅→새 배경 합성)**: 가능하면 마지막. 얼굴·립싱크 결과 위에 배경만 갈아 끼운다.
5. **ffmpeg 합치기 + 자막**.

### 2.2 한 번에 돌리는 것 vs 단계별

- 같은 컨테이너 안에서 **프로세스를 하나씩 순차 실행**(24GB VRAM에서 LatentSync 1.6(18GB)와 FaceFusion을 동시에 올리면 OOM).
- **청크 처리**: 30분 1080p 30fps = **54,000프레임**, 중간 PNG로 풀면 100GB+ → 1~2분 단위로 잘라 처리하고 중간 파일은 지운다. 청크마다 결과를 R2에 저장하면 Low 우선순위 중단(preempt)에도 이어서 재개 가능.
- **결과 보관**: 스플랫 때 확인했듯 인스턴스 로컬 디스크는 Stop하면 사라진다 → 결과를 받기 전에 Stop 금지, 자동으로 R2(무료 10GB) 업로드.

---

## 3. 단계별 도구 상세 (라이선스 · VRAM · 속도 · 품질)

### 3.1 자막·말투 — Whisper + LLM

| 도구 | 라이선스 | 크기·VRAM | 속도 | 비고 |
|---|---|---|---|---|
| **Whisper large-v3-turbo** | MIT (상업 OK) | 809M, FP16 2.4GB(4090 측정), 카드 스펙 6GB [27][28] | 4090 FP16 **225× 실시간** → 1시간 오디오 16초 〔측정〕; INT8 5090 15초 | large-v3의 디코더 32→4층 경량판, 정확도 거의 동일; 99개 언어 |
| LLM 대본 다듬기 | API | — | — | 라임 서버에 이미 있는 Gemini API 키로 가능. "말투만 바꾸기"면 자막만 다시 쓰고 영상은 손 안 대도 됨 — **가장 싼 "말투 변경"은 사실 이 경로** |

### 3.2 목소리 교체·톤 변경

| 도구 | 방식 | 라이선스 | VRAM | 속도·데이터 | 한국어 | 비고 |
|---|---|---|---|---|---|---|
| **RVC WebUI** (v2.3.260718, 2026-07) | 음색 변환(내 녹음 톤만 바꿔치기) | **MIT** | 추론 4GB·학습 8GB 권장(4GB도 가능) [18] | 추론: 1분 오디오 **~5초**(3090) 〔측정〕; 학습: 30분 데이터 **~2시간**(3090) 〔측정〕; 데이터 10분+ 권장 [15][17][18] | 원본 발음·억양 그대로 유지 → 립싱크 불필요 | 39.8k★; v1/v2 학습, v3 예고; 사전학습 VCTK(≈50h) |
| **GPT-SoVITS v2Pro/v4** | TTS 클로닝 | **MIT**(가중치도) [23][26] | 확인 필요 | 5초 제로샷, ~1분 파인튜닝; 한국어 포함 다국어 [23] | 한국어 로컬 비교에서 **1순위("최고 한국어 품질")** [23] | 설치(Gradio) 번거로움 |
| **CosyVoice3 (0.5B)** | TTS 클로닝 | **Apache-2.0** | 3.79GB 〔측정〕 | RTF 1.34 〔측정〕 | 작고 자연스러움; 한국어 감정 지시는 지시문을 읽어 버리는 문제 [25] | 가볍고 라이선스 관대 |
| **Qwen3-TTS (1.7B)** | TTS·클로닝 | **Apache-2.0** | 14.98GB 〔측정〕 | RTF 0.60; 오류율 4.3% | 가장 범용적, 말이 느긋 [25] | 24GB 카드에 들어감 |
| Supertonic 3 (99M) | 프리셋 TTS (클로닝 없음) | 코드 MIT / 가중치 OpenRAIL-M | **CPU만** | CPU RTF 0.15(4스레드) 〔측정〕; 오류율 0.87% | 정확·깨끗하지만 기계 목소리 [25] | 2026-07 지원 종료(아카이브) [25][26] |
| MeloTTS | TTS | MIT | CPU 실시간 | 단일 화자 | 지원 [24] | 클로닝 없음 |
| Kokoro-82M | TTS | Apache-2.0 | CPU 실시간 | — | **한국어 미지원** → 쓰지 말 것 [24] | |
| XTTS-v2 | 클로닝 | Coqui CPML(비상업) | — | — | — | 제외 |
| **Seed-VC** (zero-shot VC) | 음색 변환 | GPL-3.0 | 확인 필요(소형) | 참조 1~30초, 학습 0; T4에서 파인튜닝 100스텝 2분 [20] | 자체 평가에서 OpenVoice·CosyVoice보다 높음(SECS 0.868 vs 0.755/0.844; CER 2.92) [21] | **2025-11 아카이브**(코드 정지) |
| OpenVoice v2 | 음색 변환 | MIT | 가벼움 | 가벼움 | 음색 전이만 [23] | 보조 후보 |
| (상용) ElevenLabs Voice Changer | 음색 변환 | — | — | API $0.12/분; 웹 5분 제한 [59][60] | 70+ 언어 | 비용 비교용 |

**추천**: ① 톤만 바꾸면 **RVC** (입모양 유지·5초/분). ② 말투·문장까지 바꾸면 **GPT-SoVITS**(한국어 최고·MIT) 또는 **CosyVoice3**(3.8GB·Apache-2.0), 참조 5~10초면 시작 가능.
⚠ RVC 학습은 "본인 목소리 또는 서면 동의 받은 목소리"만 [17].

### 3.3 립싱크 (새 TTS로 목소리를 바꿀 때만)

| 도구 | 라이선스 | VRAM | 속도 | 품질 | 비고 |
|---|---|---|---|---|---|
| **MuseTalk 1.5** ★ | **MIT**(가중치 포함 상업 OK; Whisper·DWPose·S3FD 등 의존은 각자 라이선스) | 7.6GB(3090 측정); fp16 4GB 노트북 GPU 가능 | 3090 측정: **8초 클립 34초 ≈ 4.3배 실시간** [33]; 3.63초 클립 17초(4.7배) [32]; 오픈소스 벤치 3.63초 클립 27초(4090) | 256×256 얼굴 영역, 입·이·치아 자연스러움; 256 한계, 지터(jitter) 있음 | 1순위, 테스트에서 10초 → 약 40초 |
| **LatentSync 1.6** | 코드 **Apache-2.0** / 가중치 OpenRAIL++ | **18GB**(1.6), 8GB(1.5) | 사용자 보고: RTX A6000에서 20초 오디오 >100초(5배+) → 3090은 더 느릴 것〔추정〕 | 512×512, Sync-C 8.99(알고리즘 표, MuseTalk 7.17) [29] | 고품질·느림; InsightFace 얼굴 검출 의존(비상업 가중치) [29] |
| Wav2Lip | **비상업**(LRS2 학습, 상업 금지) | 10.7GB(T4 측정) | 매우 빠름(3.5초 클립 11초, 3090) [31] | 저해상도, 입 주변 회색 패치·입을 덜 벌림 [29] | FaceFusion lip_syncer 기본값이 `wav2lip_gan_96`(비상업) → 상업이면 `edtalk_256`으로 |
| EDTalk (`edtalk_256`) | Apache-2.0 [2] | — | — | FaceFusion lip_syncer의 상업용 옵션 | |
| InfiniteTalk | Apache-2.0 | 80GB급 | 느림 | 머리·몸 전체 재생성, Sync-C 9.35 [29] | 3090엔 과함 |
| LivePortrait | MIT (얼굴 검출 InsightFace 비상업) | 4.5GB | RTX 3060 17.8초 영상 77초(≈4.3fps) 〔측정〕 [33] | 표정·시선 조종(립싱크보다 표정용) | FaceFusion face_editor/expression_restorer에도 씀 |

### 3.4 얼굴 교체 — "지금 최고 품질은?"

| 도구 | 라이선스(코드 / 모델) | VRAM | 속도 | 품질·특징 | 상태 |
|---|---|---|---|---|---|
| **FaceFusion 3.10.1** (2026-12-19) ★ | OpenRAIL-AS / 모델별 상이 | **최소 8GB, 12GB+ 권장** [7] | 1분 1080p: 4090 5분·A100 3분 [10]; 4090 4분12초 vs **3090 8분30초** [11]; 3080 3~5분 [12] → **3090 1분당 4~9분(중간 7.5분)** 〔추정〕 | 기본 `hyperswap_1a_256`(ResearchRAIL). HyperSwap 1A·1B·1C 세 모델이 있고 공식 설명은 "가려진 얼굴·거친 각도에 강함 / 균형 / 최고의 얼굴 일치·형태" [6]. `ghost_1/2/3_256`은 **Apache-2.0**(상업용 무난), `inswapper_128`·`simswap`·`alphaface`는 비상업 [2][7] | 31.1k★, 활발. **NSFW 필터 내장**(거부 시 중단, 필터를 건드리면 실행 안 함) [8]. 공식 Docker 이미지 `facefusion/facefusion:3.10.1-cuda`(4.36GB) [5], `headless-run` 배치 지원 |
| Deep-Live-Cam 2.9 (2026-12-14) | AGPL-3.0 / inswapper 비상업 | 실시간 웹캠용 | 실시간 | 99.6k★, 주 용도가 라이브 웹캠 [8] | 활발 |
| Roop (원본) | — | — | — | 2026-05-17 아카이브 [9] | 중단(아카이브) |
| roop-unleashed / ReActor(ComfyUI) | 포크 | — | — | Roop 계열, 모델 약관 별도 확인 [9] | 확인 필요 |
| SimSwap | **CC BY-NC 4.0**(학술·비상업) | 6~10GB [10] | 중간~느림 | — [14] | 비상업 |
| InsightFace inswapper | 코드 MIT / **모델 비상업 연구용**(상업은 별도 계약) [13] | 2~4GB | 빠름 | 128×128 한계 [7] | |
| DeepFaceLab / DeepFaceLive | GPL-3.0 | 8GB+ | 학습 24시간+ / 추론 30분 [64] | **특정 인물 학습 → 장편 최고 품질**(측면·표정) [9][64] | 2024-11 아카이브 [9] |
| faceswap | GPL-3.0 | — | 학습식 | 직접 학습 [65] | |
| **Wan 2.2 Animate (Mix)** | **Apache-2.0** [34] | fp8 24GB 권장, int8 4-step 12.8GB+CPU offload로 3090 동작 [37] | 3090 int8 4-step 480×832 **89프레임 248초**(≈3.7초 클립당 4분) 〔측정 2026-12-08〕 [37]; 640×480 fp8 ~7초/프레임 → 5초 81프레임 9~10분 [38] | **얼굴만이 아니라 머리·전신·옷을 통째로 교체**(배경은 원본 유지), 표정·동작 복제 | 10초 테스트엔 가능(약 11분·30원), 30분은 33시간+ → 비추천 |

**결론 —"현재 최고 품질"**
1. **사진 1장으로 일반 영상**: **FaceFusion HyperSwap 1A·1B·1C**(3.10 기본값) — 공식 사이트 표현으로 1A는 거친 각도·가림에 강함, 하나는 균형, 하나는 "최고의 얼굴 일치·형태". 모델 선택지·유지관리·기능(I/O) 면에서 2026-12 현재 **사실상 표준**.
2. **같은 인물의 30분 장편, 옆모습·표정까지**: **DeepFaceLab류 학습식**이 여전히 품질 천장 — 단 학습 24시간+, 아카이브(2024-11) [9][64]. 30분 영상은 얼굴 교체만 2.5~5시간이니, 학습식은 "장기 프로젝트"용.
3. **얼굴·머리·옷·몸까지**: **Wan 2.2 Animate** — 품질은 생성형이 가장 멀리 가지만 30분은 비현실적.
4. **한계**: 얼굴 교체는 **얼굴만 바뀐다** — 머리카락·몸·옷·체형은 원본 그대로 [7]. 1프레임씩 처리하므로 **깜빡임(flicker)** 이 생길 수 있어 enhancer와 시간 일관성 옵션이 필요 [64].

### 3.5 공간(배경) 바꾸기

| 방식 | 도구(라이선스) | 속도·요금 | 평가 |
|---|---|---|---|
| **A. 인물만 오려 새 배경 사진에 합성 ★추천** | 매팅: **BiRefNet**(MIT; 4090 1024px 95.7ms/프레임 〔측정〕 → 3090 120~130ms〔추정〕) [39]; **BEN2**(MIT; 3090 0.16초/사진, 2.5GB) [40][41]; RVM(GPL-3.0; HD 104fps on GTX 1080 Ti 〔측정〕) [42]; SAM 2(Apache-2.0) 전파. 새 배경: FLUX.1 schnell(Apache-2.0) / Qwen-Image | 매 프레임 BiRefNet: 1분 4분·11원, 30분 2시간·340원. **고정 카메라면 키프레임 마스크 1장**: 30분 23분·64원. RVM이면 54,000프레임/104fps ≈ 9분 | 조명·그림자·색온도를 새 배경에 맞춰야 "붙인 티"가 안 남. 촬영 팁: 단색 벽 앞, 삼각대 고정, 밝게 |
| **B. 배경을 AI로 지우고 채우기(인페인팅)** | ProPainter(**S-Lab 1.0 비상업**) [43]; FLUX.1 Fill dev(**FLUX dev Non-Commercial**) [44]; SDXL inpaint | ProPainter: 720p 50프레임 fp16 **19GB**, 80프레임 25GB → 24GB 카드 OOM [43]; 30분=54,000프레임 → 50~80프레임 구간 675~1,080번. 처리 시간 실측치 못 찾음("확인 필요"). 프레임 간 깜빡임 위험 | 카메라가 움직여 배경이 계속 변할 때나 필요. **비싸고 · 라이선스 비상업 · 깜빡임** → 비추천 |
| **C. 통째로 재생성** | Wan 2.2 Animate / VACE 계열 | Wan Animate 30분 33.5시간·약 5,700원 〔계산〕 | "새 공간 안의 다른 사람"을 통째로 만들 때. 30분 비추천 |

- FaceFusion에도 `background_remover` 프로세서가 있다(`ben_2` 모델, 3.10.0에서 `ben_3` 추가 [4]) → 같은 패스에서 얼굴+배경 가능.
- **권장**: A 방식. 배경 사진은 새로 생성한 **수공간 스타일 거실** 등으로 1장 만들고, 인물 매트를 합성한 뒤 색 보정 한 번.

---

## 4. 오늘 밤·내일 할 수 있는 "10초 테스트" 시나리오

### 4.1 대표님이 보내 주실 것 (4가지)

1. **5~10초 영상 1편** — 1080p·30fps, 정면, 밝은 곳, 얼굴 안 가림, 목소리 또렷하게(아이폰 카메라 기본 설정 그대로 OK).
2. **바꿔 끼울 얼굴 사진 1장** — **본인 다른 사진** 또는 **동의받은 사람** 또는 **AI로 만든 가상 인물**(동의 문제 없음). 정면·밝음·화장 적은 것.
3. **목표 목소리 샘플 10~30초** — 본인 다른 톤(예: 낮춘 목소리), 또는 TTS로 만든 가상 목소리 샘플.
4. **바꿀 공간** — 사진 1장 또는 글로 "수공간 스타일의 따뜻한 간접조명 거실…"처럼 설명(우리가 이미지 생성).
   - (선택) 말투·대본을 바꿀 방향 한 줄.

⚠️ 타인 얼굴·목소리는 **서면 동의 없이는 절대 X** (§7.1).

### 4.2 진행 순서 — 하나씩, 결과 바로 확인

| 순서 | 단계 | 무엇으로 | 10초 예상 시간 | 요금〔계산〕 |
|---|---|---|---|---|
| 1 | **얼굴만** | FaceFusion `headless-run`: face_swapper `hyperswap_1a_256` → face_enhancer `gfpgan_1.4` | 1~2분 | 3~6원 |
| 2 | **+ 공간** | BiRefNet/BEN2 매팅 → 새 배경 사진 합성 | 30초~1분 | 1~3원 |
| 3 | **+ 목소리 톤** | RVC(목표 목소리 모델) — 입모양 그대로 | ~10초 | 1원 미만 |
| 4 | **+ (원하면) 말투·대본** | Whisper → LLM → GPT-SoVITS TTS → MuseTalk 1.5 립싱크 | 1~2분 | 2~4원 |
| | **합계** | | **GPU 약 3~6분** | **10~20원** |

### 4.3 실행 명령 예시 (FaceFusion 3.10.1, 공식 CUDA 이미지 안에서)

```bash
# ① 얼굴 교체 (+보정)
facefusion headless-run \
  --source-paths /data/face.jpg \
  --target-path  /data/clip.mp4 \
  --output-path  /data/out_face.mp4 \
  --processors face_swapper face_enhancer \
  --face-swapper-model hyperswap_1a_256 \
  --face-enhancer-model gfpgan_1.4 \
  --execution-providers cuda

# ② (같은 실행에 넣고 싶으면) 립싱크: 기본값 wav2lip_gan_96는 비상업 →
#    --processors face_swapper lip_syncer --lip-syncer-model edtalk_256
```
- 인자 이름(`--processors`, `--execution-providers` 등)은 3.10.1 `facefusion headless-run --help`로 한 번 확인 [3][10].
- RVC·MuseTalk·BiRefNet은 각 저장소의 추론 스크립트(또는 WebUI의 추론 탭)로 돌리고, 마지막에 `ffmpeg`로 오디오·영상 합치기.

### 4.4 인프라 — 지금 상태에서 뭘 만들어야 하나

| 항목 | 현재 | 필요 |
|---|---|---|
| SaladCloud 컨테이너 그룹 | `laim-splat-gpu` 하나(STOPPED, 스플랫 서버 이미지, RTX 3090 24GB, Low $0.127/h, disk 30GB) | **`laim-video-remake` 새 그룹 1개** |
| 이미지 | `ghcr.io/ironyporno-pixel/laim-splat-gpu` | FaceFusion 공식 `facefusion/facefusion:3.10.1-cuda`(4.36GB) 위에 RVC·BiRefNet/BEN2·MuseTalk·faster-whisper·FastAPI를 얹은 이미지(약 10~15GB, **확인 필요**) — 스플랫 때처럼 GitHub Actions로 ghcr에 빌드 |
| API | 스플랫: `POST /jobs`·`GET /jobs/{id}`·`/result` | 같은 계약으로: `POST /jobs`(video_url, face_url, voice_ref, bg_prompt, steps) → `GET /jobs/{id}` → `GET /jobs/{id}/result` |
| 저장 | 로컬 디스크만(Stop 시 소실) | 결과를 Cloudflare R2(무료 10GB)에 자동 업로드 |
| 디스크 | 30GB | **1~2분 청크 처리+중간 파일 삭제**(30분 1080p 프레임 54,000장=100GB+); 그룹 디스크 상한은 확인 필요 |
| 시작 시간 | 스플랫 때 할당+pull 4~7분 | 동일. **allocation·이미지 다운로드·컨테이너 시작은 무과금, running만 초 단위 과금** [45] |
| 무료 대안(로그인 필요) | — | Colab 무료 T4 16GB(FaceFusion·BiRefNet·MuseTalk 가능; LatentSync 1.6·Wan Animate 불가), Kaggle T4×2 주 30시간, HF ZeroGPU 하루 5분 |

### 4.5 실패 시 대비

| 증상 | 원인 | 대응 |
|---|---|---|
| CUDA/onnxruntime 오류 | CUDA 12 vs onnxruntime 버전 | 공식 `-cuda` 이미지 사용, `--execution-providers cuda`; 그래도 안 되면 10초만 CPU로 확인 |
| OOM(24GB) | LatentSync 1.6(18GB)+얼굴 동시 / 1080p 배치 | 단계별 따로 실행(프로세스 순차), 테스트는 720p로 낮춰 먼저 |
| 엉뚱한 얼굴이 바뀜 | 배경 인물까지 잡힘 | FaceFusion 얼굴 선택(face selector/reference)로 대상 지정 |
| 얼굴 뭉개짐·깜빡임 | 프레임 독립 처리·128px 한계 | face_enhancer(gfpgan_1.4) 추가, pixel boost 256/512, 시간 일관성 옵션 확인 |
| 목소리 톤이 안 바뀜 | 피치 추출·인덱스 | `rmvpe` 피치, index rate 조절, 학습 데이터 10분+ |
| Low 우선순위로 중단 | preempt(최소 30분 후) [45] | 청크 저장·재개, 또는 Medium($0.163/h)로 |
| 모델 다운로드 실패 | HF 접속 | 이미지 빌드 때 모델 미리 받아 넣기, 또는 HF 미러 |
| Stop 후 결과 사라짐 | 로컬 디스크 | 받기 전 Stop 금지·R2 자동 업로드 |

### 4.6 대표님이 지금 하실 일 — 한 줄

> **4.1의 네 가지(10초 영상 · 얼굴 사진 1장 · 목소리 샘플 10~30초 · 새 공간 사진/설명)만 채팅으로 보내 주시면 됩니다.** 그 다음은 우리가 새 컨테이너 그룹(`laim-video-remake`) 빌드 → 스타트 → 1~4단계 실행 → 결과 영상 전달까지 진행.

---

## 5. GPU 단가 비교 (2026-12-26 기준)

| 제공자 | GPU | 시간당 (USD) | 시간당 (원, ×1,335) | 과금·비고 |
|---|---|---|---|---|
| **SaladCloud Low** ★(현재 등급) | RTX 3090 24GB | **$0.127** | **약 170원** | 초 단위, running만; 최소 ~30분 후 preempt 가능 [45] |
| SaladCloud Lowest(배치) | RTX 3090 24GB | $0.090 | 약 120원 | 가장 싼 등급·가장 잘 끊김 [45] |
| SaladCloud Medium / High | RTX 3090 24GB | $0.163 / $0.200 | 218 / 267원 | [45] |
| SaladCloud Low / Lowest | RTX 4090 24GB | $0.253 / $0.160 | 338 / 214원 | High $0.44 [45] |
| SaladCloud Low / Lowest | RTX 5090 32GB | $0.367 / $0.250 | 490 / 334원 | [45] |
| SaladCloud Lowest | RTX 5060 Ti 16GB / 3080 10GB / 4070 Ti S 16GB | $0.070 / $0.060 / $0.090 | 93 / 80 / 120원 | 16GB면 FaceFusion 가능, LatentSync 1.6 불가 [45] |
| Vast.ai (마켓) | RTX 4090 24GB | 중앙값 $0.47 (최저 $0.14) | 약 627원 | 호스트가 가격 결정, interruptible 50%+ 저렴 [47][48] |
| RunPod | RTX 4090 24GB | Community $0.34 / Secure $0.89 | 454 / 1,188원 | 공식(12-15): 3090 $0.50, L4 $0.69 [49][47] |
| Modal | L4 24GB | $0.000222/GPU-초 ≈ $0.80 | 약 1,068원 | Starter $30/월 무료 크레딧, 단 **GPU엔 결제수단 필수**(우리 선불카드 거절 경험) [48] |
| Modal | L40S / A100 80GB | $1.95 / $2.50~2.69 | 2,600 / 3,340~3,590원 | [48] |

**판단**: 24GB면 **SaladCloud 3090 Low/Lowest가 최저가**이고 우리 크레딧도 거기 있다. Vast.ai는 4090 최저가가 싸지만 카드 등록·호스트 품질 변수가 있음.

---

## 6. 상용 서비스와 비교

| 무엇을 대신하나 | 서비스 | 2026-12 가격 | 30분 1편 기준 | 비고 |
|---|---|---|---|---|
| 아바타·립싱크·영상 번역 | **HeyGen** Creator $29/월(600크레딧) / Pro $49~ / Business $149~ | Avatar 6 Turbo 20cr/분(720p·1080p), 35(2K); Avatar IV Video Look 31cr/분; Avatar V 48cr/분; **영상 번역 립싱크 6cr/분(속도)·10cr/분(정밀)** [50][51] | Turbo 30분=600cr → **$29(약 3.9만 원)**; Video Look 30분=930cr → Pro $49 필요; 번역립싱크 30분=180~300cr → Creator 안에 됨 | 원본 영상의 얼굴 자체를 바꾸는 기능은 아님(아바타 생성·번역) |
| 사진 아바타 말하기 | **D-ID** Lite $5.90(10분·비상업) / Pro $29(15분·상업) / Advanced $196(100분) | Pro 25분 티어 $49, 60분 티어 $118 [52] | 30분 → **$118 티어** 또는 Pro+크레딧 | 상업 이용은 Pro부터 |
| 영상 생성·편집 | **Runway** Standard $15(625cr) / Pro $35(2,250cr) / Max $95(9,500cr) | Gen-4.5 12cr/초, API $0.12/초; Aleph 2.0(영상 편집) 140cr/5초 [53][54] | Gen-4.5 30분=21,600cr → API **$216**; Max 플랜으로 월 791초(13분) | 얼굴 교체 전용 아님 |
| 목소리 변환 | **ElevenLabs Voice Changer** | API **$0.12/분**; 웹 1,000cr/분; Creator $22/월 121,000cr [58][59] | API 30분=**$3.60(약 4,800원)**; 웹은 5분 제한(잘라야) | 얼굴·립싱크 없음 |
| 편집·자막·배경 제거 | **CapCut Pro** | ₩19,800/월(한국 웹·앱) [56]; 공식 페이지 AI 크레딧 1,200/월(기사엔 700 — 확인 필요) [55][56] | ₩19,800/월 | 고품질 얼굴 교체는 없음 |

**요약**: 오픈소스 조합 30분 **700~1,700원** vs 상용 30분 **$29~$196(약 4~26만 원)** → 값은 1/30~1/100. 대신 세팅·튜닝·실패 대응이 우리 몫이고(1회성), 상용은 0세팅·안정 품질. 첫 테스트를 오픈소스로 해 보고 품질이 아쉬우면 그때 상용 비교.

---

## 7. 위험·주의사항

### 7.1 법·윤리 — 반드시

- **본인 얼굴·본인 목소리·직접 찍은 영상**만. 타인 얼굴·목소리는 **서면 동의(용도·범위·기간·철회)** 필요. 동의 없는 딥페이크는 형사처벌 대상이 될 수 있음(특히 성적 대상물은 성폭력처벌법 등으로 중하게 처벌).
- **배우 연기 영상**: 소속사·배우 계약서의 초상권·AI 활용 조항을 먼저 확인.
- **AI 기본법 제31조(2026-01-22 시행)** [61]: ①생성형 AI 서비스 사전 고지 ②결과물이 AI 생성임을 표시 ③실제와 구분 어려운 가상 음향·영상은 **명확히 인식 가능한 방식으로 고지·표시**. 위반 시 3천만 원 이하 과태료(제43조) [61]. 다만 과기정통부는 **최소 1년 계도기간**을 두고, AI 도구를 업무·창작에 쓰는 "사용자"는 AI 사업자가 아니어서 이 조항 적용 대상이 아니라고 밝힘 [62][63]. → **개인 작업은 사용자에 해당**, 다만 라임 앱 안에 이 기능을 사용자용으로 넣으면 표시 기능이 필요.
- **YouTube**: 현실과 구분 어려운 합성·변형 콘텐츠는 공개 시 "변형되었거나 합성된 콘텐츠" 표시 의무(정책). 영상 설명·화면에 "AI 합성" 한 줄.
- 타인 사칭·명예훼손·사기·성적 콘텐츠·정치 선거 활용 금지.
- FaceFusion 자체 NSFW 필터는 "음란물만" 막는 것, **다른 불법 이용은 막아 주지 않는다** [7].

### 7.2 라이선스 — 수익화(YouTube 광고 등) 하려면 이 조합으로

| 도구 | 코드 | 모델·가중치 | 수익화·상업 시 |
|---|---|---|---|
| FaceFusion 3.10.1 | OpenRAIL-AS(OSI 오픈소스 아님, 사용 제한 있음) | `hyperswap_*` = **ResearchRAIL(기본값)** / `ghost_1/2/3_256` = **Apache-2.0** / `inswapper_128`·`simswap`·`alphaface` = **비상업** [2][7] | **`ghost_2_256`/`ghost_3_256` + `gfpgan_1.4`** |
| FaceFusion lip_syncer | — | 기본 `wav2lip_gan_96` = 비상업 → **`edtalk_256`(Apache-2.0)** [2] | `edtalk_256` |
| RVC | MIT | VCTK 기반 | OK |
| GPT-SoVITS | MIT | MIT | OK |
| CosyVoice3 · Qwen3-TTS | Apache-2.0 | Apache-2.0 | OK |
| MuseTalk 1.5 | MIT | MIT(상업 가능), 의존 모델은 각자 | OK |
| LatentSync 1.6 | Apache-2.0 | OpenRAIL++ | 제한 확인; InsightFace 얼굴 검출 의존(비상업) |
| Wav2Lip | 비상업 | **비상업**(LRS2) | 쓰지 말 것 |
| Seed-VC | GPL-3.0 | GPL-3.0 | 내부 서비스 OK, 코드 배포 시 소스 공개 |
| BiRefNet · BEN2 | MIT | MIT | OK |
| RVM | GPL-3.0 | VideoMatte240K 비상업 학습 지적 [66] | BiRefNet/BEN2로 대체 |
| ProPainter | S-Lab 1.0 **비상업** | 비상업 | 쓰지 말 것 |
| FLUX.1 Fill dev | FLUX dev **비상업** | 비상업 | FLUX.1 schnell(Apache-2.0) / Qwen-Image로 |
| Wan 2.2 Animate | Apache-2.0 | Apache-2.0 | OK(모델만 허락; 인물 권리는 별개) |
| Deep-Live-Cam | AGPL-3.0 | inswapper 비상업 | — |
| DeepFaceLab / faceswap | GPL-3.0 | 직접 학습 | — |

※ 이 표는 공개 라이선스 요약이지 법률 검토가 아니다. 모델 라이선스는 버전마다 바뀔 수 있으니(예: FaceFusion 3.9.0에 AlphaFace 추가) 수익화 직전에 한 번 더 확인.

### 7.3 기술적 한계

- 얼굴 교체는 **얼굴만**. 머리·몸·옷·체형은 그대로.
- 원본 목소리 유지(RVC)면 입모양 문제 없음. 새 대본(TTS)이면 립싱크 필수이고 MuseTalk는 256px 얼굴, LatentSync 1.6은 512px·18GB·느림.
- **깜빡임**: 프레임 단위 처리라 얼굴·배경 가장자리에 지터가 생길 수 있음 → enhancer·후처리.
- **배경 합성 티**: 조명·그림자·색온도 불일치 → 원본과 비슷한 조명·화각으로 배경을 생성하거나, 촬영 때 단색 벽+고정 카메라.
- 30분 1080p = 54,000프레임 → 중간 파일 100GB+, **청크 처리 필수**.
- Low 우선순위는 preempt 가능 → 체크포인트.
- Diffusion 계열 한국어 발음·입모양은 아직 완벽하지 않음 → 10초 테스트로 먼저 듣고 결정.
- 아카이브(유지보수 중단): Roop(2026-05), DeepFaceLab(2024-11), Seed-VC(2025-11), Supertonic 3(2026-07).

### 7.4 확인 필요(이번 조사에서 확정 못 한 것)

- FaceFusion 3090 실측 속도: 출처 간 4~9분/1분 편차 → **10초 테스트에서 직접 잰다**.
- LatentSync 1.6의 3090 속도(공식 수치 없음).
- GPT-SoVITS VRAM 공식 수치.
- 새 컨테이너 그룹 이미지 크기(10~15GB 추정)·디스크 상한(현재 30GB).
- CapCut AI 크레딧 수치(공식 1,200 vs 기사 700).
- D-ID 30분 티어 구성.
- ProPainter 처리 시간 실측치.

---

## 8. 참고 링크 (2026-12-26 확인)

**얼굴 교체**
1. FaceFusion GitHub — https://github.com/facefusion/facefusion
2. FaceFusion Licenses (모델별 라이선스) — https://docs.facefusion.io/introduction/licenses
3. FaceFusion Lip Syncer CLI — https://docs.facefusion.io/usage/cli-arguments/processors/lip-syncer
4. FaceFusion Changelog (3.10.1, 2026-12-19) — https://docs.facefusion.io/introduction/changelog
5. FaceFusion Docker — https://docs.facefusion.io/usage/run-with-docker · https://hub.docker.com/r/facefusion/facefusion/tags
6. FaceFusion 홈 (HyperSwap 설명) — https://facefusion.io/
7. jutsustudio — FaceFusion Install Guide (2026-11-01, 갱신 12-07) — https://jutsustudio.com/blog/facefusion/
8. Viro — Open-source face swap video (2026-12-17) — https://virotok.com/blog/open-source-face-swap-video/
9. WaveSpeed — Open Source Face Swap Software (2026-06-04) — https://wavespeed.ai/blog/posts/open-source-face-swap-software/
10. Clore.ai — FaceFusion guide — https://docs.clore.ai/guides/face-and-identity/facefusion
11. Toxigon — Advanced FaceFusion Techniques (2026-04-16) — https://toxigon.com/advanced-facefusion-techniques-for-pro-users
12. heyuan110 — FaceFusion Guide — https://www.heyuan110.com/posts/ai/2024-10-16-facefusion/
13. InsightFace README (License) — https://github.com/deepinsight/insightface
14. VisoMaster — Face Swap Models Compared (2026-10-12) — https://visomaster.studio/blog/face-swap-models-compared

**목소리·TTS**
15. RVC GitHub — https://github.com/RVC-Project/Retrieval-based-Voice-Conversion-WebUI
16. RVC Releases 2.3.260718 — https://github.com/rvc-project/retrieval-based-voice-conversion-webui/releases
17. VoiceFinch — RVC Voice Model guide (2026-10-02) — https://voicefinch.com/en/blog/rvc-voice-model
18. Clore.ai — RVC Voice Clone guide — https://docs.clore.ai/guides/audio-and-voice/rvc-voice-clone
19. CloudGPU — Seed-VC V2 install and run (2026-11-13) — https://cloudgpu.app/guides/how-to-run-seed-vc-voice-conversion-on-a-cloud-gpu
20. Seed-VC GitHub — https://github.com/Plachtaa/seed-vc
21. Seed-VC EVAL — https://github.com/sheiy/seed-vc/blob/main/EVAL.md
22. NexGPU — Seed-VC self-hosting & VRAM guide — https://nexgpu.net/en/models/seed-vc/
23. ddakit — 한국어 제로샷 TTS 모델 비교 — https://ddakit.com/en/zeroshot-tts/models/
24. QCAI — 한국어 TTS 오픈소스 추천 2026 (2026-11-30) — https://qcai.kr/local-korean-open-source-tts-comparison/
25. 모두보이스 — 한국어 TTS 10모델 총정리 (2026-11-26) — https://moduvoice.com/blog/research-korean-tts-10-models-summary
26. Dopping — 무료 TTS 오픈소스 7종 한국어·라이선스 (2026-11-06) — https://doppingcastle.com/en/free-tts-open-source-korean/
27. Whisper large-v3-turbo (HF) — https://huggingface.co/openai/whisper-large-v3-turbo
28. DoesItRun — Whisper large-v3-turbo — https://doesitrun.ai/models/whisper-large-v3-turbo/
29. jutsustudio — Open-Source Lip Sync Models (2026-11-01) — https://jutsustudio.com/blog/open-source-lip-sync/
30. Tomodahinata — AI Lip-Sync Model Selection Guide 2026 (2026-06-25) — https://tomodahinata.com/en/blog/ai-lip-sync-talking-head-model-selection-guide-2026
31. MuseTalk AI — MuseTalk 1.5 vs Wav2Lip, RTX 3090 (2026-10-16) — https://musetalkai.com/musetalk-vs-wav2lip/
32. MuseTalk AI — Real-Time Timing (2026-10-14) — https://musetalkai.com/musetalk-real-time-timing/
33. SadTalker — Open-Source Digital Human (2026-11-23) — https://sadtalker.ai/open-source-digital-human

**전신 교체·배경**
34. Wan2.2-Animate-14B (HF) — https://huggingface.co/Wan-AI/Wan2.2-Animate-14B
35. ComfyUI Wan2.2 Animate docs — https://docs.comfy.org/tutorials/video/wan/wan2-2-animate
36. iimagined — Wan 2.2 Animate 튜토리얼 (2026-05-08, 갱신 10-13) — https://iimagined.ai/blog/wan-2-2-animate-tutorial-2026
37. Wan2.2-Animate-2-14B Distilled 4step int8, RTX 3090 측정 (2026-12-08) — https://radar-huggingface.686f6c61.dev/en/models/yashikota-wan2-2-animate-2-14b-distilled-4step-int8
38. RunAIHome — Wan GPU Guide (2026-06-03, 갱신 12-16) — https://runaihome.com/blog/wan-video-local-ai-gpu-guide-2026/
39. ModelsThatRun — BiRefNet — https://modelsthatrun.dev/models/birefnet/
40. BEN2 GitHub — https://github.com/PramaLLC/BEN2
41. shiccup — Local AI model comparison (2026-12-24) — https://shiccup.com/models
42. RobustVideoMatting GitHub — https://github.com/PeterL1n/RobustVideoMatting
43. ProPainter GitHub — https://github.com/sczhou/ProPainter
44. FLUX GitHub (라이선스) — https://github.com/black-forest-labs/flux

**GPU 가격**
45. SaladCloud Pricing — https://salad.com/pricing/
46. AI in the Wild — SaladCloud pricing (2026-12-11) — https://aiinthewild.com/tools/saladcloud/
47. AskGPU — Rent a GPU (2026-12-03) — https://askgpu.com/rent-gpu-for-ai/
48. CloudPick — GPU Cloud Pricing Comparison (2026-12-12) — https://cloudpick.dev/gpu-cloud-pricing-comparison/
49. RunPod Pricing (2026-12-15) — https://www.runpod.io/pricing

**상용 서비스**
50. HeyGen Help — Credit-Based Pricing Plans (2026-12-26) — https://help.heygen.com/en/articles/15125761-heygen-credit-based-pricing-plans-subscriptions-explained
51. HeyGen Help — How to Use Credits — https://help.heygen.com/en/articles/15126059-how-to-use-credits-on-heygen
52. AiPlanly — D-ID 가격 2026-12 (2026-11-28) — https://www.aiplanly.com/ko/tool/d-id/
53. Runway Pricing — https://runway.com/pricing
54. Runway Dev Pricing — https://dev.runway.com/pricing
55. CapCut Pricing (KR) — https://www.capcut.com/ko-kr/pricing
56. AiPlanly — CapCut Pro 가격 정리 (2026-12-01) — https://www.aiplanly.com/ko/magazine/capcut-pro-price/
58. ElevenLabs Pricing — https://elevenlabs.io/pricing
59. ElevenLabs API Pricing — https://elevenlabs.io/pricing/api
60. ElevenLabs Voice Changer docs — https://elevenlabs.io/docs/eleven-creative/playground/voice-changer

**그 밖에**
64. iMideo — How Face Swap Video Works, Frame by Frame (2026-05-18) — https://imideo.io/posts/face-swap-video-frame-by-frame-explained
65. Goodlisticle — Open Source Face Swap Tools 8개 비교 라이선스 (2026-12-14) — https://goodlisticle.com/blog/open-source-face-swap-tools
66. Milliframe — Video matting models and APIs (2026-11-29) — https://milliframe.com/compare/video-matting-models

**환율·법령**
57. 주달 원/달러 (2026-12-26 06:55, 1,332.8원) — https://www.judal.co.kr/usMarket/8/fx · 연합인포맥스 (07:59, 1,339.4원) — https://ksureapi.einfomax.co.kr/datafeed/ksure/fxview?id=20261226075924964
61. AI 기본법 제31조 (law.go.kr) — https://www.law.go.kr/LSW/lsInfoR.do?efYd=20260122&lsiSeq=282791
62. 대한민국 정책브리핑 — AI기본법 22일 시행 (2026-01-21) — https://www.korea.kr/news/policyNewsView.do?newsId=148958380
63. MSIT — AI Transparency Guidelines (2026-02-25) — https://www.msit.go.kr/eng/bbs/view.do?bbsSeqNo=42&nttSeqNo=1215
