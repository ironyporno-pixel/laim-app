import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import {
  SHOP_CART_KEY,
  cartAdd,
  cartClear,
  cartRemove,
  cartSetQty,
  parseShopCart,
  serializeShopCart,
  type ShopCartLine,
} from '@/domain/shopCart';

/**
 * 자재 편집샵 장바구니 스토어 (2027-01-02 — 앱 안 네이티브 /shop)
 *
 *  · ShopOrdersStore 와 같은 작은 외부 스토어(useSyncExternalStore) — 화면 · 시트 · 헤더 알약이 같은 값을 본다.
 *  · 저장은 기기 안 AsyncStorage(`laim:shop:cart:v1`)에만 — 앱을 껐다 켜도 담아 둔 자재가 남는다.
 *  · 화면이 열릴 때 hydrateShopCart() 로 한 번 읽어 온다. 그 전에 사용자가 담아 버렸다면
 *    (touched) 읽어 온 값으로 덮어쓰지 않는다 — 방금 담은 것이 사라지지 않게.
 *  · 순수 계산은 src/domain/shopCart.ts, 이 파일은 저장 · 구독만 맡는다.
 */

let lines: ShopCartLine[] = [];
let hydrated = false;
let touched = false;
let hydrating: Promise<void> | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): ShopCartLine[] {
  return lines;
}

function emit() {
  listeners.forEach((l) => l());
}

function persist() {
  AsyncStorage.setItem(SHOP_CART_KEY, serializeShopCart(lines)).catch(() => {
    /* 저장 공간이 없으면 이번 실행 동안만 기억한다 */
  });
}

function commit(next: ShopCartLine[]) {
  if (next === lines) return;
  lines = next;
  touched = true;
  persist();
  emit();
}

/** 기기에 저장된 장바구니를 한 번 읽어 온다 (여러 번 불러도 한 번만 읽는다) */
export function hydrateShopCart(): Promise<void> {
  if (hydrated) return Promise.resolve();
  if (hydrating) return hydrating;
  hydrating = AsyncStorage.getItem(SHOP_CART_KEY)
    .then((raw) => {
      if (!touched) {
        lines = parseShopCart(raw);
        emit();
      }
      hydrated = true;
    })
    .catch(() => {
      hydrated = true;
    })
    .finally(() => {
      hydrating = null;
    });
  return hydrating;
}

export function getShopCart(): ShopCartLine[] {
  return lines;
}

/** 담기 — 옵션까지 같으면 수량을 더한다(최대 999). 옵션이 다르면 별도 줄 */
export function addShopCartItem(sku: string, qty: number = 1, options?: Record<string, string> | null) {
  commit(cartAdd(lines, sku, qty, options));
}

/** 수량 바꾸기 — key 는 cartLineKey(줄). 1 미만이면 뺀다 */
export function setShopCartQty(key: string, qty: number) {
  commit(cartSetQty(lines, key, qty));
}

export function removeShopCartItem(key: string) {
  commit(cartRemove(lines, key));
}

/** 주문/견적 요청을 접수하면 장바구니를 비운다 */
export function clearShopCart() {
  commit(cartClear());
}

/** 화면에서 쓰는 구독 훅 — 스토어가 바뀌면 다시 그린다 */
export function useShopCartLines(): ShopCartLine[] {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
