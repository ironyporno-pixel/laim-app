// 실행: node --experimental-strip-types --test tests/whiteLimeDone.test.mjs
// 2027-01-01 white-lime 전수 수정(H-1 ~ H-7) 소스 검증 — 스킨 대응 색 · 밝은 유리 시트 · 도구/마이 아이콘 ·
// 실시간 스킨 전환(리마운트) · AI 검색 히어로 오브.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('H-1 상단 헤더 — white-lime 에서 워드마크·위치 칩·핀·화살표·알림 종이 스킨 대응 색', () => {
  const head = read('src/components/TabTopHeader.tsx');
  assert.ok(head.includes("if (getThemeSkin() === 'white-lime')"));
  assert.ok(head.includes('ink: colors.ink'));
  assert.ok(head.includes('accent: colors.limeInk'));
  assert.ok(head.includes('pillBg: \'rgba(255,255,255,0.72)\''));
  assert.ok(head.includes('bell: colors.ink'));
  // 고정 흰 워드마크·흰 알파 칩 제거
  assert.ok(!head.includes("color: '#FFFFFF'"));
  assert.ok(!head.includes("backgroundColor: 'rgba(255,255,255,0.07)'"));
  assert.ok(head.includes('color={tone.accent}'));
  assert.ok(head.includes('color={tone.chevron}'));
  assert.ok(head.includes('<HeaderRightActions color={tone.bell} />'));
  // 다크 스킨은 기존 그대로
  assert.ok(head.includes("ink: '#FFFFFF'"));
  assert.ok(head.includes('accent: SPATIAL.lime'));
  // 홈의 알림 종 기본값은 SPATIAL.text 유지 — 2027-01-02 재설계: 라이트 홈은 밝은 배경 위라 잉크색을 넘긴다
  const right = read('src/components/HeaderRightActions.tsx');
  assert.ok(right.includes('color = SPATIAL.text'));
  assert.ok(read('src/app/(tabs)/home.tsx').includes('<HeaderRightActions color={isLight ? colors.ink : SPATIAL.text} />'));
});

test('H-2 BottomSheet floating — white-lime 은 밝은 미색 유리 판·밝은 손잡이/닫기/림, 다크는 기존 그대로', () => {
  const sheet = read('src/components/BottomSheet.tsx');
  assert.ok(sheet.includes("const light = getThemeSkin() === 'white-lime';"));
  assert.ok(sheet.includes("backgroundColor: light ? 'rgba(252,248,240,0.97)' : 'rgba(10,16,12,0.97)'"));
  assert.ok(sheet.includes("borderColor: light ? colors.line2 : 'rgba(200,255,62,0.24)'"));
  assert.ok(sheet.includes("handleFloating: {\n    backgroundColor: light ? 'rgba(60,48,28,0.22)' : 'rgba(255,255,255,0.22)',"));
  assert.ok(sheet.includes('const LIGHT_RIM'));
  assert.ok(sheet.includes('colors={light ? LIGHT_RIM : GLASS.rim}'));
  assert.ok(sheet.includes('color={light ? colors.ink2 : GLASS.text2}'));
  assert.ok(sheet.includes('useThemeVersion();'));
  // glass 판(로그인·현장노트 등 다크 고정 화면)은 그대로
  assert.ok(sheet.includes("backgroundColor: 'rgba(10,16,12,0.97)'"));
});

test('H-3 ProfileEditSheet — GLASS 흰 글씨를 스킨 글씨 색으로, 칩 채움만 라임 유지', () => {
  const edit = read('src/components/profile/ProfileEditSheet.tsx');
  // 커버 기본 배경(고정 다크 그라데이션) 위 두 곳만 GLASS 유지
  const glassCount = (edit.match(/GLASS\./g) || []).length;
  assert.equal(glassCount, 2, 'GLASS 는 커버 기본 배경 위 글씨 2곳만');
  assert.ok(edit.includes('color: colors.ink,'));
  assert.ok(edit.includes('color: colors.ink3'));
  assert.ok(edit.includes('useThemedStyles') || edit.includes('themedStyles(() =>'));
  assert.ok(edit.includes('chipOn: { backgroundColor: colors.lime, borderColor: colors.lime }'));
  assert.ok(edit.includes('useThemeVersion();'));
});

test('H-4 ToolGlyph — 도구 아이콘 스트로크를 limeInk 로 (라임 배지 배경은 lime 유지)', () => {
  const glyph = read('src/components/ToolGlyph.tsx');
  assert.ok(!glyph.includes('color={colors.lime}'), 'color={colors.lime} 남아 있으면 안 된다');
  assert.ok((glyph.match(/color=\{colors\.limeInk\}/g) || []).length >= 18);
  // 라임 채운 배지 4종(NO·NEW·360·알림 종)은 라임 그대로 — onLime 글씨
  assert.equal((glyph.match(/backgroundColor: colors\.lime,/g) || []).length, 4);
  assert.ok(!/borderColor: colors\.lime,/.test(glyph));
  assert.ok(!/backgroundColor: colors\.lime, opacity/.test(glyph));
});

test('H-5 MyPanel — 타일 아이콘을 limeInk 로', () => {
  const panel = read('src/components/MyPanel.tsx');
  const icons = panel.match(/<Ionicons[^>]*color=\{colors\.lime\}/g) || [];
  assert.equal(icons.length, 0, 'MyPanel 에 연한 라임 아이콘이 남아 있으면 안 된다');
  assert.ok(panel.includes('name="business-outline" size={21} color={colors.limeInk}'));
  assert.ok(panel.includes('name={tile.icon as IoniconName} size={20} color={colors.limeInk}'));
});

