/**
 * 오브(AI) 열림 효과음 — "트링~" 하고 신비롭게 올라오는 벨 아르페지오 (2027-01-02 대표님 18:16 통화)
 *
 *  · 2027-01-02 대표님 재확인 — "오브를 눌렀을 때가 아니라 AI 버튼을 눌렀을 때 오브가 커지잖아. 그때"
 *    → 오브 퀵 메뉴의 AI 검색 버튼으로 HomeCommandSheet 가 열려 186pt 히어로 오브가 커지는 순간(시트 마운트)에 재생한다.
 *  · 새 패키지 없이 앱에 이미 들어 있는 expo-audio 의 createAudioPlayer 로 짧은 WAV(assets/audio/orb-ai-open.wav · 0.95초 · 폭신한 띠리링 4음)를 재생한다.
 *  · 연타하면 앞 재생을 끊고(seek 0) 처음부터 다시 재생한다 — 겹쳐 울리지 않는다.
 *  · 무음모드·오디오 세션은 건드리지 않는다(keepAudioSessionActive: false · setAudioModeAsync 호출 없음) — 실패해도 조용히 무시.
 */
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';

let player: AudioPlayer | null = null;

function ensurePlayer(): AudioPlayer | null {
  if (player) return player;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    player = createAudioPlayer(require('../../assets/audio/orb-ai-open.wav'), {
      updateInterval: 500,
      keepAudioSessionActive: false,
    });
    return player;
  } catch {
    return null;
  }
}

/** 오브 AI 열림 효과음 — 끊고 처음부터("트링~"). 어떤 실패도 화면을 막지 않는다 */
export function playOrbAiOpen(): void {
  try {
    const p = ensurePlayer();
    if (!p) return;
    try {
      p.pause();
    } catch {
      /* 아직 재생 전이면 무시 */
    }
    try {
      const r = p.seekTo(0) as unknown as Promise<void> | void;
      if (r && typeof (r as Promise<void>).catch === 'function') (r as Promise<void>).catch(() => {});
    } catch {
      /* seek 실패는 무시하고 재생만 */
    }
    p.play();
  } catch {
    /* 조용히 무시 */
  }
}

/** 테스트·정리용 — 만든 플레이어를 놓아 준다 */
export function releaseOrbAiSound(): void {
  try {
    player?.remove();
  } catch {
    /* 무시 */
  }
  player = null;
}
