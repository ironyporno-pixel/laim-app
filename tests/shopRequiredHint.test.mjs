// 실행: node --experimental-strip-types --test tests/shopRequiredHint.test.mjs
// 자재 주문 폼 필수값 안내 · 키보드가 올라올 때 입력칸/주소 검색 WebView (2027-01-02) — 순수 로직 + 소스 검증
//
//  대표님(실기기): 「주문·견적 요청 접수」를 눌렀는데 아무 반응이 없었다
//    → 필수값(이름·휴대폰)이 비면 칸별 빨간 글씨만 세팅되고 버튼 위 요약 상자(formError)는 비어 있었다.
//    → 이제 요약 문구를 버튼 위에 띄우고 첫 오류 칸으로 스크롤한다.
//  대표님: "주소 검색이나 뭐 이런 페이지에서 키보드가 나오면, 키보드 때문에 그 칸이 보이는 게 아니고 올라가 버려."
//    → BottomSheet 의 keyboardWillShow → scrollToEnd 를 없애고, 포커스된 입력칸이 보이게만 스크롤한다.
//    → 주소 검색 WebView 는 키보드 위 남은 본문 높이 안에 들어가게 줄인다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  SHOP_ORDER_FORM_EMPTY,
  SHOP_ORDER_FIELD_LABELS,
  shopOrderErrorSummary,
  validateShopOrderForm,
} from '../src/domain/shopCart.ts';
import {
  SHOP_RECEIPT_EMPTY,
  SHOP_RECEIPT_FIELD_LABELS,
  shopReceiptErrorSummary,
  validateShopReceiptForm,
} from '../src/domain/shopReceipt.ts';
import { POSTCODE_CHROME_HEIGHT, postcodeViewHeight } from '../src/domain/keyboardLayout.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

/** `decl` 이 나온 곳부터 중괄호 짝이 맞는 닫힘까지의 본문 (보이는 주석·문자열은 그대로 둔 단순 스캔) */
function block(src, decl) {
  const i = src.indexOf(decl);
  assert.ok(i >= 0, `선언을 찾지 못했어요: ${decl}`);
  const open = src.indexOf('{', i + decl.length - 1);
  assert.ok(open >= 0, `본문을 찾지 못했어요: ${decl}`);
  let depth = 0;
  for (let k = open; k < src.length; k++) {
    const ch = src[k];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(open + 1, k);
    }
  }
  throw new Error(`닫히지 않은 블록: ${decl}`);
}

test('필수값 요약 — 이름·휴대폰이 비면 버튼 위에 「필수 항목을 입력해 주세요 · 이름, 휴대폰 번호」', () => {
  const checked = validateShopOrderForm(SHOP_ORDER_FORM_EMPTY);
  assert.equal(checked.ok, false);
  assert.equal(shopOrderErrorSummary(checked.errors, SHOP_ORDER_FORM_EMPTY), '필수 항목을 입력해 주세요 · 이름, 휴대폰 번호');
  assert.equal(shopOrderErrorSummary(checked.errors, SHOP_ORDER_FORM_EMPTY).includes('필수'), true);
  // 한 칸만 비면 그 칸만 나열
  assert.equal(
    shopOrderErrorSummary(validateShopOrderForm({ customerName: '강경민', phone: '' }).errors, { customerName: '강경민', phone: '' }),
    '필수 항목을 입력해 주세요 · 휴대폰 번호',
  );
  assert.equal(
    shopOrderErrorSummary(validateShopOrderForm({ customerName: '', phone: '010-9497-8540' }).errors, { customerName: '', phone: '010-9497-8540' }),
    '필수 항목을 입력해 주세요 · 이름',
  );
  // 형식만 틀린 칸(이메일 등)은 「입력한 내용을 확인해 주세요」
  const badEmail = { ...SHOP_ORDER_FORM_EMPTY, customerName: '강경민', phone: '010-9497-8540', email: 'nope' };
  assert.equal(shopOrderErrorSummary(validateShopOrderForm(badEmail).errors, badEmail), '입력한 내용을 확인해 주세요 · 이메일');
  // 잘못된 휴대폰도 필수 칸 이름은 나열한다
  const badPhone = { ...SHOP_ORDER_FORM_EMPTY, customerName: '강경민', phone: '123' };
  const sum = shopOrderErrorSummary(validateShopOrderForm(badPhone).errors, badPhone);
  assert.ok(sum.includes('휴대폰 번호'));
  // 오류 없음 → 빈 문구
  assert.equal(shopOrderErrorSummary({}, SHOP_ORDER_FORM_EMPTY), '');
  assert.equal(shopOrderErrorSummary(null), '');
  // 칸 이름표 — 화면 라벨과 같은 말
  assert.equal(SHOP_ORDER_FIELD_LABELS.customerName, '이름');
  assert.equal(SHOP_ORDER_FIELD_LABELS.phone, '휴대폰 번호');
});

