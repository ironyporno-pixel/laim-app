import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { apiGetShopConfig, apiGetShopProducts } from '@/api/client';
import { PressableScale } from '@/components/PressableScale';
import { ShopCartSheet } from '@/components/ShopCartSheet';
import { ShopDetailSheet } from '@/components/ShopDetailSheet';
import { ShopScrapSheet } from '@/components/ShopScrapSheet';
import { ShopPhoto } from '@/components/ShopPhoto';
import { SwipeBack } from '@/components/SwipeBack';
import { cartCount, type ShopCartLine } from '@/domain/shopCart';
import {
  SHOP_ALL_CATEGORY,
  SHOP_BANK_INFO,
  SHOP_PAYMENT_NOTE,
  SHOP_PRICE_NOTICE,
  SHOP_SHIPPING_DEFAULT,
  filterShopProducts,
  parseShopBankInfo,
  parseShopCatalog,
  parseShopShipping,
  shopCategoryByKey,
  shopDefaultOptions,
  type ShopBankInfo,
  type ShopCatalog,
  type ShopProduct,
  type ShopShippingInfo,
} from '@/domain/shopCatalog';
import {
  isItemScrapped,
  scrapCount,
  type ShopScrapbook,
} from '@/domain/shopScrapbook';
import { loadShopOrders, loadShopScrapbooks } from '@/utils/shop';
import { reviewEligibleOrderNo } from '@/domain/shopCommunity';
import { clearShopReviewIntent, peekShopReviewIntent } from '@/store/ShopReviewIntent';
import type { ShopOrderRecord } from '@/domain/shopOrders';
import { wonText } from '@/domain/shopOrders';
import { requestShopOrdersOpen } from '@/store/ShopOrdersStore';
import { addShopCartItem, hydrateShopCart, useShopCartLines } from '@/store/ShopCartStore';
import {
  SHOP_CAT_GRID_GAP,
  shopCategoryCellWidth,
  shopCategoryCols,
} from '@/domain/shopCategoryGrid';
import { useApp } from '@/store/AppStore';
import { colors, getThemeSkin, radius, type, useThemeVersion, useThemedStyles } from '@/theme/tokens';

/** 카드 사이 간격 · 내용 최대 너비(태블릿) — info.tsx 등 다른 스택 화면과 같은 760 */
const GRID_GAP = 12;
const CONTENT_MAX = 760;
/**
 * 시트 하나를 닫고 다음 시트를 열 때의 폴백(ms).
 * iOS 는 앞 Modal 이 완전히 내려가면 RN Modal 의 onDismiss 가 먼저 오고 그때 이 타이머를 지운다.
 * onDismiss 가 오지 않는 Android·웹(그리고 만일의 지연)만 이 시간 뒤에 대신 이어 연다 (TabBar.openOrbSearch 와 같은 규칙).
 */
const SHEET_HANDOFF_FALLBACK_MS = Platform.OS === 'ios' ? 900 : 450;

/**
 * 자재 편집샵 — 앱 안 네이티브 화면 `/shop` (2027-01-02, 대표님 "앱안에서 작동되고 현재 라임느낌으로")
 *
 *  · 예전에는 오브 퀵 메뉴 · 마이 「내 주문」에서 웹(https://laim.co.kr/shop/)을 앱 안 브라우저로 띄웠다.
 *    지금은 이 화면이 앱 안에서 바로 열린다(WebBrowser 없음) — 라우트는 `router.push('/shop')`.
 *  · 데이터는 웹과 같은 API 를 그대로 쓴다: GET /api/shop/products · POST /api/shop/orders · GET /api/shop/orders?orderNo=
 *    (새 네이티브 패키지 0개 · laim-web 수정 없음).
 *  · 화면 구성 — 상단 헤더(뒤로가기 · 「자재 편집샵」 · 부제 · 장바구니 유리 알약) ·
 *    검색 입력칸 · 카테고리 알약 가로 스크롤(+ 오른쪽 ▾ 로 전체 카테고리 격자 펼침 · 2027-01-02) · 2열 상품 그리드(유리 카드) ·
 *    상품 상세 바텀 시트(ShopDetailSheet) · 장바구니/주문/접수 완료 바텀 시트(ShopCartSheet).
 *  · 장바구니는 기기 AsyncStorage(`laim:shop:cart:v1`, ShopCartStore)에 저장돼 앱을 껐다 켜도 유지되고,
 *    접수한 주문은 「내 주문」(`laim:shop:orders:v1`)에 즉시 저장된다.
 *  · 금액은 '12,000원' 표기 · 실제 결제 없음 · 화면에 단서 문구(참고가 등)를 두지 않는다.
 *  · 스킨(white-lime · black-lime · laser)에 실시간 반응한다 — useThemeVersion · useThemedStyles.
 */
export default function ShopScreen() {
  useThemeVersion();
  const skin = getThemeSkin();
  // 스킨이 바뀌면 화면을 통째로 새로 마운트한다 — 탭 화면의 ScreenSkinBoundary 와 같은 방식.
  // (모듈 스타일·공용 버튼의 색을 React Compiler 가 상수처럼 보고 이전 스킨 색을 남기지 않게)
  // 장바구니는 ShopCartStore 에 있어 리마운트 뒤에도 그대로다.
  return <ShopScreenBody key={`shop-skin-${skin}`} />;
}

