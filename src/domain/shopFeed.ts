/**
 * 라임 자재 편집샵 — 목록 피드(정렬 · 최근 본 상품 · 공지/세일 배너 · 카드 배지) 순수 모듈 (2027-01-02)
 *
 *  · React Native 를 쓰지 않는 순수 모듈 — 단위 테스트 `tests/shopFeed.test.mjs`.
 *  · GET /api/shop/config 응답에서 화면이 쓰는 부분(픽업 · 공지 · 이벤트 세일 · 대량 할인 · 추가 배송비 · 기본 적립률)을
 *    안전하게 다듬는다(깨진 값은 꺼진 상태로).
 *  · 정렬 — 서버 `?sort=` 와 같은 다섯 가지: 추천순 · 가까운 순 · 날짜 순 · 낮은 가격순 · 높은 가격순.
 *    · 가까운 순은 기기 위치가 있어야 고를 수 있다(위치 없으면 안내 후 이전 정렬 유지).
 *      상품·업체에는 좌표가 없고 서버도 near 를 추천순으로 응답하므로, 거리 값은 픽업 창고 기준으로만 보여 준다.
 *  · 최근 본 상품 — 기기 AsyncStorage(`laim:shop:recent:v1`)에 최대 10개, 최근 것이 앞. 스크랩북과 별개.
 */

import type { ShopProduct } from './shopCatalog.ts';

/* ───────────── 정렬 ───────────── */

export type ShopSortKey = 'recommended' | 'near' | 'date' | 'price_asc' | 'price_desc';

export interface ShopSortOption {
  key: ShopSortKey;
  label: string;
  /** GET /api/shop/products?sort= 에 넘기는 값 (서버 SHOP_PRODUCT_SORTS) */
  query: string;
  /** 아주 짧은 설명 — 정렬 시트 알약 아래 */
  desc: string;
}

export const SHOP_SORTS: ShopSortOption[] = [
  { key: 'recommended', label: '추천순', query: 'recommended', desc: '라임이 고른 순서' },
  { key: 'near', label: '가까운 순', query: 'near', desc: '내 위치 기준 · 픽업 창고까지' },
  { key: 'date', label: '날짜 순', query: 'date', desc: '새로 올라온 상품부터' },
  { key: 'price_asc', label: '낮은 가격순', query: 'price_asc', desc: '판매가가 싼 상품부터' },
  { key: 'price_desc', label: '높은 가격순', query: 'price_desc', desc: '판매가가 비싼 상품부터' },
];

export function shopSortOption(key: string | null | undefined): ShopSortOption {
  return SHOP_SORTS.find((s) => s.key === key) ?? SHOP_SORTS[0];
}

export function shopSortLabel(key: string | null | undefined): string {
  return shopSortOption(key).label;
}

/** 서버에 보낼 정렬 질의값 — 모르는 값은 추천순 */
export function shopSortQuery(key: string | null | undefined): string {
  return shopSortOption(key).query;
}

/**
 * 가까운 순을 고를 수 없을 때의 안내 문구 — 고를 수 있으면 ''.
 *  · 기기 위치를 못 받았으면 위치 안내, 픽업 창고 좌표가 없으면 설정 전 안내.
 */
export function shopNearBlockReason(input: {
  hasLocation: boolean;
  pickupReady: boolean;
  pickupLat: number;
  pickupLng: number;
}): string {
  if (!input.hasLocation) return '기기 위치를 확인할 수 없어요. 위치 권한을 허용하면 가까운 순으로 볼 수 있어요.';
  if (!input.pickupReady || !(Math.abs(input.pickupLat) > 0) || !(Math.abs(input.pickupLng) > 0)) {
    return '픽업 창고 위치가 아직 등록되지 않아 가까운 순을 쓸 수 없어요.';
  }
  return '';
}

/** 두 좌표 사이 거리(km) — 하버사인 */
export function shopDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** 거리 글자 — 1km 미만은 m, 그 이상은 소수 첫째 자리 km */
export function shopDistanceText(km: number): string {
  const n = Number(km);
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1) return `${Math.max(10, Math.round((n * 1000) / 10) * 10).toLocaleString('ko-KR')}m`;
  return `${n.toFixed(1)}km`;
}

