/**
 * 360° 로드뷰 투어 저장 — React Native 어댑터
 *
 *  · 투어·지점·화살표 연결은 AsyncStorage `laim:tours:v1` 에 저장한다 (순수 로직은 tourStore.ts).
 *  · 지점 사진은 expo-file-system 으로 앱 문서 폴더 `${documentDirectory}laim-tours/` 에 복사해 둔다
 *    (임시 폴더가 비워져도 다시 열 수 있게).
 *  · expo-file-system·AsyncStorage·expo-image-picker 는 이미 빌드에 들어 있어 OTA 로 그대로 동작한다.
 *    웹 미리보기에서는 파일 복사 없이 주소만 보관한다.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import {
  TOUR_FLOORS,
  TOUR_STORE_KEY,
  addLink,
  addSpot,
  createTour,
  deserializeTours,
  ignoreTourGap,
  removeLink,
  removeSpot,
  removeTour,
  serializeTours,
  setTourGaps,
  updateSpot,
  updateTour,
  type AddLinkInput,
  type Tour,
  type TourFloor,
  type TourGap,
  type TourPhotoType,
  type TourSpot,
} from './tourStore';

/** 앱 문서 폴더 안 투어 사진 보관 폴더 이름 — `${documentDirectory}laim-tours/` */
export const TOUR_FILES_DIR = 'laim-tours';

function toursDirectory(): Directory | null {
  if (Platform.OS === 'web') return null;
  try {
    const dir = new Directory(Paths.document, TOUR_FILES_DIR);
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    return dir;
  } catch {
    return null;
  }
}

export async function loadTours(): Promise<Tour[]> {
  try {
    const raw = await AsyncStorage.getItem(TOUR_STORE_KEY);
    return deserializeTours(raw);
  } catch {
    return [];
  }
}

export async function persistTours(list: Tour[]): Promise<boolean> {
  try {
    await AsyncStorage.setItem(TOUR_STORE_KEY, serializeTours(list));
    return true;
  } catch {
    return false;
  }
}

/** 문서 폴더(laim-tours/)에 복사해 둔 사진 파일만 지운다 */
async function deleteTourPhotoIfPersisted(uri: string | null | undefined): Promise<void> {
  if (!uri || Platform.OS === 'web') return;
  if (!uri.includes(`/${TOUR_FILES_DIR}/`)) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // 이미 없거나 지울 수 없으면 넘어간다
  }
}

