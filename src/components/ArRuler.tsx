import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useKeepAwake } from 'expo-keep-awake';
import { StatusBar } from 'expo-status-bar';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/PressableScale';
import { ToolGuideSheet, useToolGuide } from '@/components/ToolGuideSheet';
import {
  formatMeasureMeters,
  measureSegments,
  type MeasurePoint3D,
} from '@/domain/walkScan';
import {
  getWalkCaptureView,
  isArWorldTrackingSupported,
  isWalkNativeAvailable,
  type WalkCaptureRef,
  type WalkStatusEvent,
} from '../../modules/laim-walk';
import { colors, radius, sp, themedStyles, type, useThemeVersion } from '@/theme/tokens';

/**
 * AR 줄자 — 화면 가운데 조준점으로 raycast(ARWorldTracking .estimatedPlane) 해 두 점 사이 거리를 재는 도구.
 * 네이티브(LaimWalk 모듈 빌드 21+)의 measureAtCenter / undoMeasure / resetMeasure 를 쓴다.
 * 거리 계산 표시는 src/domain/walkScan.ts 의 순수 함수로 한다.
 */

export function ArRulerTool({
  autoOpen = false,
  onClosed,
}: {
  /** 도구 메뉴에서 바로 열 때: 열리자마자 AR 카메라 화면을 띄운다 (처음 안내는 라우트가 먼저 보여 준 뒤 autoOpen) */
  autoOpen?: boolean;
  /** AR 화면을 닫았을 때 (도구 전체 화면 라우트가 도구 메뉴로 돌아가는 데 쓴다) */
  onClosed?: () => void;
} = {}) {
  useThemeVersion();
  const [open, setOpen] = useState(autoOpen);
  const nativeAvailable = useMemo(() => isWalkNativeAvailable(), []);
  const arSupported = useMemo(() => isArWorldTrackingSupported(), []);

  useEffect(() => {
    if (autoOpen) setOpen(true);
  }, [autoOpen]);

  const closeModal = () => {
    setOpen(false);
    onClosed?.();
  };

  return (
    <View style={{ gap: sp.md }}>
      <View style={styles.card}>
        <View style={styles.headRow}>
          <Text style={styles.cardTitle}>AR 줄자</Text>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>AR</Text>
          </View>
        </View>
        <Text style={styles.cardSub}>
          카메라 화면 가운데 조준점을 벽·바닥에 맞춰 두 지점을 찍으면 그사이 거리를 cm·m 로 알려 줘요. 가구·문틀·타일
          줄눈처럼 재고 싶은 곳에 조준점을 대고 [점 찍기]를 누르세요.
        </Text>
        <Text style={styles.hintText}>
          ARKit 평면 추정으로 재는 값이라 오차가 몇 cm 생길 수 있어요. 정밀 발주 치수는 실측 줄자로 한 번 더 확인해 주세요.
        </Text>
        <PressableScale
          onPress={() => setOpen(true)}
          style={styles.openBtn}
          haptic="medium"
          disabled={!nativeAvailable}
        >
          <Ionicons name="scan-outline" size={18} color={colors.onLime} />
          <Text style={styles.openBtnText}>
            {!nativeAvailable ? '새 빌드(21)에서 열려요' : !arSupported ? '이 기기는 AR 측정을 지원하지 않아요' : 'AR 줄자 켜기'}
          </Text>
        </PressableScale>
        {!nativeAvailable ? (
          <Text style={styles.hintText}>AR 줄자 네이티브 기능은 라임 앱 새 빌드(21)에 들어 있어요.</Text>
        ) : null}
      </View>

      {open ? <ArRulerModal onClose={closeModal} /> : null}
    </View>
  );
}

export default ArRulerTool;

