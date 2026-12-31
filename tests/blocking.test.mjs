// 실행: node --experimental-strip-types --test tests/blocking.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { isBlockedAuthor } from '../src/domain/blocking.ts';

test('서버 차단(userId) — 같은 이름의 다른 사람 글은 숨기지 않는다', () => {
  const blocked = [{ id: 'u-2', userId: 'u-2', name: '김철수' }];
  assert.equal(isBlockedAuthor(blocked, { author: '김철수', authorId: 'u-2' }), true);
  assert.equal(isBlockedAuthor(blocked, { author: '김철수', authorId: 'u-9' }), false);
  // 익명 글(authorId 없음)은 이름만으로 거르지 않는다 — 서버가 이미 걸러 준다
  assert.equal(isBlockedAuthor(blocked, { author: '김철수' }), false);
});

test('체험 차단(이름만) — name 으로 거른다', () => {
  const blocked = [{ id: 'blk-1', name: '이OO 기공' }];
  assert.equal(isBlockedAuthor(blocked, { author: '이OO 기공' }), true);
  assert.equal(isBlockedAuthor(blocked, { author: '박기공' }), false);
  assert.equal(isBlockedAuthor(blocked, { author: '' }), false);
  assert.equal(isBlockedAuthor([], { author: '이OO 기공' }), false);
});
