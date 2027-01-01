// 실행: node --experimental-strip-types --test tests/homeLiveCall.test.mjs
// 홈 AI 시트 — 186pt 오브(1.5×) · 채팅 전용(빠른 실행/요즘 올라온 구인 제거) · AI 비서 실시간 음성 통화(상태 기계 · 레벨 · 토큰)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  HOME_CALL_OPENING_DELAY_MS,
  HOME_CALL_OPENING_TEXT,
  HOME_CALL_WEB_MESSAGE,
  aiAudioLevelFromPcm,
  homeCallClock,
  homeCallStatusHint,
  homeCallStatusLabel,
  homeCallTargetLevel,
  homeLiveTokenErrorMessage,
  isHomeCallLive,
  nextHomeCallState,
  pcm16Rms,
  pcmLevelFromRms,
  smoothHomeCallLevel,
} from '../src/domain/homeLiveCall.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

/* ─────────────────────────── 상태 기계 ─────────────────────────── */

test('통화 상태 기계 — 연결 → 듣기 → 말하기 → 듣기 · 오류 · 종료', () => {
  assert.equal(nextHomeCallState('idle', 'connect'), 'connecting');
  assert.equal(nextHomeCallState('connecting', 'connected'), 'listening');
  assert.equal(nextHomeCallState('listening', 'ai_start'), 'speaking');
  assert.equal(nextHomeCallState('speaking', 'ai_done'), 'listening');
  assert.equal(nextHomeCallState('speaking', 'interrupted'), 'listening');
  assert.equal(nextHomeCallState('connecting', 'fail'), 'error');
  assert.equal(nextHomeCallState('listening', 'fail'), 'error');
  assert.equal(nextHomeCallState('error', 'connect'), 'connecting', '오류 뒤 전화 버튼으로 다시 연결');
  assert.equal(nextHomeCallState('speaking', 'hangup'), 'idle');
  // 잘못된 전이는 현재 상태를 그대로 둔다
  assert.equal(nextHomeCallState('idle', 'connected'), 'idle');
  assert.equal(nextHomeCallState('listening', 'ai_done'), 'listening');
  assert.equal(nextHomeCallState('connecting', 'ai_start'), 'connecting');
  assert.equal(nextHomeCallState('idle', 'fail'), 'idle');
  // 통화 중 판정 — 입력줄 대신 통화 조작줄을 보여 줄 상태
  assert.equal(isHomeCallLive('connecting'), true);
  assert.equal(isHomeCallLive('listening'), true);
  assert.equal(isHomeCallLive('speaking'), true);
  assert.equal(isHomeCallLive('error'), false);
  assert.equal(isHomeCallLive('idle'), false);
});

test('통화 문구 — 연결 중… / 듣고 있어요 / 말하는 중 · 경과 시간 · 안내', () => {
  assert.equal(homeCallStatusLabel('connecting'), '연결 중…');
  assert.equal(homeCallStatusLabel('listening'), '듣고 있어요');
  assert.equal(homeCallStatusLabel('speaking'), '말하는 중');
  assert.equal(homeCallStatusLabel('error'), '연결이 끊겼어요');
  assert.equal(homeCallStatusLabel('idle'), '');
  assert.equal(homeCallStatusHint('listening', false), '편하게 말을 걸어 보세요');
  assert.equal(homeCallStatusHint('listening', true), '마이크가 꺼져 있어요');
  assert.equal(homeCallStatusHint('connecting', false), 'AI 비서와 연결하고 있어요');
  assert.equal(homeCallClock(0), '00:00');
  assert.equal(homeCallClock(75_000), '01:15');
  assert.ok(HOME_CALL_OPENING_TEXT.includes('인사'));
  assert.ok(
    HOME_CALL_OPENING_TEXT.includes('"안녕하세요! 현장비서 라임이에요. 오늘은 어떤 거 도와드릴까요?"'),
    '첫 인사는 대표님이 정한 문장 그대로',
  );
  assert.ok(HOME_CALL_OPENING_TEXT.includes('상냥하고 친근하게'));
  assert.ok(HOME_CALL_OPENING_DELAY_MS >= 0 && HOME_CALL_OPENING_DELAY_MS <= 1500);
  assert.ok(HOME_CALL_WEB_MESSAGE.includes('아이폰'));
});

/* ─────────────────────────── 오브 레벨 (PCM16 RMS) ─────────────────────────── */

