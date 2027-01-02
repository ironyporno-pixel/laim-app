// 실행: node --experimental-strip-types --test tests/processTone.test.mjs
//
// 2027-01-01 12:30 대표님 확정 (04:35 의 limeMute 안은 폐기):
//  · 펼침 공정 격자·공정 바의 비선택 칸은 **아이콘이 라임(limeInk) · 글씨는 흰색(ink)** — 연한 라임(limeMute)은 쓰지 않는다.
//  · 펼침 격자 칸은 납작한 박스가 아니라 유리 칸(반투명 유리 바탕 + 얇은 림 + 은은한 상단 빛).
//  · 구인|구직 세그먼트는 고른 쪽을 라임 채운 알약 + 흰 점, 비선택은 톤다운 회색 (04:45 컨펌).
//  · 정렬 칩(유리)도 고른 칩에 라임 글씨·라임 점·라임 테두리.
// 이 테스트는 토큰 값의 대비를 실제 색으로 계산해 통과하는지 검사한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const tokensSrc = read('src/theme/tokens.ts');
const jobsSrc = read('src/app/(tabs)/jobs.tsx');
const buttonsSrc = read('src/components/Buttons.tsx');
const barSrc = read('src/components/ProcessBar.tsx');
const gridSrc = read('src/components/ProcessGrid.tsx');

