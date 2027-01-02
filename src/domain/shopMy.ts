/**
 * 라임 자재 편집샵 — 내 적립금 · 재입고 알림 신청 목록 순수 모듈 (2027-01-02)
 *
 *  · GET /api/me/shop-points → { balance, ledger:[{ id, orderNo, amount, type, createdAt }] }
 *      type: 'earn'(배송 완료 적립 · +) · 'cancel'(취소·반품 회수 · 음수) · 'use'(사용 · 음수)
 *  · GET /api/me/shop-restock → { items:[{ sku, name, priceKrw, image, requestedAt, notifiedAt }] }
 *  · React Native 를 쓰지 않는 순수 모듈 — 단위 테스트 `tests/shopCheckout.test.mjs`.
 */

export interface ShopPointEntry {
  id: number;
  orderNo: string;
  /** +적립 / -회수 · 사용 */
  amount: number;
  type: string;
  /** '적립' | '회수' | '사용' */
  typeLabel: string;
  createdAt: number;
}

export interface ShopPointsSummary {
  balance: number;
  ledger: ShopPointEntry[];
}

const str = (v: unknown, max = 120): string => String(v == null ? '' : v).trim().slice(0, max);
const int = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : 0;
};

export function shopPointTypeLabel(type: unknown): string {
  const t = String(type ?? '').toLowerCase();
  if (t === 'earn') return '적립';
  if (t === 'cancel') return '회수';
  if (t === 'use') return '사용';
  return '적립금';
}

/** 적립금 숫자 표기 — '+1,200원' / '-300원' / '0원' */
export function shopPointAmountText(amount: number): string {
  const n = int(amount);
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toLocaleString('ko-KR')}원`;
}

/** GET /api/me/shop-points 응답 → 화면용 (어긋난 값은 0 · 항목은 최대 50) */
export function parseShopPoints(raw: unknown): ShopPointsSummary {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { balance: 0, ledger: [] };
  const o = raw as Record<string, unknown>;
  const rows = Array.isArray(o.ledger) ? (o.ledger as unknown[]) : [];
  const ledger: ShopPointEntry[] = [];
  for (const r of rows) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) continue;
    const x = r as Record<string, unknown>;
    const type = str(x.type, 20) || 'earn';
    ledger.push({
      id: int(x.id),
      orderNo: str(x.orderNo, 40),
      amount: int(x.amount),
      type,
      typeLabel: shopPointTypeLabel(type),
      createdAt: int(x.createdAt),
    });
    if (ledger.length >= 50) break;
  }
  return { balance: int(o.balance), ledger };
}

/* ───────────── 재입고 알림 신청 ───────────── */

export interface ShopRestockItem {
  sku: string;
  name: string;
  priceKrw: number;
  image: string;
  requestedAt: number;
  notifiedAt: number;
}

/** GET /api/me/shop-restock 응답 → 신청 목록 (최신 신청 순 · 빈 sku 버림) */
export function parseShopRestockList(raw: unknown): ShopRestockItem[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
  const o = raw as Record<string, unknown>;
  const rows = Array.isArray(o.items) ? (o.items as unknown[]) : [];
  const out: ShopRestockItem[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) continue;
    const x = r as Record<string, unknown>;
    const sku = str(x.sku, 40).toUpperCase();
    if (!sku || seen.has(sku)) continue;
    seen.add(sku);
    out.push({
      sku,
      name: str(x.name, 120) || sku,
      priceKrw: Math.max(0, int(x.priceKrw)),
      image: str(x.image, 300),
      requestedAt: int(x.requestedAt),
      notifiedAt: int(x.notifiedAt),
    });
    if (out.length >= 100) break;
  }
  return out.sort((a, b) => b.requestedAt - a.requestedAt);
}

/** 재입고 신청 성공 안내 — 서버 문구가 있으면 그대로 */
export function shopRestockMessage(on: boolean, serverMessage?: string): string {
  if (serverMessage) return serverMessage;
  return on ? '재입고되면 알려 드릴게요.' : '재입고 알림을 취소했어요.';
}

/** 재입고 알림은 로그인한 사람만 신청할 수 있다 — 로그인 안내 */
export const SHOP_RESTOCK_LOGIN_REQUIRED = '로그인 후 재입고 알림을 받을 수 있어요.';
