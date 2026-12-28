// 실행: node --experimental-strip-types --test tests/jobSort.test.mjs
// 구인 목록 정렬 — 채용이 끝난 공고(마감·완료)는 항상 맨 아래, 모집중 공고는 기존 정렬 규칙 그대로
import test from 'node:test';
import assert from 'node:assert/strict';

import { isHiringClosed, sortJobItems } from '../src/domain/jobSort.ts';

function item(id, { status = '모집중', minsAgo = 0, urgent = false, justCreated = false, startInDays = 0, distanceKm = 1 } = {}) {
  return { job: { id, status, minsAgo, urgent, justCreated, startInDays }, distanceKm };
}

test('모집중이 아닌 공고(마감·완료)는 채용이 끝난 공고다', () => {
  assert.equal(isHiringClosed('모집중'), false);
  assert.equal(isHiringClosed('마감'), true);
  assert.equal(isHiringClosed('완료'), true);
});

test('추천순 — 마감·완료 공고는 급구여도 항상 모집중 공고 아래로 내려간다', () => {
  const items = [
    item('closed-urgent', { status: '완료', urgent: true, minsAgo: 1 }),
    item('open-old', { status: '모집중', minsAgo: 90 }),
    item('closed-new', { status: '마감', minsAgo: 2 }),
    item('open-new', { status: '모집중', minsAgo: 5 }),
    item('open-urgent', { status: '모집중', urgent: true, minsAgo: 40 }),
  ];
  const sorted = sortJobItems(items, '추천순').map((x) => x.job.id);
  assert.deepEqual(sorted, ['open-urgent', 'open-new', 'open-old', 'closed-urgent', 'closed-new']);
});

test('가까운 순 — 끝난 공고는 거리가 가까워도 맨 아래, 그 안에서는 가까운 순 유지', () => {
  const items = [
    item('closed-near', { status: '완료', distanceKm: 0.2 }),
    item('open-far', { status: '모집중', distanceKm: 4.0 }),
    item('closed-far', { status: '마감', distanceKm: 2.5 }),
    item('open-near', { status: '모집중', distanceKm: 0.5 }),
  ];
  const sorted = sortJobItems(items, '가까운 순').map((x) => x.job.id);
  assert.deepEqual(sorted, ['open-near', 'open-far', 'closed-near', 'closed-far']);
});

test('날짜 순 — 끝난 공고는 시작일이 빨라도 맨 아래, 그 안에서는 날짜 순 유지', () => {
  const items = [
    item('closed-today', { status: '마감', startInDays: 0, minsAgo: 3 }),
    item('open-tomorrow', { status: '모집중', startInDays: 1, minsAgo: 10 }),
    item('closed-tomorrow', { status: '완료', startInDays: 1, minsAgo: 1 }),
    item('open-today', { status: '모집중', startInDays: 0, minsAgo: 8 }),
  ];
  const sorted = sortJobItems(items, '날짜 순').map((x) => x.job.id);
  assert.deepEqual(sorted, ['open-today', 'open-tomorrow', 'closed-today', 'closed-tomorrow']);
});

test('정렬해도 원본 배열은 그대로다', () => {
  const items = [item('a', { status: '마감' }), item('b')];
  const sorted = sortJobItems(items, '추천순');
  assert.notEqual(sorted, items);
  assert.equal(items[0].job.id, 'a');
  assert.equal(sorted[0].job.id, 'b');
});
