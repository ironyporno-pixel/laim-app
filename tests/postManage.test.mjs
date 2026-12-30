import test from 'node:test';
import assert from 'node:assert/strict';

import { communityPostFromApi } from '../src/domain/community.ts';

/** 2026-12-30 내 공고·글 관리 — 장터·나눔 거래완료 표시 매핑 */
test('장터 글이 거래완료면 closed = true 로 매핑한다', () => {
  const p = communityPostFromApi({
    id: 'cp_1',
    authorName: '경민',
    cat: 'market',
    title: '남은 석고보드 나눔',
    body: '반통 남았어요',
    price: 0,
    closed: true,
    createdAt: 1000,
  });
  assert.equal(p.kind, 'market');
  assert.equal(p.closed, true);
});

test('거래중인 장터 글·다른 카테고리는 closed 가 없다', () => {
  const open = communityPostFromApi({
    id: 'cp_2',
    authorName: '경민',
    cat: 'market',
    title: '공구 팝니다',
    body: '상태 좋아요',
    price: 50000,
    closed: false,
    createdAt: 1000,
  });
  assert.equal(open.closed, undefined);

  const tip = communityPostFromApi({
    id: 'cp_3',
    authorName: '경민',
    cat: 'tip',
    title: '도배 팁',
    body: '초배가 중요해요',
    closed: true,
    createdAt: 1000,
  });
  assert.equal(tip.closed, undefined);
});
