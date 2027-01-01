// 실행: node --experimental-strip-types --test tests/jobFilters.test.mjs
// 2027-01-01 대표님 "필터 안에 추천순 날짜순 다넣어도 되잖아" —
// 구인·구직 정렬/상세 필터 통합 시트(JobsFilterSheet)의 순수 필터 규칙 + 화면 배선 검사.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  DEFAULT_JOB_FILTERS,
  DEFAULT_JOB_SORT,
  DEFAULT_SEEKER_FILTERS,
  DEFAULT_SEEKER_SORT,
  JOB_DATE_OPTIONS,
  JOB_PAY_OPTIONS,
  JOB_SORT_MODES,
  ROLE_FILTER_OPTIONS,
  SEEKER_CAREER_OPTIONS,
  SEEKER_SORT_MODES,
  SEEKER_TAGS_OPTIONS,
  SEEKER_TEMP_OPTIONS,
  activeJobFilterCount,
  activeSeekerFilterCount,
  filterJobsByDetails,
  filterSeekersByDetails,
  isDefaultJobFilters,
  isDefaultSeekerFilters,
  matchesJobFilters,
  matchesSeekerFilters,
} from '../src/domain/jobFilters.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

function jobItem(id, { role = '기공', payType = '일당', urgent = false, startInDays = 0, distanceKm = 1 } = {}) {
  return { job: { id, role, payType, urgent, startInDays }, distanceKm };
}

function seeker(id, { role = '기공', careerYears = 5, ...opts } = {}) {
  const o = { id, role, careerYears, temp: 50, tagsCount: 5, ...opts };
  // 값이 없는 글(서버 이전 데이터 등) — temp: undefined 를 넘기면 필드를 아예 뺀다
  if (o.temp === undefined) delete o.temp;
  if (o.tagsCount === undefined) delete o.tagsCount;
  return o;
}

/* ───────────────────────── 선택지 · 기본값 ───────────────────────── */

test('정렬 선택지 — 구인 3개(추천순·가까운 순·날짜 순) · 구직 4개(추천순·신뢰도 순·경력 순·날짜 순)', () => {
  assert.deepEqual([...JOB_SORT_MODES], ['추천순', '가까운 순', '날짜 순']);
  assert.deepEqual([...SEEKER_SORT_MODES], ['추천순', '신뢰도 순', '경력 순', '날짜 순']);
  // 기본 정렬은 기존 스토어·화면의 기본값 그대로 (구인 가까운 순 · 구직 추천순)
  assert.equal(DEFAULT_JOB_SORT, '가까운 순');
  assert.equal(DEFAULT_SEEKER_SORT, '추천순');
});

test('상세 필터 선택지 — 실제 데이터 필드 값만 (역할 5종 · 급여 4종 · 날짜 4종 · 경력/신뢰도/평판 최소값)', () => {
  assert.deepEqual(ROLE_FILTER_OPTIONS, ['전체', '반장/팀', '기공', '준기공', '조공', '인부']);
  assert.deepEqual(JOB_PAY_OPTIONS, ['일당', '도급', '팀', '협의']);
  assert.deepEqual(JOB_DATE_OPTIONS, ['전체', '오늘', '내일', '이번 주']);
  assert.deepEqual(SEEKER_CAREER_OPTIONS.map((o) => o.min), [0, 5, 10, 20]);
  assert.deepEqual(SEEKER_TEMP_OPTIONS.map((o) => o.min), [0, 50, 60]);
  assert.deepEqual(SEEKER_TAGS_OPTIONS.map((o) => o.min), [0, 5, 10]);
});

/* ───────────────────────── 구인 상세 필터 ───────────────────────── */

test('구인 기본 필터 — 아무 조건도 없으면 모든 공고가 통과한다', () => {
  assert.equal(activeJobFilterCount(DEFAULT_JOB_FILTERS), 0);
  assert.equal(isDefaultJobFilters(DEFAULT_JOB_FILTERS), true);
  assert.equal(matchesJobFilters(jobItem('a', { role: '조공', payType: '협의', urgent: false, startInDays: 9 }).job, DEFAULT_JOB_FILTERS), true);
});

