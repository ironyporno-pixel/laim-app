import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type KeyboardEvent,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PostDetailView } from './PostDetailView';
import { colors, radius, themedStyles } from '@/theme/tokens';

/** 올라올 때 살짝 튀며 자리 잡는 스프링 (BottomSheet 와 같은 감각) */
const SPRING_IN = { damping: 26, stiffness: 220, mass: 0.95 };
const SPRING_BACK = { damping: 20, stiffness: 300, mass: 0.7 };
const CLOSE_MS = 220;
const DISMISS_DISTANCE = 110;

/**
 * 커뮤니티 글 상세 시트 (2026-12-31 대표님 지시 — "페이지로 넘어가는 게 아니고 글이 튀어나온다")
 * · 목록에서 글을 누르면 새 화면으로 이동하지 않고, 피드 위로 아래에서 올라오는 시트로 글 상세를 연다
 * · 화면을 대부분 채우되 위로는 피드가 조금 보이고 뒤는 어둡게(scrim) 깔린다
 * · 손잡이를 아래로 끌면 내려가고, 바깥(스크림) 탭 · 닫기(X) · 안드로이드 뒤로가기(onRequestClose)로도 닫힌다
 * · 내용은 /post/[id] 화면과 같은 PostDetailView (본문·사진·댓글·좋아요·신고·삭제·수정 그대로)
 */
