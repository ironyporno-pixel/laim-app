/**
 * 라임 자재 편집샵 — 앱 「내 주문」에 남는 주문/견적 요청 기록 (2027-01-02)
 *
 *  · 자재 편집샵은 앱 안 네이티브 화면 `src/app/shop.tsx`(/shop)다 — 오브 퀵 메뉴 · 마이 「내 주문」에서 연다.
 *    (2027-01-02 전환 전에는 앱 안 브라우저로 https://laim.co.kr/shop/?return=laim://shop-return 을 열었다.
 *     딥링크 복귀용 상수 SHOP_URL · SHOP_RETURN_URL · SHOP_OPEN_URL · shopReturnOrderNo 는
 *     외부 유입용 웹 쇼핑몰과의 호환을 위해 그대로 둔다.)
 *  · 앱에서 접수한 응답(shopOrderFromSubmitResponse)을 기기 AsyncStorage(`laim:shop:orders:v1`)에 저장한다.
 *    서버에 내 주문 목록 API 는 없고 주문번호로 한 건씩만 조회한다(GET /api/shop/orders?orderNo=).
 *    다른 사람의 주문은 볼 수 없다.
 *  · 가격은 모두 참고가(예시) · 실제 결제 없음.
 *  · React Native 를 쓰지 않는 순수 모듈 — 단위 테스트 `tests/shopOrders.test.mjs`.
 */

import { parseShopClaim, type ShopClaimInfo } from './shopClaims.ts';

export const SHOP_ORDERS_KEY = 'laim:shop:orders:v1';
/** 자재 편집샵 주소 */
export const SHOP_URL = 'https://laim.co.kr/shop/';
/** 앱으로 돌아오는 딥링크 (app.json scheme: laim) */
export const SHOP_RETURN_URL = 'laim://shop-return';
/** 앱 브라우저로 열 때 붙이는 주소 — 주문을 마치면 앱으로 돌아와 내 주문에 저장한다 */
export const SHOP_OPEN_URL = `${SHOP_URL}?return=${encodeURIComponent(SHOP_RETURN_URL)}`;

export const SHOP_ORDER_NO_RE = /^LM-\d{8}-[A-HJ-NP-Z2-9]{4}$/;
export const SHOP_ORDER_STATUS_LABEL = '접수됨 · 확정 견적 안내 예정';
export const SHOP_ORDER_STATUS_TEXT = '접수됨';
export const SHOP_MAX_RECORDS = 40;

export interface ShopOrderItem {
  brand: string;
  name: string;
  qty: number;
  /** 상품 코드(sku) — 리뷰 쓰기 자격 확인에 쓴다 (2027-01-02 · 6차 · 서버 요약 items 에만 있음) */
  sku?: string;
  /** 고른 옵션 글자 (예: '마감: 무광 블랙 (+2,000원) · 규격: 192mm') — 옵션 없으면 '' */
  optionsText?: string;
}