test('구인 역할 — 한 역할과 쉼표로 이은 여러 역할 모두에서 찾고, 양중은 인부로 본다', () => {
  const single = jobItem('a', { role: '기공' }).job;
  const multi = jobItem('b', { role: '기공, 조공' }).job;
  const yang = jobItem('c', { role: '양중' }).job;
  assert.equal(matchesJobFilters(single, { ...DEFAULT_JOB_FILTERS, role: '기공' }), true);
  assert.equal(matchesJobFilters(single, { ...DEFAULT_JOB_FILTERS, role: '조공' }), false);
  assert.equal(matchesJobFilters(multi, { ...DEFAULT_JOB_FILTERS, role: '조공' }), true);
  assert.equal(matchesJobFilters(multi, { ...DEFAULT_JOB_FILTERS, role: '반장/팀' }), false);
  assert.equal(matchesJobFilters(yang, { ...DEFAULT_JOB_FILTERS, role: '인부' }), true);
});

test('구인 급여 형태 — 고른 것 중 하나라도 맞으면 통과 (다중 선택)', () => {
  const daily = jobItem('a', { payType: '일당' }).job;
  const lump = jobItem('b', { payType: '도급' }).job;
  const team = jobItem('c', { payType: '팀' }).job;
  const f = { ...DEFAULT_JOB_FILTERS, payTypes: ['일당', '도급'] };
  assert.equal(matchesJobFilters(daily, f), true);
  assert.equal(matchesJobFilters(lump, f), true);
  assert.equal(matchesJobFilters(team, f), false);
  // '팀'만 고르면 팀 일당만
  assert.equal(matchesJobFilters(team, { ...DEFAULT_JOB_FILTERS, payTypes: ['팀'] }), true);
  assert.equal(activeJobFilterCount(f), 1, '급여 형태를 여러 개 골라도 한 묶음');
});

test('구인 급구만 — 급구 공고만 남긴다', () => {
  const urgent = jobItem('a', { urgent: true });
  const normal = jobItem('b', { urgent: false });
  const list = filterJobsByDetails([urgent, normal], { ...DEFAULT_JOB_FILTERS, urgentOnly: true });
  assert.deepEqual(list.map((x) => x.job.id), ['a']);
});

test('구인 투입 날짜 — 오늘(0) · 내일(1) · 이번 주(7일 이내) 경계값', () => {
  const today = jobItem('today', { startInDays: 0 });
  const tomorrow = jobItem('tomorrow', { startInDays: 1 });
  const week = jobItem('week', { startInDays: 7 });
  const later = jobItem('later', { startInDays: 8 });
  const all = [today, tomorrow, week, later];
  assert.deepEqual(
    filterJobsByDetails(all, { ...DEFAULT_JOB_FILTERS, dateFilter: '오늘' }).map((x) => x.job.id),
    ['today'],
  );
  assert.deepEqual(
    filterJobsByDetails(all, { ...DEFAULT_JOB_FILTERS, dateFilter: '내일' }).map((x) => x.job.id),
    ['tomorrow'],
  );
  assert.deepEqual(
    filterJobsByDetails(all, { ...DEFAULT_JOB_FILTERS, dateFilter: '이번 주' }).map((x) => x.job.id),
    ['today', 'tomorrow', 'week'],
  );
});

test('구인 상세 필터는 AND — 여러 조건이 모두 맞아야 하고, 원래 정렬 순서는 그대로 둔다', () => {
  const items = [
    jobItem('keep-1', { role: '기공', payType: '일당', urgent: true, startInDays: 0 }),
    jobItem('drop-pay', { role: '기공', payType: '도급', urgent: true, startInDays: 0 }),
    jobItem('keep-2', { role: '기공, 조공', payType: '일당', urgent: true, startInDays: 1 }),
    jobItem('drop-urgent', { role: '기공', payType: '일당', urgent: false, startInDays: 0 }),
  ];
  const f = { role: '기공', payTypes: ['일당'], urgentOnly: true, dateFilter: '이번 주' };
  assert.equal(activeJobFilterCount(f), 4);
  assert.equal(isDefaultJobFilters(f), false);
  const out = filterJobsByDetails(items, f);
  assert.deepEqual(out.map((x) => x.job.id), ['keep-1', 'keep-2']);
  assert.notEqual(out, items, '새 배열');
});

test('구인 필터 묶음 세기 — 역할·급여·급구·날짜가 각각 1', () => {
  assert.equal(activeJobFilterCount({ ...DEFAULT_JOB_FILTERS, role: '조공' }), 1);
  assert.equal(activeJobFilterCount({ ...DEFAULT_JOB_FILTERS, payTypes: ['일당'] }), 1);
  assert.equal(activeJobFilterCount({ ...DEFAULT_JOB_FILTERS, urgentOnly: true }), 1);
  assert.equal(activeJobFilterCount({ ...DEFAULT_JOB_FILTERS, dateFilter: '오늘' }), 1);
  assert.equal(
    activeJobFilterCount({ role: '기공', payTypes: ['일당', '도급', '팀'], urgentOnly: true, dateFilter: '내일' }),
    4,
  );
});

