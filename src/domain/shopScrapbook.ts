/**
 * 라임 자재 편집샵 — 현장별 스크랩북 (자재 찜 폴더 · 2027-01-02 · 3차)
 *
 *  · 현장마다 폴더를 두고 마음에 든 자재를 고른 옵션까지 함께 저장한다.
 *    기기 AsyncStorage `laim:shop:scrapbooks:v1` 에 `[{ id, name, items:[{ sku, qty, options?, addedAt }], createdAt, updatedAt }]`.
 *  · 기본 폴더('기본 찜' · id 'default')는 늘 있다 — 지울 수 없고 이름은 바꿀 수 있다.
 *  · 같은 폴더에 같은 상품·같은 옵션이 이미 있으면 또 넣지 않는다(중복 방지).
 *  · React Native 를 쓰지 않는 순수 모듈 — 단위 테스트 `tests/shopScrapbook.test.mjs`.
 */

import { normalizeShopLineOptions, SHOP_MAX_QTY, cartLineKey, type ShopCartLine } from './shopCart.ts';

export const SHOP_SCRAPBOOKS_KEY = 'laim:shop:scrapbooks:v1';
export const SHOP_SCRAP_DEFAULT_ID = 'default';
export const SHOP_SCRAP_DEFAULT_NAME = '기본 찜';
export const SHOP_SCRAPBOOK_LIMITS = {
  nameMax: 24,
  foldersMax: 30,
  itemsPerFolderMax: 200,
  itemQtyMax: SHOP_MAX_QTY,
};

export interface ShopScrapItem {
  sku: string;
  qty: number;
  /** 고른 옵션 { 그룹id: 선택지id } — 없으면 기본 옵션 */
  options?: Record<string, string>;
  /** 담은 시각 (epoch ms) */
  addedAt: number;
}

export interface ShopScrapbook {
  id: string;
  name: string;
  items: ShopScrapItem[];
  createdAt: number;
  updatedAt: number;
}

function nowTs(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : fallback;
}

function cleanName(v: unknown): string {
  return String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, SHOP_SCRAPBOOK_LIMITS.nameMax);
}

