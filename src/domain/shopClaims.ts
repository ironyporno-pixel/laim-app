/**
 * 라임 자재 편집샵 — 고객 주문 취소 · 반품/교환 요청 순수 로직 (2027-01-02 · 서버 0042)
 *
 *  · 주문 상태에 따라 앱 「내 주문」 카드가 보여 주는 액션이 달라진다:
 *      requested / confirmed / awaiting_payment → 'cancel'          즉시 「주문 취소」 (POST /api/shop/orders/:orderNo/cancel)
 *      paid / ordered                           → 'request_cancel'   「취소 요청」   (POST .../claims { kind:'cancel' })
 *      completed                                → 'return_exchange'  「반품·교환 요청」 (POST .../claims { kind:'return'|'exchange' })
 *      cancelled                                → null (더 할 수 있는 일 없음)
 *  · 본인 확인은 주문 때 입력한 휴대폰 번호(전체 또는 뒷자리 4자리). 서버 규칙과 같은 문구·같은 목록을 쓴다.
 *  · 사유 목록 · 상세 500자 · 상태 이름은 functions/_lib/shop.ts(SHOP_CLAIM_*) 와 같다.
 *  · React Native 를 쓰지 않는 순수 모듈 — 단위 테스트 `tests/shopClaims.test.mjs`.
 */

import { SHOP_FORM_LIMITS, isShopPhone, shopPhoneDigits } from './shopCart.ts';

export type ShopClaimKind = 'cancel' | 'return' | 'exchange';
export type ShopClaimStatus = 'requested' | 'approved' | 'rejected' | 'completed';
/** 카드에 보이는 액션의 종류 */
export type ShopOrderAction = 'cancel' | 'request_cancel' | 'return_exchange';

export const SHOP_CLAIM_REASONS = ['단순 변심', '옵션·수량 변경', '배송 지연', '상품 파손·하자', '오배송', '기타'] as const;

export const SHOP_CLAIM_KIND_LABEL: Record<ShopClaimKind, string> = {
  cancel: '취소 요청',
  return: '반품 요청',
  exchange: '교환 요청',
};

export const SHOP_CLAIM_STATUS_LABEL: Record<ShopClaimStatus, string> = {
  requested: '접수됨',
  approved: '승인됨',
  rejected: '거절됨',
  completed: '처리 완료',
};

export const SHOP_CLAIM_LIMITS = {
  reasonMax: 40,
  detailMax: 500,
} as const;

/** 입금 확인·발주 이후 직접 취소를 막을 때의 안내 — 서버 SHOP_CLAIM_CANCEL_BLOCKED_MESSAGE 와 같은 문구 */
export const SHOP_CLAIM_CANCEL_BLOCKED_TEXT = '입금 확인·발주 이후에는 취소 요청 또는 반품/교환으로 접수해 주세요.';
/** 취소·요청이 끝났을 때 카드에 남는 한 줄 */
export const SHOP_CLAIM_DONE_NOTE = '요청 처리 결과는 이 카드에 표시돼요.';

/** GET /api/shop/orders?orderNo= 응답의 최신 claim 요약 */
export interface ShopClaimInfo {
  kind: ShopClaimKind;
  status: ShopClaimStatus;
  reason: string;
  createdAt: number;
  updatedAt: number;
}

export function isShopClaimKind(v: unknown): v is ShopClaimKind {
  return v === 'cancel' || v === 'return' || v === 'exchange';
}

export function isShopClaimStatus(v: unknown): v is ShopClaimStatus {
  return v === 'requested' || v === 'approved' || v === 'rejected' || v === 'completed';
}

export function shopClaimKindLabel(kind: unknown): string {
  return isShopClaimKind(kind) ? SHOP_CLAIM_KIND_LABEL[kind] : '';
}

export function shopClaimStatusLabel(status: unknown): string {
  return isShopClaimStatus(status) ? SHOP_CLAIM_STATUS_LABEL[status] : '';
}

