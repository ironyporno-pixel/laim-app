/**
 * 자재 편집샵 — 기기 안 주문/견적 요청 기록 · 저장 배송지 다리 (2027-01-02)
 *
 *  · 자재 편집샵은 앱 안 네이티브 화면 `src/app/shop.tsx`(/shop)로 열린다 (예전의 앱 안 브라우저 WebBrowser 없음).
 *  · 주문/견적 요청을 접수하면 그 기록을 기기 AsyncStorage(`laim:shop:orders:v1`)에 저장한다.
 *    「내 주문」 시트(ShopOrdersSheet)와 마이 탭 타일(MyPanel)이 이 목록을 읽는다.
 *  · 저장 배송지(사무실 · 충인동 현장 …)는 `laim:shop:addresses:v1` 에 저장한다 (ShopCartSheet 가 읽고 쓴다).
 *  · 저장은 기기에만 — 다른 기기와 자동 동기화되지 않는다(주문번호로 한 건씩 조회 가능: GET /api/shop/orders?orderNo=).
 *  · 웹 쇼핑몰(https://laim.co.kr/shop/)의 localStorage 와 앱 AsyncStorage 는 서로 다른 저장소다 —
 *    앱의 「내 주문」은 앱에서 접수한 요청만 보인다. 외부 유입용 웹 쇼핑몰은 그대로 둔다.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { ApiClientError, apiGetShopOrder } from '@/api/client';
import { SHOP_RECENT_KEY, parseRecentSkus, pushRecentSku } from '@/domain/shopFeed';
import { shopPhoneDigits } from '@/domain/shopCart';
import {
  SHOP_SCRAPBOOKS_KEY,
  addScrapItem,
  createScrapbook,
  defaultScrapbook,
  deleteScrapbook,
  parseShopScrapbooks,
  removeScrapItem,
  renameScrapbook,
  serializeShopScrapbooks,
  type ShopScrapbook,
} from '@/domain/shopScrapbook';
import type { ShopCartLine } from '@/domain/shopCart';
import {
  SHOP_ADDRESSES_KEY,
  parseShopAddresses,
  serializeShopAddresses,
  setDefaultShopAddress,
  removeShopAddress,
  upsertShopAddress,
  type ShopAddress,
} from '@/domain/shopAddress';
import {
  SHOP_ORDERS_KEY,
  isShopOrderNo,
  parseShopOrders,
  serializeShopOrders,
  shopOrderFromApi,
  upsertShopOrder,
  type ShopOrderRecord,
} from '@/domain/shopOrders';

/** 기기에 저장된 내 주문/견적 요청 (최신순) */
export async function loadShopOrders(): Promise<ShopOrderRecord[]> {
  try {
    return parseShopOrders(await AsyncStorage.getItem(SHOP_ORDERS_KEY));
  } catch {
    return [];
  }
}

export async function saveShopOrders(list: ShopOrderRecord[]): Promise<void> {
  try {
    await AsyncStorage.setItem(SHOP_ORDERS_KEY, serializeShopOrders(list));
  } catch {
    /* 저장 공간이 없으면 이번 실행 동안만 기억한다 */
  }
}

/** 한 건을 맨 앞에 저장(같은 주문번호면 교체)하고 전체 목록을 돌려준다 */
export async function saveShopOrder(rec: ShopOrderRecord): Promise<ShopOrderRecord[]> {
  const next = upsertShopOrder(await loadShopOrders(), rec);
  await saveShopOrders(next);
  return next;
}

/** GET /api/shop/orders?orderNo= — 한 건 조회. 없거나 실패하면 null */
export async function fetchShopOrder(orderNo: string): Promise<ShopOrderRecord | null> {
  try {
    const res = await apiGetShopOrder(orderNo);
    return shopOrderFromApi((res as { order?: unknown } | null)?.order);
  } catch {
    return null;
  }
}

/** 내 주문 상태 새로고침 — 조회되면 저장하고 돌려준다 (기기에만 있는 휴대폰 번호는 upsertShopOrder 가 지킨다) */
export async function refreshShopOrder(orderNo: string): Promise<ShopOrderRecord | null> {
  const rec = await fetchShopOrder(orderNo);
  if (!rec) return null;
  const next = upsertShopOrder(await loadShopOrders(), rec);
  await saveShopOrders(next);
  return next.find((o) => o.orderNo === rec.orderNo) ?? rec;
}