/**
 * 상품 정렬 — 서버가 하는 순서와 같은 규칙(추천순은 들어온 순서 그대로 · 가까운 순도 추천순과 같다).
 *  · 낮은/높은 가격순은 판매 단가(세일 중이면 할인가) 기준, 같으면 원래 순서를 지킨다.
 *  · 날짜 순은 서버가 내려 준 순서(최신 등록순 · ?sort=date)를 그대로 받는다 — 앱에서는 추천순 → 날짜 순을 알 수 없어
 *    서버 질의로 받는다. 이 함수는 서버 질의 없이 들어온 목록을 화면에서만 다시 줄 세울 때 쓴다.
 */
export function sortShopProducts(items: ShopProduct[], sort: ShopSortKey): ShopProduct[] {
  const list = [...(items || [])];
  const baseOf = (p: ShopProduct) => (Number(p.sellingPriceKrw) > 0 ? p.sellingPriceKrw : p.refPriceKrw);
  const order = new Map(list.map((p, i) => [p.sku, i]));
  const tie = (a: ShopProduct, b: ShopProduct) => (order.get(a.sku) ?? 0) - (order.get(b.sku) ?? 0);
  if (sort === 'price_asc') return list.sort((a, b) => baseOf(a) - baseOf(b) || tie(a, b));
  if (sort === 'price_desc') return list.sort((a, b) => baseOf(b) - baseOf(a) || tie(a, b));
  return list;
}

/* ───────────── 세일 필터 ───────────── */

/** 세일 중인 상품만 — 기간 한정 할인(isOnSale) 이고 품절이 아닌 상품 */
export function shopSaleItems(items: ShopProduct[]): ShopProduct[] {
  return (items || []).filter((p) => p.isOnSale && !p.isSoldOut);
}

/* ───────────── 카드 배지 (브랜드 줄 오른쪽 작은 알약) ───────────── */

export type ShopBadgeKind = 'sale' | 'point' | 'pickup';

export interface ShopBadge {
  kind: ShopBadgeKind;
  label: string;
}

/** 카드에 붙는 배지 최대 개수 — 브랜드 줄이 좁아 두 개까지만 (세일 > 적립 > 픽업 순) */
export const SHOP_CARD_BADGE_MAX = 2;

/**
 * 상품 카드의 혜택 배지 — B안 '글자 줄 배지' (2027-01-02 대표님 확정).
 *  · 세일 N% (라임 강조) · 적립 N% (무채색) · 픽업 가능 (무채색 + 핀) — 두 개까지, 우선순위 세일 → 적립 → 픽업.
 *  · 픽업은 매장 전체 설정(픽업 창고 주소가 있을 때)이고, 품절 상품에는 붙이지 않는다.
 */
export function shopProductBadges(
  p: Pick<ShopProduct, 'isOnSale' | 'discountPercent' | 'pointRate' | 'isSoldOut'> | null | undefined,
  pickupReady: boolean = false,
): ShopBadge[] {
  if (!p) return [];
  // 품절 상품 카드는 사진 위 「품절」 알약만 — 혜택 배지는 붙이지 않는다 (최종안 B · 2027-01-02)
  if (p.isSoldOut) return [];
  const out: ShopBadge[] = [];
  if (p.isOnSale && p.discountPercent > 0) out.push({ kind: 'sale', label: `세일 ${p.discountPercent}%` });
  if (p.pointRate > 0) out.push({ kind: 'point', label: `적립 ${p.pointRate}%` });
  if (pickupReady) out.push({ kind: 'pickup', label: '픽업 가능' });
  return out.slice(0, SHOP_CARD_BADGE_MAX);
}

/* ───────────── 최근 본 상품 ───────────── */

export const SHOP_RECENT_KEY = 'laim:shop:recent:v1';
export const SHOP_RECENT_MAX = 10;

function cleanSku(v: unknown): string {
  return typeof v === 'string' ? v.trim().toUpperCase().slice(0, 40) : '';
}

/** AsyncStorage 에서 읽은 문자열 → 최근 본 sku 목록 (최근 것이 앞 · 중복 제거 · 최대 10) */
export function parseRecentSkus(raw: string | null | undefined): string[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: string[] = [];
  for (const v of parsed) {
    const sku = cleanSku(v);
    if (!sku || out.includes(sku)) continue;
    out.push(sku);
    if (out.length >= SHOP_RECENT_MAX) break;
  }
  return out;
}

