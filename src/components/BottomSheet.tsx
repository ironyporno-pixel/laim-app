import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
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

import { PressableScale } from './PressableScale';
import {
  DOCK_SIDE,
  DOCK_TAB_LABELS,
  DOCK_TAB_NAMES,
  DOCK_WRAP_PAD_TOP,
  dockBottomSpace,
  dockTapZoneHeight,
  floatingSheetBottomMargin,
} from '@/domain/plusMenuLayout';
import { GLASS } from '@/theme/spatial';
import { sheetMaxHeightWithKeyboard } from '@/domain/keyboardLayout';
import { colors, getThemeSkin, radius, sp, type, themedStyles, useThemeVersion } from '@/theme/tokens';

/** white-lime 떠 있는 판의 윗선 림 — 밝은 유리 위 흰 하이라이트 */
const LIGHT_RIM = ['rgba(255,255,255,0)', 'rgba(255,255,255,0.95)', 'rgba(255,255,255,0)'] as const;

/** 키보드가 떠 있을 때 본문(ScrollView)에 쓸 수 있는 높이 등 — 시트 안 화면이 키보드에 맞춰 높이를 줄일 때 받는다 */
export interface SheetKeyboardInfo {
  /** 키보드가 올라와 시트를 올린 높이 (pt) — 없으면 0. 웹은 visualViewport 기준 */
  keyboardHeight: number;
  /** 키보드가 떠 있을 때 본문(ScrollView)이 쓸 수 있는 높이 (pt) — 키보드가 없으면 null */
  bodyMaxHeight: number | null;
}

interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  scrollable?: boolean;
  /** 본문 스크롤 허용 (기본 true) — 안에 WebView(주소 검색)를 넣을 때 바깥 스크롤이 터치를 가로채지 않게 false 로 */
  scrollEnabled?: boolean;
  /** 값이 바뀌면 시트 본문을 맨 아래로 스크롤한다 (키보드에 가린 입력칸 보여 주기) */
  scrollToEndKey?: number;
  /** 스크롤 본문 맨 아래에 더 주는 여유(px) — 고정된 footer 버튼 바로 위에서 마지막 입력칸이 가려 보이지 않게 */
  bodyBottomInset?: number;
  /**
   * 값이 바뀌면 시트 본문을 이 위치(content y, px)로 스크롤한다 — 필수값이 빠진 입력칸 첫 번째 칸을 화면에 보여 줄 때.
   * 같은 위치라도 누를 때마다 다시 스크롤하도록 seq 를 함께 바꿔 넘긴다.
   */
  scrollToY?: { y: number; seq: number } | null;
  /**
   * 키보드가 올라와 시트가 줄거나 제자리로 돌아올 때 그때 본문에 남는 높이를 알려 준다.
   * 시트 안 화면(자재 주문 폼의 주소 검색 WebView 등)이 높이를 키보드 안으로 줄일 때 받는다.
   */
  onKeyboardInfo?: (info: SheetKeyboardInfo) => void;
  /**
   * 떠 있는 둥근 판 모드 (+ 메뉴 시트) — 좌우 여백(DOCK_SIDE)·아래 둥근 모서리·도크 위 여백.
   * 제목이 없어도 오른쪽 위에 44×44 X 닫기 버튼을 띄운다.
   */
  floating?: boolean;
  /** 제목이 없어도 오른쪽 위 X 닫기 버튼을 보여 준다 */
  showClose?: boolean;
  /**
   * 유리·라임 글로우 판 (휴대폰 로그인 시트) — W1 온보딩 카드와 한 세트다.
   * · 좌우 여백(DOCK_SIDE)·모서리 라운드·다크 에메랄드 유리 바탕·상단 라임 림
   * · 손잡이 행 오른쪽에 X 닫기 버튼 (제목·부제는 그 아래)
   * · floating 과 달리 도크 자리를 비우지 않고(아래 여백 = 세이프 에어리어) 키보드가 올라오면 시트를 올린다
   */
  glass?: boolean;
  /**
   * 유리 판을 도크 바로 위로 띄운다 (탭 화면 위에서 열릴 때) — 아래 도크가 판 밑으로 잘려 보이지 않게
   * + 메뉴 시트와 같은 아래 여백(floatingSheetBottomMargin)을 쓴다.
   */
  aboveDock?: boolean;
  /**
   * 떠 있는 판이 화면 위쪽에 비워 둘 높이 (세이프 에어리어 위에 더함) —
   * 탭 상단 고정 헤더(TAB_HEADER_BAR) 자리는 가리지 않게 해서 헤더의 X 를 계속 보이게 한다.
   */
  topReserve?: number;
  /**
   * iOS 네이티브 Modal 이 완전히 내려간 뒤 한 번 불린다 (RN Modal 의 onDismiss — UIKit dismiss 완료 뒤).
   * 같은 화면에서 시트를 이어 열 때, 앞 Modal 이 내려가는 중에 다음 Modal 을 present 하면 iOS 가 그 요청을 무시하므로
   * (2027-01-02 자재 편집샵 「바로구매」 반응 없음) 그 안전한 시점을 알리는 용도다.
   * · Android·웹에서는 오지 않는다 — 부르는 쪽이 짧은 폴백 타이머를 함께 둔다.
   * · 값을 주지 않으면 예전과 완전히 같게 동작한다.
   */
  onDismiss?: () => void;
}