export function PostDetailSheet({
  postId,
  onClose,
  onNavigate,
}: {
  /** 열 글 id — null 이면 닫힌다 */
  postId: string | null;
  /** 시트가 다 내려간 뒤 알린다 */
  onClose: () => void;
  /** 다른 화면(공개 프로필 등)으로 넘어가기 */
  onNavigate?: (route: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const { width: winW, height: winH } = useWindowDimensions();
  const wide = winW >= 700;

  const [mounted, setMounted] = useState(false);
  /** 닫히는 애니메이션 동안에도 글 내용을 그대로 두려고 마지막 글 id 를 기억한다 */
  const [activeId, setActiveId] = useState<string | null>(postId);

  /** 웹(홈 화면 앱)에서는 키보드가 올라와도 창 높이가 그대로라 visualViewport 로 직접 올린다 */
  const [kbInset, setKbInset] = useState(0);
  /** iOS 네이티브: Modal 안에서 키보드 높이를 Keyboard 이벤트로 직접 받아 시트를 올린다 */
  const [kbHeight, setKbHeight] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const measure = () => {
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKbInset(inset > 80 ? inset : 0);
    };
    measure();
    vv.addEventListener('resize', measure);
    vv.addEventListener('scroll', measure);
    return () => {
      vv.removeEventListener('resize', measure);
      vv.removeEventListener('scroll', measure);
    };
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const onFrame = (e: KeyboardEvent) => {
      setKbHeight(Math.max(0, e.endCoordinates?.height ?? 0));
    };
    const onHide = () => setKbHeight(0);
    const showSub = Keyboard.addListener('keyboardWillChangeFrame', onFrame);
    const hideSub = Keyboard.addListener('keyboardWillHide', onHide);
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const closingRef = useRef(false);
  const startYRef = useRef(0);
  const translateY = useSharedValue(Math.max(winH, 480));
  const backdrop = useSharedValue(0);
  const panelH = useSharedValue(Math.max(winH * 0.5, 360));

  const closeSheet = useCallback(
    (notifyParent: boolean) => {
      if (closingRef.current) return;
      closingRef.current = true;
      const target = (panelH.value > 0 ? panelH.value : winH) + 40;
      const finish = () => {
        if (!closingRef.current) return;
        setMounted(false);
        if (notifyParent) onClose();
      };
      translateY.value = withTiming(target, { duration: CLOSE_MS, easing: Easing.out(Easing.cubic) });
      backdrop.value = withTiming(0, { duration: CLOSE_MS - 30 }, (finished) => {
        if (finished) runOnJS(finish)();
      });
    },
    [backdrop, onClose, panelH, translateY, winH],
  );

  const playEnter = useCallback(() => {
    if (closingRef.current) return;
    translateY.value = withSpring(0, SPRING_IN);
    backdrop.value = withTiming(1, { duration: 200 });
  }, [backdrop, translateY]);

  // 열림: 모달을 먼저 띄운 뒤 다음 프레임에 올라오는 스프링을 시작한다
  useEffect(() => {
    if (postId) {
      closingRef.current = false;
      setActiveId(postId);
      setMounted(true);
    }
  }, [postId]);

  useEffect(() => {
    if (!mounted || !postId) return;
    const id = setTimeout(playEnter, 16);
    return () => clearTimeout(id);
  }, [mounted, postId, playEnter]);

  // 바깥에서 postId=null 로 닫으면 퇴장 애니메이션 뒤에 내린다
  useEffect(() => {
    if (postId || !mounted || closingRef.current) return;
    closeSheet(false);
  }, [postId, mounted, closeSheet]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 3,
        onPanResponderGrant: () => {
          cancelAnimation(translateY);
          cancelAnimation(backdrop);
          startYRef.current = translateY.value;
        },
        onPanResponderMove: (_e, g) => {
          const raw = startYRef.current + g.dy;
          // 위로는 저항을 주며 살짝만 따라오고, 아래로는 손가락에 그대로 붙는다
          const next = raw < 0 ? raw * 0.22 : raw;
          translateY.value = next;
          const h = panelH.value > 0 ? panelH.value : 420;
          backdrop.value = Math.max(0.1, Math.min(1, 1 - Math.max(0, next) / h));
        },
        onPanResponderRelease: (_e, g) => {
          const travelled = Math.max(0, translateY.value);
          const h = panelH.value > 0 ? panelH.value : 420;
          const dismiss = travelled > DISMISS_DISTANCE || g.vy > 1.15 || travelled / h > 0.3;
          if (dismiss) {
            closeSheet(true);
          } else {
            translateY.value = withSpring(0, SPRING_BACK);
            backdrop.value = withTiming(1, { duration: 140 });
          }
        },
        onPanResponderTerminate: () => {
          translateY.value = withSpring(0, SPRING_BACK);
          backdrop.value = withTiming(1, { duration: 140 });
        },
        onPanResponderTerminationRequest: () => false,
      }),
    [backdrop, closeSheet, panelH, translateY],
  );

  const panelStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));
  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdrop.value }));

  /** 키보드가 올라온 높이 — 시트를 이만큼 위로 올리고, 남은 화면 안으로 시트 높이를 줄인다 (iOS·웹) */
  const kbLift = Platform.OS === 'ios' ? kbHeight : kbInset;
  /** 화면 맨 위에 남기는 틈 — 위로 피드가 살짝 보이는 자리 (세이프 에어리어 + 여유) */
  const topGap = Math.min(winH * 0.08, insets.top + 18);
  const maxSheetH = kbLift > 0 ? Math.max(300, winH - kbLift - Math.min(insets.top, 20) - 8) : Math.max(360, winH - topGap);
  const sheetH = Math.max(300, Math.min(Math.round(winH * 0.92), maxSheetH));

  const panel = (
    <Animated.View
      testID="post-sheet-panel"
      style={[
        styles.panel,
        wide && styles.panelWide,
        { height: sheetH },
        wide && { marginBottom: 16 },
        panelStyle,
      ]}
      onLayout={(e) => {
        const h = e.nativeEvent.layout.height;
        if (h > 0) panelH.value = h;
      }}>
      {/* 손잡이 — 위아래로 끌어당기면 손가락을 따라 움직이고, 아래로 튕기면 닫힌다 */}
      <View {...pan.panHandlers} style={styles.handleZone} accessibilityLabel="글 시트 손잡이 · 아래로 끌어 닫기">
        <View style={styles.handle} />
      </View>
      {mounted && activeId ? (
        <PostDetailView
          postId={activeId}
          inSheet
          onClose={() => closeSheet(true)}
          onNavigate={onNavigate}
          onLoggedIn={() => {}}
        />
      ) : null}
    </Animated.View>
  );

  const root = (
    <View style={styles.root}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => closeSheet(true)}
          accessibilityRole="button"
          accessibilityLabel="글 시트 닫기"
        />
      </Animated.View>
      {panel}
    </View>
  );

  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      onRequestClose={() => closeSheet(true)}
      onShow={playEnter}
      statusBarTranslucent>
      {Platform.OS === 'ios' ? (
        <View style={[styles.flex, { paddingBottom: kbHeight }]}>{root}</View>
      ) : Platform.OS === 'web' ? (
        <View style={[styles.flex, kbInset > 0 && { paddingBottom: kbInset }]}>{root}</View>
      ) : (
        // 안드로이드: adjustResize 로 창이 줄어들면 useWindowDimensions().height 가 바뀌어 시트 높이가 함께 줄어든다
        root
      )}
    </Modal>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    flex: { flex: 1 },
    root: { flex: 1, justifyContent: 'flex-end' },
    backdrop: { backgroundColor: colors.scrim },
    panel: {
      width: '100%',
      alignSelf: 'center',
      backgroundColor: colors.bg2,
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      borderTopWidth: 1,
      borderColor: colors.cardBorder,
      overflow: 'hidden',
    },
    /** 넓은 화면(태블릿·폴드 펼침): 시트 판이 화면 끝까지 넓어지지 않게 가운데 720 으로 묶고 네 모서리를 둥글게 */
    panelWide: {
      maxWidth: 720,
      borderRadius: radius.xxl,
      borderWidth: 1,
    },
    handleZone: {
      alignItems: 'center',
      justifyContent: 'center',
      height: 26,
      paddingTop: 8,
    },
    handle: {
      width: 40,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.surface3,
    },
  }),
);