function ShopScreenBody() {
  const styles = useThemedStyles(makeStyles);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: winW } = useWindowDimensions();
  const { notify } = useApp();
  const cartLines = useShopCartLines();

  const [catalog, setCatalog] = useState<ShopCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [cat, setCat] = useState<string>(SHOP_ALL_CATEGORY);
  const [query, setQuery] = useState('');
  /** 카테고리 격자 펼침 — 알약 줄 오른쪽 ▾ 을 누르면 전체 카테고리가 격자로 펼쳐진다 (구인구직 공정 바와 같은 방식) */
  const [catOpen, setCatOpen] = useState(false);
  const [detail, setDetail] = useState<ShopProduct | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  /** 현장별 스크랩북 — 이 화면에서 담고, 상세 시트의 북마크 채움 표시에 쓴다 (2027-01-02 · 3차) */
  const [scrapbooks, setScrapbooks] = useState<ShopScrapbook[]>([]);
  const [scrapOpen, setScrapOpen] = useState(false);
  /** 스크랩 시트에 '어느 폴더에 담을지' 고르러 들어온 자재 — null 이면 내 스크랩 목록 */
  const [scrapPick, setScrapPick] = useState<ShopCartLine | null>(null);
  /** 기기에 저장된 내 주문 — 배송 완료 주문에 이 상품이 있으면 「리뷰 쓰기」 (2027-01-02 · 6차) */
  const [myOrders, setMyOrders] = useState<ShopOrderRecord[]>([]);
  /** 「내 주문」 완료 주문의 리뷰 쓰기로 들어왔는지 — 상세가 열리자마자 리뷰 쓰기 화면으로 */
  const [detailAutoReview, setDetailAutoReview] = useState(false);
  /** 바로구매 — 상세에서 누른 품목·수량 하나만 주문/견적 요청 폼으로 연다(기존 장바구니는 그대로) */
  const [directLine, setDirectLine] = useState<ShopCartLine | null>(null);
  /** 입금 계좌 — 관리자 콘솔 설정(GET /api/shop/config). 비어 있으면 SHOP_BANK_INFO(빈 계좌) */
  const [bankInfo, setBankInfo] = useState<ShopBankInfo>(SHOP_BANK_INFO);
  /** 배송비 설정 (관리자 콘솔) — 기본 배송비 · 무료배송 기준 금액. 없으면 기본값 (2027-01-02 · 0043) */
  const [shippingInfo, setShippingInfo] = useState<ShopShippingInfo>(SHOP_SHIPPING_DEFAULT);
  /**
   * 시트를 이어 열 때의 대기 자리들 (2027-01-02 iOS 모달 겹침 핫픽스)
   *  · pendingBuy : 「바로구매」로 누른 단건 품목 — 상세 시트 Modal 이 완전히 내려간 뒤에 연다
   *  · pendingOrders : 「내 주문 보기」 — 장바구니 시트 Modal 이 완전히 내려간 뒤에 탭 화면으로 돌아가 「내 주문」을 연다
   */
  const pendingBuyRef = useRef<ShopCartLine | null>(null);
  const pendingBuyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 상세 시트가 내려간 뒤 스크랩 폴더 고르기를 열기 위한 대기 자재 (3차) */
  const pendingScrapRef = useRef<ShopCartLine | null>(null);
  const pendingOrdersRef = useRef(false);
  const pendingOrdersTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** 「내 주문」 완료 주문의 리뷰 쓰기 의도를 꺼내 그 상품 상세를 연다 (카탈로그에 상품이 있을 때만) */
  const consumeReviewIntent = useCallback((cat: ShopCatalog | null) => {
    const it = peekShopReviewIntent();
    if (!it) return;
    const prod = cat?.bySku[it.sku];
    if (!prod) return;
    clearShopReviewIntent();
    setDetailAutoReview(true);
    setDetail(prod);
  }, []);

  const loadCatalog = useCallback(async () => {
    setFailed(false);
    try {
      const res = await apiGetShopProducts();
      const parsedCat = parseShopCatalog(res);
      setCatalog(parsedCat);
      // 「내 주문」의 리뷰 쓰기에서 넘어왔으면 그 상품 상세(리뷰 쓰기 화면)를 바로 연다
      consumeReviewIntent(parsedCat);
      // 입금 계좌 설정은 실패해도 카탈로그를 막지 않는다
      apiGetShopConfig()
        .then((cfg) => {
          setBankInfo(parseShopBankInfo(cfg?.bank));
          setShippingInfo(parseShopShipping(cfg?.shipping));
        })
        .catch(() => {});
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void hydrateShopCart();
    void loadCatalog();
    loadShopScrapbooks()
      .then(setScrapbooks)
      .catch(() => {});
    loadShopOrders()
      .then(setMyOrders)
      .catch(() => {});
  }, [loadCatalog]);

  // 화면으로 돌아올 때마다 내 주문(리뷰 자격)을 새로 읽고, 리뷰 쓰기 의도가 남아 있으면 연다
  useFocusEffect(
    useCallback(() => {
      loadShopOrders()
        .then(setMyOrders)
        .catch(() => {});
      consumeReviewIntent(catalog);
    }, [catalog, consumeReviewIntent]),
  );

  // 화면을 떠나면 남은 타이머를 지운다 — 다른 화면으로 돌아간 뒤에 시트가 뒤늦게 열리지 않게
  useEffect(
    () => () => {
      if (pendingBuyTimerRef.current) clearTimeout(pendingBuyTimerRef.current);
      if (pendingOrdersTimerRef.current) clearTimeout(pendingOrdersTimerRef.current);
      pendingBuyTimerRef.current = null;
      pendingOrdersTimerRef.current = null;
      pendingBuyRef.current = null;
      pendingScrapRef.current = null;
      pendingOrdersRef.current = false;
    },
    [],
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadCatalog();
    } finally {
      setRefreshing(false);
    }
  }, [loadCatalog]);

  const items = catalog?.items ?? [];
  const categories = catalog?.categories ?? [];
  const bySku = catalog?.bySku ?? {};

  // 고른 카테고리가 카탈로그에 없으면 '전체'로 (새로 불러온 목록에 없는 카테고리 대비)
  const activeCat = cat === SHOP_ALL_CATEGORY || categories.some((c) => c.key === cat) ? cat : SHOP_ALL_CATEGORY;
  const activeCategory = shopCategoryByKey(catalog, activeCat);

  const pills = useMemo(
    () => [
      { key: SHOP_ALL_CATEGORY, label: '전체', count: items.length },
      ...categories.map((c) => ({ key: c.key, label: c.label, count: c.count })),
    ],
    [categories, items.length],
  );

  const shown = useMemo(() => filterShopProducts(items, activeCat, query), [items, activeCat, query]);

  // 시트(상세 · 장바구니 · 스크랩)가 열리면 펼쳐 둔 카테고리 격자는 접는다
  useEffect(() => {
    if (detail || cartOpen || scrapOpen) setCatOpen(false);
  }, [detail, cartOpen, scrapOpen]);

  const count = cartCount(cartLines);
  const scrapTotal = scrapCount(scrapbooks);
  const cols = winW >= 600 ? 3 : 2;
  const contentW = Math.min(winW, CONTENT_MAX) - 32;
  const cardW = Math.floor((contentW - GRID_GAP * (cols - 1)) / cols);
  /** 카테고리 격자 — 화면 폭에 맞춘 열 수(2~5열)와 칸 너비 */
  const catCols = shopCategoryCols(winW, CONTENT_MAX);
  const catCellW = shopCategoryCellWidth(winW, CONTENT_MAX);

  /** 대기 중인 바로구매 전환 취소 — 다른 상품을 열거나 장바구니 알약을 누르면 남은 타이머가 뒤늦게 시트를 열지 않게 */
  const clearPendingBuy = useCallback(() => {
    if (pendingBuyTimerRef.current) {
      clearTimeout(pendingBuyTimerRef.current);
      pendingBuyTimerRef.current = null;
    }
    pendingBuyRef.current = null;
    pendingScrapRef.current = null;
  }, []);

  /**
   * 상세 시트가 완전히 내려간 뒤(onDismiss · 폴백 타이머)에만 부른다 — 대기 중인 바로구매가 있으면
   * 그때 단건 주문/견적 요청 폼(ShopCartSheet directLine)을 연다. onDismiss 와 타이머 중 먼저 온 쪽이
   * ref 를 비우므로 어느 쪽이든 단 한 번만 열린다.
   */
  const flushPendingBuy = useCallback(() => {
    if (pendingBuyTimerRef.current) {
      clearTimeout(pendingBuyTimerRef.current);
      pendingBuyTimerRef.current = null;
    }
    const line = pendingBuyRef.current;
    if (line) {
      pendingBuyRef.current = null;
      setDirectLine(line);
      setCartOpen(true);
      return;
    }
    // 스크랩 — 상세 시트가 완전히 내려간 뒤 폴더 고르기 시트를 연다 (iOS 모달 겹침 없음 · 3차)
    const sc = pendingScrapRef.current;
    if (sc) {
      pendingScrapRef.current = null;
      setScrapPick(sc);
      setScrapOpen(true);
      loadShopScrapbooks()
        .then(setScrapbooks)
        .catch(() => {});
    }
  }, []);

  /**
   * 장바구니 시트가 완전히 내려간 뒤(onDismiss · 폴백 타이머)에만 부른다 — 「내 주문」 신호를 남기고
   * 탭 화면으로 돌아간다. 탭 화면의 헤더 오버레이 호스트(HeaderOverlayHost)가 경로가 바뀐 순간
   * 그 신호를 받아 「내 주문」 시트(ShopOrdersSheet)를 연다.
   */
  const flushPendingOrders = useCallback(() => {
    if (pendingOrdersTimerRef.current) {
      clearTimeout(pendingOrdersTimerRef.current);
      pendingOrdersTimerRef.current = null;
    }
    if (!pendingOrdersRef.current) return;
    pendingOrdersRef.current = false;
    requestShopOrdersOpen();
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/home' as never);
  }, [router]);

  /** 대기 중인 「내 주문 보기」 취소 — 시트가 닫히는 동안 「계속 둘러보기」·닫기를 누르면 예약을 되돌린다 */
  const clearPendingOrders = useCallback(() => {
    if (pendingOrdersTimerRef.current) {
      clearTimeout(pendingOrdersTimerRef.current);
      pendingOrdersTimerRef.current = null;
    }
    pendingOrdersRef.current = false;
  }, []);

  const openDetail = (p: ShopProduct) => {
    clearPendingBuy();
    setDetailAutoReview(false);
    setDetail(p);
  };

  const addFromCard = (p: ShopProduct) => {
    if (p.isSoldOut) {
      notify(`품절된 상품이에요 · ${p.name}`);
      return;
    }
    // 카드의 빠른 담기 — 기본 옵션으로 담는다 (옵션을 고르려면 상세에서)
    addShopCartItem(p.sku, 1, p.options.length > 0 ? shopDefaultOptions(p) : undefined);
    notify('장바구니에 담았어요');
  };

  const addFromDetail = (sku: string, qty: number, options?: Record<string, string>) => {
    if (bySku[sku]?.isSoldOut) {
      notify(`품절된 상품이에요 · ${bySku[sku]?.name || sku}`);
      return;
    }
    addShopCartItem(sku, qty, options);
    setDetail(null);
    notify('장바구니에 담았어요');
  };

  /**
   * 바로구매 — 상세 시트를 먼저 닫고, 그 Modal 이 실제로 완전히 내려간 뒤에 이 상품 한 품목만의
   * 주문/견적 요청 폼을 연다.
   * · ShopDetailSheet 와 ShopCartSheet 는 같은 화면 VC 에서 각자 RN Modal 을 present 한다. iOS 는
   *   앞 Modal 이 내려가는 중에 두 번째 Modal 을 present 하면 UIKit 이 그 요청을 무시한다 —
   *   2027-01-02 iPhone 실기기에서 「바로구매」를 눌러도 아무 반응이 없던 원인이다.
   *   그래서 여기서 바로 setCartOpen(true) 하지 않고, 상세 Modal 의 onDismiss(BottomSheet → RN Modal
   *   onDismiss)를 기다려 flushPendingBuy 가 연다. onDismiss 가 오지 않는 Android·웹은
   *   SHEET_HANDOFF_FALLBACK_MS 폴백 타이머가 대신 부른다(먼저 온 쪽만 연다).
   * · 장바구니(ShopCartStore)는 건드리지 않고, 접수해도 기존 장바구니를 비우지 않는다.
   */
  const buyNowFromDetail = (sku: string, qty: number, options?: Record<string, string>) => {
    if (bySku[sku]?.isSoldOut) {
      notify(`품절된 상품이에요 · ${bySku[sku]?.name || sku}`);
      return;
    }
    // 닫히는 동안 같은 버튼을 두 번 눌러도 한 번만 연다
    if (pendingBuyRef.current) return;
    pendingBuyRef.current = options ? { sku, qty, options } : { sku, qty };
    setDetail(null);
    if (pendingBuyTimerRef.current) clearTimeout(pendingBuyTimerRef.current);
    pendingBuyTimerRef.current = setTimeout(() => {
      pendingBuyTimerRef.current = null;
      flushPendingBuy();
    }, SHEET_HANDOFF_FALLBACK_MS);
  };

  /** 상품 상세의 북마크 — 상세를 먼저 닫고, 그 Modal 이 완전히 내려간 뒤(onDismiss · 폴백) 폴더 고르기를 연다 */
  const scrapFromDetail = (sku: string, qty: number, options?: Record<string, string>) => {
    if (pendingBuyRef.current || pendingScrapRef.current) return;
    pendingScrapRef.current = options ? { sku, qty, options } : { sku, qty };
    setDetail(null);
    if (pendingBuyTimerRef.current) clearTimeout(pendingBuyTimerRef.current);
    pendingBuyTimerRef.current = setTimeout(() => {
      pendingBuyTimerRef.current = null;
      flushPendingBuy();
    }, SHEET_HANDOFF_FALLBACK_MS);
  };

  /** 상품 카드의 북마크 — 모달이 없으니 폴더 고르기를 바로 연다 (기본 옵션 · 수량 1) */
  const scrapFromCard = (p: ShopProduct) => {
    clearPendingBuy();
    setDetail(null);
    const item: ShopCartLine = p.options.length > 0 ? { sku: p.sku, qty: 1, options: shopDefaultOptions(p) } : { sku: p.sku, qty: 1 };
    loadShopScrapbooks()
      .then(setScrapbooks)
      .catch(() => {});
    setScrapPick(item);
    setScrapOpen(true);
  };

  /** 헤더 스크랩 알약 — 내 스크랩 목록(폴더별)을 연다 */
  const openScrapList = () => {
    clearPendingBuy();
    loadShopScrapbooks()
      .then(setScrapbooks)
      .catch(() => {});
    setScrapPick(null);
    setScrapOpen(true);
  };

  const closeScrap = () => {
    setScrapOpen(false);
    setScrapPick(null);
  };

  /** 장바구니 알약 — 바로구매로 열었던 단건 상태를 지우고 평소 장바구니 시트를 연다 */
  const openCart = () => {
    clearPendingBuy();
    setDirectLine(null);
    setCartOpen(true);
  };

  const closeCart = () => {
    setCartOpen(false);
    setDirectLine(null);
    clearPendingOrders();
  };

  /**
   * 접수 완료의 「내 주문 보기」 — 장바구니 시트가 실제로 완전히 내려간 뒤(onDismiss · 폴백 타이머)에
   * 신호(requestShopOrdersOpen)를 남기고 탭 화면으로 돌아간다. 닫히는 중인 Modal 위에 「내 주문」 시트
   * Modal 이 겹쳐 present 되지 않게 — ShopOrdersSheet.openShop(시트를 내린 뒤 /shop 열기)과 같은 규칙.
   * 화면이 먼저 떠나면(뒤로가기) 정리 effect 가 타이머를 지워, 돌아간 뒤 시트가 뒤늦게 열리지 않는다.
   */
  const viewOrders = () => {
    setCartOpen(false);
    setDirectLine(null);
    clearPendingBuy();
    if (pendingOrdersRef.current) return;
    pendingOrdersRef.current = true;
    if (pendingOrdersTimerRef.current) clearTimeout(pendingOrdersTimerRef.current);
    pendingOrdersTimerRef.current = setTimeout(() => {
      pendingOrdersTimerRef.current = null;
      flushPendingOrders();
    }, SHEET_HANDOFF_FALLBACK_MS);
  };

  const notice = catalog?.notice || SHOP_PRICE_NOTICE;

  return (
    <SwipeBack>
      <View style={styles.root}>
        <SafeAreaView edges={['top']} style={styles.safe}>
          {/* 상단 헤더 — 뒤로가기 · 제목/부제 · 장바구니 유리 알약(실시간 개수 배지) */}
          <View style={styles.headWrap}>
            <View style={styles.headRow}>
              {/* 뒤로가기 — 스킨 토큰(styles.backBtn)으로 직접 그린다 (다른 화면의 CircleIconButton 은 white-lime 에서 바탕색이 이전 스킨으로 남는 문제가 있었다) */}
              <PressableScale
                onPress={() => router.back()}
                haptic="light"
                pressedScale={0.94}
                style={styles.backBtn}
                accessibilityRole="button"
                accessibilityLabel="뒤로">
                <Ionicons name="chevron-back" size={22} color={colors.ink} />
              </PressableScale>
              <View style={styles.headText}>
                <Text style={styles.title} numberOfLines={1}>
                  자재 편집샵
                </Text>
                <Text style={styles.titleSub} numberOfLines={1}>
                  자재를 고르고 견적을 요청하세요
                </Text>
              </View>
              <PressableScale
                onPress={openScrapList}
                haptic="medium"
                pressedScale={0.96}
                style={styles.scrapPill}
                testID="shop-scrap-pill"
                accessibilityRole="button"
                accessibilityLabel={`스크랩 ${scrapTotal}개, 열기`}>
                <Ionicons name="bookmark-outline" size={18} color={colors.limeInk} />
                {scrapTotal > 0 ? (
                  <View style={styles.scrapBadge}>
                    <Text style={styles.scrapBadgeText}>{scrapTotal > 99 ? '99+' : scrapTotal}</Text>
                  </View>
                ) : null}
              </PressableScale>
              <PressableScale
                onPress={openCart}
                haptic="medium"
                pressedScale={0.96}
                style={styles.cartPill}
                testID="shop-cart-pill"
                accessibilityRole="button"
                accessibilityLabel={`장바구니 ${count}개${count > 0 ? ', 열기' : ''}`}>
                <Ionicons name="bag-handle-outline" size={17} color={colors.limeInk} />
                <Text style={styles.cartPillText}>장바구니</Text>
                <View style={styles.cartBadge}>
                  <Text style={styles.cartBadgeText}>{count > 99 ? '99+' : count}</Text>
                </View>
              </PressableScale>
            </View>
          </View>

          <ScrollView
            contentContainerStyle={[
              styles.content,
              { paddingBottom: 44 + insets.bottom },
              catOpen && { flexGrow: 1 },
            ]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.limeInk} />
            }>
            {/* 검색 입력칸 */}
            <View style={styles.searchBox}>
              <Ionicons name="search" size={17} color={colors.ink4} />
              <TextInput
                value={query}
                onChangeText={(t) => {
                  setQuery(t);
                  if (catOpen) setCatOpen(false);
                }}
                onFocus={() => {
                  if (catOpen) setCatOpen(false);
                }}
                placeholder="브랜드 · 상품명 · 규격 검색"
                placeholderTextColor={colors.ink4}
                style={styles.searchInput}
                returnKeyType="search"
                autoCorrect={false}
                autoCapitalize="none"
                accessibilityLabel="자재 검색"
              />
              {query.length > 0 ? (
                <PressableScale
                  onPress={() => setQuery('')}
                  haptic="light"
                  hitSlop={8}
                  style={styles.searchClear}
                  accessibilityRole="button"
                  accessibilityLabel="검색어 지우기">
                  <Ionicons name="close-circle" size={18} color={colors.ink4} />
                </PressableScale>
              ) : null}
            </View>

            {/* 카테고리 — 알약 가로 스크롤(빠른 선택) + 오른쪽 고정 ▾ 을 누르면 전체 카테고리 격자가 아래로 펼쳐진다.
                카테고리가 늘어도 잘리지 않고 한눈에 고를 수 있다 (구인구직 공정 바의 펼침 격자와 같은 방식 · 2027-01-02) */}
            {pills.length > 1 ? (
              <View style={styles.catBar}>
                <View style={styles.catRow}>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.pillRow}
                    style={styles.pillScroll}>
                    {pills.map((c) => {
                      const on = activeCat === c.key;
                      return (
                        <PressableScale
                          key={c.key}
                          onPress={() => {
                            setCat(c.key);
                            setCatOpen(false);
                          }}
                          haptic="selection"
                          pressedScale={0.95}
                          style={[styles.pill, on && styles.pillOn]}
                          accessibilityRole="button"
                          accessibilityState={{ selected: on }}
                          accessibilityLabel={`${c.label} ${c.count}종`}>
                          <Text style={[styles.pillText, on && styles.pillTextOn]} numberOfLines={1}>
                            {c.label}
                          </Text>
                          <Text style={[styles.pillCount, on && styles.pillCountOn]}>{c.count}</Text>
                        </PressableScale>
                      );
                    })}
                  </ScrollView>
                  {/* 펼침 버튼 — 알약 줄 오른쪽 끝 고정 (구인구직 공정 펼침과 같은 톤) */}
                  <PressableScale
                    onPress={() => setCatOpen((v) => !v)}
                    haptic="selection"
                    pressedScale={0.94}
                    style={[styles.catMoreBtn, catOpen && styles.catMoreBtnOn]}
                    testID="shop-cat-more"
                    accessibilityRole="button"
                    accessibilityState={{ expanded: catOpen }}
                    accessibilityLabel="카테고리 전체 보기">
                    <Ionicons
                      name={catOpen ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      color={catOpen ? colors.onLime : colors.limeInk}
                    />
                  </PressableScale>
                </View>

                {/* 펼친 전체 카테고리 격자 — 전체 포함 · 이름 + 종수 · 고른 카테고리 강조 */}
                {catOpen ? (
                  <View style={styles.catGridCard} testID="shop-cat-grid">
                    {pills.map((c) => {
                      const on = activeCat === c.key;
                      return (
                        <PressableScale
                          key={c.key}
                          onPress={() => {
                            setCat(c.key);
                            setCatOpen(false);
                          }}
                          haptic="selection"
                          pressedScale={0.97}
                          style={[styles.catCell, { width: catCellW }, on && styles.catCellOn]}
                          testID={`shop-cat-cell-${c.key}`}
                          accessibilityRole="button"
                          accessibilityState={{ selected: on }}
                          accessibilityLabel={`${c.label} ${c.count}종`}>
                          <Text
                            style={[styles.catCellLabel, on && styles.catCellLabelOn]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.8}>
                            {c.label}
                          </Text>
                          <Text style={[styles.catCellCount, on && styles.catCellCountOn]}>{c.count}종</Text>
                        </PressableScale>
                      );
                    })}
                  </View>
                ) : null}
              </View>
            ) : null}

            {loading && !catalog ? (
              <View style={styles.stateBox}>
                <ActivityIndicator color={colors.limeInk} />
                <Text style={styles.stateText}>자재 편집샵을 불러오는 중…</Text>
              </View>
            ) : failed && !catalog ? (
              <View style={styles.stateBox}>
                <Ionicons name="cloud-offline-outline" size={30} color={colors.ink4} />
                <Text style={styles.stateTitle}>자재 목록을 불러오지 못했어요</Text>
                <Text style={styles.stateText}>인터넷 연결을 확인하고 다시 불러와 주세요.</Text>
                <PressableScale
                  onPress={() => {
                    setLoading(true);
                    void loadCatalog();
                  }}
                  style={styles.retryBtn}
                  accessibilityRole="button"
                  accessibilityLabel="자재 목록 다시 불러오기">
                  <Text style={styles.retryText}>다시 불러오기</Text>
                </PressableScale>
              </View>
            ) : items.length === 0 ? (
              <View style={styles.stateBox}>
                <Ionicons name="storefront-outline" size={30} color={colors.ink4} />
                <Text style={styles.stateTitle}>아직 등록된 자재가 없어요</Text>
                <Text style={styles.stateText}>새 자재가 올라오면 이곳에 보여 드릴게요.</Text>
              </View>
            ) : (
              <>
                {/* 고른 카테고리 소개 — 영문 분류 · 브랜드 · 한 줄 설명 */}
                {activeCat !== SHOP_ALL_CATEGORY && activeCategory ? (
                  <View style={styles.catCard}>
                    <Text style={styles.catEn} numberOfLines={1}>
                      {[activeCategory.en, activeCategory.brands].filter(Boolean).join(' — ')}
                    </Text>
                    <Text style={styles.catLabel}>{activeCategory.label}</Text>
                    {activeCategory.blurb ? <Text style={styles.catBlurb}>{activeCategory.blurb}</Text> : null}
                  </View>
                ) : null}

                <View style={styles.listHead}>
                  <Text style={styles.listHeadTitle}>
                    {activeCat === SHOP_ALL_CATEGORY ? '전체 자재' : activeCategory?.label || '자재'}
                  </Text>
                  <Text style={styles.listHeadCount}>{shown.length}종</Text>
                </View>

                {shown.length === 0 ? (
                  <View style={styles.stateBox}>
                    <Ionicons name="search-outline" size={28} color={colors.ink4} />
                    <Text style={styles.stateTitle}>조건에 맞는 자재가 없어요</Text>
                    <Text style={styles.stateText}>다른 검색어나 카테고리로 찾아보세요.</Text>
                    <PressableScale
                      onPress={() => {
                        setQuery('');
                        setCat(SHOP_ALL_CATEGORY);
                      }}
                      style={styles.retryBtn}
                      accessibilityRole="button"
                      accessibilityLabel="검색과 카테고리 초기화">
                      <Text style={styles.retryText}>전체 보기</Text>
                    </PressableScale>
                  </View>
                ) : (
                  <View style={styles.grid}>
                    {shown.map((p) => (
                      <ProductCard
                        key={p.sku}
                        product={p}
                        width={cardW}
                        onOpen={() => openDetail(p)}
                        onAdd={() => addFromCard(p)}
                        onScrap={() => scrapFromCard(p)}
                        scrapped={isItemScrapped(scrapbooks, {
                          sku: p.sku,
                          options: p.options.length > 0 ? shopDefaultOptions(p) : undefined,
                        })}
                      />
                    ))}
                  </View>
                )}

                <Text style={styles.footNote}>
                  요청을 남기면 확인 후 확정 견적과 입금·배송 방법을 안내드려요.
                </Text>
              </>
            )}

            {/* 카테고리 격자가 펼쳐진 동안 — 바깥 아무 곳이나 누르면 접힌다 (카테고리 바는 zIndex 10 으로 이 위에 선다) */}
            {catOpen ? (
              <Pressable
                style={styles.catBackdrop}
                onPress={() => setCatOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="카테고리 선택 닫기"
              />
            ) : null}
          </ScrollView>
        </SafeAreaView>

        {/* 상품 상세 바텀 시트 — 완전히 내려간 순간(onDismiss)에 바로구매가 이어서 장바구니 시트를 연다 */}
        <ShopDetailSheet
          product={detail}
          onClose={() => {
            setDetail(null);
            setDetailAutoReview(false);
          }}
          onAdd={addFromDetail}
          onBuyNow={buyNowFromDetail}
          onScrap={scrapFromDetail}
          isScrapped={(sku, options) => isItemScrapped(scrapbooks, { sku, options })}
          notify={notify}
          eligibleOrderNo={reviewEligibleOrderNo(myOrders, detail?.sku)}
          autoReview={detailAutoReview}
          onDismiss={flushPendingBuy}
        />

        {/* 현장별 스크랩북 시트 — 폴더 고르기(pickItem) · 내 스크랩 목록. 상세 시트 뒤에 겹치지 않게 onDismiss 후에만 연다 */}
        <ShopScrapSheet
          visible={scrapOpen}
          onClose={closeScrap}
          bySku={bySku}
          pickItem={scrapPick}
          onScrapbooksChange={setScrapbooks}
          notify={notify}
        />

        {/* 장바구니 · 주문/견적 요청 · 접수 완료 바텀 시트 (directLine 이 있으면 바로구매 단건 폼).
            완전히 내려간 순간(onDismiss)에 「내 주문 보기」가 이어서 「내 주문」 시트를 연다 */}
        <ShopCartSheet
          visible={cartOpen}
          onClose={closeCart}
          onDismiss={flushPendingOrders}
          lines={cartLines}
          directLine={directLine}
          bySku={bySku}
          paymentNote={catalog?.paymentNote || SHOP_PAYMENT_NOTE}
          bankInfo={bankInfo}
          shippingInfo={shippingInfo}
          onBrowse={closeCart}
          onViewOrders={viewOrders}
          notify={notify}
        />
      </View>
    </SwipeBack>
  );
}

