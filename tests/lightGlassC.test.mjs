// 실행: node --experimental-strip-types --test tests/lightGlassC.test.mjs
// 2027-01-02 라이트(white-lime) C안(유리·타이포·문구 정리) 최종 확정 반영 검증 —
//   · 진짜 유리(expo-glass-effect GlassView) + 미지원 환경 자동 폴백
//   · 라이트 타이포(제목 600 · 큰 제목 자간 -.032em · 숫자 tabular)
//   · 라이트에서만 부가 문구를 덜어 냄(다크는 그대로) · 오로라 라임 .40
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('LightGlass — expo-glass-effect 를 top-level import 하지 않고 try/catch 로만 쓰며, GlassView 조건(ios · API · Liquid)을 모두 확인', () => {
  const src = read('src/components/LightGlass.tsx');
  assert.ok(!/^\s*import .*expo-glass-effect/m.test(src), 'top-level import 금지 (웹·구형 iOS 크래시 방지)');
  assert.ok(src.includes("require('expo-glass-effect')"));
  assert.ok(src.includes("Platform.OS === 'ios'"));
  assert.ok(src.includes('isGlassEffectAPIAvailable'));
  assert.ok(src.includes('isLiquidGlassAvailable'));
  assert.ok(src.includes('try {') && src.includes('} catch {'));
  assert.ok(src.includes('<Native'), '네이티브 GlassView 를 그린다');
  assert.ok(src.includes("testID={Native ? 'light-glass-native' : 'light-glass-fallback'}"));
  // notes.md 1장 수치 그대로
  for (const v of [
    "top: 'rgba(255,255,255,0.58)'",
    "mid: 'rgba(255,255,255,0.42)'",
    "bot: 'rgba(255,255,255,0.45)'",
    "pillTop: 'rgba(255,255,255,0.66)'",
    "pillBot: 'rgba(255,255,255,0.50)'",
    "border: 'rgba(255,255,255,0.72)'",
    "pillBorder: 'rgba(255,255,255,0.80)'",
    '0px 8px 24px rgba(60,80,100,0.10)',
  ]) {
    assert.ok(src.includes(v), 'LightGlass: ' + v);
  }
  // 상단 1px 하이라이트 띠(가운데 60%) · 아래 유리 두께 림
  assert.ok(src.includes("left: '20%'") && src.includes("width: '60%'"));
  assert.ok(src.includes('rgba(255,255,255,0.98)'));
  assert.ok(src.includes("backgroundColor: 'rgba(255,255,255,0.32)'"));
});

test('GlassCard — 라이트는 LightGlassFill(진짜 유리/폴백), 다크는 기존 GLASS sheen·rim 그대로', () => {
  const src = read('src/components/GlassCard.tsx');
  assert.ok(src.includes('<LightGlassFill radius={radius} glow={glow} />'));
  assert.ok(src.includes("const light = getThemeSkin() === 'white-lime';"));
  // 다크 스킨 코드 불변
  assert.ok(src.includes('colors={GLASS.sheen}'));
  assert.ok(src.includes('colors={GLASS.rim}'));
  assert.ok(src.includes('backgroundColor: GLASS.card,'));
  assert.ok(src.includes('borderColor: GLASS.border,'));
  assert.ok(src.includes('borderColor: \'rgba(200,255,62,0.30)\''));
  // 라이트 카드는 바탕 투명 + 흰 테두리(.72) + 쿨 그림자
  assert.ok(src.includes('...LIGHT_CARD_STYLE'));
  assert.ok(src.includes("backgroundColor: 'transparent'"));
});

