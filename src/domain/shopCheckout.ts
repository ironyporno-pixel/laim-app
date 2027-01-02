/**
 * 라임 자재 편집샵 — 주문 폼 확장(받는 방법 · 수령 희망일 · 픽업 시간대 · 쿠폰 · 미리보기) 순수 모듈 (2027-01-02)
 *
 *  · 서버 `POST /api/shop/coupons/preview` 와 `POST /api/shop/orders` 가 같은 계산을 한다.
 *    화면은 미리보기 응답을 그대로 보여 주고, 최종 금액은 주문 접수 때 서버가 다시 계산한다.
 *  · React Native 를 쓰지 않는 순수 모듈 — 단위 테스트 `tests/shopCheckout.test.mjs`.
 */

import type { ShopCartLine } from './shopCart.ts';

/* ───────────── 받는 방법 ───────────── */

export type ShopDeliveryType = 'courier' | 'pickup';

export interface ShopDeliveryOption {
  key: ShopDeliveryType;
  label: string;
  desc: string;
}

export const SHOP_DELIVERY_OPTIONS: ShopDeliveryOption[] = [
  { key: 'courier', label: '택배 배송', desc: '집 · 현장으로 받아요' },
  { key: 'pickup', label: '현장 직접 방문 픽업', desc: '배송비 0원 · 창고에서 찾아가요' },
];

export function shopDeliveryLabel(v: unknown): string {
  return v === 'pickup' ? '현장 직접 방문 픽업' : '택배 배송';
}

/** 픽업 시간대 — 서버 SHOP_PICKUP_SLOTS 와 같은 코드·순서 */
export const SHOP_PICKUP_SLOTS: { code: string; label: string }[] = [
  { code: '10-12', label: '10~12시' },
  { code: '12-14', label: '12~14시' },
  { code: '14-16', label: '14~16시' },
  { code: '16-18', label: '16~18시' },
];

export function shopPickupSlotLabel(code: string | null | undefined): string {
  const c = String(code ?? '').trim();
  return SHOP_PICKUP_SLOTS.find((s) => s.code === c)?.label ?? c;
}

/** 서버 config.pickup.slots 가 내려오면 그 코드만 남기고 라벨을 붙인다 (없으면 기본 4개) */
export function shopPickupSlots(codes?: string[] | null): { code: string; label: string }[] {
  const list = Array.isArray(codes) && codes.length ? codes : SHOP_PICKUP_SLOTS.map((s) => s.code);
  return list.map((code) => ({ code, label: shopPickupSlotLabel(code) || code }));
}

/* ───────────── 수령 희망일 (KST 오늘 기준) ───────────── */

/** KST(UTC+9) 기준 오늘 'YYYY-MM-DD' — 서버 shopDateKst 와 같은 규칙 */
export function shopKstToday(now: number = Date.now()): string {
  const k = new Date(now + 9 * 3600_000);
  return k.toISOString().slice(0, 10);
}

/** 'YYYY-MM-DD' 를 하루 더하거나 뺀 날짜 (달력 계산) */
export function shopAddDays(ymd: string, delta: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd ?? ''));
  if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + Math.trunc(delta)));
  return d.toISOString().slice(0, 10);
}

