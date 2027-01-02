// 실행: node --experimental-strip-types --test tests/shopSheetTransition.test.mjs
// 자재 편집샵 「바로구매」 iOS 모달 전환 핫픽스 (2027-01-02) —
//
//  iPhone 실기기에서 「바로구매」를 누르면 아무 반응이 없던 원인:
//   · BottomSheet 는 RN `Modal` 을 쓰고, ShopDetailSheet 와 ShopCartSheet 는 같은 화면 VC 에서 각자 Modal 을 present 한다.
//   · iOS(UIKit)는 앞 Modal 이 내려가는 중에 두 번째 Modal 을 present 하면 그 요청을 무시한다.
//   · 예전 buyNowFromDetail 은 setDetail(null) · setDirectLine(…) · setCartOpen(true) 를 한 프레임에 불러
//     상세 Modal 이 닫히는 220ms 동안 장바구니 Modal 을 present 하려다 버려졌다.
//
//  고친 뒤 지켜야 할 것:
//   1) BottomSheet 가 선택적 onDismiss 를 RN Modal 에 그대로 넘긴다 (값을 주지 않은 다른 화면은 예전 그대로)
//   2) ShopDetailSheet · ShopCartSheet 가 onDismiss 를 BottomSheet 로 넘긴다
//   3) shop.tsx — 바로구매는 상세가 완전히 내려간 뒤(onDismiss · 폴백 타이머 중 먼저 온 쪽)에만 연다
//   4) 중복 탭 가드 · 화면 이탈 시 타이머 정리 · 「내 주문 보기」(viewOrders)도 같은 규칙으로 닫힌 뒤에 움직인다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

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

/** `<Tag ... >` 여는 태그 하나의 전체 글자 — JSX 식 `{…}` 안의 `>`(화살표 등)는 태그 끝으로 보지 않는다 */
function openTag(src, tag) {
  const i = src.indexOf('<' + tag);
  assert.ok(i >= 0, `태그를 찾지 못했어요: <${tag}`);
  let depth = 0;
  for (let k = i; k < src.length; k++) {
    const ch = src[k];
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    else if (ch === '>' && depth === 0) return src.slice(i, k + 1);
  }
  throw new Error(`닫히지 않은 태그: <${tag}`);
}

test('BottomSheet — 선택적 onDismiss 를 RN Modal prop 으로 그대로 넘긴다', () => {
  const sheet = read('src/components/BottomSheet.tsx');
  assert.match(sheet, /onDismiss\?: \(\) => void;/, 'props 에 선택적 onDismiss');
  assert.match(sheet, /\{\s*visible,\s*\n\s*onClose,/, 'props 구조 분해');
  assert.ok(sheet.includes('\n  onDismiss,\n}: BottomSheetProps) {'), '구조 분해에 onDismiss');
  const modal = openTag(sheet, 'Modal');
  assert.ok(modal.includes('visible={mounted}'), 'Modal visible 은 mounted');
  assert.ok(modal.includes('animationType="none"'), 'Modal 애니메이션 없음');
  assert.ok(modal.includes('onDismiss={onDismiss}'), 'Modal onDismiss 로 그대로 전달');
  // Modal 은 BottomSheet 안에 하나 — onDismiss 를 다른 곳에서 소비하지 않는다
  assert.equal((sheet.match(/<Modal\b/g) || []).length, 1);
  assert.equal((sheet.match(/onDismiss=\{onDismiss\}/g) || []).length, 1);
});

test('ShopDetailSheet · ShopCartSheet — onDismiss 소품을 BottomSheet 로 넘긴다', () => {
  const detail = read('src/components/ShopDetailSheet.tsx');
  assert.ok(detail.includes('onDismiss?: () => void;'));
  assert.ok(detail.includes('}: ShopDetailSheetProps) {'));
  // 2027-01-02: onDismiss 뒤에 업체 페이지용 onOpenProduct · onGoRoom 소품이 붙었다
  assert.match(detail, /\n  onDismiss,\n  onOpenProduct,\n  onGoRoom,\n\}: ShopDetailSheetProps\) \{/);
  const dBottom = detail.slice(detail.indexOf('<BottomSheet'), detail.indexOf('>', detail.indexOf('<BottomSheet')) + 1);
  assert.ok(dBottom.includes('onDismiss={onDismiss}'), 'ShopDetailSheet → BottomSheet onDismiss');
  // 바로구매 버튼은 그대로 onBuyNow 를 부른다 (버튼이 막히거나 바뀌지 않았다)
  assert.ok(detail.includes('label="바로구매"'));
  assert.ok(detail.includes('onPress={() => onBuyNow(p.sku, qty, optsForSave)}'));

  const cart = read('src/components/ShopCartSheet.tsx');
  assert.ok(cart.includes('onDismiss?: () => void;'));
  assert.ok(cart.includes('  onViewOrders,\n  onDismiss,\n  notify,\n}: ShopCartSheetProps) {'));
  const cBottom = cart.slice(cart.indexOf('<BottomSheet'), cart.indexOf('>', cart.indexOf('<BottomSheet')) + 1);
  assert.ok(cBottom.includes('onDismiss={onDismiss}'), 'ShopCartSheet → BottomSheet onDismiss');
});

