/**
 * 14번 「영수증 → 현장 지출」 — 영수증 OCR 글에서 날짜·상호·품목·금액 초안을 뽑는 순수 도메인
 *
 *  · 문서 스캔(DocScanTool)의 OCR 글(text)을 그대로 넣으면 parseReceiptText 가 초안(ReceiptDraft)을 만든다.
 *  · 사람이 저장 전 화면에서 날짜·상호·품목·금액·지출 종류를 고칠 수 있고, 고른 현장의 돈 원장에
 *    지출(labor_pay · material_cost · other_expense)로 넣는다(서버 저장은 화면이 apiCreateSiteLedgerEntry 로).
 *  · OCR 이 없거나 글을 못 읽었을 때는 같은 초안을 손으로 채운다(빈 초안).
 *  · React Native 를 쓰지 않아 node 테스트(tests/receiptExpense.test.mjs)로 검증한다.
 */
import { LEDGER_KIND_LABELS, type LedgerKind } from './siteMoney.ts';
import { kstTodayYmd } from './sites.ts';

/** 현장 돈 원장에 지출로 넣을 수 있는 종류 (수금 종류 제외) */
export const EXPENSE_KINDS: { id: LedgerKind; label: string }[] = [
  { id: 'material_cost', label: LEDGER_KIND_LABELS.material_cost },
  { id: 'other_expense', label: LEDGER_KIND_LABELS.other_expense },
  { id: 'labor_pay', label: LEDGER_KIND_LABELS.labor_pay },
];

export const RECEIPT_ITEMS_MAX = 20;
export const RECEIPT_TITLE_MAX = 60;
export const RECEIPT_MEMO_MAX = 200;
export const RECEIPT_AMOUNT_MAX = 100_000_000;

export type ReceiptItem = { name: string; amount: number };

export type ReceiptDraft = {
  /** YYYY-MM-DD (못 찾으면 null) */
  date: string | null;
  /** HH:MM (못 찾으면 null) */
  time: string | null;
  vendor: string | null;
  total: number | null;
  items: ReceiptItem[];
  /** OCR 원문 그대로(정리 전) */
  raw: string;
};

/** 저장 전 편집하는 폼 값 */
export type ReceiptForm = {
  date: string;
  vendor: string;
  title: string;
  amountText: string;
  kind: LedgerKind;
  memo: string;
};

/* ───── 숫자·금액 ───── */

/** "30,000원" · "₩ 12,500" · "30000" → 숫자 (못 읽으면 null) */
export function parseWonInput(raw: string | null | undefined): number | null {
  const s = String(raw ?? '').replace(/[₩원\s]/g, '').replace(/,/g, '');
  if (!s) return null;
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0 || n > RECEIPT_AMOUNT_MAX) return null;
  return Math.round(n);
}

export function formatWon(n: number): string {
  return `${Math.round(n).toLocaleString('ko-KR')}원`;
}

type WonToken = { value: number; hasWon: boolean; index: number; raw: string };

/** 한 줄에서 금액 토큰을 찾는다 — "4,500" · "4,500원" · "₩4,500" (날짜·시각·사업자번호·치수 숫자는 뺀다) */
export function findWonTokens(line: string): WonToken[] {
  const out: WonToken[] = [];
  const src = String(line ?? '');
  const re = /(₩\s*)?(\d{1,3}(?:,\d{3})+|\d+)\s*(원)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    const numRaw = m[2];
    const hasWon = !!m[1] || !!m[3];
    const digits = numRaw.replace(/,/g, '');
    const end = m.index + m[0].trimEnd().length;
    const before = m.index > 0 ? src[m.index - 1] : '';
    const after = end < src.length ? src[end] : '';
    // 날짜(2026.12.31 · 2026년) · 시각(09:05) · 카드/사업자번호(123-45) · 치수(600x600 · 12T)는 금액이 아니다
    if (!m[1] && before && /[0-9A-Za-z.\-/:년월일]/.test(before)) continue;
    if (!m[3] && after && /[0-9A-Za-z.,\-/:년월일]/.test(after)) continue;
    // 카드번호·사업자번호처럼 8자리 이상(콤마 없음)은 금액에서 뺀다
    if (digits.length >= 8 && !numRaw.includes(',')) continue;
    const value = Number(digits);
    if (!Number.isFinite(value) || value <= 0) continue;
    out.push({ value, hasWon, index: m.index, raw: m[0].trim() });
  }
  return out;
}

