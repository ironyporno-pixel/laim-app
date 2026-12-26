import { Linking } from 'react-native';
import * as WebBrowser from 'expo-web-browser';

import { infoSafeUrl } from '@/domain/info';

export {
  infoCardA11yLabel,
  infoCategoryLabel,
  infoDateLabel,
  infoMetaLine,
  infoSafeUrl,
  infoSheetModel,
  infoSummaryText,
  infoTitleText,
} from '@/domain/info';

/**
 * 현장 정보 원문 보기 — 앱 안 브라우저 시트(SFSafariViewController · Android Chrome 커스텀 탭)로 연다.
 * 시트를 닫으면 앱의 보던 화면으로 그대로 돌아온다. 여는 것 자체가 실패하면 시스템 브라우저로 폴백.
 */
export async function openInfoUrlInApp(url: string | null | undefined): Promise<void> {
  const safe = infoSafeUrl(url);
  if (!safe) return;
  try {
    await WebBrowser.openBrowserAsync(safe);
  } catch {
    Linking.openURL(safe).catch(() => {});
  }
}

/** 현장 정보 원문 열기 — https 주소가 아니면 아무 일도 하지 않는다 (앱 안 브라우저로 연다) */
export function openInfoUrl(url: string | null | undefined): void {
  openInfoUrlInApp(url).catch(() => {});
}
