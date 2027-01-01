// 실행: node --experimental-strip-types --test tests/themePref.test.mjs
// 화면 테마 선택(마이 탭 [다크 | 라이트]) — 저장 키·정규화·우선순위(사용자 선택 > 서버 themeSkin > black-lime)
// 그리고 앱 연결(3초 /api/config 폴링이 사용자 선택을 덮어쓰지 않음 · 스위치 저장/적용 · 스킨 구독)을 검사한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  THEME_PREF_KEY,
  normalizeThemePref,
  resolveThemeSkin,
} from '../src/domain/themePref.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('THEME_PREF_KEY — 저장 키는 laim.theme.pref.v1', () => {
  assert.equal(THEME_PREF_KEY, 'laim.theme.pref.v1');
});

test('normalizeThemePref — dark/light 만 인정하고 나머지는 null(고르지 않음)', () => {
  assert.equal(normalizeThemePref('dark'), 'dark');
  assert.equal(normalizeThemePref('light'), 'light');
  assert.equal(normalizeThemePref('"light"'), 'light'); // JSON 문자열로 저장됐어도 읽는다
  assert.equal(normalizeThemePref('  DARK '), 'dark');
  assert.equal(normalizeThemePref(null), null);
  assert.equal(normalizeThemePref(undefined), null);
  assert.equal(normalizeThemePref(''), null);
  assert.equal(normalizeThemePref('white-lime'), null);
  assert.equal(normalizeThemePref('laser'), null);
  assert.equal(normalizeThemePref(1), null);
});

test('resolveThemeSkin — 사용자 로컬 선택 > 서버 themeSkin > black-lime (laser 는 미선택일 때만 보존)', () => {
  // 사용자 선택이 서버 값을 이긴다
  assert.equal(resolveThemeSkin('black-lime', 'light'), 'white-lime');
  assert.equal(resolveThemeSkin('laser', 'light'), 'white-lime');
  assert.equal(resolveThemeSkin('white-lime', 'dark'), 'black-lime');
  assert.equal(resolveThemeSkin('laser', 'dark'), 'black-lime');
  // 고르지 않았으면 서버 값을 그대로 존중 (laser 포함)
  assert.equal(resolveThemeSkin('white-lime', null), 'white-lime');
  assert.equal(resolveThemeSkin('laser', null), 'laser');
  assert.equal(resolveThemeSkin('black-lime', undefined), 'black-lime');
  // 서버 값이 없거나 이상하면 기본 black-lime
  assert.equal(resolveThemeSkin(undefined, null), 'black-lime');
  assert.equal(resolveThemeSkin(null, null), 'black-lime');
  assert.equal(resolveThemeSkin('unknown', null), 'black-lime');
});

test('AppStore — 저장된 선택을 읽고 · 3초 /api/config 폴링이 resolveThemeSkin 으로 합치며 · 스위치가 즉시 저장·적용한다', () => {
  const store = read('src/store/AppStore.tsx');
  // 저장 키 · 네이티브/웹 저장
  assert.ok(store.includes('themePref: THEME_PREF_KEY'));
  assert.ok(store.includes("localStorage.setItem(LS_KEYS.themePref, pref)"));
  assert.ok(store.includes('AsyncStorage.setItem(LS_KEYS.themePref, pref)'));
  assert.ok(store.includes('AsyncStorage.getItem(LS_KEYS.themePref)'));
  // 우선순위 합성 — 서버 값을 그대로 applyThemeSkin 하지 않는다
  assert.ok(store.includes('applyThemeSkin(resolveThemeSkin(cfg.themeSkin, themePrefRef.current))'));
  assert.ok(!store.includes('applyThemeSkin(cfg.themeSkin)'), '서버 값이 사용자 선택을 덮어쓰면 안 된다');
  assert.ok(store.includes('serverSkinRef.current = cfg.themeSkin'));
  // 스위치 — 저장 → 로컬 선택 갱신 → 즉시 스킨 적용
  assert.ok(store.includes('const setThemePref = useCallback((pref: ThemePref) => {'));
  assert.ok(store.includes('saveThemePrefLocal(next);'));
  assert.ok(store.includes('const applied = applyThemeSkin(resolveThemeSkin(serverSkinRef.current, next));'));
  assert.ok(store.includes('setThemeSkin(applied);'));
  // 부팅/hydrate 때 저장된 선택을 먼저 적용 (첫 화면 깜빡임 방지)
  assert.ok(store.indexOf('const savedPref = await loadThemePref();') > 0);
  assert.ok(store.indexOf('const savedPref = await loadThemePref();') < store.indexOf('const savedMe = await loadProfileLocal();'));
  // 컨텍스트로 노출
  assert.ok(store.includes('setThemePref: (pref: ThemePref) => void;'));
});

test('마이 탭 [다크 | 라이트] 스위치 — MyPanel 에 화면 테마 카드 · 두 선택지 · 즉시 setThemePref', () => {
  const panel = read('src/components/MyPanel.tsx');
  assert.ok(panel.includes('화면 테마'));
  assert.ok(panel.includes("'다크' : '라이트'"));
  assert.ok(panel.includes("(['dark', 'light'] as const).map"));
  assert.ok(panel.includes('onPress={() => {\n                    if (!on) setThemePref(pref);\n                  }}'));
  assert.ok(panel.includes('accessibilityLabel={pref === \'dark\' ? \'화면 테마 다크\' : \'화면 테마 라이트\'}'));
  // 위치 — 신뢰도/등급 카드(statRow) 뒤, 받은 평판 섹션 앞
  const themeIdx = panel.indexOf('style={styles.themeCard}');
  assert.ok(themeIdx > panel.indexOf('<Stat label="노쇼" value="0건" />'));
  assert.ok(themeIdx < panel.indexOf('<Text style={styles.sectionTitle}>받은 평판</Text>'));
  // 고른 값이 없으면 서버 스킨(white-lime)을 라이트로 보여 준다
  assert.ok(panel.includes("themePref ?? (themeSkin === 'white-lime' ? 'light' : 'dark')"));
  // 소비자 선택지는 2개뿐 — laser 선택지 없음
  assert.ok(!panel.includes("'laser'"), 'laser 는 소비자 선택지로 노출하지 않는다');
});

test('실시간 스킨 구독(H-7) — 탭 화면 루트가 useThemeVersion 으로 스킨 변경을 따라간다', () => {
  const my = read('src/app/(tabs)/my.tsx');
  const chats = read('src/app/(tabs)/chats.tsx');
  assert.ok(my.includes('useThemeVersion()'));
  assert.ok(chats.includes('useThemeVersion()'));
});