test('shop.tsx — 바로구매는 상세 시트가 완전히 내려간 뒤에만 장바구니 시트를 연다', () => {
  const shop = read('src/app/shop.tsx');

  // 폴백 — iOS 는 onDismiss 가 먼저 오고, Android·웹만 이 시간 뒤에 대신 연다 (BottomSheet 닫힘 220ms 보다 길다)
  assert.ok(shop.includes("const SHEET_HANDOFF_FALLBACK_MS = Platform.OS === 'ios' ? 900 : 450;"));
  const closeMs = Number((read('src/components/BottomSheet.tsx').match(/const CLOSE_MS = (\d+);/) || [])[1]);
  assert.ok(closeMs > 0 && closeMs < 450, `CLOSE_MS(${closeMs}) 는 폴백(450ms)보다 짧아야 한다`);

  // 예전처럼 한 프레임에 두 Modal 을 열지 않는다 — buyNowFromDetail 안에는 setCartOpen/setDirectLine 이 없다
  const buy = block(shop, 'const buyNowFromDetail = (sku: string, qty: number, options?: Record<string, string>) => {');
  assert.ok(buy.includes('if (pendingBuyRef.current) return;'), '중복 탭 가드');
  assert.ok(buy.includes('pendingBuyRef.current = options ? { sku, qty, options } : { sku, qty };'), '누른 품목·수량·옵션을 대기 자리에');
  assert.ok(buy.includes('setDetail(null);'), '상세 시트를 먼저 닫는다');
  assert.ok(buy.includes('SHEET_HANDOFF_FALLBACK_MS'), '폴백 타이머');
  assert.ok(!buy.includes('setCartOpen(true)'), '같은 프레임에 장바구니 시트를 열지 않는다');
  assert.ok(!buy.includes('setDirectLine('), '같은 프레임에 단건 상태를 넣지 않는다');

  // 대기 중인 바로구매는 flushPendingBuy 가 단 한 번 — ref 를 먼저 비우고, directLine → cartOpen 순서로 연다
  const flush = block(shop, 'const flushPendingBuy = useCallback(() => {');
  assert.ok(flush.includes('clearTimeout(pendingBuyTimerRef.current)'));
  assert.ok(flush.includes('const line = pendingBuyRef.current;'));
  assert.ok(flush.includes('if (line) {'), '대기 중인 바로구매가 있을 때만 연다');
  assert.ok(flush.indexOf('pendingBuyRef.current = null;') < flush.indexOf('setDirectLine(line);'));
  assert.ok(flush.indexOf('setDirectLine(line);') < flush.indexOf('setCartOpen(true);'));
  // onDismiss 로 오는 일반 닫힘에도 안전 — flushPendingBuy 는 바로구매 대기일 때만 연다 (if (!line) return)

  // 두 시트에 onDismiss 연결
  assert.ok(openTag(shop, 'ShopDetailSheet').includes('onDismiss={flushPendingBuy}'), '상세 시트 onDismiss → flushPendingBuy');
  assert.ok(openTag(shop, 'ShopCartSheet').includes('onDismiss={flushPendingOrders}'), '장바구니 시트 onDismiss → flushPendingOrders');
  assert.equal((shop.match(/onDismiss=\{flushPendingBuy\}/g) || []).length, 1);
  assert.equal((shop.match(/onDismiss=\{flushPendingOrders\}/g) || []).length, 1);

  // 다른 상품을 열거나 장바구니 알약을 누르면 대기 중인 바로구매를 취소한다
  assert.ok(block(shop, 'const openDetail = (p: ShopProduct) => {').includes('clearPendingBuy();'));
  const openCart = block(shop, 'const openCart = () => {');
  assert.ok(openCart.includes('clearPendingBuy();'));
  assert.ok(openCart.includes('setDirectLine(null);'));
  assert.ok(openCart.includes('setCartOpen(true);'));

  // 화면을 떠나면 남은 타이머 정리
  const cleanup = shop.slice(shop.indexOf('// 화면을 떠나면 남은 타이머를 지운다'), shop.indexOf('// 화면을 떠나면 남은 타이머를 지운다') + 700);
  assert.ok(cleanup.includes('clearTimeout(pendingBuyTimerRef.current)'));
  assert.ok(cleanup.includes('clearTimeout(pendingOrdersTimerRef.current)'));
  assert.ok(cleanup.includes('pendingBuyRef.current = null;'));
  assert.ok(cleanup.includes('pendingOrdersRef.current = false;'));

  // 장바구니(ShopCartStore)는 그대로 — 바로구매는 장바구니를 건드리지 않는다
  assert.ok(!buy.includes('addShopCartItem'));
  const cart = read('src/components/ShopCartSheet.tsx');
  assert.ok(cart.includes('if (!direct) clearShopCart();'));
});