export interface ShopOrderRecord {
  /** LM-YYYYMMDD-XXXX */
  orderNo: string;
  /** 접수 시각 (epoch ms) */
  createdAt: number;
  /** requested */
  status: string;
  /** '접수됨 · 확정 견적 안내 예정' */
  statusLabel: string;
  /** 총 수량 */
  itemCount: number;
  /** 품목 수 */
  lineCount: number;
  /** 참고가 합계 — 상품 금액만 (원) */
  subtotalKrw: number;
  /** 상품 금액 합계 — subtotalKrw 와 같은 값 (2027-01-02 · 0043) */
  itemsSubtotalKrw: number;
  /** 배송비 (무료면 0) */
  shippingFeeKrw: number;
  /** 총 결제 금액 = 상품 금액 + 배송비 */
  totalKrw: number;
  /** 택배사 이름 · 송장번호 · 배송 조회 링크 (배송 전이면 빈 값) */
  carrierName: string;
  trackingNo: string;
  trackingUrl: string;
  /** 배송 시작 시각 (epoch ms) — 없으면 0 */
  shippedAt: number;
  items: ShopOrderItem[];
  /**
   * 주문 시 입력한 휴대폰 번호 — 기기에만 저장한다(서버 요약에는 없다).
   * 주문 취소·반품/교환 요청의 본인 확인 칸에 자동으로 채운다.
   */
  phone?: string;
  /** 최신 취소·반품·교환 요청 요약 (GET /api/shop/orders?orderNo= 응답의 claim) — 없으면 null */
  claim?: ShopClaimInfo | null;
  /** 받는 방법 — '택배 배송' | '현장 직접 방문 픽업' (GET /api/me/shop-orders · 0048~0053) */
  deliveryTypeLabel?: string;
  /** 수령 희망일 'YYYY-MM-DD' · 픽업 시간대 코드 */
  desiredDate?: string;
  pickupTime?: string;
  /** 할인 합계(대량 + 쿠폰) · 쿠폰 코드 (내 주문 목록 응답) */
  discountKrw?: number;
  bulkDiscountKrw?: number;
  couponCode?: string;
  /** 이 주문의 리뷰를 이미 썼는지 (내 주문 목록 응답) */
  reviewed?: boolean;
}

export function isShopOrderNo(v: unknown): v is string {
  return typeof v === 'string' && SHOP_ORDER_NO_RE.test(v);
}

function str(v: unknown, max = 120): string {
  return String(v == null ? '' : v).trim().slice(0, max);
}
function int(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/** API 응답(요약) → 앱 기록. 형식이 틀리면 null */
export function shopOrderFromApi(raw: unknown): ShopOrderRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const orderNo = str(o.orderNo ?? o.order_no, 40).toUpperCase();
  if (!isShopOrderNo(orderNo)) return null;
  const rawItems = Array.isArray(o.items) ? (o.items as unknown[]) : [];
  const items: ShopOrderItem[] = rawItems.slice(0, 40).map((it) => {
    const i = it && typeof it === 'object' ? (it as Record<string, unknown>) : {};
    const optionsText = str(i.optionsText, 200);
    const sku = str(i.sku, 40).toUpperCase();
    const base: ShopOrderItem = { brand: str(i.brand, 40), name: str(i.name, 120), qty: int(i.qty) };
    if (sku) base.sku = sku;
    if (optionsText) base.optionsText = optionsText;
    return base;
  }).filter((i) => i.name.length > 0 && i.qty > 0);
  const itemCount = int(o.itemCount) || items.reduce((s, i) => s + i.qty, 0);
  const subtotalKrw = int(o.subtotalKrw);
  const itemsSubtotalKrw = int(o.itemsSubtotalKrw) || subtotalKrw;
  const shippingFeeKrw = int(o.shippingFeeKrw);
  const totalKrw = int(o.totalKrw) || itemsSubtotalKrw + shippingFeeKrw;
  const carrierName = str(o.carrierName, 40);
  const trackingNo = str(o.trackingNo, 40);
  const rec: ShopOrderRecord = {
    orderNo,
    createdAt: int(o.createdAt) || Date.now(),
    status: str(o.status, 24) || 'requested',
    statusLabel: str(o.statusLabel, 60) || SHOP_ORDER_STATUS_LABEL,
    itemCount,
    lineCount: int(o.lineCount) || items.length,
    subtotalKrw,
    itemsSubtotalKrw,
    shippingFeeKrw,
    totalKrw,
    carrierName,
    trackingNo,
    trackingUrl: carrierName && trackingNo ? str(o.trackingUrl, 400) : str(o.trackingUrl, 400),
    shippedAt: int(o.shippedAt),
    items,
    claim: parseShopClaim(o.claim),
  };
  // 휴대폰 번호는 기기 기록에만 있다(서버 요약에는 없다) — 있을 때만 싣는다
  const phone = str(o.phone, 24).replace(/[^0-9+\-\s]/g, '');
  if (phone) rec.phone = phone;
  // 내 주문 목록(GET /api/me/shop-orders)에만 오는 확장 필드 — 있을 때만 싣는다
  const deliveryTypeLabel = str(o.deliveryTypeLabel ?? o.deliveryType, 30);
  if (deliveryTypeLabel) rec.deliveryTypeLabel = deliveryTypeLabel;
  const desiredDate = str(o.desiredDate, 10);
  if (desiredDate) rec.desiredDate = desiredDate;
  const pickupTime = str(o.pickupTime, 12);
  if (pickupTime) rec.pickupTime = pickupTime;
  if (int(o.discountKrw) > 0) rec.discountKrw = int(o.discountKrw);
  if (int(o.bulkDiscountKrw) > 0) rec.bulkDiscountKrw = int(o.bulkDiscountKrw);
  const couponCode = str(o.couponCode, 24);
  if (couponCode) rec.couponCode = couponCode;
  if (o.reviewed === true) rec.reviewed = true;
  return rec;
}

