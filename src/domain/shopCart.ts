/**
 * 라임 자재 편집샵 — 장바구니 · 주문/견적 요청 폼 순수 로직 (2027-01-02)
 *
 *  · 장바구니는 기기 AsyncStorage `laim:shop:cart:v1` 에 `[{ sku, qty }]` 로 저장한다(앱을 껐다 켜도 유지).
 *  · 주문/견적 요청 폼 검증은 서버(functions/_lib/shop.ts validateShopOrder)와 같은 규칙·같은 문구다.
 *    (이름 2~40자 · 연락처 숫자 9~11자리 0으로 시작 · 이메일 형식(선택) · 업체명 60 · 현장 주소 200 · 메모 500)
 *  · 가격은 모두 참고가(예시) · 카드 결제 없음 · 계좌이체(무통장 입금)는 요청 접수 후 계좌 안내.
 *  · React Native 를 쓰지 않는 순수 모듈 — 단위 테스트 `tests/shopCart.test.mjs`.
 *  · 옵션(2027-01-02): 줄은 { sku, qty, options? } — 옵션이 다르면 같은 SKU 라도 별도 줄이다(cartLineKey).
 */

import { shopOptionKey, shopUnitPrice, type ShopOptionGroup, type ShopProduct } from './shopCatalog.ts';

/** 기기 안 장바구니 저장 키 (웹 쇼핑몰 localStorage 와 같은 이름이지만 서로 다른 저장소다) */
export const SHOP_CART_KEY = 'laim:shop:cart:v1';

/** 한 품목의 최대 수량 (서버 SHOP_ORDER_LIMITS.maxQtyPerLine) */
export const SHOP_MAX_QTY = 999;
/** 한 번에 요청할 수 있는 총 수량 (서버 maxTotalQty) */
export const SHOP_MAX_TOTAL_QTY = 2000;
/** 한 번에 담을 수 있는 품목 수 (서버 maxLines) */
export const SHOP_MAX_LINES = 40;

export interface ShopCartLine {
  sku: string;
  qty: number;
  /** 고른 옵션 { 그룹id: 선택지id } — 없으면 기본 옵션 */
  options?: Record<string, string>;
}

/** 망가진 옵션 값을 버리고 정렬된 { 그룹: 선택지 } 로 다듬는다 — 비어 있으면 undefined */
export function normalizeShopLineOptions(v: unknown): Record<string, string> | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const src = v as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const k of Object.keys(src).sort()) {
    const key = k.trim().slice(0, 40);
    const val = typeof src[k] === 'string' ? (src[k] as string).trim().slice(0, 60) : '';
    if (key && val) out[key] = val;
  }
  return Object.keys(out).length ? out : undefined;
}

/** 장바구니 한 줄의 저장 키 — 같은 SKU 라도 옵션이 다르면 다른 키(별도 줄)다 */
export function cartLineKey(line: { sku: string; options?: Record<string, string> | null } | null | undefined): string {
  const sku = normalizeSku(line?.sku);
  if (!sku) return '';
  return shopOptionKey(sku, normalizeShopLineOptions(line?.options));
}

/* ───────────── 장바구니 ───────────── */

function lineQty(v: unknown): number {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n < 1) return 0;
  return Math.min(SHOP_MAX_QTY, n);
}

function normalizeSku(v: unknown): string {
  return typeof v === 'string' ? v.trim().toUpperCase() : '';
}

/**
 * AsyncStorage 에서 읽은 문자열 → 장바구니 줄 목록.
 *  · 망가진 값 · 수량 1 미만 · 빈 sku 는 버린다.
 *  · 같은 sku 가 여러 번 있으면 수량을 합친다(최대 999).
 *  · knownSkus 를 주면 카탈로그에 없는 sku 는 버린다.
 */
export function parseShopCart(raw: string | null | undefined, knownSkus?: Iterable<string>): ShopCartLine[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const known = knownSkus
    ? new Set<string>(Array.from(knownSkus, (s) => String(s).trim().toUpperCase()))
    : null;
  const out: ShopCartLine[] = [];
  const index = new Map<string, number>();
  for (const it of parsed as unknown[]) {
    if (!it || typeof it !== 'object' || Array.isArray(it)) continue;
    const o = it as Record<string, unknown>;
    const sku = normalizeSku(o.sku);
    const qty = lineQty(o.qty);
    if (!sku || qty < 1) continue;
    if (known && !known.has(sku)) continue;
    const options = normalizeShopLineOptions(o.options);
    const key = cartLineKey({ sku, options });
    const at = index.get(key);
    if (at !== undefined) {
      out[at].qty = Math.min(SHOP_MAX_QTY, out[at].qty + qty);
    } else if (out.length < SHOP_MAX_LINES) {
      index.set(key, out.length);
      out.push(options ? { sku, qty, options } : { sku, qty });
    }
  }
  return out;
}

