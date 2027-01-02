/**
 * 라임 자재 편집샵 — 저장 배송지 · 주소 합치기 (2027-01-02)
 *
 *  · 자주 쓰는 배송지(사무실 · 충인동 현장 …)를 기기 AsyncStorage `laim:shop:addresses:v1` 에 저장한다.
 *    (앱을 껐다 켜도 유지 · 다른 기기와 동기화되지 않는다)
 *  · 항목: 별칭(label) · 받는 사람(recipient) · 연락처(phone) · 우편번호(postcode) · 기본 도로명 주소(address) ·
 *    상세 주소(detail) · 기본 배송지(isDefault). 기본은 언제나 한 개다.
 *  · 주문/견적 요청의 기존 `siteAddress` 필드(서버 최대 200자)와 호환: `[우편번호] 도로명주소 상세주소` 형식으로 합친다
 *    (composeShopAddress). 서버 스키마를 바꾸지 않는다.
 *  · React Native 를 쓰지 않는 순수 모듈 — 단위 테스트 `tests/shopAddress.test.mjs`.
 */

import { SHOP_FORM_LIMITS, isShopPhone } from './shopCart.ts';

/** 기기 안 저장 배송지 목록 키 */
export const SHOP_ADDRESSES_KEY = 'laim:shop:addresses:v1';
/** 저장할 수 있는 배송지 최대 개수 */
export const SHOP_MAX_ADDRESSES = 20;

export const SHOP_ADDRESS_LIMITS = {
  labelMax: 20,
  recipientMax: 40,
  detailMax: 100,
  postcodeMax: 10,
  addressMax: 120,
  /** 서버 shop_orders.site_address 최대 길이 (SHOP_FORM_LIMITS.addressMax 와 같다) */
  siteAddressMax: SHOP_FORM_LIMITS.addressMax,
} as const;

/** 별칭 기본값 — 비워 두면 이 이름으로 저장한다 */
export const SHOP_ADDRESS_DEFAULT_LABEL = '배송지';

export interface ShopAddress {
  /** 저장 항목 id (기기 안에서만 쓰는 값) */
  id: string;
  /** 별칭 — 예) 사무실 · 충인동 현장 */
  label: string;
  /** 받는 사람 */
  recipient: string;
  /** 연락처 (숫자 또는 하이픈 포함) */
  phone: string;
  /** 우편번호 (도로명 주소 검색 결과 · 직접 입력이면 비어 있을 수 있다) */
  postcode: string;
  /** 기본 도로명 주소 (또는 직접 입력한 주소) */
  address: string;
  /** 상세 주소 (층 · 호수 등) */
  detail: string;
  /** 기본 배송지 — 목록에 하나만 true */
  isDefault: boolean;
}

function clean(v: unknown, max: number): string {
  return String(v == null ? '' : v)
    .replace(/\r\n/g, '\n')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/**
 * 주문/견적 요청의 `siteAddress` 로 보낼 한 줄 — `[우편번호] 도로명주소 상세주소`.
 *  · 우편번호가 없으면 `도로명주소 상세주소`, 주소가 비면 상세 주소만 남긴다.
 *  · 서버 한도(200자)에 맞춰 자른다 — 상세 주소가 우선으로 뒤에 붙는다.
 */
export function composeShopAddress(postcode: unknown, address: unknown, detail: unknown): string {
  const pc = clean(postcode, SHOP_ADDRESS_LIMITS.postcodeMax).replace(/[^0-9]/g, '');
  const base = clean(address, SHOP_ADDRESS_LIMITS.addressMax);
  const det = clean(detail, SHOP_ADDRESS_LIMITS.detailMax);
  const head = pc ? (base ? `[${pc}] ${base}` : `[${pc}]`) : base;
  const full = [head, det].filter(Boolean).join(' ');
  return full.slice(0, SHOP_ADDRESS_LIMITS.siteAddressMax);
}

/** `[12345] 서울시 …` 에서 우편번호만 떼어낸다 — 없으면 '' */
export function shopPostcodeFromSiteAddress(siteAddress: unknown): string {
  const m = /^\[(\d{4,6})\]\s*/.exec(String(siteAddress ?? '').trim());
  return m ? m[1] : '';
}

/** 저장 배송지의 주소 한 줄 — `[04634] 서울시 중랑구 용마산로 670 3층` */
export function shopAddressLine(a: Pick<ShopAddress, 'postcode' | 'address' | 'detail'> | null | undefined): string {
  if (!a) return '';
  return composeShopAddress(a.postcode, a.address, a.detail);
}

/** 항목 다듬기 — 망가진 값은 버린다(주소가 비어 있으면 null) */
export function normalizeShopAddress(raw: unknown): ShopAddress | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const address = clean(o.address, SHOP_ADDRESS_LIMITS.addressMax);
  const detail = clean(o.detail, SHOP_ADDRESS_LIMITS.detailMax);
  if (!address && !detail) return null;
  const postcode = clean(o.postcode, SHOP_ADDRESS_LIMITS.postcodeMax).replace(/[^0-9]/g, '');
  const label = clean(o.label, SHOP_ADDRESS_LIMITS.labelMax) || SHOP_ADDRESS_DEFAULT_LABEL;
  return {
    id: clean(o.id, 40),
    label,
    recipient: clean(o.recipient, SHOP_ADDRESS_LIMITS.recipientMax),
    phone: clean(o.phone, 24),
    postcode,
    address,
    detail,
    isDefault: !!o.isDefault,
  };
}

