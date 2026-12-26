// 실행: node --experimental-strip-types --test tests/homeConfig.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_HERO_BANNER,
  DEFAULT_HOME_SECTIONS,
  DEFAULT_MENU_VISUALS,
  HOME_HERO_LIMITS,
  HOME_SECTION_MAX_COUNT,
  HOME_TOOL_IMAGES_MAX,
  cleanHomeText,
  defaultHomeConfig,
  isHttpsImageUrl,
  isSafeCtaRoute,
  normalizeHeroBanner,
  normalizeHomeConfig,
  normalizeHomeSections,
  normalizeMenuVisuals,
  normalizeToolImages,
  safeCtaTarget,
} from '../src/domain/homeConfig.ts';

/* ───────────── 기본값 · 예전 응답 호환 ───────────── */

test('빈 응답(null · undefined · 문자열 · 배열)은 전부 기본값으로 폴백', () => {
  for (const raw of [null, undefined, 'nope', 42, []]) {
    const c = normalizeHomeConfig(raw);
    assert.deepEqual(c.sections, DEFAULT_HOME_SECTIONS);
    assert.equal(c.motionEnabled, true);
    assert.deepEqual(c.heroBanner, DEFAULT_HERO_BANNER);
    assert.deepEqual(c.menuVisuals, DEFAULT_MENU_VISUALS);
    assert.deepEqual(c.toolImages, {});
  }
});

test('예전 응답(sections 만 있음)에도 신규 필드는 기본값으로 채운다', () => {
  const c = normalizeHomeConfig({
    sections: [
      { key: 'tools', visible: true, count: 5 },
      { key: 'info', visible: false, count: 1 },
    ],
  });
  assert.deepEqual(c.sections.slice(0, 2), [
    { key: 'tools', visible: true, count: 5 },
    { key: 'info', visible: false, count: 1 },
  ]);
  assert.deepEqual(c.sections.slice(2), [
    { key: 'jobs', visible: true, count: 3 },
    { key: 'community', visible: true, count: 2 },
  ]);
  assert.equal(c.motionEnabled, true);
  assert.deepEqual(c.heroBanner, DEFAULT_HERO_BANNER);
  assert.deepEqual(c.menuVisuals, DEFAULT_MENU_VISUALS);
  assert.deepEqual(c.toolImages, {});
});

test('defaultHomeConfig 는 매번 새 객체를 돌려준다 (원본 오염 방지)', () => {
  const a = defaultHomeConfig();
  a.sections[0].count = 99;
  a.heroBanner.title = '바뀜';
  a.menuVisuals.style = 'photo';
  const b = defaultHomeConfig();
  assert.equal(b.sections[0].count, 3);
  assert.equal(b.heroBanner.title, DEFAULT_HERO_BANNER.title);
  assert.equal(b.menuVisuals.style, 'lime-glow');
  assert.equal(DEFAULT_HOME_SECTIONS[0].count, 3);
});

test('라이브 응답 전체(모든 신규 필드)를 그대로 파싱한다', () => {
  const live = {
    sections: [
      { key: 'info', visible: true, count: 3 },
      { key: 'tools', visible: true, count: 3 },
      { key: 'jobs', visible: true, count: 3 },
      { key: 'community', visible: true, count: 2 },
    ],
    motionEnabled: true,
    heroBanner: {
      enabled: true,
      badge: 'LIVE · 현장 플랫폼',
      title: '오늘의 현장,\n라임 하나로 끝.',
      subtitle: '3D 스캔부터 AI 매핑·구인구직까지',
      imageUrl: '',
      ctaLabel: '도구 열기',
      ctaRoute: '/(tabs)/tools',
    },
    menuVisuals: { showImages: true, style: 'lime-glow' },
    toolImages: {},
  };
  const c = normalizeHomeConfig(live);
  assert.deepEqual(c, live);
});

