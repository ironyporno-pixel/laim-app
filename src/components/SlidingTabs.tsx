import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  LayoutChangeEvent,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  View,
  ViewStyle,
  type ScrollViewInstance,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { PressableScale } from './PressableScale';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

export interface SlidingTabOption<K extends string> {
  key: K;
  label: string;
  /** 스크린리더 라벨 (없으면 label 사용) */
  accessibilityLabel?: string;
}

interface Props<K extends string> {
  options: SlidingTabOption<K>[];
  value: K;
  onChange: (key: K) => void;
  /** pill: 라임 알약 하이라이트가 미끄러짐 / underline: 라임 밑줄이 미끄러짐 */
  variant?: 'pill' | 'underline';
  /** 가로 스크롤 (공정 칩 17개처럼 항목이 많을 때) */
  scrollable?: boolean;
  /** 트랙(바깥 컨테이너) 스타일 */
  style?: StyleProp<ViewStyle>;
  /** 각 탭 스타일 — flex: 1 을 주면 균등 너비 */
  tabStyle?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  activeTextStyle?: StyleProp<TextStyle>;
  /** 접근성 role — 기본 tab */
  role?: 'tab' | 'button';
  /** 탭 사이 간격 */
  gap?: number;
}

/** 선택 표시가 스프링으로 스르륵 미끄러지는 공용 탭/칩 바 */
const INDICATOR_SPRING = { damping: 18, stiffness: 230, mass: 0.75 };

export function SlidingTabs<K extends string>({
  options,
  value,
  onChange,
  variant = 'pill',
  scrollable = false,
  style,
  tabStyle,
  textStyle,
  activeTextStyle,
  role = 'tab',
  gap = 4,
}: Props<K>) {
  const layoutsRef = useRef<Record<string, { x: number; w: number }>>({});
  const placedRef = useRef(false);
  const [tick, setTick] = useState(0);
  const scrollRef = useRef<ScrollViewInstance>(null);

  const indicatorX = useSharedValue(0);
  const indicatorW = useSharedValue(0);
  const indicatorOpacity = useSharedValue(0);

  const placeIndicator = useCallback(
    (animate: boolean) => {
      const l = layoutsRef.current[value];
      if (!l) return;
      if (animate && placedRef.current) {
        indicatorX.value = withSpring(l.x, INDICATOR_SPRING);
        indicatorW.value = withSpring(l.w, INDICATOR_SPRING);
      } else {
        indicatorX.value = l.x;
        indicatorW.value = l.w;
      }
      if (!placedRef.current) {
        placedRef.current = true;
        indicatorOpacity.value = withTiming(1, { duration: 120 });
      }
    },
    [indicatorOpacity, indicatorW, indicatorX, value],
  );

  useEffect(() => {
    placeIndicator(true);
    if (scrollable) {
      const l = layoutsRef.current[value];
      if (l) scrollRef.current?.scrollTo({ x: Math.max(0, l.x - 64), animated: true });
    }
  }, [value, tick, scrollable, placeIndicator]);

  const onTabLayout = useCallback((key: string, e: LayoutChangeEvent) => {
    const { x, width } = e.nativeEvent.layout;
    layoutsRef.current[key] = { x, w: width };
    setTick((t) => t + 1);
  }, []);

  const indicatorStyle = useAnimatedStyle(() => ({
    opacity: indicatorOpacity.value,
    width: indicatorW.value,
    transform: [{ translateX: indicatorX.value }],
  }));

  const content = (
    <>
      <Animated.View
        pointerEvents="none"
        testID="sliding-indicator"
        style={[
          styles.indicator,
          variant === 'underline' ? styles.indicatorUnderline : styles.indicatorPill,
          indicatorStyle,
        ]}
      />
      {options.map((opt) => {
        const active = opt.key === value;
        const label = opt.accessibilityLabel ?? opt.label;
        return (
          <PressableScale
            key={opt.key}
            onPress={() => onChange(opt.key)}
            haptic="selection"
            pressedScale={0.96}
            onLayout={(e) => onTabLayout(opt.key, e)}
            style={[styles.tab, tabStyle]}
            accessibilityRole={role}
            accessibilityState={{ selected: active }}
            accessibilityLabel={label}>
            <Text
              style={[
                styles.text,
                textStyle,
                variant === 'pill' && active && { color: colors.onLime },
                variant === 'underline' && active && { color: colors.ink },
                active && activeTextStyle,
              ]}
              numberOfLines={1}>
              {opt.label}
            </Text>
          </PressableScale>
        );
      })}
    </>
  );

  if (scrollable) {
    return (
      <View style={[styles.track, variant === 'underline' && styles.trackBare, style]}>
        <ScrollView
          ref={scrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.row, { gap }]}>
          {content}
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={[styles.track, variant === 'underline' && styles.trackBare, style]}>
      <View style={[styles.row, { gap }]}>{content}</View>
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  track: {
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    padding: 4,
  },
  trackBare: {
    backgroundColor: 'transparent',
    borderWidth: 0,
    padding: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
  },
  indicator: {
    position: 'absolute',
    left: 0,
    backgroundColor: colors.lime,
  },
  indicatorPill: {
    top: 0,
    bottom: 0,
    borderRadius: radius.pill,
  },
  indicatorUnderline: {
    bottom: 0,
    height: 3,
    borderRadius: 2,
  },
  tab: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    ...type.chip,
    fontWeight: '700',
    color: colors.ink2,
  },
}));
