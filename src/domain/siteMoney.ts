/**
 * 현장 노트 3~4단계 — 자재 발주 · 돈(원장) · 내 지갑 · 초대 코드 순수 도우미 (2026-12-29)
 *
 *  · 자재 발주: 이름 · 단가 · 수량 · 금액(단가×수량) · 도착일 · 공정(21종) · 상태(ordered 발주중 | received 입고완료) · 거래처 · 메모
 *      - 관리자는 단가·금액·거래처를 보고 쓰고, 작업자는 이름·도착일·공정·상태만 (서버가 응답에서 단가·금액을 아예 뺀다)
 *      - 자재 도착일이 그 공정의 시작일보다 늦으면 경고 (materialArrivalWarning)
 *  · 돈 원장 종류: income_quote(견적·입금 확인) | labor_pay(인건비·일당) | material_cost(자재비) | client_payment(발주자 입금) | other_expense(기타 지출)
 *      - 요약: 견적 금액 − 자재합 − 인건비·기타지출 = 예상 이익
 *  · 내 지갑: 행위(현장에서 나는 역할)에 따라 합계 칸이 달라진다 — 받을 돈 / 나갈 돈 / 내 일당 / 낼 돈
 *  · 초대 코드: 6~8자리 영문 대문자·숫자, 작업자(worker) · 발주자(client) 역할
 *
 *  ※ 서버 응답 모양은 projects/laim-web/functions/_lib/site-money.ts · site-invites.ts 와 같다.
 */
import { kstTodayYmd, normalizeSiteDateInput, type SiteRole } from './sites.ts';

/* ───────────────────────── 자재 발주 ───────────────────────── */

export const MATERIAL_STATUSES = ['ordered', 'received'] as const;
export type MaterialStatus = (typeof MATERIAL_STATUSES)[number];

export const MATERIAL_STATUS_LABELS: Record<MaterialStatus, string> = {
  ordered: '발주중',
  received: '입고완료',
};

export interface SiteMaterialFull {
  id: string;
  site_id: string;
  name: string;
  unit_price: number;
  qty: number;
  amount: number;
  arrival_date: string;
  process_code: string | null;
  status: MaterialStatus;
  vendor: string;
  memo: string;
  created_by: string;
  created_at: number;
  updated_at: number;
}

/** 작업자 응답 — 단가·금액·거래처·메모가 없다 */
export interface SiteMaterialWorker {
  id: string;
  site_id: string;
  name: string;
  arrival_date: string;
  process_code: string | null;
  status: MaterialStatus;
  created_at: number;
  updated_at: number;
}

/** 관리자 응답은 전체, 작업자 응답은 일부 — 화면에서는 선택 필드로 다룬다 */
export interface SiteMaterialView {
  id: string;
  site_id: string;
  name: string;
  arrival_date: string;
  process_code: string | null;
  status: MaterialStatus;
  created_at: number;
  updated_at: number;
  unit_price?: number;
  qty?: number;
  amount?: number;
  vendor?: string;
  memo?: string;
}

export function normalizeMaterialStatus(value: unknown): MaterialStatus {
  const v = String(value ?? '').trim().toLowerCase();
  return (MATERIAL_STATUSES as readonly string[]).includes(v) ? (v as MaterialStatus) : 'ordered';
}

export function materialStatusLabel(value: unknown): string {
  return MATERIAL_STATUS_LABELS[normalizeMaterialStatus(value)];
}

/** 입고확인 토글 — 발주중 ↔ 입고완료 */
export function nextMaterialStatus(current: unknown): MaterialStatus {
  return normalizeMaterialStatus(current) === 'received' ? 'ordered' : 'received';
}

export function materialAmount(unitPrice: number, qty: number): number {
  return Math.round((Number(unitPrice) || 0) * (Number(qty) || 0));
}

/** 자재 목록 합계 (관리자 응답에만 amount 가 있다) */
export function materialsTotal(list: SiteMaterialView[]): number {
  return list.reduce((s, m) => s + (Number(m.amount) || 0), 0);
}