/** 응답의 claim(요약 또는 전체) → 앱 표시용. 형식이 틀리면 null */
export function parseShopClaim(raw: unknown): ShopClaimInfo | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (!isShopClaimKind(o.kind) || !isShopClaimStatus(o.status)) return null;
  return {
    kind: o.kind,
    status: o.status,
    reason: String(o.reason ?? '').trim().slice(0, SHOP_CLAIM_LIMITS.reasonMax),
    createdAt: Number(o.createdAt) > 0 ? Math.round(Number(o.createdAt)) : 0,
    updatedAt: Number(o.updatedAt) > 0 ? Math.round(Number(o.updatedAt)) : 0,
  };
}

/** 지금 주문 상태에서 할 수 있는 일 — 앱 카드의 버튼 */
export function shopOrderActionFor(status: unknown): ShopOrderAction | null {
  if (status === 'requested' || status === 'confirmed' || status === 'awaiting_payment') return 'cancel';
  if (status === 'paid' || status === 'ordered') return 'request_cancel';
  if (status === 'completed') return 'return_exchange';
  return null;
}

/** 액션 버튼 이름 */
export function shopOrderActionLabel(action: ShopOrderAction | null): string {
  if (action === 'cancel') return '주문 취소';
  if (action === 'request_cancel') return '취소 요청';
  if (action === 'return_exchange') return '반품·교환 요청';
  return '';
}

/** 진행 중인 요청인가 — 접수/승인 상태면 같은 주문에 새 요청을 넣지 않는다 */
export function shopClaimInProgress(claim: ShopClaimInfo | null | undefined): boolean {
  return !!claim && (claim.status === 'requested' || claim.status === 'approved');
}

/**
 * 카드에 보여 주는 요청 상태 한 줄:
 *   requested → '반품 요청 접수됨' · approved → '취소 요청 승인됨' · rejected → '교환 요청 거절됨' · completed → '반품 요청 처리 완료'
 */
export function shopClaimLine(claim: ShopClaimInfo | null | undefined): string {
  if (!claim) return '';
  return `${SHOP_CLAIM_KIND_LABEL[claim.kind]} ${SHOP_CLAIM_STATUS_LABEL[claim.status]}`;
}

/** 요청 아래 작은 안내 — 진행 중이면 기다림, 거절이면 다시 요청 가능 안내 */
export function shopClaimHint(claim: ShopClaimInfo | null | undefined): string {
  if (!claim) return '';
  if (claim.status === 'requested') return '확인 후 연락드릴게요.';
  if (claim.status === 'approved') return '승인됐어요. 이어서 처리해 드려요.';
  if (claim.status === 'rejected') return '거절된 요청이에요. 다른 사유로 다시 요청할 수 있어요.';
  if (claim.status === 'completed') return '처리가 끝났어요.';
  return '';
}

export interface ShopCancelForm {
  phone: string;
  reason: string;
}

export interface ShopClaimForm {
  kind: ShopClaimKind;
  reason: string;
  detail: string;
  phone: string;
}

export const SHOP_CANCEL_FORM_EMPTY: ShopCancelForm = { phone: '', reason: '' };
export const SHOP_CLAIM_FORM_EMPTY: ShopClaimForm = { kind: 'return', reason: '', detail: '', phone: '' };

function clean(v: unknown, max: number): string {
  return String(v == null ? '' : v)
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, max);
}

/** 본인 확인 번호 — 전체(9~11자리, 0으로 시작) 또는 뒷자리 4자리만 허용 */
export function shopClaimPhoneOk(raw: unknown): boolean {
  const digits = shopPhoneDigits(raw);
  if (digits.length === 4) return true;
  return isShopPhone(digits);
}

/** 취소/요청 공통 휴대폰 칸 안내 문구 */
export const SHOP_CLAIM_PHONE_ERROR = '주문하실 때 입력한 휴대폰 번호(뒷 4자리도 돼요)를 확인해 주세요.';

