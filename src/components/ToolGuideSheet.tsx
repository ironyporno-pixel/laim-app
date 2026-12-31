import React, { useCallback, useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/PressableScale';
import { loadToolGuideSeen, markToolGuideSeen } from '@/domain/toolGuideStorage';
import {
  guideLines,
  shouldShowFirstGuide,
  type GuideSeenMap,
  type ToolId,
} from '@/domain/toolsCatalog';
import { colors, radius, sp, themedStyles, useThemeVersion } from '@/theme/tokens';

/**
 * 도구 처음 안내(반투명 가이드 시트) · ? 설명서 시트
 *
 *  · 각 도구를 처음 열 때만 first 안내(2~4줄)가 화면 아래를 반투명으로 덮고 올라온다. [확인]을 누르면 다시 안 뜬다.
 *  · 상단 ? 버튼으로 언제든 같은 도구의 설명서(4~8줄 + 주의 한 줄)를 다시 열 수 있다.
 *  · 보았는지는 AsyncStorage(toolGuideStorage.ts)에 도구별로 저장한다.
 *  · RN Modal 로 띄우므로 카메라 레벨·AR 줄자처럼 자체 풀스크린 Modal 위에도 겹쳐 뜬다.
 */

export function useToolGuide(id: ToolId) {
  /** null = 저장소에서 읽는 중 */
  const [seen, setSeen] = useState<GuideSeenMap | null>(null);
  const [firstDismissed, setFirstDismissed] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    // 도구가 바뀔 때(예: 3D 스캔 → 물량 계산으로 교체) 이전 도구의 안내 상태를 초기화한다
    setSeen(null);
    setFirstDismissed(false);
    setManualOpen(false);
    loadToolGuideSeen().then((map) => {
      if (alive) setSeen(map);
    });
    return () => {
      alive = false;
    };
  }, [id]);

  const ready = seen !== null;
  const firstOpen = ready && !firstDismissed && shouldShowFirstGuide(seen, id);

  const confirmFirst = useCallback(() => {
    setFirstDismissed(true);
    if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
    markToolGuideSeen(id)
      .then(setSeen)
      .catch(() => {});
  }, [id]);

  const openManual = useCallback(() => {
    if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
    setManualOpen(true);
  }, []);

  const closeManual = useCallback(() => setManualOpen(false), []);

  return { ready, firstOpen, manualOpen, confirmFirst, openManual, closeManual };
}

export function ToolGuideSheet({
  tool,
  mode,
  onClose,
  visible = true,
}: {
  tool: ToolId;
  mode: 'first' | 'manual';
  onClose: () => void;
  visible?: boolean;
}) {
  useThemeVersion();
  const insets = useSafeAreaInsets();
  const { title, lines, caution } = guideLines(tool, mode);
  const first = mode === 'first';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="안내 닫기" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + sp.xl }]}>
          <View style={styles.headRow}>
            <View style={styles.badge}>
              <Ionicons
                name={first ? 'sparkles' : 'book-outline'}
                size={13}
                color={colors.limeInk}
              />
              <Text style={styles.badgeText}>{first ? '처음 안내' : '설명서'}</Text>
            </View>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
          </View>

          <ScrollView
            style={styles.lineScroll}
            contentContainerStyle={styles.lineBox}
            showsVerticalScrollIndicator={false}>
            {lines.map((line, i) => (
              <View key={`line-${i}`} style={styles.lineRow}>
                <View style={styles.bullet} />
                <Text style={styles.lineText}>{line}</Text>
              </View>
            ))}
            <View style={styles.cautionRow}>
              <Ionicons name="alert-circle-outline" size={18} color={colors.limeInk} />
              <Text style={styles.cautionText}>{caution}</Text>
            </View>
          </ScrollView>

          <PressableScale onPress={onClose} style={styles.okBtn} haptic="medium" pressedScale={0.98}>
            <Text style={styles.okBtnText}>{first ? '확인' : '닫기'}</Text>
          </PressableScale>
        </View>
      </View>
    </Modal>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: 'rgba(0,0,0,0.62)', justifyContent: 'flex-end' },
    sheet: {
      width: '100%',
      maxWidth: 760,
      alignSelf: 'center',
      backgroundColor: colors.surface,
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      borderTopWidth: 1.5,
      borderColor: colors.limeLine,
      paddingHorizontal: sp.xl,
      paddingTop: sp.xl,
      maxHeight: '72%',
      gap: sp.md,
    },
    headRow: { flexDirection: 'row', alignItems: 'center', gap: sp.sm },
    badge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    badgeText: { fontSize: 12.5, fontWeight: '800', color: colors.limeInk },
    title: { flex: 1, fontSize: 20, lineHeight: 27, fontWeight: '800', color: colors.ink },
    lineScroll: { flexGrow: 0 },
    lineBox: { gap: 10, paddingVertical: 2 },
    lineRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    bullet: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.lime, marginTop: 8 },
    lineText: { flex: 1, fontSize: 16, lineHeight: 24, fontWeight: '600', color: colors.ink },
    cautionRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      marginTop: 4,
      paddingTop: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.line2,
    },
    cautionText: { flex: 1, fontSize: 14.5, lineHeight: 21, fontWeight: '600', color: colors.ink3 },
    okBtn: {
      minHeight: 54,
      borderRadius: radius.pill,
      backgroundColor: colors.lime,
      alignItems: 'center',
      justifyContent: 'center',
    },
    okBtnText: { fontSize: 18, fontWeight: '800', color: colors.onLime },
  }),
);
