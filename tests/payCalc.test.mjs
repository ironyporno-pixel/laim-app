// 실행: node --experimental-strip-types --test tests/payCalc.test.mjs   (Node 22.11)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PAY_DEFAULT_STATE,
  PAY_GONGSU_OPTIONS,
  PAY_MAX_ENTRIES,
  PAY_STORAGE_KEY,
  addPayEntry,
  entryLabor,
  formatGongsu,
  formatPayDate,
  formatPayDateWithRelative,
  makePayEntryId,
  parsePayState,
  payDateFromKey,
  payDateKey,
  payDateRelative,
  removePayEntry,
  serializePayState,
  shiftPayDate,
  sortPayEntries,
  summarizePay,
  todayPayDateKey,
} from '../src/domain/payCalc.ts';

const base = { rate: 320000, people: 1, meal: 0, taxMode: 'none' };

test('품 칩 — 0.5 · 1 · 1.5 · 2 · 2.5 · 3품', () => {
  assert.deepEqual([...PAY_GONGSU_OPTIONS], [0.5, 1, 1.5, 2, 2.5, 3]);
});

test('기록이 없으면 총 품 0, 노무비 0원', () => {
  const res = summarizePay(base, []);
  assert.equal(res.totalGongsu, 0);
  assert.equal(res.dayCount, 0);
  assert.equal(res.entryCount, 0);
  assert.equal(res.labor, 0);
  assert.equal(res.total, 0);
  assert.equal(res.label, '최종 지급 금액');
  assert.equal(res.taxText, '0원');
});

test('날짜별 품 합산 — 어떤 날은 1품, 어떤 날은 1.5품 → 날마다 더해 총 품·총 노무비', () => {
  const entries = [
    { id: 'a', date: '2026-12-26', gongsu: 1 },
    { id: 'b', date: '2026-12-25', gongsu: 1.5 },
    { id: 'c', date: '2026-12-26', gongsu: 0.5 },
  ];
  const res = summarizePay(base, entries);
  assert.equal(res.totalGongsu, 3);
  assert.equal(res.dayCount, 2);
  assert.equal(res.entryCount, 3);
  assert.deepEqual(
    res.byDate.map((d) => ({ date: d.date, gongsu: d.gongsu, labor: d.labor, count: d.count })),
    [
      { date: '2026-12-25', gongsu: 1.5, labor: 480000, count: 1 },
      { date: '2026-12-26', gongsu: 1.5, labor: 480000, count: 2 },
    ],
  );
  // 320,000 × 3품 × 1명 = 960,000
  assert.equal(res.labor, 960000);
  assert.equal(res.total, 960000);
});

test('인원 반영 — 일당 × 품 × 인원, 날마다 계산', () => {
  const entries = [
    { id: 'a', date: '2026-12-26', gongsu: 1 },
    { id: 'b', date: '2026-12-26', gongsu: 0.5 },
  ];
  const res = summarizePay({ ...base, rate: 250000, people: 2 }, entries);
  assert.equal(res.totalGongsu, 1.5);
  assert.equal(res.byDate.length, 1);
  assert.equal(res.byDate[0].labor, 250000 * 1.5 * 2); // 750,000
  assert.equal(res.labor, 750000);
});

test('소수 품 합계가 부동소수 오차 없이 정리된다', () => {
  const entries = [
    { id: 'a', date: '2026-12-26', gongsu: 0.5 },
    { id: 'b', date: '2026-12-26', gongsu: 0.5 },
    { id: 'c', date: '2026-12-26', gongsu: 1 },
  ];
  const res = summarizePay(base, entries);
  assert.equal(res.totalGongsu, 2);
  assert.equal(res.labor, 640000);
});

test('정산 방식 3가지 — 식대/경비 더하고 그대로 · 3.3% 공제 · VAT +10%', () => {
  const inputs = { ...base, meal: 20000 };
  const entries = [
    { id: 'a', date: '2026-12-26', gongsu: 1 },
    { id: 'b', date: '2026-12-26', gongsu: 0.5 },
  ];
  // 노무비 480,000 + 식대 20,000 = 500,000

  const none = summarizePay({ ...inputs, taxMode: 'none' }, entries);
  assert.equal(none.labor, 480000);
  assert.equal(none.meal, 20000);
  assert.equal(none.tax, 0);
  assert.equal(none.total, 500000);
  assert.equal(none.taxText, '0원');

  // 공제는 노무비 기준: 480,000 × 3.3% = 15,840
  const t33 = summarizePay({ ...inputs, taxMode: '33' }, entries);
  assert.equal(t33.tax, 15840);
  assert.equal(t33.total, 500000 - 15840);
  assert.equal(t33.label, '실수령액 (3.3% 공제)');
  assert.equal(t33.taxText, '-15,840원');
  assert.equal(t33.taxNote, '소득세 3% + 지방세 0.3%');

  // VAT 는 노무비 + 식대 기준: 500,000 × 10% = 50,000
  const vat = summarizePay({ ...inputs, taxMode: 'vat' }, entries);
  assert.equal(vat.tax, 50000);
  assert.equal(vat.total, 550000);
  assert.equal(vat.label, '청구 금액 (VAT 포함)');
  assert.equal(vat.taxText, '+50,000원');
  assert.equal(vat.taxNote, '부가가치세 10%');
});

