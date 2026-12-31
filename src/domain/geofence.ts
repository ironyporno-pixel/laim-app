/**
 * 32번 「현장 출퇴근 지오펜스 자동 알림」 — 순수 도메인 로직 (React Native 의존 없음 → node 테스트)
 *
 *  · 현장마다 위도·경도·반경(기본 100m · 50~500m)을 정해 두고, 그 반경 안 진입(enter)/이탈(exit)을 판정한다.
 *  · 거리 계산은 하버사인(지구 반지름 6,371,000m).
 *  · 같은 현장은 10분 쿨다운 안에서 알림·기록을 다시 만들지 않는다(GPS 흔들림으로 인한 출퇴근 반복 방지).
 *  · 오늘의 출퇴근 기록(진입 시각 · 이탈 시각 · 체류 시간)을 KST 달력 기준으로 남긴다.
 *  · iOS 는 앱당 지오펜스가 20개까지만 등록되므로, 켜 둔 현장 중 최대 15곳만 고른다
 *    (현재 위치가 있으면 가까운 순, 없으면 최근에 간 현장 순 → 최근 지정 순).
 *  · 알림 문구:
 *      진입  "📍 {현장명} 도착했어요 — 출근 체크할까요?"
 *      이탈  "🏁 {현장명}에서 나왔어요 — 오늘 일보 남길까요?"
 *
 *  저장소(AsyncStorage `laim:geofence:v1`)에는 이 파일의 GeofenceState 를 JSON 으로 넣는다.
 *  서버 동기화는 하지 않는다 — 완전 로컬 우선.
 */

/* ───────────────────────── 상수 ───────────────────────── */

/** 현장 반경 기본값 · 허용 범위 (m) */
export const DEFAULT_RADIUS_M = 100;
export const MIN_RADIUS_M = 50;
export const MAX_RADIUS_M = 500;
/** 화면에서 고르는 반경 칩 (m) */
export const RADIUS_OPTIONS = [50, 100, 200, 300] as const;

/** 같은 현장 알림·기록 쿨다운 — 10분 */
export const EVENT_COOLDOWN_MS = 10 * 60 * 1000;

/** iOS 시스템 지오펜스 한도 — 앱당 20개 */
export const IOS_GEOFENCE_LIMIT = 20;
/** 라임이 실제로 등록하는 최대 현장 수 — 20개 한도에 여유를 두고 15곳 */
export const MAX_ACTIVE_GEOFENCES = 15;

/** AsyncStorage 저장 키 */
export const GEOFENCE_STORE_KEY = 'laim:geofence:v1';
/** 보관하는 최대 출퇴근 기록 수 (오래된 것부터 버린다) */
export const MAX_STORED_RECORDS = 80;

export const GEOFENCE_SITE_ID_MAX = 80;
export const GEOFENCE_TITLE_MAX = 60;

const EARTH_RADIUS_M = 6_371_000;
const KST_OFFSET_MS = 9 * 3600 * 1000;

/* ───────────────────────── 자료 모양 ───────────────────────── */

export type GeoPoint = { latitude: number; longitude: number };

export type GeofenceTriggerKind = 'enter' | 'exit';

/** 현장 하나에 붙는 로컬 지오펜스 설정 (서버 현장에는 위도·경도가 없어 기기에만 둔다) */
export type GeofenceSiteConfig = {
  siteId: string;
  /** 화면에 보여 줄 현장 이름 스냅샷 */
  title: string;
  address?: string;
  latitude: number;
  longitude: number;
  radiusM: number;
  /** 이 현장의 알림 감시 ON/OFF */
  enabled: boolean;
  /** 현재 위치로 위치를 지정한 시각 */
  locatedAt: number;
  /** 마지막 진입·이탈 시각 (최근 활성순 정렬용) */
  lastActiveAt: number | null;
};

export type GeofenceLastTrigger = { kind: GeofenceTriggerKind; at: number };

/** 출퇴근 기록 한 줄 — 진입 시각·이탈 시각·체류 시간의 원본 */
export type CheckinRecord = {
  id: string;
  siteId: string;
  siteTitle: string;
  /** KST 날짜 'YYYY-MM-DD' */
  day: string;
  enterAt: number | null;
  exitAt: number | null;
};