test('관리자 콘솔에서 바꾼 값(모션 OFF · 배너 · photo 스타일 · 도구 이미지)을 반영한다', () => {
  const c = normalizeHomeConfig({
    motionEnabled: false,
    heroBanner: {
      enabled: true,
      badge: 'NEW',
      title: '새 배너',
      subtitle: '부제',
      imageUrl: 'https://cdn.laim.co.kr/hero.jpg',
      ctaLabel: '지금 열기',
      ctaRoute: 'https://laim.co.kr',
    },
    menuVisuals: { showImages: true, style: 'photo' },
    toolImages: {
      scan: 'https://cdn.laim.co.kr/scan.png',
      pay: 'https://cdn.laim.co.kr/pay.png',
    },
  });
  assert.equal(c.motionEnabled, false);
  assert.equal(c.heroBanner.badge, 'NEW');
  assert.equal(c.heroBanner.title, '새 배너');
  assert.equal(c.heroBanner.imageUrl, 'https://cdn.laim.co.kr/hero.jpg');
  assert.equal(c.heroBanner.ctaLabel, '지금 열기');
  assert.equal(c.heroBanner.ctaRoute, 'https://laim.co.kr');
  assert.equal(c.menuVisuals.style, 'photo');
  assert.deepEqual(c.toolImages, {
    scan: 'https://cdn.laim.co.kr/scan.png',
    pay: 'https://cdn.laim.co.kr/pay.png',
  });
});

/* ───────────── motionEnabled ───────────── */

test('motionEnabled — 불리언 · 문자열 · 숫자 · 누락 처리', () => {
  assert.equal(normalizeHomeConfig({ motionEnabled: false }).motionEnabled, false);
  assert.equal(normalizeHomeConfig({ motionEnabled: true }).motionEnabled, true);
  assert.equal(normalizeHomeConfig({ motionEnabled: 'false' }).motionEnabled, false);
  assert.equal(normalizeHomeConfig({ motionEnabled: '0' }).motionEnabled, false);
  assert.equal(normalizeHomeConfig({ motionEnabled: 'off' }).motionEnabled, false);
  assert.equal(normalizeHomeConfig({ motionEnabled: 0 }).motionEnabled, false);
  assert.equal(normalizeHomeConfig({ motionEnabled: 'true' }).motionEnabled, true);
  assert.equal(normalizeHomeConfig({ motionEnabled: 1 }).motionEnabled, true);
  assert.equal(normalizeHomeConfig({ motionEnabled: undefined }).motionEnabled, true);
  assert.equal(normalizeHomeConfig({ motionEnabled: '이상한 값' }).motionEnabled, true);
});

/* ───────────── heroBanner ───────────── */

test('heroBanner — enabled 기본 true, false 만 끈다', () => {
  assert.equal(normalizeHeroBanner({}).enabled, true);
  assert.equal(normalizeHeroBanner({ enabled: false }).enabled, false);
  assert.equal(normalizeHeroBanner({ enabled: 'false' }).enabled, false);
  assert.equal(normalizeHeroBanner({ enabled: 'true' }).enabled, true);
  assert.equal(normalizeHeroBanner(null).enabled, true);
});

test('heroBanner — 없는 텍스트는 기본 문구, 빈 문자열은 그대로 빈 값', () => {
  assert.equal(normalizeHeroBanner({}).badge, DEFAULT_HERO_BANNER.badge);
  assert.equal(normalizeHeroBanner({ badge: 123 }).badge, DEFAULT_HERO_BANNER.badge);
  assert.equal(normalizeHeroBanner({ badge: '' }).badge, '');
  assert.equal(normalizeHeroBanner({ title: '' }).title, '');
  assert.equal(normalizeHeroBanner({ subtitle: '' }).subtitle, '');
  assert.equal(normalizeHeroBanner({ ctaLabel: '' }).ctaLabel, '');
});

test('heroBanner — 제어문자 제거 · 앞뒤 공백 · 길이 상한', () => {
  const long = '가'.repeat(300);
  const h = normalizeHeroBanner({
    badge: '  LIVE\u0000배지  ',
    title: '제목\r\n둘째줄\u0007',
    subtitle: long,
    ctaLabel: '가'.repeat(50),
  });
  assert.equal(h.badge, 'LIVE배지');
  assert.equal(h.title, '제목\n둘째줄');
  assert.equal(h.subtitle.length, HOME_HERO_LIMITS.subtitle);
  assert.equal(h.ctaLabel.length, HOME_HERO_LIMITS.ctaLabel);
  assert.equal(cleanHomeText('  abc  ', 'x', 10), 'abc');
  assert.equal(cleanHomeText(null, 'x', 10), 'x');
});

