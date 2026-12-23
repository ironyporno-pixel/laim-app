import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';

/** 고른 이미지 파일을 줄여서 데이터 URL로 바꾠다 (체험용 저장) */
function fileToDataUrl(file: File, maxSide = 1080): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read failed'));
    reader.onload = () => {
      const img = new window.Image();
      img.onerror = () => reject(new Error('image failed'));
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/** 앱(아이폰)에서 사진 고르기 — 고른 사진을 1280px 이하 JPEG 데이터 URL로 줄여 돌려준다 */
async function pickNative(max: number): Promise<string[]> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return [];
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: max > 1,
    selectionLimit: max,
    quality: 1,
  });
  if (res.canceled) return [];
  const out: string[] = [];
  for (const a of res.assets.slice(0, max)) {
    try {
      const width = a.width ?? 0;
      const actions = width > 1280 ? [{ resize: { width: 1280 } }] : [];
      const m = await manipulateAsync(a.uri, actions, { compress: 0.6, format: SaveFormat.JPEG, base64: true });
      if (m.base64) out.push(`data:image/jpeg;base64,${m.base64}`);
    } catch {
      // 건너뛴다
    }
  }
  return out;
}

/**
 * 사진 고르기 — 웹에서는 파일 선택 창, 앱에서는 사진 보관함, 최대 `max`장.
 */
export async function pickImages(max: number): Promise<string[]> {
  if (Platform.OS !== 'web') return pickNative(max);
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