/** 기본은 언제나 정확히 한 개 — 표시된 것이 없으면 첫 항목을 기본으로 */
function normalizeDefaults(list: ShopAddress[]): ShopAddress[] {
  if (list.length === 0) return list;
  const at = list.findIndex((a) => a.isDefault);
  const defIdx = at >= 0 ? at : 0;
  return list.map((a, i) => ({ ...a, isDefault: i === defIdx }));
}

/** AsyncStorage 문자열 → 배송지 목록 (망가진 값은 버리고 · 최대 20개 · id 없으면 채운다) */
export function parseShopAddresses(raw: string | null | undefined): ShopAddress[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: ShopAddress[] = [];
  const seen = new Set<string>();
  for (const it of parsed) {
    const a = normalizeShopAddress(it);
    if (!a) continue;
    let id = a.id;
    if (id) {
      // 같은 id 가 두 번 나오면 뒤의 것은 버린다 (저장이 망가진 경우)
      if (seen.has(id)) continue;
    } else {
      // id 가 없으면 만들어 채운다 — 같은 목록 안에서 겹치지 않게
      let n = out.length + 1;
      do {
        id = `addr-${n}-${Math.abs(hash32(`${a.label}|${a.address}|${a.detail}`)).toString(36)}`;
        n += 1;
      } while (seen.has(id));
    }
    seen.add(id);
    out.push({ ...a, id });
    if (out.length >= SHOP_MAX_ADDRESSES) break;
  }
  return normalizeDefaults(out);
}

export function serializeShopAddresses(list: ShopAddress[]): string {
  return JSON.stringify((list || []).slice(0, SHOP_MAX_ADDRESSES));
}