export type GeofenceState = {
  /** 전체 ON/OFF */
  enabled: boolean;
  /** 현장별 설정 (위치·반경·켜짐) */
  sites: GeofenceSiteConfig[];
  /** 현장별 마지막 알림 시각 — 쿨다운 판정 */
  lastTriggers: Record<string, GeofenceLastTrigger>;
  /** 출퇴근 기록 (최신이 앞) */
  records: CheckinRecord[];
};

export const EMPTY_GEOFENCE_STATE: GeofenceState = {
  enabled: false,
  sites: [],
  lastTriggers: {},
  records: [],
};

/** 백그라운드 지오펜스 태스크에 넘기는 지역 모양 (expo-location LocationRegion 과 같은 필드) */
export type GeofenceRegionInput = {
  identifier: string;
  latitude: number;
  longitude: number;
  radius: number;
  notifyOnEnter: boolean;
  notifyOnExit: boolean;
};

/* ───────────────────────── 좌표 · 거리 ───────────────────────── */

export function isValidLatLng(latitude: unknown, longitude: unknown): boolean {
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return false;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  if (latitude < -90 || latitude > 90) return false;
  if (longitude < -180 || longitude > 180) return false;
  // (0, 0) 은 위치 미지정 값으로 본다 (기니만 한가운데 — 국내 현장이 될 수 없다)
  if (Math.abs(latitude) < 1e-9 && Math.abs(longitude) < 1e-9) return false;
  return true;
}

/** 두 좌표 사이 거리(m) — 하버사인 공식 */
export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 좌표가 현장 반경(radiusM) 안인지 — 경계값(거리 = 반경)은 안쪽으로 본다 */
export function isInsideGeofence(point: GeoPoint, center: GeoPoint, radiusM: number): boolean {
  return haversineMeters(point, center) <= radiusM;
}

/** 반경을 50~500m 정수로 맞춘다. 숫자가 아니면 기본 100m */
export function clampRadius(radiusM: unknown): number {
  const n = typeof radiusM === 'number' && Number.isFinite(radiusM) ? radiusM : DEFAULT_RADIUS_M;
  return Math.min(MAX_RADIUS_M, Math.max(MIN_RADIUS_M, Math.round(n)));
}

/**
 * 이전에 안/밖이었는지(prevInside)와 지금 안/밖인지(nextInside)를 비교해 진입/이탈을 판정한다.
 *  · 처음 관측(prevInside === null)은 기준만 잡고 이벤트를 만들지 않는다.
 */
export function geofenceTransition(prevInside: boolean | null, nextInside: boolean): GeofenceTriggerKind | null {
  if (prevInside === null) return null;
  if (!prevInside && nextInside) return 'enter';
  if (prevInside && !nextInside) return 'exit';
  return null;
}

/* ───────────────────────── 쿨다운 ───────────────────────── */

/** 쿨다운이 남은 시간(ms) — 0이면 알림을 다시 보낼 수 있다 */
export function cooldownRemainingMs(last: GeofenceLastTrigger | null | undefined, now: number): number {
  if (!last || !Number.isFinite(last.at)) return 0;
  const elapsed = now - last.at;
  if (elapsed >= EVENT_COOLDOWN_MS) return 0;
  return Math.max(0, EVENT_COOLDOWN_MS - elapsed);
}

/** 이 현장에 지금 알림을 보내도 되는지 — 같은 현장에서 한 번 울리면 10분 동안은 다시 울리지 않는다 */
export function canTriggerGeofenceEvent(last: GeofenceLastTrigger | null | undefined, now: number): boolean {
  return cooldownRemainingMs(last, now) === 0;
}

/* ───────────────────────── 알림 문구 ───────────────────────── */

