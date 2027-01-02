#!/usr/bin/env node
// 색 대비 검사 — 스킨별(black-lime · white-lime · laser)로 '배경 토큰 vs 글씨/아이콘 토큰' 의 WCAG 대비를 실제 값으로 계산한다.
//
//   node scripts/check-contrast.mjs                     # 팔레트 기본 쌍 + 빌드 29 에서 바꾼 화면
//   node scripts/check-contrast.mjs src/components/X.tsx [...]
//
// 왜 있나: 2026-12-31 실기기에서 '라임 배경 위 limeInk 글자'(black-lime 은 lime 과 limeInk 가 같은 값 → 대비 1.00)가
// 빈 라임 칩처럼 보이는 버그가 났다. 앞으로 UI(JS)나 네이티브 화면을 바꿀 때 이 스크립트를 돌려
// 스킨 3종 모두에서 글씨·아이콘 대비가 기준(WCAG AA: 본문 4.5 · 큰 글씨/아이콘 3.0)을 넘는지 확인한다.
//
// 하는 일
//  1) src/theme/tokens.ts 의 팔레트 3종을 읽어 반투명(rgba) 색은 바탕색 위에 합성(composite)한 뒤 대비를 계산.
//  2) 팔레트의 상용 조합(ink on bg, onLime on lime, limeInk on lime …)을 스킨별로 표로 검사 — 'lime 위 limeInk' 같은
//     조합은 스킨 하나라도 3.0 미만이면 실패한다(그런 토큰 조합을 쓰면 안 된다는 뜻).
//  3) 대상 화면(.tsx)을 JSX 태그 단위로 훑어, Text/Ionicons 의 색 토큰과 가장 가까운 조상 배경 토큰을 짝지어 검사.
//     · Text  → 기준 4.5 (큰 제목 26px+ 는 3.0)
//     · 아이콘(Ionicons 등) → 기준 3.0
//  4) 실패가 있으면 exit 1.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

const AA_TEXT = 4.5;
const AA_LARGE = 3.0;
const AA_ICON = 3.0;

// ───────────────────────── 색 계산 ─────────────────────────

