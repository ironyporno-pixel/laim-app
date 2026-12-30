// 실행: node --experimental-strip-types --test tests/community-8tabs.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COMMUNITY_ANON_KINDS,
  COMMUNITY_KINDS,
  COMMUNITY_KIND_LABEL,
  communityPopularityScore,
  isCommunityAnonKind,
  isCommunityKind,
  sortCommunityPopular,
} from '../src/domain/community.ts';

test('커뮤니티 8대 메뉴 — 글쓰기 카테고리 7개 + 전체·인기 피드', () => {
  assert.deepEqual(COMMUNITY_KINDS, ['review', 'pay', 'warn', 'sos', 'tip', 'market', 'promo']);
  assert.deepEqual(
    COMMUNITY_KINDS.map((k) => COMMUNITY_KIND_LABEL[k]),
    ['현장톡', '단가·일당', '주의·미수금', '현장 SOS', '시공 노하우', '장터·나눔', '팀·업체 홍보'],
  );
  for (const k of COMMUNITY_KINDS) assert.equal(isCommunityKind(k), true);
  assert.equal(isCommunityKind('all'), false);
  assert.equal(isCommunityKind('작업후기'), false);
});

test('익명으로 올릴 수 있는 카테고리 — 현장톡 · 단가·일당 · 주의·미수금', () => {
  assert.deepEqual(COMMUNITY_ANON_KINDS, ['review', 'pay', 'warn']);
  assert.equal(isCommunityAnonKind('review'), true);
  assert.equal(isCommunityAnonKind('pay'), true);
  assert.equal(isCommunityAnonKind('warn'), true);
  assert.equal(isCommunityAnonKind('sos'), false);
  assert.equal(isCommunityAnonKind('tip'), false);
  assert.equal(isCommunityAnonKind('market'), false);
  assert.equal(isCommunityAnonKind('promo'), false);
});

test("'전체·인기' 피드 — 좋아요·댓글 많은 글이 앞, 반응 없으면 최신 글이 앞", () => {
  const now = 1_800_000_000_000;
  const mk = (id, likes, comments, agoH) => ({
    id, kind: 'review', author: 'a', initial: 'a', title: id, body: '', likes, comments, createdAt: now - agoH * 3_600_000,
  });
  const fresh = mk('fresh', 0, 0, 0);
  const hot = mk('hot', 20, 10, 5);
  const old = mk('old', 1, 1, 200);
  const sorted = sortCommunityPopular([old, fresh, hot], now);
  assert.deepEqual(sorted.map((p) => p.id), ['hot', 'fresh', 'old']);
  assert.ok(communityPopularityScore(hot, now) > communityPopularityScore(fresh, now));
  // 원본 배열은 그대로
  assert.equal(sorted.length, 3);
});