test('증빙 요약 — 기존 문구 유지 + 빠진 항목 나열', () => {
  const tax = validateShopReceiptForm({ ...SHOP_RECEIPT_EMPTY, type: 'tax_invoice' });
  assert.equal(tax.ok, false);
  const s = shopReceiptErrorSummary(tax.errors);
  assert.equal(s, '증빙 신청 내용을 확인해 주세요 · 사업자등록번호, 상호, 발행 이메일');
  const cash = validateShopReceiptForm({ ...SHOP_RECEIPT_EMPTY, type: 'cash_receipt' });
  assert.equal(shopReceiptErrorSummary(cash.errors), '증빙 신청 내용을 확인해 주세요 · 휴대폰 번호·사업자등록번호, 용도');
  // 한 칸만 남으면 그 칸만
  assert.equal(shopReceiptErrorSummary({ bizName: '상호를 입력해 주세요.' }), '증빙 신청 내용을 확인해 주세요 · 상호');
  // 오류 없음 → ''
  assert.equal(shopReceiptErrorSummary({}), '');
  assert.equal(shopReceiptErrorSummary(null), '');
  assert.equal(SHOP_RECEIPT_FIELD_LABELS.bizNo, '사업자등록번호');
});

test('주소 검색 WebView 높이 — 키보드가 올라와 본문이 줄면 그 안에 들어가게 줄인다', () => {
  // 키보드 없음 → 원래 높이 그대로
  assert.equal(postcodeViewHeight({ baseHeight: 511, bodyMaxHeight: null }), 511);
  assert.equal(postcodeViewHeight({ baseHeight: 511 }), 511);
  // iPhone 16 Pro: 시트 상한 445 − 아래 여백 12 − 헤더 87 = 346 → 346 − 112 = 234
  const kb = postcodeViewHeight({ baseHeight: 511, bodyMaxHeight: 346 });
  assert.equal(kb, 346 - POSTCODE_CHROME_HEIGHT);
  assert.ok(kb < 511 && kb >= 180);
  // 작은 화면처럼 아주 좁아도 최소 180 은 남긴다
  assert.equal(postcodeViewHeight({ baseHeight: 511, bodyMaxHeight: 200 }), 180);
  // 본문이 넉넉하면 원래 높이를 넘지 않는다
  assert.equal(postcodeViewHeight({ baseHeight: 400, bodyMaxHeight: 700 }), 400);
  assert.equal(postcodeViewHeight({ baseHeight: 400, bodyMaxHeight: 500 }), 388);
  // chromeHeight 를 바꾸면 그만큼 덜 준다
  assert.equal(postcodeViewHeight({ baseHeight: 511, bodyMaxHeight: 346, chromeHeight: 100 }), 246);
});

test('소스 — 접수 버튼을 누르면 요약 문구를 띄우고 첫 오류 칸으로 스크롤한다', () => {
  const cart = read('src/components/ShopCartSheet.tsx');
  const submit = block(cart, 'const submit = async () => {');
  // 필수값 누락 — 예전에는 setFormError('') 였다
  assert.ok(submit.includes('setFormError(shopOrderErrorSummary(checked.errors, form));'), '필수값 요약 문구 세팅');
  assert.ok(submit.includes("setFormErrorKind('order');"));
  assert.ok(submit.includes("scrollToErrorField(checked.firstError || 'customerName');"), '첫 오류 칸으로 스크롤');
  // 증빙 실패 — 기존 문구 + 빠진 항목
  assert.ok(submit.includes('setFormError(shopReceiptErrorSummary(receiptChecked.errors) || \'증빙 신청 내용을 확인해 주세요.\')'));
  assert.ok(submit.includes("scrollToErrorField('receipt');"));
  // 품절 등 기존 경로는 그대로 setFormError
  assert.ok(submit.includes('품절된 품목이 있어요:'));
  assert.ok(!submit.includes('setFormError(\'\');\n      return;'), '필수값 누락에 빈 문구를 세팅하지 않는다');
  // 칸 위치를 재서 scrollReq(seq) 로 BottomSheet 에 넘긴다
  assert.ok(cart.includes('const measureField = (key: string) => (e: LayoutChangeEvent) => {'));
  for (const key of ['customerName', 'phone', 'email', 'companyName', 'siteAddress', 'memo']) {
    assert.ok(cart.includes(`measureField('${key}')`), `칸 위치 측정: ${key}`);
  }
  assert.ok(cart.includes("onLayout={measureField('receipt')}"));
  assert.ok(cart.includes("setScrollReq({ y: Math.max(0, y - 12), seq: scrollSeqRef.current });"));
  assert.ok(cart.includes('scrollToY={scrollReq}'));
  assert.ok(cart.includes('testID="shop-form-error"'));
  // 칸을 고치기 시작하면 요약도 자연스럽게 지운다
  const setField = block(cart, 'const setField = (key: ShopOrderField, value: string) => {');
  assert.ok(setField.includes('refreshOrderSummary(nextErrors, nextForm);'));
  const refresh = block(cart, 'const refreshOrderSummary = (');
  assert.ok(refresh.includes("if (formErrorKind !== 'order') return;"));
  assert.ok(refresh.includes('if (!summary) setFormErrorKind(\'\');'));
  const receiptField = block(cart, 'const setReceiptField = <K extends keyof ShopReceiptForm>');
  assert.ok(receiptField.includes('refreshReceiptSummary(nextErrors);'));
});

