import AsyncStorage from '@react-native-async-storage/async-storage';

import { PAY_STORAGE_KEY, parsePayState, serializePayState, type PayFormState } from '@/domain/payCalc';

/**
 * 일당·정산 계산기 입력·날짜별 품 기록을 기기에 저장한다 (AsyncStorage `laim:tool-pay:v1`).
 *  · 앱을 꺼도 남아야 하므로 바뀔 때마다 저장한다.
 *  · 저장소 오류는 조용히 넘긴다 — 계산 자체는 화면 상태로 그대로 동작한다.
 */
export async function loadPayState(): Promise<PayFormState | null> {
  try {
    return parsePayState(await AsyncStorage.getItem(PAY_STORAGE_KEY));
  } catch {
    return null;
  }
}

export async function savePayState(state: PayFormState): Promise<void> {
  try {
    await AsyncStorage.setItem(PAY_STORAGE_KEY, serializePayState(state));
  } catch {
    // 저장 실패해도 계산은 그대로 쓸 수 있다
  }
}
