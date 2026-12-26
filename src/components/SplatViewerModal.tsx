import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Modal, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView as RNWebView, type WebViewMessageEvent } from 'react-native-webview';
import { PressableScale } from '@/components/PressableScale';
import { splatViewerUrl, viewerErrorText, type ViewerDim } from '@/domain/walkScan';
import { colors, radius, sp, themedStyles, type, useThemeVersion } from '@/theme/tokens';

// react-native-webview 의 iOS/Android/Windows props 교집합 타입이 서로 충돌해 `never` 로 좁혀지는
// 타입 선언 문제가 있어, JSX 에서만 넓은 컴포넌트 타입으로 받는다 (런타임은 그대로 RNWebView).
const WebView = RNWebView as unknown as React.ComponentType<any>;

/**
 * SplatViewerModal — 걷기 스캔 3D(가우시안 스플래트) 뷰어 (전체화면 WebView)
 *
 *  · laim.co.kr/splat/viewer.html?job=<id> 를 WebView 로 연다 (WebGL2 뷰어, CDN 의존 0).
 *  · 드래그: 둘러보기 · 두 손가락 위아래: 앞으로 걷기 · 핀치: 확대 · ▲▼◀▶: 이동(바라보는 방향으로 걷기 → 계단·경사 가능)
 *  · 뷰어 안 [치수] 패널: 두 지점 재기(눈금 보정으로 m 환산) · 이름으로 묻기(붙여 준 RoomPlan 실측 치수)
 *  · 여기 상단/하단 버튼: 닫기 · 다시 찍기 · 물량 계산기로
 */

type Props = {
  visible: boolean;
  jobId: string | null;
  /** 뷰어의 '이름으로 묻기'에 붙일 실측 치수(RoomPlan 스캔 요약에서 뽑음) */
  dims?: ViewerDim[];
  onClose: () => void;
  onRetake?: () => void;
  onGoCalc?: () => void;
};

type ViewState = 'loading' | 'loaded' | 'error';

