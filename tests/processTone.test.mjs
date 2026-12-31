// 실행: node --experimental-strip-types --test tests/processTone.test.mjs
//
// 2027-01-01 04:35~04:46 대표님 확정:
//  · 펼침 공정 격자·공정 바의 비선택 칸은 흰·회색이 아니라 채도 낮춘 은은한 어두운 라임(limeMute) — 고른 칸만 동그란 빛 + 흰 글씨.
//  · 구인|구직 세그먼트는 고른 쪽을 라임 채운 알약 + 흰 점, 비선택은 톤다운 회색 (04:45 컨펌).
//  · 정렬 칩(유리)도 고른 칩에 라임 글씨·라임 점·라임 테두리.
// 이 테스트는 토큰 값의 대비를 실제 색으로 계산해 4.5:1 이상인지 검사한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const tokensSrc = read('src/theme/tokens.ts');
const jobsSrc = read('src/app/(tabs)/jobs.tsx');
const buttonsSrc = read('src/components/Buttons.tsx');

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

test('비선택 공정 칸 = 채도 낮춘 은은한 어두운 라임(limeMute) — 3스킨 모두 캡슐·칸 유리 위 대비 4.5 이상', () => {
  const capsuleAlpha = { 'black-lime': ['rgba(9,15,12,0.80)', 'rgba(9,15,12,0.80)'], 'white-lime': ['rgba(255,255,255,0.90)', 'rgba(255,255,255,0.90)'], laser: ['rgba(9,15,12,0.80)', 'rgba(9,15,12,0.80)'] };
  for (const [name, p] of Object.entries(SKINS)) {
    assert.match(p.limeMute, /^#[0-9A-Fa-f]{6}$/, name + ' limeMute');
    // 흰·회색이 아니다 — 라임 계열(녹색 채널이 가장 크고 빨강 > 파랑)
    const c = parseColor(p.limeMute);
    assert.ok(c.g > c.r && c.r > c.b, `${name}: ${p.limeMute} 는 라임 계열이어야 한다`);
    const bg = parseColor(p.bg);
    // 캡슐 유리 바탕(유리 농도 0.80 / 0.90) 위
    const cap = over(parseColor(capsuleAlpha[name][0]), bg);
    const onCapsule = ratio(c, cap);
    assert.ok(onCapsule >= 4.5, `${name}: limeMute on 캡슐 유리 ${onCapsule.toFixed(2)} (4.5 이상)`);
    // 칸 유리 바탕(inset) 위
    const cell = over(parseColor(p.inset), cap);
    const onCell = ratio(c, cell);
    assert.ok(onCell >= 4.5, `${name}: limeMute on 칸 유리 ${onCell.toFixed(2)} (4.5 이상)`);
    // 흰·회색(ink2)보다는 확실히 톤다운 — 밝기(휘도)가 ink2 보다 낮다 (white-lime 은 반대: 어두운 라임)
    const ink2 = parseColor(p.ink2);
    if (name !== 'white-lime') assert.ok(lum(c) < lum(ink2), name + ': 어두운 바탕에서는 흰·회색보다 어둡게 톤다운');
  }
  // 참고 수치 (2027-01-01 04:35 구현)
  const bl = parseColor(SKINS['black-lime'].limeMute);
  const capBL = over(parseColor('rgba(9,15,12,0.80)'), parseColor('#050608'));
  assert.equal(+(ratio(bl, capBL)).toFixed(2), 6.72);
  const wl = parseColor(SKINS['white-lime'].limeMute);
  const capWL = over(parseColor('rgba(255,255,255,0.90)'), parseColor('#F1EADB'));
  assert.equal(+(ratio(wl, capWL)).toFixed(2), 6.28);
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
  assert.ok(buttonsSrc.includes("backgroundColor: light ? 'rgba(170,215,30,0.22)' : 'rgba(200,255,62,0.14)'"), '고른 칩 은은한 라임 바탕');
  for (const [name, p] of Object.entries(SKINS)) {
    const glass = over(parseColor(name === 'white-lime' ? 'rgba(255,255,255,0.90)' : 'rgba(9,15,12,0.72)'), parseColor(p.bg));
    assert.ok(ratio(parseColor(p.limeInk), glass) >= 4.5, `${name}: 고른 칩 limeInk 대비`);
    assert.ok(ratio(parseColor(p.ink4), glass) >= 4.5, `${name}: 비선택 칩 ink4 대비`);
  }
});
