/**
 * 「New 3D」 도구 — 순수 함수 (React Native 의존 없음 → node 테스트 tests/new3d.test.mjs)
 *
 *  · 2026-12-31 18:26 대표님: "New 3D 라고 해서 도구 하나 다시 만들고 … 찍는 거하고 이 로드뷰로 만드는 거하고
 *    그 목록하고 그런 걸 다 집어넣어서 하나를 새로 만들자."
 *  · 이 파일은 그 새 도구 화면(components/New3DTool.tsx)이 쓰는 판정·문구만 담는다.
 *    저장소는 기존 것을 그대로 읽고 쓴다 — 새 저장소·새 테이블 없음.
 *      · 투어(360° 로드뷰)  — AsyncStorage `laim:tours:v1` (domain/tourStore.ts · tourStorage.ts)
 *      · 저장된 3D 스캔       — AsyncStorage `laim:lidar3d:saved:v1` (domain/lidar3dSaved.ts)
 *      · 최근 걷기 스캔       — AsyncStorage `laim:walk:last:v1` (domain/walkScan.ts · utils/walkScanStorage.ts)
 *  · 기존 도구(3D 스캔 · 3D 라이다 · 360° 로드뷰)의 화면·입구는 건드리지 않는다. 여기서는 읽기만 한다.
 */
import { formatSaved3dSizeLine, formatSaved3dTriangles, formatSaved3dWhen, type Saved3dScan } from './lidar3dSaved.ts';
import { countLinks, formatTourDate, type Tour } from './tourStore.ts';
import { WALK_MIN_FRAMES, type WalkSavedScan } from './walkScan.ts';

/** 도구 id — toolsCatalog · /tool/[id] 라우트와 같은 값 */
export const NEW_3D_TOOL_ID = 'new-3d';

/** 「만든 것」 목록에 한 번에 보여 주는 최대 개수 (넘으면 오래된 것부터 접는다) */
export const NEW_3D_RECENT_LIMIT = 12;

/* ───────────────────────── 이 기기에서 찍을 수 있는지 ───────────────────────── */

export interface New3dEntryEnv {
  /** 'ios' | 'android' | 'web' */
  platform: string;
  /** LaimWalk 네이티브(걷기 스캔) 사용 가능 여부 */
  walkNative?: boolean;
  /** ARWorldTracking 지원 여부 */
  arSupported?: boolean;
}

export interface New3dEntry {
  /** 「찍기」를 누를 수 있는지 */
  canScan: boolean;
  /** 「360° 로드뷰 만들기」를 누를 수 있는지 (찍을 수 있고 최근 걷기 스캔이 있을 때 화면이 다시 판단한다) */
  canRoadview: boolean;
  /** 찍을 수 없을 때 화면 위에 보여 줄 한 줄 — 찍을 수 있으면 null */
  notice: string | null;
}

/**
 * 「New 3D」의 두 버튼을 이 기기에서 쓸 수 있는지.
 *  · 찍기(걷기 스캔)는 LaimWalk 네이티브 + AR 이 되는 아이폰 앱에서만 열린다.
 *  · 웹·구형 빌드에서도 목록은 그대로 보여 준다(화면을 막지 않고 위에 한 줄만 알린다).
 */
export function new3dEntry(env: New3dEntryEnv): New3dEntry {
  const web = env.platform === 'web';
  if (web) {
    return { canScan: false, canRoadview: false, notice: '찍기는 카메라가 있는 라임 앱에서 열려요.' };
  }
  if (env.walkNative !== true) {
    return { canScan: false, canRoadview: false, notice: '찍기는 라임 앱 새 빌드에서 열려요.' };
  }
  if (env.arSupported === false) {
    return { canScan: false, canRoadview: false, notice: 'AR이 되는 아이폰에서 찍을 수 있어요.' };
  }
  return { canScan: true, canRoadview: true, notice: null };
}

/* ───────────────────────── 최근 걷기 스캔 한 줄 ───────────────────────── */

