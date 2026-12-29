/**
 * 현장 노트 (1단계) — 현장 목록 · 현장 상세의 순수 도메인 도우미 (2026-12-29)
 *
 *  · 현장 하나가 그릇이고, 3D 스캔이 그 현장에 붙는다 (뒤 단계에서 도면·견적서·일정·자재·돈이 붙는다)
 *  · 역할은 현장마다 사람마다 「이 현장에서 나는?」 하나 — owner(관리자) · worker(작업자) · client(발주자)
 *      - 현장을 만든 사람이 자동으로 owner
 *      - 돈 탭(견적 금액·지출·예상 이익)은 owner 만 본다 (API 도 owner 에게만 can_see_money:true)
 *  · 날짜는 전부 KST(Asia/Seoul) 달력 기준 — D-day 계산은 서버가 아니라 여기(순수 함수)에서 한다 (단위 테스트 대상)
 *
 *  ※ 서버 응답 모양은 projects/laim-web/functions/_lib/sites.ts 와 같다.
 */

export const SITE_STATUSES = ['active', 'quote', 'closed'] as const;
export type SiteStatus = (typeof SITE_STATUSES)[number];

/** active = 진행 중 · quote = 견적 · closed = 마감 */
export const SITE_STATUS_LABELS: Record<SiteStatus, string> = {
  active: '진행 중',
  quote: '견적',
  closed: '마감',
};

export const SITE_ROLES = ['owner', 'worker', 'client'] as const;
export type SiteRole = (typeof SITE_ROLES)[number];

export const SITE_ROLE_LABELS: Record<SiteRole, string> = {
  owner: '관리자',
  worker: '작업자',
  client: '발주자',
};

export const SITE_ROLE_HINTS: Record<SiteRole, string> = {
  owner: '현장 정보 수정 · 3D 스캔 붙이기 · 돈 탭까지 전부',
  worker: '3D 스캔 붙이기 · 떼기 (돈 탭은 안 보여요)',
  client: '현장 진행 상황 보기 (3D 스캔 보기만 · 돈 탭은 안 보여요)',
};

export interface SiteCounts {
  splats: number;
  /** 도면 · 견적 · 발주는 뒤 단계 — 1단계에는 항상 0 */
  drawings: number;
  quotes: number;
  orders: number;
}

export interface SiteSummary {
  id: string;
  title: string;
  address: string;
  area_pyeong: number | null;
  status: SiteStatus;
  start_date: string;
  end_date: string;
  role: SiteRole;
  owner_user_id: string;
  counts: SiteCounts;
  /** 이 현장의 일정 개수 (2단계 — 개요 타일 · 목록 뱃지용) */
  schedule_count?: number;
  /** 견적 금액 — 관리자(owner)에게만 내려온다 (작업자·발주자 응답에는 키가 없다) */
  quote_amount?: number | null;
  created_at: number;
  updated_at: number;
}

export interface SiteSplat {
  job_id: string;
  room_label: string;
  title: string;
  attached_at: number;
  added_by: string | null;
  quality: string | null;
  frames: number;
  status: string;
  gaussians: number | null;
  stored: boolean;
  finished_at: number | null;
}

export interface SiteMember {
  user_id: string;
  user_name: string;
  role: SiteRole;
  created_at: number;
}

export interface SiteDetail extends SiteSummary {
  can_see_money: boolean;
  members: SiteMember[];
  splats: SiteSplat[];
}

export type SiteFilter = 'all' | SiteStatus;

export const SITE_FILTERS: { key: SiteFilter; label: string }[] = [
  { key: 'all', label: '전체' },
  { key: 'active', label: '진행 중' },
  { key: 'quote', label: '견적' },
  { key: 'closed', label: '마감' },
];

export const SITE_TITLE_MAX = 60;
export const SITE_ADDRESS_MAX = 120;
export const SITE_ROOM_LABEL_MAX = 30;

