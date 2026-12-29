/**
 * 소음 측정기(데시벨) 순수 로직 — React Native 를 쓰지 않아 node 테스트(tests/noiseMeter.test.mjs)로 검증한다.
 *
 *  · expo-audio 의 마이크 미터링 값(dBFS, -160 ~ 0)을 보정 오프셋으로 더해 추정 dB(SPL) 로 바꾼다.
 *  · 휴대폰 마이크 기반 '추정치'다. 공인 소음계·법적 측정용이 아니다(안내·기록 요약에 항상 명시).
 *  · 최소/평균/최대 통계, 최근 30샘플 막대 그래프, 소음 단계(조용함 · 보통 · 공사/주의 · 민원 위험) 분류.
 *  · 80 dB 기준선을 위로 넘을 때만 가벼운 햅틱을 울리게 하는 순수 판정(남용 방지 쿨다운은 화면에서).
 *  · 민원 대비 기록(NoiseRecord) 저장 문자열(parse/serialize)과 복사·공유 요약 문구.
 */

/** AsyncStorage 저장 키 — 민원 대비 측정 기록 목록 */
export const NOISE_STORE_KEY = 'laim:noise-records:v1';
/** 보관하는 최대 기록 수 (최신순, 넘치면 오래된 것부터 버린다) */
export const NOISE_MAX_RECORDS = 100;
/** 막대 그래프에 보여 주는 최근 샘플 수 */
export const NOISE_HISTORY_LENGTH = 30;

/** 마이크 미터링이 완전 무음일 때의 바닥 값 (expo-audio iOS averagePower · Android 모두 -160 dBFS) */
export const DBFS_FLOOR = -160;

/** 보정 오프셋(휴대폰 마이크 감도 → dB SPL 추정) — 기본 +100 dB, 80~120 범위에서 ±조절 */
export const DEFAULT_DB_OFFSET = 100;
export const DB_OFFSET_MIN = 80;
export const DB_OFFSET_MAX = 120;

/** 추정 dB 표시 범위 */
export const MIN_DB = 30;
export const MAX_DB = 130;
/** 민원 위험 기준선 */
export const ALERT_DB = 80;
/** 막대 그래프 세로 비율 범위(30 dB ~ 120 dB) */
export const BAR_DB_MIN = 30;
export const BAR_DB_MAX = 120;

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function clampDb(db: number): number {
  return Math.min(MAX_DB, Math.max(MIN_DB, db));
}

/** 보정 오프셋을 80~120 dB 정수로 맞춘다 (이상한 값은 기본값) */
export function clampDbOffset(offset: number): number {
  if (typeof offset !== 'number' || !Number.isFinite(offset)) return DEFAULT_DB_OFFSET;
  return Math.min(DB_OFFSET_MAX, Math.max(DB_OFFSET_MIN, Math.round(offset)));
}

/**
 * 마이크 dBFS(예: -40) → 추정 dB(SPL). 보정 오프셋을 더하고 30~130 dB로 자른다.
 *  · 숫자가 아니면 null (아직 샘플 없음)
 *  · 완전 무음(-160 dBFS)은 MIN_DB(30) 로 내려앉는다.
 */
export function dbfsToDb(
  dbfs: number | null | undefined,
  offset: number = DEFAULT_DB_OFFSET,
): number | null {
  if (typeof dbfs !== 'number' || !Number.isFinite(dbfs)) return null;
  const off = clampDbOffset(offset);
  return round1(clampDb(dbfs + off));
}

/** dBFS 배열(세션 전체 샘플) → 현재 보정 오프셋 기준 dB 배열 */
export function dbFromDbfsSamples(
  dbfsSamples: readonly number[],
  offset: number = DEFAULT_DB_OFFSET,
): number[] {
  const out: number[] = [];
  for (const v of dbfsSamples) {
    const db = dbfsToDb(v, offset);
    if (db !== null) out.push(db);
  }
  return out;
}