export function serializeShopCart(lines: ShopCartLine[]): string {
  const out: ShopCartLine[] = [];
  for (const l of (lines || []).slice(0, SHOP_MAX_LINES)) {
    const sku = normalizeSku(l?.sku);
    const qty = lineQty(l?.qty);
    if (!sku || qty <= 0) continue;
    const options = normalizeShopLineOptions(l?.options);
    out.push(options ? { sku, qty, options } : { sku, qty });
  }
  return JSON.stringify(out);
}

/** 담기 — 옵션까지 같은 줄이 있으면 수량을 더한다(최대 999). 옵션이 다르면 새 줄 */
export function cartAdd(lines: ShopCartLine[], sku: string, qty: number = 1, options?: Record<string, string> | null): ShopCartLine[] {
  const cur = lines || [];
  const skuKey = normalizeSku(sku);
  const add = lineQty(qty);
  if (!skuKey || add < 1) return cur;
  const opts = normalizeShopLineOptions(options);
  const key = cartLineKey({ sku: skuKey, options: opts });
  const at = cur.findIndex((l) => cartLineKey(l) === key);
  if (at >= 0) {
    return cur.map((l, i) => (i === at ? { ...l, qty: Math.min(SHOP_MAX_QTY, l.qty + add) } : l));
  }
  if (cur.length >= SHOP_MAX_LINES) return cur;
  return [...cur, opts ? { sku: skuKey, qty: add, options: opts } : { sku: skuKey, qty: add }];
}

/** 수량 바꾸기 — key 는 cartLineKey(줄) 또는 옵션 없는 줄의 SKU. 1 미만이면 장바구니에서 뺀다(최대 999) */
export function cartSetQty(lines: ShopCartLine[], key: string, qty: number): ShopCartLine[] {
  const cur = lines || [];
  const k = String(key ?? '').trim();
  if (!k) return cur;
  const ku = normalizeSku(k);
  const match = (l: ShopCartLine) => cartLineKey(l) === k || cartLineKey(l) === ku;
  if (!cur.some(match)) return cur;
  const n = lineQty(qty);
  if (n < 1) return cur.filter((l) => !match(l));
  return cur.map((l) => (match(l) ? { ...l, qty: n } : l));
}

export function cartRemove(lines: ShopCartLine[], key: string): ShopCartLine[] {
  const k = String(key ?? '').trim();
  if (!k) return lines || [];
  const ku = normalizeSku(k);
  return (lines || []).filter((l) => !(cartLineKey(l) === k || cartLineKey(l) === ku));
}

export function cartClear(): ShopCartLine[] {
  return [];
}

/** 담은 총 수량 (개수 배지 · 수량 합계) */
export function cartCount(lines: ShopCartLine[] | null | undefined): number {
  return (lines || []).reduce((s, l) => s + Math.max(0, Math.floor(Number(l.qty) || 0)), 0);
}

/** 장바구니 품목 수 (줄 수) */
export function cartLineCount(lines: ShopCartLine[] | null | undefined): number {
  return (lines || []).length;
}

/** 참고가 합계 — 카탈로그 단가 × 수량 (모르는 sku 는 0으로 센다 · 서버가 최종 합계를 다시 계산한다) */
export function cartSubtotal(
  lines: ShopCartLine[] | null | undefined,
  bySku: Record<string, { refPriceKrw: number; options?: ShopOptionGroup[] } | undefined> | null | undefined,
): number {
  return (lines || []).reduce((s, l) => {
    const p = bySku ? bySku[l.sku] : undefined;
    if (!p) return s;
    // 옵션 추가금까지 더한 단가 — 서버가 최종 합계를 다시 계산한다
    const unit = shopUnitPrice(p as ShopProduct, l.options);
    return s + unit * Math.max(0, Math.floor(Number(l.qty) || 0));
  }, 0);
}