export function geofenceNotification(kind: GeofenceTriggerKind, siteTitle: string): { title: string; body: string } {
  const name = String(siteTitle ?? '').trim() || '현장';
  if (kind === 'enter') {
    return {
      title: `📍 ${name} 도착했어요 — 출근 체크할까요?`,
      body: '등록한 현장 반경 안에 들어왔어요. 라임에서 출근 체크를 남겨 보세요.',
    };
  }
  return {
    title: `🏁 ${name}에서 나왔어요 — 오늘 일보 남길까요?`,
    body: '등록한 현장 반경 밖으로 나왔어요. 오늘 작업 일보를 남겨 보세요.',
  };
}

/* ───────────────────────── 정렬 · 20개 한도 ───────────────────────── */

export type GeofenceSortMode = 'distance' | 'recent';

function isValidSiteConfig(site: GeofenceSiteConfig | null | undefined): site is GeofenceSiteConfig {
  return !!site && typeof site.siteId === 'string' && site.siteId.length > 0 && isValidLatLng(site.latitude, site.longitude);
}

/**
 * 등록 후보 정렬 — 켜져 있고 위치가 유효한 현장만 남긴다.
 *  · mode 'distance': origin(현재 위치)에서 가까운 순 → 최근 간 순 → 최근 지정 순
 *  · mode 'recent'  : 최근 간 순(lastActiveAt 내림차순) → 최근 지정 순 → 이름 순
 *  · mode 를 빼면 origin 이 있으면 distance, 없으면 recent.
 */
export function sortGeofenceSites<T extends GeofenceSiteConfig>(
  sites: readonly T[],
  opts: { mode?: GeofenceSortMode; origin?: GeoPoint | null } = {},
): T[] {
  const origin = opts.origin && isValidLatLng(opts.origin.latitude, opts.origin.longitude) ? opts.origin : null;
  const mode: GeofenceSortMode = opts.mode ?? (origin ? 'distance' : 'recent');
  const list = sites.filter((s) => s.enabled && isValidSiteConfig(s));

  const recent = (a: GeofenceSiteConfig, b: GeofenceSiteConfig) =>
    (b.lastActiveAt ?? 0) - (a.lastActiveAt ?? 0) || b.locatedAt - a.locatedAt || a.title.localeCompare(b.title, 'ko');

  if (mode === 'distance' && origin) {
    const dist = new Map<string, number>();
    for (const s of list) dist.set(s.siteId, haversineMeters(origin, s));
    return [...list].sort((a, b) => dist.get(a.siteId)! - dist.get(b.siteId)! || recent(a, b));
  }
  return [...list].sort(recent);
}

/**
 * iOS 지오펜스 한도(20개) 대응 — 실제로 등록할 현장을 최대 15곳까지 고른다.
 * 여유분 5곳은 나중에 다른 기능이 한두 곳을 더 쓸 수 있게 남겨 둔다.
 */
export function selectGeofencesToRegister<T extends GeofenceSiteConfig>(
  sites: readonly T[],
  opts: { mode?: GeofenceSortMode; origin?: GeoPoint | null; max?: number } = {},
): T[] {
  const rawMax = typeof opts.max === 'number' && Number.isFinite(opts.max) ? Math.floor(opts.max) : MAX_ACTIVE_GEOFENCES;
  const max = Math.max(0, Math.min(IOS_GEOFENCE_LIMIT, rawMax));
  return sortGeofenceSites(sites, opts).slice(0, max);
}

/** 등록할 현장 → expo-location startGeofencingAsync 에 넘기는 지역 배열 */
export function toGeofenceRegions(sites: readonly GeofenceSiteConfig[]): GeofenceRegionInput[] {
  return sites
    .filter((s) => isValidSiteConfig(s) && s.enabled)
    .map((s) => ({
      identifier: s.siteId,
      latitude: s.latitude,
      longitude: s.longitude,
      radius: clampRadius(s.radiusM),
      notifyOnEnter: true,
      notifyOnExit: true,
    }));
}

/** 켜져 있고 위치가 있는 현장 수 */
export function countActiveGeofenceSites(state: GeofenceState): number {
  return state.sites.filter((s) => s.enabled && isValidSiteConfig(s)).length;
}

/* ───────────────────────── 날짜 · 시간 (KST) ───────────────────────── */

