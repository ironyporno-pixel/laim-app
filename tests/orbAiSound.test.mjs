// 오브 AI 열림 효과음 (2027-01-02 대표님 18:16 통화) — 짧은 상승 벨 WAV + expo-audio 재생 + TabBar 오브 핸들러 연결
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const ROOT = new URL('../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, ROOT), 'utf8');

function wavInfo(buf) {
  assert.equal(buf.toString('ascii', 0, 4), 'RIFF');
  assert.equal(buf.toString('ascii', 8, 12), 'WAVE');
  let off = 12, fmt = null, dataLen = 0;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') {
      fmt = { channels: buf.readUInt16LE(off + 10), sampleRate: buf.readUInt32LE(off + 12), bits: buf.readUInt16LE(off + 22) };
    } else if (id === 'data') {
      dataLen = size;
    }
    off += 8 + size + (size % 2);
  }
  return { ...fmt, dataLen, seconds: dataLen / (fmt.sampleRate * fmt.channels * (fmt.bits / 8)) };
}

test('orb-ai-open.wav — 0.8~1.2초 · 44.1kHz · 모노 16bit · 상승 톤(뒤로 갈수록 높은 주파수)', () => {
  const buf = fs.readFileSync(new URL('assets/audio/orb-ai-open.wav', ROOT));
  const info = wavInfo(buf);
  assert.equal(info.sampleRate, 44100);
  assert.equal(info.channels, 1);
  assert.equal(info.bits, 16);
  assert.ok(info.seconds >= 0.8 && info.seconds <= 1.2, `seconds=${info.seconds}`);
  // 신호가 실제로 들어 있음 (무음 아님 · 너무 크지도 않음)
  const samples = [];
  const dataOff = buf.indexOf('data') + 8;
  for (let i = dataOff; i + 1 < buf.length && samples.length < 44100 * 0.5; i += 2) samples.push(buf.readInt16LE(i));
  const peak = Math.max(...samples.map((v) => Math.abs(v)));
  assert.ok(peak > 3000, `peak=${peak}`);
  // 영교차(zero-crossing) 비율이 앞 절반보다 뒤 절반에서 높다 = "트링~" 올라가는 소리
  const zc = (arr) => arr.slice(1).reduce((n, v, i) => n + (Math.sign(v) !== Math.sign(arr[i]) ? 1 : 0), 0);
  const all = [];
  for (let i = dataOff; i + 1 < buf.length; i += 2) all.push(buf.readInt16LE(i));
  const half = Math.floor(all.length / 2);
  assert.ok(zc(all.slice(0, half)) < zc(all.slice(half)) * 1.3, '뒤쪽이 더 높은 음');
});

test('playOrbAiOpen — expo-audio createAudioPlayer 로 재생 · 연타하면 끊고 처음부터 · 실패는 조용히', () => {
  const src = read('src/utils/orbAiSound.ts');
  assert.ok(src.includes("from 'expo-audio'"));
  assert.ok(src.includes('createAudioPlayer('));
  assert.ok(src.includes("require('../../assets/audio/orb-ai-open.wav')"));
  assert.ok(src.includes('keepAudioSessionActive: false'), '기존 앱 오디오 세션을 건드리지 않는다');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.ok(!code.includes('setAudioModeAsync'), '무음모드·오디오 세션 설정을 바꾸지 않는다');
  assert.ok(src.includes('export function playOrbAiOpen'));
  assert.ok(src.includes('p.pause()'));
  assert.ok(src.includes('p.seekTo(0)'));
  assert.ok(src.includes('p.play()'));
  assert.ok((src.match(/catch \{/g) || []).length >= 5, '곳곳에서 실패를 조용히 무시');
});

test('AI 검색 시트(HomeCommandSheet) — AI 버튼으로 시트가 열려 히어로 오브가 커지는 순간 효과음 재생 (오브를 눌러 메뉴만 열 때는 울리지 않는다)', () => {
  // 2027-01-02 대표님: "오브를 눌렀을 때가 아니라 AI 버튼을 눌렀을 때 오브가 커지잖아. 그때"
  const sheet = read('src/components/HomeCommandSheet.tsx');
  assert.ok(sheet.includes("import { playOrbAiOpen } from '@/utils/orbAiSound';"));
  assert.ok(sheet.includes('playOrbAiOpen();'));
  // 시트 안(CommandSheetInner)에서 마운트되자마자 = 186pt 히어로 오브 enter 스프링이 시작되는 순간
  const inner = sheet.indexOf('function CommandSheetInner({');
  const play = sheet.indexOf('playOrbAiOpen();');
  const bodyEnd = sheet.indexOf('\nfunction ', inner + 10);
  assert.ok(inner > 0 && play > inner && (bodyEnd < 0 || play < bodyEnd), '시트 본문(CommandSheetInner) 안에서 재생');
  assert.ok(sheet.includes('withSpring(1, HERO_ORB_SPRING)'), '오브가 커지는 enter 스프링이 있는 같은 시트');
  const bar = read('src/components/TabBar.tsx');
  assert.ok(!bar.includes('playOrbAiOpen'), '오브를 눌러 퀵 메뉴만 열 때는 효과음을 내지 않는다');
  assert.equal((bar.match(/onPress=\{toggleOrbMenu\}/g) || []).length, 2);
});