/** 주문으로 보내기 전 한도 확인 — 문제가 없으면 null, 있으면 안내 문구 */
export function cartLimitError(lines: ShopCartLine[] | null | undefined): string | null {
  const cur = lines || [];
  if (cur.length === 0) return '장바구니가 비어 있어요. 자재를 하나 이상 담아 주세요.';
  if (cur.length > SHOP_MAX_LINES) return `한 번에 요청할 수 있는 품목은 ${SHOP_MAX_LINES}종까지예요.`;
  if (cartCount(cur) > SHOP_MAX_TOTAL_QTY) return `한 번에 요청할 수 있는 총 수량은 ${SHOP_MAX_TOTAL_QTY}개까지예요.`;
  return null;
}

/* ───────────── 주문/견적 요청 폼 ───────────── */

export type ShopOrderField = 'customerName' | 'phone' | 'email' | 'companyName' | 'siteAddress' | 'memo';

export const SHOP_ORDER_FIELDS: ShopOrderField[] = [
  'customerName',
  'phone',
  'email',
  'companyName',
  'siteAddress',
  'memo',
];

/** 주문 폼 칸 이름 — 필수값 안내 요약에 그대로 쓴다 (화면 라벨과 같은 말) */
export const SHOP_ORDER_FIELD_LABELS: Record<ShopOrderField, string> = {
  customerName: '이름',
  phone: '휴대폰 번호',
  email: '이메일',
  companyName: '업체명',
  siteAddress: '배송지 주소',
  memo: '요청 메모',
};

/** 비워 둘 수 없는 칸 — 비면 '필수 항목을 입력해 주세요' 로 안내한다 */
export const SHOP_ORDER_REQUIRED_FIELDS: ShopOrderField[] = ['customerName', 'phone'];

/**
 * 주문/견적 요청 접수 버튼을 눌렀을 때 버튼 위 요약 상자에 띄우는 문구.
 *  예) 이름·휴대폰이 비면 → '필수 항목을 입력해 주세요 · 이름, 휴대폰 번호'
 *      형식만 틀리면(이메일 등) → '입력한 내용을 확인해 주세요 · 이메일'
 *  오류가 없으면 ''.
 */
export function shopOrderErrorSummary(
  errors: Partial<Record<ShopOrderField, string>> | null | undefined,
  form?: Partial<ShopOrderForm> | null,
): string {
  const fields = SHOP_ORDER_FIELDS.filter((f) => !!(errors && errors[f]));
  if (fields.length === 0) return '';
  const names = fields.map((f) => SHOP_ORDER_FIELD_LABELS[f]).join(', ');
  const requiredEmpty = fields.filter(
    (f) => SHOP_ORDER_REQUIRED_FIELDS.includes(f) && !String(form ? form[f] ?? '' : '').trim(),
  );
  // form 을 주지 않으면 필수 칸 오류를 비어 있는 것으로 본다
  const treatAsRequired = form ? requiredEmpty.length > 0 : fields.some((f) => SHOP_ORDER_REQUIRED_FIELDS.includes(f));
  return treatAsRequired ? `필수 항목을 입력해 주세요 · ${names}` : `입력한 내용을 확인해 주세요 · ${names}`;
}

export interface ShopOrderForm {
  customerName: string;
  phone: string;
  email: string;
  companyName: string;
  siteAddress: string;
  memo: string;
}

export const SHOP_ORDER_FORM_EMPTY: ShopOrderForm = {
  customerName: '',
  phone: '',
  email: '',
  companyName: '',
  siteAddress: '',
  memo: '',
};

/** 서버 SHOP_ORDER_LIMITS 와 같은 값 */
export const SHOP_FORM_LIMITS = {
  nameMin: 2,
  nameMax: 40,
  phoneMinDigits: 9,
  phoneMaxDigits: 11,
  emailMax: 120,
  companyMax: 60,
  addressMax: 200,
  memoMax: 500,
} as const;

/** 휴대폰·유선 번호 숫자만 남긴다 (+82 → 0) — 서버 normalizeShopPhone 과 같은 규칙 */
export function shopPhoneDigits(raw: unknown): string {
  let digits = String(raw == null ? '' : raw).replace(/[^0-9]/g, '');
  if (digits.startsWith('82')) digits = `0${digits.slice(2)}`;
  return digits;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isShopEmail(v: string): boolean {
  const s = String(v ?? '').trim();
  return s.length <= SHOP_FORM_LIMITS.emailMax && EMAIL_RE.test(s);
}

export function isShopPhone(raw: unknown): boolean {
  const digits = shopPhoneDigits(raw);
  return (
    /^0\d+$/.test(digits) &&
    digits.length >= SHOP_FORM_LIMITS.phoneMinDigits &&
    digits.length <= SHOP_FORM_LIMITS.phoneMaxDigits
  );
}

function clean(v: unknown, max: number): string {
  return String(v == null ? '' : v)
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, max);
}