/** 최근 본 목록에 sku 를 맨 앞에 넣는다 — 이미 있으면 앞으로 옮기고, 10개를 넘으면 오래된 것부터 버린다 */
export function pushRecentSku(list: string[] | null | undefined, sku: string): string[] {
  const k = cleanSku(sku);
  if (!k) return [...(list || [])].slice(0, SHOP_RECENT_MAX);
  return [k, ...(list || []).filter((x) => cleanSku(x) && cleanSku(x) !== k)].slice(0, SHOP_RECENT_MAX);
}

/** 최근 본 sku 목록 → 지금 카탈로그에 있는 상품만 (목록 순서 유지) */
export function recentShopProducts(items: ShopProduct[], skus: string[] | null | undefined): ShopProduct[] {
  const bySku = new Map((items || []).map((p) => [p.sku, p]));
  const out: ShopProduct[] = [];
  for (const s of skus || []) {
    const p = bySku.get(cleanSku(s));
    if (p) out.push(p);
  }
  return out;
}

/* ───────────── 설정 (GET /api/shop/config) ───────────── */

export interface ShopPickupInfo {
  ready: boolean;
  address: string;
  guide: string;
  hours: string;
  lat: number;
  lng: number;
  /** 픽업 시간대 코드 — ['10-12', '12-14', '14-16', '16-18'] */
  slots: string[];
}

export interface ShopBannerInfo {
  active: boolean;
  text: string;
}

export interface ShopEventInfo {
  active: boolean;
  name: string;
  text: string;
}

export interface ShopBulkInfo {
  qty: number;
  percent: number;
  ruleText: string;
}

export interface ShopExtraShippingInfo {
  jeju: number;
  island: number;
}

export interface ShopFeedConfig {
  pickup: ShopPickupInfo;
  notice: ShopBannerInfo;
  event: ShopEventInfo;
  bulk: ShopBulkInfo;
  extraShipping: ShopExtraShippingInfo;
  defaultPointRate: number;
}

export const SHOP_FEED_CONFIG_EMPTY: ShopFeedConfig = {
  pickup: { ready: false, address: '', guide: '', hours: '', lat: 0, lng: 0, slots: [] },
  notice: { active: false, text: '' },
  event: { active: false, name: '', text: '' },
  bulk: { qty: 0, percent: 0, ruleText: '' },
  extraShipping: { jeju: 0, island: 0 },
  defaultPointRate: 0,
};

const txt = (v: unknown, max = 200): string => String(v == null ? '' : v).trim().slice(0, max);
const num = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

/** GET /api/shop/config → 앱이 쓰는 설정 (망가진 값·꺼진 배너는 빈 값으로 다듬는다) */
export function parseShopFeedConfig(raw: unknown): ShopFeedConfig {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const pick = (k: string) => (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k]) ? (o[k] as Record<string, unknown>) : {});
  const p = pick('pickup');
  const n = pick('notice');
  const e = pick('event');
  const b = pick('bulk');
  const x = pick('extraShipping');
  const address = txt(p.address, 200);
  const lat = num(p.lat, 0);
  const lng = num(p.lng, 0);
  const slotsRaw = Array.isArray(p.slots) ? (p.slots as unknown[]) : [];
  const slots = slotsRaw.map((s) => txt(s, 12)).filter(Boolean).slice(0, 12);
  const noticeText = txt(n.text, 300);
  const eventText = txt(e.text, 300);
  const eventName = txt(e.name, 80);
  const bulkQty = Math.max(0, Math.floor(num(b.qty, 0)));
  const bulkPercent = Math.max(0, Math.min(100, num(b.percent, 0)));
  return {
    pickup: {
      ready: p.ready === true && !!address,
      address,
      guide: txt(p.guide, 300),
      hours: txt(p.hours, 120),
      lat: Number.isFinite(lat) ? lat : 0,
      lng: Number.isFinite(lng) ? lng : 0,
      slots,
    },
    notice: { active: n.active === true && !!noticeText, text: noticeText },
    event: { active: e.active === true && (!!eventName || !!eventText), name: eventName, text: eventText },
    bulk: { qty: bulkQty, percent: bulkPercent, ruleText: txt(b.ruleText, 80) },
    extraShipping: {
      jeju: Math.max(0, Math.round(num(x.jeju, 0))),
      island: Math.max(0, Math.round(num(x.island, 0))),
    },
    defaultPointRate: Math.max(0, Math.min(100, Math.round(num(o.defaultPointRate, 0)))),
  };
}
