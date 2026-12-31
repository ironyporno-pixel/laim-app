/**
 * modules/laim-walk — 라임 걷기 스캔 자동 캡처 · AR 두 점 측정 (로컬 Expo 모듈) JS 진입점
 *
 * ⚠️ 이 네이티브 모듈은 빌드 21+ 바이너리에만 들어 있다. 그 이전 빌드(빌드 20 등)에서
 *    OTA 로 이 코드가 내려가도 크래시하지 않도록 requireOptionalNativeModule 로 안전하게 확인한다.
 *    (모듈이 없으면 isWalkNativeAvailable() === false → 화면에서 "새 빌드에서 사용할 수 있어요" 안내)
 *
 * 빌드 22: 초광각(0.5×)·수동 줌 — `getWalkCameraCapabilities()`, props `lens`/`zoom`, event `onLens`.
 *   같은 바이너리(빌드 21)에는 이 prop/이벤트가 없으므로, 값은 무시되고 onLens 이벤트도 오지 않는다(크래시 없음).
 *
 * 빌드 23: 문서 스캔 글자 인식(OCR) — `isDocumentOcrAvailable()`, `recognizeDocumentPages(uris, languages?)`.
 *   스캔 카메라(VisionKit VNDocumentCameraViewController)는 expo-camera 의 CameraView.scanDocumentAsync 가 맡는다.
 *   빌드 23 이전 바이너리에서는 `{ ok:false, reason:'unsupported' }` 를 돌려준다(크래시 없음).
 *
 * 빌드 25: 앱 안 AR Quick Look (온디바이스 3D 스캔 M1) — `isQuickLookAvailable()`, `presentQuickLook(url)`.
 *   RoomPlan USDZ(로컬 file://…/laim-scans/<id>.usdz)를 앱 안에서 Quick Look(AR)으로 띄운다.
 *   빌드 25 이전 바이너리에서는 `{ ok:false, reason:'unsupported' }` 를 돌려준다(크래시 없음).
 */
import { requireOptionalNativeModule, requireNativeViewManager } from 'expo-modules-core';
import type React from 'react';
import { Platform } from 'react-native';

const Native: any = Platform.OS === 'web' ? null : requireOptionalNativeModule('LaimWalk');

export type WalkCaptureMode = 'ar' | 'camera' | 'mixed';

/** 후면 카메라 렌즈 id (빌드 22) */
export type WalkLensId = 'ultraWide' | 'wide' | 'telephoto';

/** 지금 카메라를 돌리는 엔진 — ar(ARKit 추적) · camera(AVCaptureSession) · starting(전환 중) · idle */
export type WalkEngineName = 'ar' | 'camera' | 'starting' | 'idle';

export interface WalkLensCapability {
  id: WalkLensId;
  /** 칩에 쓰는 짧은 표기 — '0.5×' · '1×' · '2×' … */
  chipLabel: string;
  /** wide(1×) 기준 광학 배율 — 0.5 · 1 · 2/3/5 */
  opticalFactor: number;
  /** 이 렌즈의 상대 배율(videoZoomFactor) 최소 — 보통 1.0 */
  minZoom: number;
  /** 이 렌즈의 상대 배율 최대 — 5.0 이하, 실제 배율(광학 × 상대)도 5.0 이하 */
  maxZoom: number;
  /** 이 렌즈 포맷의 기본 화각(도) — 서버에서 초점거리 환산용 (빌드 22) */
  fovDegrees?: number;
  /** 이 렌즈를 AR 추적과 함께 쓸 수 있는지 */
  arCapable: boolean;
}

export interface WalkCameraCapabilities {
  arSupported: boolean;
  arUltraWideSupported: boolean;
  /** LiDAR 메시(ARMeshAnchor) 저장을 쓸 수 있는 기기인지 (아이폰 프로 LiDAR) */
  lidarMeshSupported: boolean;
  maxEffectiveZoom: number;
  /** 이 기기에 있는 후면 렌즈만 (없는 렌즈는 빠진다) — ultraWide · wide · telephoto 순서 */
  lenses: WalkLensCapability[];
}

export interface WalkLensEvent {
  lens: WalkLensId;
  /** 선택한 렌즈 기준 상대 배율 (1.0 = 렌즈 기본 화각) */
  zoom: number;
  /** 화면에 보여 줄 실제 배율 (wide 기준) — 0.5× · 1.0× · 1.5× … */
  effectiveZoom: number;
  engine: WalkEngineName;
  arRunning: boolean;
  /** AR 추적을 멈추고 카메라(초광각·망원·줌)로 프레임만 모으는 중인지 */
  arPaused: boolean;
  lenses: WalkLensCapability[];
}

export interface WalkStatusEvent {
  state: 'running' | 'fallback' | 'denied' | 'failed' | 'stopped' | string;
  mode?: WalkCaptureMode;
  message?: string;
  lens?: WalkLensId;
  zoom?: number;
}

/**
 * 360° 가이드 이벤트 (빌드 23 · `onGuide`, 10Hz) — 노란 야간 투시 오버레이·방향 안내용.
 *
 *  · yaw: 스캔 시작 때 보던 방향을 0° 로 한 시계방향(오른쪽) 회전각 (0~360)
 *  · 섹터 12개(30°씩) · 섹터마다 minFrames(2)장 이상이면 채움 — filled/total 은 지금 위치 칸 기준
 *  · delta: 다음에 채울 섹터까지의 회전각 (오른쪽 +, 왼쪽 −, 도). 0 이면 hold_still
 *  · cellComplete 면 delta 대신 moveDeg(옆 칸 방향) 가 온다
 */
