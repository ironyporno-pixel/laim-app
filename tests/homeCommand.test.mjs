// 실행: node --experimental-strip-types --test tests/homeCommand.test.mjs   (Node 22.11+)
// 홈 하이브리드 AI 검색 · 음성 커맨드(2단계) — 규칙 파서 · AI 의도 정규화 · 필터/초안 변환
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DONG_DISTRICTS,
  HOME_DATE_FILTERS,
  HOME_DRAFT_DATES,
  HOME_PROCESSES,
  HOME_ROLES,
  HOME_TABS,
  describeHomeIntent,
  draftDateToStartDays,
  formatDraftStartText,
  jobMatchesIntent,
  normalizeAiHomeIntent,
  normalizeDraftDate,
  parseHomeCommand,
  parsePayAmount,
  readRegisterPrefill,
  resolveDongNames,
  toJobDraft,
  toJobFilter,
} from '../src/domain/homeCommand.ts';
import { TOOL_IDS } from '../src/domain/toolsCatalog.ts';

const NOW = new Date(2026, 11, 28, 9, 0, 0).getTime(); // 2026-12-28 09:00 (월)

test('상수 목록 — 공정 24 · 역할 5 · 탭 · 날짜', () => {
  assert.equal(HOME_PROCESSES.length, 24);
  assert.equal(HOME_ROLES.length, 5);
  assert.ok(HOME_TABS.includes('jobs'));
  assert.deepEqual([...HOME_DATE_FILTERS], ['오늘', '내일', '이번 주']);
  assert.deepEqual([...HOME_DRAFT_DATES], ['오늘', '내일', '2일 후', '3일 후', '1주일 후']);
  assert.ok(Object.keys(DONG_DISTRICTS).length >= 36);
});

test('규칙 — 단순 도구 명령은 0원 즉시 open_tool 로 해석된다', () => {
  const cases = [
    ['3D 스캔', 'scan'],
    ['스캔 열어', 'scan'],
    ['문서 스캔', 'docscan'],
    ['소음 측정기', 'noise'],
    ['데시벨', 'noise'],
    ['레이저 레벨', 'level'],
    ['수평기', 'level'],
    ['AR 줄자', 'ruler'],
    ['줄자', 'ruler'],
    ['물량 계산', 'calc'],
    ['일당', 'pay'],
    ['일당 정산', 'pay'],
    ['평수 계산', 'unit'],
    ['헤베', 'unit'],
    ['계단 계산', 'stair'],
    ['타일 분할', 'tile'],
    ['각재 찾기', 'stud'],
    ['프로젝터 매핑', 'mapping'],
    ['줄자 어디 있어', 'ruler'],
    ['3D 스캔 도구', 'scan'],
    // 2026-12-31 새 현장 도구 7종
    ['배관·전선 지도', 'pipemap'],
    ['배관 지도 열어', 'pipemap'],
    ['하자 검수', 'defect'],
    ['하자표', 'defect'],
    ['영수증 지출', 'receipt'],
    ['영수증 찍어', 'receipt'],
    ['볼트 규격 체커', 'bolt'],
    ['볼트', 'bolt'],
    ['자재 카운터', 'counter'],
    ['개수 세기', 'counter'],
    ['물방울 수평계', 'bubble'],
    ['배수 구배', 'bubble'],
    ['구배', 'bubble'],
    ['금속 탐지기', 'magnet'],
    ['철근 찾기', 'magnet'],
  ];
  for (const [text, toolId] of cases) {
    const intent = parseHomeCommand(text, NOW);
    assert.ok(intent, `"${text}" 는 해석돼야 한다`);
    assert.equal(intent.action, 'open_tool', `"${text}" → ${JSON.stringify(intent)}`);
    assert.equal(intent.toolId, toolId, `"${text}"`);
    assert.ok(TOOL_IDS.includes(intent.toolId));
  }
});

