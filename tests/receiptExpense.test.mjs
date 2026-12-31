// 실행: node --experimental-strip-types --test tests/receiptExpense.test.mjs   (Node 22.11)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EXPENSE_KINDS,
  draftToForm,
  emptyReceiptDraft,
  findReceiptDate,
  findReceiptItems,
  findReceiptTime,
  findReceiptTotal,
  findReceiptVendor,
  findWonTokens,
  formToLedgerPayload,
  formatWon,
  normalizeYmd,
  parseReceiptText,
  parseWonInput,
  validateReceiptForm,
} from '../src/domain/receiptExpense.ts';

const NOW = new Date(2026, 11, 31, 9, 0).getTime();

const RECEIPT_A = `갓성한양철
사업자등록번호 123-45-67890
TEL 02-1234-5678
서울 송파구 잠실동 123
2026-12-30 14:32
영수증

타일 600x600    30,000    2    60,000
줄눈 시멘트      8,000    3    24,000
합  계                           84,000
결제금액 84,000원
신용카드 84,000`;

const RECEIPT_B = `CU 잠실점
2026.12.31 09:05
삼각김밥 1,500
바나나우유 1,800
합계 3,300원`;

const RECEIPT_C = `대성목재
2026년 12월 29일 오후 2:05
합판 12T 18,000 5 90,000
목재 본드 6,500 2 13,000`;

test('금액 토큰 — 원·콤마·₩ 금액만, 날짜·시각·사업자번호·치수는 뺀다', () => {
  assert.deepEqual(findWonTokens('4,500원').map((t) => t.value), [4500]);
  assert.deepEqual(findWonTokens('₩ 12,500').map((t) => t.value), [12500]);
  assert.deepEqual(findWonTokens('사업자등록번호 123-45-67890').map((t) => t.value), []);
  assert.deepEqual(findWonTokens('TEL 02-1234-5678').map((t) => t.value), []);
  assert.deepEqual(findWonTokens('2026-12-30 14:32').map((t) => t.value), []);
  assert.deepEqual(findWonTokens('타일 600x600 30,000 2 60,000').map((t) => t.value), [30000, 2, 60000]);
  assert.deepEqual(findWonTokens('합판 12T 18,000').map((t) => t.value), [18000]);
  assert.equal(findWonTokens('4,500원')[0].hasWon, true);
  assert.equal(findWonTokens('30,000')[0].hasWon, false);
});

test('금액 입력 — "30,000원"·"₩ 12,500" → 숫자, 0·음수·이상한 글은 null', () => {
  assert.equal(parseWonInput('30,000원'), 30000);
  assert.equal(parseWonInput('₩ 12,500'), 12500);
  assert.equal(parseWonInput(' 84000 '), 84000);
  assert.equal(parseWonInput('0'), null);
  assert.equal(parseWonInput('-5'), null);
  assert.equal(parseWonInput('삼만원'), null);
  assert.equal(parseWonInput(''), null);
  assert.equal(formatWon(84000), '84,000원');
});

test('날짜 — 2026-12-30 · 2026.12.31 · 2026년 12월 29일 · 20261231 · 12/31(올해)', () => {
  assert.equal(findReceiptDate(RECEIPT_A, NOW), '2026-12-30');
  assert.equal(findReceiptDate(RECEIPT_B, NOW), '2026-12-31');
  assert.equal(findReceiptDate(RECEIPT_C, NOW), '2026-12-29');
  assert.equal(findReceiptDate('20261225 13:00', NOW), '2026-12-25');
  assert.equal(findReceiptDate('영수증 12/28', NOW), '2026-12-28');
  assert.equal(findReceiptDate('2026-02-31', NOW), null); // 없는 날짜
  assert.equal(findReceiptDate('금액 30,000원', NOW), null);
  assert.equal(findReceiptTime('2026-12-30 14:32'), '14:32');
  assert.equal(findReceiptTime('오후 2:05'), '14:05');
  assert.equal(findReceiptTime('오전 12:10'), '00:10');
  assert.equal(findReceiptTime('금액 30,000원'), null);
});

test('상호 — 라벨이 있으면 그 값, 없으면 앞쪽 글자 줄(머리말·번호·금액 줄 제외)', () => {
  assert.equal(findReceiptVendor(RECEIPT_A.split('\n')), '갓성한양철');
  assert.equal(findReceiptVendor(RECEIPT_B.split('\n')), 'CU 잠실점');
  assert.equal(findReceiptVendor(['영수증', '사업자번호 123-45-67890', '상호 : 행복철물', '합계 10,000원']), '행복철물');
  assert.equal(findReceiptVendor(['가맹점명: 잠실타일상회']), '잠실타일상회');
  assert.equal(findReceiptVendor(['영수증', 'TEL 02-1234-5678', '2026-12-31', '123-45-67890']), null);
});