export interface WalkGuideEvent {
  state: 'guide' | string;
  /** AR 추적이 돌고 있어 커버리지 안내가 유효한지 (카메라 폴백이면 false) */
  ar: boolean;
  /** 빌드 27+ · AR 추적 없이 CoreMotion 자이로로 방향(360° 회전) 가이드를 보내는 초광각·줌 카메라 모드인지 */
  motion?: boolean;
  /** 빌드 27+ · 초광각·줌 모드에서 노란 막이 화면 가로에 매핑할 시야각(도) — 없으면 1× 기준 64° */
  hfov?: number;
  /** turn_right · turn_left · hold_still · move_door · move_next · move_stairs · slow_down · limited · motion_limited · ok */
  hint: string;
  yaw: number;
  delta: number;
  turnDeg: number;
  /** 다음에 채울 섹터 index (-1 이면 없음) */
  targetSector: number;
  targetYaw: number;
  /** 링 위 화살표가 가리킬 각도 (오른쪽 +) — 회전 중이면 delta, 칸을 다 채웠으면 moveDeg */
  arrowDeg: number;
  hasArrow: boolean;
  /** 지금 위치 칸의 12방향 섹터별 프레임 수 */
  sectors: number[];
  minFrames: number;
  filled: number;
  total: number;
  cellComplete: boolean;
  cellsVisited: number;
  cellsComplete: number;
  /** 지금까지 찾은 문(ARPlaneAnchor .door) 수 */
  doors: number;
  /** 스캔 시작 높이 기준 층 (1.5m 마다) */
  level: number;
  /** 다 찍은 칸에서 이동할 옆 칸 방향 (오른쪽 +, 도) */
  moveDeg?: number;
  /** 빌드 26+ · 지금 카메라 위아래 기울기 (도, + 위) — 아직 없으면 undefined */
  pitch?: number;
  /** 빌드 26+ · LiDAR 표면 판정 — 아직 못 찍은 디테일 지점 수 (없으면 undefined = pose 판정) */
  detailPending?: number;
  /** 빌드 26+ · 가장 가까운 디테일 지점까지 회전각 (오른쪽 +, 도) */
  detailYaw?: number;
  /** 빌드 26+ · 그 지점을 보려면 들어야 하는 위아래 기울기 (도, + 위) */
  detailPitch?: number;
  /** 빌드 26+ · 감지된 계단 구역 수 */
  stairs?: number;
  /** 빌드 33 · 표면 기준 커버리지 — 벽·천장·바닥·계단 조각이 화각·입사각·거리 안에 들어왔을 때만 "찍힘" */
  surfaceMode?: boolean;
  /** 찍을 대상 표면 조각 수 (전체) */
  surfaceTotal?: number;
  /** 기준을 채운 조각 수 */
  surfaceCovered?: number;
  /** 아직 못 찍은 조각 수 */
  surfacePending?: number;
  /** 가장 가까운 '안 본 조각'까지 회전각 (오른쪽 +, 도) — 닿는 곳이 없으면 없음 */
  surfaceYaw?: number;
  /** 그 조각을 보려면 들어야 하는 위아래 기울기 (도, + 위) */
  surfacePitch?: number;
  /** 그 조각까지 거리 (m) */
  surfaceDist?: number;
}

export interface WalkCoverageSummary {
  cellsVisited: number;
  cellsComplete: number;
  sectorsFilled: number;
  sectorsTotal: number;
  /** 빌드 33 · 표면 기준 커버리지 — 찍을 대상 표면 조각 수 · 기준을 채운 조각 수 (LiDAR 메시가 있을 때만) */
  surfaceTotal?: number;
  surfaceCovered?: number;
}

export interface WalkProgressEvent {
  state: 'started' | 'progress' | 'frame' | 'full' | string;
  count: number;
  maxFrames: number;
  distance: number;
  elapsed: number;
  speed: number;
  hint: string;
  tracking: string;
  mode: WalkCaptureMode;
  lens?: WalkLensId;
  zoom?: number;
  effectiveZoom?: number;
  arPaused?: boolean;
  /** 빌드 23: 지금 커버리지 스냅샷 (AR 모드일 때) */
  coverage?: WalkGuideEvent;
}

export interface WalkStartResult {
  ok: boolean;
  reason?: string;
  dir?: string;
  framesDir?: string;
  mode?: WalkCaptureMode;
  lens?: WalkLensId;
  zoom?: number;
  maxFrames?: number;
}

