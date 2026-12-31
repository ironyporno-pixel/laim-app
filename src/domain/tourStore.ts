/**
 * 360° 로드뷰 투어 — 순수 함수 모음 (React Native 의존 없음)
 *
 *  · 현장(Tour) 하나에 촬영 지점(TourSpot) 여러 개, 지점마다 화살표 연결(TourLink)을 둔다.
 *  · 지점 사진 위에 뜬 화살표를 누르면 그 방향으로 이동해 로드뷰처럼 걸어 다니는 투어.
 *  · tourStorage.ts (AsyncStorage `laim:tours:v1` + expo-file-system 문서 폴더 `laim-tours/`) 가
 *    이 함수들을 써서 저장·복원한다. 여기 있는 것은 전부 순수 함수라 node 테스트로 검증한다.
 */

export const TOUR_STORE_KEY = 'laim:tours:v1';
export const TOUR_STORE_VERSION = 1;
/** 최신순으로 이만큼만 보관한다 */
export const TOUR_MAX_TOURS = 20;
/** 투어 하나에 붙일 수 있는 지점 최대 수 */
export const TOUR_MAX_SPOTS = 60;

/** 층 칩 (3D 스캔 저장 목록과 같은 층 표기) */
export const TOUR_FLOORS = ['지하', '1층', '2층', '3층', '옥상', '계단실'] as const;
export type TourFloor = (typeof TOUR_FLOORS)[number] | '';

/** 사진 종류 — equirect: 360° 카메라(2:1), pano: 아이폰 파노라마(가로로 긴 띠), photo: 일반 사진 */
export const TOUR_PHOTO_TYPES = ['equirect', 'pano', 'photo'] as const;
export type TourPhotoType = (typeof TOUR_PHOTO_TYPES)[number];

/** 360° 처럼 좌우로 끝없이 돌려 보는 사진 종류 */
export function isLoopPhotoType(type: TourPhotoType): boolean {
  return type === 'equirect' || type === 'pano';
}

/** 화살표 종류 — 평지 걷기 · 계단 올라가기 · 계단 내려가기 (없으면 walk) */
export const TOUR_LINK_KINDS = ['walk', 'stairs_up', 'stairs_down'] as const;
export type TourLinkKind = (typeof TOUR_LINK_KINDS)[number];

export type TourLink = {
  id: string;
  /** 화살표를 누르면 이동할 지점 */
  toSpotId: string;
  /** 화살표 위 짧은 이름 (기본은 그 지점 이름) */
  label: string;
  /** 사진의 정면(0°) 기준 수평 방향 — 0~360° */
  yawDeg: number;
  /** 계단 화살표면 stairs_up·stairs_down — 없으면 평지 걷기 화살표 */
  kind?: TourLinkKind;
};

export type TourSpot = {
  id: string;
  name: string;
  floor: TourFloor;
  /** 영구 폴더(laim-tours/) 복사본 주소 (복사 실패 시 원본 주소) */
  photoUri: string;
  photoType: TourPhotoType;
  width?: number;
  height?: number;
  links: TourLink[];
  /** ISO 8601 */
  createdAt: string;
  /** 찍은 순서 (작을수록 먼저) */
  order: number;
  /** 지점 촬영 위치 — AR 월드 좌표(m). 자동 화살표·지도에 쓴다 (없으면 생략) */
  wx?: number;
  wy?: number;
  wz?: number;
  /** 공유 링크(/s/<token>)에 올리는 축소본(2048×1024) 주소 — 없으면 photoUri 를 올린다 */
  shareUri?: string;
};

/**
 * 안 찍힌 곳(빈 구간) — 자동 로드뷰가 걷기 스캔 경로에서 찾은 못 찍은 자리·끊긴 구간.
 *  · kind 는 'few_frames'(프레임이 모자라 360°가 안 채워진 자리) ·
 *    'path_gap'(이어지는 지점이 없거나 너무 멀어 화살표가 이어지지 않는 구간) ·
 *    'stairs_gap'(계단·다른 층으로 이어지지 못한 곳)
 *  · 뷰어에서 한 번 닫거나 「여기는 안 찍어요」를 누르면 ignoredGaps 에 남아 다시 뜨지 않는다.
 */