/** 2열 그리드 상품 카드 — 유리 카드 · 사진 · 브랜드 · 상품명 · 규격 · 금액 · + 담기 */
function ProductCard({
  product,
  width,
  onOpen,
  onAdd,
  onScrap,
  scrapped,
}: {
  product: ShopProduct;
  width: number;
  onOpen: () => void;
  onAdd: () => void;
  onScrap: () => void;
  scrapped: boolean;
}) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.card, { width }]}>
      <PressableScale
        onPress={onOpen}
        haptic="light"
        pressedScale={0.985}
        style={styles.cardTap}
        accessibilityRole="button"
        accessibilityLabel={`${product.brand} ${product.name}, ${wonText(product.refPriceKrw)}, 상세 보기`}>
        <View style={styles.cardMedia}>
          <ShopPhoto path={product.image} style={styles.cardImg} recyclingKey={`shop-card-${product.sku}`} />
          <View style={styles.cardCat}>
            <Text style={styles.cardCatText} numberOfLines={1}>
              {product.categoryLabel}
            </Text>
          </View>
          {product.isSoldOut ? (
            <View style={styles.cardSoldOut} testID={`shop-soldout-${product.sku}`}>
              <Text style={styles.cardSoldOutText}>품절</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.cardBody}>
          <Text style={styles.cardBrand} numberOfLines={1}>
            {product.brand}
          </Text>
          <Text style={[styles.cardName, product.isSoldOut && styles.cardNameSoldOut]} numberOfLines={2}>
            {product.name}
          </Text>
          <Text style={styles.cardSpec} numberOfLines={1}>
            {product.spec}
          </Text>
        </View>
      </PressableScale>
      <View style={styles.cardFoot}>
        <View style={styles.cardPriceBox}>
          <Text style={styles.cardPrice} numberOfLines={1}>
            {wonText(product.refPriceKrw)}
          </Text>
        </View>
        <PressableScale
          onPress={onScrap}
          haptic="medium"
          pressedScale={0.92}
          style={[styles.cardScrapBtn, scrapped && styles.cardScrapBtnOn]}
          accessibilityRole="button"
          accessibilityState={{ selected: scrapped }}
          accessibilityLabel={scrapped ? `${product.name} 스크랩됨` : `${product.name} 스크랩에 저장`}
          testID={`shop-scrap-add-${product.sku}`}>
          <Ionicons name={scrapped ? 'bookmark' : 'bookmark-outline'} size={15} color={scrapped ? colors.onLime : colors.limeInk} />
        </PressableScale>
        <PressableScale
          onPress={onAdd}
          disabled={product.isSoldOut}
          haptic="medium"
          pressedScale={0.94}
          style={[styles.addBtn, product.isSoldOut && styles.addBtnOff]}
          accessibilityRole="button"
          accessibilityState={{ disabled: product.isSoldOut }}
          accessibilityLabel={product.isSoldOut ? `${product.name} 품절됨` : `${product.name} 장바구니에 담기`}>
          <Ionicons name="add" size={15} color={colors.limeInk} />
          <Text style={styles.addBtnText}>{product.isSoldOut ? '품절' : '담기'}</Text>
        </PressableScale>
      </View>
    </View>
  );
}