export interface WalkStopResult {
  ok: boolean;
  dir: string;
  count: number;
  frames: string[];
  path: string;
  worldMap: boolean;
  mode: WalkCaptureMode;
  distance: number;
  elapsed: number;
  /** 마지막으로 쓰던 렌즈·배율 (프레임별 값은 path.json poses 에 있음) */
  lens?: WalkLensId;
  zoom?: number;
  /** ARKit 자세(pose)와 함께 모은 프레임 수 / 카메라 단독(cameraOnly) 프레임 수 */
  arFrames?: number;
  cameraFrames?: number;
  /** 스캔이 끝날 때 AR 추적이 렌즈·줌 때문에 멈춰 있었는지 */
  arPaused?: boolean;
  /** LiDAR 메시(mesh.json)를 저장했는지 */
  mesh?: boolean;
  meshFile?: string;
  /** AR 평면(ARPlaneAnchor → planes.json: 벽·바닥·천장·문·창 분류)을 저장했는지 (빌드 22) */
  planes?: boolean;
  planesFile?: string;
  planeCount?: number;
  /** 평면 분류별 개수 — { wall: 3, floor: 1, door: 1, unknown: 2 } */
  planeClasses?: Record<string, number>;
  /** 빌드 23: 360° 가이드 커버리지 요약 */
  coverage?: WalkCoverageSummary;
}

/** 손전등(후면 카메라 토치) 결과 (빌드 22) */
export interface WalkTorchResult {
  ok: boolean;
  on: boolean;
  /** 이 기기에 손전등(후면 카메라 토치)이 있는지 */
  available: boolean;
  /** no_torch · unavailable · lock_failed · unsupported(빌드 22 이전 바이너리) */
  reason?: string;
}

export interface MeasurePointResult {
  hit: boolean;
  reason?: string;
  count: number;
  point?: { x: number; y: number; z: number };
  points?: { x: number; y: number; z: number }[];
  distance?: number;
}