/** 'YYYY-MM-DD' 가 실제 있는 날짜인지 */
export function isValidShopDate(v: unknown): boolean {
  const s = String(v ?? '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** 수령 희망일 오류 — 없으면 '' (택배는 비워도 되고, 픽업은 필수) */
export function shopDesiredDateError(v: string | null | undefined, today: string): string {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (!isValidShopDate(s)) return '수령 희망일은 날짜로 골라 주세요.';
  if (s < today) return '수령 희망일은 오늘 이후 날짜로 골라 주세요.';
  return '';
}

/** 날짜 칩에 쓰는 짧은 이름 — 오늘/내일/모레, 그 밖에는 '1/5 (화)' */
export function shopDateShortLabel(ymd: string, today: string): string {
  const s = String(ymd ?? '');
  if (!isValidShopDate(s)) return '';
  if (s === today) return '오늘';
  if (s === shopAddDays(today, 1)) return '내일';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)!;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const dow = ['일', '월', '화', '수', '목', '금', '토'][d.getUTCDay()];
  return `${Number(m[2])}/${Number(m[3])} (${dow})`;
}

/** 수령 희망일 날짜 칩 — 오늘부터 7일 (오늘은 고를 수 있다 · 서버도 오늘 >= 오늘 허용) */
export function shopDateChoices(today: string, days = 7): { ymd: string; label: string }[] {
  const out: { ymd: string; label: string }[] = [];
  for (let i = 0; i < Math.max(1, days); i++) {
    const ymd = shopAddDays(today, i);
    if (ymd) out.push({ ymd, label: shopDateShortLabel(ymd, today) });
  }
  return out;
}

/* ───────────── 쿠폰 코드 ───────────── */

/** 쿠폰 코드 다듬기 — 공백 제거 · 영문 대문자 · 24자 (서버 normalizeCouponCode 와 같은 규칙) */
export function normalizeShopCouponCode(v: unknown): string {
  return String(v ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
}

/* ───────────── 미리보기 (POST /api/shop/coupons/preview) ───────────── */

export interface ShopPreview {
  ok: true;
  itemsSubtotalKrw: number;
  bulkDiscountKrw: number;
  bulkRuleText: string;
  couponCode: string;
  couponName: string;
  couponDiscountKrw: number;
  totalDiscountKrw: number;
  finalGoodsKrw: number;
  shippingFeeKrw: number;
  extraShippingFeeKrw: number;
  extraShippingRegion: string;
  extraShippingRegionLabel: string;
  totalKrw: number;
  isFreeShipping: boolean;
  freeShippingThresholdKrw: number;
  freeShippingRemainingKrw: number;
  deliveryType: ShopDeliveryType;
  estimatedPoints: number;
  pointsNote: string;
  lines: { sku: string; qty: number; unitRefPriceKrw: number; lineRefPriceKrw: number; lineNetAmountKrw: number }[];
}

const n0 = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};

/** 미리보기 응답 → 화면용 (어긋난 값은 0으로) */
export function parseShopPreview(raw: unknown): ShopPreview | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (o.ok !== true) return null;
  const linesRaw = Array.isArray(o.lines) ? (o.lines as unknown[]) : [];
  const lines = linesRaw
    .map((l) => {
      if (!l || typeof l !== 'object' || Array.isArray(l)) return null;
      const x = l as Record<string, unknown>;
      const sku = String(x.sku ?? '').trim().toUpperCase();
      if (!sku) return null;
      return {
        sku,
        qty: n0(x.qty),
        unitRefPriceKrw: n0(x.unitRefPriceKrw),
        lineRefPriceKrw: n0(x.lineRefPriceKrw),
        lineNetAmountKrw: n0(x.lineNetAmountKrw),
      };
    })
    .filter((l): l is ShopPreview['lines'][number] => l !== null);
  return {
    ok: true,
    itemsSubtotalKrw: n0(o.itemsSubtotalKrw),
    bulkDiscountKrw: n0(o.bulkDiscountKrw),
    bulkRuleText: String(o.bulkRuleText ?? '').trim().slice(0, 80),
    couponCode: String(o.couponCode ?? '').trim().slice(0, 24),
    couponName: String(o.couponName ?? '').trim().slice(0, 80),
    couponDiscountKrw: n0(o.couponDiscountKrw),
    totalDiscountKrw: n0(o.totalDiscountKrw),
    finalGoodsKrw: n0(o.finalGoodsKrw),
    shippingFeeKrw: n0(o.shippingFeeKrw),
    extraShippingFeeKrw: n0(o.extraShippingFeeKrw),
    extraShippingRegion: String(o.extraShippingRegion ?? '').trim().slice(0, 20),
    extraShippingRegionLabel: String(o.extraShippingRegionLabel ?? '').trim().slice(0, 40),
    totalKrw: n0(o.totalKrw),
    isFreeShipping: o.isFreeShipping === true,
    freeShippingThresholdKrw: n0(o.freeShippingThresholdKrw),
    freeShippingRemainingKrw: n0(o.freeShippingRemainingKrw),
    deliveryType: o.deliveryType === 'pickup' ? 'pickup' : 'courier',
    estimatedPoints: n0(o.estimatedPoints),
    pointsNote: String(o.pointsNote ?? '').trim().slice(0, 120),
    lines,
  };
}

