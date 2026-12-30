/**
 * 자동 로드뷰 어댑터 — 걷기 스캔 저장물(프레임 파일 + path.json) → WebView 스티칭 HTML · 결과 파일
 *
 *  · 순수 계산(파싱·묶기·화살표·스크립트)은 src/domain/roadview.ts 가 맡는다.
 *  · 프레임 JPEG 은 이미 기기 캐시(laim-walk/walk-…/frames/frame_0001.jpg)에 있다 — data URL 로 줄여 HTML 에 넣는다.
 *  · 결과 파노라마 JPEG(base64)은 앱 캐시(laim-tours-roadview/)에 잠깐 저장하고, 투어 저장 때 문서 폴더로 복사된다.
 */

import { Directory, File, Paths } from 'expo-file-system';
import { SaveFormat, manipulateAsync } from 'expo-image-manipulator';

import {
  ROADVIEW_EMBED_QUALITY,
  ROADVIEW_EMBED_WIDTH,
  ROADVIEW_OUT_QUALITY,
  buildRoadviewStitchHtml,
  type RoadviewSpotPlan,
  type RoadviewStitchFrame,
  type RoadviewStitchJob,
} from '@/domain/roadview';
import { frameUriForPose } from '@/domain/tourSweep';

/** 앱 캐시 안 자동 로드뷰 임시 폴더 이름 — `${cacheDirectory}laim-tours-roadview/` */
export const ROADVIEW_FILES_DIR = 'laim-tours-roadview';

/** 걷기 스캔 폴더(dir) 안 path.json 주소 — dir 은 file://…/laim-walk/walk-…/ 또는 슬래시 없는 형태 */
export function walkPathJsonUri(dir: string | null | undefined): string | null {
  if (!dir || typeof dir !== 'string') return null;
  // 걷기 스캔의 dir 은 네이티브가 파일 경로(dir.path)로 남긴다 — expo File 이 읽도록 file:// 를 붙인다
  const uri = dir.startsWith('file://') ? dir : `file://${dir.startsWith('/') ? '' : '/'}${dir}`;
  const base = uri.endsWith('/') ? uri : `${uri}/`;
  return `${base}path.json`;
}

/** path.json 문자열 읽기 — 없거나 못 읽으면 null */
export async function readRoadviewPathJson(pathUri: string | null | undefined): Promise<string | null> {
  if (!pathUri || typeof pathUri !== 'string' || !pathUri.startsWith('file://')) return null;
  try {
    const file = new File(pathUri);
    if (!file.exists) return null;
    return await file.text();
  } catch {
    return null;
  }
}

/** 프레임 파일 → HTML 에 넣을 작은 data URL (가로 ROADVIEW_EMBED_WIDTH) */
async function frameDataUri(uri: string): Promise<string | null> {
  try {
    const res = await manipulateAsync(uri, [{ resize: { width: ROADVIEW_EMBED_WIDTH } }], {
      compress: ROADVIEW_EMBED_QUALITY,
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

export type RoadviewSpotHtmlOk = { ok: true; html: string; frameCount: number };
export type RoadviewSpotHtmlFail = { ok: false; message: string; frameCount: number };

/** 지점 하나 → WebView 스티칭 HTML */
export async function prepareRoadviewSpotHtml(
  plan: RoadviewSpotPlan,
  frameUris: string[],
  pano: { width: number; height: number },
): Promise<RoadviewSpotHtmlOk | RoadviewSpotHtmlFail> {
  const frames: RoadviewStitchFrame[] = [];
  for (const f of plan.frames) {
    const uri = frameUriForPose(Array.isArray(frameUris) ? frameUris : [], f.index);
    if (!uri) continue;
    const src = await frameDataUri(uri);
    if (!src) continue;
    frames.push({ src, rot: f.rot, ax: f.ax, ay: f.ay });
  }
  if (frames.length < 3) {
    return { ok: false, message: '이 지점은 사진이 너무 적어요. 조금 더 천천히 돌아 주세요.', frameCount: frames.length };
  }
  const job: RoadviewStitchJob = {
    index: plan.seq,
    width: pano.width,
    height: pano.height,
    quality: ROADVIEW_OUT_QUALITY,
    hx: plan.hx,
    hz: plan.hz,
    frames,
  };
  return { ok: true, html: buildRoadviewStitchHtml(job), frameCount: frames.length };
}

/** WebView 가 돌려준 data URL 에서 base64 만 꺼낸다 (JPEG 만) */
export function parseRoadviewDataUrl(dataUrl: string | null | undefined): string | null {
  if (typeof dataUrl !== 'string') return null;
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  return m ? m[1] : null;
}

/** 스티칭 결과 JPEG(base64)을 앱 캐시에 잠깐 저장하고 주소를 돌려준다 */
export async function writeRoadviewPanoFile(base64: string, seq: number): Promise<string> {
  const dir = new Directory(Paths.cache, ROADVIEW_FILES_DIR);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const file = new File(dir, `rv-${seq}-${Date.now()}.jpg`);
  if (file.exists) file.delete();
  await file.write(base64, { encoding: 'base64' });
  return file.uri;
}

/** 임시 폴더(laim-tours-roadview/) 정리 — 문서 폴더(laim-tours/) 복사본은 건드리지 않는다 */
export function cleanupRoadviewTempFiles(): void {
  try {
    const dir = new Directory(Paths.cache, ROADVIEW_FILES_DIR);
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
