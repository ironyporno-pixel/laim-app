// 실행: node --experimental-strip-types --test tests/favorites.test.mjs
// 내 활동 → 찜 목록 — 찜한 순서대로, 목록에 없는 항목은 건너뛰고, 중복은 한 번만
import test from 'node:test';
import assert from 'node:assert/strict';

import { pickFavorites, savedTotal } from '../src/domain/favorites.ts';

const item = (id) => ({ id, title: `${id} 글` });

test('찜한 순서(최신 찜 먼저)대로 골라낸다 — 글 목록 순서가 아니라 찜한 순서', () => {
  const posts = [item('a'), item('b'), item('c')];
  const saved = pickFavorites(posts, ['c', 'a']);
  assert.deepEqual(saved.map((p) => p.id), ['c', 'a']);
  assert.equal(saved[0], posts[2]);
});

test('찜은 남았는데 목록에 없는 항목(내림·숨김·삭제)은 조용히 건너뛴다', () => {
  const posts = [item('a'), item('b')];
  assert.deepEqual(pickFavorites(posts, ['gone', 'b', 'hidden', 'a']).map((p) => p.id), ['b', 'a']);
});

test('같은 항목이 두 번 들어 있으면 한 번만 보여 준다', () => {
  const posts = [item('a'), item('b')];
  assert.deepEqual(pickFavorites(posts, ['a', 'b', 'a']).map((p) => p.id), ['a', 'b']);
});

test('찜이 없거나 항목이 없으면 빈 목록이고 원본은 그대로다', () => {
  const posts = [item('a'), item('b')];
  assert.deepEqual(pickFavorites(posts, []), []);
  assert.deepEqual(pickFavorites([], ['a']), []);
  assert.deepEqual(posts.map((p) => p.id), ['a', 'b']);
});

test('찜 탭 숫자는 찜한 공고 + 구직글 + 커뮤니티 글을 합친다', () => {
  assert.equal(savedTotal(3, 2, 4), 9);
  assert.equal(savedTotal(0, 0, 0), 0);
  assert.equal(savedTotal(-1, 2, 0), 2);
});