export function isMaterialReceived(m: Pick<SiteMaterialView, 'status'>): boolean {
  return normalizeMaterialStatus(m.status) === 'received';
}

/* ───────────────────────── 돈 원장 ───────────────────────── */

export const LEDGER_KINDS = ['income_quote', 'labor_pay', 'material_cost', 'client_payment', 'other_expense'] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

export const LEDGER_KIND_LABELS: Record<LedgerKind, string> = {
  income_quote: '견적 · 입금 확인',
  labor_pay: '인건비 · 일당',
  material_cost: '자재비',
  client_payment: '발주자 입금',
  other_expense: '기타 지출',
};

/** 돈 탭에서 새 내역을 만들 때 고르는 종류 순서 (지출 → 수금 순) */
export const LEDGER_FORM_KINDS: LedgerKind[] = ['labor_pay', 'other_expense', 'client_payment', 'material_cost', 'income_quote'];

export function normalizeLedgerKind(value: unknown): LedgerKind {
  const v = String(value ?? '').trim().toLowerCase();
  return (LEDGER_KINDS as readonly string[]).includes(v) ? (v as LedgerKind) : 'other_expense';
}

export function ledgerKindLabel(value: unknown): string {
  return LEDGER_KIND_LABELS[normalizeLedgerKind(value)];
}

/** 지출로 합산되는 종류 (자재 합은 site_materials 쪽에서 따로 센다) */
export function ledgerKindIsExpense(kind: unknown): boolean {
  const k = normalizeLedgerKind(kind);
  return k === 'labor_pay' || k === 'material_cost' || k === 'other_expense';
}

export interface SiteLedgerEntry {
  id: string;
  site_id: string;
  user_id: string | null;
  user_name: string;
  kind: LedgerKind;
  title: string;
  amount: number;
  work_date: string;
  schedule_id: string | null;
  paid: boolean;
  memo: string;
  created_by: string;
  created_at: number;
  updated_at: number;
}

export interface SiteMoneySummary {
  quote_amount: number;
  material_total: number;
  labor_total: number;
  other_total: number;
  expense_total: number;
  remaining_budget: number;
  expected_profit: number;
  client_paid_total: number;
  receivable: number;
  material_count: number;
  entry_count: number;
}

/* ───────────────────────── 내 지갑 ───────────────────────── */

export interface WalletEntry {
  id: string;
  site_id: string;
  site_name: string;
  role: SiteRole;
  kind: LedgerKind;
  title: string;
  amount: number;
  work_date: string;
  paid: boolean;
  memo: string;
  user_id: string | null;
  user_name: string;
  is_mine: boolean;
  can_toggle_paid: boolean;
}

export interface WalletSiteRollup {
  site_id: string;
  site_name: string;
  role: SiteRole;
  entry_count: number;
  quote_amount?: number;
  receivable?: number;
  collected?: number;
  payable?: number;
  material_total?: number;
  my_labor_total?: number;
  my_labor_paid?: number;
  my_labor_unpaid?: number;
  client_paid?: number;
  client_due?: number;
}

export interface WalletSummary {
  receivable: number;
  collected: number;
  payable: number;
  material_total: number;
  my_labor_total: number;
  my_labor_paid: number;
  my_labor_unpaid: number;
  client_paid: number;
  client_due: number;
  entry_count: number;
}

export interface WalletResponse {
  ok: true;
  month: string;
  summary: WalletSummary;
  sites: WalletSiteRollup[];
  entries: WalletEntry[];
  by_date: Record<string, WalletEntry[]>;
}

/** 월별 합계 카드 네 칸 — 실제 데이터가 있는 항목만 강조(active)한다 */
export interface WalletSummaryTile {
  key: 'receivable' | 'payable' | 'my_labor' | 'client';
  label: string;
  amount: number;
  active: boolean;
  hint: string;
}

