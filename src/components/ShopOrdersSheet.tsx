import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Linking, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  ApiClientError,
  apiCancelShopOrder,
  apiCreateShopClaim,
  apiGetMyShopOrders,
  apiGetMyShopPoints,
  apiGetMyShopRestock,
  getStoredToken,
} from '@/api/client';
import { BottomSheet } from './BottomSheet';
import { GhostButton, PrimaryButton } from './Buttons';
import { PressableScale } from './PressableScale';
import { TAB_HEADER_BAR } from './TabTopHeader';
import { defaultShopAddress, type ShopAddress } from '@/domain/shopAddress';
import {
  SHOP_CANCEL_FORM_EMPTY,
  SHOP_CLAIM_FORM_EMPTY,
  SHOP_CLAIM_REASONS,
  SHOP_CLAIM_LIMITS,
  claimDetailCounter,
  initialClaimPhone,
  shopCancelPayload,
  shopCancelResultOk,
  shopClaimErrorText,
  shopClaimFromResponse,
  shopClaimHint,
  shopClaimKindLabel,
  shopClaimLine,
  shopClaimPayload,
  shopOrderActionFor,
  shopOrderActionLabel,
  shopClaimInProgress,
  validateShopCancelForm,
  validateShopClaimForm,
  type ShopCancelForm,
  type ShopClaimForm,
  type ShopClaimKind,
} from '@/domain/shopClaims';
import {
  SHOP_ORDER_STATUS_LABEL,
  shopOrderAmount,
  shopOrderDateText,
  shopOrderShippingText,
  shopOrderSummaryText,
  shopOrderTrackingText,
  shopOrdersFromMeApi,
  wonText,
  type ShopOrderRecord,
} from '@/domain/shopOrders';
import {
  parseShopPoints,
  parseShopRestockList,
  shopPointAmountText,
  type ShopPointsSummary,
  type ShopRestockItem,
} from '@/domain/shopMy';
import { setShopOrdersOpen, useShopOrdersOpen } from '@/store/ShopOrdersStore';
import { setShopReviewIntent } from '@/store/ShopReviewIntent';
import { colors, radius, type, useThemedStyles } from '@/theme/tokens';
import {
  loadShopAddresses,
  loadShopOrders,
  lookupShopOrder,
  mergeShopOrdersFromServer,
  refreshShopOrder,
  saveShopOrder,
} from '@/utils/shop';

/** 시트가 내려가는 모션(220ms) 뒤에 자재 편집샵을 연다 — 설정 카드와 같은 값 */
const AFTER_CLOSE_MS = 280;

export interface ShopOrdersSheetProps {
  /** 시트를 내린 뒤 자재 편집샵(`/shop` 네이티브 화면)을 연다 — 열림 상태는 ShopOrdersStore 로 호스트가 관리 */
  onOpenShop: () => void;
}

type OrdersView = 'list' | 'cancel' | 'claim' | 'done';

interface DoneInfo {
  orderNo: string;
  title: string;
  text: string;
}

/**
 * 「내 주문」 시트 — 자재 편집샵 주문/견적 요청 내역 + 주문 취소 · 반품/교환 요청 (2027-01-02)
 *
 *  · 마이 탭의 「내 주문」 타일에서 열린다 (열림 상태는 ShopOrdersStore).
 *  · 앱 안 자재 편집샵(`/shop`)에서 주문/견적 요청을 접수하면 그 기록이 기기 AsyncStorage
 *    (`laim:shop:orders:v1`)에 즉시 쌓인다.
 *  · 카드를 누르면 펼쳐지며(접수 상태 새로고침) 그 주문 상태에 맞는 버튼 하나가 보인다:
 *      requested · confirmed · awaiting_payment → 「주문 취소」  (입금 전 — 바로 취소 · POST /api/shop/orders/:orderNo/cancel)
 *      paid · ordered                           → 「취소 요청」  (사유 선택 · POST .../claims { kind:'cancel' })
 *      completed                                → 「반품·교환 요청」 (반품/교환 + 사유 + 상세 · POST .../claims)
 *  · 본인 확인은 주문 때 입력한 휴대폰 번호(기기에만 저장돼 있다)를 자동으로 채우고, 없으면 입력란에 받는다.
 *  · 화면 전환은 모두 이 시트 안에서 한다(list → cancel/claim → done → list) — Modal 을 새로 띄우지 않아
 *    iOS 모달 겹침이 없다.
 *  · 진행 중(접수·승인)인 요청이 있으면 카드에 `반품 요청 접수됨` 처럼 현재 상태만 보여 주고 새 요청 버튼은 숨긴다.
 *  · 가격은 참고가(예시) · 실제 결제 없음 · 이 목록은 이 기기에만 저장된다.
 *  · 2027-01-02 · 0043: 카드 펼침에 상품 금액 · 배송비(무료면 '무료') · 총 결제 금액, 배송 정보(택배사 · 송장번호 · 배송 조회 링크).
 *    목록 위에 「주문번호로 조회」 접이식 — 주문번호 + 휴대폰 번호(뒷자리 4자리 가능)로 다른 기기 주문을 불러온다.
 */