export interface ShopCancelValidation {
  ok: boolean;
  value: ShopCancelForm;
  errors: Partial<Record<'phone' | 'reason', string>>;
}

/** 「주문 취소」 폼 검증 — 휴대폰 필수(전체 또는 뒷자리 4자리) · 사유 선택(비워도 된다) */
export function validateShopCancelForm(input: Partial<ShopCancelForm> | null | undefined): ShopCancelValidation {
  const raw = input && typeof input === 'object' ? input : {};
  const errors: Partial<Record<'phone' | 'reason', string>> = {};
  const phoneRaw = clean(raw.phone, 24);
  if (!phoneRaw) errors.phone = '주문자 휴대폰 번호를 입력해 주세요.';
  else if (!shopClaimPhoneOk(phoneRaw)) errors.phone = SHOP_CLAIM_PHONE_ERROR;
  const reason = clean(raw.reason, SHOP_CLAIM_LIMITS.reasonMax + 10);
  if (reason.length > SHOP_CLAIM_LIMITS.reasonMax) {
    errors.reason = `사유는 ${SHOP_CLAIM_LIMITS.reasonMax}자 이하로 선택해 주세요.`;
  }
  return {
    ok: !errors.phone && !errors.reason,
    value: { phone: shopPhoneDigits(phoneRaw) || phoneRaw.trim(), reason: clean(reason, 40) },
    errors,
  };
}

export interface ShopClaimValidation {
  ok: boolean;
  value: ShopClaimForm;
  errors: Partial<Record<'kind' | 'reason' | 'detail' | 'phone', string>>;
}

/** 「취소 요청 · 반품 · 교환」 폼 검증 — kind · 사유(목록 중 하나, 필수) · 상세 500자 · 휴대폰 */
export function validateShopClaimForm(input: Partial<ShopClaimForm> | null | undefined): ShopClaimValidation {
  const raw = input && typeof input === 'object' ? input : {};
  const errors: Partial<Record<'kind' | 'reason' | 'detail' | 'phone', string>> = {};
  if (!isShopClaimKind(raw.kind)) errors.kind = '요청 종류를 선택해 주세요.';
  const reason = clean(raw.reason, 60);
  if (!reason) errors.reason = '사유를 선택해 주세요.';
  else if (!(SHOP_CLAIM_REASONS as readonly string[]).includes(reason)) errors.reason = '사유는 목록에서 선택해 주세요.';
  const detail = clean(raw.detail, SHOP_CLAIM_LIMITS.detailMax + 50);
  if (detail.length > SHOP_CLAIM_LIMITS.detailMax) {
    errors.detail = `상세 내용은 ${SHOP_CLAIM_LIMITS.detailMax}자 이하로 입력해 주세요.`;
  }
  const phoneRaw = clean(raw.phone, 24);
  if (!phoneRaw) errors.phone = '주문자 휴대폰 번호를 입력해 주세요.';
  else if (!shopClaimPhoneOk(phoneRaw)) errors.phone = SHOP_CLAIM_PHONE_ERROR;
  return {
    ok: !errors.kind && !errors.reason && !errors.detail && !errors.phone,
    value: {
      kind: isShopClaimKind(raw.kind) ? raw.kind : 'return',
      reason: clean(reason, SHOP_CLAIM_LIMITS.reasonMax),
      detail: clean(detail, SHOP_CLAIM_LIMITS.detailMax),
      phone: shopPhoneDigits(phoneRaw) || phoneRaw.trim(),
    },
    errors,
  };
}

/** POST .../cancel 본문 */
export function shopCancelPayload(value: ShopCancelForm): { phone: string; reason: string } {
  const phone = shopPhoneDigits(value.phone) || String(value.phone ?? '').trim();
  return { phone, reason: clean(value.reason, SHOP_CLAIM_LIMITS.reasonMax) };
}

