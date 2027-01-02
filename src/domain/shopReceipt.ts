/**
 * 라임 자재 편집샵 — 세금계산서 · 현금영수증 신청 (2027-01-02 · 0043)
 *
 *  · 주문 폼 '증빙' 선택 — 신청 안 함 / 세금계산서 / 현금영수증.
 *  · 서버(functions/_lib/shop.ts validateShopReceipt)와 같은 규칙·같은 문구다.
 *  · React Native 를 쓰지 않는 순수 모듈 — 단위 테스트 `tests/shopReceipt.test.mjs`.
 */

export type ShopReceiptType = 'none' | 'tax_invoice' | 'cash_receipt';
export type ShopCashUsage = 'income' | 'expense';

export interface ShopReceiptOption {
  type: ShopReceiptType;
  label: string;
  desc: string;
}

export const SHOP_RECEIPT_OPTIONS: ShopReceiptOption[] = [
  { type: 'none', label: '신청 안 함', desc: '증빙 없이 주문할게요' },
  { type: 'tax_invoice', label: '세금계산서', desc: '사업자등록번호 · 상호 · 발행 이메일' },
  { type: 'cash_receipt', label: '현금영수증', desc: '휴대폰 번호 또는 사업자등록번호' },
];

export const SHOP_RECEIPT_TYPE_LABEL: Record<ShopReceiptType, string> = {
  none: '신청 안 함',
  tax_invoice: '세금계산서',
  cash_receipt: '현금영수증',
};

export const SHOP_CASH_USAGE_OPTIONS: { value: ShopCashUsage; label: string }[] = [
  { value: 'income', label: '소득공제' },
  { value: 'expense', label: '지출증빙' },
];

export const SHOP_CASH_USAGE_LABEL: Record<ShopCashUsage, string> = {
  income: '소득공제',
  expense: '지출증빙',
};

export interface ShopReceiptForm {
  type: ShopReceiptType;
  /** 세금계산서 — 사업자등록번호 10자리 · 상호 · 받을 이메일 */
  bizNo: string;
  bizName: string;
  email: string;
  /** 현금영수증 — 휴대폰 번호 또는 사업자등록번호 · 용도 */
  cashIdentify: string;
  cashUsage: ShopCashUsage | '';
}

export const SHOP_RECEIPT_EMPTY: ShopReceiptForm = {
  type: 'none',
  bizNo: '',
  bizName: '',
  email: '',
  cashIdentify: '',
  cashUsage: '',
};

export const SHOP_RECEIPT_LIMITS = { bizNameMax: 40, emailMax: 120 };

export type ShopReceiptField = 'bizNo' | 'bizName' | 'email' | 'cashIdentify' | 'cashUsage';

/** 증빙 칸 이름 — 실패 요약에 그대로 쓴다 (화면 라벨과 같은 말) */
export const SHOP_RECEIPT_FIELD_LABELS: Record<ShopReceiptField, string> = {
  bizNo: '사업자등록번호',
  bizName: '상호',
  email: '발행 이메일',
  cashIdentify: '휴대폰 번호·사업자등록번호',
  cashUsage: '용도',
};

/** 증빙 칸을 화면에 놓인 차례대로 */
export const SHOP_RECEIPT_FIELD_ORDER: ShopReceiptField[] = ['bizNo', 'bizName', 'email', 'cashIdentify', 'cashUsage'];

/**
 * 증빙 신청 내용이 틀렸을 때 주문 버튼 위 요약 상자에 띄우는 문구 — 기존 안내 문구에 빠진 항목 이름을 붙인다.
 *  예) '증빙 신청 내용을 확인해 주세요 · 사업자등록번호, 상호, 발행 이메일'
 *  오류가 없으면 ''.
 */
export function shopReceiptErrorSummary(
  errors: Partial<Record<ShopReceiptField, string>> | null | undefined,
): string {
  const names = SHOP_RECEIPT_FIELD_ORDER.filter((f) => !!(errors && errors[f])).map(
    (f) => SHOP_RECEIPT_FIELD_LABELS[f],
  );
  if (names.length === 0) return '';
  return `증빙 신청 내용을 확인해 주세요 · ${names.join(', ')}`;
}