/* ───────────────────────── 구직 상세 필터 ───────────────────────── */

test('구직 기본 필터 — 아무 조건도 없으면 신뢰도·평판이 없는 글도 통과한다', () => {
  assert.equal(activeSeekerFilterCount(DEFAULT_SEEKER_FILTERS), 0);
  assert.equal(isDefaultSeekerFilters(DEFAULT_SEEKER_FILTERS), true);
  assert.equal(matchesSeekerFilters({ role: '조공', careerYears: 1 }, DEFAULT_SEEKER_FILTERS), true);
  assert.equal(matchesSeekerFilters({ role: '조공', careerYears: 1, temp: 10, tagsCount: 0 }, DEFAULT_SEEKER_FILTERS), true);
});

test('구직 역할 — 고른 역할과 같은 글만 (단일 선택)', () => {
  const list = [seeker('a', { role: '반장/팀' }), seeker('b', { role: '기공' }), seeker('c', { role: '조공' })];
  assert.deepEqual(
    filterSeekersByDetails(list, { ...DEFAULT_SEEKER_FILTERS, role: '기공' }).map((x) => x.id),
    ['b'],
  );
});

test('구직 경력 — 최소값 이상(경계 포함): 5년+ · 10년+ · 20년+', () => {
  const list = [
    seeker('y4', { careerYears: 4 }),
    seeker('y5', { careerYears: 5 }),
    seeker('y10', { careerYears: 10 }),
    seeker('y20', { careerYears: 20 }),
    seeker('y25', { careerYears: 25 }),
  ];
  assert.deepEqual(
    filterSeekersByDetails(list, { ...DEFAULT_SEEKER_FILTERS, careerMin: 5 }).map((x) => x.id),
    ['y5', 'y10', 'y20', 'y25'],
  );
  assert.deepEqual(
    filterSeekersByDetails(list, { ...DEFAULT_SEEKER_FILTERS, careerMin: 10 }).map((x) => x.id),
    ['y10', 'y20', 'y25'],
  );
  assert.deepEqual(
    filterSeekersByDetails(list, { ...DEFAULT_SEEKER_FILTERS, careerMin: 20 }).map((x) => x.id),
    ['y20', 'y25'],
  );
});

test('구직 신뢰도 — temp 최소값 이상, 값이 없는 글은 기준이 걸리면 빠진다', () => {
  const list = [
    seeker('no-temp', { temp: undefined }),
    seeker('t50', { temp: 50 }),
    seeker('t59', { temp: 59.9 }),
    seeker('t60', { temp: 60 }),
  ];
  assert.deepEqual(
    filterSeekersByDetails(list, { ...DEFAULT_SEEKER_FILTERS, minTemp: 50 }).map((x) => x.id),
    ['t50', 't59', 't60'],
  );
  assert.deepEqual(
    filterSeekersByDetails(list, { ...DEFAULT_SEEKER_FILTERS, minTemp: 60 }).map((x) => x.id),
    ['t60'],
  );
});

test('구직 평판 — 받은 추천 태그 수(tagsCount) 최소값 이상, 값이 없으면 기준이 걸리면 빠진다', () => {
  const list = [
    seeker('no-tags', { tagsCount: undefined }),
    seeker('g5', { tagsCount: 5 }),
    seeker('g9', { tagsCount: 9 }),
    seeker('g10', { tagsCount: 10 }),
  ];
  assert.deepEqual(
    filterSeekersByDetails(list, { ...DEFAULT_SEEKER_FILTERS, minTags: 5 }).map((x) => x.id),
    ['g5', 'g9', 'g10'],
  );
  assert.deepEqual(
    filterSeekersByDetails(list, { ...DEFAULT_SEEKER_FILTERS, minTags: 10 }).map((x) => x.id),
    ['g10'],
  );
});

