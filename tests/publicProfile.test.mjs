// 실행: node --experimental-strip-types --test tests/publicProfile.test.mjs
// 다른 회원 공개 프로필 — 진입 경로(익명 차단 포함) · 채팅하기 동선 · 표시 도우미
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  careerLabel,
  chatPlanForProfile,
  chatRoomIdWithPeer,
  countReviewTags,
  defaultProfileTab,
  normalizePublicProfile,
  profileHref,
  profileRoleLine,
  profileRouteForAuthor,
  profileRouteForComment,
  profileRouteForJob,
  profileRouteForRoom,
  profileRouteForSeeker,
  profileShareUrl,
  profileTabs,
  verifiedBadges,
} from '../src/domain/publicProfile.ts';

test('프로필 경로 — /user/:id (특수문자는 인코딩)', () => {
  assert.equal(profileHref('seed-u-21'), '/user/seed-u-21');
  assert.equal(profileHref('u a/b'), '/user/u%20a%2Fb');
});

test('글 작성자 → 프로필 — 익명 글은 절대 연결하지 않는다', () => {
  assert.equal(profileRouteForAuthor('seed-u-21', false), '/user/seed-u-21');
  assert.equal(profileRouteForAuthor('seed-u-21', undefined), '/user/seed-u-21');
  assert.equal(profileRouteForAuthor('seed-u-21', true), null); // 익명
  assert.equal(profileRouteForAuthor(null, false), null); // 서버가 가린 익명 글(authorId null)
  assert.equal(profileRouteForAuthor('', false), null);
  assert.equal(profileRouteForAuthor('   ', undefined), null);
  assert.equal(profileRouteForAuthor(undefined, undefined), null);
});

test('댓글 · 공고 · 구직글 · 채팅방 → 프로필', () => {
  assert.equal(profileRouteForComment({ authorId: 'seed-u-24' }), '/user/seed-u-24');
  assert.equal(profileRouteForComment({ authorId: '' }), null);
  assert.equal(profileRouteForComment(null), null);
  assert.equal(profileRouteForJob({ ownerId: 'seed-co-12' }), '/user/seed-co-12');
  assert.equal(profileRouteForJob({ ownerId: undefined }), null);
  assert.equal(profileRouteForSeeker({ userId: 'seed-u-21' }), '/user/seed-u-21');
  assert.equal(profileRouteForSeeker({ userId: undefined }), null);
  assert.equal(profileRouteForRoom({ peerId: 'seed-u-09' }), '/user/seed-u-09');
  assert.equal(profileRouteForRoom({ peerId: undefined }), null);
});

test('[채팅하기] — 열린 방이 있으면 그 방, 없으면 공고 → 구직글 → 안내 없음', () => {
  const rooms = [{ id: 'room_a', peerId: 'seed-u-30' }];
  assert.equal(chatRoomIdWithPeer(rooms, 'seed-u-30'), 'room_a');
  assert.equal(chatRoomIdWithPeer(rooms, 'seed-u-21'), null);
  assert.deepEqual(chatPlanForProfile(rooms, 'seed-u-30', { jobs: [{ id: 'j1', status: '모집중' }] }), {
    kind: 'room',
    roomId: 'room_a',
  });
  // 모집 중 공고를 먼저 고른다
  assert.deepEqual(
    chatPlanForProfile([], 'seed-co-12', {
      jobs: [
        { id: 'j_closed', status: '마감' },
        { id: 'j_open', status: '모집중' },
      ],
      seekerPosts: [{ id: 's1' }],
    }),
    { kind: 'job', jobId: 'j_open' },
  );
  // 공고가 없으면 구직글로 제안
  assert.deepEqual(chatPlanForProfile([], 'seed-u-21', { jobs: [], seekerPosts: [{ id: 's1' }] }), {
    kind: 'seeker',
    seekerId: 's1',
  });
  // 둘 다 없으면 none
  assert.deepEqual(chatPlanForProfile([], 'seed-u-21', {}), { kind: 'none' });
});