export interface ShopReceiptValidation {
  ok: boolean;
  errors: Partial<Record<ShopReceiptField, string>>;
  value: ShopReceiptForm;
}

export function shopBizNoDigits(raw: unknown): string {
  return String(raw ?? '').replace(/[^0-9]/g, '').slice(0, 10);
}

export function shopCashIdentifyDigits(raw: unknown): string {
  return String(raw ?? '').replace(/[^0-9]/g, '').slice(0, 11);
}

const RECEIPT_BIZ_NO_RE = /^[0-9]{10}$/;
const RECEIPT_CASH_ID_RE = /^(0[0-9]{9,10}|[0-9]{10})$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isShopEmail(v: string): boolean {
  return EMAIL_RE.test(String(v ?? '').trim());
}

/** 주문 폼 증빙 입력 검증 — 신청 안 함이면 늘 통과 */
export function validateShopReceiptForm(input: Partial<ShopReceiptForm> | null | undefined): ShopReceiptValidation {
  const f: ShopReceiptForm = { ...SHOP_RECEIPT_EMPTY, ...(input || {}) };
  const errors: Partial<Record<ShopReceiptField, string>> = {};
  const bizNo = shopBizNoDigits(f.bizNo);
  const bizName = String(f.bizName ?? '').trim().slice(0, SHOP_RECEIPT_LIMITS.bizNameMax);
  const email = String(f.email ?? '').trim().slice(0, SHOP_RECEIPT_LIMITS.emailMax);
  const cashIdentify = shopCashIdentifyDigits(f.cashIdentify);
  const cashUsage = f.cashUsage === 'income' || f.cashUsage === 'expense' ? f.cashUsage : '';

  if (f.type === 'tax_invoice') {
    if (!RECEIPT_BIZ_NO_RE.test(bizNo)) errors.bizNo = '사업자등록번호 10자리를 입력해 주세요.';
    if (bizName.length < 1) errors.bizName = '상호를 입력해 주세요.';
    if (!email || !isShopEmail(email)) errors.email = '세금계산서 받을 이메일을 확인해 주세요.';
  } else if (f.type === 'cash_receipt') {
    if (!RECEIPT_CASH_ID_RE.test(cashIdentify)) errors.cashIdentify = '휴대폰 번호 또는 사업자등록번호를 정확히 입력해 주세요.';
    if (!cashUsage) errors.cashUsage = '용도(소득공제 · 지출증빙)를 선택해 주세요.';
  }

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    value: {
      type: f.type === 'tax_invoice' || f.type === 'cash_receipt' ? f.type : 'none',
      bizNo,
      bizName,
      email,
      cashIdentify,
      cashUsage,
    },
  };
}

export interface ShopReceiptPayload {
  type: ShopReceiptType;
  bizNo?: string;
  bizName?: string;
  email?: string;
  cashIdentify?: string;
  cashUsage?: ShopCashUsage;
}

/** POST /api/shop/orders 본문의 receipt — 신청 안 함이면 { type:'none' } 만 */
export function shopReceiptPayload(form: Partial<ShopReceiptForm> | null | undefined): ShopReceiptPayload {
  const v = validateShopReceiptForm(form).value;
  if (v.type === 'tax_invoice') return { type: 'tax_invoice', bizNo: v.bizNo, bizName: v.bizName, email: v.email };
  if (v.type === 'cash_receipt') return { type: 'cash_receipt', cashIdentify: v.cashIdentify, cashUsage: v.cashUsage as ShopCashUsage };
  return { type: 'none' };
}

/** 접수 완료·내 주문에 보여 줄 증빙 한 줄 — '세금계산서 신청 · 수공간' / '현금영수증 신청 · 소득공제' / '' */
export function shopReceiptSummary(form: Partial<ShopReceiptForm> | null | undefined): string {
  const v = validateShopReceiptForm(form).value;
  if (v.type === 'tax_invoice') return `세금계산서 신청${v.bizName ? ` · ${v.bizName}` : ''}`;
  if (v.type === 'cash_receipt') return `현금영수증 신청${v.cashUsage ? ` · ${SHOP_CASH_USAGE_LABEL[v.cashUsage as ShopCashUsage]}` : ''}`;
  return '';
}