test('구직 상세 필터는 AND — 역할·경력·신뢰도·평판을 모두 만족해야 하고 정렬 순서는 유지', () => {
  const list = [
    seeker('ok-1', { role: '반장/팀', careerYears: 22, temp: 64.8, tagsCount: 29 }),
    seeker('bad-role', { role: '기공', careerYears: 25, temp: 70, tagsCount: 40 }),
    seeker('ok-2', { role: '반장/팀', careerYears: 25, temp: 65.1, tagsCount: 26 }),
    seeker('bad-temp', { role: '반장/팀', careerYears: 30, temp: 55, tagsCount: 30 }),
  ];
  const f = { role: '반장/팀', careerMin: 20, minTemp: 60, minTags: 10 };
  assert.equal(activeSeekerFilterCount(f), 4);
  assert.equal(isDefaultSeekerFilters(f), false);
  assert.deepEqual(
    filterSeekersByDetails(list, f).map((x) => x.id),
    ['ok-1', 'ok-2'],
  );
});

/* ───────────────────────── 화면 배선 ───────────────────────── */

test('JobsFilterSheet — 공용 BottomSheet(테마 유리) + FilterChip 칩 · 초기화/적용하기 (N건) · 실시간 건수', () => {
  const sheet = read('src/components/JobsFilterSheet.tsx');
  assert.ok(sheet.includes("from './BottomSheet'"), '공용 BottomSheet 재사용');
  assert.ok(sheet.includes('from \'./Buttons\''), '공용 FilterChip·버튼 재사용');
  assert.ok(!sheet.includes("from 'react-native-reanimated'"), '별도 모션 없이 공용 시트 스프링 그대로');
  // 정렬 — 구인 3개/구직 4개
  for (const s of ['추천순', '가까운 순', '날짜 순', '신뢰도 순', '경력 순']) {
    assert.ok(sheet.includes(`'${s}'`), `정렬 선택지 ${s}`);
  }
  // 상세 필터 — 도메인 선택지를 그대로 그린다
  for (const k of ['ROLE_FILTER_OPTIONS', 'JOB_PAY_OPTIONS', 'JOB_DATE_OPTIONS', 'SEEKER_CAREER_OPTIONS', 'SEEKER_TEMP_OPTIONS', 'SEEKER_TAGS_OPTIONS']) {
    assert.ok(sheet.includes(k), `선택지 ${k} 재사용`);
  }
  // 급여 형태 다중 선택
  assert.ok(sheet.includes('filters.payTypes.includes(pt)'), '급여 형태 다중 선택 토글');
  assert.ok(sheet.includes('[...filters.payTypes, pt]'), '급여 형태 추가');
  // 하단 — 초기화(기본값이면 비활성) + 적용하기 (N건) 라임 버튼
  assert.ok(sheet.includes('label="초기화"') && sheet.includes('disabled={!canReset}'), '초기화는 바꾼 게 있을 때만 활성');
  assert.ok(sheet.includes('label={`적용하기 (${matchCount}건)`}'), '적용하기 (N건) 실시간 건수');
  assert.ok(sheet.includes('<PrimaryButton'), '라임 적용 버튼');
  assert.ok(sheet.includes('sort !== DEFAULT_JOB_SORT || !isDefaultJobFilters(filters)'), '구인 초기화 활성 조건');
  assert.ok(sheet.includes('sort !== DEFAULT_SEEKER_SORT || !isDefaultSeekerFilters(filters)'), '구직 초기화 활성 조건');
});