/**
 * GET /api/me/shop-orders 응답 → 앱 기록 목록 (최신순).
 *  · 로그인 계정에 묶인 내 주문 — 비회원 주문 중 같은 휴대폰으로 넣은 것도 서버가 함께 묶어 준다.
 *  · 응답 items 에는 brand 가 없어 빈 값으로 들어간다(화면은 이름·옵션만 쓴다).
 */
export function shopOrdersFromMeApi(raw: unknown): ShopOrderRecord[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
  const o = raw as Record<string, unknown>;
  const list = Array.isArray(o.orders) ? (o.orders as unknown[]) : [];
  const seen = new Set<string>();
  const out: ShopOrderRecord[] = [];
  for (const it of list) {
    const rec = shopOrderFromApi(it);
    if (!rec || seen.has(rec.orderNo)) continue;
    seen.add(rec.orderNo);
    out.push(rec);
    if (out.length >= SHOP_MAX_RECORDS) break;
  }
  return out.sort((a, b) => b.createdAt - a.createdAt);
}

/** POST /api/shop/orders 응답 { orderNo, createdAt, status, statusLabel, summary } → 앱 기록 */
export function shopOrderFromSubmitResponse(raw: unknown): ShopOrderRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const summary = r.summary && typeof r.summary === 'object' ? (r.summary as Record<string, unknown>) : {};
  return shopOrderFromApi({
    orderNo: r.orderNo,
    createdAt: r.createdAt,
    status: r.status,
    statusLabel: r.statusLabel,
    items: summary.items,
    itemCount: summary.itemCount,
    lineCount: summary.lineCount,
    subtotalKrw: summary.subtotalKrw,
    itemsSubtotalKrw: summary.itemsSubtotalKrw,
    shippingFeeKrw: summary.shippingFeeKrw,
    totalKrw: summary.totalKrw,
  });
}

