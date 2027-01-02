// 실행: node --experimental-strip-types --test tests/shopClaims.test.mjs
// 자재 편집샵 주문 취소 · 반품/교환 요청(src/domain/shopClaims.ts) · 주소 검색 메시지(src/domain/shopPostcode.ts)
// + 「내 주문」 시트의 시트 안 화면 전환 연결 (2027-01-02)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  SHOP_CLAIM_CANCEL_BLOCKED_TEXT,
  SHOP_CLAIM_KIND_LABEL,
  SHOP_CLAIM_LIMITS,
  SHOP_CLAIM_REASONS,
  SHOP_CLAIM_STATUS_LABEL,
  claimDetailCounter,
  initialClaimPhone,
  parseShopClaim,
  shopCancelPayload,
  shopCancelResultOk,
  shopClaimErrorText,
  shopClaimFromResponse,
  shopClaimHint,
  shopClaimInProgress,
  shopClaimKindLabel,
  shopClaimLine,
  shopClaimPayload,
  shopClaimStatusLabel,
  shopOrderActionFor,
  shopOrderActionLabel,
  validateShopCancelForm,
  validateShopClaimForm,
} from '../src/domain/shopClaims.ts';
import {
  SHOP_POSTCODE_PAGE_URL,
  isShopPostcodeErrorMessage,
  parseShopPostcodeMessage,
  shopPostcodeLine,
  shopPostcodeSubText,
} from '../src/domain/shopPostcode.ts';
import { parseShopOrders, shopOrderFromApi, upsertShopOrder } from '../src/domain/shopOrders.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

const claimRow = { kind: 'return', status: 'requested', reason: '단순 변심', createdAt: 1798819275574, updatedAt: 0 };

test('상수 — 종류 · 상태 · 사유 목록 (서버 SHOP_CLAIM_* 와 같다)', () => {
  assert.deepEqual({ ...SHOP_CLAIM_KIND_LABEL }, { cancel: '취소 요청', return: '반품 요청', exchange: '교환 요청' });
  assert.deepEqual({ ...SHOP_CLAIM_STATUS_LABEL }, { requested: '접수됨', approved: '승인됨', rejected: '거절됨', completed: '처리 완료' });
  assert.deepEqual([...SHOP_CLAIM_REASONS], ['단순 변심', '옵션·수량 변경', '배송 지연', '상품 파손·하자', '오배송', '기타']);
  assert.equal(SHOP_CLAIM_LIMITS.detailMax, 500);
  assert.ok(SHOP_CLAIM_CANCEL_BLOCKED_TEXT.includes('입금 확인·발주 이후에는 취소 요청 또는 반품/교환'));
  assert.equal(shopClaimKindLabel('exchange'), '교환 요청');
  assert.equal(shopClaimKindLabel('nope'), '');
  assert.equal(shopClaimStatusLabel('approved'), '승인됨');
  assert.equal(shopClaimStatusLabel('nope'), '');
});

test('parseShopClaim — 형식이 틀리면 null · 요약을 앱 표시용으로', () => {
  assert.equal(parseShopClaim(null), null);
  assert.equal(parseShopClaim({ kind: 'nope', status: 'requested' }), null);
  assert.equal(parseShopClaim({ kind: 'cancel', status: 'nope' }), null);
  const c = parseShopClaim(claimRow);
  assert.deepEqual(c, { kind: 'return', status: 'requested', reason: '단순 변심', createdAt: 1798819275574, updatedAt: 0 });
  assert.equal(parseShopClaim({ kind: 'cancel', status: 'completed', reason: '  기타 ' }).reason, '기타');
});

