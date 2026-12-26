import { Alert, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';

import { CHAT_MAX_PHOTOS, CHAT_PHOTO_STEPS, CHAT_VIDEO_MAX_MS, fitsChatPhoto } from '@/domain/chatMedia';
import type { PendingChatVideo } from '@/domain/types';

/** 고른 이미지 파일을 줄여서 데이터 URL로 바꾠다 (체험용 저장) */
function fileToDataUrl(file: File, maxSide = 1280): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read failed'));
    reader.onload = () => {
      const img = new window.Image();
      img.onerror = () => reject(new Error('image failed'));
      img.onload = () => {
        const draw = (side: number, quality: number): string => {
          const scale = Math.min(1, side / Math.max(img.width, img.height));
          const w = Math.round(img.width * scale);
          const h = Math.round(img.height * scale);
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return String(reader.result);
          ctx.drawImage(img, 0, 0, w, h);
          return canvas.toDataURL('image/jpeg', quality);
        };
        // 앱에서 보여 주기만 하면 되니 용량이 크면 화질을 조금 더 낮춰 다시 줄인다 (대략 500KB 이하 목표)
        let out = draw(maxSide, 0.72);
        if (out.length > 700_000) out = draw(maxSide, 0.58);
        if (out.length > 700_000) out = draw(900, 0.55);
        resolve(out);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/** 고른 사진 파일들을 1280px 이하 JPEG 데이터 URL로 줄여 돌려준다 */
async function shrinkAssets(assets: ImagePicker.ImagePickerAsset[], max: number): Promise<string[]> {
  const out: string[] = [];
  for (const a of assets.slice(0, max)) {
    try {
      const width = a.width ?? 0;
      const height = a.height ?? 0;
      const longest = Math.max(width, height);
      // 긴 쪽을 1280px 이하로 — 가로 사진 폭을, 세로 사진 높이를 줄인다
      const actions = longest > 1280
        ? (width >= height ? [{ resize: { width: 1280 } }] : [{ resize: { height: 1280 } }])
        : [];
      let m = await manipulateAsync(a.uri, actions, { compress: 0.65, format: SaveFormat.JPEG, base64: true });
      // 여전히 크면 더 낮춰 다시 압축 (앱 화면용이라 화질을 크게 손해 보지 않는 선)
      if (m.base64 && m.base64.length > 900_000) {
        m = await manipulateAsync(a.uri, actions, { compress: 0.45, format: SaveFormat.JPEG, base64: true });
      }
      if (m.base64) out.push(`data:image/jpeg;base64,${m.base64}`);
    } catch {
      // 건너뛴다
    }
  }
  return out;
}

/** 앱(아이폰) 사진 보관함에서 고르기 */
async function pickFromLibrary(max: number): Promise<string[]> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return [];
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: max > 1,
    selectionLimit: max,
    quality: 1,
  });
  if (res.canceled) return [];
  return shrinkAssets(res.assets, max);
}

/** 앱(아이폰) 카메라로 촬영하기 — 한 장씩 찍는다 */
async function pickFromCamera(max: number): Promise<string[]> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) return [];
  const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
  if (res.canceled) return [];
  return shrinkAssets(res.assets, Math.max(1, max));
}

/** 앱에서는 카메라 촬영 / 보관함 선택을 먼저 묻는다 */
function askNativeSource(max: number): Promise<string[]> {
  return new Promise((resolve) => {
    Alert.alert('사진 추가', '현장 사진을 카메라로 찍을까요, 보관함에서 고를까요?', [
      { text: '카메라로 촬영', onPress: () => resolve(pickFromCamera(max)) },
      { text: '보관함에서 선택', onPress: () => resolve(pickFromLibrary(max)) },
      { text: '취소', style: 'cancel', onPress: () => resolve([]) },
    ], { cancelable: true, onDismiss: () => resolve([]) });
  });
}

/**
 * 사진 고르기 — 웹에서는 파일 선택 창, 앱에서는 카메라 촬영/보관함 선택, 최대 `max`장.
 */
