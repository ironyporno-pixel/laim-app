/**
 * modules/laim-walk — 라임 걷기 스캔 자동 캡처 · AR 두 점 측정 (로컬 Expo 모듈) JS 진입점
 *
 * ⚠️ 이 네이티브 모듈은 빌드 21+ 바이너리에만 들어 있다. 그 이전 빌드(빌드 20 등)에서
 *    OTA 로 이 코드가 내려가도 크래시하지 않도록 requireOptionalNativeModule 로 안전하게 확인한다.
 *    (모듈이 없으면 isWalkNativeAvailable() === false → 화면에서 "새 빌드에서 사용할 수 있어요" 안내)
 *
 * 빌드 22: 초광각(0.5×)·수동 줌 — `getWalkCameraCapabilities()`, props `lens`/`zoom`, event `onLens`.
 *   같은 바이너리(빌드 21)에는 이 prop/이벤트가 없으므로, 값은 무시되고 onLens 이벤트도 오지 않는다(크래시 없음).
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
}

export interface MeasurePointResult {
  hit: boolean;
  reason?: string;
  count: number;
  point?: { x: number; y: number; z: number };
  points?: { x: number; y: number; z: number }[];
  distance?: number;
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
