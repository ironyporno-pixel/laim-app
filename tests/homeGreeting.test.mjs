// 실행: node --experimental-strip-types --test tests/homeGreeting.test.mjs
// 홈 첫 화면 시간대별 인사 (2027-01-02 대표님 확정)
//  · 비로그인: 기존 「현장을 스캔하고,\n바로 연결하세요.」 그대로
//  · 로그인: {이름} 님, + 시간대 문구 — 경계값 04:59/05:00 · 11:59/12:00 · 17:59/18:00 · 23:59/00:00
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  HOME_HEADLINE_LOGGED_OUT,
  greetingName,
  homeGreetingFor,
  homeGreetingPart,
  homeGreetingPhrase,
  homeHeadline,
  localHourOf,
} from '../src/domain/homeGreeting.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('시간대 경계 — 04:59 늦은 밤 · 05:00 아침 · 11:59 아침 · 12:00 낮 · 17:59 낮 · 18:00 저녁 · 23:59 저녁 · 00:00 늦은 밤', () => {
  const at = (h, m) => {
    const d = new Date(2027, 0, 2, h, m, 0, 0);
    return homeGreetingPart(localHourOf(d));
  };
  assert.equal(at(4, 59), 'dawn');
  assert.equal(at(5, 0), 'morning');
  assert.equal(at(11, 59), 'morning');
  assert.equal(at(12, 0), 'afternoon');
  assert.equal(at(17, 59), 'afternoon');
  assert.equal(at(18, 0), 'evening');
  assert.equal(at(23, 59), 'evening');
  assert.equal(at(0, 0), 'dawn');
  // 시(hour) 숫자 경계 — 같은 규칙
  assert.equal(homeGreetingPart(4), 'dawn');
  assert.equal(homeGreetingPart(5), 'morning');
  assert.equal(homeGreetingPart(11), 'morning');
  assert.equal(homeGreetingPart(12), 'afternoon');
  assert.equal(homeGreetingPart(17), 'afternoon');
  assert.equal(homeGreetingPart(18), 'evening');
  assert.equal(homeGreetingPart(23), 'evening');
  assert.equal(homeGreetingPart(0), 'dawn');
});

test('문구 — 이름 · 님 앞 띄어쓰기 · 마침표 그대로', () => {
  assert.equal(homeGreetingPhrase('morning'), '좋은 아침이에요.');
  assert.equal(homeGreetingPhrase('afternoon'), '오늘도 만나서 반가워요.');
  assert.equal(homeGreetingPhrase('evening'), '오늘 하루도 수고 많으셨어요.');
  assert.equal(homeGreetingPhrase('dawn'), '늦은 밤에도 반가워요.');
  assert.equal(homeGreetingFor(8, '경민'), '경민 님, 좋은 아침이에요.');
  assert.equal(homeGreetingFor(13, '경민'), '경민 님, 오늘도 만나서 반가워요.');
  assert.equal(homeGreetingFor(20, '경민'), '경민 님, 오늘 하루도 수고 많으셨어요.');
  assert.equal(homeGreetingFor(1, '경민'), '경민 님, 늦은 밤에도 반가워요.');
  // 이름이 없으면 문구만
  assert.equal(homeGreetingFor(8, '  '), '좋은 아침이에요.');
  // 공백 정리
  assert.equal(homeGreetingFor(8, ' 경민 '), '경민 님, 좋은 아침이에요.');
});

test('이름 — 닉네임 우선, 없으면 계정 이름(me.name)', () => {
  assert.equal(greetingName({ nickname: '사장님', name: '강경민' }), '사장님');
  assert.equal(greetingName({ nickname: '  ', name: '강경민' }), '강경민');
  assert.equal(greetingName({ name: '강경민' }), '강경민');
  assert.equal(greetingName(null), '');
});

test('홈 머리글 — 비로그인은 기존 문구 그대로 · 로그인은 시간대 인사', () => {
  assert.equal(HOME_HEADLINE_LOGGED_OUT, '현장을 스캔하고,\n바로 연결하세요.');
  assert.equal(homeHeadline({ loggedIn: false, hour: 9, name: '경민' }), '현장을 스캔하고,\n바로 연결하세요.');
  assert.equal(homeHeadline({ loggedIn: true, hour: 9, name: '경민' }), '경민 님, 좋은 아침이에요.');
  assert.equal(homeHeadline({ loggedIn: true, hour: 22, name: '경민' }), '경민 님, 오늘 하루도 수고 많으셨어요.');
});

test('소스 — 홈 화면이 homeHeadline 을 쓰고, 시간을 1분마다 다시 잰다', () => {
  const home = read('src/app/(tabs)/home.tsx');
  assert.ok(home.includes('homeHeadline({ loggedIn: mode === \'live\', hour: greetHour, name: greetingName(state.me) })'));
  assert.ok(home.includes('localHourOf()'));
  assert.ok(home.includes('60_000'));
  assert.ok(!home.includes("'현장을 스캔하고,\\n바로 연결하세요.'"));
});