test('heroBanner.imageUrl — https 만 허용, 나머지는 빈 문자열(로컬 기본 일러스트)', () => {
  const ok = 'https://cdn.laim.co.kr/home/hero.jpg?w=1200&q=80';
  assert.equal(normalizeHeroBanner({ imageUrl: ok }).imageUrl, ok);
  assert.equal(normalizeHeroBanner({ imageUrl: '  HTTPS://LAIM.CO.KR/a.jpg  ' }).imageUrl, 'https://LAIM.CO.KR/a.jpg');

  const blocked = [
    'http://laim.co.kr/a.jpg',
    'javascript:alert(1)',
    'data:image/png;base64,AAAA',
    '//laim.co.kr/a.jpg',
    'https://localhost/a.jpg',
    'https://laim.co.kr/a b.jpg',
    'https://laim.co.kr/"x.jpg',
    'https://laim.co.kr/<x>.jpg',
    'https://laim.co.kr\\a.jpg',
    'https://laim.co.kr/`x.jpg',
    'https://laim.co.kr/' + 'a'.repeat(HOME_HERO_LIMITS.imageUrl),
    'file:///etc/passwd',
    'ftp://laim.co.kr/a.jpg',
    123,
  ];
  for (const bad of blocked) {
    assert.equal(normalizeHeroBanner({ imageUrl: bad }).imageUrl, '', `허용되면 안 되는 주소: ${String(bad).slice(0, 60)}`);
  }
});

test('isHttpsImageUrl — 경계값', () => {
  assert.equal(isHttpsImageUrl('https://a.co/x.png'), true);
  assert.equal(isHttpsImageUrl('https://sub.domain.co.kr:8443/path?x=1#h'), true);
  assert.equal(isHttpsImageUrl('https://192.168.0.1/x.png'), true);
  assert.equal(isHttpsImageUrl('https://'), false);
  assert.equal(isHttpsImageUrl('https://nodot/x.png'), false);
  assert.equal(isHttpsImageUrl('https:/laim.co.kr/x.png'), false);
  assert.equal(isHttpsImageUrl(''), false);
  assert.equal(isHttpsImageUrl(null), false);
  assert.equal(isHttpsImageUrl('  https://laim.co.kr/x.png  '), true);
});

test('heroBanner.ctaRoute — 앱 내부 경로 · https 만 허용, 위험한 값은 기본 경로로 폴백', () => {
  assert.equal(normalizeHeroBanner({ ctaRoute: '/(tabs)/tools' }).ctaRoute, '/(tabs)/tools');
  assert.equal(normalizeHeroBanner({ ctaRoute: '/job/123?from=home' }).ctaRoute, '/job/123?from=home');
  assert.equal(normalizeHeroBanner({ ctaRoute: 'https://laim.co.kr/quote' }).ctaRoute, 'https://laim.co.kr/quote');
  assert.equal(normalizeHeroBanner({ ctaRoute: '' }).ctaRoute, '');
  // 앞뒤 공백은 다듬고 나서 판정한다
  assert.equal(normalizeHeroBanner({ ctaRoute: '  /tools  ' }).ctaRoute, '/tools');

  for (const bad of [
    'javascript:alert(1)',
    'http://laim.co.kr',
    '//evil.com/path',
    '/javascript:alert(1)',
    '/to ols',
    '/tools" onclick="x',
    '/to\nols',
    'tools',
    'data:text/html,<script>',
  ]) {
    assert.equal(normalizeHeroBanner({ ctaRoute: bad }).ctaRoute, DEFAULT_HERO_BANNER.ctaRoute, `허용되면 안 되는 경로: ${JSON.stringify(bad)}`);
  }
});

test('isSafeCtaRoute · safeCtaTarget — 이동 대상 판정', () => {
  assert.equal(isSafeCtaRoute('/x'), true);
  assert.equal(isSafeCtaRoute(''), true);
  assert.equal(isSafeCtaRoute('https://laim.co.kr'), true);
  assert.equal(isSafeCtaRoute('https://laim.co.kr'.repeat(30)), false);
  assert.equal(isSafeCtaRoute('//evil.com'), false);
  assert.equal(isSafeCtaRoute('javascript:alert(1)'), false);

  assert.deepEqual(safeCtaTarget('/(tabs)/tools'), { kind: 'app', path: '/(tabs)/tools' });
  assert.deepEqual(safeCtaTarget('https://laim.co.kr/quote'), { kind: 'external', url: 'https://laim.co.kr/quote' });
  assert.equal(safeCtaTarget(''), null);
  assert.equal(safeCtaTarget('javascript:alert(1)'), null);
  assert.equal(safeCtaTarget('//evil.com'), null);
  assert.equal(safeCtaTarget(null), null);
  assert.equal(safeCtaTarget(42), null);
});

/* ───────────── menuVisuals ───────────── */