test('shop.tsx — 「내 주문 보기」(viewOrders)도 장바구니 시트가 완전히 내려간 뒤에 돌아간다', () => {
  const shop = read('src/app/shop.tsx');
  const view = block(shop, 'const viewOrders = () => {');
  assert.ok(view.includes('setCartOpen(false);'));
  assert.ok(view.includes('setDirectLine(null);'));
  assert.ok(view.includes('if (pendingOrdersRef.current) return;'), '중복 탭 가드');
  assert.ok(view.includes('pendingOrdersRef.current = true;'));
  assert.ok(view.includes('SHEET_HANDOFF_FALLBACK_MS'), '폴백 타이머');
  assert.ok(!view.includes('requestShopOrdersOpen()'), '닫히는 같은 프레임에 신호를 남기지 않는다');
  assert.ok(!view.includes('router.back()'), '닫히는 같은 프레임에 화면을 떠나지 않는다');

  const flush = block(shop, 'const flushPendingOrders = useCallback(() => {');
  assert.ok(flush.includes('if (!pendingOrdersRef.current) return;'));
  assert.ok(flush.includes('pendingOrdersRef.current = false;'));
  assert.ok(flush.indexOf('requestShopOrdersOpen();') >= 0);
  assert.ok(flush.indexOf('requestShopOrdersOpen();') < flush.indexOf('router.back()'), '신호를 남긴 뒤에 돌아간다');
  assert.ok(flush.includes('router.canGoBack()'));
  assert.ok(flush.includes("router.replace('/(tabs)/home' as never)"));

  // 닫히는 동안 「계속 둘러보기」·닫기를 누르면 예약을 되돌린다
  const closeCart = block(shop, 'const closeCart = () => {');
  assert.ok(closeCart.includes('setCartOpen(false);'));
  assert.ok(closeCart.includes('setDirectLine(null);'));
  assert.ok(closeCart.includes('clearPendingOrders();'));
  const clearOrders = block(shop, 'const clearPendingOrders = useCallback(() => {');
  assert.ok(clearOrders.includes('clearTimeout(pendingOrdersTimerRef.current)'));
  assert.ok(clearOrders.includes('pendingOrdersRef.current = false;'));
});
