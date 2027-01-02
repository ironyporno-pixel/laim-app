import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { PressableScale } from './PressableScale';
import { TAB_HEADER_BAR } from './TabTopHeader';
import type { IoniconName } from './Buttons';
import {
  DOCK_SIDE,
  TAB_FAB_SIZE,
  WRITE_MENU_METRICS,
  writeMenuColumnHeight,
} from '@/domain/plusMenuLayout';
import {
  WRITE_FAB_MOTION,
  WRITE_FAB_ROW_COUNT,
  closeScaleSteps,
  penOpacity,
  ringOpacity,
  ringScale,
  rowDelayMs,
  xOpacity,
  type CloseScaleStep,
} from '@/domain/writeFabMotion';
import { useJobsBoard } from '@/store/JobsBoardStore';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { colors, themedStyles } from '@/theme/tokens';

/**
 * 탭 공통 글쓰기 FAB (2026-12-30 모션 A안 '가벼운 팝' — 대표님 선택)
 *
 *  · 하단 도크(6칸) 바로 위 오른쪽에 뜨는 둥근 라임 글쓰기 버튼(48).
 *  · 구인구직·커뮤니티 탭에서만 그린다 (TabBar 가 `tabHasWriteFab` 로 조건부 렌더 — 2026-12-30 대표님 지시).
 *    홈·도구·채팅·마이 탭에서는 이 컴포넌트 자체를 그리지 않는다.
 *  · 탭마다 하는 일이 다르다:
 *      - 커뮤니티 탭  → 커뮤니티 글쓰기 (WriteSheet)
 *      - 구인구직 탭  → 구인 보드면 구인 글쓰기(/register) · 구직 보드면 구직 글쓰기(/seeker)
 *      - 그 밖의 탭(3줄 메뉴) 코드는 남겨 두지만 이제 도달하지 않는다 — 예전엔 홈·도구·채팅·마이에서
 *        누르면 FAB 위로 3줄 메뉴(구인·구직·커뮤니티 글쓰기)가 올라왔다.
 *  · 모션(스펙 `downloads/laim-fab-motion-spec.md` · 값은 `@/domain/writeFabMotion`):
 *      FAB 스케일 1→0.88→1.085→0.985→1.0 · 라임 링 물결 한 번(24→68) · 글로우 펄스 ·
 *      펜↔X 90° 회전 크로스페이드 · 3줄 메뉴 아래에서 스프링으로 올라오기 · 스크림 · 닫힘 220ms 되감기.
 *  · 전부 transform·opacity 만 움직인다. 새 네이티브 모듈 없이 reanimated + expo-linear-gradient 만 쓴다(무료 OTA).
 *  · '동작 줄이기'(useReduceMotion)면 모션 없이 즉시 열고 닫는다.
 */

type MenuRow = {
  key: 'register' | 'seeker' | 'community';
  label: string;
  sub: string;
  icon: IoniconName;
};

const MENU_ROWS: MenuRow[] = [
  { key: 'register', label: '구인 글쓰기', sub: '일할 사람을 찾고 있어요', icon: 'briefcase-outline' },
  { key: 'seeker', label: '구직 글쓰기', sub: '일을 찾고 있어요', icon: 'person-outline' },
  { key: 'community', label: '커뮤니티 글쓰기', sub: '현장 이야기를 나눠요', icon: 'create-outline' },
];

const M = WRITE_FAB_MOTION;
const ROW_STEP = WRITE_MENU_METRICS.rowHeight + WRITE_MENU_METRICS.rowGap;
const MENU_COLUMN_HEIGHT = writeMenuColumnHeight();
const RING_DIAMETER = M.ring.radiusTo * 2;

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const easeOutCubic = Easing.out(Easing.cubic);
const easeInOutCubic = Easing.inOut(Easing.cubic);
const EASE_OUT_QUAD = Easing.out(Easing.quad);
const EASE_IN_OUT_CUBIC = Easing.inOut(Easing.cubic);
const EASE_IN_CUBIC = Easing.in(Easing.cubic);
const EASE_IN_QUAD = Easing.in(Easing.quad);

