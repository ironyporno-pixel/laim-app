// 실행: node --experimental-strip-types --test tests/communitySheet.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { communityListExcerpt, communityListMeta } from '../src/domain/community.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('목록 한 줄 요약 — 줄바꿈·연속 공백을 한 줄로 접고 앞뒤를 다듬는다', () => {
  assert.equal(communityListExcerpt('첫 줄\n\n둘째   줄\t셋째'), '첫 줄 둘째 줄 셋째');
  assert.equal(communityListExcerpt('  앞뒤 공백  '), '앞뒤 공백');
  assert.equal(communityListExcerpt(''), '');
  assert.equal(communityListExcerpt(undefined), '');
});

test('목록 분류 메타 — 장터는 공정·분류, 홍보는 업체·공정, 나머지는 공정', () => {
  assert.equal(communityListMeta({ kind: 'market', process: '타일', marketCategory: '남은 자재' }), '타일 · 남은 자재');
  assert.equal(communityListMeta({ kind: 'market', process: undefined, marketCategory: undefined }), '기타');
  assert.equal(communityListMeta({ kind: 'promo', sponsor: '수공간', process: '목공' }), '수공간 · 목공');
  assert.equal(communityListMeta({ kind: 'review', process: '전기' }), '전기');
  assert.equal(communityListMeta({ kind: 'sos' }), '');
});

test('커뮤니티 목록 — 큰 카드 대신 작은 썸네일 행을 쓰고, 누르면 페이지 이동 없이 시트를 연다', () => {
  const community = read('src/app/(tabs)/community.tsx');
  assert.ok(community.includes("import { CommunityFeedRow } from '@/components/CommunityFeedRow'"));
  assert.ok(community.includes('<CommunityFeedRow'));
  assert.ok(community.includes('<PostDetailSheet postId={sheetPostId}'));
  // 목록 카드에서 글 상세 화면으로 router.push 하지 않는다
  assert.ok(!community.includes('router.push(`/post/${p.id}`'));
  assert.ok(community.includes('onPress={() => setSheetPostId(p.id)}'));
  // 시트에서 공개 프로필로 넘어갈 때는 시트를 먼저 내린다
  assert.ok(community.includes('setSheetPostId(null)'));
  // 익명 글은 프로필로 연결하지 않는다 (기존 규칙 유지)
  assert.ok(/profileRouteForAuthor\(p\.authorId, p\.anon\)\s*\n?\s*\?/.test(community));
});

test('CommunityFeedRow — 작은 썸네일(64×64)과 접근성 라벨, 사진 없는 글은 글만', () => {
  const row = read('src/components/CommunityFeedRow.tsx');
  assert.ok(row.includes('accessibilityLabel={`${p.title} 글 열기`}'));
  assert.ok(row.includes('accessibilityRole="button"'));
  // 썸네일은 64×64 정사각 — 사진이 있을 때만 그린다
  assert.ok(/thumb: \{ width: 64, height: 64/.test(row));
  assert.ok(/const thumb = p\.photos && p\.photos\.length \? p\.photos\[0\] : null;/.test(row));
  assert.ok(row.includes('{thumb ? ('));
  // 사진 전체를 펼치지 않는다 (목록에 큰 사진 없음)
  assert.ok(!row.includes('postPhotoMain'));
  // 제목 2줄 · 요약 2줄
  assert.ok(/styles\.title} numberOfLines=\{2\}/.test(row));
  assert.ok(/styles\.body} numberOfLines=\{2\}/.test(row));
  // 좋아요·댓글 수 · 신고 버튼 유지
  assert.ok(row.includes("accessibilityLabel={p.liked ? '좋아요 취소' : '좋아요'}"));
  assert.ok(row.includes('accessibilityLabel="신고 또는 차단"'));
});

test('PostDetailSheet — 아래에서 올라오는 모달 · 스와이프 닫기 · 바깥 탭 · 안드로이드 뒤로가기 · 닫기 버튼', () => {
  // 2026-12-31 껍데기는 RiseDetailSheet 공용 래퍼로 뽑았다 (구인 공고·구직글 시트도 같은 껍데기)
  const shell = read('src/components/RiseDetailSheet.tsx');
  assert.ok(shell.includes('<Modal'));
  assert.ok(shell.includes('transparent'));
  assert.ok(shell.includes('onRequestClose={() => closeSheet(true)}'));
  assert.ok(shell.includes('PanResponder.create'));
  assert.ok(shell.includes('DISMISS_DISTANCE'));
  // 화면을 대부분 채우되 위로 피드가 살짝 보인다
  assert.ok(shell.includes('Math.round(winH * 0.92)'));

  const sheet = read('src/components/PostDetailSheet.tsx');
  assert.ok(sheet.includes('<RiseDetailSheet'));
  assert.ok(sheet.includes('closeLabel="글 시트 닫기"'));
  // 기존 글 상세 내용을 그대로 안에 넣는다
  assert.ok(sheet.includes('<PostDetailView'));
  assert.ok(sheet.includes('inSheet'));
  // 닫기(X) 버튼 — 시트 모드에서는 헤더 왼쪽이 닫기 버튼
  const view = read('src/components/PostDetailView.tsx');
  assert.ok(view.includes("icon={inSheet ? 'close' : 'chevron-back'}"));
  assert.ok(view.includes("accessibilityLabel={inSheet ? '닫기' : '뒤로'}"));
});

test('딥링크(/post/[id]) 화면은 그대로 동작 — 같은 PostDetailView 를 보여 준다', () => {
  const route = read('src/app/post/[id].tsx');
  assert.ok(route.includes('<PostDetailView'));
  assert.ok(route.includes('useLocalSearchParams'));
  assert.ok(route.includes('<SwipeBack>'));
});