function pcm16Of(amplitude, samples) {
  const out = new Uint8Array(samples * 2);
  for (let i = 0; i < samples; i++) {
    const v = i % 2 === 0 ? amplitude : -amplitude;
    const raw = v & 0xffff;
    out[i * 2] = raw & 0xff;
    out[i * 2 + 1] = (raw >> 8) & 0xff;
  }
  return out;
}

test('PCM16 RMS → 레벨 0~1 — 무음 0 · 큰 소리일수록 1에 가깝다 · dBFS 정규화', () => {
  assert.equal(pcm16Rms(new Uint8Array(0)), 0);
  assert.equal(pcm16Rms(pcm16Of(0, 160)), 0);
  assert.equal(pcmLevelFromRms(0), 0);
  assert.equal(pcmLevelFromRms(-5), 0);
  assert.equal(pcmLevelFromRms(Number.NaN), 0);
  assert.equal(pcmLevelFromRms(32768), 1);
  const quiet = pcmLevelFromRms(pcm16Rms(pcm16Of(400, 320)));
  const loud = pcmLevelFromRms(pcm16Rms(pcm16Of(9000, 320)));
  assert.ok(loud > quiet, `큰 소리(${loud}) > 작은 소리(${quiet})`);
  assert.ok(loud > 0.7 && loud <= 1, '큰 소리는 0.7 이상');
  assert.ok(quiet >= 0 && quiet < 0.5, '작은 소리는 0.5 미만');
  // AI 오디오 조각(base64 → 디코딩된 PCM 바이트)도 같은 정규화를 쓴다
  assert.equal(aiAudioLevelFromPcm(pcm16Of(0, 160)), 0);
  assert.ok(aiAudioLevelFromPcm(pcm16Of(12000, 320)) > 0.8);
  // 홀수 꼬리 바이트는 무시한다
  assert.equal(pcm16Rms(new Uint8Array([0, 0, 7])), 0);
});

test('통화 레벨 — 듣는 중엔 내 목소리 · 말하는 중엔 AI 목소리 · 연결 중엔 0 · 비대칭 스무딩', () => {
  assert.equal(homeCallTargetLevel('listening', 0.6, 0.9), 0.6);
  assert.equal(homeCallTargetLevel('speaking', 0.6, 0.9), 0.9);
  assert.equal(homeCallTargetLevel('connecting', 0.6, 0.9), 0);
  assert.equal(homeCallTargetLevel('idle', 1, 1), 0);
  assert.equal(homeCallTargetLevel('listening', -3, 0), 0, '범위 밖은 0으로 클램프');
  // 상승(attack)이 하강(release)보다 빠르다
  const up = smoothHomeCallLevel(0, 1, 80);
  const down = 1 - smoothHomeCallLevel(1, 0, 80);
  assert.ok(up > down, `up ${up} > down ${down}`);
  assert.ok(up > 0 && up < 1);
  assert.equal(smoothHomeCallLevel(undefined, undefined, 80), 0);
});

/* ─────────────────────────── 토큰 오류 문구 ─────────────────────────── */

test('토큰 오류 → 한국어 안내 — 상태별 · 서버 code 별 · 재시도 유도', () => {
  assert.ok(homeLiveTokenErrorMessage(429).includes('10분'));
  assert.ok(homeLiveTokenErrorMessage(503).includes('준비 중'));
  assert.ok(homeLiveTokenErrorMessage(502, 'gemini_timeout').includes('시간 안에'));
  assert.ok(homeLiveTokenErrorMessage(502, 'gemini_unreachable').includes('연결하지 못했어요'));
  assert.ok(homeLiveTokenErrorMessage(0, 'timeout').includes('20초'));
  assert.ok(homeLiveTokenErrorMessage(0, 'network_error').includes('인터넷'));
  assert.ok(homeLiveTokenErrorMessage(400).includes('정보를 읽지 못했어요'));
  assert.equal(homeLiveTokenErrorMessage(422, undefined, '서버가 준 문장'), '서버가 준 문장');
  assert.ok(homeLiveTokenErrorMessage(500).includes('500'));
});

/* ─────────────────────────── 화면 — 186pt 오브 · 채팅 전용 ─────────────────────────── */