/** 화면에 크게 보여 주는 값 — 정수 반올림, 값이 없으면 '--' */
export function formatDb(db: number | null | undefined): string {
  if (typeof db !== 'number' || !Number.isFinite(db)) return '--';
  return String(Math.round(db));
}

/* ───── 소음 단계 ───── */

export type NoiseBandId = 'quiet' | 'normal' | 'caution' | 'danger';

export type NoiseBand = {
  id: NoiseBandId;
  /** 짧은 단계 이름 (배지) */
  label: string;
  /** 한 줄 안내 */
  hint: string;
};

export type NoiseBandRule = NoiseBand & {
  /** 이 값 이상 */
  minDb: number;
  /** 이 값 미만 (null = 상한 없음) */
  maxDb: number | null;
};

/** 소음 단계 기준 — 조용함 < 45 · 보통 45~65 · 공사/주의 65~80 · 민원 위험 80+ */
export const NOISE_BANDS: readonly NoiseBandRule[] = [
  {
    id: 'quiet',
    minDb: 0,
    maxDb: 45,
    label: '조용함',
    hint: '도서관·주거지 밤 수준이에요.',
  },
  {
    id: 'normal',
    minDb: 45,
    maxDb: 65,
    label: '보통',
    hint: '일상 대화·생활 소음 수준이에요.',
  },
  {
    id: 'caution',
    minDb: 65,
    maxDb: 80,
    label: '공사 소음 · 주의',
    hint: '작업 소음이에요. 주변에 미리 알리고 시간대를 지키세요.',
  },
  {
    id: 'danger',
    minDb: 80,
    maxDb: null,
    label: '민원 위험',
    hint: '80 dB 이상이에요. 민원·작업 중지 요청이 올 수 있어요.',
  },
];

/** dB 값을 소음 단계로 분류한다 (45 미만 조용함, 65 미만 보통, 80 미만 주의, 그 이상 민원 위험) */
export function noiseBand(db: number): NoiseBand {
  const rule =
    NOISE_BANDS.find((b) => db >= b.minDb && (b.maxDb === null || db < b.maxDb)) ??
    NOISE_BANDS[NOISE_BANDS.length - 1];
  return { id: rule.id, label: rule.label, hint: rule.hint };
}

/** 막대 그래프 높이 비율 0~1 (30 dB → 0, 120 dB 이상 → 1) */
export function dbToBarRatio(db: number, minDb: number = BAR_DB_MIN, maxDb: number = BAR_DB_MAX): number {
  if (typeof db !== 'number' || !Number.isFinite(db)) return 0;
  const span = maxDb - minDb;
  if (span <= 0) return 0;
  return Math.min(1, Math.max(0, (db - minDb) / span));
}

/* ───── 세션 통계 · 히스토리 ───── */

export type NoiseStats = {
  /** 지금까지 들어온 샘플 수 */
  count: number;
  minDb: number | null;
  maxDb: number | null;
  /** 샘플 dB 합 (보정 오프셋을 바꾸면 dBFS 원본에서 다시 계산한다) */
  sumDb: number;
  avgDb: number | null;
};

export const EMPTY_NOISE_STATS: NoiseStats = { count: 0, minDb: null, maxDb: null, sumDb: 0, avgDb: null };

/** 샘플 하나를 더한 새 통계 (원본은 바꾸지 않는다) */
export function addNoiseSample(stats: NoiseStats, db: number): NoiseStats {
  if (typeof db !== 'number' || !Number.isFinite(db)) return stats;
  const v = round1(clampDb(db));
  const count = stats.count + 1;
  const minDb = stats.minDb === null ? v : Math.min(stats.minDb, v);
  const maxDb = stats.maxDb === null ? v : Math.max(stats.maxDb, v);
  const sumDb = stats.sumDb + v;
  return { count, minDb, maxDb, sumDb, avgDb: round1(sumDb / count) };
}