export type ShopOrderLookupResult =
  | { ok: true; record: ShopOrderRecord }
  | { ok: false; code: 'not_found' | 'phone_mismatch' | 'invalid' | 'rate_limited' | 'error'; message: string };

/**
 * 다른 기기에서 주문 불러오기 (2027-01-02 · 0043) — 주문번호 + 연락처(전체 또는 뒷자리 4자리).
 *  · GET /api/shop/orders?orderNo=…&phone=… — 연락처가 다르면 403 phone_mismatch.
 *  · 성공하면 기기 기록에 저장하고 그 기록을 돌려준다(입력한 연락처를 기기에만 남겨 취소·요청 본인 확인에 쓴다).
 */
export async function lookupShopOrder(orderNo: string, phone: string): Promise<ShopOrderLookupResult> {
  const no = String(orderNo ?? '').trim().toUpperCase();
  if (!isShopOrderNo(no)) {
    return { ok: false, code: 'invalid', message: '주문번호 형식이 아니에요. 예) LM-20270102-ABCD' };
  }
  const digits = shopPhoneDigits(phone);
  if (digits.length < 4) {
    return { ok: false, code: 'invalid', message: '주문하실 때 입력한 휴대폰 번호를 넣어 주세요. 뒷자리 4자리만도 돼요.' };
  }
  try {
    const res = await apiGetShopOrder(no, digits);
    const rec = shopOrderFromApi((res as { order?: unknown } | null)?.order);
    if (!rec) return { ok: false, code: 'not_found', message: '주문을 찾을 수 없어요. 주문번호와 연락처를 확인해 주세요.' };
    const saved = upsertShopOrder(await loadShopOrders(), { ...rec, phone: digits });
    await saveShopOrders(saved);
    return { ok: true, record: saved.find((o) => o.orderNo === rec.orderNo) ?? rec };
  } catch (e) {
    const err = e as ApiClientError;
    if (err?.code === 'phone_mismatch' || err?.status === 403) {
      return { ok: false, code: 'phone_mismatch', message: '휴대폰 번호가 주문 정보와 달라요. 주문하실 때 입력한 번호를 확인해 주세요.' };
    }
    if (err?.code === 'not_found' || err?.status === 404) {
      return { ok: false, code: 'not_found', message: '주문을 찾을 수 없어요. 주문번호와 연락처를 확인해 주세요.' };
    }
    if (err?.status === 429) {
      return { ok: false, code: 'rate_limited', message: '잠시 후 다시 시도해 주세요.' };
    }
    return { ok: false, code: 'error', message: '주문을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.' };
  }
}

/* ───────────── 저장 배송지 (laim:shop:addresses:v1) ───────────── */

/** 기기에 저장된 매장 배송지 목록 */
export async function loadShopAddresses(): Promise<ShopAddress[]> {
  try {
    return parseShopAddresses(await AsyncStorage.getItem(SHOP_ADDRESSES_KEY));
  } catch {
    return [];
  }
}

export async function saveShopAddresses(list: ShopAddress[]): Promise<void> {
  try {
    await AsyncStorage.setItem(SHOP_ADDRESSES_KEY, serializeShopAddresses(list));
  } catch {
    /* 저장 공간이 없으면 이번 실행 동안만 기억한다 */
  }
}

/** 배송지 저장(같은 id 면 교체 · 새 id 면 맨 앞에) — 다듬어진 전체 목록을 돌려준다 */
export async function saveShopAddress(input: Partial<ShopAddress> & { address: string }): Promise<ShopAddress[]> {
  const next = upsertShopAddress(await loadShopAddresses(), input);
  await saveShopAddresses(next);
  return next;
}

/** 배송지 삭제 — 기본을 지우면 남은 것 중 첫 항목이 기본이 된다 */
export async function deleteShopAddress(id: string): Promise<ShopAddress[]> {
  const next = removeShopAddress(await loadShopAddresses(), id);
  await saveShopAddresses(next);
  return next;
}

/** 기본 배송지 지정 */
export async function makeDefaultShopAddress(id: string): Promise<ShopAddress[]> {
  const next = setDefaultShopAddress(await loadShopAddresses(), id);
  await saveShopAddresses(next);
  return next;
}

