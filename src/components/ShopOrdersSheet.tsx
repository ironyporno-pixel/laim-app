import React, { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { PressableScale } from './PressableScale';
import { TAB_HEADER_BAR } from './TabTopHeader';
import {
  SHOP_ORDER_STATUS_LABEL,
  shopOrderDateText,
  shopOrderSummaryText,
  wonText,
  type ShopOrderRecord,
} from '@/domain/shopOrders';
import { setShopOrdersOpen, useShopOrdersOpen } from '@/store/ShopOrdersStore';
import { colors, radius, type, useThemedStyles } from '@/theme/tokens';
import { loadShopOrders, refreshShopOrder } from '@/utils/shop';

/** 시트가 내려가는 모션(220ms) 뒤에 자재 편집샵을 연다 — 설정 카드와 같은 값 */
const AFTER_CLOSE_MS = 280;

export interface ShopOrdersSheetProps {
  /** 시트를 내린 뒤 자재 편집샵을 연다 (앱 안 브라우저) — 열림 상태는 ShopOrdersStore 로 호스트가 관리 */
  onOpenShop: () => void;
}

/**
 * 「내 주문」 시트 — 자재 편집샵 주문/견적 요청 내역 (2027-01-02)
 *
 *  · 마이 탭의 「내 주문」 타일에서 열린다 (열림 상태는 ShopOrdersStore).
 *  · 앱에서 연 자재 편집샵(https://laim.co.kr/shop/)에서 주문/견적 요청을 접수하면,
 *    웹 화면의 「라임 앱으로 돌아가 내 주문에 저장」이 laim://shop-return?orderNo=… 로 돌아오고
 *    그 기록이 기기 AsyncStorage(`laim:shop:orders:v1`)에 쌓인다.
 *  · 주문번호를 누르면 GET /api/shop/orders?orderNo= 로 접수 상태를 다시 확인한다(연락처 없음).
 *  · 가격은 참고가(예시) · 실제 결제 없음 · 이 목록은 이 기기에만 저장된다.
 */
export function ShopOrdersSheet({ onOpenShop }: ShopOrdersSheetProps) {
  const styles = useThemedStyles(makeStyles);
  const visible = useShopOrdersOpen();
  const [orders, setOrders] = useState<ShopOrderRecord[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(
    () => () => {
      timersRef.current.forEach(clearTimeout);
      timersRef.current = [];
    },
    [],
  );

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setLoaded(false);
    loadShopOrders()
      .then((list) => {
        if (!alive) return;
        setOrders(list);
        setLoaded(true);
      })
      .catch(() => {
        if (alive) setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [visible]);

  /** 시트를 먼저 내리고 모션이 끝난 뒤 자재 편집샵을 연다 — iOS 에서 모달이 겹치지 않게 */
  const openShop = () => {
    setShopOrdersOpen(false);
    const t = setTimeout(() => {
      timersRef.current = timersRef.current.filter((x) => x !== t);
      onOpenShop();
    }, AFTER_CLOSE_MS);
    timersRef.current.push(t);
  };

  const refresh = async (orderNo: string) => {
    if (refreshing) return;
    setRefreshing(orderNo);
    try {
      const rec = await refreshShopOrder(orderNo);
      if (rec) setOrders((prev) => prev.map((o) => (o.orderNo === rec.orderNo ? rec : o)));
    } finally {
      setRefreshing(null);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={() => setShopOrdersOpen(false)}
      floating
      showClose
      topReserve={TAB_HEADER_BAR + 8}>
      <View style={styles.head}>
        <Text style={styles.title}>내 주문</Text>
        <Text style={styles.subtitle}>자재 편집샵 · 주문/견적 요청</Text>
      </View>

      {!loaded ? <Text style={styles.note}>불러오는 중…</Text> : null}

      {loaded && orders.length === 0 ? (
        <View style={styles.empty}>
          <View style={styles.emptyIcon}>
            <Ionicons name="bag-handle-outline" size={26} color={colors.limeInk} />
          </View>
          <Text style={styles.emptyTitle}>아직 요청한 주문이 없어요</Text>
          <Text style={styles.emptySub}>
            자재 편집샵에서 담아 보세요.{'\n'}요청을 남기면 이곳에 차곡차곡 쌓입니다.
          </Text>
          <PressableScale
            onPress={openShop}
            haptic="medium"
            pressedScale={0.98}
            style={styles.emptyBtn}
            accessibilityRole="button"
            accessibilityLabel="자재 편집샵에서 담아 보기">
            <Ionicons name="storefront-outline" size={17} color={colors.onLime} />
            <Text style={styles.emptyBtnText}>자재 편집샵에서 담아 보기</Text>
          </PressableScale>
          <Text style={styles.note}>
            앱에서 연 자재 편집샵에서 주문·견적 요청을 접수하면 이곳에 저장돼요.{'\n'}가격은 참고가(예시), 지금은 온라인 결제가 없습니다.
          </Text>
        </View>
      ) : (
        <>
          {orders.map((o) => (
            <PressableScale
              key={o.orderNo}
              onPress={() => refresh(o.orderNo)}
              haptic="light"
              pressedScale={0.98}
              style={styles.card}
              accessibilityRole="button"
              accessibilityLabel={`주문 ${o.orderNo}, 눌러서 접수 상태 새로고침`}>
              <View style={styles.cardTop}>
                <Text style={styles.no}>{o.orderNo}</Text>
                <Text style={styles.date}>{shopOrderDateText(o.createdAt)}</Text>
              </View>
              <Text style={styles.sum} numberOfLines={2}>
                {shopOrderSummaryText(o)}
              </Text>
              <View style={styles.cardFoot}>
                <View style={styles.chip}>
                  <View style={styles.chipDot} />
                  <Text style={styles.chipText}>{o.statusLabel || SHOP_ORDER_STATUS_LABEL}</Text>
                </View>
                <Text style={styles.total}>{wonText(o.subtotalKrw)}</Text>
              </View>
              {refreshing === o.orderNo ? <Text style={styles.refreshing}>접수 상태 확인 중…</Text> : null}
            </PressableScale>
          ))}
          <Text style={styles.note}>
            주문번호를 누르면 최신 접수 상태를 다시 확인해요.{'\n'}이 목록은 이 기기에만 저장되며, 가격은 참고가(예시)입니다.
          </Text>
        </>
      )}

      {orders.length > 0 ? (
        <PressableScale
          onPress={openShop}
          haptic="medium"
          pressedScale={0.98}
          style={styles.shopBtn}
          accessibilityRole="button"
          accessibilityLabel="자재 편집샵 열기">
          <Ionicons name="storefront-outline" size={17} color={colors.limeInk} />
          <Text style={styles.shopBtnText}>자재 편집샵 열기</Text>
          <Ionicons name="arrow-forward" size={16} color={colors.limeInk} />
        </PressableScale>
      ) : null}
    </BottomSheet>
  );
}

const makeStyles = () =>
  StyleSheet.create({
    head: {
      marginBottom: 14,
    },
    title: {
      ...type.screenTitle,
      fontSize: 23,
      lineHeight: 30,
      fontWeight: '800',
      letterSpacing: -0.5,
    },
    subtitle: {
      ...type.sub,
      color: colors.ink3,
      marginTop: 4,
    },
    empty: {
      alignItems: 'center',
      paddingTop: 18,
      paddingBottom: 10,
      paddingHorizontal: 6,
    },
    emptyIcon: {
      width: 64,
      height: 64,
      borderRadius: 32,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeDim,
      marginBottom: 12,
    },
    emptyTitle: {
      ...type.cardTitle,
      fontSize: 18,
      fontWeight: '800',
      textAlign: 'center',
    },
    emptySub: {
      ...type.body,
      marginTop: 6,
      color: colors.ink3,
      textAlign: 'center',
    },
    emptyBtn: {
      marginTop: 16,
      height: 48,
      paddingHorizontal: 18,
      borderRadius: radius.pill,
      backgroundColor: colors.lime,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
    },
    emptyBtnText: {
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '800',
      letterSpacing: -0.2,
      color: colors.onLime,
    },
    note: {
      ...type.small,
      marginTop: 14,
      color: colors.ink3,
      lineHeight: 18,
      textAlign: 'center',
    },
    card: {
      borderRadius: radius.xl,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 14,
      paddingVertical: 13,
      marginBottom: 10,
      gap: 5,
    },
    cardTop: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: 10,
    },
    no: {
      ...type.bodyBold,
      fontSize: 15,
      letterSpacing: 0.3,
      color: colors.ink,
    },
    date: {
      ...type.small,
      color: colors.ink3,
    },
    sum: {
      ...type.body,
      fontSize: 14.5,
      lineHeight: 20,
      color: colors.ink2,
    },
    cardFoot: {
      marginTop: 4,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    chip: {
      flexShrink: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
    },
    chipDot: {
      width: 5,
      height: 5,
      borderRadius: 3,
      backgroundColor: colors.limeInk,
    },
    chipText: {
      fontSize: 12,
      lineHeight: 16,
      fontWeight: '700',
      color: colors.ink,
    },
    total: {
      fontSize: 16,
      lineHeight: 21,
      fontWeight: '800',
      color: colors.ink,
    },
    refreshing: {
      ...type.small,
      color: colors.ink3,
    },
    shopBtn: {
      marginTop: 4,
      height: 48,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      backgroundColor: colors.surface2,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    shopBtnText: {
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '800',
      color: colors.limeInk,
    },
  });