export async function pickImages(max: number): Promise<string[]> {
  if (Platform.OS !== 'web') return askNativeSource(max);
  if (typeof document === 'undefined') return [];

  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = max > 1;
    input.style.display = 'none';

    const cleanup = () => {
      if (input.parentNode) input.parentNode.removeChild(input);
    };

    input.onchange = async () => {
      const files = Array.from(input.files ?? []).slice(0, max);
      const urls: string[] = [];
      for (const f of files) {
        try {
          urls.push(await fileToDataUrl(f));
        } catch {
          // 건너뛴다
        }
      }
      cleanup();
      resolve(urls);
    };
    input.oncancel = () => {
      cleanup();
      resolve([]);
    };
    document.body.appendChild(input);
    input.click();
  });
}

/* ───────────────────────── 채팅 사진 · 영상 첨부용 ───────────────────────── */

/**
 * 채팅용 사진 줄이기 — 1600px 내외 JPEG · 품질 0.62 → 0.45 → 1200px 0.45 순으로 더 줄여
 * data URL 이 45만 자(서버 한도 60만 자) 안에 들 때까지 낮춘다.
 */
async function shrinkChatAssets(
  assets: ImagePicker.ImagePickerAsset[],
  max: number,
): Promise<{ photos: string[]; skipped: number }> {
  const photos: string[] = [];
  let skipped = 0;
  for (const a of assets.slice(0, max)) {
    try {
      const width = a.width ?? 0;
      const height = a.height ?? 0;
      const longest = Math.max(width, height);
      let best: string | null = null;
      for (const step of CHAT_PHOTO_STEPS) {
        const actions =
          longest > step.resizeSide
            ? width >= height
              ? [{ resize: { width: step.resizeSide } }]
              : [{ resize: { height: step.resizeSide } }]
            : [];
        const m = await manipulateAsync(a.uri, actions, { compress: step.compress, format: SaveFormat.JPEG, base64: true });
        if (!m.base64) continue;
        best = `data:image/jpeg;base64,${m.base64}`;
        if (fitsChatPhoto(best)) break;
      }
      if (best && fitsChatPhoto(best)) photos.push(best);
      else skipped += 1;
    } catch {
      skipped += 1;
    }
  }
  return { photos, skipped };
}

/** 웹 — 고른 이미지 파일을 채팅 한도 안의 JPEG data URL 로 */
function fileToChatDataUrl(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve(null);
    reader.onload = () => {
      const img = new window.Image();
      img.onerror = () => resolve(null);
      img.onload = () => {
        let best: string | null = null;
        for (const step of CHAT_PHOTO_STEPS) {
          const scale = Math.min(1, step.resizeSide / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) break;
          ctx.drawImage(img, 0, 0, w, h);
          best = canvas.toDataURL('image/jpeg', step.compress);
          if (fitsChatPhoto(best)) break;
        }
        resolve(best && fitsChatPhoto(best) ? best : null);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export type ChatPhotoPickResult = { photos: string[]; denied?: boolean; skipped: number };

/**
 * 채팅 사진 고르기 — source: 'camera' | 'library', 최대 max 장(앱 한도 3장).
 *  · 권한을 거부하면 denied: true (화면이 안내한다)
 *  · 너무 커서 줄여도 한도 안에 안 들어온 사진은 skipped 로 센다
 */
export async function pickChatPhotos(source: 'camera' | 'library', max: number): Promise<ChatPhotoPickResult> {
  const limit = Math.max(0, Math.min(max, CHAT_MAX_PHOTOS));
  if (limit <= 0) return { photos: [], skipped: 0 };

  if (Platform.OS !== 'web') {
    const perm =
      source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return { photos: [], denied: true, skipped: 0 };
    const res =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            allowsMultipleSelection: limit > 1,
            selectionLimit: limit,
            quality: 1,
          });
    if (res.canceled || !res.assets?.length) return { photos: [], skipped: 0 };
    const out = await shrinkChatAssets(res.assets, limit);
    return { photos: out.photos, skipped: out.skipped };
  }

  if (typeof document === 'undefined') return { photos: [], skipped: 0 };
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = limit > 1;
    if (source === 'camera') input.setAttribute('capture', 'environment');
    input.style.display = 'none';
    const cleanup = () => {
      if (input.parentNode) input.parentNode.removeChild(input);
    };
    input.onchange = async () => {
      const files = Array.from(input.files ?? []).slice(0, limit);
      const photos: string[] = [];
      let skipped = 0;
      for (const f of files) {
        const url = await fileToChatDataUrl(f);
        if (url) photos.push(url);
        else skipped += 1;
      }
      cleanup();
      resolve({ photos, skipped });
    };
    input.oncancel = () => {
      cleanup();
      resolve({ photos: [], skipped: 0 });
    };
    document.body.appendChild(input);
    input.click();
  });
}