test('규칙 — 새 도구 검색어가 다른 뜻을 가로채지 않는다 (일 하자 · 배관 · 금속 · 수평기)', () => {
  // '하자'가 들어간 일반 문장은 하자 검수 도구로 열지 않는다
  assert.equal(parseHomeCommand('일 하자', NOW), null);
  assert.equal(parseHomeCommand('이제 시작하자', NOW), null);
  // 공정 이름 그대로는 구인 필터(설비·금속)
  const pipe = parseHomeCommand('배관', NOW);
  assert.equal(pipe.action, 'filter_jobs');
  assert.equal(pipe.process, '설비');
  const metal = parseHomeCommand('금속', NOW);
  assert.equal(metal.action, 'filter_jobs');
  assert.equal(metal.process, '금속');
  // 수평기는 기존 카메라 레벨, 수평계는 물방울 수평계
  assert.equal(parseHomeCommand('수평기', NOW).toolId, 'level');
  assert.equal(parseHomeCommand('수평계', NOW).toolId, 'bubble');
  // 구인 조건이 붙으면 도구보다 구인 필터
  const job = parseHomeCommand('잠실 배관 일자리', NOW);
  assert.equal(job.action, 'filter_jobs');
  assert.equal(job.process, '설비');
  assert.equal(job.dong, '잠실');
});

test('규칙 — 지역·공정·급구 키워드 → filter_jobs ("송파 도배 급구")', () => {
  const i = parseHomeCommand('송파 도배 급구', NOW);
  assert.equal(i.action, 'filter_jobs');
  assert.equal(i.dong, '송파');
  assert.equal(i.process, '도배');
  assert.equal(i.urgent, true);
  assert.equal(i.query, undefined);

  const j = parseHomeCommand('내일 잠실 목공 있나', NOW);
  assert.equal(j.action, 'filter_jobs');
  assert.equal(j.dong, '잠실');
  assert.equal(j.process, '목공');
  assert.equal(j.dateFilter, '내일');

  const k = parseHomeCommand('성수 타일 기공 급구', NOW);
  assert.equal(k.action, 'filter_jobs');
  assert.equal(k.dong, '성수');
  assert.equal(k.process, '타일');
  assert.equal(k.role, '기공');
  assert.equal(k.urgent, true);

  // 공정 단어 하나만 써도 구인 필터
  const onlyProc = parseHomeCommand('도배', NOW);
  assert.equal(onlyProc.action, 'filter_jobs');
  assert.equal(onlyProc.process, '도배');

  // 목록에 없는 동 이름도 "○○동" 이면 지역으로 (동네·운동 같은 말은 제외)
  const hwagok = parseHomeCommand('화곡동 설비 일자리', NOW);
  assert.equal(hwagok.action, 'filter_jobs');
  assert.equal(hwagok.dong, '화곡동');
  assert.equal(hwagok.process, '설비');

  // '동네' 같은 일반 단어는 지역으로 잡지 않는다
  const noDong = parseHomeCommand('우리 동네에 일 좀 있나 찾아줘', NOW);
  assert.equal(noDong, null, '공정·지역·공고 말이 없으면 AI 로 넘긴다');

  // 공정 이름이 있으면 복잡한 문장이라도 규칙이 먼저 처리한다 (AI 비용 0)
  const sentence = parseHomeCommand('누가 우리 동네에 도배 일 좀 있나?', NOW);
  assert.equal(sentence.action, 'filter_jobs');
  assert.equal(sentence.process, '도배');
  assert.equal(sentence.dong, undefined);
});

test('규칙 — 공고 쓰기/등록 → draft_job 초안', () => {
  const i = parseHomeCommand('내일 목수 공고 올려줘', NOW);
  assert.equal(i.action, 'draft_job');
  assert.equal(i.process, '목공');
  assert.equal(i.draftDate, '내일');
  assert.match(i.draftTitle, /목공/);
  assert.equal(i.draftPay, undefined);

  const plain = parseHomeCommand('공고 쓰기', NOW);
  assert.equal(plain.action, 'draft_job');
  assert.equal(plain.process, undefined);

  const detailed = parseHomeCommand('모레 송파 도배 25만원 공고 올려줘', NOW);
  assert.equal(detailed.action, 'draft_job');
  assert.equal(detailed.process, '도배');
  assert.equal(detailed.dong, '송파');
  assert.equal(detailed.draftDate, '2일 후');
  assert.equal(detailed.draftPay, 250000);

  const roleDraft = parseHomeCommand('내일 성수 조공 구해요 공고 등록', NOW);
  assert.equal(roleDraft.action, 'draft_job');
  assert.equal(roleDraft.role, '조공');
  assert.equal(roleDraft.dong, '성수');

  const urgentDraft = parseHomeCommand('오늘 급구 목공 공고 작성', NOW);
  assert.equal(urgentDraft.action, 'draft_job');
  assert.equal(urgentDraft.urgent, true);
  assert.equal(urgentDraft.draftDate, '오늘');
});