test('menuVisuals — 3종 스타일과 showImages 기본값', () => {
  assert.deepEqual(normalizeMenuVisuals(undefined), { showImages: true, style: 'lime-glow' });
  assert.deepEqual(normalizeMenuVisuals({}), { showImages: true, style: 'lime-glow' });
  assert.deepEqual(normalizeMenuVisuals({ showImages: false, style: 'minimal' }), { showImages: false, style: 'minimal' });
  assert.deepEqual(normalizeMenuVisuals({ showImages: true, style: 'photo' }), { showImages: true, style: 'photo' });
  assert.equal(normalizeMenuVisuals({ style: 'lime-glow' }).style, 'lime-glow');
  // 모르는 스타일 · 잘못된 showImages 는 기본값
  assert.deepEqual(normalizeMenuVisuals({ showImages: 'false', style: 'neon' }), { showImages: false, style: 'lime-glow' });
  assert.deepEqual(normalizeMenuVisuals({ showImages: 'weird', style: 123 }), { showImages: true, style: 'lime-glow' });
  assert.deepEqual(normalizeMenuVisuals([]), { showImages: true, style: 'lime-glow' });
});

/* ───────────── toolImages ───────────── */

test('toolImages — 유효한 키와 https 주소만 남긴다 (XSS · 깨진 값 차단)', () => {
  const out = normalizeToolImages({
    scan: 'https://cdn.laim.co.kr/scan.jpg',
    mapping: '  https://cdn.laim.co.kr/mapping.jpg  ',
    pay: 'javascript:alert(1)',
    calc: 'http://cdn.laim.co.kr/calc.jpg',
    unit: 'data:image/png;base64,AAAA',
    tile: '',
    stair: 'https://cdn.laim.co.kr/stair.jpg',
    'UPPER': 'https://cdn.laim.co.kr/upper.jpg',
    '-bad': 'https://cdn.laim.co.kr/bad.jpg',
    'has space': 'https://cdn.laim.co.kr/space.jpg',
    [('a'.repeat(25))]: 'https://cdn.laim.co.kr/long.jpg',
    'ok_key-1': 'https://cdn.laim.co.kr/ok.jpg',
    __proto__: 'https://cdn.laim.co.kr/proto.jpg',
  });
  assert.deepEqual(out, {
    scan: 'https://cdn.laim.co.kr/scan.jpg',
    mapping: 'https://cdn.laim.co.kr/mapping.jpg',
    stair: 'https://cdn.laim.co.kr/stair.jpg',
    'ok_key-1': 'https://cdn.laim.co.kr/ok.jpg',
  });
  assert.equal(Object.getPrototypeOf(out), Object.prototype);
});

test('toolImages — 배열 · null · 문자열은 빈 객체, 최대 30개까지만', () => {
  assert.deepEqual(normalizeToolImages(null), {});
  assert.deepEqual(normalizeToolImages([]), {});
  assert.deepEqual(normalizeToolImages('https://laim.co.kr'), {});

  const many = {};
  for (let i = 0; i < 40; i += 1) many[`tool${i}`] = `https://cdn.laim.co.kr/${i}.jpg`;
  const out = normalizeToolImages(many);
  assert.equal(Object.keys(out).length, HOME_TOOL_IMAGES_MAX);
  assert.equal(out.tool0, 'https://cdn.laim.co.kr/0.jpg');
  assert.equal(out.tool30, undefined);
});

/* ───────────── sections ───────────── */

test('sections — 모르는 key · 중복 제거, count 1~10 클램프, 빠진 섹션은 뒤에 기본값', () => {
  const out = normalizeHomeSections([
    { key: 'jobs', visible: true, count: 99 },
    { key: 'unknown', visible: true, count: 3 },
    { key: 'jobs', visible: false, count: 1 },
    { key: 'tools', visible: false, count: 0 },
    { key: 'info', visible: true, count: 2.9 },
  ]);
  assert.deepEqual(out, [
    { key: 'jobs', visible: true, count: HOME_SECTION_MAX_COUNT },
    { key: 'tools', visible: false, count: 1 },
    { key: 'info', visible: true, count: 2 },
    { key: 'community', visible: true, count: 2 },
  ]);
});

test('sections — 모두 숨김이거나 빈 배열이면 기본 배치로 폴백', () => {
  const hidden = normalizeHomeSections([
    { key: 'info', visible: false, count: 3 },
    { key: 'tools', visible: false, count: 3 },
    { key: 'jobs', visible: false, count: 3 },
    { key: 'community', visible: false, count: 2 },
  ]);
  assert.deepEqual(hidden, DEFAULT_HOME_SECTIONS);
  assert.deepEqual(normalizeHomeSections([]), DEFAULT_HOME_SECTIONS);
  assert.deepEqual(normalizeHomeSections('x'), DEFAULT_HOME_SECTIONS);
});
