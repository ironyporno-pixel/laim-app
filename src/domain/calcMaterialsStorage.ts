/**
 * 물량 계산 품목·규격 — AsyncStorage 어댑터
 *
 *  · AsyncStorage `laim:calc-materials:v1` 에 {"version":1,"items":[...]} 로 저장한다.
 *  · 이미 앱에 들어 있는 @react-native-async-storage/async-storage 만 쓴다(새 패키지 없음).
 *  · 해석·직렬화는 calcMaterials.ts 의 순수 함수(parseMaterials · serializeMaterials).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  CALC_MATERIALS_STORAGE_KEY,
  parseMaterials,
  serializeMaterials,
  type CalcMaterial,
} from './calcMaterials';

/** 저장된 품목·규격을 읽는다. 없거나 실패하면 기본 품목 */
export async function loadCalcMaterials(): Promise<CalcMaterial[]> {
  try {
    const raw = await AsyncStorage.getItem(CALC_MATERIALS_STORAGE_KEY);
    return parseMaterials(raw);
  } catch {
    return parseMaterials(null);
  }
}

/** 품목·규격을 저장한다. 실패해도 이번 화면의 계산은 그대로 */
export async function saveCalcMaterials(list: CalcMaterial[]): Promise<void> {
  try {
    await AsyncStorage.setItem(CALC_MATERIALS_STORAGE_KEY, serializeMaterials(list));
  } catch {
    // 저장 실패는 다음에 다시 저장할 때 덮어쓴다
  }
}