function parseColor(s) {
  let m = /^#([0-9a-fA-F]{6})$/.exec(String(s).trim());
  if (m) {
    const n = parseInt(m[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(String(s).trim());
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
  throw new Error('색을 읽지 못했습니다: ' + s);
}
function over(fg, bg) {
  const a = fg.a + bg.a * (1 - fg.a);
  return {
    r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a,
    g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a,
    b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a,
    a,
  };
}
function lum(c) {
  const f = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}
function ratio(a, b) {
  const l1 = lum(a);
  const l2 = lum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
function palette(name) {
  const m = new RegExp(`const ${name}: Palette = \\{([\\s\\S]*?)\\n\\};`).exec(tokensSrc);
  assert.ok(m, name + ' 팔레트를 읽지 못했습니다');
  const tokens = {};
  const re = /(\w+):\s*'([^']+)'/g;
  let t;
  while ((t = re.exec(m[1]))) tokens[t[1]] = t[2];
  return tokens;
}
const SKINS = {
  'black-lime': palette('BLACK_LIME'),
  'white-lime': palette('WHITE_LIME'),
  laser: palette('LASER'),
};

test('비선택 공정 칸 = 라임 아이콘(limeInk) + 흰 글씨(ink) — 연한 라임(limeMute) 안 씀, 3스킨 모두 유리 위 대비 통과', () => {
  // 연한 라임(limeMute)은 공정 바·펼침 격자 어디에도 쓰지 않는다 (2027-01-01 12:30)
  assert.ok(!barSrc.includes('limeMute'), 'ProcessBar 에 limeMute 없음');
  assert.ok(!gridSrc.includes('limeMute'), 'ProcessGrid 에 limeMute 없음');
  assert.ok(barSrc.includes('color={on ? colors.ink : colors.limeInk}'), '공정 바 비선택 아이콘 = limeInk');
  assert.ok(/itemLabel:\s*\{[^}]*color: colors\.ink,/.test(barSrc), '공정 바 비선택 글씨 = ink');
  assert.ok(gridSrc.includes('color={bar ? (on ? colors.ink : colors.limeInk) : on ? colors.onLime : colors.limeInk}'), '격자 비선택 아이콘 = limeInk');
  assert.ok(/barLabel:\s*\{[^}]*color: colors\.ink,/.test(gridSrc), '격자 비선택 글씨 = ink');
  // 유리 칸 바탕 — 반투명 유리(다크 rgba(255,255,255,0.055) · 화이트 rgba(255,255,255,0.55)) 위에서 대비를 계산한다
  const glass = {
    'black-lime': { capsule: 'rgba(9,15,12,0.80)', cell: 'rgba(255,255,255,0.055)' },
    'white-lime': { capsule: 'rgba(255,255,255,0.90)', cell: 'rgba(255,255,255,0.55)' },
    laser: { capsule: 'rgba(9,15,12,0.80)', cell: 'rgba(255,255,255,0.055)' },
  };
  for (const [name, p] of Object.entries(SKINS)) {
    assert.match(p.ink, /^#[0-9A-Fa-f]{6}$/, name + ' ink');
    assert.match(p.limeInk, /^#[0-9A-Fa-f]{6}$/, name + ' limeInk');
    const bg = parseColor(p.bg);
    const cap = over(parseColor(glass[name].capsule), bg);
    const cell = over(parseColor(glass[name].cell), cap);
    const ink = parseColor(p.ink);
    const limeInk = parseColor(p.limeInk);
    // 글씨(ink) — 캡슐 유리 위·칸 유리 위 모두 4.5 이상
    assert.ok(ratio(ink, cap) >= 4.5, `${name}: ink on 캡슐 유리 ${ratio(ink, cap).toFixed(2)} (4.5 이상)`);
    assert.ok(ratio(ink, cell) >= 4.5, `${name}: ink on 유리 칸 ${ratio(ink, cell).toFixed(2)} (4.5 이상)`);
    // 아이콘(limeInk) — 3.0(아이콘 기준) 넘어 4.5 이상
    assert.ok(ratio(limeInk, cap) >= 4.5, `${name}: limeInk on 캡슐 유리 ${ratio(limeInk, cap).toFixed(2)} (4.5 이상)`);
    assert.ok(ratio(limeInk, cell) >= 4.5, `${name}: limeInk on 유리 칸 ${ratio(limeInk, cell).toFixed(2)} (4.5 이상)`);
  }
  // 참고 수치 (2027-01-01 12:30 구현 — 유리 칸 위)
  const cellOf = (name) => over(parseColor(glass[name].cell), over(parseColor(glass[name].capsule), parseColor(SKINS[name].bg)));
  assert.equal(+ratio(parseColor(SKINS['black-lime'].ink), cellOf('black-lime')).toFixed(2), 17.51);
  assert.equal(+ratio(parseColor(SKINS['black-lime'].limeInk), cellOf('black-lime')).toFixed(2), 14.86);
  // 2027-01-02 쿨 그레이 라이트 팔레트 — 실측값은 팔레트마다 바뀌므로 하한만 확인한다
  assert.ok(ratio(parseColor(SKINS['white-lime'].ink), cellOf('white-lime')) >= 9);
  assert.ok(ratio(parseColor(SKINS['white-lime'].limeInk), cellOf('white-lime')) >= 4.5);
});

test('구인|구직 세그먼트 — 고른 쪽 라임 채운 알약 + 흰 점(onLime 글씨), 비선택은 톤다운 회색 (04:45 컨펌)', () => {
  assert.ok(jobsSrc.includes('style={[styles.boardSegBtn, active && styles.boardSegBtnOn]}'), '고른 쪽에 알약 스타일');
  assert.ok(/boardSegBtnOn:\s*\{\s*backgroundColor: colors\.lime,/.test(jobsSrc), '고른 쪽 라임 채움');
  assert.ok(/boardSegTextOn:\s*\{\s*color: colors\.onLime,/.test(jobsSrc), '알약 위 글씨는 onLime');
  assert.ok(/boardSegText:\s*\{[^}]*color: colors\.ink4,/.test(jobsSrc), '비선택은 톤다운 회색(ink4)');
  assert.ok(jobsSrc.includes('<ProcessGlow size={40} />'), '고른 쪽 뒤 라임 빛 유지');
  for (const [name, p] of Object.entries(SKINS)) {
    const on = ratio(parseColor(p.onLime), parseColor(p.lime));
    assert.ok(on >= 4.5, `${name}: onLime on lime ${on.toFixed(2)}`);
    const off = ratio(parseColor(p.ink4), parseColor(p.bg));
    assert.ok(off >= 4.5, `${name}: 비선택 ink4 on bg ${off.toFixed(2)}`);
  }
});

test('정렬 칩(유리) — 고른 칩 라임 글씨·라임 점·라임 테두리, 비선택 톤다운 회색', () => {
  assert.ok(buttonsSrc.includes('glass ? (active ? colors.limeInk : colors.ink4)'), '유리 칩 글씨: 활성 limeInk / 비활성 ink4');
  assert.ok(buttonsSrc.includes('glass && active ? <View pointerEvents="none" style={styles.chipDot} /> : null'), '고른 칩 라임 점');
  assert.ok(/chipDot:\s*\{[^}]*backgroundColor: colors\.limeInk,/.test(buttonsSrc), '점 색 limeInk');
  assert.ok(/chipGlassOn:\s*\{[^}]*borderColor: colors\.limeLine,/.test(buttonsSrc), '고른 칩 라임 림');
  assert.ok(buttonsSrc.includes("backgroundColor: light ? 'rgba(46,56,65,0.08)' : 'rgba(200,255,62,0.14)'"), '고른 칩 은은한 중성 잉크 바탕(라이트)');
  for (const [name, p] of Object.entries(SKINS)) {
    const glass = over(parseColor(name === 'white-lime' ? 'rgba(255,255,255,0.90)' : 'rgba(9,15,12,0.72)'), parseColor(p.bg));
    assert.ok(ratio(parseColor(p.limeInk), glass) >= 4.5, `${name}: 고른 칩 limeInk 대비`);
    assert.ok(ratio(parseColor(p.ink4), glass) >= 4.5, `${name}: 비선택 칩 ink4 대비`);
  }
});