export interface ShopOrderFormValidation {
  ok: boolean;
  /** 다듬은 값 — phone 은 숫자만 남긴 형태 */
  value: ShopOrderForm;
  errors: Partial<Record<ShopOrderField, string>>;
  /** 화면에서 처음 짚어 줄 칸 */
  firstError: ShopOrderField | null;
}

/** 주문/견적 요청 폼 검증 — 서버 validateShopOrder 와 같은 규칙·같은 안내 문구 */
export function validateShopOrderForm(input: Partial<ShopOrderForm> | null | undefined): ShopOrderFormValidation {
  const raw = input && typeof input === 'object' ? input : {};
  const L = SHOP_FORM_LIMITS;
  const errors: Partial<Record<ShopOrderField, string>> = {};

  const customerName = clean(raw.customerName, L.nameMax + 20);
  if (customerName.length < L.nameMin) {
    errors.customerName = '주문하시는 분 이름을 2자 이상 입력해 주세요.';
  } else if (customerName.length > L.nameMax) {
    errors.customerName = `이름은 ${L.nameMax}자 이하로 입력해 주세요.`;
  }

  const phone = shopPhoneDigits(raw.phone);
  if (!isShopPhone(raw.phone)) {
    errors.phone = '연락처를 휴대폰 번호 형태로 정확히 입력해 주세요. (예: 010-1234-5678)';
  }

  const email = clean(raw.email, L.emailMax + 20);
  if (email && !isShopEmail(email)) {
    errors.email = '이메일 주소 형식을 확인해 주세요.';
  }

  const companyName = clean(raw.companyName, L.companyMax + 20);
  if (companyName.length > L.companyMax) {
    errors.companyName = `업체명은 ${L.companyMax}자 이하로 입력해 주세요.`;
  }

  const siteAddress = clean(raw.siteAddress, L.addressMax + 20);
  if (siteAddress.length > L.addressMax) {
    errors.siteAddress = `현장 주소는 ${L.addressMax}자 이하로 입력해 주세요.`;
  }

  const memo = clean(raw.memo, L.memoMax + 50);
  if (memo.length > L.memoMax) {
    errors.memo = `요청 메모는 ${L.memoMax}자 이하로 입력해 주세요.`;
  }

  const firstError = SHOP_ORDER_FIELDS.find((f) => !!errors[f]) ?? null;
  return {
    ok: firstError === null,
    value: { customerName, phone, email, companyName, siteAddress, memo },
    errors,
    firstError,
  };
}

/* ───────────── 결제 방법 (계좌이체 · 무통장 입금) ───────────── */

/**
 * 지금 고를 수 있는 결제 방법 — 계좌이체(무통장 입금)만.
 * 카드·간편결제는 통신판매업 변경신고·PG 연동 후에 연다(지금은 선택 불가).
 */
export type ShopPayMethod = 'bank_transfer';

export interface ShopPaymentChoice {
  method: ShopPayMethod;
  /** 입금자명 — 비어 있으면 주문자(이름)와 동일하게 본다 */
  depositorName?: string;
}

/** 서버로 보내는 메모 표식 — 예) `[결제: 계좌이체 / 입금자: 강경민]` (서버 스키마는 memo 하나 그대로) */
export function shopPaymentMemoTag(payment: {
  method?: ShopPayMethod;
  depositorName?: string;
  customerName?: string;
}): string {
  const dep =
    clean(payment?.depositorName, 40).replace(/\s+/g, ' ') ||
    clean(payment?.customerName, SHOP_FORM_LIMITS.nameMax).replace(/\s+/g, ' ');
  return `[결제: 계좌이체 / 입금자: ${dep || '주문자'}]`;
}

/**
 * 주문 메모 끝에 결제 정보를 붙인다 — 서버 `memo` 필드(최대 500자) 그대로, 스키마를 바꾸지 않는다.
 *  · 메모가 비어 있으면 표식만 남긴다.
 *  · 메모가 길면 표식이 잘리지 않게 앞쪽 메모만 잘라 전체를 500자 안에 맞춘다.
 */
