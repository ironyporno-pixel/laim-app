/**
 * 라임 자재 편집샵 — 카탈로그(상품 · 카테고리) 순수 모듈 (2027-01-02)
 *
 *  · GET /api/shop/products 응답을 앱 화면이 쓰는 모양으로 다듬는다(깨진 값은 조용히 버린다).
 *  · 상품 사진은 API 가 상대 경로(`/shop/img/...`)로 내려 주므로 https://laim.co.kr 기준 절대 주소로 바꾼다.
 *  · 검색 · 카테고리 필터는 웹 자재 편집샵(shop.js)과 같은 규칙 — 공백으로 나눈 검색어가 모두 들어 있어야 한다.
 *  · 가격은 모두 참고가(예시) · 카드 결제 없음 · 계좌이체(무통장 입금)는 요청 접수 후 계좌 안내.
 *  · React Native 를 쓰지 않는 순수 모듈 — 단위 테스트 `tests/shopCart.test.mjs`.
 */

/** 상품 사진 같은 상대 경로의 기준 주소 (앱 API 도 같은 주소를 쓴다) */
export const SHOP_WEB_BASE = 'https://laim.co.kr';

/** 카테고리 필터에서 '전체'를 뜻하는 키 */
export const SHOP_ALL_CATEGORY = 'all';

/** 서버가 notice 를 안 내려줄 때 쓰는 문구 (functions/_lib/shop.ts 와 같은 글) */
export const SHOP_PRICE_NOTICE = '참고가(예시) 기준 · 확정 견적 별도 안내';
export const SHOP_PAYMENT_NOTE =
  '아직 온라인 결제는 받지 않습니다. 요청을 주시면 확인 후 확정 견적과 입금·배송 방법을 안내드립니다.';

/**
 * 무통장 입금(계좌이체) 계좌 안내 — 2027-01-02 대표님 "pg는 아니고 계좌이체만이라도 넣고"
 *
 *  · 지금은 계좌가 정해지지 않아 bankName · accountNumber 가 비어 있다(임의·가짜 계좌 금지).
 *    실제 계좌가 정해지면 이 두 값만 채우면 화면이 그대로 그 계좌를 보여 준다.
 *  · 비어 있으면 화면은 "주문 접수 후 입금 계좌를 안내해 드려요" 로 정직하게 안내한다.
 */
export const SHOP_BANK_INFO = {
  bankName: '',
  accountNumber: '',
  accountHolder: '주식회사 아무것도두려워말라',
} as const;

/** 서버 GET /api/shop/config 의 bank → ShopBankInfo (망가진 값은 빈 계좌로) */
export function parseShopBankInfo(raw: unknown): ShopBankInfo {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const str = (v: unknown, max: number) => String(v == null ? '' : v).trim().slice(0, max);
  const bankName = str(o.bankName, 40);
  const accountNumber = str(o.accountNumber, 40);
  if (!bankName || !accountNumber) return { ...SHOP_BANK_INFO };
  return {
    bankName,
    accountNumber,
    accountHolder: str(o.accountHolder, 40) || SHOP_BANK_INFO.accountHolder,
  };
}

/** 계좌가 아직 비어 있을 때의 안내 문구 */
export const SHOP_BANK_EMPTY_TEXT = '주문 접수 후 입금 계좌를 안내해 드려요';
/** 계좌이체 항목 아래 한 줄 — 계좌가 비어 있으면 이렇게 정직하게 표시한다 */
export const SHOP_BANK_PENDING_TEXT = '입금 계좌 준비 중 · 접수 시 안내';

export interface ShopBankInfo {
  bankName: string;
  accountNumber: string;
  accountHolder: string;
}

/** 계좌를 안내할 수 있는 상태인가 — 은행명·계좌번호가 모두 있어야 한다 */
export function shopBankInfoReady(info: ShopBankInfo | null | undefined = SHOP_BANK_INFO): boolean {
  return !!(info && String(info.bankName || '').trim() && String(info.accountNumber || '').trim());
}