test('주문 상태별 액션 — 입금 전 주문 취소 · paid/ordered 취소 요청 · completed 반품·교환', () => {
  for (const st of ['requested', 'confirmed', 'awaiting_payment']) assert.equal(shopOrderActionFor(st), 'cancel', st);
  assert.equal(shopOrderActionFor('paid'), 'request_cancel');
  assert.equal(shopOrderActionFor('ordered'), 'request_cancel');
  assert.equal(shopOrderActionFor('completed'), 'return_exchange');
  assert.equal(shopOrderActionFor('cancelled'), null);
  assert.equal(shopOrderActionFor('weird'), null);
  assert.equal(shopOrderActionLabel('cancel'), '주문 취소');
  assert.equal(shopOrderActionLabel('request_cancel'), '취소 요청');
  assert.equal(shopOrderActionLabel('return_exchange'), '반품·교환 요청');
  assert.equal(shopOrderActionLabel(null), '');
});

test('진행 중 표시 — 반품 요청 접수됨 · 취소 요청 승인됨 · 교환 요청 거절됨', () => {
  assert.equal(shopClaimLine(parseShopClaim(claimRow)), '반품 요청 접수됨');
  assert.equal(shopClaimLine(parseShopClaim({ ...claimRow, kind: 'cancel', status: 'approved' })), '취소 요청 승인됨');
  assert.equal(shopClaimLine(parseShopClaim({ ...claimRow, kind: 'exchange', status: 'rejected' })), '교환 요청 거절됨');
  assert.equal(shopClaimLine(parseShopClaim({ ...claimRow, status: 'completed' })), '반품 요청 처리 완료');
  assert.equal(shopClaimLine(null), '');
  assert.equal(shopClaimInProgress(parseShopClaim(claimRow)), true);
  assert.equal(shopClaimInProgress(parseShopClaim({ ...claimRow, status: 'approved' })), true);
  assert.equal(shopClaimInProgress(parseShopClaim({ ...claimRow, status: 'rejected' })), false);
  assert.equal(shopClaimInProgress(null), false);
  assert.ok(shopClaimHint(parseShopClaim(claimRow)).includes('확인 후'));
  assert.ok(shopClaimHint(parseShopClaim({ ...claimRow, status: 'rejected' })).includes('다시 요청'));
  assert.equal(shopClaimHint(null), '');
});

test('validateShopCancelForm — 휴대폰 전체 또는 뒷자리 4자리 · 사유 선택', () => {
  assert.equal(validateShopCancelForm({ phone: '010-9497-8540' }).ok, true);
  const last4 = validateShopCancelForm({ phone: '8540', reason: '단순 변심' });
  assert.equal(last4.ok, true);
  assert.equal(last4.value.phone, '8540');
  assert.equal(last4.value.reason, '단순 변심');
  assert.ok(validateShopCancelForm({ phone: '' }).errors.phone);
  assert.ok(validateShopCancelForm({ phone: '12' }).errors.phone);
  assert.ok(validateShopCancelForm({ phone: '123456' }).errors.phone, '4자리도 전체 번호도 아닌 값');
  assert.ok(validateShopCancelForm({ phone: '8540', reason: 'x'.repeat(41) }).errors.reason);
  const plus82 = validateShopCancelForm({ phone: '+82 10-9497-8540' });
  assert.equal(plus82.ok, true);
  assert.equal(plus82.value.phone, '01094978540');
});

test('validateShopClaimForm — 종류 · 사유(목록 필수) · 상세 500자 · 휴대폰', () => {
  const base = { kind: 'return', reason: '단순 변심', detail: '포장 그대로예요', phone: '01094978540' };
  assert.equal(validateShopClaimForm(base).ok, true);
  assert.ok(validateShopClaimForm({ ...base, kind: 'refund' }).errors.kind);
  assert.ok(validateShopClaimForm({ ...base, reason: '' }).errors.reason);
  assert.ok(validateShopClaimForm({ ...base, reason: '그냥요' }).errors.reason);
  assert.ok(validateShopClaimForm({ ...base, detail: 'x'.repeat(501) }).errors.detail);
  assert.equal(validateShopClaimForm({ ...base, detail: 'x'.repeat(500) }).ok, true);
  assert.ok(validateShopClaimForm({ ...base, phone: '' }).errors.phone);
  assert.ok(validateShopClaimForm({ ...base, phone: 'abc' }).errors.phone);
  assert.equal(validateShopClaimForm({ ...base, kind: 'exchange', phone: '8540' }).ok, true);
  assert.equal(validateShopClaimForm({ ...base, kind: 'cancel' }).ok, true);
  assert.equal(validateShopClaimForm(null).ok, false);
});