/** 고른 사진을 문서 폴더(laim-tours/)로 복사한다 — 실패하면 원본 주소를 그대로 쓴다 */
async function copyTourPhoto(tourId: string, sourceUri: string, spotId: string): Promise<string> {
  const dir = toursDirectory();
  if (!dir) return sourceUri;
  try {
    const safeTour = tourId.replace(/[^a-zA-Z0-9_-]/g, '_') || 'tour';
    const safeSpot = spotId.replace(/[^a-zA-Z0-9_-]/g, '_') || 'spot';
    const match = /\.(jpe?g|png|heic|heif|webp)(?:$|[?#])/i.exec(sourceUri);
    const ext = match ? match[1].toLowerCase() : 'jpg';
    const dest = new File(dir, `${safeTour}-${safeSpot}.${ext}`);
    const src = new File(sourceUri);
    await src.copy(dest, { overwrite: true });
    return dest.uri;
  } catch {
    return sourceUri;
  }
}

export type TourPhotoPick = { uri: string; width?: number; height?: number };

export async function createTourInStore(
  list: Tour[],
  input?: { name?: string; now?: Date },
): Promise<{ list: Tour[]; tour: Tour; stored: boolean }> {
  const res = createTour(list, input);
  const stored = await persistTours(res.list);
  return { list: res.list, tour: res.tour, stored };
}

export async function renameTourInStore(
  list: Tour[],
  id: string,
  name: string,
): Promise<{ list: Tour[]; tour: Tour | null; stored: boolean }> {
  const res = updateTour(list, id, { name });
  if (!res.tour) return { list, tour: null, stored: false };
  const stored = await persistTours(res.list);
  return { list: res.list, tour: res.tour, stored };
}

export async function deleteTourFromStore(
  list: Tour[],
  id: string,
): Promise<{ list: Tour[]; removed: Tour | null; stored: boolean }> {
  const res = removeTour(list, id);
  if (!res.removed) return { list, removed: null, stored: false };
  const stored = await persistTours(res.list);
  for (const spot of res.removed.spots) await deleteTourPhotoIfPersisted(spot.photoUri);
  return { list: res.list, removed: res.removed, stored };
}

export type AddTourSpotOutcome = {
  list: Tour[];
  tour: Tour | null;
  spot: TourSpot | null;
  stored: boolean;
  full: boolean;
};

export type AddSpotExtra = {
  name?: string;
  floor?: TourFloor;
  photoType?: TourPhotoType;
  now?: Date;
  /** 지점 촬영 위치 (AR 월드 m) — 자동 화살표·지도 시트에 쓴다 */
  wx?: number;
  wy?: number;
  wz?: number;
  /** 공유용 축소본(2048×1024) 원본 주소 — 문서 폴더로 함께 복사해 spot.shareUri 에 둔다 */
  shareUri?: string;
};

/** 사진을 문서 폴더로 복사한 뒤 새 지점으로 붙인다 */
export async function addSpotToStore(
  list: Tour[],
  tourId: string,
  pick: TourPhotoPick,
  input?: AddSpotExtra,
): Promise<AddTourSpotOutcome> {
  if (!pick?.uri) return { list, tour: null, spot: null, stored: false, full: false };
  const now = input?.now ?? new Date();
  // 먼저 임시 id 로 복사한 다음 저장한다 — 지점 id 는 addSpot 이 만든다
  const probe = addSpot(list, tourId, {
    name: input?.name,
    floor: input?.floor,
    photoUri: pick.uri,
    photoType: input?.photoType,
    width: pick.width,
    height: pick.height,
    now,
    wx: input?.wx,
    wy: input?.wy,
    wz: input?.wz,
  });
  if (!probe.spot || !probe.tour) {
    return { list, tour: probe.tour, spot: null, stored: false, full: probe.full };
  }
  const uri = await copyTourPhoto(tourId, pick.uri, probe.spot.id);
  // 공유용 축소본도 문서 폴더에 함께 복사한다 (실패하면 원본 주소 그대로)
  let shareUri: string | undefined;
  if (input?.shareUri) {
    const dir = toursDirectory();
    try {
      if (dir) {
        const safeTour = tourId.replace(/[^a-zA-Z0-9_-]/g, '_') || 'tour';
        const safeSpot = probe.spot.id.replace(/[^a-zA-Z0-9_-]/g, '_') || 'spot';
        const dest = new File(dir, `${safeTour}-${safeSpot}-s.jpg`);
        const src = new File(input.shareUri);
        await src.copy(dest, { overwrite: true });
        shareUri = dest.uri;
      } else {
        shareUri = input.shareUri;
      }
    } catch {
      shareUri = input.shareUri;
    }
  }
  const nextList = probe.list.map((t) =>
    t.id === tourId
      ? {
          ...t,
          spots: t.spots.map((s) => {
            if (s.id !== probe.spot!.id) return s;
            const next = { ...s, photoUri: uri };
            if (shareUri) next.shareUri = shareUri;
            return next;
          }),
        }
      : t,
  );
  const nextTour = nextList.find((t) => t.id === tourId) ?? null;
  const stored = await persistTours(nextList);
  return {
    list: nextList,
    tour: nextTour,
    spot: nextTour?.spots.find((s) => s.id === probe.spot!.id) ?? null,
    stored,
    full: false,
  };
}

export async function updateTourSpotInStore(
  list: Tour[],
  tourId: string,
  spotId: string,
  patch: { name?: string; floor?: TourFloor },
): Promise<{ list: Tour[]; tour: Tour | null; spot: TourSpot | null; stored: boolean }> {
  const res = updateSpot(list, tourId, spotId, patch);
  if (!res.spot) return { list, tour: res.tour, spot: null, stored: false };
  const stored = await persistTours(res.list);
  return { list: res.list, tour: res.tour, spot: res.spot, stored };
}

/** 지점 사진 바꾸기 — 새 사진을 복사해 붙이고 예전 복사본은 지운다 */
export async function replaceSpotPhotoInStore(
  list: Tour[],
  tourId: string,
  spotId: string,
  pick: TourPhotoPick,
  photoType?: TourPhotoType,
): Promise<{ list: Tour[]; tour: Tour | null; spot: TourSpot | null; stored: boolean }> {
  const target = list.find((t) => t.id === tourId);
  const cur = target?.spots.find((s) => s.id === spotId);
  if (!target || !cur || !pick?.uri) return { list, tour: target ?? null, spot: null, stored: false };
  const uri = await copyTourPhoto(tourId, pick.uri, spotId);
  const res = updateSpot(list, tourId, spotId, {
    photoUri: uri,
    photoType: photoType,
    width: pick.width,
    height: pick.height,
  });
  if (!res.spot) return { list, tour: res.tour, spot: null, stored: false };
  if (cur.photoUri !== uri) await deleteTourPhotoIfPersisted(cur.photoUri);
  const stored = await persistTours(res.list);
  return { list: res.list, tour: res.tour, spot: res.spot, stored };
}

export async function removeSpotFromStore(
  list: Tour[],
  tourId: string,
  spotId: string,
): Promise<{ list: Tour[]; tour: Tour | null; removed: TourSpot | null; stored: boolean }> {
  const res = removeSpot(list, tourId, spotId);
  if (!res.removed) return { list, tour: res.tour, removed: null, stored: false };
  const stored = await persistTours(res.list);
  await deleteTourPhotoIfPersisted(res.removed.photoUri);
  if (res.removed.shareUri) await deleteTourPhotoIfPersisted(res.removed.shareUri);
  return { list: res.list, tour: res.tour, removed: res.removed, stored };
}

export async function addLinkInStore(
  list: Tour[],
  tourId: string,
  fromSpotId: string,
  input: AddLinkInput,
): Promise<{ list: Tour[]; tour: Tour | null; added: boolean; stored: boolean }> {
  const res = addLink(list, tourId, fromSpotId, input);
  if (!res.added) return { list, tour: res.tour, added: false, stored: false };
  const stored = await persistTours(res.list);
  return { list: res.list, tour: res.tour, added: true, stored };
}

export async function removeLinkInStore(
  list: Tour[],
  tourId: string,
  spotId: string,
  linkId: string,
): Promise<{ list: Tour[]; tour: Tour | null; removed: boolean; stored: boolean }> {
  const res = removeLink(list, tourId, spotId, linkId);
  if (!res.removed) return { list, tour: res.tour, removed: false, stored: false };
  const stored = await persistTours(res.list);
  return { list: res.list, tour: res.tour, removed: true, stored };
}

/** 자동 로드뷰가 찾은 빈 구간(안 찍힌 곳) 목록을 투어에 붙여 저장한다 */
export async function setTourGapsInStore(
  list: Tour[],
  tourId: string,
  gaps: TourGap[],
): Promise<{ list: Tour[]; tour: Tour | null; stored: boolean }> {
  const res = setTourGaps(list, tourId, gaps);
  if (!res.tour) return { list, tour: null, stored: false };
  const stored = await persistTours(res.list);
  return { list: res.list, tour: res.tour, stored };
}

/** 빈 구간을 「여기는 안 찍어요」로 닫아 저장한다 — 투어를 다시 열어도 다시 뜨지 않는다 */
export async function ignoreTourGapInStore(
  list: Tour[],
  tourId: string,
  gapId: string,
): Promise<{ list: Tour[]; tour: Tour | null; stored: boolean }> {
  const before = list.find((t) => t.id === tourId);
  const res = ignoreTourGap(list, tourId, gapId);
  if (!res.tour || !before) return { list, tour: res.tour, stored: false };
  if ((before.ignoredGaps ?? []).includes(gapId.trim())) return { list, tour: res.tour, stored: true };
  const stored = await persistTours(res.list);
  return { list: res.list, tour: res.tour, stored };
}

export { TOUR_FLOORS };