/** 화면에 보여 줄 계좌 안내 — 비어 있으면 "주문 접수 후 입금 계좌를 안내해 드려요" */
export function shopBankInfoText(info: ShopBankInfo | null | undefined = SHOP_BANK_INFO): string {
  if (!info || !shopBankInfoReady(info)) return SHOP_BANK_EMPTY_TEXT;
  const holder = String(info.accountHolder || '').trim();
  return `${String(info.bankName).trim()} ${String(info.accountNumber).trim()}${holder ? ` (${holder})` : ''}`;
}

/* ───────────── 배송비 · 무료배송 기준 (2027-01-02 · 0043) ───────────── */

export interface ShopShippingInfo {
  /** 기본 배송비(원) — 0 이면 배송비 없음 */
  shippingFeeKrw: number;
  /** 이 금액 이상 상품 금액이면 무료배송 — 0 이면 기준 없음 */
  freeShippingThresholdKrw: number;
}

/** 서버 GET /api/shop/config 의 shipping 이 없을 때의 기본값 (서버 SHOP_SHIPPING_DEFAULTS 와 같다) */
export const SHOP_SHIPPING_DEFAULT: ShopShippingInfo = { shippingFeeKrw: 3000, freeShippingThresholdKrw: 100000 };

function moneyIn(v: unknown, fallback: number, max: number): number {
  if (v === undefined || v === null || v === '') return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  const r = Math.round(n);
  return r < 0 || r > max ? fallback : r;
}

/** GET /api/shop/config 의 shipping → 앱 배송비 설정 (망가진 값은 기본값) */
export function parseShopShipping(raw: unknown): ShopShippingInfo {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    shippingFeeKrw: moneyIn(o.shippingFeeKrw, SHOP_SHIPPING_DEFAULT.shippingFeeKrw, 1_000_000),
    freeShippingThresholdKrw: moneyIn(
      o.freeShippingThresholdKrw,
      SHOP_SHIPPING_DEFAULT.freeShippingThresholdKrw,
      10_000_000,
    ),
  };
}

export interface ShopShippingSummary {
  /** 상품 금액 합계 */
  itemsSubtotalKrw: number;
  /** 배송비 (무료면 0) */
  shippingFeeKrw: number;
  /** 총 결제 금액 = 상품 금액 + 배송비 */
  totalKrw: number;
  freeShippingThresholdKrw: number;
  /** 무료배송까지 남은 금액 — 이미 무료거나 기준이 없으면 0 */
  freeShippingRemainingKrw: number;
  isFreeShipping: boolean;
}

/** 상품 금액 → 배송비 · 총 결제 금액 (서버 shopShippingSummary 와 같은 규칙 — 화면 표시용, 최종은 서버가 다시 계산) */
export function shopShippingSummary(itemsSubtotalKrw: number, shipping?: ShopShippingInfo | null): ShopShippingSummary {
  const s = parseShopShipping(shipping);
  const items = Math.max(0, Math.round(Number(itemsSubtotalKrw) || 0));
  let fee = 0;
  if (s.shippingFeeKrw > 0 && !(s.freeShippingThresholdKrw > 0 && items >= s.freeShippingThresholdKrw)) fee = s.shippingFeeKrw;
  const remaining = fee > 0 && s.freeShippingThresholdKrw > 0 ? Math.max(0, s.freeShippingThresholdKrw - items) : 0;
  return {
    itemsSubtotalKrw: items,
    shippingFeeKrw: fee,
    totalKrw: items + fee,
    freeShippingThresholdKrw: s.freeShippingThresholdKrw,
    freeShippingRemainingKrw: remaining,
    isFreeShipping: fee === 0,
  };
}