/** 미리보기 요청 본문 — 로그인 세션(Bearer)이 있으면 적립 예상 금액도 함께 내려온다 */
export function shopPreviewPayload(
  lines: ShopCartLine[],
  opts: { deliveryType?: ShopDeliveryType; couponCode?: string; siteAddress?: string } = {},
): {
  items: { sku: string; qty: number; options?: Record<string, string> }[];
  deliveryType: ShopDeliveryType;
  couponCode?: string;
  siteAddress?: string;
} {
  const deliveryType: ShopDeliveryType = opts.deliveryType === 'pickup' ? 'pickup' : 'courier';
  const body: ReturnType<typeof shopPreviewPayload> = {
    items: (lines || [])
      .filter((l) => l && l.sku && Number(l.qty) >= 1)
      .map((l) => {
        const qty = Math.max(1, Math.floor(Number(l.qty) || 1));
        return l.options && Object.keys(l.options).length ? { sku: l.sku, qty, options: l.options } : { sku: l.sku, qty };
      }),
    deliveryType,
  };
  const code = normalizeShopCouponCode(opts.couponCode);
  if (code) body.couponCode = code;
  const addr = String(opts.siteAddress ?? '').trim();
  if (addr && deliveryType === 'courier') body.siteAddress = addr;
  return body;
}

/* ───────────── 주문 폼 받는 방법 · 픽업 · 쿠폰 검증 ───────────── */

export interface ShopCheckoutState {
  deliveryType: ShopDeliveryType;
  /** 수령 희망일 'YYYY-MM-DD' — 픽업이면 필수, 택배는 선택 */
  desiredDate: string;
  /** 픽업 시간대 코드 — 픽업이면 필수 */
  pickupTime: string;
  /** 쿠폰 코드 (비어 있으면 사용 안 함) */
  couponCode: string;
}

export const SHOP_CHECKOUT_EMPTY: ShopCheckoutState = {
  deliveryType: 'courier',
  desiredDate: '',
  pickupTime: '',
  couponCode: '',
};

export interface ShopCheckoutErrors {
  desiredDate?: string;
  pickupTime?: string;
}

export interface ShopCheckoutValidation {
  ok: boolean;
  errors: ShopCheckoutErrors;
  /** 서버로 보낼 값 — 택배면 pickupTime 은 '' · 쿠폰은 대문자 코드 */
  value: ShopCheckoutState;
  firstError: 'desiredDate' | 'pickupTime' | null;
}

/** 받는 방법 · 수령 희망일 · 픽업 시간대 · 쿠폰 코드 검사 — 서버 shop/orders.ts 와 같은 규칙·문구 */
export function validateShopCheckout(input: Partial<ShopCheckoutState> | null | undefined, today: string): ShopCheckoutValidation {
  const s = { ...SHOP_CHECKOUT_EMPTY, ...(input || {}) };
  const deliveryType: ShopDeliveryType = s.deliveryType === 'pickup' ? 'pickup' : 'courier';
  const desiredDate = String(s.desiredDate ?? '').trim();
  let pickupTime = String(s.pickupTime ?? '').trim();
  const couponCode = normalizeShopCouponCode(s.couponCode);
  const errors: ShopCheckoutErrors = {};

  if (deliveryType === 'pickup') {
    if (!desiredDate) errors.desiredDate = '픽업 방문 희망일을 골라 주세요.';
    else {
      const e = shopDesiredDateError(desiredDate, today);
      if (e) errors.desiredDate = e;
    }
    if (!pickupTime) errors.pickupTime = '픽업 시간대를 골라 주세요.';
    else if (!SHOP_PICKUP_SLOTS.some((x) => x.code === pickupTime)) errors.pickupTime = '픽업 시간대가 올바르지 않아요.';
  } else {
    pickupTime = '';
    const e = shopDesiredDateError(desiredDate, today);
    if (e) errors.desiredDate = e;
  }
  const firstError = errors.desiredDate ? 'desiredDate' : errors.pickupTime ? 'pickupTime' : null;
  return {
    ok: firstError === null,
    errors,
    value: { deliveryType, desiredDate, pickupTime, couponCode },
    firstError,
  };
}
