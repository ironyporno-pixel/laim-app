// 실행: node --experimental-strip-types --test tests/schedules.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EMPTY_SCHEDULE_FORM,
  SCHEDULE_PRESET_COUNT,
  SCHEDULE_PRESET_TOTAL_DAYS,
  SCHEDULE_PROCESSES,
  SCHEDULE_PROCESS_TEMPLATE,
  SCHEDULE_STATUSES,
  WEEKDAY_LABELS,
  addDaysYmd,
  buildMonthCalendar,
  buildPresetPreview,
  filterSchedulesByMonth,
  formatScheduleRange,
  formatYmdWithWeekday,
  kstTodayMonth,
  monthKeyOf,
  monthTitle,
  nextScheduleStatus,
  normalizeMyCalendarDays,
  normalizeProcessCode,
  normalizeScheduleStatus,
  parseMonthKey,
  presetEndYmd,
  scheduleDayCounts,
  scheduleFormFromSchedule,
  scheduleOccursOn,
  scheduleStatusCounts,
  scheduleStatusLabel,
  schedulesOnDate,
  shiftMonthKey,
  validateScheduleForm,
} from '../src/domain/schedules.ts';

const TODAY = '2026-12-29';

test('공정 21종 — 순서·개수·기본 일수 (서버와 같은 목록)', () => {
  assert.equal(SCHEDULE_PROCESS_TEMPLATE.length, 21);
  assert.equal(SCHEDULE_PRESET_COUNT, 21);
  assert.equal(new Set(SCHEDULE_PROCESSES).size, 21);
  assert.equal(SCHEDULE_PROCESSES[0], '보양');
  assert.equal(SCHEDULE_PROCESSES[1], '철거');
  assert.equal(SCHEDULE_PROCESSES[20], '청소');
  assert.deepEqual(SCHEDULE_PROCESSES.slice(-3), ['에어컨', '양중', '청소']);
  assert.equal(SCHEDULE_PRESET_TOTAL_DAYS, 30);
  // 설계·디자인·기타는 시공 공정 21종에서 빠져 있다
  assert.equal(SCHEDULE_PROCESSES.includes('설계'), false);
  assert.equal(SCHEDULE_PROCESSES.includes('디자인'), false);
  assert.equal(SCHEDULE_PROCESSES.includes('기타'), false);
});

test('일정 상태 — 할 일 → 진행 중 → 완료 → 할 일', () => {
  assert.deepEqual([...SCHEDULE_STATUSES], ['todo', 'doing', 'done']);
  assert.equal(scheduleStatusLabel('todo'), '할 일');
  assert.equal(scheduleStatusLabel('doing'), '진행 중');
  assert.equal(scheduleStatusLabel('done'), '완료');
  assert.equal(normalizeScheduleStatus('???'), 'todo');
  assert.equal(nextScheduleStatus('todo'), 'doing');
  assert.equal(nextScheduleStatus('doing'), 'done');
  assert.equal(nextScheduleStatus('done'), 'todo');
  assert.equal(nextScheduleStatus('nope'), 'doing');
  const counts = scheduleStatusCounts([{ status: 'todo' }, { status: 'doing' }, { status: 'done' }, { status: 'done' }, {}]);
  assert.deepEqual(counts, { todo: 2, doing: 1, done: 2 });
});

test('공정 코드 정리 — 21종만 통과', () => {
  assert.equal(normalizeProcessCode('목공'), '목공');
  assert.equal(normalizeProcessCode(''), null);
  assert.equal(normalizeProcessCode(null), null);
  assert.equal(normalizeProcessCode('없는공정'), null);
});

