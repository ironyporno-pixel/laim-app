import { Alert, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';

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