export type ChatVideoPickResult = { video: PendingChatVideo | null; denied?: boolean };

/**
 * 채팅 영상 고르기 — 60초로 자르고 540p(H.264) 로 다시 압축한다 (iOS ImagePicker 내장 트리밍 · 익스포트).
 *  · 네이티브: 앨범은 allowsEditing(자르기) + videoExportPreset H264_960x540, 카메라는 60초 제한 + Medium 품질
 *  · 웹: <input type=file accept="video/*"> — 브라우저에서는 압축 없이 고른 파일 그대로 (용량 검사는 화면이 한다)
 *  · 서버 R2(CHAT_MEDIA)가 켜졌을 때만 화면에서 이 함수를 부른다
 */
export async function pickChatVideo(source: 'camera' | 'library'): Promise<ChatVideoPickResult> {
  if (Platform.OS !== 'web') {
    const perm =
      source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return { video: null, denied: true };
    const maxSeconds = Math.round(CHAT_VIDEO_MAX_MS / 1000);
    const res =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync({
            mediaTypes: ['videos'],
            videoMaxDuration: maxSeconds,
            videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
            quality: 1,
          })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['videos'],
            allowsEditing: true,
            videoMaxDuration: maxSeconds,
            videoExportPreset: ImagePicker.VideoExportPreset.H264_960x540,
            quality: 1,
          });
    if (res.canceled || !res.assets?.length) return { video: null };
    const a = res.assets[0];
    const mime = a.mimeType === 'video/quicktime' || a.uri.toLowerCase().endsWith('.mov') ? 'video/quicktime' : 'video/mp4';
    return {
      video: {
        uri: a.uri,
        mime,
        durationMs: Math.round(a.duration ?? 0),
        width: a.width ?? 0,
        height: a.height ?? 0,
        fileSize: a.fileSize,
      },
    };
  }

  if (typeof document === 'undefined') return { video: null };
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'video/*';
    if (source === 'camera') input.setAttribute('capture', 'environment');
    input.style.display = 'none';
    const cleanup = () => {
      if (input.parentNode) input.parentNode.removeChild(input);
    };
    input.onchange = () => {
      const file = input.files?.[0];
      cleanup();
      if (!file) {
        resolve({ video: null });
        return;
      }
      const uri = URL.createObjectURL(file);
      const mime = file.type || 'video/mp4';
      const probe = document.createElement('video');
      probe.preload = 'metadata';
      const done = (durationMs: number, width: number, height: number) =>
        resolve({ video: { uri, mime, durationMs, width, height, fileSize: file.size } });
      probe.onloadedmetadata = () =>
        done(Math.round((probe.duration || 0) * 1000), probe.videoWidth || 0, probe.videoHeight || 0);
      probe.onerror = () => done(0, 0, 0);
      probe.src = uri;
    };
    input.oncancel = () => {
      cleanup();
      resolve({ video: null });
    };
    document.body.appendChild(input);
    input.click();
  });
}