/** 타입이 어긋난 응답 값도 안전하게 기본값으로 — 서버는 늘 이 모양으로 내려준다 */
export function normalizeSiteStatus(value: unknown): SiteStatus {
  const v = String(value ?? '').trim().toLowerCase();
  return (SITE_STATUSES as readonly string[]).includes(v) ? (v as SiteStatus) : 'active';
}

export function normalizeSiteRole(value: unknown): SiteRole {
  const v = String(value ?? '').trim().toLowerCase();
  return (SITE_ROLES as readonly string[]).includes(v) ? (v as SiteRole) : 'worker';
}

export function siteStatusLabel(value: unknown): string {
  return SITE_STATUS_LABELS[normalizeSiteStatus(value)];
}

export function siteRoleLabel(value: unknown): string {
  return SITE_ROLE_LABELS[normalizeSiteRole(value)];
}

export function siteRoleHint(value: unknown): string {
  return SITE_ROLE_HINTS[normalizeSiteRole(value)];
}

/** 현장 정보(이름·주소·평수·상태·기간) 편집 — 관리자만 */
export function canEditSite(role: unknown): boolean {
  return normalizeSiteRole(role) === 'owner';
}

/** 3D 스캔 붙이기·떼기 — 관리자와 작업자만 (발주자는 보기만) */
export function canAttachSiteSplat(role: unknown): boolean {
  const r = normalizeSiteRole(role);
  return r === 'owner' || r === 'worker';
}

/** 돈 탭 — 관리자만 (API 의 can_see_money 와 별개로 화면에서도 한 번 더 막는다) */
export function canSeeMoneyTab(site: { role?: unknown; can_see_money?: unknown }): boolean {
  if (site && typeof site.can_see_money === 'boolean') return site.can_see_money && normalizeSiteRole(site.role) === 'owner';
  return normalizeSiteRole(site?.role) === 'owner';
}

export function filterSites<T extends { status: SiteStatus }>(sites: T[], filter: SiteFilter): T[] {
  if (filter === 'all') return sites;
  return sites.filter((s) => s.status === filter);
}

export function countSitesByStatus(sites: { status: SiteStatus }[]): Record<SiteStatus, number> {
  const out: Record<SiteStatus, number> = { active: 0, quote: 0, closed: 0 };
  for (const s of sites) out[normalizeSiteStatus(s.status)] += 1;
  return out;
}

/* ───────────────────────── 날짜 · D-day (KST) ───────────────────────── */

const KST_OFFSET_MS = 9 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

/** KST 달력 날짜를 '하루 번호'(1970-01-01 = 0)로 — 시간대 변동 없이 날짜끼리 빼기 위해 */
export function kstDayNumber(ms: number): number {
  return Math.floor((ms + KST_OFFSET_MS) / DAY_MS);
}

/** 오늘의 KST 날짜 'YYYY-MM-DD' */
export function kstTodayYmd(now: number = Date.now()): string {
  const d = new Date(now + KST_OFFSET_MS);
  const p = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

/** 'YYYY-MM-DD' → 하루 번호 (형식·날짜가 틀리면 null) */
export function parseYmdDay(value: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? '').trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const ms = Date.UTC(y, mo - 1, d);
  const dt = new Date(ms);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return Math.floor(ms / DAY_MS);
}

export type SiteDdayTone = 'active' | 'soon' | 'done' | 'none';

export interface SiteDday {
  /** 'D-2' · 'D-day' · '진행 중' · '완료' · '' (날짜 없음) */
  label: string;
  tone: SiteDdayTone;
  /** 종료일(없으면 시작일)까지 남은 날 — 지났으면 음수. 날짜가 없으면 null */
  days: number | null;
}

/**
 * D-day — 종료일이 있으면 종료일까지 남은 날(D-n · 당일 D-day · 지났으면 완료).
 * 종료일이 없고 시작일만 있으면 시작일까지 D-n, 시작일이 지났으면 '진행 중'.
 * 날짜가 둘 다 없으면 label:''.
 */