function parseColor(s) {
  if (!s) return null;
  s = String(s).trim();
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  let m = /^#([0-9a-fA-F]{6})$/.exec(s);
  if (m) {
    const n = parseInt(m[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  m = /^#([0-9a-fA-F]{3})$/.exec(s);
  if (m) {
    const h = m[1];
    return { r: parseInt(h[0] + h[0], 16), g: parseInt(h[1] + h[1], 16), b: parseInt(h[2] + h[2], 16), a: 1 };
  }
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(s);
  if (m) {
    return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
  }
  return null;
}

function over(fg, bg) {
  // fg(반투명)를 불투명 bg 위에 합성
  const a = fg.a + bg.a * (1 - fg.a);
  if (a <= 0) return { r: 0, g: 0, b: 0, a: 0 };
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

function contrast(fgRaw, bgRaw, baseRaw) {
  let bg = bgRaw.a >= 1 ? bgRaw : over(bgRaw, baseRaw);
  let fg = fgRaw.a >= 1 ? fgRaw : over(fgRaw, bg);
  const l1 = lum(fg);
  const l2 = lum(bg);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

// ───────────────────────── 팔레트 읽기 ─────────────────────────

/** 어두운 유리 화면(홈 캔버스 · 프로필 페이지 v2)이 쓰는 GLASS 팔레트 — 스킨과 무관하게 한 가지 */
function loadGlassPalette() {
  const src = fs.readFileSync(path.join(ROOT, 'src/theme/spatial.ts'), 'utf8');
  const m = /export const GLASS = \{([\s\S]*?)\n\} as const;/.exec(src);
  if (!m) throw new Error('spatial.ts 에서 GLASS 팔레트를 읽지 못했습니다');
  const tokens = {};
  const re = /(\w+):\s*'([^']+)'/g;
  let t;
  while ((t = re.exec(m[1]))) tokens[t[1]] = t[2];
  return tokens;
}

const GLASS_PALETTE = loadGlassPalette();

/** GLASS 토큰 쌍의 대비 — 반투명은 GLASS.bg 위에 합성해 계산한다 */
function glassRatio(fgToken, bgToken) {
  const fg = parseColor(GLASS_PALETTE[fgToken]);
  const bg = parseColor(GLASS_PALETTE[bgToken]);
  if (!fg || !bg) return null;
  return contrast(fg, bg, parseColor(GLASS_PALETTE.bg));
}

/** 색 토큰 이름 — colors.X 는 X(스킨별), GLASS.X 는 'GLASS.X'(유리 고정 팔레트) */
function tokenKey(prefix, name) {
  return prefix === 'GLASS' ? `GLASS.${name}` : name;
}

function loadPalettes() {
  const src = fs.readFileSync(path.join(ROOT, 'src/theme/tokens.ts'), 'utf8');
  const skins = {};
  const re = /const (BLACK_LIME|WHITE_LIME|LASER): Palette = \{([\s\S]*?)\n\};/g;
  let m;
  while ((m = re.exec(src))) {
    const name = m[1];
    const skin = name === 'BLACK_LIME' ? 'black-lime' : name === 'WHITE_LIME' ? 'white-lime' : 'laser';
    const body = m[2];
    const tokens = {};
    const tre = /(\w+):\s*'([^']+)'/g;
    let t;
    while ((t = tre.exec(body))) tokens[t[1]] = t[2];
    skins[skin] = tokens;
  }
  const names = Object.keys(skins);
  if (names.length < 3) throw new Error('tokens.ts 에서 스킨 팔레트 3종을 읽지 못했습니다: ' + names.join(','));
  return skins;
}

const SKINS = loadPalettes();
const SKIN_NAMES = Object.keys(SKINS);

function ratio(skin, fgToken, bgToken) {
  const p = SKINS[skin];
  const fg = parseColor(p[fgToken]);
  const bg = parseColor(p[bgToken]);
  if (!fg || !bg) return null;
  const base = parseColor(p.bg);
  return contrast(fg, bg, base);
}

function worst(fgToken, bgToken) {
  let min = Infinity;
  let minSkin = '';
  const per = {};
  for (const s of SKIN_NAMES) {
    const r = ratio(s, fgToken, bgToken);
    per[s] = r;
    if (r !== null && r < min) {
      min = r;
      minSkin = s;
    }
  }
  return { min, minSkin, per };
}

function fmt(r) {
  return r === null || r === undefined ? '  -  ' : r.toFixed(2);
}

// ───────────────────────── 1) 팔레트 상용 조합 ─────────────────────────

// [글씨/아이콘 토큰, 배경 토큰, 최소 기준]
const PALETTE_PAIRS = [
  ['ink', 'bg', AA_TEXT],
  ['ink2', 'bg', AA_TEXT],
  ['ink3', 'bg', AA_TEXT],
  ['ink4', 'bg', AA_TEXT],
  ['ink', 'bg2', AA_TEXT],
  ['ink2', 'bg2', AA_TEXT],
  ['ink3', 'bg2', AA_TEXT],
  ['ink4', 'bg2', AA_TEXT],
  ['ink', 'surface', AA_TEXT],
  ['ink2', 'surface', AA_TEXT],
  ['ink3', 'surface', AA_TEXT],
  ['ink4', 'surface', AA_TEXT],
  ['ink', 'surface2', AA_TEXT],
  ['ink2', 'surface2', AA_TEXT],
  ['ink3', 'surface2', AA_TEXT],
  ['ink4', 'surface2', AA_TEXT],
  ['ink', 'boxBg', AA_TEXT],
  ['ink2', 'boxBg', AA_TEXT],
  ['ink3', 'boxBg', AA_TEXT],
  ['ink', 'inset', AA_TEXT],
  ['ink2', 'inset', AA_TEXT],
  ['ink3', 'inset', AA_TEXT],
  ['limeInk', 'bg', AA_TEXT],
  ['limeInk', 'surface', AA_TEXT],
  // 공정 바·펼침 격자의 비선택 칸(2027-01-01 04:35) — 은은한 어두운 라임
  ['limeMute', 'bg', AA_TEXT],
  ['limeMute', 'surface', AA_TEXT],
  ['onLime', 'lime', AA_TEXT],
  ['onLime', 'lime2', AA_TEXT],
  ['goldInk', 'gold', AA_TEXT],
  ['kakaoInk', 'kakao', AA_TEXT],
  ['appleInk', 'appleBg', AA_TEXT],
  ['danger', 'bg', AA_LARGE],
  ['danger', 'surface', AA_LARGE],
  ['gold', 'bg', AA_LARGE],
];

// 알려진 '쓰면 안 되는' 조합(스킨 하나에서라도 대비가 낮다) — 화면 스캔이 이 조합을 잡아낸다. 표에 참고로만 찍는다.
//  · limeInk on lime : 2026-12-31 빈 라임 칩 버그(black-lime·laser 는 lime == limeInk → 1.00). 라임 바탕 글씨는 onLime.
//  · lime on bg / lime on surface : white-lime 의 lime(#B6EE14)은 포인트/바탕용 — white-lime 글씨·아이콘은 limeInk.
//  · naverInk on naver : 네이버 공식 로그인 버튼 색(흰 글씨 + 초록) — 네이버 규격이라 그대로 쓴다.
const KNOWN_LOW = [
  ['limeInk', 'lime', AA_ICON],
  ['lime', 'bg', AA_LARGE],
  ['lime', 'surface', AA_LARGE],
  ['naverInk', 'naver', AA_TEXT],
];

const paletteFails = [];
console.log('■ 팔레트 조합 검사 (스킨 ' + SKIN_NAMES.join(' · ') + ')');
console.log('  ' + '글씨'.padEnd(10) + '바탕'.padEnd(10) + SKIN_NAMES.map((s) => s.padStart(11)).join('') + '  기준');
// 어두운 유리(GLASS) 화면의 글씨·바탕 쌍 — 스킨과 무관한 고정 팔레트
const GLASS_PAIRS = [
  ['text', 'card', AA_TEXT],
  ['text2', 'card', AA_TEXT],
  ['text3', 'card', AA_TEXT],
  ['text4', 'card', AA_TEXT],
  ['text', 'cardStrong', AA_TEXT],
  ['text2', 'cardStrong', AA_TEXT],
  ['text3', 'cardStrong', AA_TEXT],
  ['text4', 'cardStrong', AA_TEXT],
  ['text', 'inset', AA_TEXT],
  ['text2', 'inset', AA_TEXT],
  ['text3', 'inset', AA_TEXT],
  ['text4', 'inset', AA_TEXT],
  ['text', 'bg', AA_TEXT],
  ['text2', 'bg', AA_TEXT],
  ['text3', 'bg', AA_TEXT],
  ['text4', 'bg', AA_TEXT],
  ['lime', 'card', AA_TEXT],
  ['lime', 'cardStrong', AA_TEXT],
  ['lime', 'inset', AA_TEXT],
  ['lime', 'limeDim', AA_LARGE],
  ['onLime', 'lime', AA_TEXT],
  ['danger', 'card', AA_TEXT],
  ['danger', 'dangerDim', AA_TEXT],
];
const glassFails = [];
for (const [fg, bg, min] of PALETTE_PAIRS) {
  const w = worst(fg, bg);
  const ok = w.min >= min;
  if (!ok) paletteFails.push({ fg, bg, min, ...w });
  console.log(
    '  ' +
      fg.padEnd(10) +
      bg.padEnd(10) +
      SKIN_NAMES.map((s) => (fmt(w.per[s]) + (w.per[s] < min ? '✗' : ' ')).padStart(11)).join('') +
      '  ' +
      min.toFixed(1) +
      (ok ? ' ✓' : ' ✗'),
  );
}

console.log('\n  —— 어두운 유리(GLASS) 고정 팔레트 ——');
console.log('  ' + '글씨'.padEnd(16) + '바탕'.padEnd(18) + '대비'.padStart(8) + '  기준');
for (const [fg, bg, min] of GLASS_PAIRS) {
  const r = glassRatio(fg, bg);
  const ok = r !== null && r >= min;
  glassFails.push({ fg, bg, min, r });
  console.log(
    '  ' + ('GLASS.' + fg).padEnd(16) + ('GLASS.' + bg).padEnd(18) + fmt(r).padStart(8) + '  ' + min.toFixed(1) + (ok ? ' ✓' : ' ✗'),
  );
}
for (const f of glassFails) {
  if (f.r === null || f.r < f.min) {
    paletteFails.push({ fg: `GLASS.${f.fg}`, bg: `GLASS.${f.bg}`, min: f.min, minSkin: 'glass', per: {}, min: f.r ?? 0 });
  }
}

console.log('\n  ── 쓰면 안 되는(또는 규격상 그대로 두는) 낮은 대비 조합 참고 ──');
for (const [fg, bg, min] of KNOWN_LOW) {
  const w = worst(fg, bg);
  const lowSkins = SKIN_NAMES.filter((s) => w.per[s] < min).join(', ') || '-';
  console.log(`  ${fg} on ${bg}: ` + SKIN_NAMES.map((s) => `${s} ${fmt(w.per[s])}`).join(' · ') + `  (낮음: ${lowSkins})`);
}

// ───────────────────────── 2) 화면(.tsx) 검사 ─────────────────────────

const DEFAULT_FILES = [
  // 2026-12-31 하단 유리 도크(IMG_5392) + 솟아오른 오브 퀵 액션
  'src/components/TabBar.tsx',
  'src/components/OrbDockButton.tsx',
  'src/components/OrbQuickMenu.tsx',
  // 2026-12-31 구인구직 상세 시트(구인 공고 · 구직글) — 공용 껍데기 RiseDetailSheet
  'src/components/RiseDetailSheet.tsx',
  'src/components/JobDetailSheet.tsx',
  'src/components/JobDetailView.tsx',
  'src/components/SeekerDetailSheet.tsx',
  'src/components/SeekerDetailView.tsx',
  'src/app/(tabs)/jobs.tsx',
  // 2027-01-01 구인·구직 정렬 + 상세 필터 통합 유리 시트
  'src/components/JobsFilterSheet.tsx',
  // 2026-12-31 공정 한 줄 유리 캡슐 바 · 구인·구직 유리 카드
  'src/components/ProcessBar.tsx',
  'src/components/JobCard.tsx',
  'src/components/SeekerCard.tsx',
  'src/app/job/[id].tsx',
  'src/app/seeker-detail/[id].tsx',
  // 2026-12-31 커뮤니티 목록 컴팩트 행(작은 썸네일) · 글 상세 시트
  'src/components/CommunityFeedRow.tsx',
  'src/components/PostDetailSheet.tsx',
  'src/components/PostDetailView.tsx',
  'src/app/(tabs)/community.tsx',
  'src/app/post/[id].tsx',  // 2026-12-31 「New 3D」 도구 — 찍기 · 360° 로드뷰 만들기 · 만든 것 목록 한 화면
  'src/components/New3DTool.tsx',
  // 빌드 30 에서 바꾼 화면 — 3D 뷰어(SceneKit 모달) · 저장 목록 · 결과 카드 · 3D 라이다 도구
  'src/components/Lidar3DTool.tsx',
  'src/components/OnDevice3dResultCard.tsx',
  'src/components/OnDevice3DViewerModal.tsx',
  'src/components/Saved3dList.tsx',
  'src/components/WalkScanModal.tsx',
  // 채광·방위·높이 도구 (JS/OTA)
  'src/components/SunCompassTool.tsx',
  // 2026-12-31 새 현장 도구 7종 (배관·전선 지도 · 하자 검수 · 영수증 지출 · 규격 체커 · 자재 카운터 · 물방울 수평계 · 금속 탐지기)
  'src/components/FieldToolBits.tsx',
  'src/components/VoiceNoteButton.tsx',
  'src/components/PipeMapTool.tsx',
  'src/components/DefectCheckTool.tsx',
  'src/components/ReceiptTool.tsx',
  'src/components/BoltCheckerTool.tsx',
  'src/components/MaterialCounterTool.tsx',
  'src/components/BubbleLevelTool.tsx',
  'src/components/MetalDetectorTool.tsx',
  // 2026-12-31 다른 회원 공개 프로필 (/user/:id) — v2 개인 프로필 페이지(시안 3종)
  'src/components/PublicProfileScreen.tsx',
  'src/components/profile/ProfileCards.tsx',
  'src/components/profile/ProfileEditSheet.tsx',
  'src/components/profile/ProfilePortfolioViewer.tsx',
  'src/app/user/[id].tsx',
  // 32번 현장 출퇴근 지오펜스 알림 도구
  'src/components/GeofenceTool.tsx',
  // 2027-01-01 white-lime 전수 수정 — 상단 헤더·시트·마이·도구 아이콘·AI 검색 시트
  'src/components/TabTopHeader.tsx',
  'src/components/BottomSheet.tsx',
  'src/components/SettingsSheet.tsx',
  'src/components/NotificationsPanel.tsx',
  'src/components/MyPanel.tsx',
  'src/components/ToolGlyph.tsx',
  'src/components/HomeCommandSheet.tsx',
  // 2027-01-02 앱 안 네이티브 자재 편집샵 (/shop) — 목록 · 상세 시트 · 장바구니/주문 시트 · 사진
  'src/app/shop.tsx',
  'src/components/ShopDetailSheet.tsx',
  'src/components/ShopCartSheet.tsx',
  'src/components/ShopOrdersSheet.tsx',
  'src/components/ShopScrapSheet.tsx',
  'src/components/ShopPhoto.tsx',
  // 2027-01-02 정렬 시트 · 글쓰기 FAB(연필 위 · 글쓰기 아래)
  'src/components/ShopSortSheet.tsx',
  'src/components/WriteFab.tsx',
];

/** 파일에서 스타일 규칙 { name: { backgroundColor: colors.X, color: colors.Y, fontSize: 26 ... } } 를 뽑는다 */
function parseStyleRules(src) {
  const rules = {};
  // StyleSheet.create({ ... }) 블록 안의 한 단계 객체만 (중첩은 건너뜀)
  const re = /(?:^|\n)\s{2,4}(\w+):\s*\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(src))) {
    const name = m[1];
    const body = m[2];
    if (!/(backgroundColor|color|fontSize|tintColor|borderColor)/.test(body)) continue;
    const rule = {};
    let t = /backgroundColor:\s*(colors|GLASS)\.(\w+)/.exec(body);
    if (t) rule.bg = tokenKey(t[1], t[2]);
    t = /(?:^|[,\s{])color:\s*(colors|GLASS)\.(\w+)/.exec(body);
    if (t) rule.color = tokenKey(t[1], t[2]);
    t = /fontSize:\s*([\d.]+)/.exec(body);
    if (t) rule.fontSize = +t[1];
    if (rule.bg || rule.color || rule.fontSize) rules[name] = rule;
  }
  return rules;
}