function hash32(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

/** 새 배송지 id — 기기 안에서만 구분하면 되므로 시각 + 짧은 무작위 */
export function newShopAddressId(now: number = Date.now(), rand: number = Math.random()): string {
  const tail = Math.floor(Math.abs(rand) * 0xffffff)
    .toString(36)
    .padStart(4, '0')
    .slice(0, 4);
  return `addr-${Math.max(0, Math.floor(now)).toString(36)}-${tail}`;
}

/** 기본 배송지 — isDefault 인 항목, 없으면 목록의 첫 항목, 목록이 비면 null */
export function defaultShopAddress(list: ShopAddress[] | null | undefined): ShopAddress | null {
  const cur = list || [];
  if (cur.length === 0) return null;
  return cur.find((a) => a.isDefault) ?? cur[0] ?? null;
}

/**
 * 저장 — 같은 id 가 있으면 교체, 없으면 맨 앞에 추가(최대 20개).
 *  · isDefault 를 주면 그 항목만 기본이 된다.
 *  · 목록이 비어 있으면 첫 항목이 자동으로 기본이 된다.
 */
export function upsertShopAddress(list: ShopAddress[], input: Partial<ShopAddress> & { address: string }): ShopAddress[] {
  const cur = list || [];
  const norm = normalizeShopAddress({ ...input });
  if (!norm) return cur;
  // id 가 없으면 같은 별칭·같은 주소의 저장 배송지를 갱신한다 (상세 주소가 바뀌어도 같은 곳)
  const samePlace = (a: ShopAddress) => a.label === norm.label && a.address === norm.address && a.postcode === norm.postcode;
  const id = clean(input.id, 40) || norm.id || cur.find(samePlace)?.id || newShopAddressId();
  const prev = cur.find((a) => a.id === id);
  const next: ShopAddress = {
    ...norm,
    id,
    isDefault: prev ? (input.isDefault === undefined ? prev.isDefault : !!input.isDefault) : cur.length === 0 ? true : !!input.isDefault,
  };
  let out = prev ? cur.map((a) => (a.id === id ? next : a)) : [next, ...cur].slice(0, SHOP_MAX_ADDRESSES);
  if (next.isDefault) out = out.map((a) => ({ ...a, isDefault: a.id === id }));
  return normalizeDefaults(out);
}

/** 삭제 — 기본을 지우면 남은 것 중 첫 항목이 기본이 된다 */
export function removeShopAddress(list: ShopAddress[], id: string): ShopAddress[] {
  const k = String(id ?? '').trim();
  if (!k) return list || [];
  return normalizeDefaults((list || []).filter((a) => a.id !== k));
}

/** 기본 지정 — 그 항목만 isDefault */
export function setDefaultShopAddress(list: ShopAddress[], id: string): ShopAddress[] {
  const k = String(id ?? '').trim();
  const cur = list || [];
  if (!cur.some((a) => a.id === k)) return normalizeDefaults(cur);
  return cur.map((a) => ({ ...a, isDefault: a.id === k }));
}

export interface ShopAddressErrors {
  label?: string;
  recipient?: string;
  phone?: string;
  address?: string;
  detail?: string;
}

export interface ShopAddressValidation {
  ok: boolean;
  value: Omit<ShopAddress, 'id' | 'isDefault'>;
  errors: ShopAddressErrors;
}

/** 저장할 배송지 입력 검증 — 받는 사람(2~40자) · 연락처(휴대폰 형식) · 주소(기본 주소 필수) */
export function validateShopAddressInput(input: Partial<ShopAddress> | null | undefined): ShopAddressValidation {
  const raw = input && typeof input === 'object' ? input : {};
  const errors: ShopAddressErrors = {};
  const label = clean(raw.label, SHOP_ADDRESS_LIMITS.labelMax + 10);
  if (label.length > SHOP_ADDRESS_LIMITS.labelMax) {
    errors.label = `별칭은 ${SHOP_ADDRESS_LIMITS.labelMax}자 이하로 입력해 주세요.`;
  }
  const recipient = clean(raw.recipient, SHOP_ADDRESS_LIMITS.recipientMax + 10);
  if (recipient.length < 2) errors.recipient = '받는 사람 이름을 2자 이상 입력해 주세요.';
  else if (recipient.length > SHOP_ADDRESS_LIMITS.recipientMax) {
    errors.recipient = `받는 사람 이름은 ${SHOP_ADDRESS_LIMITS.recipientMax}자 이하로 입력해 주세요.`;
  }
  const phone = clean(raw.phone, 24);
  if (!isShopPhone(phone)) errors.phone = '연락처를 휴대폰 번호 형태로 정확히 입력해 주세요. (예: 010-1234-5678)';
  const address = clean(raw.address, SHOP_ADDRESS_LIMITS.addressMax + 20);
  if (!address) errors.address = '주소를 주소 검색으로 선택하거나 직접 입력해 주세요.';
  else if (address.length > SHOP_ADDRESS_LIMITS.addressMax) {
    errors.address = `주소는 ${SHOP_ADDRESS_LIMITS.addressMax}자 이하로 입력해 주세요.`;
  }
  const detail = clean(raw.detail, SHOP_ADDRESS_LIMITS.detailMax + 20);
  if (detail.length > SHOP_ADDRESS_LIMITS.detailMax) {
    errors.detail = `상세 주소는 ${SHOP_ADDRESS_LIMITS.detailMax}자 이하로 입력해 주세요.`;
  }
  const postcode = clean(raw.postcode, SHOP_ADDRESS_LIMITS.postcodeMax).replace(/[^0-9]/g, '');
  return {
    ok: !errors.label && !errors.recipient && !errors.phone && !errors.address && !errors.detail,
    value: {
      label: label || SHOP_ADDRESS_DEFAULT_LABEL,
      recipient,
      phone,
      postcode,
      address,
      detail,
    },
    errors,
  };
}

/** 목록에서 고른 배송지를 주문 폼의 이름·연락처·주소 칸으로 옮긴다 */
export function shopAddressFormFill(a: ShopAddress | null | undefined): {
  customerName: string;
  phone: string;
  postcode: string;
  address: string;
  detail: string;
  siteAddress: string;
} {
  if (!a) return { customerName: '', phone: '', postcode: '', address: '', detail: '', siteAddress: '' };
  return {
    customerName: a.recipient,
    phone: a.phone,
    postcode: a.postcode,
    address: a.address,
    detail: a.detail,
    siteAddress: shopAddressLine(a),
  };
}

/** 폼에 지금 들어 있는 이름·연락처·주소로 저장할 배송지 입력을 만든다 */
export function shopAddressDraftFromForm(input: {
  label?: string;
  customerName: string;
  phone: string;
  postcode?: string;
  address?: string;
  detail?: string;
  siteAddress?: string;
}): Omit<ShopAddress, 'id' | 'isDefault'> {
  const site = clean(input.siteAddress, SHOP_ADDRESS_LIMITS.siteAddressMax);
  let pc = clean(input.postcode, SHOP_ADDRESS_LIMITS.postcodeMax).replace(/[^0-9]/g, '');
  if (!pc) pc = shopPostcodeFromSiteAddress(site);
  let address = clean(input.address, SHOP_ADDRESS_LIMITS.addressMax);
  let detail = clean(input.detail, SHOP_ADDRESS_LIMITS.detailMax);
  if (!address) {
    // 주소 검색 없이 직접 입력한 경우(또는 옛 자유 입력 주소) — 합쳐진 siteAddress 에서 우편번호를 떼고 기본 주소로
    const withoutPc = pc ? site.replace(/^\[\d{4,6}\]\s*/, '') : site;
    address = clean(withoutPc, SHOP_ADDRESS_LIMITS.addressMax);
  }
  return {
    label: clean(input.label, SHOP_ADDRESS_LIMITS.labelMax) || SHOP_ADDRESS_DEFAULT_LABEL,
    recipient: clean(input.customerName, SHOP_ADDRESS_LIMITS.recipientMax),
    phone: clean(input.phone, 24),
    postcode: pc,
    address,
    detail,
  };
}