test('깨진 날짜·0 이하 품 줄은 합산에서 빠진다', () => {
  const entries = [
    { id: 'a', date: '2026-12-26', gongsu: 1 },
    { id: 'b', date: '2026-02-31', gongsu: 2 },
    { id: 'c', date: '2026-12-26', gongsu: 0 },
    { id: 'd', date: '2026-12-26', gongsu: -1 },
    { id: 'e', date: '아무날', gongsu: 1 },
  ];
  const res = summarizePay(base, entries);
  assert.equal(res.totalGongsu, 1);
  assert.equal(res.entryCount, 1);
  assert.equal(res.dayCount, 1);
  assert.equal(res.labor, 320000);
});

test('한 줄 추가 — 같은 날짜에 여러 줄 허용, 잘못된 값은 무시', () => {
  let list = [];
  list = addPayEntry(list, '2026-12-26', 1, 'a');
  list = addPayEntry(list, '2026-12-26', 0.5, 'b');
  list = addPayEntry(list, '2026-12-25', 1.5, 'c');
  assert.equal(list.length, 3);
  assert.deepEqual(list.map((e) => e.id), ['a', 'b', 'c']);
  assert.equal(addPayEntry(list, '2026-02-31', 1, 'x'), list);
  assert.equal(addPayEntry(list, '2026-12-26', 0, 'x'), list);
  assert.equal(addPayEntry(list, '2026-12-26', -0.5, 'x'), list);
  assert.equal(addPayEntry(list, '2026-12-26', Number.NaN, 'x'), list);
});

test('줄 삭제 — id 로 그 줄만 빠진다', () => {
  const list = [
    { id: 'a', date: '2026-12-26', gongsu: 1 },
    { id: 'b', date: '2026-12-26', gongsu: 0.5 },
    { id: 'c', date: '2026-12-25', gongsu: 1.5 },
  ];
  const next = removePayEntry(list, 'b');
  assert.deepEqual(next, [list[0], list[2]]);
  assert.equal(removePayEntry(list, '없는id').length, 3);
});

test('표시 순서 — 날짜 오름차순, 같은 날짜는 넣은 순서 유지', () => {
  const list = [
    { id: 'a', date: '2026-12-26', gongsu: 1 },
    { id: 'b', date: '2026-12-24', gongsu: 1.5 },
    { id: 'c', date: '2026-12-26', gongsu: 0.5 },
    { id: 'd', date: '2026-12-25', gongsu: 2 },
  ];
  assert.deepEqual(sortPayEntries(list).map((e) => e.id), ['b', 'd', 'a', 'c']);
  // 원본은 유지
  assert.equal(list[0].id, 'a');
});

test('한 줄 노무비 = 일당 × 품 × 인원 (반올림)', () => {
  assert.equal(entryLabor(320000, 1, 1.5), 480000);
  assert.equal(entryLabor(250000, 2, 0.5), 250000);
  assert.equal(entryLabor(333333, 1, 0.5), 166667); // 166,666.5 → 반올림
  assert.equal(entryLabor(320000, 0, 1), 320000); // 인원은 최소 1명
});

