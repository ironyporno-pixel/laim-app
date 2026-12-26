/**
 * 3D 스캔 현장 사진 · 파노라마/360° 사진 고르기 (expo-image-picker)
 *
 *  · utils/photoPicker.ts 의 pickImages 는 1280px JPEG 데이터 URL 로 줄여 프로필·커뮤니티 저장용으로 쓰므로,
 *    스캔 사진은 원본 해상도(파노라마 가로 비율)를 지켜야 해서 파일 주소(uri) 그대로 돌려주는 이 함수를 따로 쓴다.
 *  · 돌려준 uri 는 scanStorage.addPhotosToStore 가 문서 폴더(laim-scans/)로 복사해 보관한다.
 */

import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

export type PickedScanImage = { uri: string; width?: number; height?: number };

function toPicked(assets: ImagePicker.ImagePickerAsset[]): PickedScanImage[] {
  const out: PickedScanImage[] = [];
  for (const a of assets) {
    if (!a?.uri) continue;
    out.push({ uri: a.uri, width: a.width ?? undefined, height: a.height ?? undefined });
  }
  return out;
}

/**
 * 사진 고르기 — source: 'camera' 촬영 / 'library' 보관함(파노라마·360° 포함).
 * 웹 미리보기에서는 사진 고르기를 지원하지 않는다(빈 배열).
 */
export async function pickScanImages(
  source: 'camera' | 'library',
  options?: { multiple?: boolean; selectionLimit?: number },
): Promise<PickedScanImage[]> {
  if (Platform.OS === 'web') return [];

  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return [];
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (res.canceled) return [];
    return toPicked(res.assets).slice(0, 1);
  }

  const multiple = options?.multiple ?? true;
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: multiple,
    selectionLimit: multiple ? options?.selectionLimit ?? 8 : 1,
    quality: 0.9,
  });
  if (res.canceled) return [];
  return toPicked(res.assets);
}
