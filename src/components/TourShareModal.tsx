import React, { useCallback, useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Modal, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView as RNWebView } from 'react-native-webview';

import { PressableScale } from '@/components/PressableScale';
import { countLinks, type Tour } from '@/domain/tourStore';
import { uploadTourShare } from '@/utils/tourShareApi';

// react-native-webview 의 플랫폼별 props 타입 충돌을 피하려고 넓은 타입으로 받는다
const WebView = RNWebView as unknown as React.ComponentType<any>;

const LIME = '#C8FF3E';
const ON_LIME = '#0E0F10';

type ShareState = { state: 'idle' | 'busy' | 'done' | 'error'; note?: string; url?: string };

function tap(kind: 'tick' | 'success' | 'warn') {
  if (Platform.OS === 'web') return;
  try {
    if (kind === 'success') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    else if (kind === 'warn') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    else void Haptics.selectionAsync().catch(() => {});
  } catch {
    /* 무시 */
  }
}

/**
 * 투어 공유 링크 만들기 — 투어(지점 여러 개·360° 파노라마·화살표)를 https://laim.co.kr/s/<토큰> 로 올린다.
 *  · 자동 로드뷰가 끝나면 뷰어가 바로 열리므로, 공유는 투어 상세의 「공유 링크 만들기」에서 연다.
 */
export function TourShareModal({ visible, tour, onClose }: { visible: boolean; tour: Tour | null; onClose: () => void }) {
  const [share, setShare] = useState<ShareState>({ state: 'idle' });
  const [copied, setCopied] = useState(false);
  const [webUrl, setWebUrl] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setShare({ state: 'idle' });
      setCopied(false);
      setWebUrl(null);
    }
  }, [visible, tour?.id]);

  const shareLink = useCallback(async () => {
    if (!tour || share.state === 'busy') return;
    tap('tick');
    setShare({ state: 'busy', note: '올리는 중…' });
    try {
      const res = await uploadTourShare(tour, {
        onProgress: (done, total) => setShare((cur) => (cur.state === 'busy' ? { state: 'busy', note: `올리는 중 ${done} / ${total}` } : cur)),
      });
      setShare({ state: 'done', url: res.url });
      tap('success');
    } catch (err) {
      const m = err instanceof Error && err.message ? err.message : '공유 링크를 만들지 못했어요.';
      setShare({ state: 'error', note: m });
      tap('warn');
    }
  }, [share.state, tour]);

  const copyLink = useCallback(async () => {
    if (!share.url) return;
    try {
      await Clipboard.setStringAsync(share.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* 무시 */
    }
  }, [share.url]);

  if (!visible || !tour) return null;

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <StatusBar style="light" />
      <View style={styles.root}>
        <SafeAreaView edges={['top', 'bottom']} style={styles.safe}>
          <View style={styles.topBar}>
            <Text style={styles.title}>공유 링크</Text>
            <PressableScale onPress={onClose} style={styles.closeBtn} haptic="light" accessibilityLabel="닫기">
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </PressableScale>
          </View>

          <View style={styles.body}>
            <View style={styles.card}>
              <Text style={styles.eyebrow}>현장 밖에서 보기</Text>
              <Text style={styles.cardTitle}>{tour.name}</Text>
              <Text style={styles.sub}>
                지점 {tour.spots.length}곳 · 화살표 {countLinks(tour)}개 — 위아래·좌우로 돌려 보고 화살표로 걸어 다니는 360° 링크를 만들어요.
              </Text>
              {share.state !== 'done' ? (
                <PressableScale
                  onPress={() => void shareLink()}
                  style={[styles.primaryBtn, share.state === 'busy' && { opacity: 0.7 }]}
                  haptic="medium"
                  disabled={share.state === 'busy'}
                >
                  {share.state === 'busy' ? (
                    <ActivityIndicator size="small" color={ON_LIME} />
                  ) : (
                    <Ionicons name="link-outline" size={18} color={ON_LIME} />
                  )}
                  <Text style={styles.primaryText}>{share.state === 'busy' ? share.note || '올리는 중…' : '공유 링크 만들기'}</Text>
                </PressableScale>
              ) : null}
              {share.state === 'error' && share.note ? <Text style={styles.errText}>{share.note}</Text> : null}
              {share.state === 'done' && share.url ? (
                <>
                  <View style={styles.linkBox}>
                    <Text style={styles.linkText} selectable>
                      {share.url}
                    </Text>
                  </View>
                  <View style={styles.btnRow}>
                    <PressableScale onPress={() => void copyLink()} style={styles.ghostBtn} haptic="light">
                      <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={16} color="#D9DDE1" />
                      <Text style={styles.ghostText}>{copied ? '복사됨' : '링크 복사'}</Text>
                    </PressableScale>
                    <PressableScale onPress={() => setWebUrl(share.url!)} style={styles.primaryBtn} haptic="medium">
                      <Ionicons name="open-outline" size={16} color={ON_LIME} />
                      <Text style={styles.primaryText}>360° 열어 보기</Text>
                    </PressableScale>
                  </View>
                </>
              ) : null}
            </View>
          </View>
        </SafeAreaView>

        {webUrl ? (
          <View style={styles.webOverlay}>
            <SafeAreaView edges={['top']} style={styles.webTop}>
              <PressableScale onPress={() => setWebUrl(null)} style={styles.closeBtn} haptic="light">
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </PressableScale>
              <Text style={styles.webTopText} numberOfLines={1}>
                360° 로드뷰
              </Text>
              <View style={{ width: 40 }} />
            </SafeAreaView>
            <WebView source={{ uri: webUrl }} originWhitelist={['*']} javaScriptEnabled style={styles.webFull} />
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#050608' },
  safe: { flex: 1 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 8 },
  title: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  closeBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  body: { padding: 16, gap: 14 },
  card: {
    backgroundColor: '#121517',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.28)',
    padding: 20,
    gap: 10,
    alignItems: 'center',
  },
  eyebrow: { color: LIME, fontSize: 12.5, fontWeight: '800', letterSpacing: 0.4 },
  cardTitle: { color: '#FFFFFF', fontSize: 19, fontWeight: '800', textAlign: 'center' },
  sub: { color: '#C9CED4', fontSize: 14.5, fontWeight: '600', textAlign: 'center', lineHeight: 21 },
  errText: { color: '#FF8072', fontSize: 13.5, fontWeight: '700', textAlign: 'center' },
  btnRow: { flexDirection: 'row', gap: 10, width: '100%' },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 52,
    paddingHorizontal: 18,
    borderRadius: 999,
    backgroundColor: LIME,
  },
  primaryText: { color: ON_LIME, fontSize: 16, fontWeight: '800' },
  ghostBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 52,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  ghostText: { color: '#D9DDE1', fontSize: 15.5, fontWeight: '800' },
  linkBox: { width: '100%', padding: 12, borderRadius: 14, backgroundColor: 'rgba(200,255,62,0.08)', borderWidth: 1, borderColor: 'rgba(200,255,62,0.35)' },
  linkText: { color: LIME, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  webOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#050608' },
  webTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 6, backgroundColor: '#050608' },
  webTopText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  webFull: { flex: 1, backgroundColor: '#050608' },
});
