/**
 * 360° 로드뷰 투어 「한 바퀴 스윕」 어댑터 — 네이티브 걷기 스캔 캡처 결과 → 이어 붙이기 작업 → 파일 저장
 *
 *  · 걷으며 3D 스캔의 LaimWalk AR 캡처(빌드 23 바이너리에 이미 있음)가 제자리 회전으로 모은
 *    프레임(frames/frame_0001.jpg …) 과 path.json(프레임별 방위 yaw · 초점거리)을 읽는다.
 *  · 순수 계산(방위 펼치기 · 간격 검사 · 파노라마 크기 · HTML 스크립트)은 src/domain/tourSweep.ts 가 맡는다.
 *  · 결과 JPEG 은 WebView(캔버스) 가 data URL 로 돌려주면 → 앱 캐시(laim-tours-sweep/)에 잠깐 저장하고,
 *    tourStorage.addSpotToStore 가 문서 폴더(laim-tours/)로 복사해 보관한다.
 *  · 새 네이티브 모듈 없음 — expo-file-system · react-native-webview(이미 빌드에 있음)만 쓴다.
 */

import { Directory, File, Paths } from 'expo-file-system';
import { SaveFormat, manipulateAsync } from 'expo-image-manipulator';

import {
  SWEEP_JPEG_OUT_QUALITY,
  SWEEP_PX_PER_DEG,
  SWEEP_SRC_PX_PER_DEG_RATIO,
  buildSweepStitchHtml,
  frameUriForPose,
  parseSweepPoses,
  pickFallbackPose,
  planSweepStitch,
  sweepFrameGeometry,
  sweepPlanFailMessage,
  type SweepRawPose,
  type SweepStitchJob,
} from '@/domain/tourSweep';

/** 앱 캐시 안 스윕 결과 임시 보관 폴더 이름 — `${cacheDirectory}laim-tours-sweep/` */
export const SWEEP_FILES_DIR = 'laim-tours-sweep';
/** 이어 붙이기 HTML 에 넣기 전에 프레임을 줄일 가로(px) — 결과 파노라마 1°당 10px 와 같은 밀도 (≈520px/50°) */
export const SWEEP_EMBED_WIDTH = 520;
/** HTML 에 넣는 프레임 JPEG 품질 */
export const SWEEP_EMBED_QUALITY = 0.72;

/**
 * 프레임 파일 → data URL (HTML 에 넣을 작은 JPEG).
 *  · expo-image-manipulator(이미 빌드에 있음)로 가로 SWEEP_EMBED_WIDTH 로 줄여 HTML·WebView 부담을 줄인다
 *  · 줄이기에 실패하면 원본 파일을 그대로 넣는다 (WebView 스크립트가 다시 줄여 그린다)
 */
async function frameDataUri(uri: string): Promise<string | null> {
  try {
    const res = await manipulateAsync(uri, [{ resize: { width: SWEEP_EMBED_WIDTH } }], {
      compress: SWEEP_EMBED_QUALITY,
      format: SaveFormat.JPEG,
      base64: true,
    });
    if (res?.base64) return `data:image/jpeg;base64,${res.base64}`;
  } catch {
    /* 아래 원본으로 되돌린다 */
  }
  try {
    const b64 = await new File(uri).base64();
    if (b64) return `data:image/jpeg;base64,${b64}`;
  } catch {
    /* 읽지 못함 */
  }
  return null;
}

/** 네이티브 stopWalk 결과 중 이 어댑터가 쓰는 부분 (modules/laim-walk WalkStopResult 와 호환) */
export type SweepStopLike = {
  frames: string[];
  path: string;
  mode?: string;
  count?: number;
  arFrames?: number;
};

export type SweepJobReady = {
  ok: true;
  /** WebView 에 그대로 넘길 HTML (프레임 JPEG base64 포함) */
  html: string;
  width: number;
  height: number;
  frameCount: number;
  /** path.json 에서 읽은 AR 프레임 자세 — 이어 붙이기 실패 시 되돌림 한 장 고르기에 쓴다 */
  poses: SweepRawPose[];
};

export type SweepJobFailReason = 'no_path' | 'no_pose' | 'too_few' | 'gap' | 'missing_frame' | 'read_failed';

export type SweepJobFail = {
  ok: false;
  reason: SweepJobFailReason;
  /** 화면에 보여 줄 짧은 안내 */
  message: string;
  frameCount: number;
  /** path.json 에서 읽은 AR 프레임 자세 (되돌림 한 장 고르기에 쓴다) */
  poses: SweepRawPose[];
};

/** path.json 문자열 읽기 — 없거나 못 읽으면 null */
export async function readSweepPathJson(pathUri: string | null | undefined): Promise<string | null> {
  if (!pathUri || typeof pathUri !== 'string' || !pathUri.startsWith('file://')) return null;
  try {
    const file = new File(pathUri);
    if (!file.exists) return null;
    return await file.text();
  } catch {
    return null;
  }
}