/* ───── 날짜 · 시각 ───── */

const pad2 = (n: number) => String(n).padStart(2, '0');

function validYmd(y: number, m: number, d: number): string | null {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

/** 글 속 날짜를 YYYY-MM-DD 로 — 2026-12-31 · 2026.12.31 · 2026년 12월 31일 · 20261231 · 12/31(올해) */
export function findReceiptDate(text: string, now: number = Date.now()): string | null {
  const src = String(text ?? '');
  let m = src.match(/(20\d{2})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*일?/);
  if (m) {
    const ymd = validYmd(Number(m[1]), Number(m[2]), Number(m[3]));
    if (ymd) return ymd;
  }
  m = src.match(/(?:^|[^\d])(20\d{2})(\d{2})(\d{2})(?:[^\d]|$)/);
  if (m) {
    const ymd = validYmd(Number(m[1]), Number(m[2]), Number(m[3]));
    if (ymd) return ymd;
  }
  m = src.match(/(?:^|[^\d])(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*일?(?:[^\d]|$)/);
  if (m) {
    const year = new Date(now).getFullYear();
    const ymd = validYmd(year, Number(m[1]), Number(m[2]));
    if (ymd) return ymd;
  }
  return null;
}

/** 글 속 시각을 HH:MM (24시간) 으로 — "14:32" · "오후 2:32" */
export function findReceiptTime(text: string): string | null {
  const src = String(text ?? '');
  const m = src.match(/(오전|오후)?\s*(\d{1,2}):(\d{2})/);
  if (!m) return null;
  let h = Number(m[2]);
  const min = Number(m[3]);
  if (h > 23 || min > 59) return null;
  if (m[1] === '오후' && h < 12) h += 12;
  if (m[1] === '오전' && h === 12) h = 0;
  return `${pad2(h)}:${pad2(min)}`;
}

/* ───── 상호 · 합계 · 품목 ───── */

const HEADER_RE = /영수증|매출\s*전표|카드\s*전표|신용\s*카드|체크\s*카드|현금\s*영수증|RECEIPT|계산서|가맹점\s*번호|사업자\s*(등록)?\s*번호|TEL|전화|주소|대표자|매장\s*번호|포스|POS/i;
const SKIP_ITEM_RE =
  /합\s*계|총\s*액|총\s*금액|받을\s*금액|받은\s*금액|결제\s*(금액|수단)?|승인\s*(금액|번호)?|카드|현금|거스름|잔\s*돈|부가\s*세|과세|면세|봉사료|할인|사업자|대표|전화|TEL|주소|번호|포인트|적립|잔액|매출|영수증|금액|수량|단가|품목|일시|날짜|시간|주문/i;
const TOTAL_RE = /받을\s*금액|받은\s*금액|결제\s*금액|승인\s*금액|청구\s*금액|최종\s*금액|총\s*액|총\s*금액|합\s*계|합계\s*금액|판매\s*금액|TOTAL|AMOUNT\s*DUE/i;
const LABEL_RE = /^(상호|가맹점(?:명)?|매장(?:명)?|점(?:포)?명|법인명|상호명)\s*[:：]?\s*(.+)$/;

function cleanLine(line: string): string {
  return line.replace(/\s+/g, ' ').trim();
}

/** 상호 — "상호 : ○○" 라벨이 있으면 그 값, 없으면 앞쪽에서 글자가 있는 첫 줄(머리말·번호·금액 줄 제외) */
export function findReceiptVendor(lines: readonly string[]): string | null {
  for (const raw of lines.slice(0, 12)) {
    const line = cleanLine(raw);
    const m = LABEL_RE.exec(line);
    if (m && m[2] && m[2].trim().length >= 2) return m[2].trim().slice(0, 40);
  }
  for (const raw of lines.slice(0, 8)) {
    const line = cleanLine(raw);
    if (line.length < 2) continue;
    if (HEADER_RE.test(line)) continue;
    if (!/[가-힣A-Za-z]{2,}/.test(line)) continue;
    if (/^\d/.test(line)) continue; // 번호·전화로 시작하는 줄
    if (findWonTokens(line).some((t) => t.hasWon) && line.length < 8) continue;
    if (HEADER_RE.test(line.replace(/\s/g, ''))) continue;
    return line.slice(0, 40);
  }
  return null;
}

/** 합계 금액 — 합계·받을금액·결제금액 줄의 금액(여러 개면 가장 큰 값), 없으면 글 전체에서 가장 큰 금액 */
export function findReceiptTotal(text: string): number | null {
  const lines = String(text ?? '').split(/\r?\n/);
  const totalHits: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = cleanLine(lines[i]);
    if (!TOTAL_RE.test(line)) continue;
    const tokens = findWonTokens(line).filter((t) => t.value >= 100);
    if (tokens.length > 0) {
      totalHits.push(tokens[tokens.length - 1].value);
      continue;
    }
    // 금액이 다음 줄에 오는 영수증
    const next = cleanLine(lines[i + 1] ?? '');
    if (next) {
      const nextTokens = findWonTokens(next).filter((t) => t.value >= 100);
      if (nextTokens.length > 0) totalHits.push(nextTokens[nextTokens.length - 1].value);
    }
  }
  if (totalHits.length > 0) return Math.max(...totalHits);

  // 합계 줄이 없으면 글 전체에서 가장 큰 금액 토큰(원·콤마가 붙은 것 우선)
  let best = 0;
  for (const line of lines) {
    if (HEADER_RE.test(line) && /사업자|TEL|전화/.test(line)) continue;
    for (const t of findWonTokens(line)) {
      if (t.value >= 100 && t.value > best) best = t.value;
    }
  }
  return best > 0 ? best : null;
}

/** 품목 — 금액이 붙은 줄에서 "이름 … 금액"을 뽑는다 (합계·결제·카드·사업자 줄 제외) */
export function findReceiptItems(lines: readonly string[]): ReceiptItem[] {
  const out: ReceiptItem[] = [];
  const seen = new Set<string>();
  for (const raw of lines) {
    if (out.length >= RECEIPT_ITEMS_MAX) break;
    const line = cleanLine(raw);
    if (line.length < 2) continue;
    if (SKIP_ITEM_RE.test(line)) continue;
    const tokens = findWonTokens(line).filter((t) => t.value >= 100);
    if (tokens.length === 0) continue;
    const last = tokens[tokens.length - 1];
    // 금액처럼 보이는 값만 — 원·₩·콤마가 붙었거나 1,000원 이상 (주소 속 123 같은 숫자는 뺀다)
    if (!(last.hasWon || last.raw.includes(',') || last.value >= 1000)) continue;
    let name = line.slice(0, tokens[0].index).trim();
    if (!name) name = line.slice(0, last.index).trim();
    // 앞쪽 수량 숫자(예: "2 4,500 아메리카노")나 기호를 정리
    name = name.replace(/^[\d\sxX*·-]+/, '').replace(/^\d+\s*(?:개|EA|ea)\s+/, '').trim();
    if (name.length < 1) continue;
    if (!/[가-힣A-Za-z]/.test(name)) continue;
    if (name.length > 40) name = name.slice(0, 40);
    const key = `${name}|${last.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, amount: last.value });
  }
  return out;
}

/** OCR 글 전체 → 영수증 초안 */
export function parseReceiptText(text: string, now: number = Date.now()): ReceiptDraft {
  const raw = String(text ?? '');
  const lines = raw
    .split(/\r?\n/)
    .map(cleanLine)
    .filter((l) => l.length > 0);
  return {
    date: findReceiptDate(raw, now),
    time: findReceiptTime(raw),
    vendor: findReceiptVendor(lines),
    total: findReceiptTotal(raw),
    items: findReceiptItems(lines),
    raw,
  };
}

/** 빈 초안 — OCR 없이 손으로 채울 때 (오늘 날짜) */
export function emptyReceiptDraft(now: number = Date.now()): ReceiptDraft {
  return { date: kstTodayYmd(now), time: null, vendor: null, total: null, items: [], raw: '' };
}

/** 초안 → 화면 폼 값 (저장 전 편집용) */
export function draftToForm(draft: ReceiptDraft, now: number = Date.now()): ReceiptForm {
  const itemTotal = draft.items.reduce((s, it) => s + it.amount, 0);
  const amount = draft.total ?? (itemTotal > 0 ? itemTotal : null);
  const vendor = (draft.vendor ?? '').trim();
  const firstItem = draft.items[0]?.name ?? '';
  const title = vendor || firstItem || '영수증 지출';
  const memoParts = draft.items.map((it) => `${it.name} ${formatWon(it.amount)}`);
  const memo = memoParts.join(' / ').slice(0, RECEIPT_MEMO_MAX);
  return {
    date: draft.date ?? kstTodayYmd(now),
    vendor,
    title: title.slice(0, RECEIPT_TITLE_MAX),
    amountText: amount !== null ? String(amount) : '',
    kind: 'material_cost',
    memo,
  };
}

/** 폼 검증 — 저장(현장 원장 등록) 전에 확인 */
export function validateReceiptForm(form: ReceiptForm, siteId: string | null | undefined): string[] {
  const errors: string[] = [];
  if (!siteId) errors.push('지출을 넣을 현장을 골라 주세요.');
  const title = form.title.trim();
  if (!title) errors.push('내역 이름(상호·품목)을 적어 주세요.');
  if (title.length > RECEIPT_TITLE_MAX) errors.push('내역 이름이 너무 길어요.');
  const amount = parseWonInput(form.amountText);
  if (amount === null) errors.push('금액을 숫자로 적어 주세요.');
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(form.date) && normalizeYmd(form.date) !== null;
  if (!dateOk) errors.push('날짜를 2026-12-31 형식으로 적어 주세요.');
  if (!EXPENSE_KINDS.some((k) => k.id === form.kind)) errors.push('지출 종류를 골라 주세요.');
  return errors;
}

/** "2026-12-31" 형식 맞춤·검증 */
export function normalizeYmd(raw: string | null | undefined): string | null {
  const s = String(raw ?? '').trim();
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (!m) return null;
  return validYmd(Number(m[1]), Number(m[2]), Number(m[3]));
}

/** 폼 → 서버 돈 원장 등록 값 */
export function formToLedgerPayload(form: ReceiptForm): { kind: LedgerKind; title: string; amount: number; work_date: string; memo: string } | null {
  const amount = parseWonInput(form.amountText);
  const date = normalizeYmd(form.date);
  const title = form.title.trim().slice(0, RECEIPT_TITLE_MAX);
  if (amount === null || !date || !title) return null;
  const memo = form.memo.trim().slice(0, RECEIPT_MEMO_MAX);
  return {
    kind: EXPENSE_KINDS.some((k) => k.id === form.kind) ? form.kind : 'other_expense',
    title,
    amount,
    work_date: date,
    memo: memo || (form.vendor.trim() ? `영수증 · ${form.vendor.trim()}` : '영수증'),
  };
}