/** 배송비 안내 한 줄 — 무료면 '무료배송', 남았으면 '무료배송까지 48,000원', 기준 없으면 '' */
export function shopShippingHint(sum: ShopShippingSummary | null | undefined): string {
  if (!sum) return '';
  if (sum.isFreeShipping) return '무료배송';
  if (sum.freeShippingRemainingKrw > 0) {
    return `무료배송까지 ${Math.round(sum.freeShippingRemainingKrw).toLocaleString('ko-KR')}원`;
  }
  return '';
}

export interface ShopProductDetail {
  label: string;
  value: string;
}

/** 선택지 — 추가금 priceDeltaKrw (0 또는 +금액). 첫 선택지가 기본값(추가금 0). */
export interface ShopOptionChoice {
  id: string;
  label: string;
  priceDeltaKrw: number;
}

export interface ShopOptionGroup {
  id: string;
  label: string;
  choices: ShopOptionChoice[];
}

export interface ShopProduct {
  sku: string;
  category: string;
  categoryLabel: string;
  brand: string;
  name: string;
  spec: string;
  unit: string;
  /** 참고가(예시) — 원 */
  refPriceKrw: number;
  leadTime: string;
  /** `/shop/img/...` 상대 경로 (표시할 때 shopImageUrl 로 절대 주소) */
  image: string;
  isSamplePrice: boolean;
  description: string;
  details: ShopProductDetail[];
  /** 선택 그룹(마감·색상·규격…) — 옵션이 없는 상품은 빈 배열 (2027-01-02) */
  options: ShopOptionGroup[];
  /** 품절 — 목록에 남아 있지만 담기·바로구매·주문 불가 (2027-01-02 · 0043) */
  isSoldOut: boolean;
  /** 정가(할인 전) — 기간 한정 세일이 없으면 기준가와 같다 (10차 · 0052) */
  listPriceKrw: number;
  /** 지금 실제 판매 단가 — 세일 중이면 할인가, 아니면 기준가 (옵션 추가금 별도) */
  sellingPriceKrw: number;
  /** 기간 한정 세일 중인지 */
  isOnSale: boolean;
  /** 할인율 % (세일 중일 때만 1 이상) */
  discountPercent: number;
  /** 세일 이름 (예 '겨울 시공 특가') */
  saleLabel: string;
  /** 적립률 % — 0 이면 적립 없음 (11차 · 0053) */
  pointRate: number;
  /** 재고 수량 — null 이면 무제한 (11차 · 0051) */
  stock: number | null;
  /** 업체(공급사) id · 이름 — null 이면 라임 직판(PB) (12차 · 0047) */
  vendorId: string | null;
  vendorName: string | null;
}

export interface ShopCategory {
  key: string;
  label: string;
  en: string;
  brands: string;
  blurb: string;
  image: string;
  count: number;
}

export interface ShopCatalog {
  items: ShopProduct[];
  categories: ShopCategory[];
  bySku: Record<string, ShopProduct>;
  notice: string;
  paymentNote: string;
  version: string;
}

function text(v: unknown, max = 200): string {
  return String(v == null ? '' : v)
    .trim()
    .slice(0, max);
}

function int(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/** `/shop/img/p-hw-01.webp` → `https://laim.co.kr/shop/img/p-hw-01.webp` (이미 절대 주소면 그대로) */
export function shopImageUrl(path: unknown): string {
  const s = text(path, 700000);
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  // 리뷰 사진 — 기기에서 고른 data:image(작게 줄인 사진) · 미리보기 blob: 은 그대로 쓴다 (2027-01-02 · 6차)
  if (/^(data:image\/|blob:)/i.test(s)) return s;
  return `${SHOP_WEB_BASE}${s.startsWith('/') ? '' : '/'}${s}`;
}

/** '세트(좌우 1쌍)' → '세트' — 가격 옆 단위 표기 (웹 shop.js unitShort 와 같은 규칙) */
export function shopUnitShort(unit: unknown): string {
  return text(unit, 40).split('(')[0].trim();
}

function parseDetail(raw: unknown): ShopProductDetail | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const label = text(o.label, 40);
  const value = text(o.value, 200);
  if (!label || !value) return null;
  return { label, value };
}

