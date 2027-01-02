import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';

import { PressableScale } from './PressableScale';
import { ProcessGlow } from './ProcessGlow';
import { colors, getThemeSkin, isLightSkin, radius, type, themedStyles, useThemeVersion } from '@/theme/tokens';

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
  glass,
  testID,
}: {
  label: string;
  active?: boolean;
  onPress: () => void;
  icon?: IoniconName;
  compact?: boolean;
  /** 웹 스크린샷·자동 점검용 식별자 (2027-01-02) */
  testID?: string;
  /**
   * 유리 톤 칩 — 흐린 유리 바탕 + 1px 얇은 림, 글씨 10.
   * 고르면 라임 꽉 찬 알약 대신 **뒤에서 퍼지는 은은한 라임 빛 + 흰 글씨·아이콘** (2027-01-01 대표님, 구인구직 정렬 줄).
   */
  glass?: boolean;
}) {
  const color = glass ? (active ? colors.limeInk : colors.ink4) : active ? colors.onLime : colors.ink2;
  const iconColor = glass ? (active ? colors.limeInk : colors.ink4) : active ? colors.onLime : colors.ink3;
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      onPress={onPress}
      haptic="selection"
      pressedScale={0.95}
      style={[
        styles.chip,
        compact && { minHeight: 36, paddingHorizontal: 10, gap: 4 },
        glass && styles.chipGlass,
        glass && active && styles.chipGlassOn,
        !glass && active && { backgroundColor: colors.lime, borderColor: 'transparent' },
      ]}>
      {glass && active ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.chipGlowCenter]}>
          <ProcessGlow size={36} />
        </View>
      ) : null}
      {glass && active ? <View pointerEvents="none" style={styles.chipDot} /> : null}
      {icon ? (
        <Ionicons name={icon} size={glass ? 12 : compact ? 14 : 15} color={iconColor} />
      ) : null}
      <Text style={[styles.chipText, compact && { fontSize: 13 }, glass && styles.chipTextGlass, { color }]} numberOfLines={1}>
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
  const themeVersion = useThemeVersion();
  const light = isLightSkin(themeVersion);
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
        // 2027-01-02 재설계 — 라이트 스킨은 사진 위에서도 어두운 원에 묻히지 않게 유리 화이트 원 + 잉크 아이콘
        variant === 'overlay' && (light ? styles.circleOverlayLight : { backgroundColor: 'rgba(14,15,16,0.72)' }),
      ]}>
      <Ionicons name={icon} size={Math.round(size * 0.52)} color={iconColor ?? colors.ink} />
    </PressableScale>
  );
}

/** 연한 구분선 */
export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.divider, style]} />;
}

const styles = themedStyles(() => {
  /** 화이트 라임은 밝은 프로스티드 유리, 나머지는 짙은 다크 유리 */
  const light = getThemeSkin() === 'white-lime';
  return StyleSheet.create({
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
  /** 구인구직 정렬 칩 — 흐린 유리 바탕 + 1px 얇은 유리 림, 납작하게 (글씨 10) */
  chipGlass: {
    minHeight: 30,
    paddingHorizontal: 10,
    gap: 4,
    backgroundColor: light ? 'rgba(255,255,255,0.90)' : 'rgba(9,15,12,0.72)',
    borderColor: light ? 'rgba(46,56,65,0.10)' : 'rgba(200,255,62,0.18)',
    overflow: 'hidden',
  },
  /** 고른 칩 — 라임 림 + 은은한 라임 바탕 + 라임 글씨·점 (비선택은 톤다운 회색) */
  chipGlassOn: {
    borderColor: colors.limeLine,
    backgroundColor: light ? 'rgba(46,56,65,0.08)' : 'rgba(200,255,62,0.14)',
  },
  /** 고른 유리 칩 앞의 작은 라임 점 */
  chipDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.limeInk,
  },
  chipGlowCenter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipTextGlass: {
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  circle: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  /** 라이트 — 유리 화이트 원 + 잉크 아이콘(그림자로 사진 위에서도 떠 보이게) */
  circleOverlayLight: {
    backgroundColor: 'rgba(255,255,255,0.86)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.96)',
    shadowColor: '#2E3841',
    shadowOpacity: 0.16,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.line,
  },
  });
});