/** 올라올 때 살짝 튀며 자리 잡는 스프링 */
const SPRING_IN = { damping: 24, stiffness: 240, mass: 0.9 };
const SPRING_BACK = { damping: 20, stiffness: 300, mass: 0.7 };
const CLOSE_MS = 220;
const DISMISS_DISTANCE = 110;

/**
 * 아래에서 올라오는 공통 바텀시트 (동네 변경 · 지원하기 · 작업 확정 · 후기 등)
 * · 스프링으로 부드럽게 올라오고 내려간다 (배경 딤드 페이드 연동)
 * · 손잡이·헤더를 위아래로 끌어당기면 손가락을 따라 움직이고, 아래로 튕기면 닫힌다
 */
export function BottomSheet({
  visible,
  onClose,
  title,
  subtitle,
  children,
  footer,
  scrollable = true,
  scrollEnabled = true,
  scrollToEndKey,
  bodyBottomInset = 0,
  floating = false,
  showClose = false,
  glass = false,
  aboveDock = false,
  topReserve = 0,
  scrollToY,
  onKeyboardInfo,
  onDismiss,
}: BottomSheetProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // 스킨이 바뀌면 시트 판(특히 floating)도 바로 다시 그린다
  useThemeVersion();
  const light = getThemeSkin() === 'white-lime';
  const { width: winW, height: winH } = useWindowDimensions();
  /** 넓은 화면(폴드 펼침·태블릿): 시트 판이 화면 끝까지 넓어지지 않게 가운데 최대 560 으로 묶는다 */
  const wide = winW >= 600;
  const widePanel = wide ? { alignSelf: 'center' as const, width: '100%' as const, maxWidth: 560 } : null;
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  /** 본문 뷰포트 높이·스크롤 위치 — 포커스된 입력칸을 보이는 자리로 가져올 때 잰다 */
  const viewportHRef = useRef(0);
  const scrollYRef = useRef(0);
  const revealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 손잡이·헤더 / footer 높이 — 키보드가 떠 있을 때 본문에 남는 높이를 시트 안 화면에 알려 준다 */
  const [headerH, setHeaderH] = useState(0);
  const [footerH, setFooterH] = useState(0);
  /** 웹(iPhone 홈 화면 앱)에서는 키보드가 올라와도 창 높이가 그대로라 visualViewport 로 직접 올린다 */
  const [kbInset, setKbInset] = useState(0);
  /** iOS 네이티브: Modal 안에서는 KeyboardAvoidingView 가 키보드 높이를 놓치는 경우가 있어 Keyboard 이벤트로 직접 띄운다 */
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

  // iOS 키보드 높이 추적 — 키보드가 올라오면 시트 전체가 키보드 위로 올라가고 내려오면 제자리로 온다
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const onFrame = (e: KeyboardEvent) => {
      const next = Math.max(0, e.endCoordinates?.height ?? 0);
      setKbHeight(next);
    };
    const onHide = () => setKbHeight(0);
    const showSub = Keyboard.addListener('keyboardWillChangeFrame', onFrame);
    const hideSub = Keyboard.addListener('keyboardWillHide', onHide);
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  /**
   * 지금 포커스된 입력칸이 본문 보이는 영역 밖으로 밀려났으면 그 칸이 보이도록 최소한만 스크롤한다 (iOS).
   *  2027-01-02 대표님 지시: 예전에는 keyboardWillShow 마다 본문을 맨 아래로 scrollToEnd 해서,
   *  방금 누른 칸(이름 등)이 보이는 게 아니라 본문이 통째로 올라가 버렸다. 이제는 키보드가 시트를 올리고
   *  본문이 줄면 포커스된 칸의 화면 좌표를 재서, 아래로 넘치면 그만큼 내리고 위로 넘치면 그만큼 올린다.
   */
  const revealFocusedInput = useCallback(() => {
    if (Platform.OS !== 'ios') return;
    const input = TextInput.State.currentlyFocusedInput();
    const scrollNative = scrollRef.current?.getNativeScrollRef?.();
    const viewportH = viewportHRef.current;
    if (!input || !scrollNative || viewportH <= 0) return;
    input.measure((_x, _y, _w, height, _px, pageY) => {
      scrollNative.measure((_sx, _sy, _sw, _sh, _spx, sPageY) => {
        const margin = 14;
        const viewTop = sPageY;
        const viewBottom = sPageY + viewportH;
        const top = pageY;
        const bottom = pageY + height;
        if (bottom > viewBottom - margin) {
          const delta = bottom - (viewBottom - margin);
          scrollRef.current?.scrollTo({ y: Math.max(0, scrollYRef.current + delta), animated: true });
        } else if (top < viewTop + margin) {
          const delta = viewTop + margin - top;
          scrollRef.current?.scrollTo({ y: Math.max(0, scrollYRef.current - delta), animated: true });
        }
      });
    });
  }, []);

  /** 키보드가 나타나거나 높이가 바뀔 때 — 레이아웃이 자리 잡은 뒤 한 번만 맞춘다 */
  const scheduleReveal = useCallback(
    (delay = 120) => {
      if (Platform.OS !== 'ios') return;
      if (revealTimerRef.current) clearTimeout(revealTimerRef.current);
      revealTimerRef.current = setTimeout(() => {
        revealTimerRef.current = null;
        revealFocusedInput();
      }, delay);
    },
    [revealFocusedInput],
  );

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const subs = [
      Keyboard.addListener('keyboardWillShow', () => scheduleReveal(260)),
      Keyboard.addListener('keyboardDidShow', () => scheduleReveal(60)),
    ];
    return () => {
      subs.forEach((s) => s.remove());
      if (revealTimerRef.current) clearTimeout(revealTimerRef.current);
    };
  }, [scheduleReveal]);

  useEffect(() => {
    if (!scrollToEndKey) return;
    const id = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 220);
    return () => clearTimeout(id);
  }, [scrollToEndKey]);

  // 값이 바뀌면 본문을 그 위치로 스크롤한다 (필수값이 빠진 첫 칸 보여 주기)
  useEffect(() => {
    if (!scrollToY) return;
    const id = setTimeout(() => {
      scrollRef.current?.scrollTo({ y: Math.max(0, scrollToY.y), animated: true });
    }, 80);
    return () => clearTimeout(id);
  }, [scrollToY]);

  const [mounted, setMounted] = useState(visible);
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
        // 닫는 도중 다시 열렸으면 무시한다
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
    if (visible) {
      closingRef.current = false;
      setMounted(true);
    }
  }, [visible]);

  useEffect(() => {
    if (!mounted || !visible) return;
    const id = setTimeout(playEnter, 16);
    return () => clearTimeout(id);
  }, [mounted, visible, playEnter]);

  // 바깥(부모)에서 visible=false 로 닫으면 퇴장 애니메이션 뒤에 내린다
  useEffect(() => {
    if (visible || !mounted || closingRef.current) return;
    closeSheet(false);
  }, [visible, mounted, closeSheet]);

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

  /** 떠 있는 판 모드: 도크 바로 위에 뜨고 화면 위로 넘치지 않게 최대 높이를 계산한다 */
  const floatBottom = floating ? floatingSheetBottomMargin(insets.bottom) : 0;
  const floatMaxHeight = Math.max(300, winH - floatBottom - insets.top - topReserve - 12);
  /** 유리 판 모드: 도크 자리를 비우지 않고 홈 인디케이터(세이프 에어리어)만큼만 띄운다 (aboveDock 이면 도크 위로) */
  const glassBottom = aboveDock ? floatingSheetBottomMargin(insets.bottom) : Math.max(insets.bottom, 12);
  const glassMaxHeight = Math.max(300, winH - glassBottom - insets.top - 12);

  /** 키보드가 올라온 높이 (iOS 는 Keyboard 이벤트, 웹은 visualViewport) — 시트를 이만큼 위로 올린다 */
  const kbLift = Platform.OS === 'ios' ? kbHeight : kbInset;
  /**
   * 키보드가 떠 있을 때 시트가 차지할 수 있는 최고 높이 — 화면 높이 − 키보드 − 위쪽 여백(세이프 에어리어 + 12).
   *  2026-12-31 대표님 지시: 키보드 높이만큼 시트를 통째로 올리면 긴 시트의 꼭대기(시트 제목·제목 입력칸)가
   *  화면 밖으로 밀려 잘린다(새 현장 시트 실기기 스크린샷). 그래서 시트 높이를 이 값 안으로 제한하고
   *  본문(ScrollView)이 안에서 스크롤되게 해 제목·첫 입력칸이 항상 화면 안에 남게 한다.
   */
  const keyboardMaxHeight = sheetMaxHeightWithKeyboard({ winH, kbHeight: kbLift, topInset: insets.top });
  /** 키보드가 떠 있을 때 판이 가질 수 있는 최고 높이 — floating · glass · 기본 판을 모두 같은 값으로 제한한다 */
  const kbPanelMaxHeight =
    kbLift <= 0
      ? null
      : floating
        ? Math.max(220, floatMaxHeight - kbLift)
        : glass
          ? sheetMaxHeightWithKeyboard({ winH, kbHeight: kbLift, topInset: insets.top, gap: 8 + 12 })
          : keyboardMaxHeight;
  /**
   * 키보드가 떠 있을 때 본문(ScrollView)이 쓸 수 있는 높이 = 판 상한 − 판 아래 여백(12) − 손잡이·헤더 − footer.
   *  시트 안 화면(자재 주문 폼의 주소 검색 WebView 등)이 이 값을 읽어 높이를 키보드 안으로 줄인다.
   */
  const kbBodyMaxHeight =
    kbPanelMaxHeight != null
      ? Math.max(0, kbPanelMaxHeight - 12 - headerH - (footer ? footerH : 0))
      : null;
  const sheetKeyboard = useMemo<SheetKeyboardInfo>(
    () => ({ keyboardHeight: kbLift, bodyMaxHeight: kbBodyMaxHeight }),
    [kbLift, kbBodyMaxHeight],
  );
  useEffect(() => {
    onKeyboardInfo?.(sheetKeyboard);
  }, [sheetKeyboard, onKeyboardInfo]);

  const panel = (
    <>
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => closeSheet(true)}
          accessibilityLabel="바텀시트 닫기"
        />
      </Animated.View>

      {floating && kbLift <= 0 ? (
        /* 떠 있는 판 아래 도크 자리(2026-12-30 대표님 지시) — 도크 탭을 누르면 이 판을 먼저 닫고 그 탭 화면으로 옮긴다.
           스크림 아래로 비치는 도크와 같은 자리·같은 6칸 너비(TabBar 도크와 같은 여백)라 눈에 보이는 도크를 그대로 누른다.
           ※ Modal 이 도크까지 덮고 있어 이 투명 층이 없으면 도크 대신 스크림만 눌려 닫히기만 한다 */
        <View
          style={[
            styles.dockTapZone,
            {
              height: dockTapZoneHeight(insets.bottom),
              paddingBottom: dockBottomSpace(insets.bottom),
              paddingTop: DOCK_WRAP_PAD_TOP,
            },
          ]}
          pointerEvents="box-none">
          {DOCK_TAB_NAMES.map((name) => (
            <Pressable
              key={name}
              style={styles.dockTapCell}
              onPress={() => {
                // 닫히는 중이면 두 번 옮기지 않는다
                if (closingRef.current) return;
                closeSheet(true);
                router.navigate(`/(tabs)/${name}` as never);
              }}
              accessibilityRole="button"
              accessibilityLabel={`${DOCK_TAB_LABELS[name]} 탭으로 이동`}
            />
          ))}
        </View>
      ) : null}

      <Animated.View
        testID="bottom-sheet-panel"
        style={[
          styles.panel,
          floating && styles.panelFloating,
          glass && styles.panelGlass,
          wide && styles.panelWide,
          widePanel,
          floating
            ? {
                ...(wide ? { marginHorizontal: 24 } : null),
                marginBottom: floatBottom,
                paddingBottom: 12,
                // 키보드가 뜨면 떠 있는 판(＋ 메뉴 검색 등)도 키보드만큼 올리고 높이를 남은 공간 안으로 제한한다
                maxHeight: kbPanelMaxHeight ?? floatMaxHeight,
              }
            : glass
              ? {
                  marginBottom: kbLift > 0 ? 8 : glassBottom,
                  paddingBottom: kbHeight > 0 ? 12 : 0,
                  // 키보드가 뜨면 글래스 판도 화면 − 키보드 안으로 높이를 제한한다 (예전에는 glassMaxHeight 그대로라 위가 잘렸다)
                  maxHeight: kbPanelMaxHeight ?? glassMaxHeight,
                }
              : {
                  paddingBottom: kbHeight > 0 ? 12 : Math.max(insets.bottom, 12) + 6,
                  ...(kbPanelMaxHeight != null ? { maxHeight: kbPanelMaxHeight } : null),
                },
          panelStyle,
        ]}
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (h > 0) panelH.value = h;
        }}>
        {floating || glass ? (
          <LinearGradient
            colors={light ? LIGHT_RIM : GLASS.rim}
            locations={[0, 0.5, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.floatRim}
            pointerEvents="none"
          />
        ) : null}
        {/* 손잡이 + 헤더: 잡고 위아래로 끌어당기는 영역 */}
        {floating ? (
          <View
            {...pan.panHandlers}
            onLayout={(e) => setHeaderH(e.nativeEvent.layout.height)}
            style={showClose ? styles.floatTop : styles.floatTopSlim}>
            <View style={[styles.floatHandleWrap, !showClose && styles.floatHandleWrapSlim]}>
              <View style={[styles.handle, styles.handleFloating]} />
            </View>
            {showClose ? (
              <PressableScale
                onPress={() => closeSheet(true)}
                haptic="light"
                pressedScale={0.92}
                style={styles.floatClose}
                accessibilityRole="button"
                accessibilityLabel="닫기">
                <Ionicons name="close" size={22} color={light ? colors.ink2 : GLASS.text2} />
              </PressableScale>
            ) : null}
          </View>
        ) : (
          <View {...pan.panHandlers} onLayout={(e) => setHeaderH(e.nativeEvent.layout.height)}>
            {glass ? (
              <View style={styles.floatTop}>
                <View style={[styles.floatHandleWrap, styles.floatHandleWrapSlim]}>
                  <View style={[styles.handle, styles.handleFloating]} />
                </View>
                <PressableScale
                  onPress={() => closeSheet(true)}
                  haptic="light"
                  pressedScale={0.92}
                  style={styles.floatClose}
                  accessibilityRole="button"
                  accessibilityLabel="닫기">
                  <Ionicons name="close" size={22} color={GLASS.text2} />
                </PressableScale>
              </View>
            ) : (
              <View style={styles.handleZone}>
                <View style={styles.handle} />
              </View>
            )}
            {title || (showClose && !glass) ? (
              <View style={[styles.header, glass && styles.headerGlass]}>
                <View style={styles.headerText}>
                  {title ? (
                    <Text style={[styles.title, glass && styles.titleGlass]}>{title}</Text>
                  ) : null}
                  {subtitle ? (
                    <Text style={[styles.subtitle, glass && styles.subtitleGlass]}>{subtitle}</Text>
                  ) : null}
                </View>
                {glass ? null : (
                  <PressableScale
                    onPress={() => closeSheet(true)}
                    haptic="light"
                    style={styles.close}
                    accessibilityRole="button"
                    accessibilityLabel="닫기"
                    hitSlop={8}>
                    <Ionicons name="close" size={22} color={colors.ink2} />
                  </PressableScale>
                )}
              </View>
            ) : null}
          </View>
        )}

        {scrollable ? (
          <ScrollView
            ref={scrollRef}
            style={styles.scroll}
            scrollEnabled={scrollEnabled}
            contentContainerStyle={[
              styles.body,
              glass && styles.bodyGlass,
              bodyBottomInset > 0 && { paddingBottom: sp.lg + bodyBottomInset },
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            scrollEventThrottle={16}
            onScroll={(e) => {
              scrollYRef.current = e.nativeEvent.contentOffset.y;
            }}
            onLayout={(e) => {
              // 키보드가 올라와 본문 높이가 바뀌면 — 포커스된 입력칸이 보이게 다시 맞춘다
              viewportHRef.current = e.nativeEvent.layout.height;
              if (kbLift > 0) scheduleReveal(120);
            }}>
            {children}
          </ScrollView>
        ) : (
          <View
            style={[
              styles.body,
              floating && styles.bodyFloating,
              glass && styles.bodyGlass,
            ]}>
            {children}
          </View>
        )}

        {footer ? (
          <View
            style={[styles.footer, glass && styles.footerGlass]}
            onLayout={(e) => setFooterH(e.nativeEvent.layout.height)}>
            {footer}
          </View>
        ) : null}
      </Animated.View>
    </>
  );

  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      onRequestClose={() => closeSheet(true)}
      onShow={playEnter}
      onDismiss={onDismiss}
      statusBarTranslucent>
      {floating ? (
        // 떠 있는 판(＋ 메뉴 등): 키보드가 뜨면 판을 키보드만큼 올린다 (검색 결과가 키보드 뒤로 가리지 않게 · 2026-12-31)
        <View style={[styles.flex, kbLift > 0 && { paddingBottom: kbLift }]}>
          <View style={styles.root}>{panel}</View>
        </View>
      ) : Platform.OS === 'ios' ? (
        // KeyboardAvoidingView 대신 직접 계산한 키보드 높이만큼 시트를 올린다 (입력칸·버튼이 가리지 않는다)
        <View style={[styles.flex, { paddingBottom: kbHeight }]}>
          <View style={styles.root}>{panel}</View>
        </View>
      ) : (
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'android' ? 'height' : undefined}>
          <View style={[styles.root, kbInset > 0 && { paddingBottom: kbInset }]}>{panel}</View>
        </KeyboardAvoidingView>
      )}
    </Modal>
  );
}