/**
 * 네이티브 stop 결과 → 이어 붙이기 HTML.
 *  · 실패하면 이유와 자세 목록을 돌려준다 (부르는 쪽은 한 장 사진으로 되돌린다)
 *  · 원본 프레임은 data URL 로 HTML 안에 넣는다 — WebView 는 로컬 파일을 직접 못 읽는다
 */
export async function prepareSweepJob(
  stop: SweepStopLike,
  opts?: { pxPerDeg?: number; maxEdge?: number },
): Promise<SweepJobReady | SweepJobFail> {
  const poses = parseSweepPoses(await readSweepPathJson(stop?.path));
  if (poses.length === 0) {
    return {
      ok: false,
      reason: 'no_pose',
      message: sweepPlanFailMessage({ reason: 'no_pose', frameCount: 0 }),
      frameCount: 0,
      poses,
    };
  }
  const plan = planSweepStitch(poses, {
    pxPerDeg: opts?.pxPerDeg ?? SWEEP_PX_PER_DEG,
    maxEdge: opts?.maxEdge,
  });
  if (!plan.ok) {
    return {
      ok: false,
      reason: plan.reason,
      message: sweepPlanFailMessage(plan),
      frameCount: plan.frameCount,
      poses,
    };
  }

  const frames: SweepStitchJob['frames'] = [];
  const frameList = Array.isArray(stop.frames) ? stop.frames : [];
  for (const f of plan.frames) {
    const uri = frameUriForPose(frameList, f.index);
    if (!uri) {
      return {
        ok: false,
        reason: 'missing_frame',
        message: '모은 프레임 파일을 찾지 못했어요. 다시 한 번 돌아 주세요.',
        frameCount: frames.length,
        poses,
      };
    }
    const src = await frameDataUri(uri);
    if (!src) {
      return {
        ok: false,
        reason: 'read_failed',
        message: '프레임 파일을 읽지 못했어요. 다시 한 번 돌아 주세요.',
        frameCount: frames.length,
        poses,
      };
    }
    frames.push({
      src,
      yawDeg: f.yawDeg,
      fPx: f.fPx,
      savedW: f.savedW,
      savedH: f.savedH,
      hfovDeg: f.hfovDeg,
    });
  }

  const job: SweepStitchJob = {
    width: plan.width,
    height: plan.height,
    vfovDeg: plan.vfovDeg,
    blendDeg: plan.blendDeg,
    srcPxPerDeg: plan.pxPerDeg * SWEEP_SRC_PX_PER_DEG_RATIO,
    quality: SWEEP_JPEG_OUT_QUALITY,
    frames,
  };
  return {
    ok: true,
    html: buildSweepStitchHtml(job),
    width: plan.width,
    height: plan.height,
    frameCount: frames.length,
    poses,
  };
}

/** WebView 가 돌려준 data URL 에서 base64 부분만 꺼낸다 (JPEG 만) */
export function parseSweepDataUrl(dataUrl: string | null | undefined): string | null {
  if (typeof dataUrl !== 'string') return null;
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  return m ? m[1] : null;
}

/** 이어 붙인 파노라마 JPEG(base64)을 앱 캐시에 잠깐 저장하고 주소를 돌려준다 */
export async function writeSweepPanoFile(base64: string): Promise<string> {
  const dir = new Directory(Paths.cache, SWEEP_FILES_DIR);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const file = new File(dir, `sweep-${Date.now()}.jpg`);
  if (file.exists) file.delete();
  await file.write(base64, { encoding: 'base64' });
  return file.uri;
}

/** 임시 폴더(laim-tours-sweep/)의 지난 스윕 파일 정리 — 문서 폴더(laim-tours/) 복사본은 건드리지 않는다 */
export function cleanupSweepTempFiles(): void {
  try {
    const dir = new Directory(Paths.cache, SWEEP_FILES_DIR);
    if (!dir.exists) return;
    for (const item of dir.list()) {
      try {
        item.delete();
      } catch {
        /* 하나 못 지우면 넘어간다 */
      }
    }
  } catch {
    /* 무시 */
  }
}

/** 캐시에 만든 스윕 결과 파일 하나만 지운다 (문서 폴더 복사본은 남긴다) */
export function deleteSweepTempFile(uri: string | null | undefined): void {
  if (!uri || !uri.includes(`/${SWEEP_FILES_DIR}/`)) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    /* 무시 */
  }
}

/**
 * 이어 붙이기에 실패했을 때 대신 저장할 「한 장 사진」 — 시작 방향(0°)에 가장 가까운 프레임.
 *  · frames(주소 목록)에서 그 프레임 파일을 찾지 못하면 null
 */
export function fallbackSweepPick(
  stop: SweepStopLike,
  poses: SweepRawPose[],
): { uri: string; width?: number; height?: number } | null {
  const pose = pickFallbackPose(poses);
  if (!pose) return null;
  const uri = frameUriForPose(Array.isArray(stop.frames) ? stop.frames : [], pose.i);
  if (!uri) return null;
  const g = sweepFrameGeometry(pose);
  return { uri, width: g.savedW, height: g.savedH };
}