test('달 이동 · 월 이름', () => {
  assert.deepEqual(parseMonthKey('2026-12'), { year: 2026, month: 12 });
  assert.equal(parseMonthKey('2026-13'), null);
  assert.equal(parseMonthKey('2026-1'), null);
  assert.equal(monthKeyOf(2027, 1), '2027-01');
  assert.equal(shiftMonthKey('2026-12', 1), '2027-01');
  assert.equal(shiftMonthKey('2027-01', -1), '2026-12');
  assert.equal(shiftMonthKey('2026-12', -12), '2025-12');
  assert.equal(shiftMonthKey('2026-12', 0), '2026-12');
  assert.equal(shiftMonthKey('bad', 1), 'bad');
  assert.equal(monthTitle('2026-12'), '2026년 12월');
  assert.equal(monthTitle('2027-01'), '2027년 1월');
  assert.equal(kstTodayMonth(Date.UTC(2026, 11, 29, 3, 0, 0)), '2026-12');
  assert.equal(kstTodayMonth(Date.UTC(2026, 11, 31, 15, 0, 0)), '2027-01');
});

test('월 달력 — 2026년 12월 (일요일 시작 · 5주 · 31일 · 오늘 강조)', () => {
  const cal = buildMonthCalendar('2026-12', TODAY);
  assert.equal(cal.daysInMonth, 31);
  assert.equal(cal.weeks.length, 5);
  assert.ok(cal.weeks.every((w) => w.length === 7));
  // 2026-12-01 은 화요일 — 첫 칸은 앞 달 일요일 11-29
  assert.equal(cal.weeks[0][0].ymd, '2026-11-29');
  assert.equal(cal.weeks[0][0].inMonth, false);
  assert.equal(cal.weeks[0][2].ymd, '2026-12-01');
  assert.equal(cal.weeks[0][2].inMonth, true);
  assert.equal(cal.weeks[0][2].weekday, 2);
  // 마지막 칸은 다음 달 첫 토요일 2027-01-02
  assert.equal(cal.weeks[4][6].ymd, '2027-01-02');
  assert.equal(cal.weeks[4][6].inMonth, false);
  const inMonthCells = cal.weeks.flat().filter((c) => c.inMonth);
  assert.equal(inMonthCells.length, 31);
  const todayCell = cal.weeks.flat().find((c) => c.isToday);
  assert.equal(todayCell.ymd, '2026-12-29');
  assert.equal(todayCell.weekday, 2);
  assert.equal(cal.weeks.flat().filter((c) => c.isToday).length, 1);
  assert.deepEqual([...WEEKDAY_LABELS], ['일', '월', '화', '수', '목', '금', '토']);
});

test('월 달력 — 2027년 2월 (월요일 시작 → 앞 달 일요일부터 5주)', () => {
  const cal = buildMonthCalendar('2027-02', '2027-02-10');
  assert.equal(cal.daysInMonth, 28);
  assert.equal(cal.weeks.length, 5);
  assert.equal(cal.weeks[0][0].ymd, '2027-01-31');
  assert.equal(cal.weeks[0][1].ymd, '2027-02-01');
  assert.equal(cal.weeks[0][1].inMonth, true);
  assert.equal(cal.weeks[4][0].ymd, '2027-02-28');
  assert.equal(cal.weeks[4][0].inMonth, true);
  assert.equal(cal.weeks.flat().filter((c) => c.isToday)[0].ymd, '2027-02-10');
});

test('일정 ↔ 날짜 — 하루 일정 · 여러 날 일정', () => {
  const single = { work_date: '2026-12-29', end_date: '' };
  const multi = { work_date: '2026-12-30', end_date: '2027-01-01' };
  assert.equal(scheduleOccursOn(single, '2026-12-29'), true);
  assert.equal(scheduleOccursOn(single, '2026-12-30'), false);
  assert.equal(scheduleOccursOn(multi, '2026-12-30'), true);
  assert.equal(scheduleOccursOn(multi, '2026-12-31'), true);
  assert.equal(scheduleOccursOn(multi, '2027-01-01'), true);
  assert.equal(scheduleOccursOn(multi, '2027-01-02'), false);
  assert.equal(scheduleOccursOn(multi, '2026-12-29'), false);
  const list = [single, multi];
  assert.equal(schedulesOnDate(list, '2026-12-31').length, 1);
  assert.equal(schedulesOnDate(list, '2026-12-29').length, 1);
  assert.equal(schedulesOnDate(list, '2027-01-05').length, 0);
  // 달 경계를 넘는 일정은 양쪽 달에 걸친다
  assert.equal(filterSchedulesByMonth(list, '2026-12').length, 2);
  assert.equal(filterSchedulesByMonth(list, '2027-01').length, 1);
  assert.equal(filterSchedulesByMonth(list, '2027-02').length, 0);
});

