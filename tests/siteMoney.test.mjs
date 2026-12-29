// 실행: node --experimental-strip-types --test tests/siteMoney.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EMPTY_LEDGER_FORM,
  EMPTY_MATERIAL_FORM,
  INVITE_ROLES,
  LEDGER_KINDS,
  LEDGER_KIND_LABELS,
  MATERIAL_STATUSES,
  canManageInvites,
  canManageMoney,
  canSeeMaterials,
  canToggleMaterialStatus,
  commaNumber,
  formatWon,
  formatWonShort,
  groupWalletEntriesByDate,
  inviteCodeError,
  inviteExpiryLabel,
  inviteRoleLabel,
  inviteUsageLabel,
  isMaterialReceived,
  isValidInviteCode,
  ledgerFormFromEntry,
  ledgerKindIsExpense,
  ledgerKindLabel,
  materialAmount,
  materialArrivalWarning,
  materialFormFromMaterial,
  materialStatusLabel,
  materialsTotal,
  nextMaterialStatus,
  normalizeInviteCodeInput,
  normalizeLedgerKind,
  normalizeMaterialStatus,
  parseQuoteAmountInput,
  validateLedgerForm,
  validateMaterialForm,
  walletSummaryTiles,
} from '../src/domain/siteMoney.ts';

const TODAY = '2026-12-29';

test('금액 표기 — 쉼표 · 원 · 만원 요약', () => {
  assert.equal(commaNumber(1234567), '1,234,567');
  assert.equal(commaNumber(9800000), '9,800,000');
  assert.equal(commaNumber(500), '500');
  assert.equal(commaNumber(-12000), '-12,000');
  assert.equal(commaNumber(0), '0');
  assert.equal(formatWon(9800000), '9,800,000원');
  assert.equal(formatWon(0), '0원');
  assert.equal(formatWonShort(9800000), '980만원');
  assert.equal(formatWonShort(650000), '65만원');
  assert.equal(formatWonShort(15000), '1.5만원');
  assert.equal(formatWonShort(9000), '9,000원');
  assert.equal(formatWonShort(0), '0원');
});

test('자재 상태 · 금액', () => {
  assert.deepEqual([...MATERIAL_STATUSES], ['ordered', 'received']);
  assert.equal(materialStatusLabel('ordered'), '발주중');
  assert.equal(materialStatusLabel('received'), '입고완료');
  assert.equal(normalizeMaterialStatus('???'), 'ordered');
  assert.equal(nextMaterialStatus('ordered'), 'received');
  assert.equal(nextMaterialStatus('received'), 'ordered');
  assert.equal(isMaterialReceived({ status: 'received' }), true);
  assert.equal(isMaterialReceived({ status: 'ordered' }), false);
  assert.equal(materialAmount(25000, 20), 500000);
  assert.equal(materialAmount(100000, 1.5), 150000);
  assert.equal(materialsTotal([{ amount: 500000 }, { amount: 150000 }, {}]), 650000);
});

test('돈 원장 종류 — 이름 · 지출 여부', () => {
  assert.deepEqual([...LEDGER_KINDS], ['income_quote', 'labor_pay', 'material_cost', 'client_payment', 'other_expense']);
  assert.equal(ledgerKindLabel('labor_pay'), '인건비 · 일당');
  assert.equal(ledgerKindLabel('client_payment'), '발주자 입금');
  assert.equal(ledgerKindLabel('other_expense'), '기타 지출');
  assert.equal(ledgerKindLabel('???'), '기타 지출');
  assert.equal(normalizeLedgerKind('INCOME_QUOTE'), 'income_quote');
  assert.equal(ledgerKindIsExpense('labor_pay'), true);
  assert.equal(ledgerKindIsExpense('material_cost'), true);
  assert.equal(ledgerKindIsExpense('other_expense'), true);
  assert.equal(ledgerKindIsExpense('client_payment'), false);
  assert.equal(ledgerKindIsExpense('income_quote'), false);
  assert.deepEqual(Object.keys(LEDGER_KIND_LABELS).length, 5);
});