export type TourGapKind = 'few_frames' | 'path_gap' | 'stairs_gap';
export const TOUR_GAP_KINDS = ['few_frames', 'path_gap', 'stairs_gap'] as const;
/** 투어 하나에 붙이는 안내 수 상한 */
export const TOUR_MAX_GAPS = 20;
/** 「안 찍어요」로 닫아 둔 항목 상한 */
export const TOUR_MAX_IGNORED_GAPS = 200;

export type TourGap = {
  id: string;
  kind: TourGapKind;
  /** 짧은 제목 — 예: '지점 2 – 지점 3 사이' */
  title: string;
  /** 무엇을 더 찍어야 하는지 한 줄 */
  hint: string;
  /** 표시 층 (있으면) */
  floor?: TourFloor;
  /** 이 빈 곳과 가까운 지점 id — 그 지점에 있을 때 먼저 띄운다 */
  nearSpotId?: string;
  /** 가까운 지점에서 이 빈 곳을 보는 방향(정면 0°, 오른쪽 +) */
  yawDeg?: number;
};

export type Tour = {
  id: string;
  name: string;
  /** ISO 8601 */
  createdAt: string;
  updatedAt: string;
  spots: TourSpot[];
  /** 자동 로드뷰가 찾은 안 찍힌 곳 — 없으면 생략 */
  gaps?: TourGap[];
  /** 사용자가 닫은 빈 구간 id — 다시는 안내하지 않는다 */
  ignoredGaps?: string[];
};

/** 촬영 지점 안내 코치 — 투어를 새로 만들면 이 순서로 찍을 곳을 알려 준다 */
export const TOUR_DEFAULT_STOPS = ['현관', '거실', '주방', '방 1', '방 2', '욕실', '베란다', '계단'] as const;

/** 지점 추가 화면 위에 보여 주는 촬영 방법 한 줄 */
export const TOUR_SHOOT_TIP = '그 자리에 서서 제자리에서 한 바퀴 돌며 찍어 주세요';