export function siteDday(startDate: string, endDate: string, now: number = Date.now()): SiteDday {
  const today = kstDayNumber(now);
  const start = parseYmdDay(startDate);
  const end = parseYmdDay(endDate);

  if (end !== null) {
    if (today > end) return { label: '완료', tone: 'done', days: today - end };
    if (today === end) return { label: 'D-day', tone: 'soon', days: 0 };
    const left = end - today;
    return { label: `D-${left}`, tone: left <= 3 ? 'soon' : 'active', days: left };
  }
  if (start !== null) {
    if (today < start) {
      const left = start - today;
      return { label: `D-${left}`, tone: left <= 3 ? 'soon' : 'active', days: left };
    }
    return { label: '진행 중', tone: 'active', days: 0 };
  }
  return { label: '', tone: 'none', days: null };
}

/** 'YYYY-MM-DD' → '12.22' (달·일만, 두 자리) */
export function formatSiteDay(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd ?? '').trim());
  if (!m) return '';
  return `${m[2]}.${m[3]}`;
}

/** 기간 문구 — '12.22 ~ 12.30' · 한쪽만 있으면 '12.22' · 없으면 '기간 미정' */
export function formatSitePeriod(startDate: string, endDate: string): string {
  const s = formatSiteDay(startDate);
  const e = formatSiteDay(endDate);
  if (s && e) return s === e ? s : `${s} ~ ${e}`;
  if (s) return `${s} ~`;
  if (e) return `~ ${e}`;
  return '기간 미정';
}

/** 붙인 시각 · 완료 시각 → '12.28 21:10' (KST) */
export function formatSiteDateTime(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(Number(ms)) || Number(ms) <= 0) return '';
  const d = new Date(Number(ms) + KST_OFFSET_MS);
  const p = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** 카드 두 번째 줄 — '경기 수원시 팔달구 충인동 · 17평' (주소·평수가 없으면 있는 것만) */
export function formatSiteWhere(site: { address?: string; area_pyeong?: number | null }): string {
  const parts: string[] = [];
  const addr = String(site.address ?? '').trim();
  if (addr) parts.push(addr);
  const area = Number(site.area_pyeong);
  if (Number.isFinite(area) && area > 0) parts.push(`${area}평`);
  return parts.join(' · ');
}

/** 카드 아래 붙은 것 개수 뱃지 — 0인 종류는 숨긴다 (3D · 일정 · 도면 · 견적 · 발주 순) */
export function siteCountBadges(
  counts: Partial<SiteCounts> | null | undefined,
  scheduleCount: number = 0,
): { key: keyof SiteCounts | 'schedules'; label: string; count: number }[] {
  const c = counts ?? {};
  const defs: { key: keyof SiteCounts | 'schedules'; label: string }[] = [
    { key: 'splats', label: '3D' },
    { key: 'schedules', label: '일정' },
    { key: 'drawings', label: '도면' },
    { key: 'quotes', label: '견적' },
    { key: 'orders', label: '발주' },
  ];
  const out: { key: keyof SiteCounts | 'schedules'; label: string; count: number }[] = [];
  for (const d of defs) {
    const n = d.key === 'schedules' ? Number(scheduleCount) || 0 : Number((c as Record<string, unknown>)[d.key]) || 0;
    if (n > 0) out.push({ ...d, count: n });
  }
  return out;
}

/** 현장 상세 '개요' 타일 4칸 — 3D · 도면 · 견적서 · 자재 (1단계에는 3D 외 0) */
export function siteOverviewTiles(counts: Partial<SiteCounts> | null | undefined): { key: keyof SiteCounts; label: string; count: number; unit: string }[] {
  const c = counts ?? {};
  return [
    { key: 'splats', label: '3D 스캔', count: Number(c.splats) || 0, unit: '개' },
    { key: 'drawings', label: '도면', count: Number(c.drawings) || 0, unit: '장' },
    { key: 'quotes', label: '견적서', count: Number(c.quotes) || 0, unit: '건' },
    { key: 'orders', label: '자재', count: Number(c.orders) || 0, unit: '건' },
  ];
}