/** `laim://shop-return?orderNo=LM-…` 에서 주문번호 꺼내기 — 딥링크가 아니거나 번호가 없으면 null */
export function shopReturnOrderNo(url: string | null | undefined): string | null {
  const s = String(url ?? '');
  if (!s.startsWith(SHOP_RETURN_URL)) return null;
  const q = s.indexOf('?');
  if (q < 0) return null;
  const m = /(?:^|&)orderNo=([^&#]+)/.exec(s.slice(q + 1));
  if (!m) return null;
  let no = m[1];
  try { no = decodeURIComponent(no); } catch { /* 그대로 */ }
  const up = no.trim().toUpperCase();
  return isShopOrderNo(up) ? up : null;
}

/** AsyncStorage 에서 읽은 문자열 → 기록 목록 (망가진 값은 조용히 버린다 · 최신순 · 중복 주문번호 제거) */
export function parseShopOrders(raw: string | null | undefined): ShopOrderRecord[] {
  if (!raw) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  const out: ShopOrderRecord[] = [];
  for (const item of parsed) {
    const rec = shopOrderFromApi(item);
    if (!rec || seen.has(rec.orderNo)) continue;
    seen.add(rec.orderNo);
    out.push(rec);
    if (out.length >= SHOP_MAX_RECORDS) break;
  }
  return out.sort((a, b) => b.createdAt - a.createdAt);
}

export function serializeShopOrders(list: ShopOrderRecord[]): string {
  return JSON.stringify(list.slice(0, SHOP_MAX_RECORDS));
}

/** 새 기록을 맨 앞에 넣거나(같은 주문번호면 교체) 최신순으로 정리 · 기기에만 있는 휴대폰 번호는 서버 응답에 없어도 지킨다 */
export function upsertShopOrder(list: ShopOrderRecord[], rec: ShopOrderRecord): ShopOrderRecord[] {
  const prev = (list || []).find((o) => o && o.orderNo === rec.orderNo);
  const merged: ShopOrderRecord = { ...rec };
  if (!merged.phone && prev?.phone) merged.phone = prev.phone;
  if (merged.claim === undefined) merged.claim = prev?.claim ?? null;
  const rest = (list || []).filter((o) => o && o.orderNo !== rec.orderNo);
  return [merged, ...rest].sort((a, b) => b.createdAt - a.createdAt).slice(0, SHOP_MAX_RECORDS);
}

/** 결제 금액 — 새 주문은 totalKrw, 옛 기록(totalKrw 없음)은 subtotalKrw */
export function shopOrderAmount(rec: Pick<ShopOrderRecord, 'totalKrw' | 'subtotalKrw'> | null | undefined): number {
  if (!rec) return 0;
  const t = int(rec.totalKrw);
  return t > 0 ? t : int(rec.subtotalKrw);
}

/** 배송비 표기 — 0원이면 '무료' */
export function shopOrderShippingText(rec: Pick<ShopOrderRecord, 'shippingFeeKrw'> | null | undefined): string {
  const fee = int(rec?.shippingFeeKrw);
  return fee > 0 ? wonText(fee) : '무료';
}

/** 배송 정보 한 줄 — 'CJ대한통운 1234-5678-9012' (없으면 '') */
export function shopOrderTrackingText(rec: Pick<ShopOrderRecord, 'carrierName' | 'trackingNo'> | null | undefined): string {
  const name = String(rec?.carrierName || '').trim();
  const no = String(rec?.trackingNo || '').trim();
  if (!name && !no) return '';
  return [name, no].filter(Boolean).join(' ');
}

/** 금액 표기 — '12,000원' (2027-01-02 대표님 지시: 자릿수 콤마 + 원, 화면마다 같은 표기) */
export function wonText(n: number): string {
  return Math.round(Number(n) || 0).toLocaleString('ko-KR') + '원';
}

/** '2027.01.02 00:45' (기기 현지 시간) */
export function shopOrderDateText(ts: number): string {
  const d = new Date(Number(ts) || 0);
  if (Number.isNaN(d.getTime()) || !ts) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** '가구 손잡이 — 아키텍처 바 풀 192 외 2종 · 수량 3개' */
export function shopOrderSummaryText(rec: ShopOrderRecord): string {
  const first = rec.items[0]?.name || '주문/견적 요청';
  const more = rec.items.length > 1 ? ` 외 ${rec.items.length - 1}종` : '';
  const qty = rec.itemCount > 0 ? ` · 수량 ${rec.itemCount}개` : '';
  return `${first}${more}${qty}`;
}

/** 마이 「내 주문」 타일 부제 — 기록이 있으면 '2건 · 견적 요청', 없으면 '주문 · 견적 요청' */
export function shopOrderTileSub(count: number): string {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  return n > 0 ? `${n}건 · 견적 요청` : '주문 · 견적 요청';
}