test('히어로 오브 186pt(기존 124pt 의 1.5배) · halo 292~304 · 키보드 열림 시 132~140pt 축소', () => {
  const sheet = read('src/components/HomeCommandSheet.tsx');
  const size = /const HERO_ORB_SIZE = (\d+);/.exec(sheet);
  assert.ok(size, 'HERO_ORB_SIZE');
  assert.equal(+size[1], 186);
  assert.equal(+size[1], Math.round(124 * 1.5));
  const halo = /const HERO_ORB_HALO = (\d+);/.exec(sheet);
  assert.ok(halo && +halo[1] >= 292 && +halo[1] <= 304, 'halo 292~304: ' + (halo && halo[1]));
  const stage = /const HERO_ORB_STAGE_H = (\d+);/.exec(sheet);
  assert.ok(stage && +stage[1] >= 230 && +stage[1] <= 270, 'stage: ' + (stage && stage[1]));
  const compact = /const HERO_ORB_COMPACT_SCALE = ([\d.]+);/.exec(sheet);
  assert.ok(compact, 'HERO_ORB_COMPACT_SCALE');
  const compactPt = 186 * +compact[1];
  assert.ok(compactPt >= 132 && compactPt <= 140, '키보드 열림 오브 132~140pt: ' + compactPt.toFixed(1));
  assert.ok(sheet.includes('compact={kbHeight > 0}'));
  assert.ok(sheet.includes('const compactSv = useSharedValue(compact ? 1 : 0);'));
  assert.ok(sheet.includes('height: mixv(HERO_ORB_STAGE_H, HERO_ORB_STAGE_COMPACT_H, compactSv.value)'));
  // 등장 스프링 · 닫힘 역모션 · 3.7초 호흡 · 생각 펄스 유지
  assert.ok(sheet.includes('withSpring(1, HERO_ORB_SPRING)'));
  assert.ok(sheet.includes('withTiming(0, { duration: HERO_ORB_EXIT_MS'));
  const half = /const HERO_BREATH_HALF_MS = (\d+);/.exec(sheet);
  assert.ok(half && +half[1] * 2 >= 3200 && +half[1] * 2 <= 4200);
  assert.ok(sheet.includes('HERO_THINK_HALF_MS'));
  // 통화 중 레벨 반응 — 훅이 스무딩한 callLevel 을 그대로 따라간다
  assert.ok(sheet.includes('callState={call.state}'));
  assert.ok(sheet.includes('callLevel={call.level}'));
  assert.ok(sheet.includes('callLevelLive={call.levelLive}'));
});

test('채팅 전용 — 빠른 실행 · 요즘 올라온 구인 완전 제거 · 통화 버튼 · 통화 조작줄', () => {
  const sheet = read('src/components/HomeCommandSheet.tsx');
  const jsxStart = sheet.indexOf('  return (\n    <Modal visible={visible} transparent');
  const jsxEnd = sheet.indexOf('const styles = themedStyles(');
  assert.ok(jsxStart > 0 && jsxEnd > jsxStart);
  const jsx = sheet.slice(jsxStart, jsxEnd);
  assert.ok(!sheet.includes('빠른 실행'), '빠른 실행 섹션 제거');
  assert.ok(!sheet.includes('요즘 올라온 구인'), '요즘 올라온 구인 섹션 제거');
  assert.ok(!sheet.includes('QUICK_ACTIONS'), 'QUICK_ACTIONS 제거');
  assert.ok(!sheet.includes('QuickId'), 'QuickId 제거');
  assert.ok(!sheet.includes('pressQuick'), 'pressQuick 제거');
  assert.ok(!jsx.includes('recentJobs'), '최근 구인 목록 렌더 제거');
  assert.ok(!sheet.includes('styles.tile'), '빠른 실행 타일 스타일 제거');
  // 아래 입력줄 — 텍스트 · 마이크 · 전화 버튼
  assert.ok(sheet.includes('placeholder="무엇이든 말하거나 검색..."'));
  assert.ok(sheet.includes('accessibilityLabel={isRecordingUi ? \'녹음 멈추기\' : \'음성으로 말하기\'}'));
  assert.ok(sheet.includes('accessibilityLabel="AI 비서와 실시간 통화"'));
  assert.ok(jsx.includes('name="call"'));
  assert.ok(sheet.includes('onPress={onCallPress}'));
  // 통화 조작줄 — 음소거 · 안내 · 빨간 통화 종료
  assert.ok(sheet.includes('accessibilityLabel={call.muted ? \'마이크 음소거 해제\' : \'마이크 음소거\'}'));
  assert.ok(sheet.includes('accessibilityLabel="통화 종료"'));
  assert.ok(sheet.includes('styles.hangupBtn'));
  assert.ok(sheet.includes('backgroundColor: RED'));
  assert.ok(sheet.includes("rotate: '135deg'"));
  // 186pt 오브가 입력줄보다 먼저(위)에 온다
  assert.ok(sheet.indexOf('<VoiceReactiveOrb') < sheet.indexOf('{/* 검색 · 음성 입력 */}'));
  // 열자마자 키보드를 띄우지 않는다 (186pt 오브를 온전히 보여 준다)
  assert.ok(!sheet.includes('inputRef.current?.focus()'));
});

