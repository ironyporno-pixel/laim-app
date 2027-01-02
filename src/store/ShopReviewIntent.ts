/**
 * 「주문 완료 → 리뷰 쓰기」 다리 (2027-01-02 · 6차)
 *  · 내 주문 시트의 완료 주문에서 「리뷰 쓰기」를 누르면 이 의도를 남기고 /shop 을 연다.
 *  · shop.tsx 가 자재 카탈로그를 불러온 뒤 이 의도를 꺼내 그 상품 상세(리뷰 쓰기 화면)를 연다.
 */
export interface ShopReviewIntent {
  sku: string;
  orderNo: string;
}

let intent: ShopReviewIntent | null = null;

export function setShopReviewIntent(v: ShopReviewIntent): void {
  intent = { sku: String(v.sku || '').trim().toUpperCase(), orderNo: String(v.orderNo || '').trim().toUpperCase() };
}

export function peekShopReviewIntent(): ShopReviewIntent | null {
  return intent;
}

export function clearShopReviewIntent(): void {
  intent = null;
}