test('H-6 AI 검색 시트 — white-lime 은 밝은 유리 시트(commandTone), 다크는 기존 어두운 유리 그대로', () => {
  const sheet = read('src/components/HomeCommandSheet.tsx');
  assert.ok(sheet.includes("sheetBg: '#F5F7F9'"), 'white-lime 시트 바탕 — 2027-01-02 재설계 쿨 화이트 불투명(홈 글씨 비침 제거)');
  assert.ok(sheet.includes("sheetBg: '#0A0F0C'"));
  assert.ok(sheet.includes('const tone = commandTone();'));
  // JSX 에 고정 다크 SPATIAL 색이 남아 있지 않다 (tone 을 거친다)
  const jsxStart = sheet.indexOf('  return (\n    <Modal visible={visible} transparent');
  const jsxEnd = sheet.indexOf('const styles = themedStyles(');
  const jsx = sheet.slice(jsxStart, jsxEnd);
  assert.ok(jsxStart > 0 && jsxEnd > jsxStart);
  assert.ok(!/SPATIAL\./.test(jsx), 'JSX 에 SPATIAL 고정 다크 색이 남아 있다');
  assert.ok(jsx.includes('placeholderTextColor={tone.placeholder}'));
  assert.ok(sheet.includes('themedStyles(() => {\n  const t = commandTone();'));
});

test('H-7 실시간 스킨 전환 — 탭 화면 스킨별 리마운트 · 오버레이 시트 스킨별 키 · 탭 루트 구독', () => {
  const layout = read('src/app/(tabs)/_layout.tsx');
  assert.ok(layout.includes('screenLayout={screenLayout}'));
  assert.ok(layout.includes('key={`skin-v-${version}`}'));
  assert.ok(layout.includes('const ScreenSkinBoundary = React.memo(function ScreenSkinBoundary'));
  assert.ok(layout.includes('const screenLayout = useCallback('));
  const host = read('src/components/HeaderOverlayHost.tsx');
  assert.ok(host.includes('useThemeVersion();'));
  assert.ok(host.includes('key={`notifications-${skin}`}'));
  assert.ok(host.includes('key={`me-${skin}`}'));
  assert.ok(host.includes('key={`settings-${skin}`}'));
  assert.ok(host.includes('key={`alert-${skin}`}'));
  assert.ok(host.includes('key={`login-${skin}`}'));
  assert.ok(host.includes('key={`withdraw-${skin}`}'));
  // 시트 내용이 스킨 버전에 묶인 스타일을 쓴다
  assert.ok(read('src/components/SettingsSheet.tsx').includes('const styles = useThemedStyles(makeStyles);'));
  assert.ok(read('src/components/MyPanel.tsx').includes('const styles = useThemedStyles(makeStyles);'));
});

test('AI 검색 히어로 오브 — 186pt(124pt 의 1.5배) · 올라오며 탄성으로 커짐 · 닫힘 반대 모션 · 대기 3.2~4.2초 호흡 · 생각 펄스 · 밝은 오브 아트', () => {
  const sheet = read('src/components/HomeCommandSheet.tsx');
  const size = /const HERO_ORB_SIZE = (\d+);/.exec(sheet);
  assert.ok(size && +size[1] === 186 && +size[1] === Math.round(124 * 1.5), '오브 186pt(1.5×): ' + (size && size[1]));
  assert.ok(sheet.includes('withSpring(1, HERO_ORB_SPRING)'));
  assert.ok(/translateY: mixv\(54, 0, enter\.value\)/.test(sheet));
  assert.ok(/scale: mixv\(0\.56, 1, enter\.value\)/.test(sheet));
  assert.ok(sheet.includes('withTiming(0, { duration: HERO_ORB_EXIT_MS'));
  const half = /const HERO_BREATH_HALF_MS = (\d+);/.exec(sheet);
  assert.ok(half && +half[1] * 2 >= 3200 && +half[1] * 2 <= 4200, '대기 호흡 3.2~4.2초: ' + (half && +half[1] * 2));
  assert.ok(sheet.includes('HERO_THINK_HALF_MS'));
  assert.ok(sheet.includes('assets/orb/orb-liquid-light.png'));
  assert.ok(sheet.includes('assets/orb/orb-glass-back-light.png'));
  assert.ok(sheet.includes('assets/orb/orb-glass-front-light.png'));
  assert.ok(sheet.includes('assets/orb/orb-halo-light.png'));
  // 기존 작은 54pt 오브는 히어로로 일원화 — 녹음 바 안 중복 오브 제거
  const recIdx = sheet.indexOf('<View style={styles.recBar}>');
  assert.ok(recIdx > 0);
  assert.ok(!sheet.slice(recIdx, recIdx + 400).includes('VoiceReactiveOrb'), '녹음 바 안 미니 오브 제거');
  // 히어로가 입력줄보다 먼저(위)에 온다
  assert.ok(sheet.indexOf('<VoiceReactiveOrb') < sheet.indexOf('{/* 검색 · 음성 입력 */}'));
  // 닫힘 모션 동안 시트를 유지하는 바깥 껍데기 + 키보드 높이에 맞춘 최대 높이
  assert.ok(sheet.includes('export function HomeCommandSheet(props: HomeCommandSheetProps)'));
  assert.ok(sheet.includes('closing={closing}'));
  assert.ok(sheet.includes('sheetMaxHeightWithKeyboard({ winH, kbHeight, topInset: insets.top, gap: 8 })'));
});