test('대화(채팅) 영역 — 말풍선 · 제출한 검색 결과 스냅샷 · 통화 자막 · 빈 상태 안내', () => {
  const sheet = read('src/components/HomeCommandSheet.tsx');
  assert.ok(sheet.includes('type ChatItem = {'));
  assert.ok(sheet.includes("role: 'user' | 'ai';"));
  assert.ok(sheet.includes('const [chatItems, setChatItems] = useState<ChatItem[]>([]);'));
  assert.ok(sheet.includes('{chatItems.map((item) => ('));
  assert.ok(sheet.includes('styles.bubbleRow'));
  assert.ok(sheet.includes('styles.bubbleUser'));
  assert.ok(sheet.includes('styles.bubbleAi'));
  assert.ok(sheet.includes('renderHitRows(item.hits)'));
  assert.ok(sheet.includes('const submitQuery = () => {'));
  assert.ok(sheet.includes('onSubmitEditing={submitQuery}'));
  // 통화 자막 — 살아 있는 자막 + 턴이 끝나면 대화에 남긴다
  assert.ok(sheet.includes('{call.userCaption ? ('));
  assert.ok(sheet.includes('{call.aiCaption ? ('));
  assert.ok(sheet.includes('useHomeLiveCall({ voice: voiceId, context: callContext, onExchange: handleCallExchange })'));
  // 통화 중에만 마이크 스트림(LiveMicStreamer)을 마운트한다
  assert.ok(sheet.includes("import { LiveMicStreamer } from './LiveMicStreamer';"));
  assert.ok(sheet.includes('{call.micMounted ? ('));
  assert.ok(sheet.includes('ref={call.micRef}'));
  assert.ok(sheet.includes('active={call.micActive}'));
  assert.ok(sheet.includes('onBuffer={call.onMicBuffer}'));
  // 빈 상태 — 짧은 안내 두 줄
  assert.ok(sheet.includes('무엇이든 말하거나 검색해 보세요.'));
  assert.ok(sheet.includes('전화 버튼을 누르면 AI 비서와 통화할 수 있어요.'));
  assert.ok(sheet.includes('styles.emptyChat'));
  // 기존 기능 유지 — 규칙 파서 · AI 해석 · 받아쓰기 · 제안 카드
  assert.ok(sheet.includes('parseHomeCommand'));
  assert.ok(sheet.includes('apiHomeCommand'));
  assert.ok(sheet.includes('apiHomeTranscribe'));
  assert.ok(sheet.includes('styles.proposalCard'));
  assert.ok(sheet.includes('filterMatches.items.map'));
});

test('스킨 3종 · 동작 줄이기 존중 — 흰 라임/어두운 유리 색 유지 · reduceMotion 분기', () => {
  const sheet = read('src/components/HomeCommandSheet.tsx');
  assert.ok(sheet.includes("if (getThemeSkin() === 'white-lime')"));
  assert.ok(sheet.includes("sheetBg: '#FDFAF4'"));
  assert.ok(sheet.includes("sheetBg: '#0A0F0C'"));
  assert.ok(sheet.includes('const tone = commandTone();'));
  // 새 요소도 모두 tone.* 토큰만 쓴다 (JSX 에 SPATIAL 고정 다크 색 없음)
  const jsxStart = sheet.indexOf('  return (\n    <Modal visible={visible} transparent');
  const jsxEnd = sheet.indexOf('const styles = themedStyles(');
  assert.ok(!/SPATIAL\./.test(sheet.slice(jsxStart, jsxEnd)));
  assert.ok(sheet.includes('useReduceMotion'));
  // 통화 중 레벨도 reduceMotion 이면 0 으로 멈춘다
  assert.ok(sheet.includes('if (reduceMotion) {\n        lvl.value = 0;\n        return;\n      }'));
  assert.ok(sheet.includes('callActive'));
  assert.ok(sheet.includes('normalizeMeteringDb'));
});

/* ─────────────────────────── AI 비서 목소리 5종 선택 (2027-01-01) ─────────────────────────── */