test('보내는 본문 · 응답 확인 · 오류 문구', () => {
  assert.deepEqual(shopCancelPayload({ phone: '010-9497-8540', reason: ' 단순 변심 ' }), { phone: '01094978540', reason: '단순 변심' });
  assert.deepEqual(shopClaimPayload({ kind: 'exchange', reason: '배송 지연', detail: ' 빨리요 ', phone: '+82 10-9497-8540' }), {
    kind: 'exchange', reason: '배송 지연', detail: '빨리요', phone: '01094978540',
  });
  assert.equal(shopCancelResultOk({ ok: true, order: { status: 'cancelled' } }), true);
  assert.equal(shopCancelResultOk({ ok: true, order: { status: 'paid' } }), false);
  assert.equal(shopCancelResultOk(null), false);
  assert.deepEqual(shopClaimFromResponse({ ok: true, claim: claimRow }), parseShopClaim(claimRow));
  assert.equal(shopClaimFromResponse({ ok: true, claim: { kind: 'bad' } }), null);
  assert.equal(shopClaimFromResponse({ ok: false }), null);
  assert.ok(shopClaimErrorText(403, 'phone_mismatch').includes('휴대폰 번호가 주문 정보와 달라요'));
  assert.equal(shopClaimErrorText(409, 'cancel_not_allowed'), SHOP_CLAIM_CANCEL_BLOCKED_TEXT);
  assert.equal(shopClaimErrorText(409, 'already_cancelled'), '이미 취소된 주문이에요.');
  assert.ok(shopClaimErrorText(409, 'claim_pending', '이미 같은 요청을 접수했어요. 처리 결과를 기다려 주세요.').includes('이미 같은 요청'));
  assert.ok(shopClaimErrorText(409, 'direct_cancel_available').includes('주문 취소'));
  assert.ok(shopClaimErrorText(404, 'not_found').includes('찾을 수 없어요'));
  assert.ok(shopClaimErrorText(0, 'network_error', '서버에 연결할 수 없어요.').includes('연결'));
  assert.ok(shopClaimErrorText(500, 'x').includes('다시 시도'));
});

test('휴대폰 기본값 · 글자 수 · 주문 기록의 phone/claim 보존', () => {
  assert.equal(initialClaimPhone('01094978540', '01011112222'), '01094978540');
  assert.equal(initialClaimPhone('', '01011112222'), '01011112222');
  assert.equal(initialClaimPhone(undefined, undefined), '');
  assert.equal(claimDetailCounter(''), '0 / 500');
  assert.equal(claimDetailCounter('가나다'), '3 / 500');
  assert.equal(claimDetailCounter('x'.repeat(600)), '500 / 500');

  // GET /api/shop/orders?orderNo= 응답 — claim 요약 · 휴대폰 없음
  const rec = shopOrderFromApi({
    orderNo: 'LM-20270102-W95Y', createdAt: 1000, status: 'completed', statusLabel: '완료',
    itemCount: 1, lineCount: 1, subtotalKrw: 24000, items: [{ name: '손잡이', qty: 1 }], claim: claimRow,
  });
  assert.equal(rec.claim.status, 'requested');
  assert.equal('phone' in rec, false, '서버 응답에는 휴대폰이 없다');
  // 기기에만 있는 휴대폰 번호는 서버 응답으로 새로 고쳐도 지킨다
  const stored = { ...rec, phone: '01094978540' };
  const refreshed = upsertShopOrder([stored], { ...rec, claim: parseShopClaim({ ...claimRow, status: 'approved' }) });
  assert.equal(refreshed[0].phone, '01094978540');
  assert.equal(refreshed[0].claim.status, 'approved');
  // 저장된 목록에서 phone·claim 이 그대로 읽힌다
  const parsed = parseShopOrders(JSON.stringify([stored]));
  assert.equal(parsed[0].phone, '01094978540');
  assert.equal(parsed[0].claim.kind, 'return');
});