test('jobs.tsx — 가로 정렬 칩 줄 제거 · 제목 줄 오른쪽 정렬/필터 유리 알약 하나 · 초안 적용/초기화', () => {
  const jobs = read('src/app/(tabs)/jobs.tsx');
  // 기존 가로 정렬 칩 줄 완전 제거
  assert.ok(!jobs.includes('filterScroll') && !jobs.includes('filterRow'), '가로 정렬 칩 줄 스타일 없음');
  assert.ok(!jobs.includes('SEEKER_SORTS'), '구직 정렬 칩 목록 제거');
  assert.ok(!/^\s+glass$/m.test(jobs), '유리 정렬 칩 없음');
  assert.ok(!jobs.includes('filterChip') && !jobs.includes('<FilterChip'), '정렬 FilterChip 직접 사용 없음');
  // 진입 버튼 — 두 보드 모두 같은 유리 알약(정렬 이름 + 필터 개수 + chevron-down)
  assert.ok(jobs.includes('style={styles.filterPill}'), '유리 알약 버튼');
  assert.equal((jobs.match(/filterPillLabel\(/g) || []).length, 4, '구인·구직 각각 라벨 표시 + 접근성 라벨');
  assert.ok(jobs.includes('name="chevron-down"'), '⌄ 표시');
  assert.ok(jobs.includes('filterDot'), '필터 걸렸을 때 라임 점');
  // 시트 — 보드별 초안 + 실시간 건수 + 적용/초기화
  assert.ok(jobs.includes('openFilterSheet'), '알약 → 시트 열기');
  assert.ok(jobs.includes('countJobMatches(draftJobSort, draftJobFilters)'), '구인 실시간 건수 미리보기');
  assert.ok(jobs.includes('countSeekerMatches(draftSeekerSort, draftSeekerFilters)'), '구직 실시간 건수 미리보기');
  assert.ok(jobs.includes('applyFilterDraft') && jobs.includes('resetFilterDraft'), '적용/초기화 핸들러');
  assert.ok(jobs.includes('setJobPayTypes(draftJobFilters.payTypes)'), '적용 시 급여 형태 반영');
  assert.ok(jobs.includes('setSeekerCareerMin(draftSeekerFilters.careerMin)'), '적용 시 구직 경력 반영');
  // 메인 필터 초기화 — 상세 필터가 걸렸을 때만 (정렬만 바꾼 상태는 아님)
  assert.ok(jobs.includes('jobPayTypes.length > 0') && jobs.includes('seekerCareerMin > 0'), '상세 필터도 필터 초기화 조건');
  const jobsBlock = /const hasFilter =([\s\S]*?);/.exec(jobs)[1];
  const seekerBlock = /const hasSeekerFilter =([\s\S]*?);/.exec(jobs)[1];
  assert.ok(!jobsBlock.includes('sortMode'), '구인 hasFilter 에 정렬 없음');
  assert.ok(!seekerBlock.includes('seekerSort'), '구직 hasSeekerFilter 에 정렬 없음');
  // 구직 카드 — 찜 하트 실제 토글
  assert.ok(jobs.includes('toggleSeekerFavorite') && jobs.includes('state.seekerFavorites.includes(p.id)'), '구직 카드 찜 상태·토글');
});

test('SeekerCard compact — 둥근 정사각 유리 타일 + 이름/신뢰도 줄 분리 + 하트 자리 (화살표 제거)', () => {
  const card = read('src/components/SeekerCard.tsx');
  const compact = card.slice(card.indexOf('if (compact) {'), card.indexOf('  return (\n    <PressableScale\n      onPress={onPress}\n      haptic="selection"\n      style={styles.seekerCard}'));
  assert.ok(compact.length > 200, 'compact 블록');
  // 왼쪽 정사각 유리 타일
  assert.ok(compact.includes('styles.tile') && compact.includes('styles.tileInitial'), '유리 타일 + 이니셜');
  assert.ok(compact.includes('photoUri') && compact.includes('tier="avatar"'), '사진이 있으면 타일이 사진으로');
  // 이름 전체 한 줄 → 신뢰도·평판 자기 줄 (긴 상호도 안 잘림)
  const nameAt = compact.indexOf('styles.compactName');
  const relAt = compact.indexOf('styles.compactReliabilityText');
  assert.ok(nameAt > 0 && relAt > nameAt, '이름 다음 줄에 신뢰도·평판');
  assert.ok(!compact.includes('compactNameRow'), '이름-신뢰도 한 줄 붙임 제거');
  const nameTag = compact.slice(compact.lastIndexOf('<Text', nameAt), compact.indexOf('</Text>', nameAt));
  assert.ok(/numberOfLines=\{1\}/.test(nameTag) && nameTag.includes('{p.name}'), '이름 전체(numberOfLines=1)');
  // 오른쪽 — chevron 대신 하트 자리 (찜 콜백 있으면 토글, 없으면 표시만)
  assert.ok(!compact.includes('chevron-forward'), 'compact 에서 > 화살표 제거');
  assert.ok(compact.includes("name={favorite ? 'heart' : 'heart-outline'}"), '하트 아이콘');
  assert.ok(compact.includes('onToggleFavorite ? ('), '찜 콜백 있으면 토글');
  // 유리 결 유지
  assert.ok(compact.includes('styles.cornerGlow') && compact.includes('styles.rimGlow'), '유리 결·라임 번짐·바닥 림 유지');
  assert.ok(compact.includes('<ProcessBadge process={p.process} />') && compact.includes('<RoleBadge role={p.role} compact />'), '분야·역할 칩 유지');
  // work.tsx 찜 목록은 원래 카드 그대로 (원형 아바타 유지)
  assert.ok(card.includes('<Avatar initial={p.initial} size={44} />'), '비-compact 원래 카드의 44px 아바타 유지');
});