test('표시 도우미 — 회원 유형·역할, 경력, 인증 배지', () => {
  assert.equal(profileRoleLine({ accountType: '작업자', role: '기공' }), '작업자 · 기공');
  assert.equal(profileRoleLine({ accountType: '인테리어 업체', role: '반장/팀' }), '인테리어 업체 · 반장/팀');
  assert.equal(profileRoleLine({ accountType: '디자이너', role: '디자이너' }), '디자이너');
  assert.equal(profileRoleLine({ accountType: '', role: '' }), '작업자');
  assert.equal(careerLabel(0), '신규');
  assert.equal(careerLabel(8), '8년차');
  assert.equal(careerLabel(-2), '신규');
  assert.deepEqual(verifiedBadges({ verifiedBiz: true, verifiedPhone: true }), ['사업자 인증', '휴대폰 인증']);
  assert.deepEqual(verifiedBadges({ verifiedBiz: false, verifiedPhone: true }), ['휴대폰 인증']);
  assert.deepEqual(verifiedBadges({ verifiedBiz: false, verifiedPhone: false }), []);
});

test('활동 탭 4개 — 카운트 · 빈 안내 · 기본 탭', () => {
  const counts = { jobs: 0, seekerPosts: 1, posts: 2, reviews: 0 };
  const tabs = profileTabs(counts);
  assert.deepEqual(
    tabs.map((t) => [t.key, t.label, t.count]),
    [
      ['jobs', '공고', 0],
      ['seekers', '구직글', 1],
      ['posts', '커뮤니티', 2],
      ['reviews', '받은 후기', 0],
    ],
  );
  assert.equal(defaultProfileTab(counts), 'seekers');
  assert.equal(defaultProfileTab({ jobs: 3, seekerPosts: 1, posts: 2, reviews: 0 }), 'jobs');
  assert.equal(defaultProfileTab({ jobs: 0, seekerPosts: 0, posts: 0, reviews: 2 }), 'reviews');
  assert.equal(defaultProfileTab({ jobs: 0, seekerPosts: 0, posts: 0, reviews: 0 }), 'jobs');
});

test('normalizePublicProfile — 빠진 배열·카운트를 안전하게 채운다', () => {
  assert.equal(normalizePublicProfile(null), null);
  assert.equal(normalizePublicProfile({ profile: {} }), null);
  const res = normalizePublicProfile({
    mine: false,
    profile: { userId: 'seed-u-21', name: '김서윤' },
    counts: { reviews: 1 },
    reviews: [],
  });
  assert.ok(res);
  assert.equal(res.mine, false);
  assert.deepEqual(res.counts, { reviews: 1, jobs: 0, seekerPosts: 0, posts: 0, portfolio: 0 });
  assert.deepEqual(res.jobs, []);
  assert.deepEqual(res.seekerPosts, []);
  assert.deepEqual(res.posts, []);
  // 프로필 페이지 v2 필드 기본값
  assert.equal(res.coverUrl, null);
  assert.equal(res.headline, '');
  assert.deepEqual(res.specialties, []);
  assert.deepEqual(res.selfProject, { plan: '', period: '', budget: '', workers: '' });
  assert.deepEqual(res.portfolioItems, []);
  assert.equal(res.portfolioOffset, 0);
  assert.equal(res.portfolioHasMore, false);
  assert.deepEqual(res.reviewTagCounts, []);
  assert.equal(res.rating, null);
  assert.deepEqual(res.reactions, { helpful: 0, scrap: 0 });
});

test('normalizePublicProfile — v2 필드를 그대로 싣고 이상한 값은 걸러 낸다', () => {
  const res = normalizePublicProfile({
    mine: true,
    profile: { userId: 'seed-u-21', name: '김서윤' },
    counts: { reviews: 2, portfolio: 3 },
    coverUrl: 'data:image/jpeg;base64,AAAA',
    headline: '목공 16년 · 대치동',
    specialties: ['목공', '', '도배', 3],
    selfProject: { plan: '2026.04 시작', period: '6주', budget: null, workers: '4명' },
    portfolioItems: [
      { id: 'pf_1', title: '', caption: '32평 전체 리모델링', category: '', imageUrl: 'data:image/jpeg;base64,AAAA', sortOrder: 1, createdAt: 1 },
      { id: '', imageUrl: 'x' },
      null,
    ],
    portfolioOffset: 0,
    portfolioHasMore: true,
    reviewTagCounts: [{ tag: '마감이 깔끔해요', count: 4 }, { tag: ' ', count: 1 }],
    rating: 4.9,
    reactions: { helpful: 7, scrap: 2 },
  });
  assert.ok(res);
  assert.equal(res.mine, true);
  assert.equal(res.coverUrl, 'data:image/jpeg;base64,AAAA');
  assert.equal(res.headline, '목공 16년 · 대치동');
  assert.deepEqual(res.specialties, ['목공', '도배']);
  assert.deepEqual(res.selfProject, { plan: '2026.04 시작', period: '6주', budget: '', workers: '4명' });
  assert.equal(res.portfolioItems.length, 1);
  assert.equal(res.portfolioItems[0].caption, '32평 전체 리모델링');
  assert.equal(res.counts.portfolio, 3);
  assert.equal(res.portfolioHasMore, true);
  assert.deepEqual(res.reviewTagCounts, [{ tag: '마감이 깔끔해요', count: 4 }]);
  assert.equal(res.rating, 4.9);
  assert.deepEqual(res.reactions, { helpful: 7, scrap: 2 });
});