function ArRulerModal({ onClose }: { onClose: () => void }) {
  useThemeVersion();
  useKeepAwake();
  const guide = useToolGuide('ruler');
  const CaptureView = useMemo(() => getWalkCaptureView(), []);
  const viewRef = useRef<WalkCaptureRef>(null);
  const [points, setPoints] = useState<MeasurePoint3D[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<WalkStatusEvent | null>(null);
  const [copied, setCopied] = useState(false);

  const segments = useMemo(() => measureSegments(points), [points]);
  const lastSeg = segments.segments.length ? segments.segments[segments.segments.length - 1] : null;

  const onStatus = useCallback((e: { nativeEvent: WalkStatusEvent }) => {
    setStatus(e.nativeEvent);
  }, []);

  const takePoint = useCallback(async () => {
    const ref = viewRef.current;
    if (!ref || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await ref.measureAtCenter();
      if (res.hit && res.points) {
        setPoints(res.points);
        setCopied(false);
      } else {
        const reason = res.reason ?? 'no_surface';
        if (reason === 'no_surface') setMessage('평평한 벽·바닥에 조준점을 맞춰 주세요.');
        else if (reason === 'no_tracking') setMessage('이 기기에서는 AR 측정을 쓸 수 없어요.');
        else setMessage('카메라를 준비하는 중이에요. 잠시 후 다시 눌러 주세요.');
      }
    } catch {
      setMessage('점을 찍지 못했어요. 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }, [busy]);

  const undo = useCallback(async () => {
    const ref = viewRef.current;
    if (!ref || busy) return;
    setMessage(null);
    try {
      const res = await ref.undoMeasure();
      setPoints((prev) => prev.slice(0, Math.max(0, res.count)));
    } catch {
      /* 무시 */
    }
  }, [busy]);

  const reset = useCallback(async () => {
    const ref = viewRef.current;
    if (!ref) return;
    setMessage(null);
    try {
      await ref.resetMeasure();
    } catch {
      /* 무시 */
    }
    setPoints([]);
  }, []);

  const copyResult = useCallback(async () => {
    if (points.length < 2) return;
    const lines: string[] = ['[라임 AR 줄자]'];
    segments.segments.forEach((d, i) => {
      lines.push(`${i + 1}→${i + 2}: ${formatMeasureMeters(d)}`);
    });
    if (segments.segments.length > 1) lines.push(`합계: ${formatMeasureMeters(segments.total)}`);
    lines.push('※ AR 추정 길이 — 정밀 치수는 실물 줄자로 확인');
    try {
      await Clipboard.setStringAsync(lines.join('\n'));
      setCopied(true);
      setMessage('치수를 복사했어요.');
    } catch {
      setMessage('복사하지 못했어요.');
    }
  }, [points.length, segments]);

  if (!CaptureView) return null;

  const picked = points.length;
  const mainValue = lastSeg != null ? formatMeasureMeters(lastSeg) : null;
  const showFallbackNote = status?.message && (status.state === 'fallback' || status.state === 'failed' || status.state === 'denied');

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.root}>
        <StatusBar style="light" />
        <CaptureView
          ref={viewRef}
          active
          mode="measure"
          onStatus={onStatus}
          style={StyleSheet.absoluteFill}
        />

        {/* 조준점 */}
        <View pointerEvents="none" style={styles.crosshairWrap}>
          <View style={styles.crossDot} />
          <View style={styles.crossH} />
          <View style={styles.crossV} />
        </View>

        <SafeAreaView style={styles.topWrap} edges={['top']} pointerEvents="box-none">
          <View style={styles.topBar}>
            <PressableScale onPress={onClose} style={styles.iconBtn} haptic="light">
              <Ionicons name="close" size={22} color="#fff" />
            </PressableScale>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.topTitle}>AR 줄자</Text>
              <Text style={styles.topSub} numberOfLines={1}>
                조준점을 두 지점에 맞춰 [점 찍기]
              </Text>
            </View>
            <PressableScale
              onPress={guide.openManual}
              style={styles.iconBtn}
              haptic="light"
              accessibilityLabel="설명서 보기"
            >
              <Ionicons name="help-circle-outline" size={24} color="#fff" />
            </PressableScale>
          </View>
        </SafeAreaView>

        <SafeAreaView style={styles.bottomWrap} edges={['bottom']} pointerEvents="box-none">
          <View style={styles.sheet}>
            {showFallbackNote ? (
              <Text style={styles.warnText}>
                {status?.state === 'denied' ? '카메라 권한이 필요해요.' : 'AR 추적을 쓸 수 없어 거리 측정이 어려워요.'}
              </Text>
            ) : null}
            <View style={styles.resultRow}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.resultLabel}>
                  {picked === 0
                    ? '아직 찍은 점이 없어요'
                    : picked === 1
                      ? 'A 점을 찍었어요 — 다음 지점을 조준하세요'
                      : `${picked - 1}번째 구간 (A→${String.fromCharCode(65 + Math.min(25, picked - 1))})`}
                </Text>
                <Text style={styles.resultVal}>{mainValue ?? '– –'}</Text>
                {segments.segments.length > 1 ? (
                  <Text style={styles.resultTotal}>합계 {formatMeasureMeters(segments.total)}</Text>
                ) : null}
              </View>
              <View style={styles.countBox}>
                <Text style={styles.countVal}>{picked}</Text>
                <Text style={styles.countLabel}>찍은 점</Text>
              </View>
            </View>

            {segments.segments.length > 0 ? (
              <View style={styles.segList}>
                {segments.segments.slice(-4).map((d, i, arr) => {
                  const idx = segments.segments.length - arr.length + i;
                  return (
                    <Text key={`${idx}-${d}`} style={styles.segRow}>
                      {idx + 1}→{idx + 2} · {formatMeasureMeters(d)}
                    </Text>
                  );
                })}
              </View>
            ) : null}

            {message ? <Text style={styles.message}>{message}</Text> : null}

            <PressableScale onPress={takePoint} style={styles.takeBtn} haptic="medium">
              <Ionicons name="add-circle-outline" size={20} color={colors.onLime} />
              <Text style={styles.takeBtnText}>점 찍기</Text>
            </PressableScale>

            <View style={styles.btnRow}>
              <PressableScale onPress={undo} style={styles.ghostBtn} haptic="light" disabled={picked === 0}>
                <Ionicons name="arrow-undo-outline" size={15} color="#fff" />
                <Text style={styles.ghostBtnText}>되돌리기</Text>
              </PressableScale>
              <PressableScale onPress={reset} style={styles.ghostBtn} haptic="light" disabled={picked === 0}>
                <Ionicons name="refresh" size={15} color="#fff" />
                <Text style={styles.ghostBtnText}>초기화</Text>
              </PressableScale>
              <PressableScale onPress={copyResult} style={styles.ghostBtn} haptic="light" disabled={picked < 2}>
                <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={15} color="#fff" />
                <Text style={styles.ghostBtnText}>{copied ? '복사됨' : '복사'}</Text>
              </PressableScale>
            </View>
          </View>
        </SafeAreaView>
        {guide.manualOpen ? (
          <ToolGuideSheet tool="ruler" mode="manual" onClose={guide.closeManual} />
        ) : null}
      </View>
    </Modal>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.xl,
      padding: sp.lg,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: sp.sm },
    cardTitle: { ...type.cardTitle },
    cardSub: { ...type.small, marginTop: 4 },
    hintText: { ...type.small, color: colors.ink3, marginTop: sp.sm, lineHeight: 18 },
    badge: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    badgeText: { ...type.small, fontSize: 11, fontWeight: '800', color: colors.limeInk },
    openBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      minHeight: 50,
      marginTop: sp.lg,
      borderRadius: radius.md,
      backgroundColor: colors.lime,
    },
    openBtnText: { fontSize: 16, fontWeight: '800', color: colors.onLime },
    root: { flex: 1, backgroundColor: '#0E0F10' },
    crosshairWrap: {
      position: 'absolute',
      left: '50%',
      top: '50%',
      width: 44,
      height: 44,
      marginLeft: -22,
      marginTop: -22,
      alignItems: 'center',
      justifyContent: 'center',
    },
    crossDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: colors.lime,
    },
    crossH: {
      position: 'absolute',
      width: 44,
      height: 2,
      backgroundColor: 'rgba(200,255,62,0.9)',
    },
    crossV: {
      position: 'absolute',
      width: 2,
      height: 44,
      backgroundColor: 'rgba(200,255,62,0.9)',
    },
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
      backgroundColor: 'rgba(14,15,16,0.72)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.18)',
    },
    topTitle: { fontSize: 18, fontWeight: '800', color: '#FFFFFF' },
    topSub: { fontSize: 12.5, fontWeight: '600', color: 'rgba(255,255,255,0.78)', marginTop: 1 },
    bottomWrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
    sheet: {
      marginHorizontal: sp.md,
      marginBottom: sp.sm,
      padding: sp.lg,
      borderRadius: radius.xl,
      backgroundColor: 'rgba(14,15,16,0.9)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.14)',
      gap: 8,
    },
    warnText: { fontSize: 13, fontWeight: '700', color: colors.gold },
    resultRow: { flexDirection: 'row', alignItems: 'center', gap: sp.sm },
    resultLabel: { fontSize: 12.5, fontWeight: '700', color: 'rgba(255,255,255,0.66)' },
    resultVal: { fontSize: 34, lineHeight: 40, fontWeight: '800', color: colors.limeInk },
    resultTotal: { fontSize: 13.5, fontWeight: '700', color: 'rgba(255,255,255,0.8)' },
    countBox: {
      alignItems: 'center',
      minWidth: 62,
      paddingVertical: 6,
      paddingHorizontal: 8,
      borderRadius: radius.md,
      backgroundColor: 'rgba(255,255,255,0.07)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.14)',
    },
    countVal: { fontSize: 20, fontWeight: '800', color: '#FFFFFF' },
    countLabel: { fontSize: 11, fontWeight: '600', color: 'rgba(255,255,255,0.66)' },
    segList: { gap: 2 },
    segRow: { fontSize: 13, fontWeight: '700', color: 'rgba(255,255,255,0.82)' },
    message: { fontSize: 13, fontWeight: '700', color: colors.limeInk },
    takeBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      minHeight: 52,
      marginTop: 4,
      borderRadius: radius.md,
      backgroundColor: colors.lime,
    },
    takeBtnText: { fontSize: 16.5, fontWeight: '800', color: colors.onLime },
    btnRow: { flexDirection: 'row', gap: 8 },
    ghostBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      minHeight: 46,
      borderRadius: radius.md,
      backgroundColor: 'rgba(255,255,255,0.07)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.16)',
    },
    ghostBtnText: { fontSize: 13.5, fontWeight: '800', color: '#FFFFFF' },
  }),
);