test('자재 폼 검증 — 관리자는 단가·수량·거래처까지', () => {
  const ok = validateMaterialForm(
    { ...EMPTY_MATERIAL_FORM, name: '타일 300×300', unitPrice: '25000', qty: '20', arrivalDate: '1.6', processCode: '타일', vendor: '대한타일', memo: '욕실 2곳' },
    { owner: true, todayYmd: '2027-01-04' },
  );
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.payload, {
    name: '타일 300×300',
    arrival_date: '2027-01-06',
    process_code: '타일',
    status: 'ordered',
    unit_price: 25000,
    qty: 20,
    vendor: '대한타일',
    memo: '욕실 2곳',
  });
  // 금액 = 단가 × 수량
  assert.equal(materialAmount(ok.payload.unit_price, ok.payload.qty), 500000);
  // 빈 단가는 0 · 빈 수량은 1
  const emptyNums = validateMaterialForm({ ...EMPTY_MATERIAL_FORM, name: '실리콘', unitPrice: '', qty: '' }, { owner: true, todayYmd: TODAY });
  assert.equal(emptyNums.ok, true);
  assert.equal(emptyNums.payload.unit_price, 0);
  assert.equal(emptyNums.payload.qty, 1);
  // 이름 없음 · 날짜 틀림 · 수량 0
  assert.equal(validateMaterialForm({ ...EMPTY_MATERIAL_FORM, name: '' }, { owner: true, todayYmd: TODAY }).ok, false);
  assert.equal(validateMaterialForm({ ...EMPTY_MATERIAL_FORM, name: 'x', arrivalDate: '2026.99.99' }, { owner: true, todayYmd: TODAY }).ok, false);
  assert.equal(validateMaterialForm({ ...EMPTY_MATERIAL_FORM, name: 'x', qty: '0' }, { owner: true, todayYmd: TODAY }).ok, false);
  // '25,000원' 처럼 써도 숫자만 읽는다
  const dirty = validateMaterialForm({ ...EMPTY_MATERIAL_FORM, name: 'x', unitPrice: '25,000원', qty: '1.5' }, { owner: true, todayYmd: TODAY });
  assert.equal(dirty.payload.unit_price, 25000);
  assert.equal(dirty.payload.qty, 1.5);
  assert.equal(dirty.payload.memo, '');
});

test('자재 폼 검증 — 작업자는 이름·도착일·공정·상태만 (단가·거래처를 보내지 않는다)', () => {
  const res = validateMaterialForm(
    { ...EMPTY_MATERIAL_FORM, name: '실리콘 10통', unitPrice: '99999', qty: '5', arrivalDate: '2026-12-30', processCode: '타일', status: 'received', vendor: '몰래', memo: '몰래' },
    { owner: false, todayYmd: TODAY },
  );
  assert.equal(res.ok, true);
  assert.deepEqual(res.payload, {
    name: '실리콘 10통',
    arrival_date: '2026-12-30',
    process_code: '타일',
    status: 'received',
  });
  assert.equal('unit_price' in res.payload, false);
  assert.equal('vendor' in res.payload, false);
  assert.equal('memo' in res.payload, false);
});

test('자재 → 폼 되돌리기', () => {
  const form = materialFormFromMaterial({
    id: 'm', site_id: 's', name: '타일', arrival_date: '2027-01-06', process_code: '타일', status: 'received',
    created_at: 1, updated_at: 2, unit_price: 25000, qty: 20, amount: 500000, vendor: '대한타일', memo: '욕실',
  });
  assert.equal(form.unitPrice, '25000');
  assert.equal(form.qty, '20');
  assert.equal(form.status, 'received');
  assert.equal(form.vendor, '대한타일');
});