/** KST 달력 날짜 'YYYY-MM-DD' */
export function kstDateKey(ms: number): string {
  const d = new Date(ms + KST_OFFSET_MS);
  const p = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

/** KST 시각 'HH:MM' (24시간) */
export function formatKstTime(ms: number): string {
  const d = new Date(ms + KST_OFFSET_MS);
  const p = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** 체류 시간 문구 — '45분' · '1시간 25분' · '1분 미만' */
export function formatStayDuration(ms: number): string {
  const mins = Math.floor(Math.max(0, ms) / 60000);
  if (mins < 1) return '1분 미만';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}분`;
  if (m === 0) return `${h}시간`;
  return `${h}시간 ${m}분`;
}

/** 기록 한 줄의 체류 시간(ms) — 진입 시각이 없으면 null, 아직 나가지 않았으면 지금까지 */
export function stayDurationMs(record: Pick<CheckinRecord, 'enterAt' | 'exitAt'>, now: number): number | null {
  if (record.enterAt === null || !Number.isFinite(record.enterAt)) return null;
  if (record.exitAt !== null && Number.isFinite(record.exitAt)) return Math.max(0, record.exitAt - record.enterAt);
  return Math.max(0, now - record.enterAt);
}

/** 아직 반경 안에 있어 이탈 기록이 없는 줄인지 */
export function isOngoingCheckin(record: Pick<CheckinRecord, 'enterAt' | 'exitAt'>): boolean {
  return record.enterAt !== null && record.exitAt === null;
}

/* ───────────────────────── 진입 · 이탈 적용 ───────────────────────── */

export type GeofenceTriggerReason =
  | 'ok'
  | 'disabled'
  | 'site_disabled'
  | 'unknown_site'
  | 'cooldown'
  | 'already_inside';

export type GeofenceTriggerResult = {
  state: GeofenceState;
  fired: boolean;
  reason: GeofenceTriggerReason;
  record: CheckinRecord | null;
};

function makeRecordId(siteId: string, kind: GeofenceTriggerKind, now: number): string {
  return `${siteId}-${kind}-${now}`;
}

function trimRecords(records: CheckinRecord[]): CheckinRecord[] {
  return records.slice(0, MAX_STORED_RECORDS);
}

/**
 * 진입/이탈 이벤트를 상태에 반영한다 (원본 state 는 바꾸지 않는다).
 *  · opts.force = true(모의 테스트)면 전체 OFF · 현장 OFF · 쿨다운을 건너뛰고 기록·알림 흐름만 확인한다.
 *  · enter: 같은 현장에 아직 안 나간(이탈 시각 없는) 기록이 있으면 새로 만들지 않는다(already_inside).
 *  · exit : 안 나간 기록이 있으면 이탈 시각을 채우고, 없으면 이탈 시각만 있는 줄을 남긴다.
 *  · 알림이 울린 경우에만 lastTriggers 와 현장의 lastActiveAt 을 갱신한다.
 */
export function applyGeofenceTrigger(
  state: GeofenceState,
  siteId: string,
  kind: GeofenceTriggerKind,
  now: number,
  opts: { force?: boolean } = {},
): GeofenceTriggerResult {
  const force = opts.force === true;
  const index = state.sites.findIndex((s) => s.siteId === siteId);
  if (index < 0 || !isValidSiteConfig(state.sites[index])) {
    return { state, fired: false, reason: 'unknown_site', record: null };
  }
  const site = state.sites[index];
  if (!force) {
    if (!state.enabled) return { state, fired: false, reason: 'disabled', record: null };
    if (!site.enabled) return { state, fired: false, reason: 'site_disabled', record: null };
    if (!canTriggerGeofenceEvent(state.lastTriggers[siteId], now)) {
      return { state, fired: false, reason: 'cooldown', record: null };
    }
  }

  let records = state.records;
  let record: CheckinRecord;

  if (kind === 'enter') {
    const open = records.find((r) => r.siteId === siteId && r.exitAt === null);
    if (open && !force) {
      return { state, fired: false, reason: 'already_inside', record: null };
    }
    if (open && force) {
      // 모의 테스트를 연달아 눌러도 기록이 겹치지 않게 — 열린 줄이 있으면 그 줄을 새 도착 시각으로 다시 연다
      records = records.filter((r) => r.id !== open.id);
    }
    record = {
      id: makeRecordId(siteId, 'enter', now),
      siteId,
      siteTitle: site.title,
      day: kstDateKey(now),
      enterAt: now,
      exitAt: null,
    };
  } else {
    const open = records.find((r) => r.siteId === siteId && r.exitAt === null);
    if (open) {
      const exitAt = Math.max(now, open.enterAt ?? now);
      record = { ...open, exitAt };
      records = records.map((r) => (r.id === open.id ? record : r));
    } else {
      record = {
        id: makeRecordId(siteId, 'exit', now),
        siteId,
        siteTitle: site.title,
        day: kstDateKey(now),
        enterAt: null,
        exitAt: now,
      };
    }
  }

  records = trimRecords([record, ...records.filter((r) => r.id !== record.id)]);

  const nextSites = state.sites.map((s, i) => (i === index ? { ...s, lastActiveAt: now } : s));
  const nextState: GeofenceState = {
    ...state,
    sites: nextSites,
    lastTriggers: { ...state.lastTriggers, [siteId]: { kind, at: now } },
    records,
  };
  return { state: nextState, fired: true, reason: 'ok', record };
}

/** 오늘(KST) 출퇴근 기록 — 최신 이벤트가 앞에 온다 */
export function todayCheckinRecords(state: GeofenceState, now: number): CheckinRecord[] {
  const day = kstDateKey(now);
  const at = (r: CheckinRecord) => Math.max(r.exitAt ?? 0, r.enterAt ?? 0);
  return state.records.filter((r) => r.day === day).sort((a, b) => at(b) - at(a));
}

/* ───────────────────────── 상태 편집 헬퍼 (화면용) ───────────────────────── */

function normalizeTitle(title: unknown, fallback = '현장'): string {
  const t = String(title ?? '').trim().slice(0, GEOFENCE_TITLE_MAX);
  return t || fallback;
}

/** 현장 설정을 넣거나 같은 siteId 를 바꾼다 */
export function upsertGeofenceSite(state: GeofenceState, config: GeofenceSiteConfig): GeofenceState {
  const clean: GeofenceSiteConfig = {
    ...config,
    title: normalizeTitle(config.title),
    radiusM: clampRadius(config.radiusM),
    enabled: config.enabled && isValidLatLng(config.latitude, config.longitude),
  };
  const exists = state.sites.some((s) => s.siteId === clean.siteId);
  return {
    ...state,
    sites: exists ? state.sites.map((s) => (s.siteId === clean.siteId ? { ...s, ...clean } : s)) : [...state.sites, clean],
  };
}

/** 현장 설정 일부만 바꾼다 — 위치가 없어지면 켜짐은 자동으로 꺼진다 */
export function updateGeofenceSite(
  state: GeofenceState,
  siteId: string,
  patch: Partial<Pick<GeofenceSiteConfig, 'title' | 'address' | 'latitude' | 'longitude' | 'radiusM' | 'enabled' | 'locatedAt'>>,
): GeofenceState {
  return {
    ...state,
    sites: state.sites.map((s) => {
      if (s.siteId !== siteId) return s;
      const merged: GeofenceSiteConfig = {
        ...s,
        ...patch,
        radiusM: patch.radiusM === undefined ? s.radiusM : clampRadius(patch.radiusM),
        title: patch.title === undefined ? s.title : normalizeTitle(patch.title, s.title),
      };
      if (!isValidLatLng(merged.latitude, merged.longitude)) merged.enabled = false;
      return merged;
    }),
  };
}

export function removeGeofenceSite(state: GeofenceState, siteId: string): GeofenceState {
  const lastTriggers = { ...state.lastTriggers };
  delete lastTriggers[siteId];
  return {
    ...state,
    sites: state.sites.filter((s) => s.siteId !== siteId),
    lastTriggers,
  };
}

export function setGeofenceEnabled(state: GeofenceState, enabled: boolean): GeofenceState {
  return { ...state, enabled };
}

/* ───────────────────────── 저장 문자열 ───────────────────────── */

export function serializeGeofenceState(state: GeofenceState): string {
  return JSON.stringify(state);
}

/** AsyncStorage 에서 읽은 문자열을 안전하게 GeofenceState 로 되돌린다. 깨진 값은 빈 상태 */
export function parseGeofenceState(raw: string | null | undefined): GeofenceState {
  if (!raw) return { ...EMPTY_GEOFENCE_STATE, sites: [], lastTriggers: {}, records: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...EMPTY_GEOFENCE_STATE, sites: [], lastTriggers: {}, records: [] };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ...EMPTY_GEOFENCE_STATE, sites: [], lastTriggers: {}, records: [] };
  }
  const o = parsed as Record<string, unknown>;

  const sites: GeofenceSiteConfig[] = [];
  const seenSites = new Set<string>();
  if (Array.isArray(o.sites)) {
    for (const item of o.sites) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const s = item as Record<string, unknown>;
      const siteId = typeof s.siteId === 'string' ? s.siteId.trim().slice(0, GEOFENCE_SITE_ID_MAX) : '';
      if (!siteId || seenSites.has(siteId)) continue;
      if (!isValidLatLng(s.latitude, s.longitude)) continue;
      seenSites.add(siteId);
      const locatedAt = typeof s.locatedAt === 'number' && Number.isFinite(s.locatedAt) && s.locatedAt > 0 ? s.locatedAt : 0;
      const lastActiveAt =
        typeof s.lastActiveAt === 'number' && Number.isFinite(s.lastActiveAt) && s.lastActiveAt > 0 ? s.lastActiveAt : null;
      sites.push({
        siteId,
        title: normalizeTitle(s.title),
        ...(typeof s.address === 'string' && s.address.trim() ? { address: s.address.trim().slice(0, 120) } : {}),
        latitude: s.latitude as number,
        longitude: s.longitude as number,
        radiusM: clampRadius(s.radiusM),
        enabled: s.enabled === true,
        locatedAt,
        lastActiveAt,
      });
    }
  }

  const lastTriggers: Record<string, GeofenceLastTrigger> = {};
  if (o.lastTriggers && typeof o.lastTriggers === 'object' && !Array.isArray(o.lastTriggers)) {
    for (const [siteId, value] of Object.entries(o.lastTriggers as Record<string, unknown>)) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
      const v = value as Record<string, unknown>;
      const kind = v.kind === 'enter' || v.kind === 'exit' ? v.kind : null;
      const at = typeof v.at === 'number' && Number.isFinite(v.at) && v.at > 0 ? v.at : null;
      if (!kind || at === null) continue;
      lastTriggers[siteId.slice(0, GEOFENCE_SITE_ID_MAX)] = { kind, at };
    }
  }

  const records: CheckinRecord[] = [];
  if (Array.isArray(o.records)) {
    for (const item of o.records) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const r = item as Record<string, unknown>;
      const siteId = typeof r.siteId === 'string' ? r.siteId.trim() : '';
      const id = typeof r.id === 'string' ? r.id.trim() : '';
      const day = typeof r.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.day) ? r.day : '';
      const enterAt = typeof r.enterAt === 'number' && Number.isFinite(r.enterAt) && r.enterAt > 0 ? r.enterAt : null;
      const exitAt = typeof r.exitAt === 'number' && Number.isFinite(r.exitAt) && r.exitAt > 0 ? r.exitAt : null;
      if (!siteId || !id || !day || (enterAt === null && exitAt === null)) continue;
      records.push({
        id,
        siteId,
        siteTitle: normalizeTitle(r.siteTitle),
        day,
        enterAt,
        exitAt: exitAt !== null && enterAt !== null ? Math.max(exitAt, enterAt) : exitAt,
      });
    }
  }
  records.sort((a, b) => Math.max(b.exitAt ?? 0, b.enterAt ?? 0) - Math.max(a.exitAt ?? 0, a.enterAt ?? 0));

  return {
    enabled: o.enabled === true,
    sites,
    lastTriggers,
    records: trimRecords(records),
  };
}