const styles = themedStyles(() => {
  /** white-lime: 떠 있는 판을 밝은 미색 유리 + 읽히는 글씨로. glass 판(로그인·현장노트 등 다크 고정 화면)은 그대로 둔다 */
  const light = getThemeSkin() === 'white-lime';
  return StyleSheet.create({
  flex: { flex: 1 },
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    backgroundColor: colors.scrim,
  },
  /** 떠 있는 판 아래 도크 자리를 덮는 투명한 탭 층 — 도크와 같은 좌우 여백(DOCK_SIDE + 도크 안쪽 4) */
  dockTapZone: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    paddingHorizontal: DOCK_SIDE + 4,
  },
  dockTapCell: { flex: 1 },
  panel: {
    maxHeight: '90%',
    backgroundColor: colors.bg2,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    borderTopWidth: 1,
    borderColor: colors.cardBorder,
  },
  /** + 메뉴 시트 — 도크와 같은 좌우 여백의 떠 있는 둥근 판 (위아래 모두 둥글다) */
  panelFloating: {
    marginHorizontal: DOCK_SIDE,
    borderRadius: 34,
    borderWidth: 1,
    borderColor: light ? colors.line2 : 'rgba(200,255,62,0.24)',
    backgroundColor: light ? 'rgba(252,248,240,0.97)' : 'rgba(10,16,12,0.97)',
    overflow: 'hidden',
  },
  floatRim: {
    position: 'absolute',
    top: 0,
    left: 28,
    right: 28,
    height: 1.5,
  },
  /** 유리 판 — W1 온보딩 카드와 같은 톤 (다크 에메랄드 유리 + 라임 테두리 + 22pt 라운드) */
  panelGlass: {
    marginHorizontal: DOCK_SIDE,
    borderRadius: 22,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.24)',
    backgroundColor: 'rgba(10,16,12,0.97)',
    overflow: 'hidden',
  },
  /** 넓은 화면 시트 — 바닥에 붙지 않고 떠 있는 둥근 판처럼 위아래 둘레를 닫는다 */
  panelWide: {
    borderRadius: 26,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
    borderBottomWidth: 1,
    marginBottom: 22,
  },
  floatTop: {
    height: 46,
  },
  /** X 버튼이 없는 + 메뉴 시트의 슬림 손잡이 행 — plusMenuLayout.topRow 28 과 같은 높이 */
  floatTopSlim: {
    height: 28,
  },
  floatHandleWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 10,
    height: 26,
  },
  floatHandleWrapSlim: {
    paddingTop: 0,
    height: 28,
  },
  floatClose: {
    position: 'absolute',
    top: 1,
    right: 4,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: light ? 'rgba(60,48,28,0.06)' : 'rgba(255,255,255,0.045)',
    borderWidth: 1,
    borderColor: light ? colors.line2 : 'rgba(255,255,255,0.11)',
  },
  bodyFloating: {
    paddingHorizontal: 16,
    paddingTop: 0,
    paddingBottom: 2,
    gap: 0,
  },
  handleZone: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 26,
    paddingTop: 10,
    paddingBottom: 2,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.surface3,
  },
  handleFloating: {
    backgroundColor: light ? 'rgba(60,48,28,0.22)' : 'rgba(255,255,255,0.22)',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: sp.xl,
    paddingTop: sp.xs,
    paddingBottom: sp.sm,
    gap: sp.md,
  },
  headerText: { flex: 1 },
  title: {
    ...type.header,
    fontSize: 19,
  },
  subtitle: {
    ...type.sub,
    marginTop: 3,
  },
  /** 유리 판 헤더 — 손잡이 행 아래에 제목·부제만 (X 는 손잡이 행 오른쪽) */
  headerGlass: {
    paddingHorizontal: 20,
    paddingTop: 0,
    paddingBottom: 6,
  },
  titleGlass: {
    fontSize: 22,
    lineHeight: 29,
    fontWeight: '800',
    letterSpacing: -0.5,
    color: GLASS.text,
  },
  subtitleGlass: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '500',
    color: GLASS.text3,
    marginTop: 5,
  },
  bodyGlass: {
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 6,
  },
  footerGlass: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 14,
  },
  close: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { flexShrink: 1 },
  body: {
    paddingHorizontal: sp.xl,
    paddingTop: sp.sm,
    paddingBottom: sp.lg,
    gap: sp.md,
  },
  footer: {
    paddingHorizontal: sp.xl,
    paddingTop: sp.sm,
  },
  });
});