function parseOptionGroup(raw: unknown): ShopOptionGroup | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const id = text(o.id, 40);
  const label = text(o.label, 40);
  if (!id || !label) return null;
  const rawChoices = Array.isArray(o.choices) ? (o.choices as unknown[]) : [];
  const choices: ShopOptionChoice[] = [];
  const seenC = new Set<string>();
  for (const c of rawChoices) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) continue;
    const co = c as Record<string, unknown>;
    const cid = text(co.id, 60);
    const clabel = text(co.label, 60);
    if (!cid || !clabel || seenC.has(cid)) continue;
    seenC.add(cid);
    const delta = Number(co.priceDeltaKrw);
    choices.push({ id: cid, label: clabel, priceDeltaKrw: Number.isFinite(delta) && delta > 0 ? Math.round(delta) : 0 });
    if (choices.length >= 20) break;
  }
  if (choices.length === 0) return null;
  return { id, label, choices };
}

function parseProduct(raw: unknown): ShopProduct | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const sku = text(o.sku, 40).toUpperCase();
  const name = text(o.name, 160);
  if (!sku || !name) return null;
  const detailsRaw = Array.isArray(o.details) ? (o.details as unknown[]) : [];
  const optionsRaw = Array.isArray(o.options) ? (o.options as unknown[]) : [];
  const options: ShopOptionGroup[] = [];
  const seenG = new Set<string>();
  for (const g of optionsRaw) {
    const grp = parseOptionGroup(g);
    if (!grp || seenG.has(grp.id)) continue;
    seenG.add(grp.id);
    options.push(grp);
    if (options.length >= 10) break;
  }
  const category = text(o.category, 40);
  const refPriceKrw = int(o.refPriceKrw);
  const listRaw = int(o.listPriceKrw);
  const listPriceKrw = listRaw > 0 ? listRaw : refPriceKrw;
  const sellRaw = int(o.sellingPriceKrw);
  const sellingPriceKrw = sellRaw > 0 ? sellRaw : refPriceKrw;
  // 세일은 서버가 기간까지 따져 isOnSale 로 내려 준다 — 할인가가 정가보다 싼 경우에만 켠다
  const isOnSale = (o.isOnSale === true || o.isOnSale === 1 || o.isOnSale === '1') && sellingPriceKrw < listPriceKrw;
  const discountRaw = int(o.discountPercent);
  const discountPercent = isOnSale ? discountRaw || Math.round(((listPriceKrw - sellingPriceKrw) / listPriceKrw) * 100) : 0;
  const pointRaw = Number(o.pointRate);
  const pointRate = Number.isFinite(pointRaw) && pointRaw > 0 ? Math.min(100, Math.round(pointRaw)) : 0;
  const stockRaw = o.stock;
  const stock = stockRaw === null || stockRaw === undefined || stockRaw === '' ? null : Math.max(0, Math.floor(Number(stockRaw) || 0));
  const vendorId = text(o.vendorId, 40) || null;
  const vendorName = vendorId ? text(o.vendorName, 80) || null : null;
  const soldOut = o.isSoldOut === true || o.isSoldOut === 1 || o.isSoldOut === '1' || (stock !== null && stock <= 0);
  return {
    sku,
    category,
    categoryLabel: text(o.categoryLabel, 40) || category,
    brand: text(o.brand, 60),
    name,
    spec: text(o.spec, 160),
    unit: text(o.unit, 24) || '개',
    refPriceKrw,
    leadTime: text(o.leadTime, 40),
    image: text(o.image, 300),
    isSamplePrice: o.isSamplePrice !== false,
    description: text(o.description, 600),
    details: detailsRaw.map(parseDetail).filter((d): d is ShopProductDetail => d !== null),
    options,
    isSoldOut: soldOut,
    listPriceKrw,
    sellingPriceKrw: isOnSale ? sellingPriceKrw : refPriceKrw,
    isOnSale,
    discountPercent,
    saleLabel: text(o.saleLabel, 40),
    pointRate,
    stock,
    vendorId,
    vendorName,
  };
}

