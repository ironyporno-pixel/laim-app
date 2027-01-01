// 실행: node --experimental-strip-types --test tests/voiceMeter.test.mjs
// AI 음성 검색 목소리 반응 오브 — dBFS 정규화 · 비대칭 스무딩 · 구슬 배율 · HomeCommandSheet 연결
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  VOICE_ATTACK_TAU_MS,
  VOICE_FALLBACK_HALF_MS,
  VOICE_FALLBACK_MAX,
  VOICE_FALLBACK_MIN,
  VOICE_METER_DB_CEIL,
  VOICE_METER_DB_FLOOR,
  VOICE_METER_SILENCE_DB,
  VOICE_ORB_MAX_SCALE,
  VOICE_ORB_MIN_SCALE,
  VOICE_POLL_MS,
  VOICE_RELEASE_TAU_MS,
  hasMetering,
  normalizeMeteringDb,
  smoothVoiceLevel,
  voiceOrbScale,
} from '../src/domain/voiceMeter.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('voiceMeter 상수 — dBFS 구간(-50 ~ -6) · 80ms 폴링 · 구슬 배율 1.00 → 1.18', () => {
  assert.equal(VOICE_METER_DB_FLOOR, -50);
  assert.equal(VOICE_METER_DB_CEIL, -6);
  assert.equal(VOICE_METER_SILENCE_DB, -160);
  assert.equal(VOICE_POLL_MS, 80);
  assert.ok(VOICE_POLL_MS >= 60 && VOICE_POLL_MS <= 100, '폴링 60~100ms');
  assert.equal(VOICE_ORB_MIN_SCALE, 1);
  assert.equal(VOICE_ORB_MAX_SCALE, 1.18);
  assert.ok(VOICE_ATTACK_TAU_MS < VOICE_RELEASE_TAU_MS, 'attack 이 release 보다 빠르다');
  assert.ok(VOICE_FALLBACK_MIN > 0 && VOICE_FALLBACK_MAX < 1 && VOICE_FALLBACK_MIN < VOICE_FALLBACK_MAX);
  assert.ok(VOICE_FALLBACK_HALF_MS >= 800);
});

test('hasMetering — 실제 유한 숫자만 true (undefined · null · NaN · Infinity 제외)', () => {
  assert.equal(hasMetering(-160), true);
  assert.equal(hasMetering(0), true);
  assert.equal(hasMetering(-23.4), true);
  assert.equal(hasMetering(undefined), false);
  assert.equal(hasMetering(null), false);
  assert.equal(hasMetering(Number.NaN), false);
  assert.equal(hasMetering(Number.POSITIVE_INFINITY), false);
  assert.equal(hasMetering(Number.NEGATIVE_INFINITY), false);
  assert.equal(hasMetering('−40'), false);
});

test('normalizeMeteringDb — dBFS(-160~0) → 0~1, 무음 -160 은 0 · -50 이하 0 · -6 이상 1', () => {
  assert.equal(normalizeMeteringDb(-160), 0); // iOS 기본 무음
  assert.equal(normalizeMeteringDb(-80), 0);
  assert.equal(normalizeMeteringDb(-50), 0);
  assert.equal(normalizeMeteringDb(-60), 0);
  assert.ok(Math.abs(normalizeMeteringDb(-40) - 10 / 44) < 1e-9, '보통 말소리 -40 → 약 0.227');
  assert.ok(Math.abs(normalizeMeteringDb(-28) - 0.5) < 1e-9, '구간 한가운데 -28 → 0.5');
  assert.ok(Math.abs(normalizeMeteringDb(-20) - 30 / 44) < 1e-9);
  assert.equal(normalizeMeteringDb(-6), 1);
  assert.equal(normalizeMeteringDb(-5), 1);
  assert.equal(normalizeMeteringDb(0), 1);
  assert.equal(normalizeMeteringDb(12), 1);
  // 없는 값·이상한 값은 0
  assert.equal(normalizeMeteringDb(undefined), 0);
  assert.equal(normalizeMeteringDb(null), 0);
  assert.equal(normalizeMeteringDb(Number.NaN), 0);
  // 단조 증가 + 항상 0~1
  let prev = -1;
  for (let db = -160; db <= 0; db += 1) {
    const v = normalizeMeteringDb(db);
    assert.ok(v >= 0 && v <= 1, `range db=${db} → ${v}`);
    assert.ok(v >= prev, `monotonic db=${db}`);
    prev = v;
  }
  // 보통 말소리(-40 ~ -5)는 눈에 띄는 범위(0.2 이상)를 채운다
  assert.ok(normalizeMeteringDb(-40) >= 0.2);
  assert.ok(normalizeMeteringDb(-5) === 1);
});