export function SplatViewerModal({ visible, jobId, dims, onClose, onRetake, onGoCalc }: Props) {
  useThemeVersion();
  const webRef = useRef<any>(null);
  const [viewState, setViewState] = useState<ViewState>('loading');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const dimsRef = useRef<ViewerDim[]>(dims ?? []);

  useEffect(() => {
    dimsRef.current = dims ?? [];
  }, [dims]);

  useEffect(() => {
    if (!visible) return;
    setViewState('loading');
    setErrorText(null);
    setReloadKey(0);
  }, [visible, jobId]);

  const injectDims = useCallback(() => {
    const json = JSON.stringify(dimsRef.current ?? []);
    // 문자열에 줄바꿈이 있으면 injectJavaScript 가 깨질 수 있어 이스케이프한다
    const safe = json.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n');
    webRef.current?.injectJavaScript(
      `try { window.LaimSplatViewer && window.LaimSplatViewer.setDims(JSON.parse('${safe}')); } catch (e) {} true;`,
    );
  }, []);

  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      let msg: { type?: string; message?: string } | null = null;
      try {
        msg = JSON.parse(event.nativeEvent.data) as { type?: string; message?: string };
      } catch {
        return;
      }
      if (!msg) return;
      if (msg.type === 'ready') {
        injectDims();
        return;
      }
      if (msg.type === 'loaded') {
        setViewState('loaded');
        setErrorText(null);
        return;
      }
      if (msg.type === 'error') {
        setErrorText(viewerErrorText(msg.message));
        setViewState('error');
      }
    },
    [injectDims],
  );

  const retry = () => {
    setErrorText(null);
    setViewState('loading');
    setReloadKey((k) => k + 1);
  };

  const uri = jobId ? splatViewerUrl(jobId) : 'about:blank';

  return (
    <Modal
      visible={visible && !!jobId}
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        <StatusBar style="light" />
        <WebView
          key={`${jobId}-${reloadKey}`}
          ref={webRef}
          source={{ uri }}
          style={styles.web}
          originWhitelist={['*']}
          javaScriptEnabled
          domStorageEnabled
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          onMessage={onMessage}
          onError={() => {
            setErrorText('3D 뷰어를 불러오지 못했어요. 네트워크를 확인해 주세요.');
            setViewState('error');
          }}
          onHttpError={(e: { nativeEvent: { statusCode?: number } }) => {
            if (e.nativeEvent?.statusCode && e.nativeEvent.statusCode >= 400) {
              setErrorText('3D 뷰어를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.');
              setViewState('error');
            }
          }}
        />

        {/* 상단 바 — 오버레이 */}
        <SafeAreaView style={styles.topWrap} edges={['top']} pointerEvents="box-none">
          <View style={styles.topBar}>
            <PressableScale onPress={onClose} style={styles.iconBtn} haptic="light">
              <Ionicons name="close" size={22} color={colors.ink} />
            </PressableScale>
            <View style={styles.titleWrap}>
              <Text style={styles.title} numberOfLines={1}>
                3D 공간 보기
              </Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                카메라로 걸어 들어가듯 둘러보세요
              </Text>
            </View>
            {onRetake ? (
              <PressableScale onPress={onRetake} style={styles.retakeBtn} haptic="light">
                <Ionicons name="refresh" size={15} color={colors.ink} />
                <Text style={styles.retakeText}>다시 찍기</Text>
              </PressableScale>
            ) : (
              <View style={styles.iconBtn} />
            )}
          </View>
        </SafeAreaView>

        {/* 하단 — 물량 계산기로 */}
        {onGoCalc ? (
          <SafeAreaView style={styles.bottomWrap} edges={['bottom']} pointerEvents="box-none">
            <PressableScale onPress={onGoCalc} style={styles.calcBtn} haptic="medium">
              <Ionicons name="calculator-outline" size={17} color={colors.limeInk} />
              <Text style={styles.calcText}>물량 계산기로</Text>
            </PressableScale>
          </SafeAreaView>
        ) : null}

        {/* 불러오는 중 */}
        {viewState === 'loading' ? (
          <View style={styles.centerWrap} pointerEvents="none">
            <View style={styles.loadCard}>
              <ActivityIndicator color={colors.lime} />
              <Text style={styles.loadText}>3D 장면 불러오는 중…</Text>
              <Text style={styles.loadSub}>처음에는 몇 초 걸릴 수 있어요</Text>
            </View>
          </View>
        ) : null}

        {/* 오류 */}
        {viewState === 'error' ? (
          <View style={styles.centerWrap}>
            <View style={styles.errorCard}>
              <Ionicons name="alert-circle-outline" size={26} color={colors.danger} />
              <Text style={styles.errorText}>{errorText ?? '3D 장면을 열지 못했어요.'}</Text>
              <View style={styles.errorRow}>
                <PressableScale onPress={retry} style={styles.errorBtn} haptic="light">
                  <Text style={styles.errorBtnText}>다시 시도</Text>
                </PressableScale>
                <PressableScale onPress={onClose} style={styles.errorBtn} haptic="light">
                  <Text style={styles.errorBtnText}>닫기</Text>
                </PressableScale>
                {onRetake ? (
                  <PressableScale onPress={onRetake} style={styles.errorBtn} haptic="light">
                    <Text style={styles.errorBtnText}>다시 찍기</Text>
                  </PressableScale>
                ) : null}
              </View>
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: '#0c0f13' },
    web: { flex: 1, backgroundColor: '#0c0f13' },
    topWrap: { position: 'absolute', left: 0, right: 0, top: 0 },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: sp.sm,
      paddingHorizontal: sp.md,
      paddingTop: sp.sm,
      paddingBottom: sp.sm,
    },
    iconBtn: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(16,20,26,0.78)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.14)',
    },
    titleWrap: { flex: 1, minWidth: 0 },
    title: { fontSize: 17, fontWeight: '800', color: '#f4f6f8' },
    subtitle: { fontSize: 12, fontWeight: '600', color: '#aab4c0', marginTop: 1 },
    retakeBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      minHeight: 44,
      paddingHorizontal: 12,
      borderRadius: 22,
      backgroundColor: 'rgba(16,20,26,0.78)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.14)',
    },
    retakeText: { fontSize: 13.5, fontWeight: '700', color: '#f4f6f8' },
    bottomWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
    calcBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      minHeight: 46,
      paddingHorizontal: 18,
      marginBottom: sp.md,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(16,20,26,0.82)',
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    calcText: { fontSize: 14.5, fontWeight: '800', color: colors.limeInk },
    centerWrap: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: sp.lg,
    },
    loadCard: {
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: sp.lg,
      paddingVertical: sp.lg,
      borderRadius: radius.lg,
      backgroundColor: 'rgba(16,20,26,0.88)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.14)',
    },
    loadText: { fontSize: 15, fontWeight: '800', color: '#f4f6f8' },
    loadSub: { fontSize: 12, fontWeight: '600', color: '#aab4c0' },
    errorCard: {
      alignSelf: 'stretch',
      alignItems: 'center',
      gap: 10,
      padding: sp.lg,
      borderRadius: radius.lg,
      backgroundColor: 'rgba(16,20,26,0.94)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.14)',
    },
    errorText: { ...type.body, fontSize: 15, color: '#f4f6f8', textAlign: 'center', lineHeight: 21 },
    errorRow: { flexDirection: 'row', gap: sp.sm, marginTop: 4, flexWrap: 'wrap', justifyContent: 'center' },
    errorBtn: {
      minHeight: 42,
      paddingHorizontal: 14,
      borderRadius: radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(255,255,255,0.08)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.16)',
    },
    errorBtnText: { fontSize: 14, fontWeight: '800', color: '#f4f6f8' },
  }),
);