/** 표현식(style={...} / color={...})에서 colors.X 토큰 나열 (등장 순) */
function tokensIn(expr) {
  const out = [];
  const re = /(colors|GLASS)\.(\w+)/g;
  let m;
  while ((m = re.exec(expr))) out.push(tokenKey(m[1], m[2]));
  return out;
}

/**
 * JSX 태그를 훑는다. 중괄호 깊이를 세며 '<태그 ...>' 를 읽고, 스택으로 조상 배경 토큰을 추적.
 * 반환: [{ line, tag, kind:'text'|'icon', colorToken, bgToken, fontSize, expr }]
 */
function scanJsx(src, rules) {
  const findings = [];
  const stack = []; // { tag, bg, line }
  let i = 0;
  const n = src.length;
  const lineAt = (pos) => src.slice(0, pos).split('\n').length;

  function skipToGT(j) {
    // 태그 속성 끝 '>' 까지 (중괄호/따옴표 안의 '>' 는 무시)
    let depth = 0;
    let q = null;
    while (j < n) {
      const c = src[j];
      if (q) {
        if (c === q && src[j - 1] !== '\\') q = null;
        j++;
        continue;
      }
      if (c === '"' || c === "'" || c === '`') {
        q = c;
        j++;
        continue;
      }
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth <= 0) return j;
      j++;
    }
    return n;
  }

  const TAG_RE = /^<([A-Za-z][\w.]*)/;

  while (i < n) {
    if (src[i] === '<') {
      const rest = src.slice(i, i + 40);
      if (rest.startsWith('</')) {
        const m = /^<\/\s*([A-Za-z][\w.]*)?/.exec(rest);
        const name = m && m[1] ? m[1] : '';
        // 가장 가까운 같은 태그를 스택에서 제거
        for (let s = stack.length - 1; s >= 0; s--) {
          if (!name || stack[s].tag === name) {
            stack.splice(s, 1);
            break;
          }
        }
        i += 2 + (name ? name.length : 0);
        continue;
      }
      const m = TAG_RE.exec(rest);
      if (m) {
        const tag = m[1];
        const end = skipToGT(i + m[0].length);
        const attrSrc = src.slice(i + m[0].length, end);
        const selfClose = /\/\s*$/.test(attrSrc);
        const line = lineAt(i);
        // 이 태그 자신의 스타일에서 배경·글씨 토큰
        const styleExprs = [];
        const styleRe = /\bstyle=\{/g;
        let sm;
        while ((sm = styleRe.exec(attrSrc))) {
          // 중괄호 짝 맞춰 표현식 추출
          let k = sm.index + 'style={'.length;
          let depth = 1;
          while (k < attrSrc.length && depth > 0) {
            if (attrSrc[k] === '{') depth++;
            else if (attrSrc[k] === '}') depth--;
            k++;
          }
          styleExprs.push(attrSrc.slice(sm.index + 'style={'.length, k - 1));
        }
        // 스타일을 최상위 쉼표로 나눠 '항상' 과 '조건부(cond && styles.X / cond ? A : B)' 를 구분한다
        let bgOff = null; // 조건이 거짓일 때(항상 적용) 배경 토큰
        let bgOn = null; // 조건이 참일 때(뒤에 덧붙는) 배경 토큰
        let ownColor = null;
        let fontSize = 0;
        const splitTop = (ex) => {
          const parts = [];
          let depth = 0;
          let cur = '';
          for (const ch of ex) {
            if (ch === '(' || ch === '[' || ch === '{') depth++;
            else if (ch === ')' || ch === ']' || ch === '}') depth--;
            if (ch === ',' && depth === 0) {
              parts.push(cur);
              cur = '';
            } else cur += ch;
          }
          if (cur.trim()) parts.push(cur);
          return parts;
        };
        for (const ex of styleExprs) {
          for (const part of splitTop(ex)) {
            const cond = part.includes('&&') || part.includes('?');
            const ib = /backgroundColor:\s*(colors|GLASS)\.(\w+)/.exec(part);
            if (ib) {
              const key = tokenKey(ib[1], ib[2]);
              if (cond) bgOn = key;
              else bgOff = key;
            }
            const ic = /(?:^|[,\s{?:(])color:\s*(colors|GLASS)\.(\w+)/.exec(part);
            if (ic) ownColor = tokenKey(ic[1], ic[2]);
            const fs2 = /fontSize:\s*([\d.]+)/.exec(part);
            if (fs2) fontSize = Math.max(fontSize, +fs2[1]);
            const refs = [...part.matchAll(/styles\.(\w+)/g)].map((x) => x[1]);
            for (const rname of refs) {
              const r = rules[rname];
              if (!r) continue;
              if (r.bg) {
                if (cond) bgOn = r.bg;
                else bgOff = r.bg;
              }
              if (r.color) ownColor = r.color;
              if (r.fontSize) fontSize = Math.max(fontSize, r.fontSize);
            }
          }
        }
        const ownBg = bgOn || bgOff;
        // color={...} 속성 — 조건식이면 [참, 거짓] 두 상태
        const colorAttr = /\bcolor=\{([^{}]*)\}/.exec(attrSrc);
        let attrColors = [];
        let attrOn = null;
        let attrOff = null;
        if (colorAttr) {
          attrColors = tokensIn(colorAttr[1]);
          if (colorAttr[1].includes('?') && attrColors.length >= 2) {
            attrOn = attrColors[0];
            attrOff = attrColors[attrColors.length - 1];
          } else if (attrColors.length) {
            attrOn = attrColors[attrColors.length - 1];
            attrOff = attrOn;
          }
        }
        const isText = tag === 'Text' || tag === 'Animated.Text' || tag === 'AnimatedText';
        const isIcon = /Ionicons|MaterialIcons|Feather|MaterialCommunityIcons|FontAwesome|SimpleLineIcons|AntDesign|EvilIcons|Entypo|Foundation|Octicons|Zocial/.test(tag);
        const isContainer = !isText && !isIcon;

        // 조상 배경 상태(항상/조건부)
        let ancOff = null;
        let ancOn = null;
        for (let s = stack.length - 1; s >= 0; s--) {
          if (stack[s].bgOff || stack[s].bgOn) {
            ancOff = stack[s].bgOff;
            ancOn = stack[s].bgOn || stack[s].bgOff;
            break;
          }
        }
        if (isText || isIcon) {
          const colorOn = attrOn || ownColor;
          const colorOff = attrOff || ownColor;
          const stateOnBg = bgOn || bgOff || ancOn || ancOff;
          const stateOffBg = bgOff || ancOff;
          const kind = isIcon ? 'icon' : 'text';
          if (colorOn && stateOnBg) {
            findings.push({ line, tag, kind, colorToken: colorOn, bgToken: stateOnBg, fontSize });
          }
          if (colorOff && stateOffBg && (colorOff !== colorOn || stateOffBg !== stateOnBg)) {
            findings.push({ line, tag, kind, colorToken: colorOff, bgToken: stateOffBg, fontSize });
          }
        }
        if (!selfClose) {
          stack.push({ tag, bgOff: isContainer ? bgOff : null, bgOn: isContainer ? bgOn : null, line });
        }
        i = end + 1;
        continue;
      }
    }
    i++;
  }
  return findings;
}

function checkScreen(relPath) {
  const abs = path.join(ROOT, relPath);
  if (!fs.existsSync(abs)) {
    console.log(`  (없음: ${relPath})`);
    return { fails: [], rows: 0 };
  }
  const src = fs.readFileSync(abs, 'utf8');
  const rules = parseStyleRules(src);
  const findings = scanJsx(src, rules);
  let rows = 0;
  const fails = [];
  console.log(`\n■ 화면 검사: ${relPath}  (토큰 조합 ${findings.length}개 · 스타일 규칙 ${Object.keys(rules).length}개)`);
  for (const f of findings) {
    if (!f.bgToken) continue; // 배경 토큰이 없는 곳(카메라 화면 위 흰 글씨 등)은 토큰으로 검사할 수 없어 건너뜀
    rows++;
    const min = f.kind === 'icon' ? AA_ICON : f.fontSize >= 24 ? AA_LARGE : AA_TEXT;
    const fgGlass = f.colorToken.startsWith('GLASS.');
    const bgGlass = f.bgToken.startsWith('GLASS.');
    if (fgGlass || bgGlass) {
      // 어두운 유리(GLASS) 화면 — 스킨과 무관한 고정 팔레트로 계산한다 (둘 중 하나만 GLASS 면 계산하지 않는다)
      if (!fgGlass || !bgGlass) continue;
      const r = glassRatio(f.colorToken.slice(6), f.bgToken.slice(6));
      if (r === null) continue;
      if (r < min) {
        fails.push({ file: relPath, line: f.line, tag: f.tag, color: f.colorToken, bg: f.bgToken, min, minSkin: 'glass', per: {}, min: r });
        console.log(`  ✗ ${relPath}:${f.line} <${f.tag}> bg=${f.bgToken} color=${f.colorToken}  GLASS ${fmt(r)}  (기준 ${min})`);
      }
      continue;
    }
    const w = worst(f.colorToken, f.bgToken);
    const ok = w.min >= min;
    if (!ok) {
      fails.push({ file: relPath, line: f.line, tag: f.tag, color: f.colorToken, bg: f.bgToken, min, ...w });
      console.log(`  ✗ ${relPath}:${f.line} <${f.tag}> bg=${f.bgToken} color=${f.colorToken}  ` + SKIN_NAMES.map((s) => `${s} ${fmt(w.per[s])}`).join(' · ') + `  (기준 ${min})`);
    }
  }
  console.log(`  검사한 조합 ${rows}개 · 실패 ${fails.length}개`);
  return { fails, rows };
}

const files = process.argv.slice(2).length ? process.argv.slice(2) : DEFAULT_FILES;
const screenFails = [];
let totalRows = 0;
for (const f of files) {
  const r = checkScreen(f);
  screenFails.push(...r.fails);
  totalRows += r.rows;
}

// ───────────────────────── 요약 ─────────────────────────
let minPaletteRatio = Infinity;
for (const [fg, bg] of PALETTE_PAIRS) minPaletteRatio = Math.min(minPaletteRatio, worst(fg, bg).min);

console.log('\n── 요약 ──');
console.log(`스킨: ${SKIN_NAMES.join(', ')}`);
console.log(`팔레트 조합 ${PALETTE_PAIRS.length}개 중 실패 ${paletteFails.length}개 (최소 대비 ${minPaletteRatio.toFixed(2)})`);
console.log(`화면 ${files.length}개 · 검사 조합 ${totalRows}개 · 실패 ${screenFails.length}개`);
if (paletteFails.length || screenFails.length) {
  console.log('❌ 색 대비 기준 미통과 — 위 ✗ 항목을 고치세요.');
  process.exit(1);
}
console.log('✅ 색 대비 검사 통과');
