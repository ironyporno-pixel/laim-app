/**
 * 자재 편집샵 — 기기 안 주문/견적 요청 기록 다리 (2027-01-02)
 *
 *  · 자재 편집샵은 앱 안 네이티브 화면 `src/app/shop.tsx`(/shop)로 열린다 (예전의 앱 안 브라우저 WebBrowser 없음).
 *  · 주문/견적 요청을 접수하면 그 기록을 기기 AsyncStorage(`laim:shop:orders:v1`)에 저장한다.
 *    「내 주문」 시트(ShopOrdersSheet)와 마이 탭 타일(MyPanel)이 이 목록을 읽는다.
 *  · 저장은 기기에만 — 다른 기기와 자동 동기화되지 않는다(주문번호로 한 건씩 조회 가능: GET /api/shop/orders?orderNo=).
 *  · 웹 쇼핑몰(https://laim.co.kr/shop/)의 localStorage 와 앱 AsyncStorage 는 서로 다른 저장소다 —
 *    앱의 「내 주문」은 앱에서 접수한 요청만 보인다. 외부 유입용 웹 쇼핑몰은 그대로 둔다.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { apiGetShopOrder } from '@/api/client';
import {
  SHOP_ORDERS_KEY,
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

/** 내 주문 상태 새로고침 — 조회되면 저장하고 돌려준다 */
export async function refreshShopOrder(orderNo: string): Promise<ShopOrderRecord | null> {
  const rec = await fetchShopOrder(orderNo);
  if (rec) await saveShopOrder(rec);
  return rec;
}