/** 문서 스캔 OCR — 글줄 하나 (빌드 23) */
export interface DocOcrLine {
  text: string;
  /** 0~1 신뢰도 */
  confidence: number;
  /** 페이지 기준 상자 — 0~1, 왼쪽 위가 (0,0) */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 문서 스캔 OCR — 페이지 하나 (빌드 23) */
export interface DocOcrPage {
  uri: string;
  ok: boolean;
  text: string;
  lineCount: number;
  lines: DocOcrLine[];
  width: number;
  height: number;
  /** 읽지 못한 이유 (unreadable · vision_failed) */
  error?: string;
}

/** 문서 스캔 OCR 결과 (빌드 23) */
export interface DocOcrResult {
  ok: boolean;
  /** no_pages · unreadable · unsupported(빌드 23 이전 바이너리) · failed */
  reason?: string;
  pages: DocOcrPage[];
  /** 페이지 글을 빈 줄로 이어 붙인 전체 글 */
  text: string;
  durationMs: number;
  /** 이 기기에서 실제로 쓴 인식 언어 (예: ['ko-KR', 'en-US']) */
  languages?: string[];
}

export interface WalkCaptureRef {
  startWalk: (
    maxFrames: number,
    intervalMs: number,
    minMoveMeters: number,
    maxEdge: number,
    quality: number,
  ) => Promise<WalkStartResult>;
  stopWalk: () => Promise<WalkStopResult>;
  measureAtCenter: () => Promise<MeasurePointResult>;
  undoMeasure: () => Promise<{ count: number }>;
  resetMeasure: () => Promise<void>;
}

export type WalkCaptureViewProps = {
  active: boolean;
  mode: 'walk' | 'measure';
  /** 후면 렌즈 선택 — 기본 'wide'(1×). 0.5× 초광각·망원은 카메라 엔진으로 전환된다 */
  lens?: WalkLensId;
  /** 렌즈 기준 상대 배율 — 1.0 = 렌즈 기본 화각 */
  zoom?: number;
  /** LiDAR 메시(ARMeshAnchor)도 저장할지 — LiDAR 지원 기기 + AR 엔진일 때만 */
  mesh?: boolean;
  onStatus?: (event: { nativeEvent: WalkStatusEvent }) => void;
  onWalk?: (event: { nativeEvent: WalkProgressEvent }) => void;
  onLens?: (event: { nativeEvent: WalkLensEvent }) => void;
  /** 360° 가이드 (빌드 23) — 방위·남은 방향·섹터 커버리지 (10Hz) */
  onGuide?: (event: { nativeEvent: WalkGuideEvent }) => void;
  style?: any;
  ref?: React.Ref<WalkCaptureRef>;
};

const EMPTY_CAPABILITIES: WalkCameraCapabilities = {
  arSupported: false,
  arUltraWideSupported: false,
  lidarMeshSupported: false,
  maxEffectiveZoom: 5,
  lenses: [],
};

/** 이 바이너리에 LaimWalk 네이티브 모듈이 들어 있는지 (빌드 21+) */
export function isWalkNativeAvailable(): boolean {
  return Native != null;
}

/** 이 기기에서 ARKit 월드 트래킹을 쓸 수 있는지 (아니면 카메라 단독 캡처로 폴백) */
export function isArWorldTrackingSupported(): boolean {
  try {
    return !!(Native && typeof Native.isSupported === 'function' && Native.isSupported());
  } catch {
    return false;
  }
}

/**
 * 이 기기의 후면 렌즈(0.5×·1×·2×…)와 줌 범위.
 * 빌드 22 이전 바이너리에서는 `getCameraCapabilities` 가 없어 빈 lenses 를 돌려준다 (크래시 없음).
 */
export function getWalkCameraCapabilities(): WalkCameraCapabilities {
  try {
    const raw = Native && typeof Native.getCameraCapabilities === 'function' ? Native.getCameraCapabilities() : null;
    if (raw && Array.isArray(raw.lenses)) {
      const lenses: WalkLensCapability[] = raw.lenses
        .filter((l: any) => l && typeof l.id === 'string')
        .map((l: any) => {
          const optical = Number(l.opticalFactor);
          const minZoom = Number(l.minZoom);
          const maxZoom = Number(l.maxZoom);
          return {
            id: l.id as WalkLensId,
            chipLabel: String(l.chipLabel ?? ''),
            opticalFactor: Number.isFinite(optical) && optical > 0 ? optical : 1,
            minZoom: Number.isFinite(minZoom) && minZoom > 0 ? minZoom : 1,
            maxZoom: Number.isFinite(maxZoom) && maxZoom >= 1 ? maxZoom : 1,
            fovDegrees: Number.isFinite(Number(l.fovDegrees)) && Number(l.fovDegrees) > 0 ? Number(l.fovDegrees) : undefined,
            arCapable: !!l.arCapable,
          };
        });
      return {
        arSupported: !!raw.arSupported,
        arUltraWideSupported: !!raw.arUltraWideSupported,
        lidarMeshSupported: !!raw.lidarMeshSupported,
        maxEffectiveZoom: Number.isFinite(Number(raw.maxEffectiveZoom)) ? Number(raw.maxEffectiveZoom) : 5,
        lenses,
      };
    }
  } catch {
    /* 모듈이 없는 빌드 */
  }
  return EMPTY_CAPABILITIES;
}

let cachedView: React.ComponentType<WalkCaptureViewProps> | null = null;

function toTorchResult(raw: any): WalkTorchResult {
  if (raw && typeof raw === 'object') {
    return {
      ok: !!raw.ok,
      on: !!raw.on,
      available: !!raw.available,
      reason: typeof raw.reason === 'string' ? raw.reason : undefined,
    };
  }
  // 빌드 22 이전 바이너리에는 setTorch 가 없어 조용히 unsupported 를 돌려준다
  return { ok: false, on: false, available: false, reason: 'unsupported' };
}

/** 이 바이너리(LaimWalk 빌드 22+)에 손전등 제어가 들어 있는지 */
export function isWalkTorchAvailable(): boolean {
  try {
    return !!(Native && typeof Native.setTorch === 'function');
  } catch {
    return false;
  }
}

/** 지금 손전등 상태 — { ok, on, available } */
export function getWalkTorchState(): WalkTorchResult {
  try {
    const raw = Native && typeof Native.getTorchState === 'function' ? Native.getTorchState() : null;
    return toTorchResult(raw);
  } catch {
    return { ok: false, on: false, available: false, reason: 'unsupported' };
  }
}

/**
 * 손전등(후면 카메라 LED 토치) 켜기/끄기 — 카메라 세션·AR 세션과 별개로 동작한다.
 * 깜빡임은 화면(JS)에서 이 함수를 일정 간격으로 번갈아 호출해 만든다.
 */
export function setWalkTorch(on: boolean): WalkTorchResult {
  try {
    const raw = Native && typeof Native.setTorch === 'function' ? Native.setTorch(!!on) : null;
    return toTorchResult(raw);
  } catch {
    return { ok: false, on: false, available: false, reason: 'unsupported' };
  }
}

/** 네이티브 뷰 컴포넌트. 모듈이 없는 빌드에서는 null */
export function getWalkCaptureView(): React.ComponentType<WalkCaptureViewProps> | null {
  if (!Native) return null;
  if (!cachedView) {
    try {
      cachedView = requireNativeViewManager('LaimWalk') as React.ComponentType<WalkCaptureViewProps>;
    } catch {
      cachedView = null;
    }
  }
  return cachedView;
}

/* ───────────────────────── 문서 스캔 글자 인식 (OCR · 빌드 23) ───────────────────────── */

/** 문서 스캔 글자 인식 기본 언어 — 한국어 우선, 영어 보조 (번역 없음) */
export const DOC_OCR_LANGUAGES: readonly string[] = ['ko-KR', 'en-US'];

/** 이 바이너리(LaimWalk 빌드 23+)에 문서 OCR 이 들어 있는지 */
export function isDocumentOcrAvailable(): boolean {
  try {
    return !!(Native && typeof Native.recognizeDocument === 'function');
  } catch {
    return false;
  }
}

function emptyOcrResult(reason: string): DocOcrResult {
  return { ok: false, reason, pages: [], text: '', durationMs: 0 };
}

function toOcrLine(raw: any): DocOcrLine {
  const conf = Number(raw?.confidence);
  return {
    text: typeof raw?.text === 'string' ? raw.text : '',
    confidence: Number.isFinite(conf) ? Math.max(0, Math.min(1, conf)) : 0,
    x: Number.isFinite(Number(raw?.x)) ? Number(raw.x) : 0,
    y: Number.isFinite(Number(raw?.y)) ? Number(raw.y) : 0,
    w: Number.isFinite(Number(raw?.w)) ? Number(raw.w) : 0,
    h: Number.isFinite(Number(raw?.h)) ? Number(raw.h) : 0,
  };
}

function toOcrPage(raw: any): DocOcrPage {
  const lines: DocOcrLine[] = Array.isArray(raw?.lines) ? raw.lines.map(toOcrLine) : [];
  const text = typeof raw?.text === 'string' ? raw.text : '';
  const lineCount = Number.isFinite(Number(raw?.lineCount)) && Number(raw.lineCount) > 0
    ? Math.floor(Number(raw.lineCount))
    : lines.length;
  const page: DocOcrPage = {
    uri: typeof raw?.uri === 'string' ? raw.uri : '',
    ok: !!raw?.ok,
    text,
    lineCount,
    lines,
    width: Number.isFinite(Number(raw?.width)) ? Number(raw.width) : 0,
    height: Number.isFinite(Number(raw?.height)) ? Number(raw.height) : 0,
  };
  if (typeof raw?.error === 'string') page.error = raw.error;
  return page;
}

/**
 * 스캔한 페이지 이미지들의 글자를 읽는다 (Vision VNRecognizeTextRequest · 빌드 23+).
 *  · languages 기본값 ['ko-KR','en-US'] — 한국어 우선, 번역은 하지 않는다.
 *  · 빌드 23 이전 바이너리에서는 { ok:false, reason:'unsupported' } 를 돌려준다 (크래시 없음).
 *  · 페이지가 많으면 최대 12쪽까지 읽는다(네이티브 LaimDocumentOCR.maxPages).
 */
export async function recognizeDocumentPages(
  uris: string[],
  languages: readonly string[] = DOC_OCR_LANGUAGES,
): Promise<DocOcrResult> {
  if (!Array.isArray(uris) || uris.length === 0) return emptyOcrResult('no_pages');
  if (!isDocumentOcrAvailable()) return emptyOcrResult('unsupported');
  try {
    const raw = await Native.recognizeDocument([...uris], [...languages]);
    if (!raw || typeof raw !== 'object') return emptyOcrResult('failed');
    const pages: DocOcrPage[] = Array.isArray(raw.pages) ? raw.pages.map(toOcrPage) : [];
    const text =
      typeof raw.text === 'string'
        ? raw.text
        : pages
            .map((p) => p.text)
            .filter(Boolean)
            .join('\n\n');
    const durationMs = Number(raw.durationMs);
    return {
      ok: !!raw.ok,
      reason: typeof raw.reason === 'string' ? raw.reason : undefined,
      pages,
      text,
      durationMs: Number.isFinite(durationMs) ? durationMs : 0,
      languages: Array.isArray(raw.languages) ? raw.languages.map(String) : undefined,
    };
  } catch {
    return emptyOcrResult('failed');
  }
}

/* ───────────────────────── 앱 안 AR Quick Look (빌드 25 · M1) ───────────────────────── */

/**
 * AR Quick Look 결과 — ok:false 사유:
 *  · bad_url · not_usdz · file_missing · unsupported_device · camera_denied · no_presenter
 *  · unsupported — 빌드 25 이전 바이너리(네이티브 함수 없음) · failed — 그 밖의 오류
 */
export interface QuickLookResult {
  ok: boolean;
  reason?: string;
}

/** 이 바이너리(LaimWalk 빌드 25+)에 앱 안 AR Quick Look 이 들어 있는지 */
export function isQuickLookAvailable(): boolean {
  try {
    return !!(Native && typeof Native.presentQuickLook === 'function');
  } catch {
    return false;
  }
}

/**
 * 로컬 USDZ(file://…/laim-scans/<id>.usdz)를 앱 안 AR Quick Look 으로 띄운다 (빌드 25+).
 *  · 실제 바닥에 1:1 크기로 서서 걸어 다니며 안팎을 볼 수 있다.
 *  · 카메라 권한 거부·파일 없음·USDZ 아님·미지원 기기는 ok:false + reason (크래시 없음)
 *    → 호출 쪽(ScanTool)이 설정 안내나 기존 공유 시트 폴백을 띄운다.
 *  · 빌드 25 이전 바이너리에서는 { ok:false, reason:'unsupported' }.
 */
export async function presentQuickLook(url: string): Promise<QuickLookResult> {
  if (!url || typeof url !== 'string') return { ok: false, reason: 'bad_url' };
  if (!isQuickLookAvailable()) return { ok: false, reason: 'unsupported' };
  try {
    const raw = await Native.presentQuickLook(url);
    if (raw && typeof raw === 'object') {
      return { ok: !!raw.ok, reason: typeof raw.reason === 'string' ? raw.reason : undefined };
    }
    return { ok: false, reason: 'failed' };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/* ───────────────────────── 온디바이스 3D (빌드 28 · M3) ───────────────────────── */

/**
 * 온디바이스 3D 결과 — 폰 안에서 LiDAR 메시 + 사진 텍스처로 텍스처 USDZ 를 만든다 (서버 0원).
 *  ok:false 사유:
 *   · bad_dir · no_mesh · mesh_parse_failed · no_frames · no_poses · path_parse_failed
 *   · timeout(시간 상한 초과) · texture_failed · usdz_failed
 *   · unsupported — 빌드 28 이전 바이너리(네이티브 함수 없음) · failed — 그 밖의 오류
 */
export interface BakeWalkScan3DResult {
  ok: boolean;
  reason?: string;
  /** 결과 USDZ (file://…/laim-walk/<id>/lidar3d.usdz) */
  usdz?: string;
  durationMs?: number;
  /** 색·가림 판정에 쓴 프레임 수 */
  frames?: number;
  triangles?: number;
  vertices?: number;
  /** 아틀라스 텍스처 한 변 (px) */
  texture?: number;
  /** 사진 색을 얻은 꼭짓점 비율 (0~1) */
  coverage?: number;
  bytes?: number;
  /** 빌드 29: 실제 사진 패치로 채운 면 수 */
  texturedFaces?: number;
  /** 빌드 29: 아틀라스에서 슬롯이 차지한 비율 (0~1) */
  atlasFill?: number;
  /** 빌드 29: 메시 바운딩 박스 [가로x, 높이y, 깊이z] m */
  sizeM?: [number, number, number];
  /** 빌드 31: 스캔 시작 카메라(첫 프레임) 자세 [px, py, pz, fx, fy, fz] — ARKit 월드 미터 · f = 보는 방향 */
  startPose?: [number, number, number, number, number, number];
}

/** 이 바이너리(LaimWalk 빌드 28+)에 온디바이스 3D 텍스처 베이크가 들어 있는지 */
export function isOnDevice3dAvailable(): boolean {
  try {
    return !!(Native && typeof Native.bakeWalkScan3D === 'function');
  } catch {
    return false;
  }
}

/** 이 기기가 LiDAR 메시 3D 를 만들 수 있는지 (아이폰 프로 LiDAR — supportsSceneReconstruction(.mesh)) */
export function isLidar3dDeviceSupported(): boolean {
  try {
    return !!(Native && typeof Native.isOnDevice3dSupported === 'function' && Native.isOnDevice3dSupported());
  } catch {
    return false;
  }
}

/**
 * 걷기 스캔 폴더(laim-walk/<id> — mesh.json + frames/frame_####.jpg + path.json)로
 * 텍스처 USDZ 를 폰 안에서 만든다 (빌드 28+). 결과는 같은 폴더의 lidar3d.usdz.
 *  · 서버·네트워크 통신 없음 · 과금 없음 · 실패는 ok:false + reason (크래시 없음)
 *  · 빌드 28 이전 바이너리에서는 { ok:false, reason:'unsupported' }.
 */
export async function bakeWalkScan3D(dir: string, maxSeconds?: number): Promise<BakeWalkScan3DResult> {
  if (!dir || typeof dir !== 'string') return { ok: false, reason: 'bad_dir' };
  if (!isOnDevice3dAvailable()) return { ok: false, reason: 'unsupported' };
  try {
    const raw = await Native.bakeWalkScan3D(dir, typeof maxSeconds === 'number' ? maxSeconds : null);
    if (!raw || typeof raw !== 'object') return { ok: false, reason: 'failed' };
    const num = (v: any) => (Number.isFinite(Number(v)) ? Number(v) : undefined);
    return {
      ok: !!raw.ok,
      reason: typeof raw.reason === 'string' ? raw.reason : undefined,
      usdz: typeof raw.usdz === 'string' ? raw.usdz : undefined,
      durationMs: num(raw.durationMs),
      frames: num(raw.frames),
      triangles: num(raw.triangles),
      vertices: num(raw.vertices),
      texture: num(raw.texture),
      coverage: num(raw.coverage),
      bytes: num(raw.bytes),
      texturedFaces: num(raw.texturedFaces),
      atlasFill: num(raw.atlasFill),
      sizeM:
        Array.isArray(raw.sizeM) && raw.sizeM.length === 3 && raw.sizeM.every((v: any) => Number.isFinite(Number(v)))
          ? ([Number(raw.sizeM[0]), Number(raw.sizeM[1]), Number(raw.sizeM[2])] as [number, number, number])
          : undefined,
      startPose:
        Array.isArray(raw.startPose) && raw.startPose.length === 6 && raw.startPose.every((v: any) => Number.isFinite(Number(v)))
          ? ([...raw.startPose.map((v: any) => Number(v))] as [number, number, number, number, number, number])
          : undefined,
    };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/* ───────────────────────── 앱 안 3D 뷰어 (빌드 30) ───────────────────────── */

/**
 * Walk3DViewer — 앱 안 3D 뷰어(SceneKit SCNView · allowsCameraControl) 의 상태 이벤트
 *  · loading → loaded (triangles · sizeM[가로,높이,깊이] m) | error (reason)
 *  · reason: bad_url · not_usdz · file_missing · load_failed · no_geometry
 */
export interface Walk3DViewerStateEvent {
  state: 'loading' | 'loaded' | 'error';
  reason?: string;
  triangles?: number;
  sizeM?: [number, number, number];
  /** 빌드 31: 「천장 숨기기」를 쓸 수 있는지 (천장 삼각형을 가려낸 지오메트리를 만들었으면 true) */
  ceiling?: boolean;
}

/** 빌드 31: 1인칭 로드뷰(기본) | 밖에서 돌려 보기 */
export type Walk3DViewerMode = 'walk' | 'orbit';

export type Walk3DViewerProps = {
  /** 로컬 USDZ file:// 주소 */
  url?: string | null;
  /** 천천히 자동 회전 (기본 false) — 밖에서 보기(orbit)에서만 돈다 */
  autoRotate?: boolean;
  /** 빌드 31: 'walk' 1인칭 로드뷰(기본) | 'orbit' 밖에서 보기. 이전 빌드(30)는 이 prop 을 무시한다 */
  mode?: Walk3DViewerMode;
  /** 빌드 31: 스캔 시작 카메라 자세 "px,py,pz,fx,fy,fz" (ARKit 월드 · 미터). 없으면 모델 가운데에서 시작 */
  startPose?: string | null;
  /** 빌드 31: 누르고 있는 동안 걷기 — "forward" | "back" | null(멈춤) */
  move?: 'forward' | 'back' | null;
  /** 빌드 31: 천장 보이기(true · 기본) / 숨기기(false) */
  showCeiling?: boolean;
  onState?: (event: { nativeEvent: Walk3DViewerStateEvent }) => void;
  style?: any;
};

/** 이 바이너리(LaimWalk 빌드 30+)에 앱 안 3D 뷰어(SceneKit)가 들어 있는지 */
export function is3DViewerAvailable(): boolean {
  try {
    return !!(Native && typeof Native.is3DViewerAvailable === 'function' && Native.is3DViewerAvailable());
  } catch {
    return false;
  }
}

let cached3DView: React.ComponentType<Walk3DViewerProps> | null = null;

/**
 * 앱 안 3D 뷰어 네이티브 뷰 (LaimWalk_Walk3DViewer). 빌드 30 이전 바이너리·웹에서는 null.
 *  · 빌드 31: 기본이 1인칭 로드뷰 — 스캔 시작 자리에 서서 한 손가락 드래그로 둘러보고,
 *    move("forward"/"back")·두 손가락 위/아래로 걷는다. mode "orbit" 이면 밖에서 돌려 본다(SceneKit 카메라 컨트롤).
 *  · 카메라 권한 없이(AR 아님) 로컬 USDZ 를 그대로 연다.
 */
export function get3DViewerView(): React.ComponentType<Walk3DViewerProps> | null {
  if (!Native || !is3DViewerAvailable()) return null;
  if (!cached3DView) {
    try {
      cached3DView = requireNativeViewManager('LaimWalk', 'Walk3DViewer') as React.ComponentType<Walk3DViewerProps>;
    } catch {
      cached3DView = null;
    }
  }
  return cached3DView;
}

/** USDZ 썸네일 결과 — ok:false 사유: bad_url · file_missing · thumbnail_failed · encode_failed · write_failed · unsupported */
export interface UsdzThumbnailResult {
  ok: boolean;
  path?: string;
  reason?: string;
}

/** 이 바이너리(LaimWalk 빌드 30+)에 USDZ 썸네일 만들기(QuickLookThumbnailing)가 들어 있는지 */
export function isUsdzThumbnailAvailable(): boolean {
  try {
    return !!(Native && typeof Native.makeUsdzThumbnail === 'function');
  } catch {
    return false;
  }
}

/**
 * 로컬 USDZ 의 미리보기 썸네일(JPEG)을 outPath 에 만든다 (빌드 30+ · QuickLookThumbnailing).
 *  · 실패해도 크래시 없이 { ok:false, reason } — 저장 목록은 썸네일 없이 아이콘으로 보여 준다.
 *  · 빌드 30 이전 바이너리에서는 { ok:false, reason:'unsupported' }.
 */
export async function makeUsdzThumbnail(url: string, outPath: string, maxEdge: number = 320): Promise<UsdzThumbnailResult> {
  if (!url || typeof url !== 'string' || !outPath) return { ok: false, reason: 'bad_url' };
  if (!isUsdzThumbnailAvailable()) return { ok: false, reason: 'unsupported' };
  try {
    const raw = await Native.makeUsdzThumbnail(url, outPath, maxEdge);
    if (raw && typeof raw === 'object') {
      return {
        ok: !!raw.ok,
        path: typeof raw.path === 'string' ? raw.path : undefined,
        reason: typeof raw.reason === 'string' ? raw.reason : undefined,
      };
    }
    return { ok: false, reason: 'thumbnail_failed' };
  } catch {
    return { ok: false, reason: 'thumbnail_failed' };
  }
}

/* ───────────────────────── 지점 360° 로드뷰 촬영 (빌드 35) ───────────────────────── */

/**
 * 지점 촬영 안내 이벤트 (`onPoint`, 10Hz) — WalkPointCaptureCore.PointGuideEngine 스냅숏.
 *  · state: idle | pitch(기울기 맞추기) | turn(목표 방향) | hold(찍음·잠깐 멈춤) | ring_done | point_done | limited | move
 *  · ring: 0 가운데 · 1 위 · 2 아래 · ringFrames/ringTotal: 지금 링에서 찍은 장 / 10장
 *  · targetDeltaDeg: 다음 프레임 목표까지 남은 방향(오른쪽 +, 도) · pitchDeltaDeg: 목표 기울기까지(+ 위로)
 *  · speed: 지금 도는 속도(도/초) · ready: 기울기 OK · hint: 한 줄 안내(네이티브가 만든 한국어)
 */
export interface PointGuideEvent {
  state: string;
  seq: number;
  ring: number;
  ringLabel: string;
  ringFrames: number;
  ringTotal: number;
  turnDeg: number;
  targetDeltaDeg: number;
  hasTarget: boolean;
  pitchDeg: number;
  pitchTargetDeg: number;
  pitchDeltaDeg: number;
  ready: boolean;
  speed: number;
  tracking: boolean;
  hint: string;
  frames: number;
  pointsDone: number;
  /** 마지막으로 끝낸 지점 중심에서 지금 자리까지 수평 거리(m) */
  distance: number;
  ar: boolean;
}

export interface PointStatusEvent {
  state: 'running' | 'stopped' | 'denied' | 'unsupported' | 'failed' | 'frame' | 'frame_failed' | 'point_done' | string;
  seq?: number;
  index?: number;
  count?: number;
  ring?: number;
  frames?: number;
  points?: number;
  mode?: string;
  message?: string;
}

export interface PointSessionStartResult {
  ok: boolean;
  reason?: string;
  /** 세션 폴더 경로 (file:// 없이 — path.json 은 walkPathJsonUri(dir) 로) */
  dir?: string;
  framesDir?: string;
  mode?: string;
}

export interface PointSessionStopResult {
  ok: boolean;
  dir: string;
  /** path.json 의 file:// 주소 */
  path: string;
  count: number;
  points: number;
}

export interface PointCaptureRef {
  startSession: (maxEdge: number, quality: number) => Promise<PointSessionStartResult>;
  beginPoint: () => Promise<{ ok: boolean; reason?: string; seq?: number }>;
  captureNow: () => Promise<{ ok: boolean; reason?: string; seq?: number; state?: string }>;
  finishPoint: () => Promise<{ ok: boolean; reason?: string; seq?: number }>;
  redoPoint: () => Promise<{ ok: boolean; reason?: string; removed?: number }>;
  stopSession: () => Promise<PointSessionStopResult>;
}

export type PointCaptureViewProps = {
  active: boolean;
  onPoint?: (event: { nativeEvent: PointGuideEvent }) => void;
  onPointStatus?: (event: { nativeEvent: PointStatusEvent }) => void;
  style?: any;
  ref?: React.Ref<PointCaptureRef>;
};

/** 이 바이너리(LaimWalk 빌드 35+)에 지점 360° 촬영·스티칭이 들어 있는지 */
export function isPointCaptureAvailable(): boolean {
  try {
    return !!(Native && typeof Native.stitchRoadviewPanorama === 'function');
  } catch {
    return false;
  }
}

let cachedPointView: React.ComponentType<PointCaptureViewProps> | null = null;

/** 지점 360° 촬영 네이티브 뷰 (LaimWalk_PointCaptureView). 빌드 35 이전 바이너리·웹에서는 null */
export function getPointCaptureView(): React.ComponentType<PointCaptureViewProps> | null {
  if (!Native || !isPointCaptureAvailable()) return null;
  if (!cachedPointView) {
    try {
      cachedPointView = requireNativeViewManager('LaimWalk', 'PointCaptureView') as React.ComponentType<PointCaptureViewProps>;
    } catch {
      cachedPointView = null;
    }
  }
  return cachedPointView;
}

export interface StitchRoadviewSpotResult {
  seq: number;
  ok: boolean;
  reason?: string;
  /** 4096×2048 파노라마 파일(file://…) */
  pano?: string;
  /** 2048×1024 공유용 축소본(file://…) */
  share?: string;
  width?: number;
  height?: number;
  shareWidth?: number;
  shareHeight?: number;
  framesUsed?: number;
  covered?: number;
  ms?: number;
}

export interface StitchRoadviewResult {
  ok: boolean;
  reason?: string;
  spots?: StitchRoadviewSpotResult[];
  durationMs?: number;
}

/**
 * 지점 촬영 폴더(dir = startSession().dir)의 프레임 + path.json 으로 지점마다 equirect 파노라마를 만든다 (빌드 35+).
 *  · jobJson 은 src/domain/roadviewPoint.ts buildPointStitchJob() 결과를 JSON.stringify 한 것
 *  · 실패는 크래시 없이 { ok:false, reason } · 빌드 35 이전 바이너리에서는 reason:'unsupported'
 */
export async function stitchRoadviewPanorama(dir: string, jobJson: string): Promise<StitchRoadviewResult> {
  if (!dir || typeof dir !== 'string' || !jobJson) return { ok: false, reason: 'bad_dir' };
  if (!isPointCaptureAvailable()) return { ok: false, reason: 'unsupported' };
  try {
    const raw = await Native.stitchRoadviewPanorama(dir, jobJson);
    if (!raw || typeof raw !== 'object') return { ok: false, reason: 'failed' };
    const num = (v: any) => (Number.isFinite(Number(v)) ? Number(v) : undefined);
    const spots: StitchRoadviewSpotResult[] = Array.isArray(raw.spots)
      ? raw.spots
          .filter((s: any) => s && typeof s === 'object')
          .map((s: any) => ({
            seq: Number(s.seq) || 0,
            ok: !!s.ok,
            reason: typeof s.reason === 'string' ? s.reason : undefined,
            pano: typeof s.pano === 'string' ? s.pano : undefined,
            share: typeof s.share === 'string' ? s.share : undefined,
            width: num(s.width),
            height: num(s.height),
            shareWidth: num(s.shareWidth),
            shareHeight: num(s.shareHeight),
            framesUsed: num(s.framesUsed),
            covered: num(s.covered),
            ms: num(s.ms),
          }))
      : [];
    return {
      ok: !!raw.ok,
      reason: typeof raw.reason === 'string' ? raw.reason : undefined,
      spots,
      durationMs: num(raw.durationMs),
    };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}