export type ChecklistItem = {
  name: string;
  done: boolean;
  /** 그 이름으로 이미 찍어 둔 지점 (없으면 null) */
  spotId: string | null;
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

let idSeq = 0;
function makeId(prefix: string, now: Date): string {
  idSeq = (idSeq + 1) % 10000;
  return `${prefix}-${now.getTime().toString(36)}-${idSeq.toString(36)}${Math.floor(Math.random() * 1296)
    .toString(36)
    .padStart(2, '0')}`;
}

export function makeTourId(now: Date = new Date()): string {
  return makeId('tour', now);
}

export function makeSpotId(now: Date = new Date()): string {
  return makeId('spot', now);
}

export function makeLinkId(now: Date = new Date()): string {
  return makeId('link', now);
}

/** 기본 투어 이름 예: "현장 투어 12/28 16:40" */
export function formatTourName(date: Date): string {
  return `현장 투어 ${date.getMonth() + 1}/${date.getDate()} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** 목록에 보여 줄 날짜 예: "12/28 16:40" */
export function formatTourDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}/${d.getDate()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 수평 방향(각도)을 0 이상 360 미만으로 정리한다 */
export function normalizeYaw(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const v = ((deg % 360) + 360) % 360;
  return round2(v === 360 ? 0 : v);
}

/** 두 방향 사이의 가장 짧은 차이 (-180 ~ 180] */
export function yawDelta(from: number, to: number): number {
  const d = normalizeYaw(to) - normalizeYaw(from);
  if (d > 180) return round2(d - 360);
  if (d <= -180) return round2(d + 360);
  return round2(d);
}

/** 화면에서 사진이 좌우로 끝없이 돌 때 쓰는 0~1 위치 비율 */
export function yawFraction(yawDeg: number): number {
  return normalizeYaw(yawDeg) / 360;
}

/**
 * 사진 가로세로 비율로 360° 사진인지 판단한다.
 *  2:1 근처(1.9~2.4) = 360° 카메라(equirect), 2.4 초과 = 아이폰 파노라마(pano), 그 밖 = 일반 사진
 *  (16:9 일반 사진(1.78)은 일반 사진으로 본다)
 */
export function classifyPhotoAspect(width?: number, height?: number): TourPhotoType {
  if (!width || !height || !Number.isFinite(width) || !Number.isFinite(height) || height <= 0) return 'photo';
  const ratio = width / height;
  if (ratio >= 1.9 && ratio <= 2.4) return 'equirect';
  if (ratio > 2.4) return 'pano';
  return 'photo';
}

/** 찍은 지점 수 */
export function countSpots(tour: Tour): number {
  return tour.spots.length;
}

/** 화살표 연결 총 개수 */
export function countLinks(tour: Tour): number {
  return tour.spots.reduce((sum, s) => sum + s.links.length, 0);
}

/** 지점을 찍은 순서대로 정렬한 복사본 */
export function sortedSpots(tour: Tour): TourSpot[] {
  return [...tour.spots].sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt));
}

/** 이름으로 이미 찍어 둔 지점 찾기 (앞뒤 공백 무시) */
export function findSpotByName(tour: Tour, name: string): TourSpot | null {
  const key = name.trim();
  if (!key) return null;
  return tour.spots.find((s) => s.name.trim() === key) ?? null;
}

/** 체크리스트 — 기본 지점 순서 + 직접 이름 붙인 지점까지, 찍었는지 표시 */
export function checklistItems(tour: Tour): ChecklistItem[] {
  const items: ChecklistItem[] = [];
  const used = new Set<string>();
  for (const name of TOUR_DEFAULT_STOPS) {
    const spot = findSpotByName(tour, name);
    used.add(name);
    items.push({ name, done: !!spot, spotId: spot?.id ?? null });
  }
  for (const spot of sortedSpots(tour)) {
    if (used.has(spot.name.trim())) continue;
    used.add(spot.name.trim());
    items.push({ name: spot.name.trim(), done: true, spotId: spot.id });
  }
  return items;
}

/** 다음에 찍을 곳 — 기본 순서에서 아직 안 찍은 첫 칸, 다 찍었으면 null */
export function nextSuggestedStop(tour: Tour): string | null {
  for (const name of TOUR_DEFAULT_STOPS) {
    if (!findSpotByName(tour, name)) return name;
  }
  return null;
}

/** 새 지점의 기본 이름 — 다음에 찍을 곳 이름, 다 찍었으면 "지점 N" */
export function suggestSpotName(tour: Tour): string {
  const next = nextSuggestedStop(tour);
  if (next) return next;
  let n = tour.spots.length + 1;
  while (findSpotByName(tour, `지점 ${n}`)) n += 1;
  return `지점 ${n}`;
}

/** 다음에 찍을 곳 한 줄 안내 (코치) */
export function suggestionLine(tour: Tour): string {
  const next = nextSuggestedStop(tour);
  if (next) return `이제 ${next} 자리에 서서 한 바퀴 돌며 찍어 보세요`;
  const items = checklistItems(tour);
  const undoneCustom = items.find((it) => !it.done);
  if (undoneCustom) return `이제 ${undoneCustom.name} 자리에 서서 한 바퀴 돌며 찍어 보세요`;
  return '기본 지점은 다 찍었어요. 더 찍을 곳은 이름을 직접 넣어 추가하세요';
}

/** 같은 이름의 지점이 있으면 "거실 2" 처럼 겹치지 않게 한다 */
export function uniqueSpotName(tour: Tour, name: string): string {
  const base = name.trim() || suggestSpotName(tour);
  if (!findSpotByName(tour, base)) return base;
  let n = 2;
  while (findSpotByName(tour, `${base} ${n}`)) n += 1;
  return `${base} ${n}`;
}

/* ───────────────────────── 투어 만들기 · 고치기 · 지우기 ───────────────────────── */

export function createTour(
  tours: Tour[],
  input?: { name?: string; now?: Date; id?: string },
): { list: Tour[]; tour: Tour } {
  const now = input?.now ?? new Date();
  const iso = now.toISOString();
  const tour: Tour = {
    id: input?.id ?? makeTourId(now),
    name: (input?.name ?? '').trim() || formatTourName(now),
    createdAt: iso,
    updatedAt: iso,
    spots: [],
  };
  const list = [tour, ...tours].slice(0, TOUR_MAX_TOURS);
  return { list, tour };
}

export function updateTour(
  tours: Tour[],
  id: string,
  patch: { name?: string },
  now: Date = new Date(),
): { list: Tour[]; tour: Tour | null } {
  let changed: Tour | null = null;
  const list = tours.map((t) => {
    if (t.id !== id) return t;
    const name = patch.name !== undefined ? patch.name.trim() || t.name : t.name;
    changed = { ...t, name, updatedAt: now.toISOString() };
    return changed;
  });
  return { list: changed ? list : tours, tour: changed };
}

export function removeTour(tours: Tour[], id: string): { list: Tour[]; removed: Tour | null } {
  const removed = tours.find((t) => t.id === id) ?? null;
  if (!removed) return { list: tours, removed: null };
  return { list: tours.filter((t) => t.id !== id), removed };
}

export type AddSpotInput = {
  name?: string;
  floor?: TourFloor;
  photoUri: string;
  photoType?: TourPhotoType;
  width?: number;
  height?: number;
  now?: Date;
  id?: string;
  /** 지점 촬영 위치 (AR 월드 m) */
  wx?: number;
  wy?: number;
  wz?: number;
  /** 공유용 축소본 주소 */
  shareUri?: string;
};

export function addSpot(
  tours: Tour[],
  tourId: string,
  input: AddSpotInput,
): { list: Tour[]; tour: Tour | null; spot: TourSpot | null; full: boolean } {
  const target = tours.find((t) => t.id === tourId);
  if (!target) return { list: tours, tour: null, spot: null, full: false };
  if (target.spots.length >= TOUR_MAX_SPOTS) return { list: tours, tour: target, spot: null, full: true };
  const now = input.now ?? new Date();
  const iso = now.toISOString();
  const name = uniqueSpotName(target, input.name ?? suggestSpotName(target));
  const order = target.spots.reduce((m, s) => Math.max(m, s.order), -1) + 1;
  const spot: TourSpot = {
    id: input.id ?? makeSpotId(now),
    name,
    floor: input.floor ?? '',
    photoUri: input.photoUri,
    photoType: input.photoType ?? classifyPhotoAspect(input.width, input.height),
    links: [],
    createdAt: iso,
    order,
  };
  if (typeof input.width === 'number' && Number.isFinite(input.width)) spot.width = input.width;
  if (typeof input.height === 'number' && Number.isFinite(input.height)) spot.height = input.height;
  if (typeof input.wx === 'number' && Number.isFinite(input.wx)) spot.wx = input.wx;
  if (typeof input.wy === 'number' && Number.isFinite(input.wy)) spot.wy = input.wy;
  if (typeof input.wz === 'number' && Number.isFinite(input.wz)) spot.wz = input.wz;
  if (typeof input.shareUri === 'string' && input.shareUri) spot.shareUri = input.shareUri;
  const nextTour: Tour = { ...target, spots: [...target.spots, spot], updatedAt: iso };
  const list = tours.map((t) => (t.id === tourId ? nextTour : t));
  return { list, tour: nextTour, spot, full: false };
}

export type SpotPatch = {
  name?: string;
  floor?: TourFloor;
  photoUri?: string;
  photoType?: TourPhotoType;
  width?: number;
  height?: number;
  wx?: number;
  wy?: number;
  wz?: number;
  shareUri?: string;
};

export function updateSpot(
  tours: Tour[],
  tourId: string,
  spotId: string,
  patch: SpotPatch,
  now: Date = new Date(),
): { list: Tour[]; tour: Tour | null; spot: TourSpot | null } {
  const target = tours.find((t) => t.id === tourId);
  if (!target) return { list: tours, tour: null, spot: null };
  const cur = target.spots.find((s) => s.id === spotId);
  if (!cur) return { list: tours, tour: target, spot: null };
  const iso = now.toISOString();
  const nextName = patch.name !== undefined ? uniqueSpotName({ ...target, spots: target.spots.filter((s) => s.id !== spotId) }, patch.name) : cur.name;
  const next: TourSpot = { ...cur, name: nextName };
  if (patch.floor !== undefined) next.floor = patch.floor;
  if (patch.photoUri !== undefined) next.photoUri = patch.photoUri;
  if (patch.photoType !== undefined) next.photoType = patch.photoType;
  if (patch.width !== undefined) next.width = patch.width;
  if (patch.height !== undefined) next.height = patch.height;
  if (patch.wx !== undefined && Number.isFinite(patch.wx)) next.wx = patch.wx;
  if (patch.wy !== undefined && Number.isFinite(patch.wy)) next.wy = patch.wy;
  if (patch.wz !== undefined && Number.isFinite(patch.wz)) next.wz = patch.wz;
  if (patch.shareUri !== undefined) next.shareUri = patch.shareUri;
  const nextTour: Tour = {
    ...target,
    spots: target.spots.map((s) => (s.id === spotId ? next : s)),
    updatedAt: iso,
  };
  return { list: tours.map((t) => (t.id === tourId ? nextTour : t)), tour: nextTour, spot: next };
}

/** 지점을 지우고, 그 지점으로 가던 화살표도 함께 정리한다 */
export function removeSpot(
  tours: Tour[],
  tourId: string,
  spotId: string,
  now: Date = new Date(),
): { list: Tour[]; tour: Tour | null; removed: TourSpot | null } {
  const target = tours.find((t) => t.id === tourId);
  if (!target) return { list: tours, tour: null, removed: null };
  const removed = target.spots.find((s) => s.id === spotId) ?? null;
  if (!removed) return { list: tours, tour: target, removed: null };
  const spots = target.spots
    .filter((s) => s.id !== spotId)
    .map((s) => (s.links.some((l) => l.toSpotId === spotId) ? { ...s, links: s.links.filter((l) => l.toSpotId !== spotId) } : s));
  const nextTour: Tour = { ...target, spots, updatedAt: now.toISOString() };
  return { list: tours.map((t) => (t.id === tourId ? nextTour : t)), tour: nextTour, removed };
}

export type AddLinkInput = {
  toSpotId: string;
  label?: string;
  yawDeg: number;
  /** 계단 화살표 종류 — 없으면 평지 걷기 */
  kind?: TourLinkKind;
  /** 반대 방향(180° 뒤)에도 화살표를 자동으로 놓는다 */
  bidirectional?: boolean;
  now?: Date;
  id?: string;
};

/**
 * 지금 보고 있는 방향(yawDeg)에 다음 지점으로 가는 화살표를 놓는다.
 *  · 같은 지점으로 가는 화살표가 이미 있으면 그 방향만 바꾼다 (한 지점에 화살표 하나)
 *  · bidirectional 이면 반대쪽 지점에도 되돌아오는 화살표를 함께 놓는다
 */
export function addLink(
  tours: Tour[],
  tourId: string,
  fromSpotId: string,
  input: AddLinkInput,
): { list: Tour[]; tour: Tour | null; added: boolean } {
  const target = tours.find((t) => t.id === tourId);
  if (!target) return { list: tours, tour: null, added: false };
  const from = target.spots.find((s) => s.id === fromSpotId);
  const to = target.spots.find((s) => s.id === input.toSpotId);
  if (!from || !to || from.id === to.id) return { list: tours, tour: target, added: false };

  const now = input.now ?? new Date();
  const iso = now.toISOString();
  const yaw = normalizeYaw(input.yawDeg);
  const label = (input.label ?? '').trim() || to.name;

  const putLink = (spot: TourSpot, link: TourLink): TourSpot => {
    const exists = spot.links.some((l) => l.toSpotId === link.toSpotId);
    const links = exists
      ? spot.links.map((l) => {
          if (l.toSpotId !== link.toSpotId) return l;
          const next: TourLink = { ...l, yawDeg: link.yawDeg, label: link.label };
          if (link.kind && link.kind !== 'walk') next.kind = link.kind;
          else delete next.kind;
          return next;
        })
      : [...spot.links, link];
    return { ...spot, links };
  };

  const forward: TourLink = { id: input.id ?? makeLinkId(now), toSpotId: to.id, label, yawDeg: yaw };
  if (input.kind && input.kind !== 'walk') forward.kind = input.kind;
  let spots = target.spots.map((s) => (s.id === from.id ? putLink(s, forward) : s));

  if (input.bidirectional) {
    const backYaw = normalizeYaw(yaw + 180);
    const back: TourLink = { id: makeLinkId(now), toSpotId: from.id, label: from.name, yawDeg: backYaw };
    if (forward.kind === 'stairs_up') back.kind = 'stairs_down';
    else if (forward.kind === 'stairs_down') back.kind = 'stairs_up';
    spots = spots.map((s) => (s.id === to.id ? putLink(s, back) : s));
  }

  const nextTour: Tour = { ...target, spots, updatedAt: iso };
  return { list: tours.map((t) => (t.id === tourId ? nextTour : t)), tour: nextTour, added: true };
}

export function removeLink(
  tours: Tour[],
  tourId: string,
  spotId: string,
  linkId: string,
  now: Date = new Date(),
): { list: Tour[]; tour: Tour | null; removed: boolean } {
  const target = tours.find((t) => t.id === tourId);
  if (!target) return { list: tours, tour: null, removed: false };
  const spot = target.spots.find((s) => s.id === spotId);
  if (!spot || !spot.links.some((l) => l.id === linkId)) return { list: tours, tour: target, removed: false };
  const spots = target.spots.map((s) => (s.id === spotId ? { ...s, links: s.links.filter((l) => l.id !== linkId) } : s));
  const nextTour: Tour = { ...target, spots, updatedAt: now.toISOString() };
  return { list: tours.map((t) => (t.id === tourId ? nextTour : t)), tour: nextTour, removed: true };
}

/* ───────────────────────── 저장 · 불러오기 ───────────────────────── */

export function serializeTours(tours: Tour[]): string {
  return JSON.stringify({ version: TOUR_STORE_VERSION, tours });
}

function cleanText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  return v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);
}

function parseFloor(v: unknown): TourFloor {
  return typeof v === 'string' && (TOUR_FLOORS as readonly string[]).includes(v) ? (v as TourFloor) : '';
}

function parsePhotoType(v: unknown): TourPhotoType {
  return typeof v === 'string' && (TOUR_PHOTO_TYPES as readonly string[]).includes(v) ? (v as TourPhotoType) : 'photo';
}

function parseLinkKind(v: unknown): TourLinkKind | undefined {
  return typeof v === 'string' && (TOUR_LINK_KINDS as readonly string[]).includes(v) && v !== 'walk'
    ? (v as TourLinkKind)
    : undefined;
}

function parseLink(raw: unknown): TourLink | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== 'string' || typeof o.toSpotId !== 'string') return null;
  const link: TourLink = {
    id: o.id,
    toSpotId: o.toSpotId,
    label: cleanText(o.label, 24),
    yawDeg: normalizeYaw(typeof o.yawDeg === 'number' ? o.yawDeg : 0),
  };
  const kind = parseLinkKind(o.kind);
  if (kind) link.kind = kind;
  return link;
}

function parseGapKind(v: unknown): TourGapKind {
  return typeof v === 'string' && (TOUR_GAP_KINDS as readonly string[]).includes(v) ? (v as TourGapKind) : 'path_gap';
}

function parseGap(raw: unknown, spotIds: Set<string>): TourGap | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const id = cleanText(o.id, 80);
  if (!id) return null;
  const gap: TourGap = {
    id,
    kind: parseGapKind(o.kind),
    title: cleanText(o.title, 40) || '안 찍힌 곳',
    hint: cleanText(o.hint, 120) || '이 구간은 아직 안 찍혔어요 — 여기를 한 번 더 찍어 주세요',
  };
  const floor = parseFloor(o.floor);
  if (floor) gap.floor = floor;
  if (typeof o.nearSpotId === 'string' && spotIds.has(o.nearSpotId)) gap.nearSpotId = o.nearSpotId;
  if (typeof o.yawDeg === 'number' && Number.isFinite(o.yawDeg)) gap.yawDeg = normalizeYaw(o.yawDeg);
  return gap;
}

function parseSpot(raw: unknown, index: number): TourSpot | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== 'string' || typeof o.photoUri !== 'string' || !o.photoUri) return null;
  const links: TourLink[] = [];
  if (Array.isArray(o.links)) {
    for (const l of o.links) {
      const link = parseLink(l);
      if (link) links.push(link);
    }
  }
  const spot: TourSpot = {
    id: o.id,
    name: cleanText(o.name, 24) || `지점 ${index + 1}`,
    floor: parseFloor(o.floor),
    photoUri: o.photoUri,
    photoType: parsePhotoType(o.photoType),
    links,
    createdAt: typeof o.createdAt === 'string' && !Number.isNaN(new Date(o.createdAt).getTime()) ? o.createdAt : new Date(0).toISOString(),
    order: typeof o.order === 'number' && Number.isFinite(o.order) ? o.order : index,
  };
  if (typeof o.width === 'number' && Number.isFinite(o.width) && o.width > 0) spot.width = o.width;
  if (typeof o.height === 'number' && Number.isFinite(o.height) && o.height > 0) spot.height = o.height;
  if (typeof o.wx === 'number' && Number.isFinite(o.wx)) spot.wx = o.wx;
  if (typeof o.wy === 'number' && Number.isFinite(o.wy)) spot.wy = o.wy;
  if (typeof o.wz === 'number' && Number.isFinite(o.wz)) spot.wz = o.wz;
  if (typeof o.shareUri === 'string' && o.shareUri) spot.shareUri = o.shareUri;
  return spot;
}

export function parseTour(raw: unknown, index: number = 0): Tour | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id) return null;
  const spots: TourSpot[] = [];
  if (Array.isArray(o.spots)) {
    for (const s of o.spots) {
      if (spots.length >= TOUR_MAX_SPOTS) break;
      const spot = parseSpot(s, spots.length);
      if (spot) spots.push(spot);
    }
  }
  // 없는 지점으로 가는 화살표는 버린다
  const ids = new Set(spots.map((s) => s.id));
  for (const s of spots) s.links = s.links.filter((l) => ids.has(l.toSpotId) && l.toSpotId !== s.id);

  const createdAt = typeof o.createdAt === 'string' && !Number.isNaN(new Date(o.createdAt).getTime()) ? o.createdAt : new Date().toISOString();
  const tour: Tour = {
    id: o.id,
    name: cleanText(o.name, 40) || `현장 투어 ${index + 1}`,
    createdAt,
    updatedAt: typeof o.updatedAt === 'string' && !Number.isNaN(new Date(o.updatedAt).getTime()) ? o.updatedAt : createdAt,
    spots,
  };
  if (Array.isArray(o.gaps)) {
    const gaps: TourGap[] = [];
    const seenGap = new Set<string>();
    for (const g of o.gaps) {
      if (gaps.length >= TOUR_MAX_GAPS) break;
      const gap = parseGap(g, ids);
      if (!gap || seenGap.has(gap.id)) continue;
      seenGap.add(gap.id);
      gaps.push(gap);
    }
    if (gaps.length > 0) tour.gaps = gaps;
  }
  if (Array.isArray(o.ignoredGaps)) {
    const ignored: string[] = [];
    const seenIgn = new Set<string>();
    for (const v of o.ignoredGaps) {
      if (ignored.length >= TOUR_MAX_IGNORED_GAPS) break;
      if (typeof v !== 'string') continue;
      const id = cleanText(v, 80);
      if (!id || seenIgn.has(id)) continue;
      seenIgn.add(id);
      ignored.push(id);
    }
    if (ignored.length > 0) tour.ignoredGaps = ignored;
  }
  return tour;
}

/* ───────────────────────── 안 찍힌 곳 (빈 구간) ───────────────────────── */

/** 아직 닫지 않은 빈 구간 — 뷰어·상세에서 이 목록을 안내한다 */
export function activeTourGaps(tour: Tour): TourGap[] {
  const ignored = new Set(tour.ignoredGaps ?? []);
  return (tour.gaps ?? []).filter((g) => !ignored.has(g.id));
}

/** 빈 구간을 「여기는 안 찍어요」로 닫는다 — 같은 id 는 한 번만 쌓인다 (다시 열어도 유지) */
export function ignoreTourGap(
  tours: Tour[],
  tourId: string,
  gapId: string,
  now: Date = new Date(),
): { list: Tour[]; tour: Tour | null } {
  const target = tours.find((t) => t.id === tourId);
  const id = typeof gapId === 'string' ? gapId.trim() : '';
  if (!target || !id) return { list: tours, tour: target ?? null };
  const cur = target.ignoredGaps ?? [];
  const nextIgnored = cur.includes(id) ? cur : [...cur, id].slice(-TOUR_MAX_IGNORED_GAPS);
  const nextTour: Tour = { ...target, ignoredGaps: nextIgnored, updatedAt: now.toISOString() };
  return { list: tours.map((t) => (t.id === tourId ? nextTour : t)), tour: nextTour };
}

/** 자동 로드뷰가 찾은 빈 구간 목록을 투어에 붙인다 */
export function setTourGaps(
  tours: Tour[],
  tourId: string,
  gaps: TourGap[],
  now: Date = new Date(),
): { list: Tour[]; tour: Tour | null } {
  const target = tours.find((t) => t.id === tourId);
  if (!target) return { list: tours, tour: null };
  const spotIds = new Set(target.spots.map((s) => s.id));
  const clean: TourGap[] = [];
  const seen = new Set<string>();
  for (const g of Array.isArray(gaps) ? gaps : []) {
    if (clean.length >= TOUR_MAX_GAPS) break;
    const id = cleanText(g?.id, 80);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const gap: TourGap = {
      id,
      kind: parseGapKind(g.kind),
      title: cleanText(g.title, 40) || '안 찍힌 곳',
      hint: cleanText(g.hint, 120) || '이 구간은 아직 안 찍혔어요 — 여기를 한 번 더 찍어 주세요',
    };
    const floor = parseFloor(g.floor);
    if (floor) gap.floor = floor;
    if (typeof g.nearSpotId === 'string' && spotIds.has(g.nearSpotId)) gap.nearSpotId = g.nearSpotId;
    if (typeof g.yawDeg === 'number' && Number.isFinite(g.yawDeg)) gap.yawDeg = normalizeYaw(g.yawDeg);
    clean.push(gap);
  }
  const nextTour: Tour = { ...target, updatedAt: now.toISOString() };
  if (clean.length > 0) nextTour.gaps = clean;
  else delete nextTour.gaps;
  return { list: tours.map((t) => (t.id === tourId ? nextTour : t)), tour: nextTour };
}

/** 저장 문자열을 투어 목록으로. 깨진 값·모르는 버전이면 빈 목록 */
export function deserializeTours(raw: string | null | undefined): Tour[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
    const obj = parsed as Record<string, unknown>;
    if (obj.version !== TOUR_STORE_VERSION) return [];
    if (!Array.isArray(obj.tours)) return [];
    const out: Tour[] = [];
    const seen = new Set<string>();
    for (const item of obj.tours) {
      if (out.length >= TOUR_MAX_TOURS) break;
      const tour = parseTour(item, out.length);
      if (!tour || seen.has(tour.id)) continue;
      seen.add(tour.id);
      out.push(tour);
    }
    return out;
  } catch {
    return [];
  }
}