function parseCategory(raw: unknown): ShopCategory | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const key = text(o.key, 40);
  if (!key) return null;
  return {
    key,
    label: text(o.label, 40) || key,
    en: text(o.en, 60),
    brands: text(o.brands, 200),
    blurb: text(o.blurb, 300),
    image: text(o.image, 300),
    count: int(o.count),
  };
}

/** GET /api/shop/products 응답 → 앱 카탈로그. 형식이 어긋나면 빈 카탈로그 */
export function parseShopCatalog(raw: unknown): ShopCatalog {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const seen = new Set<string>();
  const items: ShopProduct[] = [];
  const rawItems = Array.isArray(o.items) ? (o.items as unknown[]) : [];
  for (const it of rawItems) {
    const p = parseProduct(it);
    if (!p || seen.has(p.sku)) continue;
    seen.add(p.sku);
    items.push(p);
    if (items.length >= 200) break;
  }

  const categories: ShopCategory[] = [];
  const seenCat = new Set<string>();
  const rawCats = Array.isArray(o.categories) ? (o.categories as unknown[]) : [];
  for (const c of rawCats) {
    const cat = parseCategory(c);
    if (!cat || seenCat.has(cat.key)) continue;
    seenCat.add(cat.key);
    // 개수는 실제 상품 목록 기준으로 다시 센다 — 목록과 숫자가 어긋나지 않게
    cat.count = items.filter((p) => p.category === cat.key).length;
    categories.push(cat);
  }

  const bySku: Record<string, ShopProduct> = {};
  for (const p of items) bySku[p.sku] = p;

  return {
    items,
    categories,
    bySku,
    notice: text(o.notice, 120) || SHOP_PRICE_NOTICE,
    paymentNote: text(o.paymentNote, 400) || SHOP_PAYMENT_NOTE,
    version: text(o.version, 40),
  };
}

/**
 * 카테고리 필터 + 검색 — 웹 shop.js 의 filteredProducts 와 같은 규칙.
 *  · category 가 'all'(또는 빈 값)이면 모든 카테고리
 *  · query 는 대소문자 무시, 공백으로 나눈 검색어가 모두 브랜드·상품명·규격·분류·설명·SKU 안에 있어야 한다
 */
export function filterShopProducts(
  items: ShopProduct[],
  category: string = SHOP_ALL_CATEGORY,
  query: string = '',
): ShopProduct[] {
  const cat = category || SHOP_ALL_CATEGORY;
  const words = String(query ?? '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  return (items || []).filter((p) => {
    if (cat !== SHOP_ALL_CATEGORY && p.category !== cat) return false;
    if (words.length === 0) return true;
    const hay = [p.brand, p.name, p.spec, p.categoryLabel, p.description, p.sku].join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export function shopCategoryByKey(catalog: ShopCatalog | null | undefined, key: string): ShopCategory | null {
  if (!catalog) return null;
  return catalog.categories.find((c) => c.key === key) ?? null;
}


/* ───────────── 옵션 선택 · 추가금 (2027-01-02) ───────────── */

/** 기본 옵션 — 모든 그룹의 첫 선택지 */
export function shopDefaultOptions(product: ShopProduct | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const g of product?.options || []) {
    if (g.choices.length > 0) out[g.id] = g.choices[0].id;
  }
  return out;
}

/** 고른 옵션을 상품의 그룹 기준으로 다듬는다 — 빠진 그룹은 기본값, 모르는 그룹·선택지는 버린다 */
export function shopNormalizeOptions(
  product: ShopProduct | null | undefined,
  selection: Record<string, unknown> | null | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const g of product?.options || []) {
    if (g.choices.length === 0) continue;
    const raw = selection && typeof selection === 'object' ? selection[g.id] : undefined;
    const found = typeof raw === 'string' ? g.choices.find((c) => c.id === raw) : undefined;
    out[g.id] = (found ?? g.choices[0]).id;
  }
  return out;
}

