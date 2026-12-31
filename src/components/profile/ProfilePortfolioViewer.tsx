import React, { useCallback, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Modal, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/PressableScale';
import { portfolioCaption } from '@/domain/profileVariant';
import type { PublicPortfolioItem } from '@/domain/publicProfile';
import { GLASS } from '@/theme/spatial';

/**
 * 프로필 포트폴리오 전체 보기 (작업자 포트폴리오 · 업체 시공 사례 · 셀프 결과 사진)
 *
 *  · 「전체 24장 ›」를 누르면 열린다 — 어두운 전체 화면 위 격자
 *  · 본인이면 항목마다 [지우기] → [정말 지울까요? 취소 · 삭제] 두 단계로 확인
 */
export function PortfolioViewer({
  visible,
  title,
  unit,
  total,
  items,
  loading,
  mine,
  captionMode,
  onClose,
  onDelete,
  onAdd,
}: {
  visible: boolean;
  title: string;
  unit: string;
  total: number;
  items: PublicPortfolioItem[];
  loading?: boolean;
  mine: boolean;
  captionMode: boolean;
  onClose: () => void;
  onDelete?: (id: string) => Promise<void> | void;
  onAdd?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const wide = width >= 600;
  const cols = wide ? 3 : 2;
  const maxW = wide ? 720 : width;
  const padH = wide ? 24 : 16;
  const gap = 10;
  const innerW = Math.min(width, maxW) - padH * 2;
  const itemW = Math.floor((innerW - gap * (cols - 1)) / cols);

  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const rows = useMemo(() => {
    const out: PublicPortfolioItem[][] = [];
    for (let i = 0; i < items.length; i += cols) out.push(items.slice(i, i + cols));
    return out;
  }, [items, cols]);

  const pressDelete = useCallback(
    async (id: string) => {
      if (confirmId !== id) {
        setConfirmId(id);
        return;
      }
      setConfirmId(null);
      setBusyId(id);
      try {
        await onDelete?.(id);
      } finally {
        setBusyId(null);
      }
    },
    [confirmId, onDelete],
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="fullScreen" statusBarTranslucent>
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <View style={[styles.header, { maxWidth: maxW, paddingHorizontal: padH }]}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            <Text style={styles.count}>{`전체 ${total}${unit}`}</Text>
          </View>
          {mine && onAdd ? (
            <PressableScale
              onPress={onAdd}
              haptic="selection"
              style={styles.addBtn}
              accessibilityRole="button"
              accessibilityLabel="사진 추가">
              <Ionicons name="add" size={17} color={GLASS.onLime} />
              <Text style={styles.addBtnText}>사진 추가</Text>
            </PressableScale>
          ) : null}
          <PressableScale
            onPress={onClose}
            haptic="selection"
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel="닫기">
            <Ionicons name="close" size={22} color={GLASS.text} />
          </PressableScale>
        </View>

        <ScrollView
          contentContainerStyle={[styles.body, { maxWidth: maxW, paddingHorizontal: padH, paddingBottom: insets.bottom + 28 }]}
          showsVerticalScrollIndicator={false}>
          {loading ? (
            <Text style={styles.hint}>불러오는 중…</Text>
          ) : items.length === 0 ? (
            <View style={styles.emptyBox}>
              <Ionicons name="images-outline" size={32} color={GLASS.text4} />
              <Text style={styles.hint}>아직 올린 사진이 없어요</Text>
            </View>
          ) : (
            <View>
              {rows.map((row, ri) => (
                <View key={ri} style={[styles.row, ri > 0 && { marginTop: gap }]}>
                  {row.map((it) => {
                    const i = items.indexOf(it);
                    const cap = portfolioCaption(it);
                    const confirming = confirmId === it.id;
                    return (
                      <View key={it.id} style={{ width: itemW }}>
                        <Image source={{ uri: it.imageUrl }} style={[styles.img, { width: itemW, height: itemW }]} contentFit="cover" transition={120} />
                        {captionMode || cap ? (
                          <Text style={styles.caption} numberOfLines={2} lineBreakStrategyIOS="hangul-word">
                            {cap || `${title} ${i + 1}`}
                          </Text>
                        ) : (
                          <View style={styles.captionSpacer} />
                        )}
                        {mine ? (
                          <View style={styles.ownerRow}>
                            {confirming ? (
                              <>
                                <Text style={styles.confirmText}>지울까요?</Text>
                                <PressableScale
                                  onPress={() => setConfirmId(null)}
                                  haptic="selection"
                                  style={styles.smallGhost}
                                  accessibilityRole="button"
                                  accessibilityLabel="취소">
                                  <Text style={styles.smallGhostText}>취소</Text>
                                </PressableScale>
                                <PressableScale
                                  onPress={() => void pressDelete(it.id)}
                                  haptic="medium"
                                  disabled={busyId === it.id}
                                  style={styles.smallDanger}
                                  accessibilityRole="button"
                                  accessibilityLabel="삭제 확인">
                                  <Text style={styles.smallDangerText}>{busyId === it.id ? '삭제 중' : '삭제'}</Text>
                                </PressableScale>
                              </>
                            ) : (
                              <PressableScale
                                onPress={() => void pressDelete(it.id)}
                                haptic="selection"
                                style={styles.smallGhost}
                                accessibilityRole="button"
                                accessibilityLabel={`${cap || '사진'} 지우기`}>
                                <Ionicons name="trash-outline" size={13} color={GLASS.text2} />
                                <Text style={styles.smallGhostText}>지우기</Text>
                              </PressableScale>
                            )}
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: GLASS.bg },
  header: {
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 10,
    paddingBottom: 12,
  },
  title: { fontSize: 21, lineHeight: 28, fontWeight: '800', letterSpacing: -0.4, color: GLASS.text },
  count: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: GLASS.text3, marginTop: 1 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: GLASS.lime,
  },
  addBtnText: { fontSize: 13, lineHeight: 18, fontWeight: '800', color: GLASS.onLime },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  body: { width: '100%', alignSelf: 'center', paddingTop: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  img: { borderRadius: 16, backgroundColor: GLASS.inset },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: GLASS.text2, marginTop: 6 },
  captionSpacer: { height: 18, marginTop: 6 },
  ownerRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  confirmText: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: GLASS.text3 },
  smallGhost: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 9,
    height: 28,
    borderRadius: 999,
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  smallGhostText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: GLASS.text2 },
  smallDanger: {
    paddingHorizontal: 10,
    height: 28,
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: GLASS.dangerDim,
    borderWidth: 1,
    borderColor: GLASS.danger,
  },
  smallDangerText: { fontSize: 12, lineHeight: 16, fontWeight: '800', color: GLASS.danger },
  emptyBox: { alignItems: 'center', gap: 10, paddingVertical: 80 },
  hint: { fontSize: 14, lineHeight: 20, color: GLASS.text3, textAlign: 'center' },
});