/** 샘플 배열 전체를 한 번에 요약한다 */
export function summarizeNoise(samples: readonly number[]): NoiseStats {
  let stats = EMPTY_NOISE_STATS;
  for (const v of samples) stats = addNoiseSample(stats, v);
  return stats;
}

/** 최근 max 개만 남긴 새 히스토리 배열을 돌려준다 */
export function pushDbHistory(
  history: readonly number[],
  db: number,
  max: number = NOISE_HISTORY_LENGTH,
): number[] {
  if (typeof db !== 'number' || !Number.isFinite(db)) return [...history];
  const limit = Math.max(1, Math.floor(max));
  const next = [...history, round1(clampDb(db))];
  return next.length > limit ? next.slice(next.length - limit) : next;
}

/**
 * 80 dB 기준선을 '위로 넘어설 때만' 참 — 이미 80 dB 위에 머물러 있는 동안은 거짓.
 * (화면에서 4초 쿨다운과 함께 써서 햅틱이 계속 울리지 않게 한다)
 */
export function crossedAlertThreshold(
  prevDb: number | null | undefined,
  nextDb: number,
  threshold: number = ALERT_DB,
): boolean {
  if (typeof nextDb !== 'number' || !Number.isFinite(nextDb)) return false;
  if (nextDb < threshold) return false;
  if (prevDb === null || prevDb === undefined) return true;
  if (typeof prevDb !== 'number' || !Number.isFinite(prevDb)) return true;
  return prevDb < threshold;
}

/* ───── 표시용 시간 · 날짜 ───── */

/** 기록 요약 문구용 — "45초" · "1분 23초" */
export function formatNoiseDuration(seconds: number): string {
  const s = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m === 0) return `${r}초`;
  return r === 0 ? `${m}분` : `${m}분 ${r}초`;
}

