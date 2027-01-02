import React, { useEffect } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { WebView as RNWebView } from 'react-native-webview';

import {
  SHOP_POSTCODE_PAGE_URL,
  isShopPostcodeErrorMessage,
  parseShopPostcodeMessage,
  type ShopPostcodeResult,
} from '@/domain/shopPostcode';

// 타입 선언 문제가 있어 JSX 에서만 넓은 컴포넌트 타입으로 받는다 (런타임은 그대로 RNWebView — SplatViewerModal 과 같은 방식)
const WebView = RNWebView as unknown as React.ComponentType<any>;

export interface ShopPostcodeViewProps {
  /** 보여 줄 높이(px) — BottomSheet 본문 안에 들어간다 */
  height: number;
  /** 주소를 골랐을 때 (다음 우편번호 결과) */
  onSelect: (result: ShopPostcodeResult) => void;
  /** 페이지를 불러오지 못했거나 페이지가 오류를 알렸을 때 */
  onError?: (reason: string) => void;
}

/**
 * 다음(카카오) 우편번호 주소 검색 — laim.co.kr/shop/postcode/ 다리 페이지 (2027-01-02)
 *
 *  · 앱(iOS·Android): 이미 쓰고 있는 react-native-webview 로 그 페이지를 연다 (새 네이티브 패키지 없음).
 *  · 웹(앱 웹 빌드): 같은 페이지를 <iframe> 으로 열고 window message 로 결과를 받는다.
 *  · 결과는 도메인 순수 함수(parseShopPostcodeMessage)가 다듬는다 — 서버로 아무것도 보내지 않는다.
 *  · 화면(Modal)을 새로 띄우지 않고 부르는 시트(ShopCartSheet) 본문 안에 그대로 들어간다 — iOS 모달 겹침 없음.
 */
export function ShopPostcodeView({ height, onSelect, onError }: ShopPostcodeViewProps) {
  // 웹: iframe 이 보내는 window message 수신
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onMessage = (e: MessageEvent) => {
      const r = parseShopPostcodeMessage(e.data);
      if (r) {
        onSelect(r);
        return;
      }
      if (isShopPostcodeErrorMessage(e.data)) onError?.('load_failed');
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [onSelect, onError]);

  if (Platform.OS === 'web') {
    return (
      <View style={[styles.box, { height }]} testID="shop-postcode-frame">
        {React.createElement('iframe', {
          src: SHOP_POSTCODE_PAGE_URL,
          title: '주소 검색',
          allow: 'clipboard-write',
          style: {
            width: '100%',
            height: '100%',
            border: '0',
            borderRadius: 14,
            backgroundColor: '#FFFFFF',
          },
        })}
      </View>
    );
  }

  return (
    <View style={[styles.box, { height }]} testID="shop-postcode-webview">
      <WebView
        source={{ uri: SHOP_POSTCODE_PAGE_URL }}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        allowsInlineMediaPlayback
        setSupportMultipleWindows={false}
        onMessage={(e: { nativeEvent?: { data?: unknown } }) => {
          const raw = e?.nativeEvent?.data;
          const r = parseShopPostcodeMessage(raw);
          if (r) {
            onSelect(r);
            return;
          }
          if (isShopPostcodeErrorMessage(raw)) onError?.('load_failed');
        }}
        onError={() => onError?.('webview_error')}
        onHttpError={() => onError?.('http_error')}
        style={styles.web}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    width: '100%',
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
  },
  web: { flex: 1, backgroundColor: '#FFFFFF' },
});