test('돈 원장 폼 검증', () => {
  const ok = validateLedgerForm(
    { ...EMPTY_LEDGER_FORM, kind: 'labor_pay', title: '목공 일당', amount: '300,000원', workDate: '2026-12-29', paid: false, memo: '이목수' },
    TODAY,
  );
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.payload, {
    kind: 'labor_pay',
    title: '목공 일당',
    amount: 300000,
    work_date: '2026-12-29',
    paid: false,
    memo: '이목수',
    user_id: null,
  });
  // 일당 받을 사람(userId)을 고르면 payload.user_id 에 담긴다 — 그 사람 내 지갑에 쌓인다
  const withUser = validateLedgerForm({ ...EMPTY_LEDGER_FORM, title: '목공 일당', amount: '300000', userId: 'u_worker' }, TODAY);
  assert.equal(withUser.ok, true);
  assert.equal(withUser.payload.user_id, 'u_worker');
  assert.equal(validateLedgerForm({ ...EMPTY_LEDGER_FORM, title: 'x', amount: '1', userId: '  ' }, TODAY).payload.user_id, null);
  // 날짜 비워도 된다
  const noDate = validateLedgerForm({ ...EMPTY_LEDGER_FORM, title: '견적', amount: '9800000' }, TODAY);
  assert.equal(noDate.ok, true);
  assert.equal(noDate.payload.work_date, '');
  // 내용 없음 · 금액 없음 · 날짜 틀림 · 60자 초과
  assert.equal(validateLedgerForm({ ...EMPTY_LEDGER_FORM, title: '', amount: '1000' }, TODAY).ok, false);
  assert.equal(validateLedgerForm({ ...EMPTY_LEDGER_FORM, title: 'x', amount: '' }, TODAY).ok, false);
  assert.equal(validateLedgerForm({ ...EMPTY_LEDGER_FORM, title: 'x', amount: '1000', workDate: '2026/13/40' }, TODAY).ok, false);
  assert.equal(validateLedgerForm({ ...EMPTY_LEDGER_FORM, title: '가'.repeat(61), amount: '1000' }, TODAY).ok, false);
  assert.equal(validateLedgerForm({ ...EMPTY_LEDGER_FORM, title: 'x', amount: '1000', memo: '가'.repeat(301) }, TODAY).ok, false);
  // 원장 → 폼
  const form = ledgerFormFromEntry({
    id: 'e', site_id: 's', user_id: null, user_name: '', kind: 'client_payment', title: '계약금', amount: 3000000,
    work_date: '2026-12-28', schedule_id: null, paid: true, memo: '', created_by: 'u', created_at: 1, updated_at: 2,
  });
  assert.equal(form.amount, '3000000');
  assert.equal(form.kind, 'client_payment');
  assert.equal(form.paid, true);
  assert.equal(form.userId, null);
  assert.equal(ledgerFormFromEntry({ id: 'e2', kind: 'labor_pay', title: '일당', amount: 1, work_date: '', paid: false, memo: '', user_id: 'u_w' }).userId, 'u_w');
});

test('견적 금액 입력 — 빈 값은 null(지움)', () => {
  assert.deepEqual(parseQuoteAmountInput(''), { ok: true, value: null, error: null });
  assert.deepEqual(parseQuoteAmountInput('9,800,000'), { ok: true, value: 9800000, error: null });
  assert.deepEqual(parseQuoteAmountInput(' 0 '), { ok: true, value: 0, error: null });
});

test('자재 도착일 ↔ 공정 시작일 경고', () => {
  const schedules = [
    { process_code: '타일', work_date: '2027-01-10', end_date: '2027-01-11' },
    { process_code: '타일', work_date: '2027-01-08', end_date: '' },
    { process_code: '목공', work_date: '2027-01-05', end_date: '2027-01-07' },
  ];
  // 타일 가장 빠른 시작일 1/8 보다 도착일 1/9 가 늦다 → 경고
  const late = materialArrivalWarning({ arrival_date: '2027-01-09', process_code: '타일' }, schedules);
  assert.equal(late.late, true);
  assert.equal(late.processStart, '2027-01-08');
  assert.match(late.message, /타일/);
  // 도착일이 같거나 빠르면 경고 없음
  assert.equal(materialArrivalWarning({ arrival_date: '2027-01-08', process_code: '타일' }, schedules).late, false);
  assert.equal(materialArrivalWarning({ arrival_date: '2027-01-06', process_code: '타일' }, schedules).late, false);
  // 공정이 비었거나 · 도착일이 없거나 · 일정이 없으면 경고 없음
  assert.equal(materialArrivalWarning({ arrival_date: '2027-01-09', process_code: null }, schedules).late, false);
  assert.equal(materialArrivalWarning({ arrival_date: '', process_code: '타일' }, schedules).late, false);
  assert.equal(materialArrivalWarning({ arrival_date: '2027-01-09', process_code: '도배' }, schedules).late, false);
  assert.equal(materialArrivalWarning({ arrival_date: '2027-01-09', process_code: '타일' }, []).late, false);
});

