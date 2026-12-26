/**
 * modules/laim-walk — 라임 걷기 스캔 자동 캡처 · AR 두 점 측정 (로컬 Expo 모듈) JS 진입점
 *
 * ⚠️ 이 네이티브 모듈은 빌드 21+ 바이너리에만 들어 있다. 그 이전 빌드(빌드 20 등)에서
 *    OTA 로 이 코드가 내려가도 크래시하지 않도록 requireOptionalNativeModule 로 안전하게 확인한다.
 *    (모듈이 없으면 isWalkNativeAvailable() === false → 화면에서 "새 빌드에서 사용할 수 있어요" 안내)
 */
import { requireOptionalNativeModule, requireNativeViewManager } from 'expo-modules-core';
import type React from 'react';
import { Platform } from 'react-native';

const Native: any = Platform.OS === 'web' ? null : requireOptionalNativeModule('LaimWalk');

export type WalkCaptureMode = 'ar' | 'camera';

export interface WalkStatusEvent {
  state: 'running' | 'fallback' | 'denied' | 'failed' | 'stopped' | string;
  mode?: WalkCaptureMode;
  message?: string;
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
}

export interface WalkStartResult {
  ok: boolean;
  reason?: string;
  dir?: string;
  framesDir?: string;
  mode?: WalkCaptureMode;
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
  onStatus?: (event: { nativeEvent: WalkStatusEvent }) => void;
  onWalk?: (event: { nativeEvent: WalkProgressEvent }) => void;
  style?: any;
  ref?: React.Ref<WalkCaptureRef>;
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