/* ───────────── 현장별 스크랩북 (laim:shop:scrapbooks:v1) — 2027-01-02 · 3차 ───────────── */

/** 기기에 저장된 스크랩 폴더 목록 — 처음이면 기본 폴더('기본 찜')를 만들어 저장한다 */
export async function loadShopScrapbooks(): Promise<ShopScrapbook[]> {
  try {
    const raw = await AsyncStorage.getItem(SHOP_SCRAPBOOKS_KEY);
    const list = parseShopScrapbooks(raw);
    if (!raw) await AsyncStorage.setItem(SHOP_SCRAPBOOKS_KEY, serializeShopScrapbooks(list));
    return list;
  } catch {
    return [defaultScrapbook()];
  }
}

async function saveShopScrapbooks(list: ShopScrapbook[]): Promise<void> {
  try {
    await AsyncStorage.setItem(SHOP_SCRAPBOOKS_KEY, serializeShopScrapbooks(list));
  } catch {
    /* 저장 공간이 없으면 이번 실행 동안만 기억한다 */
  }
}

/** 새 폴더 — 이름이 틀리면 error 를 돌려주고 저장하지 않는다 */
export async function createShopScrapbook(name: string): Promise<{ list: ShopScrapbook[]; folder: ShopScrapbook | null; error: string }> {
  const res = createScrapbook(await loadShopScrapbooks(), name);
  if (res.folder) await saveShopScrapbooks(res.list);
  return res;
}

export async function renameShopScrapbook(id: string, name: string): Promise<{ list: ShopScrapbook[]; error: string }> {
  const res = renameScrapbook(await loadShopScrapbooks(), id, name);
  if (!res.error) await saveShopScrapbooks(res.list);
  return res;
}

export async function deleteShopScrapbook(id: string): Promise<{ list: ShopScrapbook[]; error: string }> {
  const res = deleteScrapbook(await loadShopScrapbooks(), id);
  if (!res.error) await saveShopScrapbooks(res.list);
  return res;
}

/** 폴더에 자재 담기(고른 옵션·수량까지) — 같은 자재·옵션이 이미 있으면 added:false */
export async function addShopScrapItem(
  folderId: string,
  item: ShopCartLine,
): Promise<{ list: ShopScrapbook[]; added: boolean; error: string }> {
  const res = addScrapItem(await loadShopScrapbooks(), folderId, item);
  if (!res.error && res.added) await saveShopScrapbooks(res.list);
  return res;
}

/** 폴더에서 자재 빼기 (key = scrapItemKey) */
export async function removeShopScrapItem(folderId: string, key: string): Promise<ShopScrapbook[]> {
  const next = removeScrapItem(await loadShopScrapbooks(), folderId, key);
  await saveShopScrapbooks(next);
  return next;
}

/* ───────────── 최근 본 상품 (laim:shop:recent:v1) — 2027-01-02 ───────────── */

/** 기기에 저장된 최근 본 상품 sku (최근 것이 앞 · 최대 10) */
export async function loadShopRecent(): Promise<string[]> {
  try {
    return parseRecentSkus(await AsyncStorage.getItem(SHOP_RECENT_KEY));
  } catch {
    return [];
  }
}

/** 최근 본 상품 맨 앞에 sku 를 넣어 저장하고 새 목록을 돌려준다 */
export async function rememberShopRecent(sku: string): Promise<string[]> {
  const prev = await loadShopRecent();
  const next = pushRecentSku(prev, sku);
  try {
    await AsyncStorage.setItem(SHOP_RECENT_KEY, JSON.stringify(next));
  } catch {
    /* 저장 공간이 없으면 이번 실행 동안만 기억한다 */
  }
  return next;
}

/** 내 주문 목록에 서버(로그인 계정) 주문을 합쳐 저장한다 — 기기에만 있던 휴대폰 번호·요청은 upsertShopOrder 가 지킨다 */
export async function mergeShopOrdersFromServer(server: ShopOrderRecord[]): Promise<ShopOrderRecord[]> {
  let list = await loadShopOrders();
  for (const rec of server || []) list = upsertShopOrder(list, rec);
  await saveShopOrders(list);
  return list;
}