export function walletSummaryTiles(summary: Partial<WalletSummary> | null | undefined): WalletSummaryTile[] {
  const s = summary ?? {};
  const receivable = Number(s.receivable) || 0;
  const payable = Number(s.payable) || 0;
  const myLabor = Number(s.my_labor_total) || 0;
  const collected = Number(s.collected) || 0;
  const laborPaid = Number(s.my_labor_paid) || 0;
  const laborUnpaid = Number(s.my_labor_unpaid) || 0;
  const clientPaid = Number(s.client_paid) || 0;
  const clientDue = Number(s.client_due) || 0;
  const anyRole = receivable > 0 || payable > 0 || myLabor > 0 || clientPaid > 0 || clientDue > 0;
  const tiles: WalletSummaryTile[] = [
    { key: 'receivable', label: '받을 돈', amount: receivable, active: receivable > 0, hint: collected > 0 ? `받은 돈 ${formatWon(collected)}` : '관리자 현장 견적 금액' },
    { key: 'payable', label: '나갈 돈', amount: payable, active: payable > 0, hint: '자재 + 인건비 + 기타' },
    { key: 'my_labor', label: '내 일당', amount: myLabor, active: myLabor > 0, hint: myLabor > 0 ? `입금 ${formatWon(laborPaid)} · 대기 ${formatWon(laborUnpaid)}` : '작업자 현장 내 일당' },
    { key: 'client', label: '낼 돈', amount: clientDue > 0 ? clientDue : clientPaid, active: clientDue > 0 || clientPaid > 0, hint: clientPaid > 0 ? `입금한 돈 ${formatWon(clientPaid)}` : '발주자 현장 입금 내역' },
  ];
  return tiles.map((t) => ({ ...t, active: anyRole && t.active }));
}