test('규칙 — 탭 열기', () => {
  const cases = [
    ['구인구직', 'jobs'],
    ['커뮤니티', 'community'],
    ['커뮤니티 열어', 'community'],
    ['채팅', 'chats'],
    ['마이페이지', 'my'],
    ['도구함', 'tools'],
    ['현장 소식', 'info'],
    ['알림 보여줘', 'notifications'],
    ['홈으로', 'home'],
  ];
  for (const [text, tab] of cases) {
    const i = parseHomeCommand(text, NOW);
    assert.ok(i, `"${text}"`);
    assert.equal(i.action, 'open_tab', `"${text}" → ${JSON.stringify(i)}`);
    assert.equal(i.tab, tab, `"${text}"`);
  }
  // 구인 조건이 섞이면 탭이 아니라 구인 필터가 우선
  const mixed = parseHomeCommand('구인구직 도배', NOW);
  assert.equal(mixed.action, 'filter_jobs');
  assert.equal(mixed.process, '도배');
});

test('규칙 — 복잡한 자연어는 null (AI 로 넘긴다)', () => {
  for (const text of ['', '   ', '안녕 반가워', '어제 견적 다시 보내줘', '내일 일정 알려줘', '현장 사진 정리 어떻게 해?']) {
    assert.equal(parseHomeCommand(text, NOW), null, `"${text}"`);
  }
});

test('parsePayAmount — 만원/원 표기', () => {
  assert.equal(parsePayAmount('도배 25만원 공고'), 250000);
  assert.equal(parsePayAmount('일당 32만'), 320000);
  assert.equal(parsePayAmount('250,000원'), 250000);
  assert.equal(parsePayAmount('180000'), 180000);
  assert.equal(parsePayAmount('3명'), null);
  assert.equal(parsePayAmount('날짜는 12월 30일'), null);
});

test('resolveDongNames — 구·별칭 → 동네 이름', () => {
  assert.deepEqual(resolveDongNames('송파'), ['잠실동', '가락동']);
  assert.deepEqual(resolveDongNames('송파구'), ['잠실동', '가락동']);
  assert.deepEqual(resolveDongNames('잠실'), ['잠실동']);
  assert.deepEqual(resolveDongNames('잠실동'), ['잠실동']);
  assert.deepEqual(resolveDongNames('강남'), ['삼성동', '대치동', '압구정동', '역삼동']);
  assert.deepEqual(resolveDongNames('성수'), ['성수동']);
  assert.deepEqual(resolveDongNames('화곡'), ['화곡동']);
  assert.deepEqual(resolveDongNames(''), []);
  assert.deepEqual(resolveDongNames(undefined), []);
});