test('합계 — 합계·결제금액 줄의 금액(여러 개면 가장 큰 값), 없으면 가장 큰 금액', () => {
  assert.equal(findReceiptTotal(RECEIPT_A), 84000);
  assert.equal(findReceiptTotal(RECEIPT_B), 3300);
  assert.equal(findReceiptTotal(RECEIPT_C), 90000); // 합계 줄 없음 → 가장 큰 금액
  assert.equal(findReceiptTotal('금액 항목\n월세 500,000\n관리비 80,000'), 500000);
  assert.equal(findReceiptTotal('글자만 있어요'), null);
  assert.equal(findReceiptTotal('받을 금액\n12,300원'), 12300);
});

test('품목 — 이름 + 금액, 합계·결제·카드·사업자 줄은 뺀다', () => {
  assert.deepEqual(findReceiptItems(RECEIPT_A.split('\n')), [
    { name: '타일 600x600', amount: 60000 },
    { name: '줄눈 시멘트', amount: 24000 },
  ]);
  assert.deepEqual(findReceiptItems(RECEIPT_B.split('\n')), [
    { name: '삼각김밥', amount: 1500 },
    { name: '바나나우유', amount: 1800 },
  ]);
  assert.deepEqual(findReceiptItems(RECEIPT_C.split('\n')), [
    { name: '합판 12T', amount: 90000 },
    { name: '목재 본드', amount: 13000 },
  ]);
  assert.deepEqual(findReceiptItems(['2 아메리카노 4,500 2 9,000']), [{ name: '아메리카노', amount: 9000 }]);
  assert.deepEqual(findReceiptItems(['합계 84,000', '신용카드 84,000']), []);
});

test('영수증 초안 — 날짜·시각·상호·합계·품목', () => {
  const d = parseReceiptText(RECEIPT_A, NOW);
  assert.equal(d.date, '2026-12-30');
  assert.equal(d.time, '14:32');
  assert.equal(d.vendor, '갓성한양철');
  assert.equal(d.total, 84000);
  assert.equal(d.items.length, 2);
  assert.equal(d.raw, RECEIPT_A);
});

test('초안 → 폼 — 날짜·이름·금액·메모(품목 합) 채움, OCR 없으면 빈 초안(오늘 날짜)', () => {
  const form = draftToForm(parseReceiptText(RECEIPT_A, NOW), NOW);
  assert.equal(form.date, '2026-12-30');
  assert.equal(form.vendor, '갓성한양철');
  assert.equal(form.title, '갓성한양철');
  assert.equal(form.amountText, '84000');
  assert.equal(form.kind, 'material_cost');
  assert.ok(form.memo.includes('타일 600x600 60,000원'));
  assert.ok(form.memo.includes('줄눈 시멘트 24,000원'));

  const empty = draftToForm(emptyReceiptDraft(NOW), NOW);
  assert.equal(empty.date, '2026-12-31');
  assert.equal(empty.title, '영수증 지출');
  assert.equal(empty.amountText, '');
  assert.equal(EXPENSE_KINDS.length, 3);
});

test('폼 검증·원장 등록 값 — 현장·이름·금액·날짜·종류', () => {
  const form = draftToForm(parseReceiptText(RECEIPT_A, NOW), NOW);
  assert.deepEqual(validateReceiptForm(form, 'site1'), []);
  assert.ok(validateReceiptForm(form, null).some((e) => e.includes('현장')));
  assert.ok(validateReceiptForm({ ...form, amountText: '' }, 'site1').some((e) => e.includes('금액')));
  assert.ok(validateReceiptForm({ ...form, title: '   ' }, 'site1').some((e) => e.includes('이름')));
  assert.ok(validateReceiptForm({ ...form, date: '2026/12/30' }, 'site1').some((e) => e.includes('날짜')));

  const payload = formToLedgerPayload(form);
  assert.equal(payload.kind, 'material_cost');
  assert.equal(payload.title, '갓성한양철');
  assert.equal(payload.amount, 84000);
  assert.equal(payload.work_date, '2026-12-30');
  assert.ok(payload.memo.includes('타일 600x600'));

  assert.equal(formToLedgerPayload({ ...form, amountText: 'abc' }), null);
  assert.equal(normalizeYmd('2026-12-30'), '2026-12-30');
  assert.equal(normalizeYmd('2026-2-3'), '2026-02-03');
  assert.equal(normalizeYmd('2026-02-31'), null);
  assert.equal(normalizeYmd('오늘'), null);
});