/** '방금' · '12분 전' · '3시간 전' · '2일 전' */
export function new3dTimeAgo(fromMs: number, now: number = Date.now()): string {
  if (!Number.isFinite(fromMs) || fromMs <= 0) return '';
  const diff = Math.max(0, Number(now) - fromMs);
  const min = Math.floor(diff / 60000);
  if (min < 1) return '방금';
  if (min < 60) return `${min}분 전`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours}시간 전`;
  return `${Math.floor(hours / 24)}일 전`;
}

export interface New3dWalkLine {
  /** 「360° 로드뷰 만들기」를 누를 수 있는지 — 프레임이 충분한 최근 걷기 스캔이 있을 때만 */
  ready: boolean;
  title: string;
  meta: string;
}

/** 「360° 로드뷰 만들기」 버튼 아래 한 줄 — 최근 걷기 스캔이 있으면 그 장수와 언제 찍었는지 */
export function new3dWalkLine(last: WalkSavedScan | null | undefined, now: number = Date.now()): New3dWalkLine {
  const frames = last && last.scan && Array.isArray(last.scan.frames) ? last.scan.frames.length : 0;
  if (!last || frames < WALK_MIN_FRAMES) {
    return { ready: false, title: '최근 걷기 스캔 없음', meta: '먼저 위에서 찍어 주세요' };
  }
  return {
    ready: true,
    title: `최근 걷기 스캔 ${frames}장`,
    meta: new3dTimeAgo(last.savedAt, now) || '방금',
  };
}

/* ───────────────────────── 만든 것 목록 (투어 · 3D 스캔) ───────────────────────── */

export type New3dItemKind = 'tour' | 'scan';

export interface New3dItem {
  /** 목록 key — 'tour:<id>' · 'scan:<id>' */
  key: string;
  kind: New3dItemKind;
  id: string;
  title: string;
  /** 둘째 줄 — 투어는 '지점 5곳 · 화살표 4개 · 12/31 18:12' */
  meta: string;
  /** 정렬용 시각 (ms) */
  timeMs: number;
}

/**
 * 3D 스캔 줄의 둘째 줄 — '12.31 17:40 · 4.2 × 5.6 × 2.7m'
 *  · 목록 한 줄에 들어가야 해서 용량·삼각형 수는 빼고 언제·크기만 (자세한 값은 3D를 열면 보인다)
 */
function scanMeta(scan: Saved3dScan): string {
  const parts: string[] = [];
  const when = formatSaved3dWhen(scan.createdAt);
  if (when) parts.push(when);
  const size = formatSaved3dSizeLine(scan.sizeM);
  if (size) parts.push(size);
  const tri = Number(scan.triangles);
  if (parts.length < 2 && Number.isFinite(tri) && tri > 0) parts.push(`${formatSaved3dTriangles(tri)} 삼각형`);
  return parts.join(' · ');
}

function tourTimeMs(tour: Tour): number {
  const t = Date.parse(tour.updatedAt || tour.createdAt || '');
  return Number.isFinite(t) ? t : 0;
}

/**
 * 「만든 것」 목록 — 360° 로드뷰 투어와 저장된 3D 스캔을 최신순으로 한 목록에 모은다.
 *  · 저장소에서 읽은 목록을 그대로 받아 화면용 한 줄로 바꾸기만 한다(저장·수정 없음).
 *  · id 가 없는 항목은 건너뛰고, limit(기본 12)까지만 돌려준다. limit 0 이하면 전부.
 */
export function new3dRecentItems({
  tours,
  scans,
  limit = NEW_3D_RECENT_LIMIT,
}: {
  tours?: readonly Tour[] | null;
  scans?: readonly Saved3dScan[] | null;
  limit?: number;
}): New3dItem[] {
  const items: New3dItem[] = [];

  for (const tour of tours ?? []) {
    if (!tour || typeof tour.id !== 'string' || !tour.id) continue;
    const spots = Array.isArray(tour.spots) ? tour.spots.length : 0;
    const parts = [`지점 ${spots}곳`];
    if (spots > 0) parts.push(`화살표 ${countLinks(tour)}개`);
    const when = formatTourDate(tour.updatedAt || tour.createdAt);
    if (when) parts.push(when);
    items.push({
      key: `tour:${tour.id}`,
      kind: 'tour',
      id: tour.id,
      title: (tour.name || '').trim() || '360° 로드뷰',
      meta: parts.join(' · '),
      timeMs: tourTimeMs(tour),
    });
  }

  for (const scan of scans ?? []) {
    if (!scan || typeof scan.id !== 'string' || !scan.id) continue;
    items.push({
      key: `scan:${scan.id}`,
      kind: 'scan',
      id: scan.id,
      title: (scan.name || '').trim() || '3D 스캔',
      meta: scanMeta(scan),
      timeMs: Number.isFinite(scan.createdAt) ? scan.createdAt : 0,
    });
  }

  items.sort((a, b) => b.timeMs - a.timeMs || a.title.localeCompare(b.title));
  const max = Math.floor(Number.isFinite(limit) ? limit : NEW_3D_RECENT_LIMIT);
  return max > 0 ? items.slice(0, max) : items;
}

/** 목록 머리말 — '만든 것 3개' · '만든 것이 없어요' */
export function new3dListHeading(count: number): string {
  const n = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
  return n > 0 ? `만든 것 ${n}개` : '만든 것이 없어요';
}

/** 목록이 비었을 때 한 줄 */
export const NEW_3D_EMPTY_TEXT = '위에서 찍으면 여기에 로드뷰와 3D가 쌓여요.';