test('내 지갑 월별 합계 칸 — 실제 데이터가 있는 항목만 강조', () => {
  const zero = walletSummaryTiles({});
  assert.equal(zero.length, 4);
  assert.ok(zero.every((t) => t.active === false));
  assert.deepEqual(zero.map((t) => t.label), ['받을 돈', '나갈 돈', '내 일당', '낼 돈']);

  const owner = walletSummaryTiles({ receivable: 9800000, collected: 3000000, payable: 950000 });
  assert.equal(owner.find((t) => t.key === 'receivable').active, true);
  assert.equal(owner.find((t) => t.key === 'payable').active, true);
  assert.equal(owner.find((t) => t.key === 'my_labor').active, false);
  assert.equal(owner.find((t) => t.key === 'client').active, false);
  assert.match(owner.find((t) => t.key === 'receivable').hint, /받은 돈/);

  const worker = walletSummaryTiles({ my_labor_total: 300000, my_labor_paid: 100000, my_labor_unpaid: 200000 });
  assert.equal(worker.find((t) => t.key === 'my_labor').active, true);
  assert.equal(worker.find((t) => t.key === 'receivable').active, false);
  assert.match(worker.find((t) => t.key === 'my_labor').hint, /입금/);

  const client = walletSummaryTiles({ client_paid: 3000000, client_due: 500000 });
  assert.equal(client.find((t) => t.key === 'client').active, true);
  assert.equal(client.find((t) => t.key === 'client').amount, 500000);
  assert.match(client.find((t) => t.key === 'client').hint, /입금한 돈/);
});

test('지갑 내역 날짜별 묶기 — 날짜 없는 내역은 맨 뒤', () => {
  const grouped = groupWalletEntriesByDate([
    { id: 'a', work_date: '2026-12-28' },
    { id: 'b', work_date: '' },
    { id: 'c', work_date: '2026-12-29' },
    { id: 'd', work_date: '2026-12-29' },
  ]);
  assert.deepEqual(grouped.map((g) => g.ymd), ['2026-12-29', '2026-12-28', '']);
  assert.equal(grouped[0].items.length, 2);
});

test('초대 코드 — 입력 정리 · 검증 · 표시', () => {
  assert.deepEqual([...INVITE_ROLES], ['worker', 'client']);
  assert.equal(normalizeInviteCodeInput('ab cd-ef12'), 'ABCDEF12');
  assert.equal(normalizeInviteCodeInput('  k7m2 p9qx '), 'K7M2P9QX');
  assert.equal(isValidInviteCode('abcd1234'), true);
  assert.equal(isValidInviteCode('ABC'), false);
  assert.equal(isValidInviteCode('ABCDEF123'), false);
  assert.equal(isValidInviteCode('ABC$1234'), false);
  assert.equal(inviteCodeError(''), '초대 코드를 입력해 주세요.');
  assert.equal(inviteCodeError('ab'), '초대 코드는 6~8자리 영문 대문자와 숫자예요.');
  assert.equal(inviteCodeError('ab12-cd34'), null);
  assert.equal(inviteRoleLabel('worker'), '작업자');
  assert.equal(inviteRoleLabel('client'), '발주자');
  assert.equal(inviteRoleLabel('???'), '작업자');
  const now = 1000000;
  assert.equal(inviteExpiryLabel(now + 3 * 86400000 - 1000, now), 'D-3');
  assert.equal(inviteExpiryLabel(now + 12 * 3600000, now), '오늘까지');
  assert.equal(inviteExpiryLabel(now - 1, now), '만료됨');
  assert.equal(inviteUsageLabel({ used_count: 0, max_uses: null, remaining_uses: null }), '0명 사용 · 인원 제한 없음');
  assert.equal(inviteUsageLabel({ used_count: 0, max_uses: 1, remaining_uses: 1 }), '0/1명 사용 · 1명 남음');
  assert.equal(inviteUsageLabel({ used_count: 2, max_uses: 5, remaining_uses: 3 }), '2/5명 사용 · 3명 남음');
});

test('역할별 화면 권한 — 돈·자재·초대', () => {
  assert.equal(canManageMoney('owner'), true);
  assert.equal(canManageMoney('worker'), false);
  assert.equal(canManageMoney('client'), false);
  assert.equal(canSeeMaterials('owner'), true);
  assert.equal(canSeeMaterials('worker'), true);
  assert.equal(canSeeMaterials('client'), false);
  assert.equal(canToggleMaterialStatus('worker'), true);
  assert.equal(canToggleMaterialStatus('client'), false);
  assert.equal(canManageInvites('owner'), true);
  assert.equal(canManageInvites('worker'), false);
  assert.equal(canManageInvites('client'), false);
});