test('달력 칸별 일정 개수 — 날짜 점 표시용 (기간 내 모든 날에 잡힌다)', () => {
  const list = [
    { work_date: '2026-12-29', end_date: '' },
    { work_date: '2026-12-30', end_date: '2027-01-01' },
    { work_date: '2027-01-05', end_date: '' },
  ];
  const counts = scheduleDayCounts(list, '2026-12');
  assert.equal(counts['2026-12-29'], 1);
  assert.equal(counts['2026-12-30'], 1);
  assert.equal(counts['2026-12-31'], 1);
  assert.equal(counts['2026-12-28'], undefined);
  assert.equal(counts['2027-01-05'], undefined);
  assert.equal(Object.keys(counts).length, 3);
  const jan = scheduleDayCounts(list, '2027-01');
  assert.equal(jan['2027-01-01'], 1);
  assert.equal(jan['2027-01-05'], 1);
  assert.equal(jan['2027-01-02'], undefined);
});

test('날짜 표기 · 더하기', () => {
  assert.equal(formatScheduleRange({ work_date: '2026-12-29', end_date: '' }), '12.29');
  assert.equal(formatScheduleRange({ work_date: '2026-12-29', end_date: '2026-12-29' }), '12.29');
  assert.equal(formatScheduleRange({ work_date: '2026-12-29', end_date: '2026-12-31' }), '12.29 ~ 12.31');
  assert.equal(formatScheduleRange({ work_date: '', end_date: '' }), '날짜 미정');
  assert.equal(formatYmdWithWeekday('2026-12-29'), '2026-12-29 (화)');
  assert.equal(formatYmdWithWeekday('2027-01-01'), '2027-01-01 (금)');
  assert.equal(addDaysYmd('2026-12-29', 3), '2027-01-01');
  assert.equal(addDaysYmd('2027-01-01', -1), '2026-12-31');
});

test('공정 21종 기본 일정 미리보기 — 시작일부터 순서대로 (서버 auto21 과 같은 계산)', () => {
  const preview = buildPresetPreview('2027-01-04');
  assert.equal(preview.length, 21);
  assert.deepEqual(preview[0], { process_code: '보양', title: '보양', work_date: '2027-01-04', end_date: '' });
  assert.deepEqual(preview[1], { process_code: '철거', title: '철거', work_date: '2027-01-05', end_date: '2027-01-06' });
  assert.deepEqual(preview[2], { process_code: '폐기물', title: '폐기물', work_date: '2027-01-07', end_date: '' });
  assert.equal(preview[20].process_code, '청소');
  assert.equal(preview[20].work_date, '2027-02-02');
  assert.equal(presetEndYmd('2027-01-04'), '2027-02-02');
  // 날짜가 차례로 이어진다 (겹침·빈 날 없음)
  for (let i = 1; i < preview.length; i += 1) {
    const prev = preview[i - 1];
    const prevEnd = prev.end_date || prev.work_date;
    assert.equal(addDaysYmd(prevEnd, 1), preview[i].work_date);
  }
});