export function shopOrderMemoWithPayment(
  memo: string,
  payment: ShopPaymentChoice & { customerName?: string },
): string {
  const tag = shopPaymentMemoTag(payment);
  const body = clean(memo, SHOP_FORM_LIMITS.memoMax + 100);
  const room = SHOP_FORM_LIMITS.memoMax - tag.length - 1; // 표식 앞 줄바꿈 한 글자
  if (room <= 0) return tag.slice(0, SHOP_FORM_LIMITS.memoMax);
  const kept = body.length > room ? body.slice(0, room).trimEnd() : body;
  return kept ? `${kept}\n${tag}` : tag;
}

export interface ShopOrderPayload {
  items: { sku: string; qty: number; options?: Record<string, string> }[];
  customerName: string;
  phone: string;
  email: string;
  companyName: string;
  siteAddress: string;
  memo: string;
  /** 증빙 (세금계산서 · 현금영수증) — 2027-01-02 · 0043. 신청 안 함이면 { type:'none' } */
  receipt?: { type: string; bizNo?: string; bizName?: string; email?: string; cashIdentify?: string; cashUsage?: string };
  /** 받는 방법 · 수령 희망일 · 픽업 시간대 · 쿠폰 (2027-01-02 · 0048~0053) */
  deliveryType?: 'courier' | 'pickup';
  desiredDate?: string;
  pickupTime?: string;
  couponCode?: string;
}

/** 주문에 함께 보내는 받는 방법 · 수령 희망일 · 픽업 시간대 · 쿠폰 */
export interface ShopOrderCheckoutPayload {
  deliveryType?: 'courier' | 'pickup';
  desiredDate?: string;
  pickupTime?: string;
  couponCode?: string;
}

/**
 * POST /api/shop/orders 로 보낼 본문 — 가격·합계는 보내지 않는다(서버가 카탈로그로 다시 계산).
 *  · payment 를 주면 계좌이체 결제 표식을 memo 끝에 붙인다(새 필드 없음 · 서버 스키마 그대로).
 */
export function shopOrderPayload(
  lines: ShopCartLine[],
  form: ShopOrderForm,
  payment?: ShopPaymentChoice | null,
  receipt?: ShopOrderPayload['receipt'] | null,
  checkout?: ShopOrderCheckoutPayload | null,
): ShopOrderPayload {
  const customerName = clean(form.customerName, SHOP_FORM_LIMITS.nameMax);
  const baseMemo = clean(form.memo, SHOP_FORM_LIMITS.memoMax);
  const memo = payment ? shopOrderMemoWithPayment(baseMemo, { ...payment, customerName }) : baseMemo;
  const body: ShopOrderPayload = {
    items: (lines || [])
      .filter((l) => l && l.sku && Number(l.qty) >= 1)
      .map((l) => {
        const qty = Math.min(SHOP_MAX_QTY, Math.floor(Number(l.qty)));
        const options = normalizeShopLineOptions(l.options);
        return options ? { sku: l.sku, qty, options } : { sku: l.sku, qty };
      }),
    customerName,
    phone: shopPhoneDigits(form.phone),
    email: clean(form.email, SHOP_FORM_LIMITS.emailMax),
    companyName: clean(form.companyName, SHOP_FORM_LIMITS.companyMax),
    siteAddress: clean(form.siteAddress, SHOP_FORM_LIMITS.addressMax),
    memo,
  };
  // 증빙은 줄 때만 싣는다 — 없으면 예전 본문 모양 그대로(기존 호출·테스트 호환)
  if (receipt && receipt.type && receipt.type !== 'none') body.receipt = receipt;
  // 받는 방법 · 픽업 · 쿠폰 — checkout 을 줄 때만 싣는다
  if (checkout) {
    const deliveryType = checkout.deliveryType === 'pickup' ? 'pickup' : 'courier';
    body.deliveryType = deliveryType;
    const desiredDate = clean(checkout.desiredDate, 10);
    if (desiredDate) body.desiredDate = desiredDate;
    if (deliveryType === 'pickup') {
      const pickupTime = clean(checkout.pickupTime, 12);
      if (pickupTime) body.pickupTime = pickupTime;
    }
    const couponCode = clean(checkout.couponCode, 24).toUpperCase();
    if (couponCode) body.couponCode = couponCode;
  }
  return body;
}
