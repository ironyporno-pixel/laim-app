// 실행: node --experimental-strip-types --test tests/shopCommunity.test.mjs
// 상품 Q&A(5차) · 시공 사진 리뷰(6차) · 인증 종류 safety(4차) — 앱 순수 로직 + 화면 연결
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  SHOP_QNA_FORM_EMPTY,
  SHOP_REVIEW_FORM_EMPTY,
  reviewEligibleOrderNo,
  reviewableSkus,
  shopQnaErrorText,
  shopQnaStatusText,
  shopRatingAverageText,
  shopReviewErrorText,
  shopReviewStars,
  shopReviewSummaryLine,
  validateShopQnaForm,
  validateShopReviewForm,
} from '../src/domain/shopCommunity.ts';
import { parseShopOrders, shopOrderFromApi } from '../src/domain/shopOrders.ts';
import { shopImageUrl } from '../src/domain/shopCatalog.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('Q&A — 질문 2~500자 · 비밀글 · 상태 문구 · 오류 안내', () => {
  assert.deepEqual(validateShopQnaForm(SHOP_QNA_FORM_EMPTY).ok, false);
  assert.ok(validateShopQnaForm({ body: 'x' }).error.includes('2자 이상'));
  const ok = validateShopQnaForm({ body: '  무광 블랙 재고 있나요?  ', isSecret: true });
  assert.equal(ok.ok, true);
  assert.equal(ok.value.body, '무광 블랙 재고 있나요?');
  assert.equal(ok.value.isSecret, true);
  assert.equal(validateShopQnaForm({ body: '가'.repeat(501) }).ok, false);
  assert.equal(validateShopQnaForm({ body: '가'.repeat(500) }).ok, true);
  assert.equal(shopQnaStatusText('answered'), '답변 완료');
  assert.equal(shopQnaStatusText('open'), '');
  assert.ok(shopQnaErrorText(401, 'unauthorized').includes('로그인'));
  assert.ok(shopQnaErrorText(429, 'qna_rate_limited').includes('잠시 후'));
  assert.equal(shopQnaErrorText(400, 'bad_request', '질문을 2자 이상 입력해 주세요.'), '질문을 2자 이상 입력해 주세요.');
  assert.ok(shopQnaErrorText(500, 'x').includes('다시 시도'));
});

test('리뷰 — 별점 1~5 · 후기 2~500자 · 별 표기 · 평균 요약', () => {
  assert.equal(validateShopReviewForm(SHOP_REVIEW_FORM_EMPTY).ok, false);
  const noStar = validateShopReviewForm({ rating: 0, body: '질감이 아주 좋아요' });
  assert.ok(noStar.errors.rating);
  const noBody = validateShopReviewForm({ rating: 5, body: 'x' });
  assert.ok(noBody.errors.body);
  const ok = validateShopReviewForm({ rating: 4, body: '  질감이 아주 좋아요  ', photoUrl: 'data:image/jpeg;base64,AAA' });
  assert.equal(ok.ok, true);
  assert.equal(ok.value.rating, 4);
  assert.equal(ok.value.body, '질감이 아주 좋아요');
  assert.equal(validateShopReviewForm({ rating: 6, body: '별점 범위 밖' }).ok, false);
  assert.equal(validateShopReviewForm({ rating: 5, body: '가'.repeat(501) }).ok, false);

  assert.equal(shopReviewStars(5), '★★★★★');
  assert.equal(shopReviewStars(3), '★★★☆☆');
  assert.equal(shopReviewStars(0), '☆☆☆☆☆');
  assert.equal(shopRatingAverageText(4.5), '4.5');
  assert.equal(shopRatingAverageText(5), '5.0');
  assert.equal(shopReviewSummaryLine({ average: 4.5, count: 2 }), '★ 4.5 · 리뷰 2');
  assert.equal(shopReviewSummaryLine({ average: 0, count: 0 }), '', '리뷰 없으면 숨김');
  assert.equal(shopReviewSummaryLine(null), '');
});