test('smoothVoiceLevel — 한 번에 튀지 않고 attack 이 release 보다 빠르며 범위를 벗어나지 않는다', () => {
  // 0 에서 목표 1 로 한 스텝: 1보다 작고 0보다 크다 (튀지 않는다)
  const up1 = smoothVoiceLevel(0, 1, VOICE_POLL_MS);
  assert.ok(up1 > 0 && up1 < 1, `up1=${up1}`);
  assert.ok(Math.abs(up1 - (1 - Math.exp(-VOICE_POLL_MS / VOICE_ATTACK_TAU_MS))) < 1e-9);

  // 1 에서 목표 0 으로 한 스텝: 내려가는 폭이 올라가는 폭보다 작다 (천천히 가라앉는다)
  const down1 = smoothVoiceLevel(1, 0, VOICE_POLL_MS);
  assert.ok(down1 > 0 && down1 < 1, `down1=${down1}`);
  assert.ok(1 - down1 < up1, 'release 가 attack 보다 느리다');
  assert.ok(Math.abs(down1 - Math.exp(-VOICE_POLL_MS / VOICE_RELEASE_TAU_MS)) < 1e-9);

  // 같은 목표로 여러 번: 단조롭게 수렴하고 절대 지나치지 않는다
  let v = 0;
  for (let i = 0; i < 60; i++) {
    const next = smoothVoiceLevel(v, 0.7, VOICE_POLL_MS);
    assert.ok(next >= v && next <= 0.7, `i=${i} ${v} → ${next}`);
    v = next;
  }
  assert.ok(v > 0.7 - 0.005, `수렴 ${v}`);

  // 말소리처럼 오르내려도 항상 0~1
  let w = 0;
  for (const target of [0.1, 0.9, 0.3, 1, 0, 0.5, 0.05, 0.8]) {
    for (let i = 0; i < 6; i++) {
      w = smoothVoiceLevel(w, target, VOICE_POLL_MS);
      assert.ok(w >= 0 && w <= 1, `w=${w}`);
    }
  }

  // 없는 값은 0 쪽으로 · dt 없으면 기본 폴링 간격 · dt 0 이하는 기본값
  assert.equal(smoothVoiceLevel(undefined, undefined), 0);
  assert.equal(smoothVoiceLevel(NaN, NaN), 0);
  assert.equal(smoothVoiceLevel(0, undefined, VOICE_POLL_MS), 0);
  assert.equal(smoothVoiceLevel(0, 1), smoothVoiceLevel(0, 1, VOICE_POLL_MS));
  assert.equal(smoothVoiceLevel(0, 1, 0), smoothVoiceLevel(0, 1, VOICE_POLL_MS));
  assert.equal(smoothVoiceLevel(5, 5, VOICE_POLL_MS), 1); // 범위 밖 입력은 클램프
  assert.equal(smoothVoiceLevel(-2, -3, VOICE_POLL_MS), 0);
});

test('voiceOrbScale — 레벨 0~1 → 구슬 배율 1.00 ~ 1.18, 범위 밖 클램프', () => {
  assert.equal(voiceOrbScale(0), 1);
  assert.equal(voiceOrbScale(1), 1.18);
  assert.ok(Math.abs(voiceOrbScale(0.5) - 1.09) < 1e-9);
  assert.equal(voiceOrbScale(undefined), 1);
  assert.equal(voiceOrbScale(null), 1);
  assert.equal(voiceOrbScale(Number.NaN), 1);
  assert.equal(voiceOrbScale(-0.5), 1);
  assert.equal(voiceOrbScale(2), 1.18);
  // 조용한 말(-45) → 작게, 큰 말(-8) → 크게
  assert.ok(voiceOrbScale(normalizeMeteringDb(-8)) > voiceOrbScale(normalizeMeteringDb(-45)));
});

test('HomeCommandSheet — expo-audio metering 켬 · 80ms 폴링 · 목소리 반응 미니 오브 · 폴백 · reduceMotion', () => {
  const sheet = read('src/components/HomeCommandSheet.tsx');
  // ① RecordingPresets.HIGH_QUALITY 복사 + isMeteringEnabled: true (새 네이티브 모듈 없음)
  assert.match(sheet, /\.\.\.RecordingPresets\.HIGH_QUALITY,\s*isMeteringEnabled:\s*true/);
  assert.ok(sheet.includes('useAudioRecorder(VOICE_RECORDING_OPTIONS)'));
  assert.ok(!sheet.includes('useAudioRecorder(RecordingPresets.HIGH_QUALITY)'), '기존 metering 꺼진 설정 제거');
  // ② 80ms 폴링 + metering 전달
  assert.ok(sheet.includes('useAudioRecorderState(recorder, VOICE_POLL_MS)'));
  assert.ok(sheet.includes('db={recState.metering}'));
  assert.ok(sheet.includes('running={isRecordingUi}'));
  assert.ok(sheet.includes('reduceMotion={reduceMotion}'));
  assert.ok(sheet.includes('useReduceMotion'));
  // ③ 순수 레벨 유틸 사용
  assert.ok(sheet.includes('normalizeMeteringDb'));
  assert.ok(sheet.includes('smoothVoiceLevel'));
  assert.ok(sheet.includes('hasMetering'));
  assert.ok(sheet.includes('VOICE_ORB_MAX_SCALE'));
  // ④ 기존 유리 오브 PNG 재사용 (다크 스킨)
  assert.ok(sheet.includes('assets/orb/orb-glass-back-dark.png'));
  assert.ok(sheet.includes('assets/orb/orb-glass-front-dark.png'));
  assert.ok(sheet.includes('assets/orb/orb-halo-dark.png'));
  assert.ok(sheet.includes('assets/orb/orb-wave-front.png'));
  // ⑤ metering 이 없을 때 은은한 호흡 폴백 · 동작 줄이기 분기 · 종료 시 0 리셋
  assert.ok(sheet.includes('VOICE_FALLBACK_MIN'));
  assert.ok(sheet.includes('VOICE_FALLBACK_MAX'));
  assert.ok(sheet.includes('withRepeat'));
  assert.ok(sheet.includes("if (reduceMotion) {\n      cancelAnimation(lvl);\n      lvl.value = 0;"));
  assert.ok(sheet.includes('smoothRef.current = 0;'));
  // ⑥ 바깥에 새 패키지·네이티브 설정을 건드리지 않았다 (expo-audio 만)
  assert.ok(!sheet.includes('expo-av'));
  assert.ok(!sheet.includes('new NativeModule'));
});
