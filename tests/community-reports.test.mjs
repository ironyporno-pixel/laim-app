// 실행: node --experimental-strip-types --test tests/community-reports.test.mjs
// 커뮤니티 글·댓글 변환/병합 + 신고 정책(신고자만 숨김 · 중복 · 하루 KST 5건)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  appendComment,
  communityCommentFromApi,
  communityPostFromApi,
  mergeCommentMap,
  removeComment,
} from '../src/domain/community.ts';
import {
  DAILY_REPORT_LIMIT,
  countReportsTodayKst,
  hiddenReportedIds,
  isReportedHidden,
  kstDayStart,
  localReportBlockReason,
} from '../src/domain/reports.ts';

test('커뮤니티 서버 DTO → 앱 글 (분류·공정·분류·가격·사진·댓글 수)', () => {
  const review = communityPostFromApi({
    id: 'cp_1',
    authorId: 'u_1',
    authorName: '목공 김반장',
    authorInitial: '김',
    cat: 'review',
    process: '목공',
    title: '마감 후기',
    body: '깔끔하게 끝냈어요',
    images: ['https://laim.co.kr/img/a.jpg', '', 3],
    likes: 2,
    comments: 4,
    createdAt: 1000,
    mine: true,
  });
  assert.equal(review.kind, 'review');
  assert.equal(review.process, '목공');
  assert.equal(review.marketCategory, undefined);
  assert.equal(review.price, undefined);
  assert.deepEqual(review.photos, ['https://laim.co.kr/img/a.jpg']);
  assert.equal(review.comments, 4);
  assert.equal(review.mine, true);
  assert.equal(review.sponsor, undefined);

  const market = communityPostFromApi({
    id: 'cp_2',
    authorName: '전기 이기공',
    cat: 'market',
    process: '전기',
    marketCategory: '중고 공구',
    price: 85000,
    title: '레벨기 팝니다',
    body: '상태 좋아요',
    images: [],
    likes: 0,
    comments: 0,
    createdAt: 2000,
  });
  assert.equal(market.kind, 'market');
  assert.equal(market.marketCategory, '중고 공구');
  assert.equal(market.price, 85000);
  assert.equal(market.photos, undefined);
  assert.equal(market.initial, '전');

  const promo = communityPostFromApi({
    id: 'cp_3',
    authorName: '성수 목재',
    cat: 'promo',
    process: '목공',
    title: '직배송',
    body: '할인',
    createdAt: 3000,
  });
  assert.equal(promo.sponsor, '성수 목재');

  // 모르는 분류는 작업후기로, 시장 분류가 없으면 '기타'
  const odd = communityPostFromApi({ id: 'cp_4', authorName: '', cat: 'mystery', title: '', body: '', createdAt: 1 });
  assert.equal(odd.kind, 'review');
  assert.equal(odd.author, '(탈퇴 회원)');
  const marketNoCat = communityPostFromApi({ id: 'cp_5', authorName: 'a', cat: 'market', title: 't', body: 'b', createdAt: 1 });
  assert.equal(marketNoCat.marketCategory, '기타');
  assert.equal(marketNoCat.price, undefined);
});

test('커뮤니티 댓글 DTO 변환 · 추가/삭제 · 맵 병합 (같은 id는 새 값, 시간순)', () => {
  const c1 = communityCommentFromApi(
    { id: 'cc_1', postId: 'cp_1', authorName: '신고자A', authorInitial: '신', body: '질문', createdAt: 20, mine: true },
    'cp_1',
  );
  assert.equal(c1.author, '신고자A');
  assert.equal(c1.initial, '신');
  assert.equal(c1.mine, true);
  assert.equal(c1.postId, 'cp_1');

  let list = appendComment([], c1);
  const c2 = communityCommentFromApi({ id: 'cc_2', authorName: '작성자B', body: '답변', createdAt: 10 });
  list = appendComment([...list], c2);
  assert.deepEqual(
    list.map((c) => c.id),
    ['cc_2', 'cc_1'],
  );
  // 같은 id 는 새 값으로 교체 (중복 없음)
  const c1fix = { ...c1, body: '고친 질문' };
  list = appendComment(list, c1fix);
  assert.equal(list.length, 2);
  assert.equal(list.find((c) => c.id === 'cc_1').body, '고친 질문');
  list = removeComment(list, 'cc_2');
  assert.deepEqual(
    list.map((c) => c.id),
    ['cc_1'],
  );

  const merged = mergeCommentMap(
    { cp_1: [c1], cp_2: [c2] },
    { cp_1: [{ ...c1, body: '서버 값', createdAt: 30 }], cp_3: [c2] },
  );
  assert.equal(merged.cp_1.length, 1);
  assert.equal(merged.cp_1[0].body, '서버 값');
  assert.equal(merged.cp_2.length, 1);
  assert.equal(merged.cp_3.length, 1);
});

