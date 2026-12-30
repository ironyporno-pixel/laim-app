/** 기기 공유 시트 열기 — React Native 기본 Share (새 네이티브 모듈 없음) */
import { Platform, Share } from 'react-native';

import { shareMessage, shareUrl, type ShareTargetType } from '@/domain/share';

export async function sharePost(type: ShareTargetType, id: string, title: string): Promise<boolean> {
  const message = shareMessage(type, id, title);
  try {
    if (Platform.OS === 'ios') {
      await Share.share({ message, url: shareUrl(type, id) });
    } else {
      await Share.share({ message, title });
    }
    return true;
  } catch {
    return false;
  }
}
