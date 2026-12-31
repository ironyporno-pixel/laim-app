/**
 * 현장 도구 공용 로컬 저장 어댑터 — AsyncStorage 에 문자열(JSON)을 읽고 쓴다.
 *  · 도메인 모듈의 parse/serialize 순수 함수와 짝을 이룬다(깨진 값은 parse 가 버린다).
 *  · 실패해도 던지지 않고 null/false 를 돌려준다 — 화면이 저장 실패 안내를 띄운다.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export async function loadStoreRaw(key: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(key);
  } catch {
    return null;
  }
}

export async function saveStoreRaw(key: string, value: string): Promise<boolean> {
  try {
    await AsyncStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
