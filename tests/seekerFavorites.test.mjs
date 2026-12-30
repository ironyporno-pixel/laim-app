// 실행: node --experimental-strip-types --test tests/seekerFavorites.test.mjs
// 내 활동 → 찜 목록에 보여 줄 찜한 구직글 — 찜한 순서대로, 목록에 없는 글은 건너뛰고, 중복은 한 번만
import test from 'node:test';
import assert from 'node:assert/strict';

import { savedSeekerPosts, savedTotal } from '../src/domain/seekerFavorites.ts';

const post = (id) => ({ id, name: `구직자 ${id}`, title: `${id} 구직글` });

test('찜한 순서(최신 찜 먼저)대로 구직글을 돌려준다 — 글 목록 순서가 아니라 찜한 순서', () => {
  const posts = [post('a'), post('b'), post('c')];
  const saved = savedSeekerPosts(posts, ['c', 'a']);
  assert.deepEqual(saved.map((p) => p.id), ['c', 'a']);
  assert.equal(saved[0], posts[2]);
});

test('찜은 남았는데 목록에 없는 글(내림·숨김·삭제)은 조용히 건너뛴다', () => {
  const posts = [post('a'), post('b')];
  assert.deepEqual(savedSeekerPosts(posts, ['gone', 'b', 'hidden', 'a']).map((p) => p.id), ['b', 'a']);
});

test('같은 글이 두 번 들어 있으면 한 번만 보여 준다', () => {
  const posts = [post('a'), post('b')];
  assert.deepEqual(savedSeekerPosts(posts, ['a', 'b', 'a']).map((p) => p.id), ['a', 'b']);
});

test('찜이 없거나 글이 없으면 빈 목록이고 원본은 그대로다', () => {
  const posts = [post('a'), post('b')];
  assert.deepEqual(savedSeekerPosts(posts, []), []);
  assert.deepEqual(savedSeekerPosts([], ['a']), []);
  assert.deepEqual(posts.map((p) => p.id), ['a', 'b']);
});

test('찜 탭 숫자는 찜한 공고 + 실제로 보이는 찜한 구직글을 합친다', () => {
  const saved = [post('a'), post('b')];
  assert.equal(savedTotal(3, saved), 5);
  assert.equal(savedTotal(0, []), 0);
  assert.equal(savedTotal(-1, saved), 2);
});
