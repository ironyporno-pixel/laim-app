/**
 * 도구 처음 안내(가이드)를 보았는지 — React Native 어댑터
 *
 *  · AsyncStorage `laim:tool-guides:v1` 에 { [toolId]: true } 로 저장한다.
 *  · 이미 앱에 들어 있는 @react-native-async-storage/async-storage 만 쓴다(새 패키지 없음).
 *  · 순수 해석·판정은 toolsCatalog.ts(parseGuideSeen · markGuideSeen · shouldShowFirstGuide).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  TOOL_GUIDE_STORAGE_KEY,
  markGuideSeen,
  parseGuideSeen,
  serializeGuideSeen,
  type GuideSeenMap,
  type ToolId,
} from './toolsCatalog';

/** 저장된 '본 도구' 목록을 읽는다. 실패하면 빈 목록(모두 처음) */
export async function loadToolGuideSeen(): Promise<GuideSeenMap> {
  try {
    const raw = await AsyncStorage.getItem(TOOL_GUIDE_STORAGE_KEY);
    return parseGuideSeen(raw);
  } catch {
    return {};
  }
}

/** 도구 하나를 '보았다'로 저장하고 갱신된 목록을 돌려준다 */
export async function markToolGuideSeen(id: ToolId): Promise<GuideSeenMap> {
  const cur = await loadToolGuideSeen();
  const next = markGuideSeen(cur, id);
  try {
    await AsyncStorage.setItem(TOOL_GUIDE_STORAGE_KEY, serializeGuideSeen(next));
  } catch {
    // 저장에 실패해도 이번 세션에서는 그대로 닫는다
  }
  return next;
}