test('날짜 키 — 로컬 날짜, 이동, 역변환, 존재하지 않는 날짜', () => {
  assert.equal(payDateKey(new Date(2026, 11, 26)), '2026-12-26');
  assert.equal(todayPayDateKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  assert.equal(shiftPayDate('2026-12-26', -1), '2026-12-25');
  assert.equal(shiftPayDate('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftPayDate('2026-03-01', -1), '2026-02-28');
  assert.equal(shiftPayDate('2024-02-28', 1), '2024-02-29'); // 윤년
  assert.ok(payDateFromKey('2026-12-26'));
  assert.equal(payDateFromKey('2026-02-31'), null);
  assert.equal(payDateFromKey('2026-13-01'), null);
  assert.equal(payDateFromKey('12/26'), null);
});

test('날짜 표시 — 12/26 (토) · 오늘 / 어제', () => {
  assert.equal(formatPayDate('2026-12-26'), '12/26 (토)');
  assert.equal(formatPayDate('2026-12-25'), '12/25 (금)');
  assert.equal(formatPayDate('없는날'), '없는날');
  assert.equal(payDateRelative('2026-12-26', '2026-12-26'), '오늘');
  assert.equal(payDateRelative('2026-12-25', '2026-12-26'), '어제');
  assert.equal(payDateRelative('2026-12-24', '2026-12-26'), null);
  assert.equal(payDateRelative('2027-01-01', '2026-12-31'), null);
  assert.equal(formatPayDateWithRelative('2026-12-26', '2026-12-26'), '12/26 (토) · 오늘');
  assert.equal(formatPayDateWithRelative('2026-12-25', '2026-12-26'), '12/25 (금) · 어제');
  assert.equal(formatPayDateWithRelative('2026-12-23', '2026-12-26'), '12/23 (수)');
});

test('품 표시 — 1 → "1", 1.5 → "1.5"', () => {
  assert.equal(formatGongsu(1), '1');
  assert.equal(formatGongsu(1.5), '1.5');
  assert.equal(formatGongsu(0.5), '0.5');
  assert.equal(formatGongsu(2.5), '2.5');
});

test('줄 id — 같은 순간에도 순번까지 다르면 겹치지 않는다', () => {
  const a = makePayEntryId(1766733000000, 0);
  const b = makePayEntryId(1766733000000, 1);
  const c = makePayEntryId(1766733000001, 0);
  assert.equal(new Set([a, b, c]).size, 3);
});

test('저장 왕복 — 입력값과 날짜별 품 줄이 그대로 돌아온다', () => {
  const state = {
    rate: '280000',
    people: '2',
    meal: '15000',
    taxMode: '33',
    entries: [
      { id: 'p1', date: '2026-12-26', gongsu: 1 },
      { id: 'p2', date: '2026-12-26', gongsu: 0.5 },
      { id: 'p3', date: '2026-12-25', gongsu: 1.5 },
    ],
  };
  const raw = serializePayState(state);
  assert.deepEqual(parsePayState(raw), state);
  assert.equal(PAY_STORAGE_KEY, 'laim:tool-pay:v1');
});

test('저장 해석 — 없거나 깨진 값이면 null (기본값으로 시작)', () => {
  assert.equal(parsePayState(null), null);
  assert.equal(parsePayState(undefined), null);
  assert.equal(parsePayState(''), null);
  assert.equal(parsePayState('{깨진 json'), null);
  assert.equal(parsePayState('[]'), null);
  assert.equal(parsePayState('"text"'), null);
});

test('저장 해석 — 이상한 줄·값은 걸러내고 안전한 기본값으로 채운다', () => {
  const raw = JSON.stringify({
    v: 1,
    rate: '320000<script>',
    people: '2',
    meal: 'abc',
    taxMode: '이상함',
    entries: [
      { id: 'good', date: '2026-12-26', gongsu: '1.5' },
      { id: 'baddate', date: '2026-02-31', gongsu: 1 },
      { id: 'zerog', date: '2026-12-25', gongsu: 0 },
      { id: 'hugeg', date: '2026-12-25', gongsu: 99 },
      { date: '2026-12-24', gongsu: 0.5 }, // id 없음 → 새 id
      null,
      '문자열',
      { id: 'good', date: '2026-12-23', gongsu: 2 }, // id 겹침 → 새 id
    ],
  });
  const parsed = parsePayState(raw);
  assert.ok(parsed);
  assert.equal(parsed.rate, PAY_DEFAULT_STATE.rate); // 깨진 입력은 기본값
  assert.equal(parsed.people, '2');
  assert.equal(parsed.meal, PAY_DEFAULT_STATE.meal);
  assert.equal(parsed.taxMode, 'none');
  assert.equal(parsed.entries.length, 3);
  assert.deepEqual(parsed.entries[0], { id: 'good', date: '2026-12-26', gongsu: 1.5 });
  assert.equal(parsed.entries[1].date, '2026-12-24');
  assert.equal(parsed.entries[1].gongsu, 0.5);
  assert.ok(parsed.entries[1].id.length > 0);
  assert.equal(parsed.entries[2].date, '2026-12-23');
  assert.notEqual(parsed.entries[2].id, 'good');
  assert.equal(new Set(parsed.entries.map((e) => e.id)).size, 3);
});

test('저장 해석 — 줄 수 상한(200줄)을 넘으면 자른다', () => {
  const entries = Array.from({ length: PAY_MAX_ENTRIES + 50 }, (_, i) => ({
    id: `e${i}`,
    date: '2026-12-26',
    gongsu: 1,
  }));
  const parsed = parsePayState(JSON.stringify({ rate: '320000', people: '1', meal: '0', taxMode: 'none', entries }));
  assert.equal(parsed.entries.length, PAY_MAX_ENTRIES);
});