test('normalizeAiHomeIntent — AI 응답 방어 (허용값만 남긴다)', () => {
  const f = normalizeAiHomeIntent({ action: 'filter_jobs', dong: '송파', process: '목공', role: '기공', urgent: true, dateFilter: '내일', query: '아파트' }, '원문');
  assert.deepEqual(f, { action: 'filter_jobs', dong: '송파', process: '목공', role: '기공', urgent: true, dateFilter: '내일', query: '아파트' });

  // 허용되지 않은 공정·역할·날짜는 버린다
  const bad = normalizeAiHomeIntent({ action: 'filter_jobs', process: '용접', role: '대장', dateFilter: '다음달', dong: '강남' }, '원문');
  assert.deepEqual(bad, { action: 'filter_jobs', dong: '강남' });

  // 빈 필터는 원문 글자 검색으로 폴백
  assert.deepEqual(normalizeAiHomeIntent({ action: 'filter_jobs' }, '아파트'), { action: 'search', query: '아파트' });

  assert.equal(normalizeAiHomeIntent({ action: 'bogus' }, 'x'), null);
  assert.equal(normalizeAiHomeIntent(null, 'x'), null);
  assert.equal(normalizeAiHomeIntent({ action: 'open_tool', toolId: 'teleport' }, 'x'), null);
  assert.deepEqual(normalizeAiHomeIntent({ action: 'open_tool', toolId: 'scan' }, 'x'), { action: 'open_tool', toolId: 'scan' });

  assert.deepEqual(normalizeAiHomeIntent({ action: 'open_tab', tab: 'jobs' }, 'x'), { action: 'open_tab', tab: 'jobs' });
  assert.equal(normalizeAiHomeIntent({ action: 'open_tab', tab: 'admin' }, 'x'), null);

  assert.deepEqual(normalizeAiHomeIntent({ action: 'answer', reply: '  안녕하세요!  ' }, 'x'), { action: 'answer', reply: '안녕하세요!' });
  assert.equal(normalizeAiHomeIntent({ action: 'answer', reply: '' }, 'x'), null);

  const draft = normalizeAiHomeIntent({ action: 'draft_job', draftTitle: '내일 목공 구인', draftPay: 250000, draftDate: '2026-12-29', process: '목공', role: '기공', dong: '송파', urgent: false }, 'x');
  assert.equal(draft.action, 'draft_job');
  assert.equal(draft.draftPay, 250000);
  assert.equal(draft.draftDate, '2026-12-29');
  assert.equal(draft.process, '목공');
  assert.equal(draft.urgent, undefined);

  // 이상한 금액·날짜는 버린다
  const weird = normalizeAiHomeIntent({ action: 'draft_job', draftPay: 999999999, draftDate: '언젠가', process: '없는공정' }, 'x');
  assert.equal(weird.action, 'draft_job');
  assert.equal(weird.draftPay, undefined);
  assert.equal(weird.draftDate, undefined);
  assert.equal(weird.process, undefined);

  assert.deepEqual(normalizeAiHomeIntent({ action: 'search', query: '아파트' }, 'x'), { action: 'search', query: '아파트' });
  assert.deepEqual(normalizeAiHomeIntent({ action: 'search' }, '원래 글'), { action: 'search', query: '원래 글' });

  // 서버 응답(ok·model·latencyMs 포함)도 그대로 정규화된다
  const server = normalizeAiHomeIntent({ ok: true, action: 'open_tool', toolId: 'level', model: 'gemini-3.5-flash-lite', latencyMs: 620 }, 'x');
  assert.deepEqual(server, { action: 'open_tool', toolId: 'level' });
});

test('normalizeDraftDate — 모레·다음 주·ISO', () => {
  assert.equal(normalizeDraftDate('모레'), '2일 후');
  assert.equal(normalizeDraftDate('다음 주'), '1주일 후');
  assert.equal(normalizeDraftDate('2026-1-5'), '2026-01-05');
  assert.equal(normalizeDraftDate('내일'), '내일');
  assert.equal(normalizeDraftDate('언젠가'), undefined);
  assert.equal(normalizeDraftDate(undefined), undefined);
});

test('describeHomeIntent — 제안 카드 문구', () => {
  const filter = describeHomeIntent({ action: 'filter_jobs', dong: '송파', process: '도배', urgent: true });
  assert.equal(filter.title, '송파 · 도배 · 급구 구인 보기');
  assert.equal(filter.cta, '구인구직에서 보기');

  const draft = describeHomeIntent({ action: 'draft_job', process: '목공', draftDate: '내일' });
  assert.equal(draft.title, '목공 공고 초안 열기');
  assert.match(draft.detail, /내일 · 목공/);
  assert.equal(draft.cta, '공고 초안 열기');

  const tool = describeHomeIntent({ action: 'open_tool', toolId: 'scan' });
  assert.equal(tool.title, '3D 스캔 열기');
  assert.equal(tool.cta, '바로 열기');

  const tab = describeHomeIntent({ action: 'open_tab', tab: 'community' });
  assert.equal(tab.title, '커뮤니티 열기');

  const answer = describeHomeIntent({ action: 'answer', reply: '라임에서 도와드릴 수 있는 건…' });
  assert.equal(answer.detail, '라임에서 도와드릴 수 있는 건…');
  assert.equal(answer.cta, '');
});