/** 지갑 내역을 날짜별로 묶기 (work_date 없으면 '' 키) */
export function groupWalletEntriesByDate(entries: WalletEntry[]): { ymd: string; items: WalletEntry[] }[] {
  const map = new Map<string, WalletEntry[]>();
  for (const e of entries) {
    const key = e.work_date || '';
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(e);
  }
  return Array.from(map.entries())
    .sort((a, b) => (a[0] === '' ? 1 : b[0] === '' ? -1 : a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
    .map(([ymd, items]) => ({ ymd, items }));
}

/* ───────────────────────── 금액 표기 ───────────────────────── */

/** 1234567 → '1,234,567' */
export function commaNumber(n: number): string {
  const num = Math.round(Number(n) || 0);
  const neg = num < 0;
  const digits = String(Math.abs(num));
  let out = '';
  for (let i = 0; i < digits.length; i += 1) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += ',';
    out += digits[i];
  }
  return (neg ? '-' : '') + out;
}

/** 9800000 → '9,800,000원' */
export function formatWon(n: number | null | undefined): string {
  return `${commaNumber(Number(n) || 0)}원`;
}

/** 9800000 → '980만원' · 15000 → '1.5만원' · 9000 → '9,000원' (금액 요약 상자용) */
export function formatWonShort(n: number | null | undefined): string {
  const num = Number(n) || 0;
  const abs = Math.abs(num);
  if (abs < 10000) return formatWon(num);
  const man = num / 10000;
  const rounded = Math.round(man * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${text}만원`;
}

/* ───────────────────────── 입력 검증 ───────────────────────── */

export function normalizeProcessCode(value: unknown): string | null {
  const s = String(value ?? '').trim();
  return s || null;
}

export interface MaterialFormValues {
  name: string;
  unitPrice: string;
  qty: string;
  arrivalDate: string;
  processCode: string | null;
  status: MaterialStatus;
  vendor: string;
  memo: string;
}

export const EMPTY_MATERIAL_FORM: MaterialFormValues = {
  name: '',
  unitPrice: '',
  qty: '1',
  arrivalDate: '',
  processCode: null,
  status: 'ordered',
  vendor: '',
  memo: '',
};

export function materialFormFromMaterial(m: SiteMaterialView): MaterialFormValues {
  return {
    name: m.name ?? '',
    unitPrice: m.unit_price === undefined || m.unit_price === null ? '' : String(m.unit_price),
    qty: m.qty === undefined || m.qty === null ? '1' : String(m.qty),
    arrivalDate: m.arrival_date ?? '',
    processCode: m.process_code ?? null,
    status: normalizeMaterialStatus(m.status),
    vendor: m.vendor ?? '',
    memo: m.memo ?? '',
  };
}

export interface MaterialFormPayload {
  name: string;
  arrival_date: string;
  process_code: string | null;
  status: MaterialStatus;
  unit_price?: number;
  qty?: number;
  vendor?: string;
  memo?: string;
}

export interface MaterialFormResult {
  ok: boolean;
  error: string | null;
  payload: MaterialFormPayload | null;
}

/** 자재 폼 검증 — 관리자(owner)만 단가·수량·거래처·메모를 보낸다 */
export function validateMaterialForm(
  form: MaterialFormValues,
  opts: { owner: boolean; todayYmd?: string },
): MaterialFormResult {
  const today = opts.todayYmd ?? kstTodayYmd();
  const name = String(form.name ?? '').trim();
  if (!name) return { ok: false, error: '자재 이름을 입력해 주세요.', payload: null };
  if (name.length > 80) return { ok: false, error: '자재 이름은 80자 이하로 입력해 주세요.', payload: null };
  const arrival = normalizeSiteDateInput(form.arrivalDate, today);
  if (!arrival.ok) return { ok: false, error: arrival.error, payload: null };
  const status = normalizeMaterialStatus(form.status);
  const processCode = form.processCode ? String(form.processCode).trim() : null;

  if (!opts.owner) {
    return {
      ok: true,
      error: null,
      payload: { name, arrival_date: arrival.value, process_code: processCode, status },
    };
  }

  const priceRaw = String(form.unitPrice ?? '').replace(/[^0-9]/g, '');
  const unitPrice = priceRaw ? Number(priceRaw) : 0;
  if (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 9_999_999_999) {
    return { ok: false, error: '단가는 0 이상의 숫자로 입력해 주세요.', payload: null };
  }
  const qtyRaw = String(form.qty ?? '').trim() || '1';
  const qty = Number(qtyRaw.replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(qty) || qty <= 0 || qty > 1_000_000) {
    return { ok: false, error: '수량은 0보다 큰 숫자로 입력해 주세요.', payload: null };
  }
  const vendor = String(form.vendor ?? '').trim();
  if (vendor.length > 60) return { ok: false, error: '거래처는 60자 이하로 입력해 주세요.', payload: null };
  const memo = String(form.memo ?? '').trim();
  if (memo.length > 300) return { ok: false, error: '메모는 300자 이하로 입력해 주세요.', payload: null };

  return {
    ok: true,
    error: null,
    payload: {
      name,
      arrival_date: arrival.value,
      process_code: processCode,
      status,
      unit_price: Math.round(unitPrice),
      qty: Math.round(qty * 1000) / 1000,
      vendor,
      memo,
    },
  };
}

export interface LedgerFormValues {
  kind: LedgerKind;
  title: string;
  amount: string;
  workDate: string;
  paid: boolean;
  memo: string;
  /** 일당을 받을 현장 사람 (선택) — 고르면 그 사람 내 지갑에 쌓인다 */
  userId?: string | null;
}

export const EMPTY_LEDGER_FORM: LedgerFormValues = {
  kind: 'labor_pay',
  title: '',
  amount: '',
  workDate: '',
  paid: false,
  memo: '',
  userId: null,
};

export function ledgerFormFromEntry(e: SiteLedgerEntry): LedgerFormValues {
  return {
    kind: normalizeLedgerKind(e.kind),
    title: e.title ?? '',
    amount: e.amount ? String(e.amount) : '',
    workDate: e.work_date ?? '',
    paid: !!e.paid,
    memo: e.memo ?? '',
    userId: e.user_id ?? null,
  };
}

export interface LedgerFormPayload {
  kind: LedgerKind;
  title: string;
  amount: number;
  work_date: string;
  paid: boolean;
  memo: string;
  user_id: string | null;
}

export interface LedgerFormResult {
  ok: boolean;
  error: string | null;
  payload: LedgerFormPayload | null;
}

/** 돈 원장 폼 검증 — 내용 1~60 · 금액 0 이상 정수 원 · 날짜는 비워도 된다 */
export function validateLedgerForm(form: LedgerFormValues, todayYmd: string = kstTodayYmd()): LedgerFormResult {
  const title = String(form.title ?? '').trim();
  if (!title) return { ok: false, error: '내용을 입력해 주세요.', payload: null };
  if (title.length > 60) return { ok: false, error: '내용은 60자 이하로 입력해 주세요.', payload: null };
  const amountRaw = String(form.amount ?? '').replace(/[^0-9]/g, '');
  if (!amountRaw) return { ok: false, error: '금액을 숫자로 입력해 주세요.', payload: null };
  const amount = Number(amountRaw);
  if (!Number.isFinite(amount) || amount < 0 || amount > 9_999_999_999) {
    return { ok: false, error: '금액은 0 이상의 숫자로 입력해 주세요.', payload: null };
  }
  const date = normalizeSiteDateInput(form.workDate, todayYmd);
  if (!date.ok) return { ok: false, error: date.error, payload: null };
  const memo = String(form.memo ?? '').trim();
  if (memo.length > 300) return { ok: false, error: '메모는 300자 이하로 입력해 주세요.', payload: null };
  return {
    ok: true,
    error: null,
    payload: {
      kind: normalizeLedgerKind(form.kind),
      title,
      amount: Math.round(amount),
      work_date: date.value,
      paid: !!form.paid,
      memo,
      user_id: form.userId && String(form.userId).trim() ? String(form.userId).trim() : null,
    },
  };
}

/** 견적 금액 입력 — 빈 값이면 null(지움), 0 이상 정수 원 */
export function parseQuoteAmountInput(raw: string): { ok: boolean; value: number | null; error: string | null } {
  const digits = String(raw ?? '').replace(/[^0-9]/g, '');
  if (!digits) return { ok: true, value: null, error: null };
  const n = Number(digits);
  if (!Number.isFinite(n) || n < 0 || n > 9_999_999_999) {
    return { ok: false, value: null, error: '금액은 0 이상의 숫자로 입력해 주세요.' };
  }
  return { ok: true, value: Math.round(n), error: null };
}

/* ───────────────────────── 자재 도착일 ↔ 공정 시작일 경고 ───────────────────────── */

export interface ArrivalWarning {
  late: boolean;
  processStart: string | null;
  message: string | null;
}

/**
 * 자재 도착일이 그 공정(process_code)의 가장 빠른 일정 시작일보다 늦으면 경고.
 * 일정이 없거나 도착일·공정이 비어 있으면 경고 없음.
 */
export function materialArrivalWarning(
  material: { arrival_date?: string; process_code?: string | null },
  schedules: { process_code?: string | null; work_date?: string; end_date?: string }[],
): ArrivalWarning {
  const arrival = String(material.arrival_date ?? '').trim();
  const proc = String(material.process_code ?? '').trim();
  if (!arrival || !proc) return { late: false, processStart: null, message: null };
  const starts = schedules
    .filter((s) => String(s.process_code ?? '').trim() === proc && s.work_date)
    .map((s) => s.work_date as string)
    .sort();
  if (starts.length === 0) return { late: false, processStart: null, message: null };
  const processStart = starts[0];
  if (arrival > processStart) {
    return {
      late: true,
      processStart,
      message: `「${proc}」 공정 시작일(${formatSiteDayShort(processStart)})보다 자재 도착일(${formatSiteDayShort(arrival)})이 늦어요`,
    };
  }
  return { late: false, processStart, message: null };
}

function formatSiteDayShort(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  return `${Number(m[2])}.${Number(m[3])}`;
}

/* ───────────────────────── 초대 코드 (4단계) ───────────────────────── */

export const INVITE_ROLES = ['worker', 'client'] as const;
export type InviteRole = (typeof INVITE_ROLES)[number];

export const INVITE_ROLE_LABELS: Record<InviteRole, string> = {
  worker: '작업자',
  client: '발주자',
};

export const INVITE_ROLE_HINTS: Record<InviteRole, string> = {
  worker: '일정 체크 · 자재 입고확인 · 3D 스캔 붙이기 (돈 탭은 안 보여요)',
  client: '일정 · 진행 상황 보기 (돈 탭 · 자재 단가는 안 보여요)',
};

export interface SiteInvite {
  code: string;
  site_id: string;
  role: InviteRole;
  created_by: string;
  expires_at: number;
  expired: boolean;
  used_count: number;
  max_uses: number | null;
  remaining_uses: number | null;
  created_at: number;
}

export function normalizeInviteRole(value: unknown): InviteRole {
  const v = String(value ?? '').trim().toLowerCase();
  return v === 'client' ? 'client' : 'worker';
}

export function inviteRoleLabel(value: unknown): string {
  return INVITE_ROLE_LABELS[normalizeInviteRole(value)];
}

/** 초대 코드 입력 정리 — 대문자 · 공백/하이픈 제거 */
export function normalizeInviteCodeInput(value: unknown): string {
  return String(value ?? '')
    .toUpperCase()
    .replace(/[\s\-_]/g, '');
}

export function isValidInviteCode(value: unknown): boolean {
  return /^[A-Z0-9]{6,8}$/.test(normalizeInviteCodeInput(value));
}

/** 'D-3' · '오늘까지' · '만료됨' */
export function inviteExpiryLabel(expiresAt: number, now: number = Date.now()): string {
  if (!expiresAt || !Number.isFinite(Number(expiresAt))) return '';
  const diff = Number(expiresAt) - now;
  if (diff <= 0) return '만료됨';
  const days = Math.ceil(diff / 86400000);
  if (days <= 1) return '오늘까지';
  return `D-${days}`;
}

/** '0/1명 사용 · 1명 남음' · '2명 사용 · 인원 제한 없음' */
export function inviteUsageLabel(invite: Pick<SiteInvite, 'used_count' | 'max_uses' | 'remaining_uses'>): string {
  const used = Number(invite.used_count) || 0;
  if (invite.max_uses === null || invite.max_uses === undefined) return `${used}명 사용 · 인원 제한 없음`;
  const remaining = invite.remaining_uses === null || invite.remaining_uses === undefined
    ? Math.max(0, invite.max_uses - used)
    : invite.remaining_uses;
  return `${used}/${invite.max_uses}명 사용 · ${remaining}명 남음`;
}

/** 6자리 숫자 초대 코드가 아니라 영문 대문자·숫자 6~8자리인지 */
export function inviteCodeError(raw: string): string | null {
  const code = normalizeInviteCodeInput(raw);
  if (!code) return '초대 코드를 입력해 주세요.';
  if (!isValidInviteCode(code)) return '초대 코드는 6~8자리 영문 대문자와 숫자예요.';
  return null;
}

/* ───────────────────────── 역할별 화면 권한 (화면에서 한 번 더 막는다) ───────────────────────── */

export function canManageMoney(role: unknown): boolean {
  return role === 'owner';
}

export function canToggleMaterialStatus(role: unknown): boolean {
  return role === 'owner' || role === 'worker';
}

export function canSeeMaterials(role: unknown): boolean {
  return role === 'owner' || role === 'worker';
}

export function canManageInvites(role: unknown): boolean {
  return role === 'owner';
}