/** POST .../claims 본문 */
export function shopClaimPayload(value: ShopClaimForm): { kind: ShopClaimKind; reason: string; detail: string; phone: string } {
  const phone = shopPhoneDigits(value.phone) || String(value.phone ?? '').trim();
  return {
    kind: isShopClaimKind(value.kind) ? value.kind : 'return',
    reason: clean(value.reason, SHOP_CLAIM_LIMITS.reasonMax),
    detail: clean(value.detail, SHOP_CLAIM_LIMITS.detailMax),
    phone,
  };
}

/** 서버 오류 코드 → 화면 안내 — 같은 뜻이면 서버 문구를 그대로 쓴다 */
export function shopClaimErrorText(status: number | undefined, code: string | undefined, message?: string): string {
  if (code === 'phone_mismatch') return '휴대폰 번호가 주문 정보와 달라요. 주문하실 때 입력한 번호를 확인해 주세요.';
  if (code === 'already_cancelled') return '이미 취소된 주문이에요.';
  if (code === 'cancel_not_allowed') return SHOP_CLAIM_CANCEL_BLOCKED_TEXT;
  if (code === 'claim_pending') return message || '이미 접수해서 처리 중인 요청이 있어요.';
  if (code === 'direct_cancel_available') return '아직 입금 전 주문이에요. ‘주문 취소’로 바로 취소할 수 있어요.';
  if (code === 'claim_rate_limited') return '짧은 시간에 요청이 너무 많아요. 잠시 후 다시 시도해 주세요.';
  if (status === 404) return '주문을 찾을 수 없어요. 번호를 다시 확인해 주세요.';
  return message || '요청을 보내지 못했어요. 잠시 후 다시 시도해 주세요.';
}

/** 서버 응답이 「취소됨」을 확인해 주는지 (POST .../cancel 응답) */
export function shopCancelResultOk(res: unknown): boolean {
  if (!res || typeof res !== 'object') return false;
  const r = res as Record<string, unknown>;
  const order = r.order && typeof r.order === 'object' ? (r.order as Record<string, unknown>) : null;
  return r.ok === true && !!order && order.status === 'cancelled';
}

/** 서버 응답이 「요청 접수」를 확인해 주는지 (POST .../claims 응답) — 접수된 요청 요약 */
export function shopClaimFromResponse(res: unknown): ShopClaimInfo | null {
  if (!res || typeof res !== 'object') return null;
  const r = res as Record<string, unknown>;
  if (r.ok !== true) return null;
  return parseShopClaim(r.claim);
}

/** 폼의 휴대폰 칸 기본값 — 주문 기록에 저장해 둔 번호 → 저장 배송지의 기본 연락처 → '' */
export function initialClaimPhone(orderPhone?: string | null, defaultAddressPhone?: string | null): string {
  const a = String(orderPhone ?? '').trim();
  if (a) return a;
  const b = String(defaultAddressPhone ?? '').trim();
  if (b) return b;
  return '';
}

/** 상세 입력 글자 수 표시 — '12 / 500' */
export function claimDetailCounter(text: string): string {
  const n = Math.min(SHOP_CLAIM_LIMITS.detailMax, Array.from(String(text ?? '').replace(/\r\n/g, '\n')).length);
  return `${n} / ${SHOP_CLAIM_LIMITS.detailMax}`;
}

/** 휴대폰 번호 가림 표시 — 화면에 보여 줄 때 끝 4자리만 (예: 010-****-8540 대신 '끝 4자리 8540') */
export function shopPhoneTailMask(phone: unknown): string {
  const d = shopPhoneDigits(phone);
  if (d.length >= 4) return `끝 4자리 ${d.slice(-4)}`;
  return '';
}

/** 주문 기록에 저장된 휴대폰 번호 길이 검사(주문 제출 때 폼 값 그대로 저장한다) */
export function shopOrderPhoneValidForSave(phone: unknown): boolean {
  const d = shopPhoneDigits(phone);
  return d.length >= SHOP_FORM_LIMITS.phoneMinDigits && d.length <= SHOP_FORM_LIMITS.phoneMaxDigits;
}
