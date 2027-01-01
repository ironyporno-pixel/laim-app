/**
 * 자재 편집샵 — 앱에서 여는 다리 (2027-01-02)
 *
 *  · 앱 안 브라우저로 https://laim.co.kr/shop/?return=laim://shop-return 을 연다.
 *    주문/견적 요청을 마친 웹 화면이 「라임 앱으로 돌아가 내 주문에 저장」을 누르면
 *    `laim://shop-return?orderNo=LM-…` 로 돌아오고, 여기서 그 번호로 요청을 조회해
 *    기기 AsyncStorage(`laim:shop:orders:v1`)에 저장한다.
 *  · 저장은 기기에만 — 다른 기기와 자동 동기화되지 않는다(주문번호로 한 건씩 조회 가능).
 *  · 웹 쇼핑몰의 localStorage 와 앱 AsyncStorage 는 서로 다른 저장소다 — 앱의 「내 주문」은
 *    앱에서 연 자재 편집샵에서 접수한 요청만 보인다.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as WebBrowser from 'expo-web-browser';
import { Linking, Platform } from 'react-native';

import { apiGetShopOrder } from '@/api/client';
import {
  SHOP_OPEN_URL,
  SHOP_ORDERS_KEY,
  SHOP_ORDER_STATUS_LABEL,
  SHOP_RETURN_URL,
  SHOP_URL,
  parseShopOrders,
  serializeShopOrders,
  shopOrderFromApi,
  shopReturnOrderNo,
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

export interface OpenShopResult {
  /** 앱으로 돌아와 내 주문에 저장한 주문번호 */
  savedOrderNo?: string;
}

/**
 * 자재 편집샵 열기 — 앱 안 브라우저(ASWebAuthenticationSession / Chrome 커스텀 탭)로 연다.
 *  · 돌아오는 딥링크(laim://shop-return?orderNo=…)를 받으면 조회해 저장한다.
 *  · iOS 가 동의 창을 곧바로 취소한 경우(1.2초 안의 cancel)에는 일반 브라우저 시트로라도 열어 준다
 *    (그 경우 주문은 웹 화면의 '내 요청'에만 남는다 — 앱 내 주문에는 저장되지 않는다).
 */
export async function openShopInApp(): Promise<OpenShopResult> {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.location) window.location.assign(SHOP_OPEN_URL);
    return {};
  }
  const startedAt = Date.now();
  try {
    const res = await WebBrowser.openAuthSessionAsync(SHOP_OPEN_URL, SHOP_RETURN_URL);
    if (res.type === 'success' && res.url) {
      const orderNo = shopReturnOrderNo(res.url);
      if (!orderNo) return {};
      const rec: ShopOrderRecord = (await fetchShopOrder(orderNo)) || {
        orderNo,
        createdAt: Date.now(),
        status: 'requested',
        statusLabel: SHOP_ORDER_STATUS_LABEL,
        itemCount: 0,
        lineCount: 0,
        subtotalKrw: 0,
        items: [],
      };
      await saveShopOrder(rec);
      return { savedOrderNo: orderNo };
    }
    if (res.type === 'cancel' && Date.now() - startedAt < 1200) {
      try {
        await WebBrowser.openBrowserAsync(SHOP_URL);
      } catch {
        /* 아래 폴백 없음 — 사용자가 동의 창을 닫은 경우 */
      }
    }
    return {};
  } catch {
    try {
      await WebBrowser.openBrowserAsync(SHOP_URL);
    } catch {
      Linking.openURL(SHOP_URL).catch(() => {});
    }
    return {};
  }
}
