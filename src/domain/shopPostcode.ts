/**
 * 라임 자재 편집샵 — 주소 검색(다음 우편번호) 다리 (2027-01-02)
 *
 *  · 주소 검색 화면은 laim.co.kr/shop/postcode/ (laim-web 정적 페이지) 하나다.
 *      - 앱(iOS·Android): react-native-webview 로 그 페이지를 연다 (새 네이티브 패키지 없음 — 이미 쓰고 있는 WebView).
 *      - 웹(앱 웹 빌드): 같은 페이지를 <iframe> 으로 열고 window message 로 결과를 받는다.
 *  · 페이지가 주소를 고르면 { type:'shop-postcode', postcode, address, jibunAddress, buildingName } 을
 *      WebView → window.ReactNativeWebView.postMessage(JSON) · iframe → window.parent.postMessage(객체) 로 알린다.
 *  · 결과를 합치면 주문의 siteAddress 는 `[우편번호] 도로명주소` 형식이다(상세 주소는 따로 붙인다).
 *  · React Native 를 쓰지 않는 순수 모듈 — 단위 테스트 `tests/shopClaims.test.mjs`.
 */

import { composeShopAddress } from './shopAddress.ts';

/** 주소 검색 다리 페이지 (laim-web 정적 페이지) */
export const SHOP_POSTCODE_PAGE_URL = 'https://laim.co.kr/shop/postcode/?v=20270102';

/** 결과 메시지 type — 앱 WebView 는 'shop-postcode', 웹 iframe 은 'laim-shop-postcode' */
export const SHOP_POSTCODE_MESSAGE_TYPE = 'shop-postcode';
export const SHOP_POSTCODE_WEB_MESSAGE_TYPE = 'laim-shop-postcode';
export const SHOP_POSTCODE_ERROR_TYPE = 'shop-postcode-error';
export const SHOP_POSTCODE_WEB_ERROR_TYPE = 'laim-shop-postcode-error';

export interface ShopPostcodeResult {
  postcode: string;
  /** 도로명 주소 (없으면 지번 주소) */
  address: string;
  jibunAddress: string;
  buildingName: string;
}

function str(v: unknown, max: number): string {
  return String(v == null ? '' : v)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/**
 * WebView onMessage 의 event.nativeEvent.data(JSON 문자열) 또는 iframe 의 event.data(객체) → 주소 결과.
 *  · type 이 주소 결과가 아니거나(오류·모름) 주소가 비어 있으면 null.
 */
export function parseShopPostcodeMessage(data: unknown): ShopPostcodeResult | null {
  let o: unknown = data;
  if (typeof data === 'string') {
    try {
      o = JSON.parse(data);
    } catch {
      return null;
    }
  }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const r = o as Record<string, unknown>;
  const type = String(r.type ?? '');
  if (type !== SHOP_POSTCODE_MESSAGE_TYPE && type !== SHOP_POSTCODE_WEB_MESSAGE_TYPE) return null;
  const postcode = str(r.postcode, 10).replace(/[^0-9A-Za-z-]/g, '');
  const address = str(r.address, 120);
  if (!address) return null;
  return {
    postcode,
    address,
    jibunAddress: str(r.jibunAddress, 120),
    buildingName: str(r.buildingName, 60),
  };
}

/** 주소 검색 페이지가 보낸 오류 메시지인가 (WebView 문자열 · iframe 객체 모두) */
export function isShopPostcodeErrorMessage(data: unknown): boolean {
  let o: unknown = data;
  if (typeof data === 'string') {
    try {
      o = JSON.parse(data);
    } catch {
      return false;
    }
  }
  if (!o || typeof o !== 'object') return false;
  const type = String((o as Record<string, unknown>).type ?? '');
  return type === SHOP_POSTCODE_ERROR_TYPE || type === SHOP_POSTCODE_WEB_ERROR_TYPE;
}

/** 고른 주소의 한 줄 — `[04634] 서울시 중랑구 용마산로 670` (상세 주소는 따로) */
export function shopPostcodeLine(r: Pick<ShopPostcodeResult, 'postcode' | 'address'> | null | undefined): string {
  if (!r) return '';
  return composeShopAddress(r.postcode, r.address, '');
}

/** 주소 검색 결과의 표시용 부제 — 지번 주소가 도로명과 다르면 함께 보여 준다 */
export function shopPostcodeSubText(r: ShopPostcodeResult | null | undefined): string {
  if (!r) return '';
  const parts: string[] = [];
  if (r.jibunAddress && r.jibunAddress !== r.address) parts.push(`지번 ${r.jibunAddress}`);
  if (r.buildingName) parts.push(r.buildingName);
  return parts.join(' · ');
}