test('AI 비서 목소리 5종 — 헤더 알약 · 목록 패널 · 저장 · useHomeLiveCall 연결', () => {
  const sheet = read('src/components/HomeCommandSheet.tsx');
  const hook = read('src/hooks/useHomeLiveCall.ts');
  const domain = read('src/domain/homeLiveCall.ts');
  // 기본 '맑은 상담원'(ko-kr-csagent-9) · 홈 전용 저장 키(laim:home:live-voice:v1)
  assert.ok(sheet.includes("import AsyncStorage from '@react-native-async-storage/async-storage';"));
  assert.ok(sheet.includes('const [voiceId, setVoiceId] = useState<string>(HOME_LIVE_DEFAULT_VOICE_ID);'));
  assert.ok(sheet.includes('HOME_LIVE_VOICE_STORAGE_KEY'));
  assert.ok(sheet.includes('resolveHomeLiveVoiceId(stored)'));
  assert.ok(sheet.includes('AsyncStorage.setItem(HOME_LIVE_VOICE_STORAGE_KEY, next)'));
  assert.ok(sheet.includes('homeLiveVoiceOptionById(voiceId)'));
  // 고른 목소리가 토큰 요청까지 이어진다 — useHomeLiveCall({ voice }) → apiHomeLiveToken(voice, context)
  assert.ok(sheet.includes('useHomeLiveCall({ voice: voiceId, context: callContext, onExchange: handleCallExchange })'));
  assert.ok(hook.includes('voice?: string;'));
  assert.ok(hook.includes('apiHomeLiveToken(voiceRef.current, contextRef.current)'));
  // 헤더 왼쪽 알약 — 닫기(×) 반대쪽 · 지금 목소리 짧은 이름 + chevron
  const headRow = sheet.slice(sheet.indexOf('<View style={styles.headRow}>'), sheet.indexOf('{/* AI 비서 목소리 고르기'));
  assert.ok(headRow.includes('testID="voice-pill"'));
  assert.ok(headRow.includes('{voiceOption.shortName}'));
  assert.ok(headRow.includes("voiceMenuOpen ? 'chevron-up' : 'chevron-down'"));
  assert.ok(headRow.indexOf('styles.voicePill') < headRow.indexOf('styles.headClose'), '알약은 닫기 버튼보다 먼저(왼쪽)');
  // 5종 목록 — 번호 · 짧은 이름 · 설명 · 기본 태그 · 활성 체크
  assert.ok(sheet.includes('testID="voice-panel"'));
  assert.ok(sheet.includes('HOME_LIVE_VOICE_OPTIONS.map((opt, idx) => {'));
  assert.ok(sheet.includes('testID={`voice-option-${opt.id}`}'));
  assert.ok(sheet.includes('{opt.shortName}'));
  assert.ok(sheet.includes('{opt.description}'));
  assert.ok(sheet.includes('{opt.isDefault ? ('));
  assert.ok(sheet.includes('name="checkmark-circle"'));
  assert.ok(sheet.includes('accessibilityState={{ selected: active }}'));
  assert.ok(sheet.includes('onPress={() => selectVoice(opt.id)}'));
  // 통화 중(idle 이외)에는 목소리를 바꿀 수 없다 — 알약 잠금 · 패널 닫힘
  assert.ok(domain.includes("export function isHomeVoicePickerLocked(state: HomeCallState): boolean {\n  return state !== 'idle';\n}"));
  assert.ok(sheet.includes('const voiceLocked = isHomeVoicePickerLocked(call.state);'));
  assert.ok(sheet.includes('disabled={voiceLocked}'));
  assert.ok(sheet.includes('{voiceMenuOpen && !voiceLocked ? ('));
  assert.ok(sheet.includes('if (voiceLocked) setVoiceMenuOpen(false);'));
  assert.ok(sheet.includes("name={voiceLocked ? 'lock-closed' : 'headset-outline'}"));
});

/* ─────────────────────────── 실시간 통화 훅 · API 클라이언트 ─────────────────────────── */

