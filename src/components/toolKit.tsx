import React from 'react';
import * as Haptics from 'expo-haptics';
import { Platform, StyleSheet, Text, TextInput, View } from 'react-native';

import { PressableScale } from '@/components/PressableScale';
import { colors, radius, sp, themedStyles, type } from '@/theme/tokens';

/**
 * 현장 도구 공용 UI 부품 · 스타일 — 계산 도구(CalcTools)와 3D 스캔(ScanTool)이 함께 쓴다.
 * (원래 (tabs)/tools.tsx 안에 있던 것을 도구 화면 분리와 함께 옮겨 왔다)
 */

export const TILE_SIZES = [
  { label: '600×600', tw: 600, th: 600 },
  { label: '300×600', tw: 300, th: 600 },
  { label: '600×1200', tw: 600, th: 1200 },
  { label: '800×800', tw: 800, th: 800 },
];


export function parseNum(v: string, fallback = 0): number {
  const n = Number(String(v).replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? n : fallback;
}

export function won(n: number): string {
  return `${Math.round(n).toLocaleString('ko-KR')}원`;
}

export function tapHaptic() {
  if (Platform.OS !== 'web') {
    Haptics.selectionAsync().catch(() => {});
  }
}

/* 공용 UI 부품 */
export function Field({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        placeholderTextColor={colors.ink4}
        style={styles.input}
      />
    </View>
  );
}

export function Chip({ label, active, onPress, compact }: { label: string; active: boolean; onPress: () => void; compact?: boolean }) {
  return (
    <PressableScale
      onPress={() => {
        tapHaptic();
        onPress();
      }}
      style={[styles.chip, compact && styles.chipCompact, active && styles.chipOn]}
      haptic="light"
    >
      <Text style={[styles.chipText, active && styles.chipTextOn]}>{label}</Text>
    </PressableScale>
  );
}

export function SumCell({ val, label }: { val: string; label: string }) {
  return (
    <View style={styles.sumCell}>
      <Text style={styles.sumVal}>{val}</Text>
      <Text style={styles.sumLabel}>{label}</Text>
    </View>
  );
}

export function ResultRow({ name, note, val, last }: { name: string; note: string; val: string; last?: boolean }) {
  return (
    <View style={[styles.resRow, !last && styles.resRowBorder]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.resName}>{name}</Text>
        <Text style={styles.resNote}>{note}</Text>
      </View>
      <Text style={styles.resVal}>{val}</Text>
    </View>
  );
}


export const toolStyles = themedStyles(() =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    header: { paddingHorizontal: sp.lg, paddingTop: sp.sm, paddingBottom: sp.md },
    title: { ...type.screenTitle },
    sub: { ...type.sub, marginTop: 2 },
    tabScroll: { flexGrow: 0 },
    tabRow: { paddingHorizontal: sp.lg, gap: sp.sm, paddingBottom: sp.md },
    tabPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 14,
      minHeight: 40,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    tabPillOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    tabLabel: { ...type.chip, fontSize: 13.5, color: colors.ink3 },
    tabLabelOn: { color: colors.onLime },
    body: { paddingHorizontal: sp.lg, paddingBottom: 110, gap: sp.md },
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
    countText: { ...type.chip, color: colors.limeInk },
    row2: { flexDirection: 'row', gap: sp.sm, marginTop: sp.sm },
    row3: { flexDirection: 'row', gap: sp.sm, marginTop: sp.sm },
    fieldLabel: { ...type.small, fontWeight: '600', color: colors.ink3, marginTop: sp.md, marginBottom: 6 },
    input: {
      minHeight: 46,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 12,
      color: colors.ink,
      fontSize: 16,
      fontWeight: '700',
    },
    chipRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
    chip: {
      flex: 1,
      minWidth: 62,
      minHeight: 38,
      borderRadius: radius.sm,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 8,
    },
    chipCompact: { flex: 0, minWidth: 52 },
    chipOn: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    chipText: { ...type.small, fontWeight: '700', color: colors.ink2 },
    chipTextOn: { color: colors.limeInk },
    bigBox: {
      marginTop: sp.lg,
      padding: sp.lg,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardAccent,
      alignItems: 'center',
    },
    bigLabel: { ...type.small, color: colors.ink3 },
    bigVal: { fontSize: 28, lineHeight: 34, fontWeight: '800', color: colors.limeInk, marginTop: 4 },
    bigNote: { ...type.small, color: colors.ink2, marginTop: 4 },
    sumBox: {
      marginTop: sp.lg,
      paddingVertical: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      flexDirection: 'row',
      alignItems: 'center',
    },
    sumCell: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
    sumVal: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: colors.limeInk },
    sumLabel: { ...type.small, marginTop: 2 },
    sumDiv: { width: 1, height: 28, backgroundColor: colors.line },
    resRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, gap: sp.md },
    resRowBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
    resName: { ...type.bodyBold, fontSize: 15 },
    resNote: { ...type.small, marginTop: 2 },
    resVal: { fontSize: 17, fontWeight: '800', color: colors.limeInk },
    hintText: { ...type.small, color: colors.ink3, marginTop: sp.md, lineHeight: 18 },
    dictCatRow: { gap: 6, marginTop: sp.md, paddingBottom: 4 },
    dictItem: { paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
    dictTerm: { fontSize: 16, fontWeight: '800', color: colors.limeInk },
    dictBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: colors.inset },
    dictBadgeText: { ...type.small, fontSize: 11, color: colors.ink2 },
    dictMean: { ...type.body, fontSize: 14, lineHeight: 20, marginTop: 4 },
    dictEx: { ...type.small, color: colors.ink3, marginTop: 4, lineHeight: 18 },
    dictTip: { ...type.small, color: colors.limeInk, marginTop: 4, fontWeight: '600' },
    scanBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      minHeight: 50,
      marginTop: sp.lg,
      borderRadius: radius.pill,
      backgroundColor: colors.lime,
    },
    scanBtnText: { fontSize: 16, fontWeight: '800', color: colors.onLime },
    scanDoneWrap: { marginTop: sp.md, gap: sp.sm },
    scanMetaRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 4,
    },
    scanMetaText: { ...type.small, fontWeight: '700', color: colors.ink2 },
    scanMetaDot: { ...type.small, color: colors.ink4 },
    scanHeightNote: {
      ...type.small,
      fontSize: 12,
      lineHeight: 17,
      fontWeight: '600',
      color: colors.ink2,
      textAlign: 'center',
      marginTop: 2,
    },
    shortWallToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      minHeight: 42,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.line,
    },
    shortWallToggleText: { ...type.small, fontSize: 12.5, fontWeight: '700', color: colors.ink2 },
    scanTable: {
      paddingHorizontal: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    scanActionRow: { flexDirection: 'row', gap: sp.sm, marginTop: 4 },
    scanSubBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 44,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 10,
    },
    scanSubBtnPrimary: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    scanSubBtnFull: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 42,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    scanSubBtnText: { ...type.small, fontSize: 13.5, fontWeight: '700', color: colors.ink2 },
    scanSubBtnTextPrimary: { ...type.small, fontSize: 13.5, fontWeight: '800', color: colors.limeInk },
    planBox: { gap: sp.sm },
    planHeadRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: sp.sm },
    planTitle: { ...type.chip, fontSize: 14, color: colors.ink },
    planCap: { ...type.small, fontSize: 11.5, color: colors.ink3, flexShrink: 1, textAlign: 'right' },
    scanBridgeBox: { gap: sp.sm, marginTop: 4 },
    scanBridgeBtn: { minHeight: 46 },
    seedBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: sp.sm,
      marginTop: sp.md,
      paddingVertical: 10,
      paddingHorizontal: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    seedTitle: { ...type.small, fontSize: 13, fontWeight: '800', color: colors.limeInk },
    seedText: { ...type.small, fontSize: 12, color: colors.ink2, marginTop: 2, lineHeight: 17 },
    seedClear: {
      minHeight: 34,
      paddingHorizontal: 10,
      borderRadius: radius.sm,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    seedClearText: { ...type.small, fontSize: 12, fontWeight: '700', color: colors.ink2 },
    seedGrid: {
      marginTop: sp.md,
      paddingVertical: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      flexDirection: 'row',
      alignItems: 'center',
    },
    seedCell: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
    seedCellVal: { fontSize: 17, lineHeight: 23, fontWeight: '800', color: colors.ink },
    seedCellLabel: { ...type.small, fontSize: 11, marginTop: 2, textAlign: 'center' },
    /* 3D 스캔 저장 목록 (자동 저장 · 이름/층수 수정 · 보내기 · 삭제) */
    savedToast: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      alignSelf: 'flex-start',
      marginTop: sp.sm,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    savedToastText: { ...type.small, fontSize: 12.5, fontWeight: '800', color: colors.limeInk },
    walkBadge: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    walkBadgeText: { ...type.small, fontSize: 11, fontWeight: '800', color: colors.limeInk },
    savedList: { gap: sp.sm, marginTop: sp.md },
    savedItem: {
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      overflow: 'hidden',
    },
    savedItemOn: { borderColor: colors.limeLine },
    savedItemMain: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: sp.sm,
      paddingHorizontal: sp.md,
      paddingVertical: 12,
      minHeight: 64,
    },
    savedNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    savedName: { ...type.bodyBold, fontSize: 15.5, flexShrink: 1 },
    savedFloorTag: {
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    savedFloorTagText: { fontSize: 11.5, fontWeight: '800', color: colors.limeInk },
    savedDate: { ...type.small, fontSize: 11.5, marginTop: 2 },
    savedMetaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 4, rowGap: 2, marginTop: 3 },
    savedMetaPiece: { ...type.small, fontSize: 12.5, fontWeight: '600', color: colors.ink2 },
    savedActions: {
      flexDirection: 'row',
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.line,
    },
    savedActionBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      minHeight: 42,
    },
    savedActionText: { ...type.small, fontSize: 12.5, fontWeight: '700', color: colors.ink2 },
    savedActionTextDanger: { color: colors.danger },
    savedPanel: {
      gap: sp.sm,
      paddingHorizontal: sp.md,
      paddingTop: sp.sm,
      paddingBottom: sp.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.line,
    },
    savedPanelLabel: { ...type.small, fontWeight: '600', color: colors.ink3, marginBottom: -2 },
    savedEmpty: { alignItems: 'center', gap: 6, paddingVertical: sp.xl },
    savedEmptyText: { ...type.small, color: colors.ink3 },
    scanOpenHead: { flexDirection: 'row', alignItems: 'center', gap: sp.sm },
    scanOpenLabel: { ...type.small, fontSize: 11.5, color: colors.ink3 },
    scanOpenName: { ...type.bodyBold, fontSize: 15.5, marginTop: 1 },
    scanOpenClose: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      minHeight: 34,
      paddingHorizontal: 10,
      borderRadius: radius.sm,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    scanOpenCloseText: { ...type.small, fontSize: 12, fontWeight: '700', color: colors.ink2 },
    /* 스캔 항목 모드 태그 (도면 / 실제 질감) */
    savedModeTag: {
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    savedModeTagText: { fontSize: 11, fontWeight: '700', color: colors.ink3 },
    /* 원격 공유 링크 (「링크 공유」 · 빌드 25) */
    shareLinkBox: {
      gap: sp.sm,
      padding: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    shareLinkLabel: { ...type.small, fontSize: 12, fontWeight: '800', color: colors.limeInk },
    shareLinkUrl: { ...type.small, fontSize: 12.5, color: colors.ink, lineHeight: 18 },
    shareLinkHint: { ...type.small, fontSize: 11.5, color: colors.ink3, lineHeight: 17 },
    /* 현장 사진 · 360° 파노라마 */
    photoBox: {
      gap: sp.sm,
      marginTop: 4,
      padding: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    photoRow: { gap: sp.sm, paddingVertical: 2 },
    photoThumbWrap: { width: 92, height: 92 },
    photoThumbBtn: {
      width: 92,
      height: 92,
      borderRadius: radius.md,
      overflow: 'hidden',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    photoThumb: { width: '100%', height: '100%' },
    photoPanoTag: {
      position: 'absolute',
      left: 5,
      top: 5,
      paddingHorizontal: 6,
      paddingVertical: 1,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(14,15,16,0.78)',
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    photoPanoTagText: { fontSize: 10.5, fontWeight: '800', color: colors.limeInk },
    photoDel: {
      position: 'absolute',
      right: -6,
      top: -6,
      width: 24,
      height: 24,
      borderRadius: 999,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(14,15,16,0.92)',
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    photoAddRow: { flexDirection: 'row', gap: sp.sm },
    photoAddBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 42,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    photoAddText: { ...type.small, fontSize: 13, fontWeight: '800', color: colors.ink2 },
  }),
);

/** 공용 부품(Field · Chip · SumCell · ResultRow)이 쓰는 별칭 */
const styles = toolStyles;