test('주소 검색 메시지 — WebView JSON 문자열 · iframe 객체 모두 같은 결과로', () => {
  const payload = { type: 'shop-postcode', postcode: '04634', address: '서울시 중랑구 용마산로 670', jibunAddress: '서울시 중랑구 면목동 1', buildingName: '라임빌딩' };
  const fromWebView = parseShopPostcodeMessage(JSON.stringify(payload));
  assert.deepEqual(fromWebView, { postcode: '04634', address: '서울시 중랑구 용마산로 670', jibunAddress: '서울시 중랑구 면목동 1', buildingName: '라임빌딩' });
  const fromIframe = parseShopPostcodeMessage({ ...payload, type: 'laim-shop-postcode' });
  assert.deepEqual(fromIframe, fromWebView);
  assert.equal(parseShopPostcodeMessage(JSON.stringify({ ...payload, type: 'other' })), null);
  assert.equal(parseShopPostcodeMessage({ ...payload, address: '' }), null);
  assert.equal(parseShopPostcodeMessage('not json'), null);
  assert.equal(parseShopPostcodeMessage(null), null);
  assert.equal(isShopPostcodeErrorMessage(JSON.stringify({ type: 'shop-postcode-error', message: 'load_failed' })), true);
  assert.equal(isShopPostcodeErrorMessage({ type: 'laim-shop-postcode-error' }), true);
  assert.equal(isShopPostcodeErrorMessage(JSON.stringify(payload)), false);
  assert.equal(shopPostcodeLine(fromWebView), '[04634] 서울시 중랑구 용마산로 670');
  assert.equal(shopPostcodeSubText(fromWebView), '지번 서울시 중랑구 면목동 1 · 라임빌딩');
  assert.equal(shopPostcodeSubText({ postcode: '04634', address: '서울시', jibunAddress: '서울시', buildingName: '' }), '');
  assert.ok(SHOP_POSTCODE_PAGE_URL.startsWith('https://laim.co.kr/shop/postcode/'));
});

test('소스 — 「내 주문」 시트에 취소·반품/교환 화면이 한 시트 안 화면 전환으로 들어 있다 (새 Modal 없음)', () => {
  const sheet = read('src/components/ShopOrdersSheet.tsx');
  for (const s of [
    'BottomSheet',
    'apiCancelShopOrder',
    'apiCreateShopClaim',
    'validateShopCancelForm',
    'validateShopClaimForm',
    'shopOrderActionFor',
    'shopOrderActionLabel',
    'shopClaimLine',
    'shopClaimInProgress',
    "view === 'cancel'",
    "view === 'claim'",
    "view === 'done'",
    'shop-order-action',
    'shop-cancel-view',
    'shop-claim-view',
    'shop-claim-done',
    'shop-order-claim-line',
    '주문 취소하기',
    '요청 접수',
    '반품·교환 요청',
    '취소 요청',
    '주문 취소',
    '본인 확인',
  ]) {
    assert.ok(sheet.includes(s), `ShopOrdersSheet: ${s}`);
  }
  const sheetCode = sheet.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!sheetCode.includes('Modal'), '시트 안에서만 화면을 바꾼다 — 새 Modal 을 띄우지 않는다');
  const client = read('src/api/client.ts');
  assert.ok(client.includes('/cancel`'));
  assert.ok(client.includes('/claims`'));
  assert.ok(client.includes('apiCancelShopOrder'));
  assert.ok(client.includes('apiCreateShopClaim'));
});