test('toJobFilter · jobMatchesIntent — 로컬 매칭', () => {
  const intent = { action: 'filter_jobs', dong: '송파', process: '도배', urgent: true };
  const filter = toJobFilter(intent);
  assert.deepEqual(filter.dongs, ['잠실동', '가락동']);
  assert.equal(filter.urgent, true);

  const base = { title: '송파 아파트 도배', site: '잠실 리센츠', dong: '잠실동', process: '도배', role: '기공', urgent: true, contractor: '수공간', startInDays: 0 };
  assert.equal(jobMatchesIntent(base, intent), true);
  assert.equal(jobMatchesIntent({ ...base, urgent: false }, intent), false);
  assert.equal(jobMatchesIntent({ ...base, process: '목공' }, intent), false);
  assert.equal(jobMatchesIntent({ ...base, dong: '역삼동' }, intent), false);
  assert.equal(jobMatchesIntent(base, { action: 'filter_jobs', dong: '송파', process: '도배', role: '기공' }), true);
  assert.equal(jobMatchesIntent(base, { action: 'filter_jobs', dong: '송파', dateFilter: '내일' }), false);
  assert.equal(jobMatchesIntent(base, { action: 'filter_jobs', dateFilter: '오늘' }), true);
  assert.equal(jobMatchesIntent(base, { action: 'filter_jobs', query: '도배' }), true);
  assert.equal(jobMatchesIntent(base, { action: 'filter_jobs', query: '목공' }), false);
  // filter_jobs 가 아닌 의도는 매칭하지 않는다
  assert.equal(jobMatchesIntent(base, { action: 'search', query: '도배' }), false);
});

test('draftDateToStartDays · formatDraftStartText', () => {
  assert.equal(draftDateToStartDays('오늘', NOW), 0);
  assert.equal(draftDateToStartDays('내일', NOW), 1);
  assert.equal(draftDateToStartDays('2일 후', NOW), 2);
  assert.equal(draftDateToStartDays('3일 후', NOW), 3);
  assert.equal(draftDateToStartDays('1주일 후', NOW), 7);
  assert.equal(draftDateToStartDays('2026-12-30', NOW), 2);
  assert.equal(draftDateToStartDays('2026-12-27', NOW), null, '지난 날짜');
  assert.equal(draftDateToStartDays('언젠가', NOW), null);
  assert.equal(draftDateToStartDays('', NOW), null);
  assert.equal(formatDraftStartText(5, NOW), '1/2');
  assert.equal(formatDraftStartText(2, NOW), '12/30');
});

test('readRegisterPrefill — 공고 초안 파라미터 → 등록 화면 초기값', () => {
  const p = readRegisterPrefill({ process: '목공', role: '기공,조공', title: '내일 목공 작업자 모집', pay: '250000', date: '내일', dong: '송파', urgent: '1' }, NOW);
  assert.equal(p.process, '목공');
  assert.deepEqual(p.roles, ['기공', '조공']);
  assert.equal(p.title, '내일 목공 작업자 모집');
  assert.equal(p.payAmount, 250000);
  assert.equal(p.startDays, 1);
  assert.equal(p.dongName, '잠실동');
  assert.equal(p.urgent, true);

  // 잘못된 값은 버리고, 배열 파라미터(첫 값)도 받는다
  const bad = readRegisterPrefill({ process: ['없는공정'], role: '대장,기공', pay: '500', date: '2027-01-05', dong: '강동' }, NOW);
  assert.equal(bad.process, undefined);
  assert.deepEqual(bad.roles, ['기공']);
  assert.equal(bad.payAmount, undefined);
  assert.equal(bad.startCustom, true);
  assert.equal(bad.startText, '1/5');
  assert.equal(bad.dongName, '천호동');
  assert.equal(bad.urgent, undefined);

  assert.deepEqual(readRegisterPrefill({}, NOW), {});
});

test('toJobDraft — 초안 의도 → 등록 파라미터 값', () => {
  const d = toJobDraft({ action: 'draft_job', draftTitle: '목공 구인', process: '목공', role: '기공', draftPay: 300000, draftDate: '내일', dong: '송파', urgent: true });
  assert.deepEqual(d, { title: '목공 구인', process: '목공', role: '기공', pay: 300000, date: '내일', dong: '송파', urgent: true });
});