export function siteSplatStatusLabel(status: string): string {
  switch (String(status ?? '').toLowerCase()) {
    case 'done':
      return '완료';
    case 'failed':
      return '실패';
    case 'running':
      return '3D 만드는 중';
    case 'queued':
      return '3D 대기 중';
    default:
      return status ? String(status) : '완료';
  }
}

/** 개요·자료 탭의 3D 스캔 카드 보조줄 — '걷기 스캔 62장 · 완료' */
export function siteSplatSubtitle(splat: Pick<SiteSplat, 'frames' | 'status'>): string {
  const frames = Number(splat.frames) || 0;
  const status = siteSplatStatusLabel(splat.status);
  return frames > 0 ? `걷기 스캔 ${frames}장 · ${status}` : `걷기 스캔 · ${status}`;
}

/** 3D 스캔 카드 제목 — 방 이름이 있으면 그 이름, 없으면 '3D 스캔' */
export function siteSplatTitle(splat: Pick<SiteSplat, 'room_label' | 'title'>): string {
  const room = String(splat.room_label ?? '').trim();
  if (room) return room;
  const title = String(splat.title ?? '').trim();
  return title || '3D 스캔';
}

/** 현장 상세 '3D 스캔 추가'로 스캔 도구를 열었을 때, 완성된 스캔을 붙일 현장 (기기에 저장 `laim:walk:splatSite:v1`) */
export interface PendingScanSite {
  siteId: string;
  siteTitle: string;
  setAt: number;
}

export function parsePendingScanSite(raw: string | null): PendingScanSite | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { siteId?: unknown; siteTitle?: unknown; setAt?: unknown } | null;
    if (!v || typeof v !== 'object') return null;
    const siteId = typeof v.siteId === 'string' ? v.siteId : '';
    if (!/^[0-9a-f]{24}$/.test(siteId)) return null;
    return {
      siteId,
      siteTitle: typeof v.siteTitle === 'string' ? v.siteTitle.slice(0, SITE_TITLE_MAX) : '',
      setAt: typeof v.setAt === 'number' && Number.isFinite(v.setAt) ? v.setAt : 0,
    };
  } catch {
    return null;
  }
}

export function serializePendingScanSite(site: PendingScanSite): string {
  return JSON.stringify({ siteId: site.siteId, siteTitle: site.siteTitle, setAt: site.setAt });
}

/* ───────────────────────── 현장 폼 (만들기 · 편집) ───────────────────────── */

export interface SiteFormValues {
  title: string;
  address: string;
  areaPyeong: string;
  status: SiteStatus;
  startDate: string;
  endDate: string;
}

export const EMPTY_SITE_FORM: SiteFormValues = {
  title: '',
  address: '',
  areaPyeong: '',
  status: 'active',
  startDate: '',
  endDate: '',
};

export function siteFormFromSite(site: {
  title?: string;
  address?: string;
  area_pyeong?: number | null;
  status?: unknown;
  start_date?: string;
  end_date?: string;
}): SiteFormValues {
  return {
    title: String(site.title ?? ''),
    address: String(site.address ?? ''),
    areaPyeong: site.area_pyeong === null || site.area_pyeong === undefined ? '' : String(site.area_pyeong),
    status: normalizeSiteStatus(site.status),
    startDate: String(site.start_date ?? ''),
    endDate: String(site.end_date ?? ''),
  };
}

/**
 * 날짜 입력을 'YYYY-MM-DD' 로 정리한다. 비어 있으면 '' (기간 미정).
 *  '2026-12-29' · '2026.12.29' · '2026/12/29' · '20261229' → 그 날짜
 *  '12.29' · '12-29' · '1229' → 올해의 그 날짜 (todayYmd 의 해)
 *  틀리면 { ok:false, error }
 */
