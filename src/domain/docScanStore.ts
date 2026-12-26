/**
 * 문서 스캔(OCR) 저장 목록 — 순수 로직 (React Native·expo 없음 · node 테스트 대상)
 *
 *  · 스캔 결과(페이지 이미지 주소 · OCR 글 · 금액)를 최근 목록으로 보관한다. 저장 어댑터는 docScanStorage.ts.
 *  · OCR 원문에서 숫자 토큰을 찾아 — 화면의 라임색 강조 구간(splitNumberSegments)과
 *    금액 후보(extractAmounts)를 만든다. 큰 금액부터 보여 주고, 중복은 한 번만 남긴다.
 *  · 목록은 AsyncStorage `laim:doc-scans:v1` 에 JSON 으로 저장한다 (깨진 값·모르는 모양은 버린다).
 *  · 번역은 하지 않는다 — 읽은 글자 그대로, 숫자만 강조한다.
 */

export const DOC_SCAN_STORE_KEY = 'laim:doc-scans:v1';
export const DOC_SCAN_STORE_VERSION = 1;
/** 최근 스캔 목록 최대 개수 — 넘치면 오래된 것부터 목록에서 밀고 파일도 지운다 */
export const DOC_SCAN_MAX_ITEMS = 30;
/** 한 스캔의 최대 페이지 수 — 네이티브 OCR(LaimDocumentOCR.maxPages)과 같은 값 */
export const DOC_SCAN_MAX_PAGES = 12;
/** 자동 제목 최대 글자 수 */
export const DOC_SCAN_TITLE_MAX = 28;
/** 보관하는 전체 글 최대 길이 */
export const DOC_SCAN_TEXT_MAX = 20000;
/** 금액·숫자 후보 최대 개수 */
export const DOC_SCAN_AMOUNT_MAX = 16;

export type DocScanPage = {
  /** 기기에 저장된 페이지 이미지 file:// 주소 */
  uri: string;
  /** OCR 로 읽은 페이지 글 (OCR 없이 저장했으면 '') */
  text: string;
  /** OCR 글줄 수 */
  lineCount: number;
  /** 원본 이미지 픽셀 크기 (모르면 없음) */
  width?: number;
  height?: number;
};

export type DocScanRecord = {
  id: string;
  /** ISO 8601 */
  createdAt: string;
  /** 자동 제목 — OCR 첫 글줄에서 따거나 "문서 12/26 14:05" */
  title: string;
  pages: DocScanPage[];
  /** 다중 페이지 PDF 주소 (없으면 null) */
  pdfUri: string | null;
  /** 페이지 글을 빈 줄로 이어 붙인 전체 글 */
  text: string;
  /** 읽어낸 금액·숫자 후보 (표시용 문자열, 큰 금액부터) */
  amounts: string[];
  /** OCR 을 해서 글을 읽었는지 */
  ocr: boolean;
  /** 파일을 문서 폴더(laim-doc-scans/)에 복사해 두었는지 */
  filesPersisted: boolean;
};

/* ───── 날짜 · 이름 ───── */

