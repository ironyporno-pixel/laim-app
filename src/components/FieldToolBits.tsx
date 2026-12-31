import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';

import { PressableScale } from '@/components/PressableScale';
import { colors, radius, sp, themedStyles, useThemeVersion } from '@/theme/tokens';

/**
 * 새 현장 도구(배관·전선 지도 · 하자 검수 · 영수증 지출 · 규격 체커 · 자재 카운터)가 함께 쓰는 공용 조각.
 *  · 카드 · 안내 상자 · 큰 버튼 · 글 입력칸만 담는다(색은 전부 테마 토큰 → 스킨 3종 대비 통과).
 */

export function ToolCard({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  useThemeVersion();
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionHead({ title, right }: { title: string; right?: string }) {
  useThemeVersion();
  return (
    <View style={styles.headRow}>
      <Text style={styles.headTitle}>{title}</Text>
      {right ? <Text style={styles.headRight}>{right}</Text> : null}
    </View>
  );
}

export function NoticeBox({ text, icon = 'information-circle-outline' }: { text: string; icon?: keyof typeof Ionicons.glyphMap }) {
  useThemeVersion();
  return (
    <View style={styles.noticeBox}>
      <Ionicons name={icon} size={19} color={colors.limeInk} />
      <Text style={styles.noticeText}>{text}</Text>
    </View>
  );
}

export function WarnBox({ text, icon = 'warning-outline' }: { text: string; icon?: keyof typeof Ionicons.glyphMap }) {
  useThemeVersion();
  return (
    <View style={styles.warnBox}>
      <Ionicons name={icon} size={19} color={colors.danger} />
      <Text style={styles.warnText}>{text}</Text>
    </View>
  );
}

export function ActionBtn({
  label,
  icon,
  onPress,
  kind = 'soft',
  disabled,
  style,
}: {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  kind?: 'primary' | 'soft' | 'ghost';
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  useThemeVersion();
  const iconColor = disabled ? colors.ink4 : kind === 'primary' ? colors.onLime : colors.limeInk;
  const textStyle =
    kind === 'primary' ? styles.btnTextPrimary : kind === 'ghost' ? styles.btnTextGhost : styles.btnTextSoft;
  return (
    <PressableScale
      onPress={disabled ? undefined : onPress}
      style={[
        styles.btn,
        kind === 'primary' && styles.btnPrimary,
        kind === 'ghost' && styles.btnGhost,
        disabled && styles.btnOff,
        style,
      ]}
      haptic={disabled ? 'none' : 'light'}
      pressedScale={0.97}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
    >
      {icon ? <Ionicons name={icon} size={18} color={iconColor} /> : null}
      <Text style={[textStyle, disabled && styles.btnTextOff]} numberOfLines={1}>
        {label}
      </Text>
    </PressableScale>
  );
}

export function ToolField({
  label,
  value,
  onChange,
  placeholder,
  multiline,
  keyboardType,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  multiline?: boolean;
  keyboardType?: 'default' | 'number-pad' | 'decimal-pad' | 'numeric';
  maxLength?: number;
}) {
  useThemeVersion();
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.ink4}
        keyboardType={keyboardType ?? 'default'}
        multiline={multiline}
        maxLength={maxLength}
        style={[styles.input, multiline && styles.inputMulti]}
      />
    </View>
  );
}

export function EmptyBox({ icon = 'add-circle-outline', text }: { icon?: keyof typeof Ionicons.glyphMap; text: string }) {
  useThemeVersion();
  return (
    <View style={styles.emptyBox}>
      <Ionicons name={icon} size={26} color={colors.ink3} />
      <Text style={styles.emptyText}>{text}</Text>
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: sp.lg,
      gap: sp.md,
    },
    headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: sp.sm },
    headTitle: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: colors.ink, flexShrink: 1 },
    headRight: { fontSize: 13.5, fontWeight: '700', color: colors.limeInk },

    noticeBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      paddingVertical: sp.md,
      paddingHorizontal: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    noticeText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.limeInk },

    warnBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      paddingVertical: sp.md,
      paddingHorizontal: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    warnText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '700', color: colors.ink },

    btn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      minHeight: 50,
      paddingHorizontal: 14,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    btnPrimary: { backgroundColor: colors.lime, borderColor: colors.lime },
    btnGhost: { backgroundColor: colors.inset, borderColor: colors.cardBorder },
    btnOff: { opacity: 0.5 },
    btnTextSoft: { fontSize: 15.5, fontWeight: '800', color: colors.limeInk },
    btnTextPrimary: { fontSize: 16, fontWeight: '800', color: colors.onLime },
    btnTextGhost: { fontSize: 14.5, fontWeight: '800', color: colors.ink2 },
    btnTextOff: { color: colors.ink4 },

    fieldWrap: { gap: 5 },
    fieldLabel: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: colors.ink3 },
    input: {
      minHeight: 48,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 12,
      paddingVertical: 8,
      color: colors.ink,
      fontSize: 16.5,
      fontWeight: '700',
    },
    inputMulti: { minHeight: 84, textAlignVertical: 'top' },

    emptyBox: {
      alignItems: 'center',
      gap: sp.sm,
      paddingVertical: sp.xl,
      paddingHorizontal: sp.lg,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.cardBorder2,
      backgroundColor: colors.boxBg,
    },
    emptyText: { fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.ink3, textAlign: 'center' },
  }),
);