const makeStyles = () =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    safe: { flex: 1 },

    headWrap: {
      width: '100%',
      maxWidth: CONTENT_MAX,
      alignSelf: 'center',
      paddingHorizontal: 16,
      paddingTop: 4,
      paddingBottom: 6,
    },
    headRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    backBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface2,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    headText: { flex: 1, minWidth: 0 },
    title: {
      fontSize: 21,
      lineHeight: 26,
      fontWeight: '800',
      letterSpacing: -0.5,
      color: colors.ink,
    },
    titleSub: {
      fontSize: 11.5,
      lineHeight: 15,
      fontWeight: '600',
      color: colors.ink3,
      marginTop: 1,
    },
    /** 장바구니 유리 알약 — 유리 바탕 + 1px 림, 라임 개수 배지 */
    cartPill: {
      height: 40,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingLeft: 12,
      paddingRight: 6,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    cartPillText: { fontSize: 13.5, lineHeight: 18, fontWeight: '800', color: colors.ink },
    scrapPill: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    scrapBadge: {
      position: 'absolute',
      top: -3,
      right: -3,
      minWidth: 18,
      height: 18,
      paddingHorizontal: 4,
      borderRadius: 9,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.lime,
    },
    scrapBadgeText: { fontSize: 10.5, lineHeight: 14, fontWeight: '800', color: colors.onLime },
    cartBadge: {
      minWidth: 24,
      height: 24,
      paddingHorizontal: 6,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.lime,
    },
    cartBadgeText: { fontSize: 12, lineHeight: 16, fontWeight: '800', color: colors.onLime },

    content: {
      width: '100%',
      maxWidth: CONTENT_MAX,
      alignSelf: 'center',
      paddingHorizontal: 16,
      paddingTop: 4,
    },

    searchBox: {
      height: 46,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 14,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    searchInput: {
      flex: 1,
      minWidth: 0,
      fontSize: 15,
      lineHeight: 20,
      color: colors.ink,
      paddingVertical: 0,
    },
    searchClear: { padding: 2 },

    /** 카테고리 바 — 펼친 격자가 배경(zIndex 5) 위에 서서 계속 눌리게 */
    catBar: { marginTop: 10, marginBottom: 12, zIndex: 10 },
    catRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    pillScroll: { flex: 1 },
    pillRow: { gap: 8, paddingRight: 2 },
    /** 펼침 버튼 — 알약과 같은 36 높이의 둥근 라임 유리 버튼 (구인구직 공정 펼침과 같은 톤) */
    catMoreBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    catMoreBtnOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    /** 펼친 전체 카테고리 격자 — 전체 포함 · 이름 + 종수 */
    catGridCard: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: SHOP_CAT_GRID_GAP,
      marginTop: 8,
      padding: 10,
      borderRadius: radius.xl,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    catCell: {
      minHeight: 54,
      justifyContent: 'center',
      gap: 2,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.line2,
    },
    catCellOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    catCellLabel: { fontSize: 13.5, lineHeight: 18, fontWeight: '700', color: colors.ink },
    catCellLabelOn: { color: colors.onLime, fontWeight: '800' },
    catCellCount: { fontSize: 11.5, lineHeight: 15, fontWeight: '700', color: colors.ink3 },
    catCellCountOn: { color: colors.onLime },
    /** 펼친 카테고리 격자 바깥을 누르면 접히는 투명 배경 — 카테고리 바(zIndex 10) 아래에 깔린다 */
    catBackdrop: {
      position: 'absolute',
      left: -16,
      right: -16,
      top: 0,
      bottom: 0,
      zIndex: 5,
    },
    pill: {
      height: 36,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 13,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    pillOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    pillText: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: colors.ink2 },
    pillTextOn: { color: colors.onLime },
    pillCount: { fontSize: 11.5, lineHeight: 15, fontWeight: '700', color: colors.ink3 },
    pillCountOn: { color: colors.onLime },

    catCard: {
      gap: 4,
      padding: 14,
      marginBottom: 12,
      borderRadius: radius.xl,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    catEn: { ...type.badge, fontSize: 11.5, letterSpacing: 0.4, color: colors.limeInk, fontWeight: '800' },
    catLabel: { ...type.cardTitle, fontSize: 18, fontWeight: '800' },
    catBlurb: { ...type.sub, fontSize: 13.5, lineHeight: 19, color: colors.ink2 },

    listHead: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      marginBottom: 10,
    },
    listHeadTitle: { ...type.cardTitle, fontSize: 17, fontWeight: '800' },
    listHeadCount: { ...type.sub, color: colors.ink3, fontWeight: '700' },

    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GRID_GAP },

    card: {
      borderRadius: radius.xl,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      overflow: 'hidden',
    },
    cardTap: { flexGrow: 1 },
    cardMedia: { backgroundColor: colors.surface2 },
    cardImg: { width: '100%', aspectRatio: 4 / 3, backgroundColor: colors.surface2 },
    cardCat: {
      position: 'absolute',
      top: 8,
      left: 8,
      maxWidth: '86%',
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radius.pill,
      backgroundColor: colors.bg2,
    },
    cardCatText: { fontSize: 10.5, lineHeight: 14, fontWeight: '700', color: colors.ink2 },
    cardBody: { paddingHorizontal: 11, paddingTop: 9, gap: 3 },
    cardBrand: {
      fontSize: 11,
      lineHeight: 15,
      fontWeight: '800',
      letterSpacing: 0.4,
      color: colors.limeInk,
    },
    cardName: {
      fontSize: 14.5,
      lineHeight: 19.5,
      fontWeight: '700',
      letterSpacing: -0.2,
      color: colors.ink,
      minHeight: 39,
    },
    cardSpec: { fontSize: 11.5, lineHeight: 16, color: colors.ink3 },
    cardFoot: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      justifyContent: 'space-between',
      gap: 6,
      paddingHorizontal: 11,
      paddingTop: 8,
      paddingBottom: 11,
    },
    cardPriceBox: { flex: 1, minWidth: 0 },
    cardPrice: {
      fontSize: 16.5,
      lineHeight: 21,
      fontWeight: '900',
      letterSpacing: -0.3,
      color: colors.ink,
    },
    cardSoldOut: {
      position: 'absolute',
      top: 8,
      right: 8,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: radius.pill,
      backgroundColor: colors.ink,
    },
    cardSoldOutText: { fontSize: 11.5, lineHeight: 15, fontWeight: '800', color: colors.bg },
    cardNameSoldOut: { color: colors.ink3 },
    addBtnOff: { opacity: 0.45 },
    addBtn: {
      height: 30,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      paddingHorizontal: 9,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    addBtnText: { fontSize: 12.5, lineHeight: 16, fontWeight: '800', color: colors.limeInk },
    cardScrapBtn: {
      width: 30,
      height: 30,
      borderRadius: 15,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    cardScrapBtnOn: { backgroundColor: colors.lime, borderColor: colors.lime },

    stateBox: { alignItems: 'center', paddingVertical: 48, gap: 8 },
    stateTitle: { ...type.sub, fontSize: 14, color: colors.ink2, textAlign: 'center', fontWeight: '700' },
    stateText: { ...type.sub, color: colors.ink3, textAlign: 'center' },
    retryBtn: {
      marginTop: 4,
      minHeight: 42,
      paddingHorizontal: 18,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.cardAccent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    retryText: { ...type.chip, color: colors.limeInk },

    footNote: { ...type.small, color: colors.ink3, lineHeight: 17, textAlign: 'center', marginTop: 16 },
  });
