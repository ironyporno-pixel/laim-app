/**
 * 현장 도구 공용 사진 고르기 — 기록에 바로 담을 수 있는 JPEG data URL 로 줄여 돌려준다.
 *
 *  · 앱(아이폰): expo-image-picker 카메라 촬영 / 보관함 선택 → expo-image-manipulator 로
 *    긴 변 1000px 이하 · JPEG(품질 0.6 → 0.42) 로 줄여 `data:image/jpeg;base64,...` 를 만든다.
 *  · 웹: <input type=file> → canvas 로 같은 한도로 줄인다 (미리보기·스크린샷 확인용).
 *  · 기록(배관 지도 · 하자표 · 자재 카운터)은 AsyncStorage 에 이 data URL 을 함께 저장하므로
 *    앱을 다시 열어도 사진이 그대로 남는다(문서 폴더 복사·파일 정리가 필요 없다).
 *  · 새 패키지 없음 — 이미 빌드에 있는 expo-image-picker · expo-image-manipulator 만 쓴다(무료 OTA).
 */

import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';

export type ToolPhoto = {
  /** data:image/jpeg;base64,... */
  uri: string;
  /** 원본 픽셀 크기 (가로·세로 비율을 맞출 때 쓴다) */
  width: number;
  height: number;
};

/** 긴 변 최대 픽셀 */
export const TOOL_PHOTO_MAX_SIDE = 1000;
/** data URL 문자열 목표 상한(대략 320KB) */
export const TOOL_PHOTO_MAX_CHARS = 340_000;

/** 가로·세로를 긴 변 maxSide 이하로 줄이는 resize 액션 */
export function photoResizeActions(width: number, height: number, maxSide: number = TOOL_PHOTO_MAX_SIDE) {
  const longest = Math.max(width, height);
  if (!longest || longest <= maxSide) return [];
  return width >= height ? [{ resize: { width: maxSide } }] : [{ resize: { height: maxSide } }];
}

/** 줄인 뒤의 픽셀 크기 (대략) — 화면 비율 유지용 */
export function scaledPhotoSize(width: number, height: number, maxSide: number = TOOL_PHOTO_MAX_SIDE) {
  const longest = Math.max(width, height);
  if (!longest || longest <= maxSide) return { width: Math.max(1, width), height: Math.max(1, height) };
  const k = maxSide / longest;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

async function shrinkNative(asset: ImagePicker.ImagePickerAsset): Promise<ToolPhoto | null> {
  const w0 = asset.width ?? 1000;
  const h0 = asset.height ?? 1000;
  const actions = photoResizeActions(w0, h0);
  const size = scaledPhotoSize(w0, h0);
  for (const compress of [0.6, 0.42]) {
    try {
      const m = await manipulateAsync(asset.uri, actions, { compress, format: SaveFormat.JPEG, base64: true });
      if (!m.base64) continue;
      const uri = `data:image/jpeg;base64,${m.base64}`;
      if (uri.length <= TOOL_PHOTO_MAX_CHARS || compress === 0.42) {
        return { uri, width: m.width || size.width, height: m.height || size.height };
      }
    } catch {
      // 다음 품질로 한 번 더
    }
  }
  return null;
}

/** 웹 — 고른 파일을 canvas 로 줄여 JPEG data URL 로 */
export function shrinkImageFileWeb(file: File): Promise<ToolPhoto | null> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      resolve(null);
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => resolve(null);
    reader.onload = () => {
      const img = new window.Image();
      img.onerror = () => resolve(null);
      img.onload = () => {
        const size = scaledPhotoSize(img.width, img.height);
        const draw = (quality: number): string => {
          const canvas = document.createElement('canvas');
          canvas.width = size.width;
          canvas.height = size.height;
          const ctx = canvas.getContext('2d');
          if (!ctx) return '';
          ctx.drawImage(img, 0, 0, size.width, size.height);
          return canvas.toDataURL('image/jpeg', quality);
        };
        let uri = draw(0.6);
        if (uri.length > TOOL_PHOTO_MAX_CHARS) uri = draw(0.42);
        if (!uri) resolve(null);
        else resolve({ uri, width: size.width, height: size.height });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

async function pickWeb(source: 'camera' | 'library'): Promise<ToolPhoto | null> {
  if (typeof document === 'undefined') return null;
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    if (source === 'camera') input.setAttribute('capture', 'environment');
    input.style.display = 'none';
    const cleanup = () => {
      if (input.parentNode) input.parentNode.removeChild(input);
    };
    input.onchange = async () => {
      const file = input.files?.[0];
      cleanup();
      if (!file) {
        resolve(null);
        return;
      }
      resolve(await shrinkImageFileWeb(file));
    };
    input.oncancel = () => {
      cleanup();
      resolve(null);
    };
    document.body.appendChild(input);
    input.click();
  });
}

/**
 * 사진 한 장 고르기 — source: 'camera' 촬영 / 'library' 보관함.
 *  · 권한 거부·취소·실패 → null
 */
export async function pickToolPhoto(source: 'camera' | 'library'): Promise<ToolPhoto | null> {
  if (Platform.OS === 'web') return pickWeb(source);
  try {
    const perm =
      source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return null;
    const res =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: false, quality: 1 });
    if (res.canceled || !res.assets?.length) return null;
    return await shrinkNative(res.assets[0]);
  } catch {
    return null;
  }
}