test('리뷰 자격 — 배송 완료된 내 주문에 그 상품이 있어야 (sku 포함 파싱)', () => {
  const orders = parseShopOrders(
    JSON.stringify([
      { orderNo: 'LM-20270102-AAAA', createdAt: 3, status: 'completed', statusLabel: '완료', itemCount: 1, lineCount: 1, subtotalKrw: 51000, items: [{ sku: 'LM-HW-01', name: '손잡이', qty: 1 }] },
      { orderNo: 'LM-20270102-BBBB', createdAt: 2, status: 'paid', statusLabel: '입금 확인됨', itemCount: 1, lineCount: 1, subtotalKrw: 25000, items: [{ sku: 'LM-TL-01', name: '타일', qty: 1 }] },
      { orderNo: 'LM-20270102-CCCC', createdAt: 1, status: 'shipping', statusLabel: '배송 중', itemCount: 1, lineCount: 1, subtotalKrw: 25000, items: [{ sku: 'LM-SW-01', name: '스위치', qty: 1 }] },
    ]),
  );
  const recA = orders.find((o) => o.orderNo === 'LM-20270102-AAAA');
  assert.equal(recA.items[0].sku, 'LM-HW-01', '서버 요약의 sku 를 기록에 담는다');
  assert.equal(reviewEligibleOrderNo(orders, 'LM-HW-01'), 'LM-20270102-AAAA', '완료 주문 OK');
  assert.equal(reviewEligibleOrderNo(orders, 'lm-hw-01'), 'LM-20270102-AAAA', '대소문자 무시');
  assert.equal(reviewEligibleOrderNo(orders, 'LM-TL-01'), null, '입금 확인(paid) 주문은 아직');
  assert.equal(reviewEligibleOrderNo(orders, 'LM-SW-01'), null, '배송 중 주문은 아직');
  assert.equal(reviewEligibleOrderNo(orders, 'LM-NOPE'), null);
  assert.equal(reviewEligibleOrderNo([], 'LM-HW-01'), null);
  assert.deepEqual(reviewableSkus(orders), ['LM-HW-01']);
  // sku 없는 옛 기록 · sku 없는 품목은 영향 없다
  const old = shopOrderFromApi({ orderNo: 'LM-20270102-XLDZ', createdAt: 1, status: 'completed', statusLabel: '완료', itemCount: 1, lineCount: 1, subtotalKrw: 1000, items: [{ name: '손잡이', qty: 1 }] });
  assert.ok(old);
  assert.equal('sku' in old.items[0], false);
  assert.equal(reviewEligibleOrderNo([old], 'LM-HW-01'), null);
  assert.ok(shopReviewErrorText(403, 'not_eligible').includes('배송 완료된 주문에만'));
  assert.ok(shopReviewErrorText(403, 'not_owner').includes('주문자만'));
  assert.ok(shopReviewErrorText(409, 'review_exists').includes('이미 이 상품의 리뷰'));
  assert.ok(shopReviewErrorText(401, 'unauthorized').includes('로그인'));
});

test('리뷰 사진 data URL — ShopPhoto 경로가 그대로 쓴다 (앱 안에서 만든 사진)', () => {
  assert.equal(shopImageUrl('data:image/jpeg;base64,AAAA'), 'data:image/jpeg;base64,AAAA');
  assert.equal(shopImageUrl('/shop/img/a.webp'), 'https://laim.co.kr/shop/img/a.webp');
  assert.equal(shopImageUrl('https://x/y.jpg'), 'https://x/y.jpg');
  assert.equal(shopImageUrl(''), '');
});

test('소스 — 상세 시트에 리뷰 요약·카드·리뷰 쓰기, Q&A 목록·질문하기가 붙어 있고 주문 완료에 리뷰 쓰기 버튼이 있다', () => {
  const detail = read('src/components/ShopDetailSheet.tsx');
  for (const s of [
    'apiGetShopQna', 'apiGetShopReviews', 'apiPostShopQna', 'apiCreateShopReview', 'getStoredToken',
    'shop-review-summary', 'shop-review-section', 'shop-review-write', 'shop-review-write-view',
    'shop-review-star-', 'shop-review-body', 'shop-review-photo-add', 'pickImages(left, \'review\')',
    'shop-review-video-soon', 'shop-review-photo-grid', 'shop-review-zoom', 'shopReviewPhotos',
    'shop-qna-section', 'shop-qna-ask', 'shop-qna-ask-view', 'shop-qna-input', 'shop-qna-secret',
    '리뷰 쓰기', '질문하기', '질문 남기기', '리뷰 등록', '답변 완료', '라임 답변', 'shopReviewSummaryLine',
    'eligibleOrderNo', 'autoReview', 'reviewItems.length > 0', 'reviewItems.length === 0 && canReview',
  ]) {
    assert.ok(detail.includes(s), `ShopDetailSheet: ${s}`);
  }
  const orders = read('src/components/ShopOrdersSheet.tsx');
  for (const s of ['setShopReviewIntent', 'shop-order-review-', '리뷰 쓰기', "o.status === 'completed' && it.sku"]) {
    assert.ok(orders.includes(s), `ShopOrdersSheet: ${s}`);
  }
  const shop = read('src/app/shop.tsx');
  for (const s of ['consumeReviewIntent', 'peekShopReviewIntent', 'reviewEligibleOrderNo', 'eligibleOrderNo={', 'autoReview={detailAutoReview}', 'notify={notify}', 'useFocusEffect']) {
    assert.ok(shop.includes(s), `shop.tsx: ${s}`);
  }
  const client = read('src/api/client.ts');
  for (const s of ['apiGetShopQna', 'apiPostShopQna', 'apiGetShopReviews', 'apiCreateShopReview', '/qna?page=', '/reviews?page=', "'/shop/reviews'"]) {
    assert.ok(client.includes(s), `client: ${s}`);
  }
  const intent = read('src/store/ShopReviewIntent.ts');
  assert.ok(intent.includes('setShopReviewIntent') && intent.includes('peekShopReviewIntent') && intent.includes('clearShopReviewIntent'));
  // 인증 — 건설기초안전교육 이수증 (4차)
  const verify = read('src/app/verify.tsx');
  assert.ok(verify.includes("{ value: 'safety', label: '건설기초안전교육 이수증' }"));
  assert.ok(verify.includes('국세청 사업자 상태 간편 확인은 준비 중이에요'));
  assert.ok(verify.includes('건설기초안전교육 이수증 사진을 올려 주세요'));
  assert.ok(client.includes("export type VerifyKind = 'biz' | 'license' | 'safety'"));
});