const pad2 = (n: number) => String(n).padStart(2, '0');
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/** 기본 이름 예: "문서 12/26 14:05" (기기 현지 시각) */
export function formatDocScanName(date: Date): string {
  return `문서 ${date.getMonth() + 1}/${date.getDate()} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** 목록·결과 카드용 날짜·시각 예: "12/26 (토) 14:05" — 해가 다르면 "2025.12/26 (금) 09:05" */
export function formatDocScanDate(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const md = `${d.getMonth() + 1}/${d.getDate()} (${WEEKDAYS[d.getDay()]})`;
  const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  if (d.getFullYear() !== now.getFullYear()) return `${d.getFullYear()}.${md} ${hm}`;
  return `${md} ${hm}`;
}

export function makeDocScanId(
  date: Date = new Date(),
  rand: string = Math.random().toString(36).slice(2, 7),
): string {
  return `doc-${date.getTime().toString(36)}-${rand}`;
}

/* ───── 숫자·금액 토큰 ───── */

/**
 * 숫자 토큰 — "1,200,000" · "₩50,000" · "120,000원" · "12.5%" · "2026.12.26"
 *  · 천 단위 콤마가 있는 숫자를 먼저 잡고, 그다음 일반 숫자(소수 포함)
 *  · 뒤에 원·만원·천원·억원·% 가 붙어 있으면 그 꼬리까지 한 토큰으로 본다
 */
const NUMBER_TOKEN_SOURCE = '(?:₩\\s*)?(?:\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)(?:\\s?(?:만원|천원|억원|원|%))?';

export type TextSegment = {
  text: string;
  /** true 면 숫자·금액 — 화면에서 라임색으로 강조한다 */
  kind: 'text' | 'number';
};

export type NumberToken = {
  /** 원문 그대로 (앞뒤 공백 제거) */
  raw: string;
  /** 숫자 부분만 뽑아낸 값 ("1,200,000원" → 1200000) */
  value: number;
  /** 금액처럼 보이는지 (원·₩ 또는 천 단위 콤마) */
  money: boolean;
  /** 원문에서 시작 위치 */
  index: number;
};

export function parseTokenValue(raw: string): number {
  const cleaned = String(raw ?? '').replace(/[^0-9.]/g, '');
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function isMoneyToken(raw: string): boolean {
  const s = String(raw ?? '');
  return s.includes('원') || s.includes('₩') || s.includes(',');
}

/** 글 전체에서 숫자·금액 토큰을 차례로 찾는다 */
export function findNumberTokens(text: string): NumberToken[] {
  if (!text) return [];
  const re = new RegExp(NUMBER_TOKEN_SOURCE, 'g');
  const out: NumberToken[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const raw = m[0].trim();
    if (!raw) continue;
    out.push({
      raw,
      value: parseTokenValue(raw),
      money: isMoneyToken(raw),
      index: m.index,
    });
  }
  return out;
}

/**
 * 한 글줄을 글자 구간과 숫자 구간으로 나눈다 (화면에서 숫자만 라임색 강조).
 *  · 빈 줄은 빈 배열
 *  · 숫자가 없으면 글자 구간 하나만
 */
export function splitNumberSegments(line: string): TextSegment[] {
  const out: TextSegment[] = [];
  const src = String(line ?? '');
  if (!src) return out;
  const re = new RegExp(NUMBER_TOKEN_SOURCE, 'g');
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex += 1;
      continue;
    }
    if (m.index > last) out.push({ text: src.slice(last, m.index), kind: 'text' });
    out.push({ text: m[0], kind: 'number' });
    last = m.index + m[0].length;
  }
  if (last < src.length) out.push({ text: src.slice(last), kind: 'text' });
  return out;
}

/**
 * OCR 글에서 금액·숫자 후보를 뽑는다.
 *  · 금액처럼 보이는 토큰(원·₩·콤마)을 큰 값부터 먼저, 그다음 나머지 숫자를 나온 순서대로.
 *  · 같은 표기(공백 무시)는 한 번만. 0 은 뺀다.
 */
export function extractAmounts(text: string, limit: number = DOC_SCAN_AMOUNT_MAX): string[] {
  const tokens = findNumberTokens(text);
  const seen = new Set<string>();
  const money: NumberToken[] = [];
  const others: NumberToken[] = [];
  for (const t of tokens) {
    if (t.value <= 0) continue;
    const key = t.raw.replace(/\s+/g, '');
    if (seen.has(key)) continue;
    seen.add(key);
    if (t.money) money.push(t);
    else others.push(t);
  }
  money.sort((a, b) => b.value - a.value);
  const max = Math.max(0, Math.floor(limit));
  return [...money, ...others].slice(0, max).map((t) => t.raw);
}

/* ───── 글 요약 · 제목 ───── */

export function countNonEmptyLines(text: string): number {
  return String(text ?? '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0).length;
}

/** 전체 글의 빈 줄 아닌 글줄 수 */
export function docScanLineCount(record: Pick<DocScanRecord, 'text'>): number {
  return countNonEmptyLines(record.text);
}

/**
 * 자동 제목 — OCR 글에서 첫 글자가 있는 줄을 쓴다.
 *  · 숫자·기호만 있는 줄(금액·번호·날짜)은 건너뛰고, 없으면 "문서 12/26 14:05" 기본 이름.
 */
export function deriveDocScanTitle(text: string, date: Date = new Date()): string {
  const lines = String(text ?? '').split(/\r?\n/);
  const numberRe = new RegExp(NUMBER_TOKEN_SOURCE, 'g');
  for (const line of lines) {
    const compact = line.replace(/\s+/g, ' ').trim();
    if (!compact) continue;
    // 숫자·금액 토큰을 걷어낸 뒤 글자가 남아야 제목으로 쓴다 ("1,200,000원"·"2026-12-26" 같은 줄은 건너뜀)
    const stripped = compact.replace(numberRe, ' ').trim();
    if (!/[A-Za-z가-힣]/.test(stripped)) continue;
    return compact.length > DOC_SCAN_TITLE_MAX ? `${compact.slice(0, DOC_SCAN_TITLE_MAX - 1)}…` : compact;
  }
  return formatDocScanName(date);
}

/** 목록 줄의 짧은 요약 — "2쪽 · 글줄 24 · 금액 3" (OCR 없으면 "2쪽 · OCR 없음") */
export function docScanMeta(record: Pick<DocScanRecord, 'pages' | 'text' | 'amounts' | 'ocr'>): string {
  const pages = Array.isArray(record.pages) ? record.pages.length : 0;
  const parts: string[] = [`${pages}쪽`];
  if (record.ocr) {
    const lines = docScanLineCount(record);
    parts.push(lines > 0 ? `글줄 ${lines}` : '글자 없음');
  } else {
    parts.push('OCR 없음');
  }
  const amounts = Array.isArray(record.amounts) ? record.amounts.length : 0;
  if (amounts > 0) parts.push(`금액 ${amounts}`);
  return parts.join(' · ');
}

/** 복사·공유할 글 — 페이지 글을 빈 줄로 이은 전체 글 (없으면 빈 문자열) */
export function docScanCopyText(record: Pick<DocScanRecord, 'pages' | 'text'>): string {
  const text = String(record.text ?? '').trim();
  if (text) return text;
  return (record.pages ?? [])
    .map((p) => String(p.text ?? '').trim())
    .filter(Boolean)
    .join('\n\n');
}

/* ───── 기록 만들기 · 정리 ───── */

export type DocScanPageInput = {
  uri: string;
  text?: string;
  lineCount?: number;
  width?: number;
  height?: number;
};

export type DocScanRecordInput = {
  id?: string;
  createdAt?: Date | string;
  title?: string;
  pages: DocScanPageInput[];
  pdfUri?: string | null;
  text?: string;
  ocr?: boolean;
  filesPersisted?: boolean;
};

function sanitizePage(p: DocScanPageInput): DocScanPage | null {
  if (!p || typeof p.uri !== 'string' || !p.uri.trim()) return null;
  const text = typeof p.text === 'string' ? p.text : '';
  const rawLines = Number(p.lineCount);
  const lineCount = Number.isFinite(rawLines) && rawLines > 0 ? Math.floor(rawLines) : countNonEmptyLines(text);
  const page: DocScanPage = { uri: p.uri.trim(), text, lineCount };
  const w = Number(p.width);
  const h = Number(p.height);
  if (Number.isFinite(w) && w > 0) page.width = Math.floor(w);
  if (Number.isFinite(h) && h > 0) page.height = Math.floor(h);
  return page;
}

/** 스캔 결과로 새 기록을 만든다 — 제목을 비우면 OCR 첫 글줄(없으면 "문서 12/26 14:05") */
export function createDocScanRecord(input: DocScanRecordInput): DocScanRecord {
  const rawDate =
    input.createdAt instanceof Date
      ? input.createdAt
      : input.createdAt
        ? new Date(input.createdAt)
        : new Date();
  const date = Number.isNaN(rawDate.getTime()) ? new Date() : rawDate;

  const pages: DocScanPage[] = (Array.isArray(input.pages) ? input.pages : [])
    .slice(0, DOC_SCAN_MAX_PAGES)
    .map((p) => sanitizePage(p))
    .filter((p): p is DocScanPage => p !== null);

  const pageText = pages
    .map((p) => p.text.trim())
    .filter(Boolean)
    .join('\n\n');
  const provided = typeof input.text === 'string' ? input.text.trim() : '';
  const text = (provided || pageText).slice(0, DOC_SCAN_TEXT_MAX);

  const title =
    (typeof input.title === 'string' ? input.title.trim() : '').slice(0, DOC_SCAN_TITLE_MAX) ||
    deriveDocScanTitle(text, date);
  const pdfRaw = typeof input.pdfUri === 'string' ? input.pdfUri.trim() : '';

  return {
    id: (typeof input.id === 'string' ? input.id.trim() : '') || makeDocScanId(date),
    createdAt: date.toISOString(),
    title,
    pages,
    pdfUri: pdfRaw || null,
    text,
    amounts: extractAmounts(text),
    ocr: typeof input.ocr === 'boolean' ? input.ocr : text.length > 0,
    filesPersisted: !!input.filesPersisted,
  };
}

/** 최신순(createdAt 내림차순, 같으면 id 내림차순) */
export function sortDocScans(list: DocScanRecord[]): DocScanRecord[] {
  return [...list].sort((a, b) => {
    const ta = Date.parse(a.createdAt);
    const tb = Date.parse(b.createdAt);
    const na = Number.isFinite(ta) ? ta : 0;
    const nb = Number.isFinite(tb) ? tb : 0;
    if (nb !== na) return nb - na;
    return b.id.localeCompare(a.id);
  });
}

export type AddDocScanResult = {
  list: DocScanRecord[];
  added: boolean;
  /** 추가됐으면 새 항목, 같은 id 가 이미 있으면 그 항목 */
  record: DocScanRecord;
  /** 최대 건수를 넘어 목록에서 밀려난 오래된 항목 (파일 정리용) */
  evicted: DocScanRecord[];
};

/** 맨 위(최신)에 추가 + 같은 id 중복 방지 + 최대 건수 제한 */
export function addDocScan(
  list: DocScanRecord[],
  record: DocScanRecord,
  max: number = DOC_SCAN_MAX_ITEMS,
): AddDocScanResult {
  const dup = list.find((s) => s.id === record.id);
  if (dup) return { list, added: false, record: dup, evicted: [] };
  const next = sortDocScans([record, ...list]);
  const limit = Math.max(1, Math.floor(max));
  return {
    list: next.slice(0, limit),
    added: true,
    record,
    evicted: next.slice(limit),
  };
}

/** id 로 하나를 뺀 새 목록 — 없으면 그대로 */
export function removeDocScan(
  list: DocScanRecord[],
  id: string,
): { list: DocScanRecord[]; removed: DocScanRecord | null } {
  const found = list.find((s) => s.id === id) ?? null;
  if (!found) return { list, removed: null };
  return { list: list.filter((s) => s.id !== id), removed: found };
}

/* ───── 저장 문자열 (AsyncStorage) ───── */

export type DocScanStoreEnvelope = { version: number; scans: DocScanRecord[] };

function sanitizeRecord(raw: unknown): DocScanRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id.trim()) return null;
  if (typeof o.createdAt !== 'string' || Number.isNaN(Date.parse(o.createdAt))) return null;

  const rawPages = Array.isArray(o.pages) ? o.pages : [];
  const pages: DocScanPage[] = [];
  for (const item of rawPages) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const p = item as Record<string, unknown>;
    if (typeof p.uri !== 'string' || !p.uri.trim()) continue;
    const text = typeof p.text === 'string' ? p.text : '';
    const page: DocScanPage = {
      uri: p.uri.trim(),
      text,
      lineCount:
        Number.isFinite(Number(p.lineCount)) && Number(p.lineCount) > 0
          ? Math.floor(Number(p.lineCount))
          : countNonEmptyLines(text),
    };
    if (Number.isFinite(Number(p.width)) && Number(p.width) > 0) page.width = Math.floor(Number(p.width));
    if (Number.isFinite(Number(p.height)) && Number(p.height) > 0) page.height = Math.floor(Number(p.height));
    pages.push(page);
    if (pages.length >= DOC_SCAN_MAX_PAGES) break;
  }
  if (pages.length === 0) return null;

  const provided = typeof o.text === 'string' ? o.text : '';
  const pageText = pages
    .map((p) => p.text.trim())
    .filter(Boolean)
    .join('\n\n');
  const text = (provided || pageText).slice(0, DOC_SCAN_TEXT_MAX);

  const createdAt = new Date(o.createdAt);
  const title =
    (typeof o.title === 'string' ? o.title.trim().slice(0, DOC_SCAN_TITLE_MAX) : '') ||
    deriveDocScanTitle(text, createdAt);

  const amounts = Array.isArray(o.amounts)
    ? o.amounts
        .filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
        .slice(0, DOC_SCAN_AMOUNT_MAX)
    : extractAmounts(text);

  return {
    id: o.id.trim(),
    createdAt: createdAt.toISOString(),
    title,
    pages,
    pdfUri: typeof o.pdfUri === 'string' && o.pdfUri.trim() ? o.pdfUri : null,
    text,
    amounts,
    ocr: typeof o.ocr === 'boolean' ? o.ocr : text.length > 0,
    filesPersisted: o.filesPersisted === true,
  };
}

export function serializeDocScans(list: DocScanRecord[], max: number = DOC_SCAN_MAX_ITEMS): string {
  const limit = Math.max(1, Math.floor(max));
  const envelope: DocScanStoreEnvelope = {
    version: DOC_SCAN_STORE_VERSION,
    scans: sortDocScans(list).slice(0, limit),
  };
  return JSON.stringify(envelope);
}

/** 저장 문자열을 읽는다 — 깨진 JSON·모르는 버전·빈 항목은 버리고, 최신순으로 정리해 돌려준다 */
export function deserializeDocScans(raw: string | null | undefined, max: number = DOC_SCAN_MAX_ITEMS): DocScanRecord[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
  const env = parsed as Record<string, unknown>;
  if (Number(env.version) !== DOC_SCAN_STORE_VERSION) return [];
  if (!Array.isArray(env.scans)) return [];

  const list: DocScanRecord[] = [];
  const seen = new Set<string>();
  for (const item of env.scans) {
    const record = sanitizeRecord(item);
    if (!record || seen.has(record.id)) continue;
    seen.add(record.id);
    list.push(record);
  }
  return sortDocScans(list).slice(0, Math.max(1, Math.floor(max)));
}
