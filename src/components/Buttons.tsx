import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';

import { PressableScale } from './PressableScale';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

export type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

/** 라임 주 버튼 (높이 52, 16 Bold) */
export function PrimaryButton({
  label,
  onPress,
  disabled,
  icon,
  style,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  icon?: IoniconName;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={[styles.primary, disabled && styles.disabled, style]}>
      {icon ? <Ionicons name={icon} size={20} color={colors.onLime} style={{ marginRight: 4 }} /> : null}
      <Text style={styles.primaryText}>{label}</Text>
    </PressableScale>
  );
}

/** 고스트(보조) 버튼 — surface2 + 라인 */
export function GhostButton({
  label,
  onPress,
  disabled,
  icon,
  style,
  small,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  icon?: IoniconName;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
}) {
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={[styles.ghost, small && styles.ghostSmall, disabled && styles.disabled, style]}>
      {icon ? <Ionicons name={icon} size={17} color={colors.ink} style={{ marginRight: 3 }} /> : null}
      <Text style={[styles.ghostText, small && { fontSize: 14 }]}>{label}</Text>
    </PressableScale>
  );
}

/** 알약형 필터/선택 칩 (선택 시 라임) */
export function FilterChip({
  label,
  active,
  onPress,
  icon,
  compact,
}: {
  label: string;
  active?: boolean;
  onPress: () => void;
  icon?: IoniconName;
  compact?: boolean;
}) {
  const color = active ? colors.onLime : colors.ink2;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      onPress={onPress}
      haptic="selection"
      pressedScale={0.95}
      style={[
        styles.chip,
        compact && { minHeight: 36, paddingHorizontal: 10, gap: 4 },
        active && { backgroundColor: colors.lime, borderColor: 'transparent' },
      ]}>
      {icon ? <Ionicons name={icon} size={compact ? 14 : 15} color={active ? colors.onLime : colors.ink3} /> : null}
      <Text style={[styles.chipText, compact && { fontSize: 13 }, { color }]} numberOfLines={1}>
        {label}
      </Text>
    </PressableScale>
  );
}

/** 동그란 아이콘 버튼 (뒤로가기 등) */
export function CircleIconButton({
  icon,
  onPress,
  accessibilityLabel,
  variant = 'surface',
  size = 40,
  iconColor,
}: {
  icon: IoniconName;
  onPress: () => void;
  accessibilityLabel: string;
  variant?: 'surface' | 'overlay' | 'plain';
  size?: number;
  iconColor?: string;
}) {
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      hitSlop={8}
      style={[
        styles.circle,
        { width: size, height: size, borderRadius: size / 2 },
        variant === 'surface' && { backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.cardBorder2 },
        variant === 'overlay' && { backgroundColor: 'rgba(14,15,16,0.72)' },
      ]}>
      <Ionicons name={icon} size={Math.round(size * 0.52)} color={iconColor ?? colors.ink} />
    </PressableScale>
  );
}

/** 연한 구분선 */
export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.divider, style]} />;
}

const styles = themedStyles(() => StyleSheet.create({
  primary: {
    minHeight: 52,
    borderRadius: radius.pill,
    backgroundColor: colors.lime,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    paddingHorizontal: 22,
  },
  primaryText: {
    ...type.bodyBold,
    fontSize: 16.5,
    color: colors.onLime,
    letterSpacing: -0.2,
  },
  ghost: {
    minHeight: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.cardBorder2,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    paddingHorizontal: 16,
  },
  ghostSmall: {
    minHeight: 40,
    paddingHorizontal: 12,
  },
  ghostText: {
    ...type.chip,
    fontSize: 15,
    color: colors.ink,
  },
  disabled: {
    opacity: 0.42,
  },
  chip: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  chipText: {
    ...type.chip,
    fontWeight: '700',
  },
  circle: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.line,
  },
}));