/** 측정 중 경과 표시 — "00:45" · "12:03" */
export function formatElapsedClock(ms: number): string {
  const total = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** 기록 일시 — 기기 시간대 기준 "2026-12-30 01:40" */
export function formatNoiseDateTime(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/* ───── 민원 대비 기록 ───── */

export type NoiseRecord = {
  id: string;
  /** 측정 시각(저장 시각) ms */
  createdAt: number;
  /** 현장명 · 메모 (선택, 최대 60자) */
  siteName: string;
  avgDb: number;
  maxDb: number;
  minDb: number;
  /** 측정 시간(초) */
  durationSec: number;
  /** 통계에 들어간 샘플 수 */
  sampleCount: number;
  /** 측정에 쓴 보정 오프셋(dB) */
  offset: number;
  /** 현장 사진 1장 (문서 폴더로 복사한 주소, 없으면 null) */
  photoUri: string | null;
};

export function makeNoiseRecordId(now: number = Date.now(), seq: number = 0): string {
  const rand = Math.floor(Math.random() * 0xffffff).toString(36);
  return `noise-${Math.max(0, Math.floor(now)).toString(36)}-${seq.toString(36)}-${rand}`;
}

/** 통계에서 저장용 기록을 만든다 — 샘플이 하나도 없으면 null */
export function createNoiseRecord(input: {
  id?: string;
  now?: number;
  siteName?: string;
  stats: NoiseStats;
  durationSec?: number;
  offset?: number;
  photoUri?: string | null;
  seq?: number;
}): NoiseRecord | null {
  const { stats } = input;
  if (!stats || stats.count <= 0 || stats.avgDb === null || stats.minDb === null || stats.maxDb === null) {
    return null;
  }
  const now = input.now ?? Date.now();
  const siteName = String(input.siteName ?? '').trim().slice(0, 60);
  return {
    id: input.id ?? makeNoiseRecordId(now, input.seq ?? 0),
    createdAt: now,
    siteName,
    avgDb: round1(stats.avgDb),
    maxDb: round1(stats.maxDb),
    minDb: round1(stats.minDb),
    durationSec: Math.max(0, Math.round(Number.isFinite(input.durationSec) ? (input.durationSec as number) : 0)),
    sampleCount: stats.count,
    offset: clampDbOffset(input.offset ?? DEFAULT_DB_OFFSET),
    photoUri: input.photoUri ? String(input.photoUri) : null,
  };
}

/** 복사 · 공유용 텍스트 요약 */
export function noiseRecordSummary(record: NoiseRecord): string {
  const lines: string[] = ['[라임 소음 측정 기록]'];
  if (record.siteName.trim()) lines.push(`현장: ${record.siteName.trim()}`);
  lines.push(`일시: ${formatNoiseDateTime(record.createdAt)}`);
  lines.push(
    `평균 ${Math.round(record.avgDb)} dB · 최대 ${Math.round(record.maxDb)} dB · 최소 ${Math.round(record.minDb)} dB`,
  );
  lines.push(`측정 시간: ${formatNoiseDuration(record.durationSec)} · 샘플 ${record.sampleCount}개`);
  lines.push(`보정: ${record.offset >= 0 ? '+' : ''}${record.offset} dB`);
  lines.push('※ 휴대폰 마이크 기반 추정치입니다. 공인 소음계·법적 측정용이 아닙니다.');
  return lines.join('\n');
}

/** 저장된 문자열 → 기록 목록 (깨진 항목은 버리고, 최신순) */
export function parseNoiseRecords(raw: string | null | undefined): NoiseRecord[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: NoiseRecord[] = [];
    for (const item of parsed) {
      const rec = normalizeNoiseRecord(item);
      if (rec) out.push(rec);
    }
    return sortNoiseRecords(out);
  } catch {
    return [];
  }
}

function finiteNum(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function normalizeNoiseRecord(v: unknown): NoiseRecord | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id) return null;
  const createdAt = finiteNum(o.createdAt);
  const avgDb = finiteNum(o.avgDb);
  const maxDb = finiteNum(o.maxDb);
  const minDb = finiteNum(o.minDb);
  const durationSec = finiteNum(o.durationSec);
  const sampleCount = finiteNum(o.sampleCount);
  const offset = finiteNum(o.offset);
  if (createdAt === null || avgDb === null || maxDb === null || minDb === null) return null;
  return {
    id: o.id,
    createdAt,
    siteName: typeof o.siteName === 'string' ? o.siteName.slice(0, 60) : '',
    avgDb: round1(clampDb(avgDb)),
    maxDb: round1(clampDb(maxDb)),
    minDb: round1(clampDb(minDb)),
    durationSec: Math.max(0, Math.round(durationSec ?? 0)),
    sampleCount: Math.max(0, Math.round(sampleCount ?? 0)),
    offset: clampDbOffset(offset ?? DEFAULT_DB_OFFSET),
    photoUri: typeof o.photoUri === 'string' && o.photoUri ? o.photoUri : null,
  };
}

/** 최신순 정렬 */
export function sortNoiseRecords(list: readonly NoiseRecord[]): NoiseRecord[] {
  return [...list].sort((a, b) => b.createdAt - a.createdAt);
}

/** 저장 문자열 — 최신순 최대 NOISE_MAX_RECORDS 개 */
export function serializeNoiseRecords(list: readonly NoiseRecord[]): string {
  return JSON.stringify(sortNoiseRecords(list).slice(0, NOISE_MAX_RECORDS));
}

/** 새 기록을 맨 앞에 더하고 최대 개수로 자른다 (같은 id 는 교체) */
export function addNoiseRecord(
  list: readonly NoiseRecord[],
  record: NoiseRecord,
  max: number = NOISE_MAX_RECORDS,
): NoiseRecord[] {
  const rest = list.filter((r) => r.id !== record.id);
  const limit = Math.max(1, Math.floor(max));
  return sortNoiseRecords([record, ...rest]).slice(0, limit);
}

export function removeNoiseRecord(list: readonly NoiseRecord[], id: string): NoiseRecord[] {
  return list.filter((r) => r.id !== id);
}