test('일정 폼 검증 — 제목·날짜·기간·글자수', () => {
  const ok = validateScheduleForm(
    { ...EMPTY_SCHEDULE_FORM, title: '철거 시작', processCode: '철거', workDate: '2026-12-29', endDate: '2026-12-30', assigneeName: '김목수', memo: '현관 보양' },
    TODAY,
  );
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.payload, {
    title: '철거 시작',
    process_code: '철거',
    work_date: '2026-12-29',
    end_date: '2026-12-30',
    assignee_name: '김목수',
    memo: '현관 보양',
    status: 'todo',
  });
  // 제목 없이 공정만 → 제목 = 공정 이름
  const onlyProc = validateScheduleForm({ ...EMPTY_SCHEDULE_FORM, processCode: '목공', workDate: '12.30' }, TODAY);
  assert.equal(onlyProc.ok, true);
  assert.equal(onlyProc.payload.title, '목공');
  assert.equal(onlyProc.payload.work_date, '2026-12-30');
  // 제목도 공정도 없음
  assert.equal(validateScheduleForm({ ...EMPTY_SCHEDULE_FORM, workDate: '2026-12-29' }, TODAY).ok, false);
  // 날짜 없음 · 형식 틀림
  assert.equal(validateScheduleForm({ ...EMPTY_SCHEDULE_FORM, title: 'x' }, TODAY).ok, false);
  assert.equal(validateScheduleForm({ ...EMPTY_SCHEDULE_FORM, title: 'x', workDate: '2026.99.99' }, TODAY).ok, false);
  // 종료일 < 시작일
  const rev = validateScheduleForm({ ...EMPTY_SCHEDULE_FORM, title: 'x', workDate: '2026-12-30', endDate: '2026-12-29' }, TODAY);
  assert.equal(rev.ok, false);
  assert.match(rev.error, /종료일/);
  // 제목 60자 초과 · 담당자 30자 초과 · 메모 500자 초과
  assert.equal(validateScheduleForm({ ...EMPTY_SCHEDULE_FORM, title: '가'.repeat(61), workDate: '2026-12-29' }, TODAY).ok, false);
  assert.equal(validateScheduleForm({ ...EMPTY_SCHEDULE_FORM, title: 'x', workDate: '2026-12-29', assigneeName: '가'.repeat(31) }, TODAY).ok, false);
  assert.equal(validateScheduleForm({ ...EMPTY_SCHEDULE_FORM, title: 'x', workDate: '2026-12-29', memo: '가'.repeat(501) }, TODAY).ok, false);
  // 모르는 공정 코드는 null 로
  const badProc = validateScheduleForm({ ...EMPTY_SCHEDULE_FORM, title: 'x', processCode: '우주', workDate: '2026-12-29' }, TODAY);
  assert.equal(badProc.ok, true);
  assert.equal(badProc.payload.process_code, null);
});

test('일정 → 폼 되돌리기', () => {
  const form = scheduleFormFromSchedule({
    id: 'a', site_id: 's', title: '타일', process_code: '타일', work_date: '2027-01-10', end_date: '2027-01-11',
    assignee_name: '이타일', memo: '욕실', status: 'doing', created_by: 'u', created_at: 1, updated_at: 2,
  });
  assert.equal(form.processCode, '타일');
  assert.equal(form.status, 'doing');
  assert.equal(form.endDate, '2027-01-11');
  assert.equal(form.assigneeName, '이타일');
});

test('내 달력 응답 — days 가 있으면 그대로, 없으면 schedules 로 다시 묶는다', () => {
  const item = { id: 'x', site_id: 's', site_name: '충인동', role: 'owner', work_date: '2026-12-29' };
  const days = normalizeMyCalendarDays({ days: { '2026-12-29': [item] }, schedules: [] });
  assert.equal(days['2026-12-29'].length, 1);
  const fallback = normalizeMyCalendarDays({ schedules: [item, { ...item, id: 'y' }] });
  assert.equal(fallback['2026-12-29'].length, 2);
  assert.deepEqual(normalizeMyCalendarDays(null), {});
});