test('countReviewTags — 후기 목록에서 태그 집계 (많은 순 · 같으면 이름순)', () => {
  assert.deepEqual(countReviewTags(null), []);
  const out = countReviewTags([
    { tags: ['마감이 깔끔해요', '친절해요'] },
    { tags: ['마감이 깔끔해요', '시간 약속을 잘 지켜요'] },
    { tags: ['  ', ''] },
  ]);
  assert.deepEqual(out[0], { tag: '마감이 깔끔해요', count: 2 });
  assert.equal(out.length, 3);
  assert.equal(out[1].count, 1);
  assert.equal(out[2].count, 1);
});

test('profileShareUrl — 라임 웹 공개 프로필 주소', () => {
  assert.equal(profileShareUrl('seed-u-21'), 'https://laim.co.kr/user/seed-u-21');
  assert.equal(profileShareUrl('a b'), 'https://laim.co.kr/user/a%20b');
});

test('진입 연결 소스 확인 — 익명 글은 profileRouteForAuthor 를 거치고, 공개 프로필 라우트가 있다', () => {
  const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
  const card = read('src/components/CommunityCard.tsx');
  assert.ok(card.includes('onPressAuthor'));
  // 2026-12-31 글 상세 ⇒ 시트·화면이 함께 쓰는 PostDetailView 로 옮겼다 (딥링크 화면 /post/[id] 는 그 컴포넌트를 그대로 보여 준다)
  const post = read('src/components/PostDetailView.tsx');
  assert.ok(post.includes('profileRouteForAuthor(post.authorId, post.anon)'));
  assert.ok(post.includes('profileRouteForComment(c)'));
  assert.ok(read('src/app/post/[id].tsx').includes('PostDetailView'));
  // 2026-12-31 구인구직 목록 시트·딥링크 화면이 함께 쓰는 JobDetailView · SeekerDetailView 로 옮겼다
  const job = read('src/components/JobDetailView.tsx');
  assert.ok(job.includes('profileRouteForJob(job)'));
  assert.ok(read('src/app/job/[id].tsx').includes('JobDetailView'));
  const seeker = read('src/components/SeekerDetailView.tsx');
  assert.ok(seeker.includes('profileRouteForSeeker(post)'));
  assert.ok(read('src/app/seeker-detail/[id].tsx').includes('SeekerDetailView'));
  const room = read('src/app/room/[roomId].tsx');
  assert.ok(room.includes('profileRouteForRoom(room)'));
  const community = read('src/app/(tabs)/community.tsx');
  assert.ok(community.includes('profileRouteForAuthor(p.authorId, p.anon)'));
  // 익명 글이면 onPressAuthor 를 넘기지 않는다 (목록 카드)
  assert.ok(/profileRouteForAuthor\(p\.authorId, p\.anon\)\s*\n?\s*\?/.test(community));
  const route = read('src/app/user/[id].tsx');
  assert.ok(route.includes('apiGetPublicProfile'));
  assert.ok(route.includes('PublicProfileNotFound'));
  const screen = read('src/components/PublicProfileScreen.tsx');
  assert.ok(screen.includes('{mine ? null : (') || screen.includes('mine ? null :'));
  assert.ok(screen.includes('채팅하기'));
  assert.ok(screen.includes('찾을 수 없는 프로필이에요'));
  assert.ok(screen.includes('export function PublicProfileNotFound'));
});