test('useHomeLiveCall — Gemini Live 1 음성 전용 · 반이중 · 이어 재생 · 정리', () => {
  const hook = read('src/hooks/useHomeLiveCall.ts');
  assert.ok(hook.includes('apiHomeLiveToken'));
  assert.ok(hook.includes('buildLiveWebSocketUrl'));
  assert.ok(hook.includes("buildLiveSetupMessage()"));
  assert.ok(hook.includes('buildLiveAudioMessage(chunk.pcmBase64, LIVE_AUDIO_INPUT_RATE)'));
  assert.ok(hook.includes('pcmChunkFromStream(buffer.data, buffer.sampleRate, buffer.channels, LIVE_AUDIO_INPUT_RATE)'));
  assert.ok(hook.includes('readLiveSocketFrameText'));
  assert.ok(hook.includes('parseLiveServerMessage'));
  assert.ok(hook.includes('createAudioPlaylist'));
  assert.ok(hook.includes('buildPcmWavBytes(pcm, sampleRate, 1)'));
  assert.ok(hook.includes('LIVE_MIC_RESUME_DELAY_MS'));
  assert.ok(hook.includes('LIVE_SETUP_TIMEOUT_MS'));
  assert.ok(hook.includes('scheduleMicRearm'));
  assert.ok(hook.includes('stopMicNow'));
  assert.ok(hook.includes('liveSocketCloseMessage'));
  assert.ok(hook.includes('redactLiveSecret'));
  assert.ok(hook.includes('AppState.addEventListener'));
  // 언마운트 정리 — 마이크 정지 · WS 닫기 · 재생 정지 · 오디오 세션 원복
  assert.ok(hook.includes('ws.onopen = null;'));
  assert.ok(hook.includes('ws.onmessage = null;'));
  assert.ok(hook.includes('clearPlayback();'));
  assert.ok(hook.includes("allowsRecording: false, playsInSilentMode: true, interruptionMode: 'doNotMix'"));
  // 오브 레벨 — 듣는 중엔 마이크 RMS · 말하는 중엔 AI 출력 파형
  assert.ok(hook.includes('pcmLevelFromRms(chunk.rms)'));
  assert.ok(hook.includes('aiAudioLevelFromPcm(chunk)'));
  assert.ok(hook.includes('homeCallTargetLevel'));
  assert.ok(hook.includes('smoothHomeCallLevel'));
  // 새 네이티브 모듈·새 패키지 없음
  assert.ok(!hook.includes('expo-av'));
  assert.ok(!hook.includes('expo-camera'));
  assert.ok(!hook.includes('new NativeModule'));
  // 웹에서는 앱 전용 안내로 정리
  assert.ok(hook.includes("Platform.OS === 'web'"));
  assert.ok(hook.includes('HOME_CALL_WEB_MESSAGE'));
});

test('apiHomeLiveToken — POST /api/home/live-token · voice 화이트리스트 · context 다듬기 · 오류 문구', () => {
  const client = read('src/api/client.ts');
  assert.ok(client.includes('export async function apiHomeLiveToken('));
  assert.ok(client.includes("request<HomeLiveTokenResponse>('/home/live-token'"));
  assert.ok(client.includes('buildLiveTokenVoicePayload(voice)'));
  assert.ok(client.includes('homeLiveTokenErrorMessage(err.status, err.code, err.message)'));
  assert.ok(client.includes("token.startsWith('auth_tokens/')"));
  assert.ok(client.includes('userName ≤24자 · dong ≤20자'));
  // 공유 마이크 스트림 — 매핑 코치에서 떼어 낸 조각을 두 화면이 함께 쓴다
  const modal = read('src/components/GeminiLiveCoachModal.tsx');
  const mic = read('src/components/LiveMicStreamer.tsx');
  assert.ok(modal.includes("from '@/components/LiveMicStreamer'"));
  assert.ok(!modal.includes('const LiveMicStreamer = React.forwardRef'));
  assert.ok(mic.includes('export const LiveMicStreamer = React.forwardRef'));
  assert.ok(mic.includes('export function hasNativeAudioStream'));
  assert.ok(mic.includes('export type LiveMicHandle'));
});

/* ─────────────────────────── 새 요소 색 대비 (tone 토큰 계산) ─────────────────────────── */