test('tokens — 라이트 팔레트(중성 잉크·차콜)와 라이트 타이포 스펙', () => {
  const src = read('src/theme/tokens.ts');
  const wl = /const WHITE_LIME: Palette = \{([\s\S]*?)\n\};/.exec(src);
  assert.ok(wl, 'WHITE_LIME 팔레트');
  for (const v of [
    "ink: '#2B343C'",
    "ink2: '#4E5963'",
    "ink3: '#57626C'",
    "ink4: '#5A6570'",
    "lime: '#262F37'",
    "limeInk: '#2B343C'",
    "onLime: '#FFFFFF'",
    "cardBorder: 'rgba(255,255,255,0.72)'",
    "dockScrim: '#F1F3F5'",
  ]) {
    assert.ok(wl[1].includes(v), 'WHITE_LIME: ' + v);
  }
  assert.ok(src.includes('const LIGHT_TYPE_SPECS'));
  assert.ok(/screenTitle: \{ fontSize: 28, lineHeight: 34, fontWeight: '600', letterSpacing: -0\.9 \}/.test(src));
  assert.ok(/header: \{ fontSize: 21, lineHeight: 26, fontWeight: '600', letterSpacing: -0\.63 \}/.test(src));
  assert.ok(/cardTitle: \{ fontSize: 16\.5, lineHeight: 22, fontWeight: '600', letterSpacing: -0\.36 \}/.test(src));
  // 라이트 스킨일 때만 LIGHT_TYPE_SPECS 를 얹는다
  assert.ok(src.includes("activeSkin === 'white-lime' ? LIGHT_TYPE_SPECS[key] : undefined"));
  // 다크 타이포 스펙은 그대로 (screenTitle 26/700)
  assert.ok(/screenTitle: \{ fontSize: 26, lineHeight: 35, fontWeight: '700', letterSpacing: -0\.6/.test(src));
});

test('AuroraBackground — 오로라 중심 알파: lime .40 (기존 .72에서 낮춤) · mint .56 · ivory .58 · sky .56 · peach .44', () => {
  const src = read('src/components/AuroraBackground.tsx');
  assert.ok(/aurora-lime\.png'\), size: [\d.]+, x: [\d.]+, y: [\d.]+, dx: [-\d.]+, dy: [-\d.]+, dur: \d+, scale: [\d.]+, scaleTo: [\d.]+, opacity: 0\.40 \}/.test(src));
  assert.ok(/aurora-mint\.png'\).*opacity: 0\.56 \}/.test(src));
  assert.ok(/aurora-ivory\.png'\).*opacity: 0\.58 \}/.test(src));
  assert.ok(/aurora-sky\.png'\).*opacity: 0\.56 \}/.test(src));
  assert.ok(/aurora-peach\.png'\).*opacity: 0\.44 \}/.test(src));
  assert.ok(!src.includes('opacity: 0.72'), '라임 .72 제거');
  // 다크 스킨에서는 아무것도 그리지 않는다
  assert.ok(src.includes('if (!light) return null;'));
});

test('홈(라이트) — 히어로 34/600/-.032em · 보조줄 숨김 · 행 보조줄 숨김 · 3줄 카드', () => {
  const home = read('src/app/(tabs)/home.tsx');
  assert.ok(home.includes('fontSize: L ? 34 : 31'));
  assert.ok(home.includes('letterSpacing: -1.09'), '34 × -.032em = -1.09');
  assert.ok(home.includes('fontSize: 21,\n    lineHeight: 25,\n    fontWeight: \'700\',\n    letterSpacing: -0.59,\n    fontVariant: [\'tabular-nums\'],'), '119건 21/700 tabular');
  assert.ok(home.includes('fontVariant: [\'tabular-nums\']'), '금액 tabular');
  // 보조줄 숨김(라이트에서만) — 다크 분기 그대로 남아 있다
  assert.ok(home.includes('{isLight ? null : (\n              <Text style={[styles.subline'));
  assert.ok(home.includes('{light ? null : (\n                  <Text style={styles.hireMeta}'));
  // 보조줄 렌더는 라이트에서 꺼진 분기 하나뿐이다 (숨김 분기 밖에 맨몸 hireMeta Text 가 없다)
  assert.equal((home.match(/<Text style={styles\.hireMeta}/g) || []).length, 1);
  assert.ok(home.includes('light ? HS.text2 : HS.lime'), '전체 보기 화살표 — 라이트 잉크2');
  assert.ok(home.includes('<LightGlassFill pill radius={16} />'), '동네 알약 진한 유리');
});

test('구인구직(라이트) — 3줄 카드(역할 칩·시간·메타 숨김) · 부제 숨김 · 유리 알약', () => {
  const jobs = read('src/app/(tabs)/jobs.tsx');
  assert.ok(jobs.includes('const light = isLightSkin(themeVersion);'));
  assert.ok(jobs.includes('{light ? null : (\n                      <Text style={styles.secSub}>'), '부제 숨김(라이트)');
  assert.ok(jobs.includes('{light ? <LightGlassFill pill radius={20} /> : null}'), '구인|구직 유리 알약');
  assert.ok(jobs.includes('{light ? <LightGlassFill pill radius={21} /> : null}'), '검색 유리 버튼');
  assert.ok(jobs.includes('{light ? <LightGlassFill pill radius={17} /> : null}'), '정렬 알약 유리');
  assert.ok(jobs.includes('style={styles.filterPill}'), '정렬 알약 스타일 이름 유지');
  assert.ok(jobs.includes('fontSize: light ? 21 : 20,'), '섹션 제목 라이트 21');

  const card = read('src/components/JobCard.tsx');
  assert.ok(card.includes('const light = isLightSkin(useThemeVersion());'));
  assert.ok(card.includes('<LightGlassFill radius={24} />'));
  assert.ok(card.includes('{light ? null : <RoleBadges role={job.role} />}'), '역할 칩 숨김(라이트)');
  assert.ok(card.includes('{light ? null : (\n            <Text style={styles.metaText}'), '메타 숨김(라이트)');
  assert.ok(card.includes('{light ? null : (\n            <Text style={styles.time} numberOfLines={1}>{timeAgo(job.minsAgo)}</Text>\n          )}'), '시간 숨김(라이트)');
  assert.ok(card.includes('{job.urgent && !closed && !light ? <BorderBeam /> : null}'), '라이트 테두리 라임 빔 없음');
  assert.ok(card.includes('fontSize: 16.5,\n    lineHeight: 22,\n    fontWeight: \'600\',\n    letterSpacing: -0.36,'), '카드 제목 16.5/600');
  assert.ok(card.includes('fontSize: 17.5,\n    lineHeight: 22,\n    fontWeight: \'700\',\n    letterSpacing: -0.385,'), '금액 17.5/700');
  assert.ok(card.includes("fontVariant: ['tabular-nums']"), '금액 tabular');
  // 다크 카드 요소 불변
  assert.ok(card.includes('borderColor: colors.line2'));
  assert.ok(card.includes('styles.cornerGlow') && card.includes('styles.rimGlow'));
  assert.ok(card.includes('colors.limeDim') && card.includes('colors.limeLine'));
});

test('마이(라이트) — 타일·프로필·신뢰도 카드 유리 + 부가 문구 숨김(다크는 유지)', () => {
  const panel = read('src/components/MyPanel.tsx');
  const gauge = read('src/components/TempGauge.tsx');
  // 타일 부제 4개 숨김 · 아이콘은 다크에서 limeInk 그대로
  assert.ok(panel.includes('{light ? null : <Text style={styles.quickSub} numberOfLines={2}>현장 노트 · 3D</Text>}'));
  assert.ok(panel.includes('{light ? null : <Text style={styles.quickSub} numberOfLines={2}>일정 모아보기</Text>}'));
  assert.ok(panel.includes('{light ? null : <Text style={styles.quickSub} numberOfLines={2}>받을 돈 · 나갈 돈</Text>}'));
  assert.ok(panel.includes('{light ? null : <Text style={styles.quickSub} numberOfLines={2}>{shopOrderTileSub(shopOrderCount)}</Text>}'));
  assert.ok(panel.includes('name="business-outline" size={21} color={colors.limeInk}'));
  // 로그인 배너 설명문 · 프로필 부제·칩 · Lv.3 프로 · 진행 요약 숨김
  assert.ok(panel.includes('{light ? null : (\n                <Text style={styles.loginSub}>휴대폰 번호로 가입하면 올린 글이 실제로 올라가요</Text>\n              )}'));
  assert.ok(panel.includes('{light ? null : (\n              <Text style={styles.profileSub} numberOfLines={1}>'));
  assert.ok(panel.includes('{light ? null : (\n              <View style={styles.profileBadges}>'));
  assert.ok(panel.includes('{light ? `Lv.${next.current.lv}` : `Lv.${next.current.lv} ${next.current.ko}`}'));
  assert.ok(panel.includes('{light ? null : <Text style={styles.progressSummary}>{next.summary}</Text>}'));
  // 신뢰도 숫자 44/700/-.04em tabular
  assert.ok(panel.includes('fontSize: L ? 44 : 38'));
  assert.ok(panel.includes('letterSpacing: L ? -1.76 : -1'), '44 × -.04em = -1.76');
  // 유리 카드 5종
  assert.equal((panel.match(/<LightGlassFill radius=\{20\} \/>/g) || []).length, 4, '타일 4칸 유리');
  assert.ok(panel.includes('<LightGlassFill radius={24} />'), '프로필·신뢰도 카드 유리');
  // TempGauge — 라이트 눈금 숫자 숨김 + 차콜 게이지
  assert.ok(gauge.includes('showScale && !light'));
  assert.ok(gauge.includes("backgroundColor: '#28313A'"));
});

test('오브 퀵 메뉴(라이트) — 유리 판(라운드 30) + 어두운 딤·흰 빛덩어리 없음 · NEW 차콜', () => {
  const menu = read('src/components/OrbQuickMenu.tsx');
  assert.ok(menu.includes('{light ? <LightGlassFill radius={30} /> : null}'));
  assert.ok(menu.includes('{light ? null : (\n          <Animated.View pointerEvents="none" style={[styles.glowWrap'));
  assert.ok(menu.includes('light && styles.scrimLight'));
  assert.ok(menu.includes("scrimLight: {\n      backgroundColor: 'rgba(43,52,60,0.05)',\n    },"));
  assert.ok(menu.includes('borderRadius: L ? 6 : 10'), 'NEW 배지 라운드 6');
  assert.ok(menu.includes("backgroundColor: L ? 'rgba(255,255,255,0.55)' : colors.surface2"), '검색 알약 흰 .55');
  assert.ok(menu.includes('fontSize: 21,'), '행 제목 21 유지');
});

test('도크·헤더 — 라이트는 흰 림·쿨 그림자만, 도크 유리 농도(0.84)는 그대로', () => {
  const tab = read('src/components/TabBar.tsx');
  assert.ok(tab.includes("light ? ['rgba(255,255,255,0)', colors.dockRim, 'rgba(255,255,255,0)'] : ['rgba(200,255,62,0)', colors.dockRim, 'rgba(200,255,62,0)']"));
  assert.ok(tab.includes("boxShadow: '0px 6px 18px rgba(60,80,100,0.11), 0px 1px 3px rgba(60,80,100,0.06)'"));
  assert.ok(tab.includes('styles.dockSheen') && tab.includes('colors={GLASS.sheen}'));
  const head = read('src/components/TabTopHeader.tsx');
  assert.ok(head.includes('{lightPill ? <LightGlassFill pill radius={16} /> : null}'));
  assert.ok(head.includes('pillBg: \'rgba(255,255,255,0.72)\''), '다크/기본 tone 문자열 유지');
});