test('신고한 본인 화면에서만 숨김 — 기각이면 다시 보인다', () => {
  const reports = [
    { id: 'r1', targetType: 'community', targetId: 'cp_1', status: '접수' },
    { id: 'r2', targetType: 'seeker', targetId: 'seek_1', status: '처리완료' },
    { id: 'r3', targetType: 'comment', targetId: 'cc_1', status: '기각' },
    { id: 'r4', targetType: 'community', targetId: 'cp_2', status: '기각' },
  ];
  assert.equal(isReportedHidden(reports, 'community', 'cp_1'), true);
  assert.equal(isReportedHidden(reports, 'community', 'cp_2'), false); // 기각 → 복구
  assert.equal(isReportedHidden(reports, 'seeker', 'seek_1'), true);
  assert.equal(isReportedHidden(reports, 'comment', 'cc_1'), false); // 기각 → 복구
  assert.equal(isReportedHidden(reports, 'community', 'cp_9'), false);
  assert.equal(isReportedHidden(reports, 'community', undefined), false);
  assert.equal(isReportedHidden(null, 'community', 'cp_1'), false);

  assert.deepEqual([...hiddenReportedIds(reports, 'community')], ['cp_1']);
  assert.deepEqual([...hiddenReportedIds(reports, 'seeker')], ['seek_1']);
  assert.equal(hiddenReportedIds(reports, 'comment').size, 0);
});

test('하루 신고 한도 — KST 자정 기준 5건, 중복 신고 · 한도 초과 문구', () => {
  assert.equal(DAILY_REPORT_LIMIT, 5);
  // 2026-12-28 00:00 KST === 2026-12-27 15:00 UTC
  const kstMidnight = Date.UTC(2026, 11, 27, 15, 0, 0);
  assert.equal(kstDayStart(kstMidnight), kstMidnight);
  assert.equal(kstDayStart(kstMidnight - 1), kstMidnight - 86400000);
  assert.equal(kstDayStart(kstMidnight + 86400000 - 1), kstMidnight);

  const now = kstMidnight + 12 * 3600 * 1000; // 2026-12-28 12:00 KST
  const yesterday = kstMidnight - 60 * 1000;
  const todayReports = [
    { targetType: 'community', targetId: 'a', status: '접수', createdAt: kstMidnight + 1 },
    { targetType: 'community', targetId: 'b', status: '접수', createdAt: kstMidnight + 2 },
    { targetType: 'community', targetId: 'c', status: '기각', createdAt: kstMidnight + 3 },
    { targetType: 'community', targetId: 'd', status: '접수', createdAt: kstMidnight + 4 },
    { targetType: 'community', targetId: 'e', status: '접수', createdAt: now },
    { targetType: 'community', targetId: 'old', status: '접수', createdAt: yesterday },
  ];
  // 오늘 5건(기각 포함), 어제 1건은 세지 않는다
  assert.equal(countReportsTodayKst(todayReports, now), 5);
  assert.equal(localReportBlockReason(todayReports, 'community', 'a', now), '이미 신고한 글이에요.');
  assert.equal(localReportBlockReason(todayReports, 'community', 'new-one', now), '오늘은 신고를 5번까지 할 수 있어요.');

  // 4건이면 오늘 새 대상은 접수 가능, 단 기각된 대상은 다시 신고할 수 있다
  const four = todayReports.slice(0, 4);
  assert.equal(countReportsTodayKst(four, now), 4);
  assert.equal(localReportBlockReason(four, 'community', 'new-one', now), null);
  assert.equal(localReportBlockReason(four, 'community', 'c', now), null); // 기각 = 중복 아님
  assert.equal(localReportBlockReason(four, 'community', 'a', now), '이미 신고한 글이에요.');
});