function parseColor(c) {
  if (c.startsWith('#')) {
    const n = parseInt(c.slice(1), 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  const m = /rgba?\(([^)]+)\)/.exec(c);
  const p = m[1].split(',').map(Number);
  return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 };
}
function over(f, b) {
  const a = f.a + b.a * (1 - f.a);
  return { r: (f.r * f.a + b.r * b.a * (1 - f.a)) / a, g: (f.g * f.a + b.g * b.a * (1 - f.a)) / a, b: (f.b * f.a + b.b * b.a * (1 - f.a)) / a, a };
}
function lum(c) {
  const f = (v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}
function ratio(fg, bg) {
  const l1 = lum(fg);
  const l2 = lum(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test('새 통화 UI 색 대비 — 빨간 통화 버튼 위 흰 아이콘 · 상태 알약 · 말풍선 · 입력줄 (3스킨 ≥ 기준)', () => {
  const tokens = read('src/theme/tokens.ts');
  const spatial = read('src/theme/spatial.ts');
  // 토큰 값이 실제 팔레트에 있는지 (값이 바뀌면 이 테스트가 먼저 알려 준다)
  for (const v of ["limeInk: '#365C00'", "limeDim: 'rgba(170,215,30,0.26)'", "ink: '#1C1810'", "ink2: '#352E21'", "lime: '#B6EE14'", "onLime: '#17140A'"]) {
    assert.ok(tokens.includes(v), 'tokens.ts: ' + v);
  }
  assert.ok(spatial.includes("limeSoft: '#D8FF7E'"));
  const sheet = read('src/components/HomeCommandSheet.tsx');
  const RED = '#FF5A50';
  assert.ok(sheet.includes(`const RED = '${RED}';`));

  const darkSheet = parseColor('#0A0F0C');
  const lightSheet = over(parseColor('rgba(253,250,244,0.97)'), parseColor('#F3EEE1'));
  const dark = (c) => over(parseColor(c), darkSheet);
  const light = (c) => over(parseColor(c), lightSheet);

  const pairs = [
    ['흰 아이콘 on 빨간 통화 버튼(white on RED)', parseColor('#FFFFFF'), parseColor(RED), 3.0],
    ['dark 상태 알약 글씨(limeSoft on softLimeBg)', parseColor('#D8FF7E'), dark('rgba(200,255,62,0.075)'), 4.5],
    ['dark 상태 알약 시간(lime on softLimeBg)', parseColor('#C8FF3E'), dark('rgba(200,255,62,0.075)'), 4.5],
    ['dark AI 말풍선(text on cardPlainBg)', parseColor('#FFFFFF'), dark('rgba(255,255,255,0.05)'), 4.5],
    ['dark 내 말풍선(text on limeDim)', parseColor('#FFFFFF'), dark('rgba(200,255,62,0.13)'), 4.5],
    ['dark 통화줄 안내(text2 on inputBg)', parseColor('rgba(255,255,255,0.80)'), dark('rgba(255,255,255,0.055)'), 4.5],
    ['dark 빈 대화 안내(text3 on sheetBg)', parseColor('rgba(255,255,255,0.58)'), darkSheet, 4.5],
    ['white-lime 상태 알약(limeInk on softLimeBg)', parseColor('#365C00'), light('rgba(170,215,30,0.16)'), 4.5],
    ['white-lime 내 말풍선(ink on limeDim)', parseColor('#1C1810'), light('rgba(170,215,30,0.26)'), 4.5],
    ['white-lime 통화줄 안내(ink2 on surface2)', parseColor('#352E21'), light('#FFFFFF'), 4.5],
    ['white-lime 빈 대화 안내(ink3 on sheetBg)', parseColor('#4E4535'), lightSheet, 4.5],
  ];
  for (const [name, fg, bg, min] of pairs) {
    const r = ratio(fg, bg);
    assert.ok(r >= min, `${name}: ${r.toFixed(2)} < ${min}`);
  }
  // 통화 버튼은 라임 바탕 + onLime 아이콘 (check-contrast 가 이미 보장하는 조합)
  assert.ok(sheet.includes('color={tone.onLime}'));
  assert.ok(sheet.includes('backgroundColor: t.limeFill'));
});

test('목소리 알약 · 고르기 패널 색 대부 — white-lime · 어두운 유리(black-lime · laser) 모두 기준 이상', () => {
  const darkPanel = parseColor('#101A14');
  const lightPanel = parseColor('#FFFFFF');
  const lightSheet = parseColor('#FDFAF4');
  const darkSheetBg = parseColor('#0A0F0C');
  const d = (c, base = darkPanel) => over(parseColor(c), base);
  const l = (c, base = lightPanel) => over(parseColor(c), base);

  const darkActive = d('rgba(200,255,62,0.12)');
  const darkRow = d('rgba(255,255,255,0.035)');
  const darkNum = d('rgba(255,255,255,0.08)');
  const darkTag = d('rgba(200,255,62,0.14)');
  const darkPill = d('rgba(255,255,255,0.06)', darkSheetBg);
  const white80 = (bg) => over(parseColor('rgba(255,255,255,0.80)'), bg);

  const lightActive = l('rgba(170,215,30,0.26)');
  const lightRow = l('rgba(60,48,28,0.035)');
  const lightNum = l('rgba(60,48,28,0.08)');
  const lightTag = l('rgba(170,215,30,0.20)');
  const lightPill = l('rgba(60,48,28,0.06)', lightSheet);
  const ink = parseColor('#1C1810');
  const ink2 = parseColor('#352E21');
  const ink3 = parseColor('#4E4535');
  const limeInk = parseColor('#365C00');

  const pairs = [
    ['white-lime 알약 이름(ink2 on 알약 바탕)', ink2, lightPill, 4.5],
    ['white-lime 알약 아이콘(limeInk on 알약 바탕)', limeInk, lightPill, 3.0],
    ['white-lime 패널 제목(ink on white)', ink, lightPanel, 4.5],
    ['white-lime 패널 안내(ink3 on white)', ink3, lightPanel, 4.5],
    ['white-lime 비활성 행 이름(ink on rowBg)', ink, lightRow, 4.5],
    ['white-lime 비활성 행 설명(ink3 on rowBg)', ink3, lightRow, 4.5],
    ['white-lime 활성 행 이름(ink on limeDim)', ink, lightActive, 4.5],
    ['white-lime 활성 행 설명(ink3 on limeDim)', ink3, lightActive, 4.5],
    ['white-lime 활성 번호(onLime on lime)', parseColor('#17140A'), parseColor('#B6EE14'), 4.5],
    ['white-lime 비활성 번호(ink3 on numBg)', ink3, lightNum, 4.5],
    ['white-lime 기본 태그(limeInk on tagBg)', limeInk, lightTag, 4.5],
    ['dark 알약 이름(white on 알약 바탕)', parseColor('#FFFFFF'), darkPill, 4.5],
    ['dark 알약 아이콘(lime on 알약 바탕)', parseColor('#C8FF3E'), darkPill, 3.0],
    ['dark 패널 제목(white on panel)', parseColor('#FFFFFF'), darkPanel, 4.5],
    ['dark 패널 안내(text2 on panel)', white80(darkPanel), darkPanel, 4.5],
    ['dark 비활성 행 이름(white on rowBg)', parseColor('#FFFFFF'), darkRow, 4.5],
    ['dark 비활성 행 설명(text2 on rowBg)', white80(darkRow), darkRow, 4.5],
    ['dark 활성 행 이름(white on active)', parseColor('#FFFFFF'), darkActive, 4.5],
    ['dark 활성 행 설명(text2 on active)', white80(darkActive), darkActive, 4.5],
    ['dark 활성 번호(onLime on lime)', parseColor('#050608'), parseColor('#C8FF3E'), 4.5],
    ['dark 비활성 번호(text2 on numBg)', white80(darkNum), darkNum, 4.5],
    ['dark 기본 태그(lime on tagBg)', parseColor('#C8FF3E'), darkTag, 4.5],
    ['dark 활성 체크(lime on active)', parseColor('#C8FF3E'), darkActive, 3.0],
  ];
  for (const [name, fg, bg, min] of pairs) {
    const r = ratio(fg, bg);
    assert.ok(r >= min, `${name}: ${r.toFixed(2)} < ${min}`);
  }
  // 레이저 스킨은 black-lime 과 같은 tone(어두운 유리)을 쓴다 · 새 색은 모두 commandTone() 토큰
  const sheet = read('src/components/HomeCommandSheet.tsx');
  assert.ok(sheet.includes("voicePanelBg: '#101A14'"));
  assert.ok(sheet.includes("voicePanelBg: '#FFFFFF'"));
  assert.ok(sheet.includes("voiceRowActiveBg: 'rgba(200,255,62,0.12)'"));
  assert.ok(sheet.includes("voiceRowActiveBorder: 'rgba(200,255,62,0.50)'"));
  // 새 스타일은 하드코딩 색 대신 tone 토큰을 쓴다 (shadow 색은 예외)
  const styleStart = sheet.indexOf('    /* AI 비서 목소리 알약 · 고르기 패널 (2027-01-01) */');
  const styleEnd = sheet.indexOf('    /* 통화 상태 알약 · 통화 조작줄 · 대화 말풍선 */');
  assert.ok(styleStart > 0 && styleEnd > styleStart);
  const block = sheet.slice(styleStart, styleEnd);
  const hexColors = block.match(/#[0-9A-Fa-f]{6}/g) ?? [];
  assert.deepEqual(hexColors, ['#000000'], '목소리 스타일 색은 tone.* 토큰만 (그림자 색 #000000 만 예외): ' + hexColors.join(','));
});