test('소스 — BottomSheet: scrollToEnd 를 없애고 포커스된 입력칸만 보이게 스크롤한다', () => {
  const sheet = read('src/components/BottomSheet.tsx');
  // 예전: keyboardWillShow 마다 본문 맨 아래로 scrollToEnd → 방금 누른 칸이 화면 밖으로 밀렸다
  assert.ok(!sheet.includes("timer = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 260);"), 'keyboardWillShow scrollToEnd 제거');
  // 포커스된 입력칸을 재서 최소한만 스크롤
  assert.ok(sheet.includes('TextInput.State.currentlyFocusedInput()'));
  assert.ok(sheet.includes('input.measure((_x, _y, _w, height, _px, pageY) => {'));
  assert.ok(sheet.includes('scrollNative.measure('));
  assert.ok(sheet.includes("Keyboard.addListener('keyboardWillShow', () => scheduleReveal(260))"));
  assert.ok(sheet.includes("Keyboard.addListener('keyboardDidShow', () => scheduleReveal(60))"));
  assert.ok(sheet.includes('if (kbLift > 0) scheduleReveal(120);'), '본문 높이가 줄면 다시 맞춘다');
  // 필수값 칸으로 스크롤하는 선택 prop
  assert.ok(sheet.includes('scrollToY?: { y: number; seq: number } | null;'));
  const toY = block(sheet, '// 값이 바뀌면 본문을 그 위치로 스크롤한다');
  assert.ok(toY.includes('scrollRef.current?.scrollTo({ y: Math.max(0, scrollToY.y), animated: true });'));
  // 키보드가 떠 있을 때 본문에 남는 높이를 시트 안 화면에 알려 준다 (주소 검색 WebView 높이)
  assert.ok(sheet.includes('onKeyboardInfo?: (info: SheetKeyboardInfo) => void;'));
  assert.ok(sheet.includes('onKeyboardInfo?.(sheetKeyboard);'));
  assert.ok(sheet.includes('kbPanelMaxHeight - 12 - headerH - (footer ? footerH : 0)'));
});

test('소스 — BottomSheet 키보드 높이 제한(floating · glass · 기본) 회귀 없음', () => {
  const sheet = read('src/components/BottomSheet.tsx');
  // 2026-12-31 키보드 시트 높이 제한 — glass/floating 공식 그대로
  assert.ok(sheet.includes('Math.max(220, floatMaxHeight - kbLift)'));
  assert.ok(sheet.includes('sheetMaxHeightWithKeyboard({ winH, kbHeight: kbLift, topInset: insets.top, gap: 8 + 12 })'));
  assert.ok(sheet.includes('const keyboardMaxHeight = sheetMaxHeightWithKeyboard({ winH, kbHeight: kbLift, topInset: insets.top });'));
  // 비-floating iOS — 키보드 높이만큼 올리고(그 안에서 maxHeight 제한)
  assert.ok(sheet.includes('<View style={[styles.flex, { paddingBottom: kbHeight }]}>'));
  assert.ok(sheet.includes('...(kbPanelMaxHeight != null ? { maxHeight: kbPanelMaxHeight } : null)'));
  // onDismiss · scrollEnabled 계약은 그대로
  assert.equal((sheet.match(/onDismiss=\{onDismiss\}/g) || []).length, 1);
  assert.ok(sheet.includes('scrollEnabled={scrollEnabled}'));
});

test('소스 — ShopCartSheet 주소 검색 WebView 높이가 키보드에 맞춰 줄어든다', () => {
  const cart = read('src/components/ShopCartSheet.tsx');
  assert.ok(cart.includes("import { BottomSheet, type SheetKeyboardInfo } from './BottomSheet';"));
  assert.ok(cart.includes('const [sheetKeyboard, setSheetKeyboard] = useState<SheetKeyboardInfo>({ keyboardHeight: 0, bodyMaxHeight: null });'));
  assert.ok(cart.includes('const postcodeHeight = postcodeViewHeight({'));
  assert.ok(cart.includes('bodyMaxHeight: sheetKeyboard.bodyMaxHeight,'));
  assert.ok(cart.includes('onKeyboardInfo={setSheetKeyboard}'));
  assert.ok(cart.includes('height={postcodeHeight}'));
  assert.ok(cart.includes("scrollEnabled={view !== 'postcode'}"));
});