/** 고른 선택지의 그룹 목록 — [{ groupId, groupLabel, choiceId, choiceLabel, priceDeltaKrw }] */
export function shopSelectedOptions(
  product: ShopProduct | null | undefined,
  selection: Record<string, unknown> | null | undefined,
) {
  const sel = shopNormalizeOptions(product, selection);
  const out: Array<{ groupId: string; groupLabel: string; choiceId: string; choiceLabel: string; priceDeltaKrw: number }> = [];
  for (const g of product?.options || []) {
    const c = g.choices.find((x) => x.id === sel[g.id]);
    if (!c) continue;
    out.push({ groupId: g.id, groupLabel: g.label, choiceId: c.id, choiceLabel: c.label, priceDeltaKrw: Math.max(0, c.priceDeltaKrw || 0) });
  }
  return out;
}

/** 옵션 추가금 합계 (단가에 더하는 금액) */
export function shopOptionDelta(product: ShopProduct | null | undefined, selection: Record<string, unknown> | null | undefined): number {
  return shopSelectedOptions(product, selection).reduce((s, o) => s + o.priceDeltaKrw, 0);
}

/** 지금 판매 단가(옵션 제외) — 세일 중이면 할인가, 아니면 기준가. sellingPriceKrw 가 없는 옛 값은 refPriceKrw */
export function shopBasePrice(product: Partial<ShopProduct> | null | undefined): number {
  if (!product) return 0;
  const sell = Number(product.sellingPriceKrw);
  if (Number.isFinite(sell) && sell > 0) return Math.round(sell);
  return Math.max(0, Number(product.refPriceKrw) || 0);
}

/** 옵션을 고른 단가 — 판매 단가(세일 중이면 할인가) + 옵션 추가금 (서버 priceShopOrder 와 같은 규칙) */
export function shopUnitPrice(product: ShopProduct | null | undefined, selection?: Record<string, unknown> | null): number {
  if (!product) return 0;
  return shopBasePrice(product) + shopOptionDelta(product, selection);
}

/** 남은 재고로 이 수량을 살 수 있는지 — 재고가 null(무제한)이면 항상 여유. 부족하면 남은 수량을 돌려준다 */
export function shopStockShortage(product: ShopProduct | null | undefined, qty: number): { ok: boolean; left: number | null } {
  if (!product) return { ok: true, left: null };
  const stock = product.stock;
  if (stock === null || stock === undefined) return { ok: true, left: null };
  const n = Math.max(0, Math.floor(Number(stock) || 0));
  return { ok: (Math.floor(Number(qty) || 0) || 0) <= n, left: n };
}

/** '마감: 무광 블랙 (+2,000원) · 규격: 256mm' — 주문 줄·장바구니에 보이는 옵션 글자 (서버와 같은 규칙) */
export function shopOptionText(product: ShopProduct | null | undefined, selection: Record<string, unknown> | null | undefined): string {
  return shopSelectedOptions(product, selection)
    .map((o) => `${o.groupLabel}: ${o.choiceLabel}${o.priceDeltaKrw > 0 ? ` (+${o.priceDeltaKrw.toLocaleString('ko-KR')}원)` : ''}`)
    .join(' · ');
}

/** 옵션까지 같은지를 비교하는 키 — 서버 shopLineOptionKey 와 같은 규칙 (정렬된 그룹=선택지) */
export function shopOptionKey(sku: string, selection: Record<string, string> | null | undefined): string {
  const parts = Object.entries(selection || {})
    .filter(([, v]) => typeof v === 'string' && v !== '')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`);
  return parts.length ? `${sku}#${parts.join('&')}` : sku;
}