function makeId(): string {
  return `sb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** 폴더 안 자재 한 줄의 키 — 같은 SKU 라도 옵션이 다르면 다른 자재다 */
export function scrapItemKey(item: { sku: string; options?: Record<string, string> | null } | null | undefined): string {
  return cartLineKey(item);
}

function parseScrapItem(raw: unknown): ShopScrapItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const sku = String(o.sku ?? '').trim().toUpperCase().slice(0, 40);
  if (!sku) return null;
  const q = Math.floor(Number(o.qty));
  const qty = Number.isFinite(q) && q >= 1 ? Math.min(SHOP_SCRAPBOOK_LIMITS.itemQtyMax, q) : 1;
  const options = normalizeShopLineOptions(o.options);
  return options ? { sku, qty, options, addedAt: nowTs(o.addedAt, Date.now()) } : { sku, qty, addedAt: nowTs(o.addedAt, Date.now()) };
}

export function defaultScrapbook(now = Date.now()): ShopScrapbook {
  return { id: SHOP_SCRAP_DEFAULT_ID, name: SHOP_SCRAP_DEFAULT_NAME, items: [], createdAt: now, updatedAt: now };
}

function dedupeItems(items: ShopScrapItem[]): ShopScrapItem[] {
  const seen = new Set<string>();
  const out: ShopScrapItem[] = [];
  for (const it of items) {
    const key = scrapItemKey(it);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(it);
    if (out.length >= SHOP_SCRAPBOOK_LIMITS.itemsPerFolderMax) break;
  }
  return out;
}

/**
 * AsyncStorage 문자열 → 스크랩북 폴더 목록.
 *  · 망가진 값은 버리고, 기본 폴더(id 'default')가 없으면 맨 앞에 만든다.
 *  · 폴더 안 자재는 같은 상품·옵션 중복을 버린다.
 */
export function parseShopScrapbooks(raw: string | null | undefined): ShopScrapbook[] {
  const now = Date.now();
  let parsed: unknown = null;
  if (raw) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }
  const listRaw = Array.isArray(parsed) ? parsed : [];
  const seen = new Set<string>();
  const out: ShopScrapbook[] = [];
  for (const r of listRaw) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) continue;
    const o = r as Record<string, unknown>;
    const id = String(o.id ?? '').trim().slice(0, 40) || makeId();
    if (seen.has(id)) continue;
    seen.add(id);
    const name = cleanName(o.name) || (id === SHOP_SCRAP_DEFAULT_ID ? SHOP_SCRAP_DEFAULT_NAME : '스크랩');
    const itemsRaw = Array.isArray(o.items) ? (o.items as unknown[]) : [];
    const items = dedupeItems(itemsRaw.slice(0, SHOP_SCRAPBOOK_LIMITS.itemsPerFolderMax).map(parseScrapItem).filter((x): x is ShopScrapItem => x !== null));
    out.push({
      id,
      name,
      items,
      createdAt: nowTs(o.createdAt, now),
      updatedAt: nowTs(o.updatedAt, now),
    });
    if (out.length >= SHOP_SCRAPBOOK_LIMITS.foldersMax) break;
  }
  if (!out.some((f) => f.id === SHOP_SCRAP_DEFAULT_ID)) {
    out.unshift(defaultScrapbook(now));
  }
  return out;
}

export function serializeShopScrapbooks(list: ShopScrapbook[]): string {
  return JSON.stringify(list);
}

export function defaultFolder(list: ShopScrapbook[]): ShopScrapbook {
  return (list || []).find((f) => f.id === SHOP_SCRAP_DEFAULT_ID) || (list || [])[0] || defaultScrapbook();
}

export function scrapbookById(list: ShopScrapbook[], id: string | null | undefined): ShopScrapbook | null {
  return (list || []).find((f) => f.id === id) || null;
}

/** 담아 둔 자재 모두 (모든 폴더 합) */
export function scrapCount(list: ShopScrapbook[]): number {
  return (list || []).reduce((s, f) => s + f.items.length, 0);
}

/** 이 상품·옵션이 들어 있는 폴더들 */
export function scrapFoldersForItem(list: ShopScrapbook[], item: { sku: string; options?: Record<string, string> | null }): ShopScrapbook[] {
  const key = scrapItemKey(item);
  if (!key) return [];
  return (list || []).filter((f) => f.items.some((it) => scrapItemKey(it) === key));
}

export function isItemScrapped(list: ShopScrapbook[], item: { sku: string; options?: Record<string, string> | null }): boolean {
  return scrapFoldersForItem(list, item).length > 0;
}

export interface ScrapbookNameCheck {
  ok: boolean;
  error: string;
  value: string;
}

/** 폴더 이름 검증 — 비어 있으면 안 되고 · 24자 이하 · 다른 폴더와 같은 이름 금지 */
export function validateScrapbookName(
  list: ShopScrapbook[],
  rawName: unknown,
  exceptId?: string | null,
): ScrapbookNameCheck {
  const name = cleanName(rawName);
  if (!name) return { ok: false, error: '폴더 이름을 입력해 주세요.', value: '' };
  if (String(rawName ?? '').trim().length > SHOP_SCRAPBOOK_LIMITS.nameMax) {
    return { ok: false, error: `폴더 이름은 ${SHOP_SCRAPBOOK_LIMITS.nameMax}자 이하로 입력해 주세요.`, value: name };
  }
  if ((list || []).some((f) => f.id !== exceptId && f.name === name)) {
    return { ok: false, error: '같은 이름의 폴더가 있어요.', value: name };
  }
  return { ok: true, error: '', value: name };
}

/** 새 폴더 — 이름이 틀리면 목록 그대로와 error */
export function createScrapbook(list: ShopScrapbook[], rawName: unknown, now = Date.now()): { list: ShopScrapbook[]; folder: ShopScrapbook | null; error: string } {
  const cur = list && list.length ? list : [defaultScrapbook(now)];
  if (cur.length >= SHOP_SCRAPBOOK_LIMITS.foldersMax) {
    return { list: cur, folder: null, error: `폴더는 ${SHOP_SCRAPBOOK_LIMITS.foldersMax}개까지 만들 수 있어요.` };
  }
  const check = validateScrapbookName(cur, rawName);
  if (!check.ok) return { list: cur, folder: null, error: check.error };
  const folder: ShopScrapbook = { id: makeId(), name: check.value, items: [], createdAt: now, updatedAt: now };
  return { list: [...cur, folder], folder, error: '' };
}

export function renameScrapbook(list: ShopScrapbook[], id: string, rawName: unknown, now = Date.now()): { list: ShopScrapbook[]; error: string } {
  const cur = list && list.length ? list : [defaultScrapbook(now)];
  const target = cur.find((f) => f.id === id);
  if (!target) return { list: cur, error: '폴더를 찾을 수 없어요.' };
  const check = validateScrapbookName(cur, rawName, id);
  if (!check.ok) return { list: cur, error: check.error };
  if (check.value === target.name) return { list: cur, error: '' };
  return { list: cur.map((f) => (f.id === id ? { ...f, name: check.value, updatedAt: now } : f)), error: '' };
}

/** 폴더 삭제 — 기본 폴더(id 'default')는 지울 수 없다. 남은 목록을 돌려준다 */
export function deleteScrapbook(list: ShopScrapbook[], id: string): { list: ShopScrapbook[]; error: string } {
  const cur = list && list.length ? list : [defaultScrapbook()];
  if (id === SHOP_SCRAP_DEFAULT_ID) return { list: cur, error: '기본 폴더는 지울 수 없어요. 이름을 바꿔서 쓰세요.' };
  if (!cur.some((f) => f.id === id)) return { list: cur, error: '폴더를 찾을 수 없어요.' };
  const next = cur.filter((f) => f.id !== id);
  return { list: next.length ? next : [defaultScrapbook()], error: '' };
}

/** 폴더에 자재 저장 — 같은 상품·옵션이 이미 있으면 그대로 둔다(새로 넣지 않음) */
export function addScrapItem(
  list: ShopScrapbook[],
  folderId: string,
  item: { sku: string; qty?: number; options?: Record<string, string> | null },
  now = Date.now(),
): { list: ShopScrapbook[]; added: boolean; error: string } {
  const cur = list && list.length ? list : [defaultScrapbook(now)];
  const folder = cur.find((f) => f.id === folderId);
  if (!folder) return { list: cur, added: false, error: '폴더를 찾을 수 없어요.' };
  const sku = String(item?.sku ?? '').trim().toUpperCase().slice(0, 40);
  if (!sku) return { list: cur, added: false, error: '상품을 찾을 수 없어요.' };
  const existing = folder.items.find((it) => scrapItemKey(it) === scrapItemKey({ sku, options: item.options }));
  if (existing) return { list: cur, added: false, error: '' };
  if (folder.items.length >= SHOP_SCRAPBOOK_LIMITS.itemsPerFolderMax) {
    return { list: cur, added: false, error: `폴더 하나에는 ${SHOP_SCRAPBOOK_LIMITS.itemsPerFolderMax}개까지 저장할 수 있어요.` };
  }
  const q = Math.floor(Number(item.qty));
  const qty = Number.isFinite(q) && q >= 1 ? Math.min(SHOP_SCRAPBOOK_LIMITS.itemQtyMax, q) : 1;
  const options = normalizeShopLineOptions(item.options);
  const nextItem: ShopScrapItem = options ? { sku, qty, options, addedAt: now } : { sku, qty, addedAt: now };
  return {
    list: cur.map((f) => (f.id === folderId ? { ...f, items: [nextItem, ...f.items], updatedAt: now } : f)),
    added: true,
    error: '',
  };
}

/** 폴더에서 자재 빼기 — key 는 scrapItemKey */
export function removeScrapItem(list: ShopScrapbook[], folderId: string, key: string, now = Date.now()): ShopScrapbook[] {
  return (list || []).map((f) =>
    f.id === folderId ? { ...f, items: f.items.filter((it) => scrapItemKey(it) !== key), updatedAt: now } : f,
  );
}

/** 폴더의 자재 중 카트 담기용 — 스크랩 항목 → 장바구니 줄 */
export function scrapItemToCartLine(it: ShopScrapItem): ShopCartLine {
  return it.options ? { sku: it.sku, qty: it.qty, options: { ...it.options } } : { sku: it.sku, qty: it.qty };
}

export interface ScrapCartResult {
  /** 실제로 장바구니에 담은 줄 */
  added: ShopCartLine[];
  /** 품절이라 뺀 자재 이름(또는 sku) */
  skippedSoldOut: string[];
  /** 지금 취급하지 않는(카탈로그에 없는) 자재 */
  skippedUnknown: string[];
}

/** 고른 자재들을 장바구니에 담을 줄로 — 품절 상품은 자동 제외 (2027-01-02 · 3차) */
export function scrapItemsForCart(
  items: ShopScrapItem[],
  bySku: Record<string, { name?: string; isSoldOut?: boolean } | undefined>,
): ScrapCartResult {
  const added: ShopCartLine[] = [];
  const skippedSoldOut: string[] = [];
  const skippedUnknown: string[] = [];
  for (const it of items || []) {
    const p = bySku?.[it.sku];
    if (!p) {
      skippedUnknown.push(it.sku);
      continue;
    }
    if (p.isSoldOut) {
      skippedSoldOut.push(String(p.name || it.sku));
      continue;
    }
    added.push(scrapItemToCartLine(it));
  }
  return { added, skippedSoldOut, skippedUnknown };
}

/** 품절로 빠진 자재를 알려 주는 한 줄 — 없으면 '' */
export function scrapCartNotice(res: ScrapCartResult): string {
  const parts: string[] = [];
  if (res.added.length) parts.push(`${res.added.length}종을 장바구니에 담았어요`);
  if (res.skippedSoldOut.length) parts.push(`품절 ${res.skippedSoldOut.length}종은 빼고 담았어요`);
  if (res.skippedUnknown.length) parts.push(`지금 취급하지 않는 ${res.skippedUnknown.length}종은 뺐어요`);
  return parts.join(' · ');
}