export function ShopOrdersSheet({ onOpenShop }: ShopOrdersSheetProps) {
  const styles = useThemedStyles(makeStyles);
  const visible = useShopOrdersOpen();
  const [orders, setOrders] = useState<ShopOrderRecord[]>([]);
  const [addresses, setAddresses] = useState<ShopAddress[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  /* ── 시트 안 화면 전환 (list → cancel / claim → done) ── */
  const [view, setView] = useState<OrdersView>('list');
  const [expandedNo, setExpandedNo] = useState<string | null>(null);
  const [activeNo, setActiveNo] = useState<string | null>(null);
  const [cancelForm, setCancelForm] = useState<ShopCancelForm>(SHOP_CANCEL_FORM_EMPTY);
  const [claimForm, setClaimForm] = useState<ShopClaimForm>(SHOP_CLAIM_FORM_EMPTY);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [doneInfo, setDoneInfo] = useState<DoneInfo | null>(null);
  /* ── 주문번호로 조회 (다른 기기 주문 불러오기 · 2027-01-02 · 0043) ── */
  const [lookupOpen, setLookupOpen] = useState(false);
  const [lookupNo, setLookupNo] = useState('');
  const [lookupPhone, setLookupPhone] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [lookupNotice, setLookupNotice] = useState('');
  /* ── 로그인 계정에 묶인 내 자재 주문 · 적립금 · 재입고 알림 (2027-01-02 · 0047~0053) ── */
  const [points, setPoints] = useState<ShopPointsSummary | null>(null);
  const [restockList, setRestockList] = useState<ShopRestockItem[]>([]);
  /** 적립금 내역 펼침 (잔액만 보이고 누르면 내역) */
  const [pointsOpen, setPointsOpen] = useState(false);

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
    setView('list');
    setExpandedNo(null);
    setActiveNo(null);
    setFormErrors({});
    setFormError('');
    setSubmitting(false);
    setLookupOpen(false);
    setLookupNo('');
    setLookupPhone('');
    setLookupBusy(false);
    setLookupError('');
    setLookupNotice('');
    loadShopOrders()
      .then((list) => {
        if (!alive) return;
        setOrders(list);
        setLoaded(true);
      })
      .catch(() => {
        if (alive) setLoaded(true);
      });
    loadShopAddresses()
      .then((list) => {
        if (alive) setAddresses(list);
      })
      .catch(() => {});
    setPoints(null);
    setRestockList([]);
    setPointsOpen(false);
    // 로그인 상태면 서버에서 내 주문 · 적립금 · 재입고 알림을 함께 불러온다 (비회원은 기기 기록만)
    const token = getStoredToken();
    if (token) {
      apiGetMyShopOrders(token)
        .then(async (res) => {
          const merged = await mergeShopOrdersFromServer(shopOrdersFromMeApi(res));
          if (alive) setOrders(merged);
        })
        .catch(() => {});
      apiGetMyShopPoints(token)
        .then((res) => {
          if (alive) setPoints(parseShopPoints(res));
        })
        .catch(() => {});
      apiGetMyShopRestock(token)
        .then((res) => {
          if (alive) setRestockList(parseShopRestockList(res));
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [visible]);

  const activeOrder = useMemo(
    () => (activeNo ? orders.find((o) => o.orderNo === activeNo) ?? null : null),
    [activeNo, orders],
  );

  /** 완료 주문의 상품 「리뷰 쓰기」 — 의도를 남기고 자재 편집샵을 연다(그 상품 상세의 리뷰 쓰기 화면이 곧장 열린다) */
  const writeReview = (orderNo: string, sku: string) => {
    setShopReviewIntent({ sku, orderNo });
    openShop();
  };

  /** 시트를 먼저 내리고 모션이 끝난 뒤 자재 편집샵을 연다 — iOS 에서 모달이 겹치지 않게 */
  const openShop = () => {
    setShopOrdersOpen(false);
    const t = setTimeout(() => {
      timersRef.current = timersRef.current.filter((x) => x !== t);
      onOpenShop();
    }, AFTER_CLOSE_MS);
    timersRef.current.push(t);
  };

  const refresh = useCallback(async (orderNo: string) => {
    setRefreshing(orderNo);
    try {
      const rec = await refreshShopOrder(orderNo);
      if (rec) setOrders((prev) => prev.map((o) => (o.orderNo === rec.orderNo ? rec : o)));
    } finally {
      setRefreshing(null);
    }
  }, []);

  const toggleCard = (o: ShopOrderRecord) => {
    if (expandedNo === o.orderNo) {
      setExpandedNo(null);
      return;
    }
    setExpandedNo(o.orderNo);
    void refresh(o.orderNo);
  };

  const phoneFallback = () => defaultShopAddress(addresses)?.phone ?? '';

  /** 주문번호 + 연락처로 조회 → 이 기기 「내 주문」에 저장하고 그 카드를 펼친다 */
  const submitLookup = async () => {
    if (lookupBusy) return;
    setLookupError('');
    setLookupNotice('');
    setLookupBusy(true);
    try {
      const res = await lookupShopOrder(lookupNo, lookupPhone);
      if (!res.ok) {
        setLookupError(res.message);
        return;
      }
      setOrders((prev) => {
        const rest = prev.filter((o) => o.orderNo !== res.record.orderNo);
        return [res.record, ...rest].sort((a, b) => b.createdAt - a.createdAt);
      });
      setExpandedNo(res.record.orderNo);
      setLookupOpen(false);
      setLookupNo('');
      setLookupPhone('');
      setLookupNotice(`주문을 불러왔어요 · ${res.record.orderNo}`);
    } finally {
      setLookupBusy(false);
    }
  };

  const openTracking = (o: ShopOrderRecord) => {
    if (!o.trackingUrl) return;
    void Linking.openURL(o.trackingUrl).catch(() => {});
  };

  /** 「주문 취소」(입금 전) 화면 열기 */
  const openCancel = (o: ShopOrderRecord) => {
    setActiveNo(o.orderNo);
    setCancelForm({ ...SHOP_CANCEL_FORM_EMPTY, phone: initialClaimPhone(o.phone, phoneFallback()) });
    setFormErrors({});
    setFormError('');
    setView('cancel');
  };

  /** 「취소 요청」·「반품·교환 요청」 화면 열기 */
  const openClaim = (o: ShopOrderRecord, kind?: ShopClaimKind) => {
    const action = shopOrderActionFor(o.status);
    const initialKind: ShopClaimKind = kind ?? (action === 'request_cancel' ? 'cancel' : 'return');
    setActiveNo(o.orderNo);
    setClaimForm({ ...SHOP_CLAIM_FORM_EMPTY, kind: initialKind, phone: initialClaimPhone(o.phone, phoneFallback()) });
    setFormErrors({});
    setFormError('');
    setView('claim');
  };

  const backToList = (orderNo?: string) => {
    setView('list');
    setFormErrors({});
    setFormError('');
    if (orderNo) setExpandedNo(orderNo);
  };

  const submitCancel = async () => {
    if (submitting || !activeOrder) return;
    const checked = validateShopCancelForm(cancelForm);
    if (!checked.ok) {
      setFormErrors(checked.errors as Record<string, string>);
      setFormError('');
      return;
    }
    setFormErrors({});
    setFormError('');
    setSubmitting(true);
    try {
      const res = await apiCancelShopOrder(activeOrder.orderNo, shopCancelPayload(checked.value));
      if (!shopCancelResultOk(res)) {
        throw new ApiClientError(0, 'bad_response', '취소 결과를 확인하지 못했어요. 잠시 후 내 주문에서 확인해 주세요.');
      }
      const updated: ShopOrderRecord = {
        ...activeOrder,
        status: 'cancelled',
        statusLabel: '취소됨',
        claim: activeOrder.claim ?? null,
      };
      await saveShopOrder(updated);
      setOrders((prev) => prev.map((o) => (o.orderNo === updated.orderNo ? updated : o)));
      setDoneInfo({
        orderNo: updated.orderNo,
        title: '주문을 취소했어요',
        text: '이 주문은 취소됐어요. 다시 주문하시려면 자재 편집샵에서 새로 담아 주세요.',
      });
      setView('done');
    } catch (e) {
      const err = e as ApiClientError;
      setFormError(shopClaimErrorText(err?.status, err?.code, err?.message));
    } finally {
      setSubmitting(false);
    }
  };

  const submitClaim = async () => {
    if (submitting || !activeOrder) return;
    const checked = validateShopClaimForm(claimForm);
    if (!checked.ok) {
      setFormErrors(checked.errors as Record<string, string>);
      setFormError('');
      return;
    }
    setFormErrors({});
    setFormError('');
    setSubmitting(true);
    try {
      const res = await apiCreateShopClaim(activeOrder.orderNo, shopClaimPayload(checked.value));
      const claim = shopClaimFromResponse(res);
      if (!claim) {
        throw new ApiClientError(0, 'bad_response', '접수 결과를 확인하지 못했어요. 잠시 후 내 주문에서 확인해 주세요.');
      }
      const updated: ShopOrderRecord = { ...activeOrder, claim };
      await saveShopOrder(updated);
      setOrders((prev) => prev.map((o) => (o.orderNo === updated.orderNo ? updated : o)));
      setDoneInfo({
        orderNo: updated.orderNo,
        title: `${shopClaimKindLabel(claim.kind)}을 접수했어요`,
        text: '확인 후 연락드릴게요. 처리 결과는 내 주문 카드에 표시돼요.',
      });
      setView('done');
    } catch (e) {
      const err = e as ApiClientError;
      setFormError(shopClaimErrorText(err?.status, err?.code, err?.message));
    } finally {
      setSubmitting(false);
    }
  };

  const claimAction = activeOrder ? shopOrderActionFor(activeOrder.status) : null;
  const claimKindLocked = claimAction === 'request_cancel';

  /* ── footer — 화면마다 다른 주 버튼 ── */
  const footer =
    view === 'cancel' ? (
      <PrimaryButton
        label={submitting ? '취소하는 중…' : '주문 취소하기'}
        disabled={submitting}
        onPress={() => void submitCancel()}
      />
    ) : view === 'claim' ? (
      <PrimaryButton
        label={submitting ? '접수하는 중…' : '요청 접수'}
        disabled={submitting}
        onPress={() => void submitClaim()}
      />
    ) : view === 'done' ? (
      <PrimaryButton label="내 주문으로" onPress={() => backToList(doneInfo?.orderNo)} />
    ) : null;

  return (
    <BottomSheet
      visible={visible}
      onClose={() => setShopOrdersOpen(false)}
      floating
      showClose
      topReserve={TAB_HEADER_BAR + 8}
      footer={footer}>
      {view === 'list' ? (
        <>
          <View style={styles.head}>
            <Text style={styles.title}>내 주문</Text>
            <Text style={styles.subtitle}>자재 편집샵 · 주문/견적 요청</Text>
          </View>

          {/* 주문번호로 조회 — 다른 기기에서 요청한 주문 불러오기 */}
          <View style={styles.lookupBox} testID="shop-lookup-box">
            <PressableScale
              onPress={() => {
                setLookupOpen((v) => !v);
                setLookupError('');
              }}
              haptic="light"
              pressedScale={0.98}
              style={styles.lookupToggle}
              accessibilityRole="button"
              accessibilityState={{ expanded: lookupOpen }}
              accessibilityLabel={lookupOpen ? '주문번호로 조회 접기' : '주문번호로 조회 펼치기'}>
              <Text style={styles.lookupToggleText}>주문번호로 조회</Text>
              <Ionicons name={lookupOpen ? 'chevron-up' : 'chevron-down'} size={16} color={colors.ink3} />
            </PressableScale>
            {lookupOpen ? (
              <View style={styles.lookupBody}>
                <TextInput
                  value={lookupNo}
                  onChangeText={(v) => {
                    setLookupNo(v.toUpperCase());
                    if (lookupError) setLookupError('');
                  }}
                  placeholder="주문번호 (LM-20270102-ABCD)"
                  placeholderTextColor={colors.ink4}
                  style={[styles.input, !!lookupError && styles.inputErr]}
                  maxLength={24}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  accessibilityLabel="주문번호"
                  testID="shop-lookup-no"
                />
                <TextInput
                  value={lookupPhone}
                  onChangeText={(v) => {
                    setLookupPhone(v);
                    if (lookupError) setLookupError('');
                  }}
                  placeholder="주문하실 때 휴대폰 번호 (뒷자리 4자리 가능)"
                  placeholderTextColor={colors.ink4}
                  style={[styles.input, !!lookupError && styles.inputErr]}
                  maxLength={20}
                  keyboardType="phone-pad"
                  autoCorrect={false}
                  accessibilityLabel="주문자 휴대폰 번호"
                  testID="shop-lookup-phone"
                />
                {lookupError ? <Text style={styles.fieldError} testID="shop-lookup-error">{lookupError}</Text> : null}
                <PrimaryButton
                  label={lookupBusy ? '불러오는 중…' : '주문 불러오기'}
                  disabled={lookupBusy}
                  onPress={() => void submitLookup()}
                />
                <Text style={styles.fieldHint}>다른 기기에서 요청한 주문도 주문번호와 연락처로 불러올 수 있어요.</Text>
              </View>
            ) : null}
            {lookupNotice ? (
              <Text style={styles.lookupNotice} testID="shop-lookup-notice">
                {lookupNotice}
              </Text>
            ) : null}
          </View>

          {/* 내 적립금 · 재입고 알림 (로그인 계정 · 2027-01-02 · 0049 · 0053) */}
          {points || restockList.length > 0 ? (
            <View style={styles.accountBox} testID="shop-my-account">
              {points ? (
                <PressableScale
                  onPress={() => setPointsOpen((v) => !v)}
                  haptic="light"
                  pressedScale={0.985}
                  style={styles.pointsRow}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: pointsOpen }}
                  accessibilityLabel={`내 적립금 ${wonText(points.balance)}, 내역 ${pointsOpen ? '접기' : '보기'}`}
                  testID="shop-points-row">
                  <Ionicons name="gift-outline" size={16} color={colors.limeInk} />
                  <Text style={styles.pointsLabel}>내 적립금</Text>
                  <Text style={styles.pointsValue} testID="shop-points-balance">
                    {wonText(points.balance)}
                  </Text>
                  <Ionicons name={pointsOpen ? 'chevron-up' : 'chevron-down'} size={16} color={colors.ink3} />
                </PressableScale>
              ) : null}
              {points && pointsOpen ? (
                points.ledger.length === 0 ? (
                  <Text style={styles.pointsEmpty}>아직 적립금 내역이 없어요. 배송 완료된 주문에 적립돼요.</Text>
                ) : (
                  <View style={styles.pointsLedger} testID="shop-points-ledger">
                    {points.ledger.slice(0, 8).map((it) => (
                      <View key={`${it.id}-${it.createdAt}`} style={styles.ledgerRow}>
                        <Text style={styles.ledgerLabel} numberOfLines={1}>
                          {it.typeLabel}
                          {it.orderNo ? ` · ${it.orderNo}` : ''}
                        </Text>
                        <Text style={[styles.ledgerAmount, it.amount < 0 && styles.ledgerAmountMinus]}>
                          {shopPointAmountText(it.amount)}
                        </Text>
                      </View>
                    ))}
                  </View>
                )
              ) : null}
              {restockList.length > 0 ? (
                <View style={styles.restockList} testID="shop-restock-list">
                  <Text style={styles.restockTitle}>재입고 알림 신청 {restockList.length}개</Text>
                  {restockList.slice(0, 5).map((it) => (
                    <Text key={it.sku} style={styles.restockItem} numberOfLines={1}>
                      {it.name} · {shopOrderDateText(it.requestedAt).slice(0, 10)} 신청
                    </Text>
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}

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
                앱에서 연 자재 편집샵에서 주문·견적 요청을 접수하면 이곳에 저장돼요.{'\n'}지금은 온라인 결제가 없습니다.
              </Text>
            </View>
          ) : (
            <>
              {orders.map((o) => {
                const open = expandedNo === o.orderNo;
                const action = shopOrderActionFor(o.status);
                const inProgress = shopClaimInProgress(o.claim);
                const claimLine = shopClaimLine(o.claim);
                const canAct = !!action && !inProgress;
                return (
                  <View key={o.orderNo} style={styles.card} testID={`shop-order-${o.orderNo}`}>
                    <PressableScale
                      onPress={() => toggleCard(o)}
                      haptic="light"
                      pressedScale={0.98}
                      style={styles.cardTap}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: open }}
                      accessibilityLabel={`주문 ${o.orderNo}, ${open ? '접기' : '펼쳐서 상태와 변경 버튼 보기'}`}>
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
                        <Text style={styles.total}>{wonText(shopOrderAmount(o))}</Text>
                      </View>
                      {claimLine ? (
                        <Text style={styles.claimLine} testID="shop-order-claim-line">
                          {claimLine}
                        </Text>
                      ) : null}
                      {refreshing === o.orderNo ? <Text style={styles.refreshing}>접수 상태 확인 중…</Text> : null}
                    </PressableScale>

                    {open ? (
                      <View style={styles.cardBody}>
                        {o.items.slice(0, 4).map((it, i) => (
                          <View key={`${it.name}-${i}`} style={styles.bodyItemRow}>
                            <Text style={styles.bodyItem} numberOfLines={2}>
                              {it.name} × {it.qty}
                              {it.optionsText ? `\n${it.optionsText}` : ''}
                            </Text>
                            {/* 배송 완료 주문 — 그 상품의 리뷰 쓰기로 (2027-01-02 · 6차) */}
                            {o.status === 'completed' && it.sku ? (
                              <PressableScale
                                onPress={() => writeReview(o.orderNo, it.sku as string)}
                                haptic="light"
                                hitSlop={6}
                                pressedScale={0.95}
                                style={styles.reviewBtn}
                                accessibilityRole="button"
                                accessibilityLabel={`${it.name} 리뷰 쓰기`}
                                testID={`shop-order-review-${it.sku}`}>
                                <Text style={styles.reviewBtnText}>리뷰 쓰기</Text>
                              </PressableScale>
                            ) : null}
                          </View>
                        ))}
                        {o.items.length > 4 ? <Text style={styles.bodyItem}>외 {o.items.length - 4}종</Text> : null}

                        <View style={styles.totalsBox} testID={`shop-order-totals-${o.orderNo}`}>
                          <View style={styles.totalsRow}>
                            <Text style={styles.totalsLabel}>상품 금액</Text>
                            <Text style={styles.totalsValue}>{wonText(o.itemsSubtotalKrw || o.subtotalKrw)}</Text>
                          </View>
                          <View style={styles.totalsRow}>
                            <Text style={styles.totalsLabel}>배송비</Text>
                            <Text style={styles.totalsValue} testID={`shop-order-shipping-${o.orderNo}`}>
                              {shopOrderShippingText(o)}
                            </Text>
                          </View>
                          <View style={styles.totalsDivider} />
                          <View style={styles.totalsRow}>
                            <Text style={styles.totalsLabelStrong}>총 결제 금액</Text>
                            <Text style={styles.totalsValueStrong}>{wonText(shopOrderAmount(o))}</Text>
                          </View>
                        </View>

                        {shopOrderTrackingText(o) ? (
                          <View style={styles.shipBox} testID={`shop-order-ship-${o.orderNo}`}>
                            <Text style={styles.shipTitle}>배송 정보</Text>
                            <Text style={styles.shipText}>{shopOrderTrackingText(o)}</Text>
                            {o.trackingUrl ? (
                              <PressableScale
                                onPress={() => openTracking(o)}
                                haptic="light"
                                pressedScale={0.97}
                                style={styles.shipLinkBtn}
                                accessibilityRole="link"
                                accessibilityLabel={`${o.orderNo} 배송 조회 열기`}
                                testID={`shop-order-track-${o.orderNo}`}>
                                <Text style={styles.shipLink}>배송 조회</Text>
                                <Ionicons name="open-outline" size={14} color={colors.limeInk} />
                              </PressableScale>
                            ) : (
                              <Text style={styles.shipHint}>택배사 배송 조회 없이 직접 전달해요.</Text>
                            )}
                          </View>
                        ) : null}

                        {o.claim ? (
                          <View style={styles.claimBox} testID="shop-order-claim-box">
                            <Text style={styles.claimBoxTitle}>{shopClaimLine(o.claim)}</Text>
                            {shopClaimHint(o.claim) ? (
                              <Text style={styles.claimBoxSub}>{shopClaimHint(o.claim)}</Text>
                            ) : null}
                          </View>
                        ) : null}

                        {canAct && action ? (
                          <PressableScale
                            onPress={() => (action === 'cancel' ? openCancel(o) : openClaim(o))}
                            haptic="medium"
                            pressedScale={0.98}
                            style={styles.actionBtn}
                            testID="shop-order-action"
                            accessibilityRole="button"
                            accessibilityLabel={`${o.orderNo} ${shopOrderActionLabel(action)}`}>
                            <Text style={styles.actionBtnText}>{shopOrderActionLabel(action)}</Text>
                          </PressableScale>
                        ) : null}
                        {!canAct && action && inProgress ? (
                          <Text style={styles.waitText}>요청 처리 결과를 기다려 주세요.</Text>
                        ) : null}
                        {o.status === 'cancelled' ? (
                          <Text style={styles.waitText}>취소된 주문이에요.</Text>
                        ) : null}

                        <PressableScale
                          onPress={() => void refresh(o.orderNo)}
                          haptic="light"
                          hitSlop={6}
                          style={styles.refreshBtn}
                          accessibilityRole="button"
                          accessibilityLabel="접수 상태 새로고침">
                          <Text style={styles.refreshText}>상태 새로고침</Text>
                        </PressableScale>
                      </View>
                    ) : null}
                  </View>
                );
              })}
              <Text style={styles.note}>
                주문을 누르면 펼쳐지고 접수 상태를 다시 확인해요.{'\n'}이 목록은 이 기기에만 저장됩니다.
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
        </>
      ) : view === 'cancel' && activeOrder ? (
        <View style={styles.stepWrap} testID="shop-cancel-view">
          <GhostButton label="내 주문으로" icon="chevron-back" small onPress={() => backToList(activeOrder.orderNo)} style={styles.backBtn} />
          <Text style={styles.stepTitle}>주문 취소</Text>
          <Text style={styles.stepSub}>
            {activeOrder.orderNo} · {activeOrder.statusLabel}
          </Text>
          <View style={styles.stepBox}>
            <Text style={styles.stepBoxText}>
              아직 입금 전 주문이에요. 취소하면 되돌릴 수 없어요.
            </Text>
          </View>

          <View style={styles.field}>
            <View style={styles.fieldHead}>
              <Text style={styles.fieldLabel}>휴대폰 번호</Text>
              <Text style={styles.fieldReq}>본인 확인</Text>
            </View>
            <TextInput
              value={cancelForm.phone}
              onChangeText={(v) => setCancelForm((f) => ({ ...f, phone: v }))}
              placeholder="010-0000-0000"
              placeholderTextColor={colors.ink4}
              style={[styles.input, !!formErrors.phone && styles.inputErr]}
              maxLength={20}
              keyboardType="phone-pad"
              autoCorrect={false}
              accessibilityLabel="주문자 휴대폰 번호"
              testID="shop-cancel-phone"
            />
            {formErrors.phone ? <Text style={styles.fieldError}>{formErrors.phone}</Text> : null}
            <Text style={styles.fieldHint}>주문하실 때 입력한 번호예요. 뒷자리 4자리만 넣어도 돼요.</Text>
          </View>

          <View style={styles.field}>
            <View style={styles.fieldHead}>
              <Text style={styles.fieldLabel}>취소 사유</Text>
              <Text style={styles.fieldOpt}>선택</Text>
            </View>
            <View style={styles.chips}>
              {SHOP_CLAIM_REASONS.map((r) => {
                const on = cancelForm.reason === r;
                return (
                  <PressableScale
                    key={r}
                    onPress={() => setCancelForm((f) => ({ ...f, reason: on ? '' : r }))}
                    haptic="selection"
                    pressedScale={0.96}
                    style={[styles.reasonChip, on && styles.reasonChipOn]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`취소 사유 ${r}${on ? ' 선택됨' : ''}`}>
                    <Text style={[styles.reasonChipText, on && styles.reasonChipTextOn]}>
                      {on ? '✓ ' : ''}
                      {r}
                    </Text>
                  </PressableScale>
                );
              })}
            </View>
          </View>

          {formError ? (
            <View style={styles.errBox}>
              <Text style={styles.errText}>{formError}</Text>
            </View>
          ) : null}
        </View>
      ) : view === 'claim' && activeOrder ? (
        <View style={styles.stepWrap} testID="shop-claim-view">
          <GhostButton label="내 주문으로" icon="chevron-back" small onPress={() => backToList(activeOrder.orderNo)} style={styles.backBtn} />
          <Text style={styles.stepTitle}>
            {claimKindLocked ? '취소 요청' : claimForm.kind === 'exchange' ? '교환 요청' : '반품 요청'}
          </Text>
          <Text style={styles.stepSub}>
            {activeOrder.orderNo} · {activeOrder.statusLabel}
          </Text>
          {claimKindLocked ? (
            <View style={styles.stepBox}>
              <Text style={styles.stepBoxText}>
                입금 확인·발주 이후 주문이에요. 취소 요청을 남기면 확인 후 환불·취소를 도와드려요.
              </Text>
            </View>
          ) : (
            <View style={styles.kindRow}>
              {(['return', 'exchange'] as ShopClaimKind[]).map((k) => {
                const on = claimForm.kind === k;
                return (
                  <PressableScale
                    key={k}
                    onPress={() => setClaimForm((f) => ({ ...f, kind: k }))}
                    haptic="selection"
                    pressedScale={0.97}
                    style={[styles.kindBtn, on && styles.kindBtnOn]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on, checked: on }}
                    accessibilityLabel={`${shopClaimKindLabel(k)}${on ? ' 선택됨' : ''}`}>
                    <Text style={[styles.kindBtnText, on && styles.kindBtnTextOn]}>{shopClaimKindLabel(k)}</Text>
                  </PressableScale>
                );
              })}
            </View>
          )}

          <View style={styles.field}>
            <View style={styles.fieldHead}>
              <Text style={styles.fieldLabel}>사유</Text>
              <Text style={styles.fieldReq}>필수</Text>
            </View>
            <View style={styles.chips}>
              {SHOP_CLAIM_REASONS.map((r) => {
                const on = claimForm.reason === r;
                return (
                  <PressableScale
                    key={r}
                    onPress={() => setClaimForm((f) => ({ ...f, reason: on ? '' : r }))}
                    haptic="selection"
                    pressedScale={0.96}
                    style={[styles.reasonChip, on && styles.reasonChipOn]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`사유 ${r}${on ? ' 선택됨' : ''}`}>
                    <Text style={[styles.reasonChipText, on && styles.reasonChipTextOn]}>
                      {on ? '✓ ' : ''}
                      {r}
                    </Text>
                  </PressableScale>
                );
              })}
            </View>
            {formErrors.reason ? <Text style={styles.fieldError}>{formErrors.reason}</Text> : null}
          </View>

          <View style={styles.field}>
            <View style={styles.fieldHead}>
              <Text style={styles.fieldLabel}>상세 내용</Text>
              <Text style={styles.fieldOpt}>선택</Text>
            </View>
            <TextInput
              value={claimForm.detail}
              onChangeText={(v) => setClaimForm((f) => ({ ...f, detail: v }))}
              placeholder="예) 포장은 뜯지 않았어요. 다른 색상으로 바꾸고 싶어요."
              placeholderTextColor={colors.ink4}
              style={[styles.input, styles.inputMulti, !!formErrors.detail && styles.inputErr]}
              maxLength={SHOP_CLAIM_LIMITS.detailMax}
              multiline
              autoCorrect={false}
              accessibilityLabel="상세 내용 선택"
              testID="shop-claim-detail"
            />
            <Text style={styles.fieldHint}>{claimDetailCounter(claimForm.detail)}</Text>
            {formErrors.detail ? <Text style={styles.fieldError}>{formErrors.detail}</Text> : null}
          </View>

          <View style={styles.field}>
            <View style={styles.fieldHead}>
              <Text style={styles.fieldLabel}>휴대폰 번호</Text>
              <Text style={styles.fieldReq}>본인 확인</Text>
            </View>
            <TextInput
              value={claimForm.phone}
              onChangeText={(v) => setClaimForm((f) => ({ ...f, phone: v }))}
              placeholder="010-0000-0000"
              placeholderTextColor={colors.ink4}
              style={[styles.input, !!formErrors.phone && styles.inputErr]}
              maxLength={20}
              keyboardType="phone-pad"
              autoCorrect={false}
              accessibilityLabel="주문자 휴대폰 번호"
              testID="shop-claim-phone"
            />
            {formErrors.phone ? <Text style={styles.fieldError}>{formErrors.phone}</Text> : null}
            <Text style={styles.fieldHint}>주문하실 때 입력한 번호예요. 뒷자리 4자리만 넣어도 돼요.</Text>
          </View>

          {formError ? (
            <View style={styles.errBox}>
              <Text style={styles.errText}>{formError}</Text>
            </View>
          ) : null}
        </View>
      ) : view === 'done' && doneInfo ? (
        <View style={styles.done} testID="shop-claim-done">
          <View style={styles.doneIcon}>
            <Ionicons name="checkmark" size={32} color={colors.onLime} />
          </View>
          <Text style={styles.doneTitle}>{doneInfo.title}</Text>
          <Text style={styles.doneOrder}>{doneInfo.orderNo}</Text>
          <Text style={styles.doneSub}>{doneInfo.text}</Text>
        </View>
      ) : (
        <View style={styles.stepWrap}>
          <Text style={styles.note}>주문을 찾을 수 없어요.</Text>
          <GhostButton label="내 주문으로" small onPress={() => backToList()} style={styles.backBtn} />
        </View>
      )}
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
    lookupBox: {
      borderRadius: radius.xl,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      marginBottom: 12,
      overflow: 'hidden',
    },
    lookupToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 14,
      paddingVertical: 12,
      gap: 8,
    },
    lookupToggleText: { ...type.chip, fontSize: 14.5, fontWeight: '800', color: colors.ink },
    lookupBody: { paddingHorizontal: 14, paddingBottom: 14, gap: 8 },
    lookupNotice: {
      ...type.small,
      fontSize: 12.5,
      fontWeight: '700',
      color: colors.limeInk,
      paddingHorizontal: 14,
      paddingBottom: 12,
      marginTop: -4,
    },
    totalsBox: {
      marginTop: 6,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      paddingHorizontal: 12,
      paddingVertical: 9,
      gap: 4,
    },
    totalsRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 },
    totalsLabel: { ...type.sub, fontSize: 13, color: colors.ink2, fontWeight: '600' },
    totalsLabelStrong: { ...type.chip, fontSize: 13.5, fontWeight: '800', color: colors.ink },
    totalsValue: { ...type.chip, fontSize: 13.5, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
    totalsValueStrong: { ...type.chip, fontSize: 15, fontWeight: '900', color: colors.ink, fontVariant: ['tabular-nums'] },
    totalsDivider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line2, marginVertical: 3 },
    shipBox: {
      marginTop: 6,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      paddingHorizontal: 12,
      paddingVertical: 9,
      gap: 3,
    },
    shipTitle: { ...type.badge, fontSize: 11.5, fontWeight: '800', color: colors.ink3, letterSpacing: 0.3 },
    shipText: { ...type.chip, fontSize: 14, fontWeight: '800', color: colors.ink },
    shipHint: { ...type.small, fontSize: 12, color: colors.ink3 },
    shipLinkBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingVertical: 4 },
    shipLink: { ...type.chip, fontSize: 13.5, fontWeight: '800', color: colors.limeInk },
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
    /* 내 적립금 · 재입고 알림 (2027-01-02) */
    accountBox: {
      gap: 6,
      padding: 10,
      marginBottom: 10,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    pointsRow: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6 },
    pointsLabel: { ...type.chip, fontSize: 13.5, fontWeight: '800', color: colors.ink },
    pointsValue: { ...type.chip, fontSize: 15, fontWeight: '900', color: colors.limeInk, marginLeft: 'auto' },
    pointsEmpty: { ...type.small, fontSize: 12, color: colors.ink3 },
    pointsLedger: { gap: 4, paddingTop: 4, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line2 },
    ledgerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    ledgerLabel: { ...type.small, flex: 1, fontSize: 12, color: colors.ink2 },
    ledgerAmount: { ...type.small, fontSize: 12.5, fontWeight: '800', color: colors.limeInk },
    ledgerAmountMinus: { color: colors.ink2 },
    restockList: { gap: 3, paddingTop: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line2 },
    restockTitle: { ...type.chip, fontSize: 12.5, fontWeight: '800', color: colors.ink },
    restockItem: { ...type.small, fontSize: 12, color: colors.ink3 },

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
      marginBottom: 10,
      overflow: 'hidden',
    },
    cardTap: {
      paddingHorizontal: 14,
      paddingVertical: 13,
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
    claimLine: {
      ...type.small,
      fontSize: 12.5,
      lineHeight: 17,
      fontWeight: '800',
      color: colors.limeInk,
      marginTop: 2,
    },
    cardBody: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.line2,
      paddingHorizontal: 14,
      paddingTop: 10,
      paddingBottom: 12,
      gap: 6,
    },
    bodyItem: {
      ...type.small,
      fontSize: 12.5,
      lineHeight: 17,
      color: colors.ink2,
    },
    bodyItemRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    reviewBtn: {
      paddingHorizontal: 10,
      minHeight: 30,
      justifyContent: 'center',
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    reviewBtnText: { fontSize: 12.5, lineHeight: 16, fontWeight: '800', color: colors.limeInk },
    claimBox: {
      marginTop: 4,
      borderRadius: radius.md,
      backgroundColor: colors.limeDim,
      paddingHorizontal: 12,
      paddingVertical: 9,
      gap: 2,
    },
    claimBoxTitle: {
      ...type.chip,
      fontSize: 13.5,
      lineHeight: 18,
      fontWeight: '800',
      color: colors.ink,
    },
    claimBoxSub: {
      ...type.small,
      fontSize: 12.5,
      lineHeight: 17,
      color: colors.ink2,
    },
    actionBtn: {
      marginTop: 6,
      minHeight: 46,
      borderRadius: radius.pill,
      backgroundColor: colors.lime,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 16,
    },
    actionBtnText: {
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '800',
      letterSpacing: -0.2,
      color: colors.onLime,
    },
    waitText: {
      ...type.small,
      fontSize: 12.5,
      lineHeight: 17,
      color: colors.ink3,
      marginTop: 4,
    },
    refreshBtn: {
      alignSelf: 'flex-start',
      minHeight: 30,
      justifyContent: 'center',
      marginTop: 2,
    },
    refreshText: {
      ...type.small,
      fontSize: 12.5,
      lineHeight: 17,
      fontWeight: '700',
      color: colors.limeInk,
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

    /* ── 시트 안 화면: 주문 취소 · 취소 요청 · 반품/교환 요청 · 완료 (2027-01-02) ── */
    stepWrap: { gap: 10 },
    backBtn: { alignSelf: 'flex-start' },
    stepTitle: { ...type.screenTitle, fontSize: 22, lineHeight: 28, fontWeight: '800', letterSpacing: -0.4 },
    stepSub: { ...type.sub, color: colors.ink3, marginTop: -6 },
    stepBox: {
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      paddingHorizontal: 13,
      paddingVertical: 11,
    },
    stepBoxText: { ...type.small, fontSize: 13, lineHeight: 19, color: colors.ink2 },
    field: { gap: 6 },
    fieldHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    fieldLabel: { ...type.chip, fontSize: 14, color: colors.ink, fontWeight: '700' },
    fieldReq: { ...type.badge, fontSize: 11.5, color: colors.limeInk, fontWeight: '800' },
    fieldOpt: { ...type.badge, fontSize: 11.5, color: colors.ink4, fontWeight: '600' },
    input: {
      minHeight: 48,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.line2,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontSize: 15,
      lineHeight: 20,
      color: colors.ink,
    },
    inputMulti: { minHeight: 92, textAlignVertical: 'top' },
    inputErr: { borderColor: colors.danger },
    fieldError: { ...type.small, fontSize: 12.5, color: colors.danger, fontWeight: '600' },
    fieldHint: { ...type.small, fontSize: 12, lineHeight: 17, color: colors.ink3 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    reasonChip: {
      minHeight: 40,
      justifyContent: 'center',
      paddingHorizontal: 13,
      paddingVertical: 8,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.line2,
    },
    reasonChipOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    reasonChipText: { fontSize: 13.5, lineHeight: 18, fontWeight: '700', color: colors.ink2 },
    reasonChipTextOn: { color: colors.onLime, fontWeight: '800' },
    kindRow: { flexDirection: 'row', gap: 8 },
    kindBtn: {
      flex: 1,
      minHeight: 46,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.line2,
    },
    kindBtnOn: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    kindBtnText: { fontSize: 14.5, lineHeight: 19, fontWeight: '700', color: colors.ink2 },
    kindBtnTextOn: { color: colors.ink, fontWeight: '800' },
    errBox: {
      borderRadius: radius.md,
      backgroundColor: colors.dangerDim,
      borderWidth: 1,
      borderColor: colors.danger,
      paddingHorizontal: 13,
      paddingVertical: 10,
    },
    errText: { ...type.small, fontSize: 13, lineHeight: 18, color: colors.danger, fontWeight: '700' },
    done: { alignItems: 'center', gap: 10, paddingTop: 14, paddingBottom: 10 },
    doneIcon: {
      width: 68,
      height: 68,
      borderRadius: 34,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.lime,
    },
    doneTitle: { ...type.cardTitle, fontSize: 19, fontWeight: '800', textAlign: 'center' },
    doneOrder: { ...type.chip, fontSize: 15, letterSpacing: 0.6, color: colors.ink, fontWeight: '800' },
    doneSub: { ...type.body, fontSize: 14, lineHeight: 20, color: colors.ink3, textAlign: 'center' },
  });
