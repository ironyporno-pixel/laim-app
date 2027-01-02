import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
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
import { AuroraBackground } from '@/components/AuroraBackground';
import { PressableScale } from '@/components/PressableScale';
import { ShopCartSheet } from '@/components/ShopCartSheet';
import { ShopDetailSheet } from '@/components/ShopDetailSheet';
import { ShopScrapSheet } from '@/components/ShopScrapSheet';
import { ShopSortSheet } from '@/components/ShopSortSheet';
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
  shopBasePrice,
  shopDefaultOptions,
  type ShopBankInfo,
  type ShopCatalog,
  type ShopProduct,
  type ShopShippingInfo,
} from '@/domain/shopCatalog';
import {
  SHOP_FEED_CONFIG_EMPTY,
  parseShopFeedConfig,
  recentShopProducts,
  shopDistanceKm,
  shopDistanceText,
  shopNearBlockReason,
  shopProductBadges,
  shopSaleItems,
  shopSortLabel,
  shopSortOption,
  shopSortQuery,
  type ShopFeedConfig,
  type ShopSortKey,
} from '@/domain/shopFeed';
import {
  isItemScrapped,
  scrapCount,
  type ShopScrapbook,
} from '@/domain/shopScrapbook';
import { loadShopOrders, loadShopRecent, loadShopScrapbooks, rememberShopRecent } from '@/utils/shop';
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
  /** 7~12차 피드 설정 — 픽업 창고 · 공지 · 이벤트 세일 · 대량 할인 · 추가 배송비 · 기본 적립률 (GET /api/shop/config) */
  const [feedConfig, setFeedConfig] = useState<ShopFeedConfig>(SHOP_FEED_CONFIG_EMPTY);
  /** 정렬 — 서버 `?sort=` 로 다시 받는다 (추천순 · 가까운 순 · 날짜 순 · 낮은 가격순 · 높은 가격순) */
  const [sortKey, setSortKey] = useState<ShopSortKey>('recommended');
  const [sortOpen, setSortOpen] = useState(false);
  /** 상단 공지 · 기간 한정 세일 배너 닫기 (화면을 새로 열면 다시 보인다) */
  const [noticeClosed, setNoticeClosed] = useState(false);
  const [eventClosed, setEventClosed] = useState(false);
  /** 세일 필터 — 기간 한정 세일 중인 상품만 */
  const [saleOnly, setSaleOnly] = useState(false);
  /** 최근 본 상품 sku (최대 10 · 스크랩북과 별개 · 기기 저장) */
  const [recentSkus, setRecentSkus] = useState<string[]>([]);
  /** 가까운 순 — 기기 위치와 픽업 창고까지의 거리(km) */
  const [nearKm, setNearKm] = useState<number | null>(null);
  /** 정렬 요청 번호 — 늦게 도착한 이전 정렬 응답이 새 목록을 덮지 않게 */
  const sortReqRef = useRef(0);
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
  /** 업체 문의 채팅으로 갈 방 id — 상세 시트 Modal 이 내려간 뒤(onDismiss)에 그 방으로 이동한다 */
  const pendingRoomRef = useRef<string | null>(null);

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

  const loadCatalog = useCallback(async (sort: ShopSortKey = 'recommended') => {
    const reqSeq = ++sortReqRef.current;
    try {
      const res = await apiGetShopProducts(shopSortQuery(sort));
      if (reqSeq !== sortReqRef.current) return; // 더 새로운 정렬 요청이 있으면 버린다
      const parsedCat = parseShopCatalog(res);
      setCatalog(parsedCat);
      setFailed(false);
      // 「내 주문」의 리뷰 쓰기에서 넘어왔으면 그 상품 상세(리뷰 쓰기 화면)를 바로 연다
      consumeReviewIntent(parsedCat);
      // 입금 계좌 · 배송비 · 7~12차 피드 설정은 실패해도 카탈로그를 막지 않는다
      apiGetShopConfig()
        .then((cfg) => {
          setBankInfo(parseShopBankInfo(cfg?.bank));
          setShippingInfo(parseShopShipping(cfg?.shipping));
          setFeedConfig(parseShopFeedConfig(cfg));
        })
        .catch(() => {});
    } catch {
      if (reqSeq === sortReqRef.current) setFailed(true);
    } finally {
      if (reqSeq === sortReqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void hydrateShopCart();
    void loadCatalog('recommended');
    loadShopScrapbooks()
      .then(setScrapbooks)
      .catch(() => {});
    loadShopOrders()
      .then(setMyOrders)
      .catch(() => {});
    loadShopRecent()
      .then(setRecentSkus)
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
      pendingRoomRef.current = null;
    },
    [],
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadCatalog(sortKey);
    } finally {
      setRefreshing(false);
    }
  }, [loadCatalog, sortKey]);

  /** 기기 위치 받기 — 웹은 navigator.geolocation, 앱은 expo-location. 권한·시간 초과면 null */
  const getDeviceLocation = useCallback(async (): Promise<{ lat: number; lng: number } | null> => {
    try {
      if (Platform.OS === 'web') {
        if (typeof navigator === 'undefined' || !navigator.geolocation) return null;
        return await new Promise((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
            () => resolve(null),
            { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 },
          );
        });
      }
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) return null;
      const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000));
      const pos = await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), timeout]);
      if (!pos) return null;
      return { lat: pos.coords.latitude, lng: pos.coords.longitude };
    } catch {
      return null;
    }
  }, []);

  /**
   * 정렬 고르기 — 시트에서 알약을 누르면 바로 적용한다.
   *  · 가까운 순은 기기 위치가 있어야 고를 수 있다 — 없으면 안내를 띄우고 이전 정렬을 그대로 둔다(시트는 닫는다).
   *  · 위치가 있으면 픽업 창고 좌표까지의 거리를 재어 목록 제목에 보여 준다(상품·업체 좌표가 없어 순서는 추천순과 같다).
   */
  const pickSort = useCallback(
    async (next: ShopSortKey) => {
      setSortOpen(false);
      if (next === sortKey) return;
      if (next === 'near') {
        const loc = await getDeviceLocation();
        const p = feedConfig.pickup;
        const reason = shopNearBlockReason({
          hasLocation: !!loc,
          pickupReady: p.ready,
          pickupLat: p.lat,
          pickupLng: p.lng,
        });
        if (!loc || reason) {
          notify(reason || '기기 위치를 확인할 수 없어요.');
          return;
        }
        setNearKm(shopDistanceKm(loc.lat, loc.lng, p.lat, p.lng));
      } else {
        setNearKm(null);
      }
      setSortKey(next);
      setLoading(true);
      void loadCatalog(next);
    },
    [sortKey, feedConfig, getDeviceLocation, loadCatalog, notify],
  );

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

  /** 세일 필터까지 적용한 목록 — 세일만 보기면 기간 한정 할인 상품만 */
  const shown = useMemo(() => {
    const base = filterShopProducts(items, activeCat, query);
    return saleOnly ? shopSaleItems(base) : base;
  }, [items, activeCat, query, saleOnly]);
  /** 세일 중인 상품 수 (필터 알약 숫자) */
  const saleCount = useMemo(() => shopSaleItems(items).length, [items]);
  /** 최근 본 상품 — 지금 카탈로그에 있는 것만, 전체 카테고리 · 검색 없음일 때만 보여 준다 */
  const recentProducts = useMemo(() => recentShopProducts(items, recentSkus), [items, recentSkus]);
  const showRecent = activeCat === SHOP_ALL_CATEGORY && query.trim() === '' && !saleOnly && recentProducts.length > 0;
  /** 픽업 가능(N) — 픽업 창고 주소가 있을 때만 카드 배지로 붙는다 */
  const pickupReady = feedConfig.pickup.ready;
  /** 픽업 창고까지 거리 글자 — 가까운 순일 때만 */
  const nearText = sortKey === 'near' && nearKm !== null ? `픽업 창고까지 ${shopDistanceText(nearKm)}` : '';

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
      return;
    }
    // 업체 문의 채팅 — 상세 시트가 완전히 내려간 뒤 그 방(/room/shoproom_…)으로 간다 (2027-01-02 · 0047)
    const roomId = pendingRoomRef.current;
    if (roomId) {
      pendingRoomRef.current = null;
      router.push(`/room/${encodeURIComponent(roomId)}` as never);
    }
  }, [router]);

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
    // 최근 본 상품 — 맨 앞에 넣어 기기에 저장한다 (최대 10 · 스크랩북과 별개)
    rememberShopRecent(p.sku)
      .then(setRecentSkus)
      .catch(() => {});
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
        <AuroraBackground />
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

            {/* 상단 공지 배너 — 관리자 설정(GET /api/shop/config).notice — 기간 안이고 켜져 있을 때만. 닫기 가능 */}
            {feedConfig.notice.active && !noticeClosed ? (
              <View style={styles.noticeBanner} testID="shop-notice-banner">
                <Ionicons name="megaphone-outline" size={16} color={colors.limeInk} />
                <Text style={styles.noticeBannerText}>{feedConfig.notice.text}</Text>
                <PressableScale
                  onPress={() => setNoticeClosed(true)}
                  hitSlop={8}
                  haptic="light"
                  style={styles.bannerClose}
                  accessibilityRole="button"
                  accessibilityLabel="공지 닫기"
                  testID="shop-notice-close">
                  <Ionicons name="close" size={16} color={colors.ink3} />
                </PressableScale>
              </View>
            ) : null}

            {/* 기간 한정 세일 배너 — config.event — 기간 안이고 켜져 있을 때만. 닫기 가능 · 누르면 세일 상품만 보기 */}
            {feedConfig.event.active && !eventClosed ? (
              <View style={styles.eventBanner} testID="shop-event-banner">
                <PressableScale
                  onPress={() => {
                    setSaleOnly(true);
                    setCat(SHOP_ALL_CATEGORY);
                    setCatOpen(false);
                  }}
                  haptic="light"
                  pressedScale={0.985}
                  style={styles.eventBannerTap}
                  accessibilityRole="button"
                  accessibilityLabel={`${feedConfig.event.name || '기간 한정 세일'} — 세일 상품 보기`}>
                  <View style={styles.eventBadge}>
                    <Text style={styles.eventBadgeText}>SALE</Text>
                  </View>
                  <View style={styles.eventBody}>
                    {feedConfig.event.name ? (
                      <Text style={styles.eventName} numberOfLines={1}>
                        {feedConfig.event.name}
                      </Text>
                    ) : null}
                    {feedConfig.event.text ? (
                      <Text style={styles.eventText} numberOfLines={2}>
                        {feedConfig.event.text}
                      </Text>
                    ) : null}
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={colors.limeInk} />
                </PressableScale>
                <PressableScale
                  onPress={() => setEventClosed(true)}
                  hitSlop={8}
                  haptic="light"
                  style={styles.bannerClose}
                  accessibilityRole="button"
                  accessibilityLabel="세일 배너 닫기"
                  testID="shop-event-close">
                  <Ionicons name="close" size={16} color={colors.ink3} />
                </PressableScale>
              </View>
            ) : null}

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

                {/* 최근 본 상품 — 가로 줄 (최대 10 · 전체 카테고리 상단 · 스크랩북과 별개) */}
                {showRecent ? (
                  <View style={styles.recentBox} testID="shop-recent-row">
                    <Text style={styles.recentTitle}>최근 본 상품</Text>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.recentRow}>
                      {recentProducts.map((p) => (
                        <PressableScale
                          key={`recent-${p.sku}`}
                          onPress={() => openDetail(p)}
                          haptic="light"
                          pressedScale={0.96}
                          style={styles.recentItem}
                          accessibilityRole="button"
                          accessibilityLabel={`최근 본 상품 ${p.brand} ${p.name}, 다시 보기`}
                          testID={`shop-recent-${p.sku}`}>
                          <ShopPhoto
                            path={p.image}
                            style={styles.recentPhoto}
                            recyclingKey={`shop-recent-${p.sku}`}
                          />
                          <Text style={styles.recentName} numberOfLines={1}>
                            {p.name}
                          </Text>
                          <Text style={styles.recentPrice} numberOfLines={1}>
                            {wonText(shopBasePrice(p))}
                          </Text>
                        </PressableScale>
                      ))}
                    </ScrollView>
                  </View>
                ) : null}

                <View style={styles.listHead}>
                  <View style={styles.listHeadLeft}>
                    <Text style={styles.listHeadTitle}>
                      {saleOnly
                        ? '세일 상품'
                        : activeCat === SHOP_ALL_CATEGORY
                          ? '전체 자재'
                          : activeCategory?.label || '자재'}
                    </Text>
                    <Text style={styles.listHeadCount}>{shown.length}종</Text>
                  </View>
                  {/* 오른쪽 — 세일 필터 알약 + 정렬 알약 (누르면 알약 정렬 시트가 열린다) */}
                  <View style={styles.listHeadTools}>
                    {saleCount > 0 ? (
                      <PressableScale
                        onPress={() => setSaleOnly((v) => !v)}
                        haptic="selection"
                        pressedScale={0.95}
                        style={[styles.saleFilterPill, saleOnly && styles.saleFilterPillOn]}
                        accessibilityRole="button"
                        accessibilityState={{ selected: saleOnly }}
                        accessibilityLabel={`세일 상품만 보기 ${saleCount}종`}
                        testID="shop-sale-filter">
                        <Text style={[styles.saleFilterText, saleOnly && styles.saleFilterTextOn]}>
                          세일 {saleCount}
                        </Text>
                      </PressableScale>
                    ) : null}
                    <PressableScale
                      onPress={() => setSortOpen(true)}
                      haptic="selection"
                      pressedScale={0.95}
                      style={styles.sortPill}
                      accessibilityRole="button"
                      accessibilityLabel={`정렬 ${shopSortLabel(sortKey)}, 바꾸기`}
                      testID="shop-sort-pill">
                      <Text style={styles.sortPillText} numberOfLines={1}>
                        {shopSortLabel(sortKey)}
                      </Text>
                      <Ionicons name="chevron-down" size={14} color={colors.limeInk} />
                    </PressableScale>
                  </View>
                </View>
                {nearText ? (
                  <Text style={styles.nearNote} testID="shop-near-note">
                    {nearText} · 가까운 순
                  </Text>
                ) : null}
                {saleCount === 0 && feedConfig.event.active ? (
                  <Text style={styles.nearNote}>지금 진행 중인 세일 상품은 없어요.</Text>
                ) : null}

                {shown.length === 0 ? (
                  <View style={styles.stateBox}>
                    <Ionicons name="search-outline" size={28} color={colors.ink4} />
                    <Text style={styles.stateTitle}>조건에 맞는 자재가 없어요</Text>
                    <Text style={styles.stateText}>다른 검색어나 카테고리로 찾아보세요.</Text>
                    <PressableScale
                      onPress={() => {
                        setQuery('');
                        setCat(SHOP_ALL_CATEGORY);
                        setSaleOnly(false);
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
                        pickupReady={pickupReady}
                        onOpen={() => openDetail(p)}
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
          onOpenProduct={(sku) => {
            const p = bySku[sku];
            if (p) setDetail(p);
          }}
          onGoRoom={(roomId) => {
            // 상세 시트가 완전히 내려간 뒤(onDismiss → flushPendingBuy)에 그 문의 채팅방으로 이동한다
            clearPendingBuy();
            pendingRoomRef.current = roomId;
            setDetail(null);
          }}
        />

        {/* 정렬 선택 시트 — 구인구직 필터 시트와 같은 알약 스타일 */}
        <ShopSortSheet
          visible={sortOpen}
          onClose={() => setSortOpen(false)}
          value={sortKey}
          onChange={(k) => void pickSort(k)}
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
          feedConfig={feedConfig}
          onBrowse={closeCart}
          onViewOrders={viewOrders}
          notify={notify}
        />
      </View>
    </SwipeBack>
  );
}

/**
 * 2열 그리드 상품 카드 — 2027-01-02 대표님 최종 확정안 (E · 한 묶음 + B · 글자 줄 배지)
 *  · 사진 · 브랜드 · 상품명 · 가격이 유리 카드 하나(라운드 22 · 1px 라임 헤어라인 림) 안에 다 들어간다.
 *  · 사진은 4:5 비율 · 카드 안 7px 여백 · 라운드 16. 카드에는 `+` 담기 · 북마크 버튼이 없다(상세에서만).
 *  · 사진 위에는 품절만 — 사진을 어둡게 깔고 왼쪽 위 진한 `품절` 알약. 카테고리 배지는 없다.
 *  · 브랜드 줄 오른쪽에 혜택 작은 알약(높이 16 · 9.5px 800) — 세일 N%(라임) · 적립 N%(무채색) · 픽업 가능(무채색 + 핀). 두 개까지.
 *  · 할인 상품은 정가 취소선(11px 회색) 위 + 라임 할인가(16.5px 800) 아래 두 줄, 일반 상품은 가격 하나.
 *  · 가격 줄 최소 높이 45 고정 + 바닥 정렬 — 할인 유무와 무관하게 모든 카드 높이·가격 바닥선이 맞는다.
 */
function ProductCard({
  product,
  width,
  pickupReady,
  onOpen,
}: {
  product: ShopProduct;
  width: number;
  pickupReady: boolean;
  onOpen: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const badges = shopProductBadges(product, pickupReady);
  const soldOut = product.isSoldOut;
  const price = shopBasePrice(product);
  return (
    <View style={[styles.card, { width }]} testID={`shop-card-${product.sku}`}>
      <PressableScale
        onPress={onOpen}
        haptic="light"
        pressedScale={0.985}
        style={styles.cardTap}
        accessibilityRole="button"
        accessibilityLabel={`${product.brand} ${product.name}, ${wonText(price)}${product.isOnSale ? `, 정가 ${wonText(product.listPriceKrw)}에서 할인` : ''}${soldOut ? ', 품절' : ''}, 상세 보기`}>
        <View style={styles.cardPhoto}>
          <ShopPhoto path={product.image} style={styles.cardImg} recyclingKey={`shop-card-${product.sku}`} />
          {soldOut ? <View pointerEvents="none" style={styles.cardSoldDim} /> : null}
          {soldOut ? (
            <View style={styles.cardSoldPill} testID={`shop-soldout-${product.sku}`}>
              <Text style={styles.cardSoldPillText}>품절</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.cardBody}>
          <View style={styles.cardBrandRow}>
            <Text style={styles.cardBrand} numberOfLines={1}>
              {product.brand}
            </Text>
            {badges.length > 0 ? (
              <View style={styles.cardTags}>
                {badges.map((b) => (
                  <View
                    key={b.kind}
                    style={[styles.tag, b.kind === 'sale' ? styles.tagSale : styles.tagPlain]}
                    testID={`shop-badge-${b.kind}-${product.sku}`}>
                    {b.kind === 'pickup' ? (
                      <Ionicons name="location-outline" size={9} color={colors.ink2} />
                    ) : null}
                    <Text style={[styles.tagText, b.kind === 'sale' && styles.tagTextSale]} numberOfLines={1}>
                      {b.label}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
          <Text style={[styles.cardName, soldOut && styles.cardNameSoldOut]} numberOfLines={2}>
            {product.name}
          </Text>
          <View style={styles.cardPriceBox}>
            {product.isOnSale ? (
              <Text style={styles.cardWas} numberOfLines={1}>
                {wonText(product.listPriceKrw)}
              </Text>
            ) : null}
            <Text
              style={[styles.cardNow, product.isOnSale && styles.cardNowSale, soldOut && styles.cardNowSoldOut]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.82}>
              {wonText(price)}
            </Text>
          </View>
        </View>
      </PressableScale>
    </View>
  );
}

const makeStyles = () =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.screen },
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

    /* ── 상단 공지 · 세일 배너 ── */
    noticeBanner: {
      marginTop: 10,
      minHeight: 40,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingLeft: 12,
      paddingRight: 6,
      paddingVertical: 8,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    noticeBannerText: { flex: 1, ...type.small, fontSize: 12.5, lineHeight: 17, color: colors.ink, fontWeight: '600' },
    eventBanner: {
      marginTop: 8,
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: radius.md,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
      paddingRight: 4,
    },
    eventBannerTap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 12, paddingVertical: 10 },
    eventBadge: {
      height: 22,
      paddingHorizontal: 8,
      borderRadius: 7,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.lime,
    },
    eventBadgeText: { fontSize: 10.5, lineHeight: 14, fontWeight: '900', letterSpacing: 0.6, color: colors.onLime },
    eventBody: { flex: 1, minWidth: 0 },
    eventName: { ...type.chip, fontSize: 14, fontWeight: '800', color: colors.ink },
    eventText: { ...type.small, fontSize: 12, lineHeight: 16, color: colors.ink2, marginTop: 1 },
    bannerClose: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },

    /* ── 최근 본 상품 가로 줄 ── */
    recentBox: { marginBottom: 12 },
    recentTitle: { ...type.chip, fontSize: 13, fontWeight: '800', color: colors.ink2, marginBottom: 8 },
    recentRow: { gap: 10, paddingRight: 4 },
    recentItem: { width: 84 },
    recentPhoto: { width: 84, height: 84, borderRadius: 14, backgroundColor: colors.surface2 },
    recentName: { ...type.small, fontSize: 11.5, lineHeight: 15, color: colors.ink2, fontWeight: '600', marginTop: 5 },
    recentPrice: { ...type.small, fontSize: 11.5, lineHeight: 15, color: colors.ink, fontWeight: '800' },

    /* ── 목록 머리 ── */
    listHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      marginBottom: 10,
    },
    listHeadLeft: { flexDirection: 'row', alignItems: 'baseline', gap: 6, flexShrink: 1 },
    listHeadTitle: { ...type.cardTitle, fontSize: 17, fontWeight: '800' },
    listHeadCount: { ...type.sub, color: colors.ink3, fontWeight: '700' },
    listHeadTools: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    /** 정렬 알약 — 지금 정렬 이름 + ⌄ (누르면 알약 정렬 시트) */
    sortPill: {
      height: 32,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingHorizontal: 11,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    sortPillText: { fontSize: 12.5, lineHeight: 16, fontWeight: '800', color: colors.limeInk },
    /** 세일 필터 알약 */
    saleFilterPill: {
      height: 32,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 10,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    saleFilterPillOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    saleFilterText: { fontSize: 12, lineHeight: 16, fontWeight: '800', color: colors.ink2 },
    saleFilterTextOn: { color: colors.onLime },
    nearNote: { ...type.small, fontSize: 12, color: colors.limeInk, fontWeight: '700', marginTop: -4, marginBottom: 10 },

    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GRID_GAP, rowGap: 14 },

    /* ── 상품 카드 (E · 한 묶음 유리 카드 + B · 글자 줄 배지) ── */
    card: {
      borderRadius: 22,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      overflow: 'hidden',
    },
    cardTap: { flex: 1 },
    cardPhoto: {
      marginTop: 7,
      marginHorizontal: 7,
      aspectRatio: 4 / 5,
      borderRadius: 16,
      overflow: 'hidden',
      backgroundColor: colors.surface2,
    },
    cardImg: { width: '100%', height: '100%', backgroundColor: colors.surface2 },
    /** 품절 — 사진 위 어두운 막 (사진 채도·밝기를 낮춘 느낌) */
    cardSoldDim: {
      position: 'absolute',
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      backgroundColor: 'rgba(5,6,8,0.46)',
    },
    /** 품절 알약 — 사진 왼쪽 위 진한 알약 */
    cardSoldPill: {
      position: 'absolute',
      top: 6,
      left: 6,
      height: 20,
      paddingHorizontal: 7,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(5,6,8,0.82)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.15)',
    },
    cardSoldPillText: { fontSize: 10.5, lineHeight: 14, fontWeight: '800', letterSpacing: 0.1, color: '#FFFFFF' },
    cardBody: { flex: 1, paddingHorizontal: 8, paddingTop: 11, paddingBottom: 14 },
    cardBrandRow: {
      minHeight: 16,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 4,
    },
    cardBrand: {
      flexShrink: 1,
      minWidth: 0,
      fontSize: 10.5,
      lineHeight: 14,
      fontWeight: '700',
      letterSpacing: 0.5,
      color: colors.ink4,
    },
    cardTags: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 },
    /** 혜택 작은 알약 — 높이 16 · 9.5px 800 */
    tag: {
      height: 16,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      paddingHorizontal: 5,
      borderRadius: 5,
      borderWidth: 1,
    },
    tagSale: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    tagPlain: { backgroundColor: colors.inset, borderColor: colors.cardBorder2 },
    tagText: { fontSize: 9.5, lineHeight: 13, fontWeight: '800', letterSpacing: 0.1, color: colors.ink2 },
    tagTextSale: { color: colors.limeInk },
    cardName: {
      marginTop: 4,
      fontSize: 14.5,
      lineHeight: 19,
      fontWeight: '700',
      letterSpacing: -0.2,
      color: colors.ink,
      minHeight: 38,
    },
    cardNameSoldOut: { color: colors.ink3 },
    /** 가격 줄 — 최소 높이 45 고정 + 바닥 정렬 (할인 유무와 무관하게 모든 카드 가격 바닥선 일치) */
    cardPriceBox: { marginTop: 'auto', paddingTop: 8, minHeight: 45, justifyContent: 'flex-end', alignItems: 'flex-start' },
    cardWas: {
      fontSize: 11,
      lineHeight: 14,
      fontWeight: '600',
      letterSpacing: -0.1,
      color: colors.ink3,
      textDecorationLine: 'line-through',
      marginBottom: 1,
    },
    cardNow: {
      fontSize: 16.5,
      lineHeight: 21,
      fontWeight: '800',
      letterSpacing: -0.3,
      color: colors.ink,
    },
    cardNowSale: { color: colors.limeInk },
    cardNowSoldOut: { color: colors.ink3 },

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