export function normalizeSiteDateInput(input: string, todayYmd: string): { ok: boolean; value: string; error: string | null } {
  const raw = String(input ?? '').trim();
  if (!raw) return { ok: true, value: '', error: null };
  const year = /^(\d{4})/.exec(todayYmd)?.[1] ?? String(new Date().getFullYear());

  let y = '';
  let m = '';
  let d = '';
  let match = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/.exec(raw);
  if (match) {
    y = match[1];
    m = match[2];
    d = match[3];
  } else {
    match = /^(\d{1,2})[-./](\d{1,2})$/.exec(raw);
    if (match) {
      y = year;
      m = match[1];
      d = match[2];
    } else if (/^\d{8}$/.test(raw)) {
      y = raw.slice(0, 4);
      m = raw.slice(4, 6);
      d = raw.slice(6, 8);
    } else if (/^\d{4}$/.test(raw)) {
      y = year;
      m = raw.slice(0, 2);
      d = raw.slice(2, 4);
    } else {
      return { ok: false, value: '', error: '날짜는 2026-12-29 처럼 입력해 주세요.' };
    }
  }
  const ymd = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  if (parseYmdDay(ymd) === null) {
    return { ok: false, value: '', error: '없는 날짜예요. 다시 확인해 주세요.' };
  }
  return { ok: true, value: ymd, error: null };
}

export interface SiteFormPayload {
  title: string;
  address: string;
  area_pyeong: number | null;
  status: SiteStatus;
  start_date: string;
  end_date: string;
}

export interface SiteFormResult {
  ok: boolean;
  error: string | null;
  field: 'title' | 'area' | 'start' | 'end' | null;
  payload: SiteFormPayload | null;
}

/** 만들기·편집 폼 검증 — 서버 규칙과 같은 범위 (이름 1~60 · 주소 120 · 평수 0 초과 · 시작일 ≤ 종료일) */
export function validateSiteForm(form: SiteFormValues, todayYmd: string = kstTodayYmd()): SiteFormResult {
  const title = String(form.title ?? '').trim();
  if (!title) return { ok: false, error: '현장 이름을 입력해 주세요.', field: 'title', payload: null };
  if (title.length > SITE_TITLE_MAX) return { ok: false, error: `현장 이름은 ${SITE_TITLE_MAX}자 이하로 입력해 주세요.`, field: 'title', payload: null };
  const address = String(form.address ?? '').trim();
  if (address.length > SITE_ADDRESS_MAX) return { ok: false, error: `주소는 ${SITE_ADDRESS_MAX}자 이하로 입력해 주세요.`, field: 'title', payload: null };

  const areaRaw = String(form.areaPyeong ?? '').replace(/[^0-9.]/g, '');
  let area: number | null = null;
  if (areaRaw) {
    area = Number(areaRaw);
    if (!Number.isFinite(area) || area <= 0 || area > 5000) {
      return { ok: false, error: '평수는 0보다 크게 숫자로 입력해 주세요.', field: 'area', payload: null };
    }
    area = Math.round(area * 10) / 10;
  }

  const start = normalizeSiteDateInput(form.startDate, todayYmd);
  if (!start.ok) return { ok: false, error: start.error, field: 'start', payload: null };
  const end = normalizeSiteDateInput(form.endDate, todayYmd);
  if (!end.ok) return { ok: false, error: end.error, field: 'end', payload: null };
  if (start.value && end.value && start.value > end.value) {
    return { ok: false, error: '시작일이 종료일보다 늦을 수 없어요.', field: 'end', payload: null };
  }

  return {
    ok: true,
    error: null,
    field: null,
    payload: {
      title,
      address,
      area_pyeong: area,
      status: normalizeSiteStatus(form.status),
      start_date: start.value,
      end_date: end.value,
    },
  };
}