function closeEasing(name: CloseScaleStep['easing']) {
  if (name === 'inOutCubic') return EASE_IN_OUT_CUBIC;
  if (name === 'inCubic') return EASE_IN_CUBIC;
  return EASE_IN_QUAD;
}

/** 3줄 메뉴 한 줄의 모션 값 — 아래에서 살짝 튀어 오른다 (translateY 14→0, scale 0.955→1, opacity 0→1) */
function useRowMotion() {
  const y = useSharedValue<number>(M.rows.fromY);
  const scale = useSharedValue<number>(M.rows.fromScale);
  const opacity = useSharedValue(0);
  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: y.value }, { scale: scale.value }],
  }));
  return useMemo(() => ({ y, scale, opacity, style }), [y, scale, opacity, style]);
}

function fireFabHaptic() {
  if (Platform.OS === 'web') return;
  try {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  } catch {
    /* 햅틱을 지원하지 않는 기기·웹에서는 조용히 넘어간다 */
  }
}

export function WriteFab({
  tabName,
  bottom,
  onCommunityWrite,
  onRegister,
  onSeeker,
}: {
  /** 지금 보고 있는 탭 라우트 이름 (home · jobs · community · tools · chats · my) */
  tabName: string;
  /** 도크 바로 위 — tabFabBottom(insets.bottom) */
  bottom: number;
  onCommunityWrite: () => void;
  onRegister: () => void;
  onSeeker: () => void;
}) {
  const board = useJobsBoard();
  const reduceMotion = useReduceMotion();
  const insets = useSafeAreaInsets();
  const [menuOpen, setMenuOpen] = useState(false);

  // 모달 밖 FAB·모달 안 FAB 이 같은 shared value 를 함께 쓴다 (둘 중 하나만 화면에 보인다)
  const fabScale = useSharedValue(1);
  // 링 진행률 — 1 이면 투명(대기), 0 에서 시작해 1 로 퍼진다
  const ringProgress = useSharedValue(1);
  const glowOpacity = useSharedValue(0);
  const glowScale = useSharedValue(1);
  const iconMorph = useSharedValue(0); // 0 = 펜, 1 = X
  const scrimProgress = useSharedValue(0); // 0~1 → × 0.64

  const rowA = useRowMotion();
  const rowB = useRowMotion();
  const rowC = useRowMotion();
  const rowMotions = [rowA, rowB, rowC];

  const headY = useSharedValue<number>(M.head.fromY);
  const headOpacity = useSharedValue(0);
  const headStyle = useAnimatedStyle(() => ({
    opacity: headOpacity.value,
    transform: [{ translateY: headY.value }],
  }));

  const fabScaleStyle = useAnimatedStyle(() => ({ transform: [{ scale: fabScale.value }] }));
  const glowStyle = useAnimatedStyle(() => ({
    opacity: glowOpacity.value,
    transform: [{ scale: glowScale.value }],
  }));
  const ringStyle = useAnimatedStyle(() => ({
    opacity: ringOpacity(ringProgress.value),
    transform: [{ scale: ringScale(ringProgress.value) }],
  }));
  const scrimStyle = useAnimatedStyle(() => ({
    opacity: scrimProgress.value * M.scrim.maxOpacity,
  }));
  const penIconStyle = useAnimatedStyle(() => {
    const p = iconMorph.value;
    return {
      opacity: penOpacity(p),
      transform: [{ rotate: `${M.icon.rotateDeg * p}deg` }, { scale: 1 - 0.35 * p }],
    };
  });
  const xIconStyle = useAnimatedStyle(() => {
    const p = iconMorph.value;
    return {
      opacity: xOpacity(p),
      transform: [{ rotate: `${-M.icon.rotateDeg * (1 - p)}deg` }, { scale: 0.55 + 0.45 * p }],
    };
  });

  // 열림·닫힘 타이머·플래그 (state 는 다시 그리기용, 실제 판단은 ref 로)
  const menuVisibleRef = useRef(false);
  const closingRef = useRef(false);
  const openStartedRef = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** 닫힌 상태(1.0 · 펜 · 투명)로 되돌린다 */
  const resetMotion = useCallback(() => {
    cancelAnimation(fabScale);
    cancelAnimation(ringProgress);
    cancelAnimation(glowOpacity);
    cancelAnimation(glowScale);
    cancelAnimation(iconMorph);
    cancelAnimation(scrimProgress);
    cancelAnimation(headY);
    cancelAnimation(headOpacity);
    fabScale.value = 1;
    ringProgress.value = 1;
    glowOpacity.value = 0;
    glowScale.value = 1;
    iconMorph.value = 0;
    scrimProgress.value = 0;
    for (const r of rowMotions) {
      cancelAnimation(r.y);
      cancelAnimation(r.scale);
      cancelAnimation(r.opacity);
      r.y.value = M.rows.fromY;
      r.scale.value = M.rows.fromScale;
      r.opacity.value = 0;
    }
    headY.value = M.head.fromY;
    headOpacity.value = 0;
  }, [fabScale, ringProgress, glowOpacity, glowScale, iconMorph, scrimProgress, headY, headOpacity, rowA, rowB, rowC]);

  /** 열린 상태(메뉴·X·스크림)로 애니메이션 없이 — 동작 줄이기용 */
  const setOpenInstant = useCallback(() => {
    fabScale.value = 1;
    iconMorph.value = 1;
    scrimProgress.value = 1;
    for (const r of rowMotions) {
      r.y.value = 0;
      r.scale.value = 1;
      r.opacity.value = 1;
    }
    headY.value = 0;
    headOpacity.value = 1;
  }, [fabScale, iconMorph, scrimProgress, headY, headOpacity, rowA, rowB, rowC]);

  /** A안 '가벼운 팝' — FAB 스케일 + 링 물결 한 번 + 글로우 펄스 */
  const playPop = useCallback(() => {
    const f = M.scaleFrames;
    const e = [EASE_OUT_QUAD, easeOutCubic, easeInOutCubic, easeInOutCubic];
    cancelAnimation(fabScale);
    fabScale.value = f[0].scale;
    fabScale.value = withSequence(
      withTiming(f[1].scale, { duration: f[1].atMs - f[0].atMs, easing: e[0] }),
      withTiming(f[2].scale, { duration: f[2].atMs - f[1].atMs, easing: e[1] }),
      withTiming(f[3].scale, { duration: f[3].atMs - f[2].atMs, easing: e[2] }),
      withTiming(f[4].scale, { duration: f[4].atMs - f[3].atMs, easing: e[3] }),
    );

    cancelAnimation(ringProgress);
    ringProgress.value = 0;
    ringProgress.value = withDelay(
      M.ring.delayMs,
      withTiming(1, { duration: M.ring.durationMs, easing: Easing.linear }),
    );

    cancelAnimation(glowOpacity);
    cancelAnimation(glowScale);
    glowOpacity.value = 0;
    glowOpacity.value = withSequence(
      withTiming(M.glow.peakOpacity, { duration: M.glow.peakMs, easing: Easing.linear }),
      withTiming(M.glow.midOpacity, {
        duration: M.glow.midMs - M.glow.peakMs,
        easing: Easing.linear,
      }),
      withTiming(0, { duration: M.glow.endMs - M.glow.midMs, easing: Easing.linear }),
    );
    glowScale.value = 1;
    glowScale.value = withTiming(M.glow.scaleTo, {
      duration: M.glow.scaleMs,
      easing: easeOutCubic,
    });
  }, [fabScale, ringProgress, glowOpacity, glowScale]);

  /** 메뉴가 열릴 때 — 팝 + 아이콘 펜→X + 스크림 + 3줄 스프링 + 머리말 */
  const playOpen = useCallback(() => {
    playPop();

    cancelAnimation(iconMorph);
    iconMorph.value = withDelay(
      M.icon.delayMs,
      withTiming(1, { duration: M.icon.durationMs, easing: easeOutCubic }),
    );

    cancelAnimation(scrimProgress);
    scrimProgress.value = withDelay(
      M.scrim.delayMs,
      withTiming(1, { duration: M.scrim.durationMs, easing: easeOutCubic }),
    );

    const rowSpring = { stiffness: M.rows.stiffness, damping: M.rows.damping, mass: 1 };
    for (let i = 0; i < WRITE_FAB_ROW_COUNT; i++) {
      const r = rowMotions[i];
      const d = rowDelayMs(i);
      cancelAnimation(r.y);
      cancelAnimation(r.scale);
      cancelAnimation(r.opacity);
      r.y.value = withDelay(d, withSpring(0, rowSpring));
      r.scale.value = withDelay(d, withSpring(1, rowSpring));
      r.opacity.value = withDelay(
        Math.max(0, d - M.rows.fadeLeadMs),
        withTiming(1, { duration: M.rows.fadeMs, easing: Easing.linear }),
      );
    }

    cancelAnimation(headY);
    cancelAnimation(headOpacity);
    headY.value = withDelay(
      M.head.delayMs,
      withSpring(0, { stiffness: M.head.stiffness, damping: M.head.damping, mass: 1 }),
    );
    headOpacity.value = withDelay(
      M.head.fadeDelayMs,
      withTiming(1, { duration: M.head.fadeMs, easing: Easing.linear }),
    );
  }, [playPop, fabScale, ringProgress, glowOpacity, glowScale, iconMorph, scrimProgress, headY, headOpacity, rowA, rowB, rowC]);

  /** 모달이 실제로 화면에 오르면 시작 (onShow). 혹시 onShow 가 늦거나 안 와도 120ms 뒤 시작한다 */
  const startOpen = useCallback(() => {
    if (openStartedRef.current || reduceMotion) return;
    if (!menuVisibleRef.current || closingRef.current) return;
    openStartedRef.current = true;
    playOpen();
  }, [playOpen, reduceMotion]);

  /** 닫힘 — 220ms 되감기 (스케일 역재생 · X→펜 · 메뉴 아래로 · 스크림 해제). 링·글로우는 표시하지 않는다 */
  const closeMenu = useCallback(
    (after?: () => void) => {
      if (!menuVisibleRef.current) {
        after?.();
        return;
      }
      if (closingRef.current) return;
      if (reduceMotion) {
        menuVisibleRef.current = false;
        resetMotion();
        setMenuOpen(false);
        after?.();
        return;
      }
      closingRef.current = true;
      openStartedRef.current = true; // 대기 중인 안전 시작 타이머를 막는다

      cancelAnimation(ringProgress);
      ringProgress.value = 1; // 투명도 0
      cancelAnimation(glowOpacity);
      glowOpacity.value = withTiming(0, { duration: 80, easing: Easing.linear });

      cancelAnimation(fabScale);
      fabScale.value = withSequence(
        ...closeScaleSteps().map((s) =>
          withTiming(s.toScale, { duration: s.durationMs, easing: closeEasing(s.easing) }),
        ),
      );

      cancelAnimation(iconMorph);
      iconMorph.value = withTiming(0, { duration: M.closeMs, easing: easeInOutCubic });

      cancelAnimation(scrimProgress);
      scrimProgress.value = withTiming(0, { duration: M.closeMs, easing: easeInOutCubic });

      for (const r of rowMotions) {
        cancelAnimation(r.y);
        cancelAnimation(r.scale);
        cancelAnimation(r.opacity);
        r.y.value = withTiming(M.rows.fromY, { duration: M.closeMs, easing: easeInOutCubic });
        r.scale.value = withTiming(M.rows.fromScale, { duration: M.closeMs, easing: easeInOutCubic });
        r.opacity.value = withTiming(0, { duration: M.closeMs - 20, easing: easeInOutCubic });
      }
      cancelAnimation(headY);
      cancelAnimation(headOpacity);
      headY.value = withTiming(M.head.fromY, { duration: M.closeMs, easing: easeInOutCubic });
      headOpacity.value = withTiming(0, { duration: M.closeMs - 20, easing: easeInOutCubic });

      closeTimer.current = setTimeout(() => {
        closeTimer.current = null;
        closingRef.current = false;
        menuVisibleRef.current = false;
        resetMotion();
        setMenuOpen(false);
        after?.();
      }, M.closeMs);
    },
    [reduceMotion, resetMotion, fabScale, ringProgress, glowOpacity, iconMorph, scrimProgress, headY, headOpacity, rowA, rowB, rowC],
  );

  /** 애니메이션 없이 바로 닫기 (탭 이동·언마운트) */
  const hardClose = useCallback(() => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
    closingRef.current = false;
    menuVisibleRef.current = false;
    openStartedRef.current = false;
    resetMotion();
    setMenuOpen(false);
  }, [resetMotion]);

  // 탭을 옮기면 열려 있던 메뉴는 바로 닫는다
  useEffect(() => {
    hardClose();
  }, [tabName, hardClose]);

  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );

  // onShow 가 오지 않는 경우를 대비한 안전 시작 타이머
  useEffect(() => {
    if (!menuOpen || reduceMotion) return;
    const t = setTimeout(startOpen, 120);
    return () => clearTimeout(t);
  }, [menuOpen, reduceMotion, startOpen]);

  const primary = tabName === 'community' ? 'community' : tabName === 'jobs' ? board : 'menu';

  const handleFab = useCallback(() => {
    if (primary === 'community') {
      if (!reduceMotion) playPop();
      onCommunityWrite();
      return;
    }
    if (primary === 'jobs') {
      if (!reduceMotion) playPop();
      onRegister();
      return;
    }
    if (primary === 'seekers') {
      if (!reduceMotion) playPop();
      onSeeker();
      return;
    }
    // 메뉴 탭 — 닫힌 상태에서 시작해 모달이 오르면(onShow) 모션을 재생한다
    resetMotion();
    openStartedRef.current = false;
    closingRef.current = false;
    menuVisibleRef.current = true;
    if (reduceMotion) setOpenInstant();
    setMenuOpen(true);
  }, [primary, reduceMotion, playPop, resetMotion, setOpenInstant, onCommunityWrite, onRegister, onSeeker]);

  const pick = useCallback(
    (key: MenuRow['key']) => {
      const run =
        key === 'register' ? onRegister : key === 'seeker' ? onSeeker : onCommunityWrite;
      closeMenu(run);
    },
    [closeMenu, onCommunityWrite, onRegister, onSeeker],
  );

  const fabLabel =
    primary === 'community'
      ? '커뮤니티 글쓰기'
      : primary === 'jobs'
        ? '구인 글쓰기'
        : primary === 'seekers'
          ? '구직 글쓰기'
          : '글쓰기 메뉴 열기';
  return (
    <>
      {!menuOpen ? (
        <View style={[styles.fabAnchor, { bottom }]} pointerEvents="box-none">
          <Animated.View style={[styles.fabScaler, fabScaleStyle]} pointerEvents="box-none">
            {/* FAB 그림자 — 라임 글로우(0 0 22px) + 아래 검은 그림자 */}
            <View pointerEvents="none" style={styles.fabSpark} />
            <AnimatedPressable
              testID="write-fab"
              onPress={handleFab}
              onPressIn={fireFabHaptic}
              style={styles.fabBtn}
              accessibilityRole="button"
              accessibilityLabel={fabLabel}>
              {/* 2027-01-02 대표님 지시 — 어느 탭이든 위에 연필(create-outline), 아래 작게 한글 「글쓰기」 세로 배치 */}
              <Ionicons name="create-outline" size={M.iconSize} color={colors.onLime} />
              <Text style={styles.fabText} numberOfLines={1}>
                글쓰기
              </Text>
            </AnimatedPressable>
          </Animated.View>
          {/* 링 물결 · 글로우 펄스 (누름 순간에만 나타난다) */}
          <Animated.View pointerEvents="none" style={[styles.glowPulse, glowStyle]} />
          <Animated.View pointerEvents="none" style={[styles.ring, ringStyle]} />
        </View>
      ) : null}

      {/* 3줄 메뉴 — 투명 모달이라 화면 전체를 덮고, 바깥을 누르면 닫힌다 */}
      <Modal
        visible={menuOpen}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={() => closeMenu()}
        onShow={startOpen}>
        <View style={styles.modalRoot}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => closeMenu()}
            accessibilityRole="button"
            accessibilityLabel="글쓰기 메뉴 닫기"
          />

          {/* 스크림 — 앱바(54) 아래부터 화면 바닥까지 */}
          <Animated.View
            pointerEvents="none"
            style={[styles.scrim, { top: insets.top + TAB_HEADER_BAR }, scrimStyle]}
          />

          <View
            testID="write-fab-menu"
            style={[
              styles.menuColumn,
              { bottom: bottom + TAB_FAB_SIZE + WRITE_MENU_METRICS.gapAboveFab },
            ]}
            pointerEvents="box-none">
            <Animated.View
              pointerEvents="none"
              style={[
                styles.headChip,
                { bottom: MENU_COLUMN_HEIGHT + WRITE_MENU_METRICS.headGap },
                headStyle,
              ]}>
              <Text style={styles.headText}>어디에 글을 올릴까요?</Text>
            </Animated.View>

            {MENU_ROWS.map((row, i) => (
              <Animated.View
                key={row.key}
                style={[
                  styles.rowCard,
                  { bottom: (MENU_ROWS.length - 1 - i) * ROW_STEP },
                  rowMotions[i].style,
                ]}>
                <LinearGradient
                  colors={['rgba(15,25,18,0.97)', 'rgba(9,14,11,0.98)']}
                  start={{ x: 0.5, y: 0 }}
                  end={{ x: 0.5, y: 1 }}
                  style={styles.rowGrad}
                  pointerEvents="none"
                />
                <PressableScale
                  onPress={() => pick(row.key)}
                  haptic="selection"
                  pressedScale={0.97}
                  style={styles.rowBtn}
                  accessibilityRole="button"
                  accessibilityLabel={row.label}>
                  <View style={styles.rowIcon}>
                    <Ionicons
                      name={row.icon}
                      size={WRITE_MENU_METRICS.rowIconGlyph}
                      color={colors.limeInk}
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.rowLabel} numberOfLines={1}>
                      {row.label}
                    </Text>
                    <Text style={styles.rowSub} numberOfLines={1}>
                      {row.sub}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={17} color={colors.ink4} />
                </PressableScale>
              </Animated.View>
            ))}
          </View>

          {/* 열렸을 때 FAB 자리 — 펜이 X 로 90° 돌며 바뀐다 */}
          <View style={[styles.fabAnchor, { bottom }]} pointerEvents="box-none">
            <Animated.View style={[styles.fabScaler, fabScaleStyle]} pointerEvents="box-none">
              <View pointerEvents="none" style={styles.fabSpark} />
              <AnimatedPressable
                testID="write-fab-close"
                onPress={() => closeMenu()}
                onPressIn={fireFabHaptic}
                style={styles.fabBtn}
                accessibilityRole="button"
                accessibilityLabel="글쓰기 메뉴 닫기">
                <Animated.View style={[styles.iconLayer, penIconStyle]}>
                  <Ionicons name="create-outline" size={M.iconSize} color={colors.onLime} />
                </Animated.View>
                <Animated.View style={[styles.iconLayer, xIconStyle]}>
                  <Ionicons name="close" size={M.iconSize} color={colors.onLime} />
                </Animated.View>
              </AnimatedPressable>
            </Animated.View>
            <Animated.View pointerEvents="none" style={[styles.glowPulse, glowStyle]} />
            <Animated.View pointerEvents="none" style={[styles.ring, ringStyle]} />
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    /** FAB 자리(48×48) — 링·글로우는 이 상자 밖으로 퍼진다 */
    fabAnchor: {
      position: 'absolute',
      right: DOCK_SIDE,
      width: TAB_FAB_SIZE,
      height: TAB_FAB_SIZE,
      zIndex: 14,
    },
    fabScaler: {
      width: TAB_FAB_SIZE,
      height: TAB_FAB_SIZE,
    },
    /** FAB 테두리 라임 글로우 — 0 0 22px rgba(200,255,62,0.42) */
    fabSpark: {
      position: 'absolute',
      left: 0,
      top: 0,
      width: TAB_FAB_SIZE,
      height: TAB_FAB_SIZE,
      borderRadius: TAB_FAB_SIZE / 2,
      backgroundColor: colors.lime,
      shadowColor: colors.lime,
      shadowOpacity: 0.42,
      shadowRadius: 22,
      shadowOffset: { width: 0, height: 0 },
    },
    fabBtn: {
      width: TAB_FAB_SIZE,
      height: TAB_FAB_SIZE,
      borderRadius: TAB_FAB_SIZE / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.lime,
      shadowColor: '#000000',
      shadowOpacity: 0.5,
      shadowRadius: 18,
      shadowOffset: { width: 0, height: 8 },
      elevation: 16,
    },
    /** FAB 안 아래 글자 — 연필 아래 「글쓰기」 (10.5pt 800 · 라임 위 검정) */
    fabText: {
      fontSize: 10.5,
      lineHeight: 12,
      fontWeight: '800',
      letterSpacing: -0.3,
      color: colors.onLime,
      marginTop: -1,
    },
    /** 글로우 펄스 — 0 → 0.55 → 0.24 → 0, 스케일 1 → 1.55 */
    glowPulse: {
      position: 'absolute',
      left: 0,
      top: 0,
      width: TAB_FAB_SIZE,
      height: TAB_FAB_SIZE,
      borderRadius: TAB_FAB_SIZE / 2,
      backgroundColor: 'rgba(200,255,62,0.45)',
      shadowColor: colors.lime,
      shadowOpacity: 1,
      shadowRadius: 20,
      shadowOffset: { width: 0, height: 0 },
    },
    /** 라임 링 물결 — 기본 지름 136(반지름 68), scale 로 24→68 을 만든다 */
    ring: {
      position: 'absolute',
      left: (TAB_FAB_SIZE - RING_DIAMETER) / 2,
      top: (TAB_FAB_SIZE - RING_DIAMETER) / 2,
      width: RING_DIAMETER,
      height: RING_DIAMETER,
      borderRadius: RING_DIAMETER / 2,
      borderWidth: M.ring.strokePx,
      borderColor: colors.lime,
      shadowColor: colors.lime,
      shadowOpacity: 0.45,
      shadowRadius: 9,
      shadowOffset: { width: 0, height: 0 },
    },
    iconLayer: {
      position: 'absolute',
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      alignItems: 'center',
      justifyContent: 'center',
    },
    modalRoot: {
      flex: 1,
    },
    /** 스크림 — rgba(2,4,3,0.64) 를 opacity 로 만든다 */
    scrim: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: 'rgba(2,4,3,1)',
    },
    /** 3줄 메뉴 기둥 — 줄 카드 3개(58) + 간격 2개(6) = 186 */
    menuColumn: {
      position: 'absolute',
      right: DOCK_SIDE,
      width: WRITE_MENU_METRICS.width,
      height: MENU_COLUMN_HEIGHT,
      zIndex: 11,
    },
    headChip: {
      position: 'absolute',
      left: 0,
      height: 24,
      paddingHorizontal: 10,
      paddingTop: 3,
      paddingBottom: 4,
      borderRadius: 11,
      backgroundColor: 'rgba(9,14,11,0.96)',
      borderWidth: 1,
      borderColor: 'rgba(200,255,62,0.26)',
      shadowColor: '#000000',
      shadowOpacity: 0.45,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 6 },
    },
    headText: {
      fontSize: 12,
      lineHeight: 17,
      fontWeight: '700',
      letterSpacing: -0.2,
      color: colors.ink3,
    },
    rowCard: {
      position: 'absolute',
      left: 0,
      right: 0,
      height: WRITE_MENU_METRICS.rowHeight,
      borderRadius: WRITE_MENU_METRICS.radius,
      borderWidth: 1,
      borderColor: 'rgba(200,255,62,0.32)',
      backgroundColor: '#0b120e',
      shadowColor: '#000000',
      shadowOpacity: 0.5,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 10 },
      elevation: 12,
    },
    rowGrad: {
      position: 'absolute',
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      borderRadius: WRITE_MENU_METRICS.radius - 1,
    },
    rowBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 11,
      paddingLeft: 10,
      paddingRight: 12,
      borderRadius: WRITE_MENU_METRICS.radius - 1,
    },
    rowIcon: {
      width: WRITE_MENU_METRICS.rowIcon,
      height: WRITE_MENU_METRICS.rowIcon,
      borderRadius: WRITE_MENU_METRICS.rowIcon / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(200,255,62,0.14)',
      borderWidth: 1,
      borderColor: 'rgba(200,255,62,0.40)',
    },
    rowLabel: {
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '800',
      color: colors.ink,
      letterSpacing: -0.3,
    },
    rowSub: {
      fontSize: 11.5,
      lineHeight: 16,
      fontWeight: '500',
      color: colors.ink4,
      marginTop: 1,
    },
  }),
);
