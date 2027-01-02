import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type KeyboardTypeOptions,
  type LayoutChangeEvent,
  type TextInputProps,
} from 'react-native';

import { ApiClientError, apiCreateShopOrder, apiPreviewShopOrder, getStoredToken } from '@/api/client';
import { BottomSheet, type SheetKeyboardInfo } from './BottomSheet';
import { POSTCODE_CHROME_HEIGHT, postcodeViewHeight } from '@/domain/keyboardLayout';
import { GhostButton, PrimaryButton } from './Buttons';
import { PressableScale } from './PressableScale';
import { ShopPhoto } from './ShopPhoto';
import { ShopPostcodeView } from './ShopPostcodeView';
import {
  SHOP_FORM_LIMITS,
  SHOP_MAX_QTY,
  SHOP_ORDER_FIELDS,
  SHOP_ORDER_FORM_EMPTY,
  cartCount,
  cartLineCount,
  cartLimitError,
  cartLineKey,
  cartSubtotal,
  shopOrderPayload,
  validateShopOrderForm,
  shopOrderErrorSummary,
  type ShopCartLine,
  type ShopOrderField,
  type ShopOrderForm,
  type ShopPayMethod,
} from '@/domain/shopCart';
import {
  SHOP_BANK_EMPTY_TEXT,
  SHOP_BANK_INFO,
  SHOP_BANK_PENDING_TEXT,
  SHOP_PAYMENT_NOTE,
  SHOP_SHIPPING_DEFAULT,
  shopBankInfoReady,
  shopBankInfoText,
  shopOptionText,
  shopShippingHint,
  shopShippingSummary,
  shopStockShortage,
  shopUnitPrice,
  shopUnitShort,
  type ShopBankInfo,
  type ShopProduct,
  type ShopCatalog,
  type ShopShippingInfo,
} from '@/domain/shopCatalog';
import {
  SHOP_CHECKOUT_EMPTY,
  SHOP_DELIVERY_OPTIONS,
  normalizeShopCouponCode,
  parseShopPreview,
  shopDateChoices,
  shopDeliveryLabel,
  shopKstToday,
  shopPickupSlots,
  shopPreviewPayload,
  validateShopCheckout,
  type ShopCheckoutState,
  type ShopPreview,
} from '@/domain/shopCheckout';
import { SHOP_FEED_CONFIG_EMPTY, type ShopFeedConfig } from '@/domain/shopFeed';
import {
  SHOP_CASH_USAGE_OPTIONS,
  SHOP_RECEIPT_EMPTY,
  SHOP_RECEIPT_LIMITS,
  SHOP_RECEIPT_OPTIONS,
  shopBizNoDigits,
  shopCashIdentifyDigits,
  shopReceiptPayload,
  shopReceiptSummary,
  validateShopReceiptForm,
  shopReceiptErrorSummary,
  type ShopReceiptField,
  type ShopReceiptForm,
  type ShopReceiptType,
} from '@/domain/shopReceipt';
import {
  shopOrderDateText,
  shopOrderFromSubmitResponse,
  wonText,
  type ShopOrderRecord,
} from '@/domain/shopOrders';
import {
  SHOP_ADDRESS_LIMITS,
  composeShopAddress,
  defaultShopAddress,
  shopAddressDraftFromForm,
  shopAddressLine,
  type ShopAddress,
} from '@/domain/shopAddress';
import type { ShopPostcodeResult } from '@/domain/shopPostcode';
import { shopPhoneDigits } from '@/domain/shopCart';
import { clearShopCart, removeShopCartItem, setShopCartQty } from '@/store/ShopCartStore';
import {
  deleteShopAddress,
  loadShopAddresses,
  makeDefaultShopAddress,
  saveShopAddress,
  saveShopOrder,
} from '@/utils/shop';
import { colors, radius, type, useThemeVersion, useThemedStyles } from '@/theme/tokens';

export interface ShopCartSheetProps {
  visible: boolean;
  onClose: () => void;
  /** 지금 담아 둔 장바구니 (ShopCartStore) */
  lines: ShopCartLine[];
  /**
   * 바로구매 — 이번에 누른 한 품목만 주문/견적 요청 폼으로 연다.
   *  · 기존 장바구니(lines)는 건드리지 않고, 접수해도 장바구니를 비우지 않는다.
   *  · null 이면 평소처럼 장바구니(cart) → 폼(form) 순서로 연다.
   */
  directLine?: ShopCartLine | null;
  /** sku → 상품 (카탈로그) */
  bySku: ShopCatalog['bySku'];
  /** 서버가 내려준 결제 안내 문구 (없으면 기본 문구) */
  paymentNote?: string;
  /** 입금 계좌 — 관리자 설정(GET /api/shop/config). 없으면 SHOP_BANK_INFO(빈 계좌 → 접수 후 안내) */
  bankInfo?: ShopBankInfo;
  /** 배송비 설정 — 기본 배송비 · 무료배송 기준 금액 (관리자 설정 · 2027-01-02 · 0043). 없으면 기본값 */
  shippingInfo?: ShopShippingInfo;
  /** 7~12차 피드 설정 — 픽업 창고 · 시간대 · 대량 할인 · 추가 배송비 (GET /api/shop/config) */
  feedConfig?: ShopFeedConfig;
  /** 빈 장바구니 · 접수 완료에서 「계속 둘러보기」 — 시트만 닫는다 */
  onBrowse: () => void;
  /** 접수 완료에서 「내 주문 보기」 — 내 주문 시트를 연다 */
  onViewOrders: () => void;
  /**
   * iOS 장바구니 시트 Modal 이 완전히 내려간 뒤 한 번 불린다 (BottomSheet onDismiss 를 그대로 전달).
   * 「내 주문 보기」처럼 시트를 닫고 바로 다음 Modal 을 여는 쪽이 이 시점에 연다 — 겹쳐 열면 iOS 가 무시한다.
   */
  onDismiss?: () => void;
  notify: (text: string) => void;
}

type CartView = 'cart' | 'form' | 'postcode' | 'done';

/**
 * 자재 편집샵 장바구니 + 주문/견적 요청 바텀 시트 (2027-01-02 — 앱 안 네이티브 /shop)
 *
 *  · 네 화면을 한 시트 안에서 바꾼다: `cart`(담은 목록 · 수량 조절 · 삭제 · 참고가 합계) →
 *    `form`(이름·휴대폰 필수, 이메일·업체명·배송지 주소·메모 선택 · 결제 방법: 계좌이체만 선택, 카드·간편결제는 준비 중) →
 *    `postcode`(다음 우편번호 주소 검색 — 시트 안 화면 전환 · WebView/iframe) →
 *    `done`(주문번호 LM-… · 내 주문에 자동 저장 · 「내 주문 보기」 / 「계속 둘러보기」)
 *  · 배송지(2027-01-02): 저장 배송지(`laim:shop:addresses:v1`)를 불러와 기본 배송지를 자동으로 채우고,
 *    주소 검색으로 고른 주소 + 상세 주소를 합쳐 기존 `siteAddress` 필드(`[우편번호] 도로명주소 상세주소`)로 보낸다.
 *    주문 폼에서 「다음에도 쓰기」를 체크하면 접수할 때 그 배송지를 기기에 저장한다.
 *  · 바로구매(directLine) 폼 안에서도 수량을 - / + 로 바꿀 수 있다(장바구니는 건드리지 않는다).
 *  · 배송비(2027-01-02 · 0043): 상품 금액 + 배송비 = 총 결제 금액(무료배송 기준 이상이면 배송비 0 → '무료').
 *    최종 금액은 서버가 다시 계산하고, 화면은 미리 보기다.
 *  · 증빙(2027-01-02 · 0043): 신청 안 함 / 세금계산서(사업자등록번호·상호·이메일) / 현금영수증(번호·용도) → 본문 receipt.
 *  · 접수에 성공하면 기기 AsyncStorage(`laim:shop:orders:v1`)에 즉시 저장하고 장바구니를 비운다.
 *    단, `directLine`(바로구매)으로 연 주문은 기존 장바구니를 비우지 않는다.
 *  · 가격은 모두 참고가(예시) · 카드 결제 없음 — 계좌이체(무통장 입금)는 요청 접수 후 계좌를 안내한다.
 *    (계좌 정보는 shopCatalog.SHOP_BANK_INFO — 비어 있으면 "주문 접수 후 입금 계좌를 안내해 드려요".)
 *  · BottomSheet(공용) 를 그대로 써서 스킨(white-lime · black-lime · laser)에 맞춰 바뀐다.
 */
export function ShopCartSheet({
  visible,
  onClose,
  lines,
  directLine,
  bySku,
  paymentNote,
  bankInfo,
  shippingInfo,
  feedConfig,
  onBrowse,
  onViewOrders,
  onDismiss,
  notify,
}: ShopCartSheetProps) {
  useThemeVersion();
  const styles = useThemedStyles(makeStyles);
  const [view, setView] = useState<CartView>('cart');
  const [form, setForm] = useState<ShopOrderForm>(SHOP_ORDER_FORM_EMPTY);
  const [errors, setErrors] = useState<Partial<Record<ShopOrderField, string>>>({});
  const [formError, setFormError] = useState('');
  /** 지금 버튼 위 요약 상자(formError)에 뜬 문구의 종류 — 필수값 요약이면 칸을 고칠 때 남은 오류로 다시 맞춘다 */
  const [formErrorKind, setFormErrorKind] = useState<'' | 'order' | 'receipt' | 'other'>('');
  const [submitting, setSubmitting] = useState(false);
  const [lastOrder, setLastOrder] = useState<ShopOrderRecord | null>(null);
  const [payMethod, setPayMethod] = useState<ShopPayMethod>('bank_transfer');
  const [depositor, setDepositor] = useState('');
  const [lastPay, setLastPay] = useState<{ method: ShopPayMethod; depositor: string } | null>(null);
  const wasOpen = useRef(false);
  const { height: winH } = useWindowDimensions();

  /* ── 저장 배송지 · 주소 검색 (2027-01-02) ── */
  const [addresses, setAddresses] = useState<ShopAddress[]>([]);
  /** 지금 폼이 채워진 저장 배송지 id — 없으면 새 주소 */
  const [savedAddressId, setSavedAddressId] = useState<string | null>(null);
  const [postcode, setPostcode] = useState('');
  const [addressBase, setAddressBase] = useState('');
  const [addressDetail, setAddressDetail] = useState('');
  /** 주소 검색 대신 직접 입력 — 검색을 못 할 때(네트워크 등)의 길 */
  const [manualAddress, setManualAddress] = useState(false);
  /** 「다음에도 쓰기」 — 주문 접수 때 이 배송지를 기기에 저장 */
  const [saveAddress, setSaveAddress] = useState(false);
  const [addressLabel, setAddressLabel] = useState('');
  const [postcodeError, setPostcodeError] = useState('');
  const [postcodeKey, setPostcodeKey] = useState(0);
  /** 바로구매 단건 폼 안 수량 (장바구니는 건드리지 않는다) */
  const [directQty, setDirectQty] = useState(1);
  /** 증빙 (세금계산서 · 현금영수증) — 2027-01-02 · 0043 */
  const [receipt, setReceipt] = useState<ShopReceiptForm>(SHOP_RECEIPT_EMPTY);
  const [receiptErrors, setReceiptErrors] = useState<Partial<Record<ShopReceiptField, string>>>({});
  /** 접수 완료 화면에 보여 줄 증빙 요약 */
  const [lastReceiptText, setLastReceiptText] = useState('');
  /* ── 7~12차 주문 폼 확장 (2027-01-02): 받는 방법 · 수령 희망일 · 픽업 시간대 · 쿠폰 ── */
  const feed = feedConfig || SHOP_FEED_CONFIG_EMPTY;
  const [checkout, setCheckout] = useState<ShopCheckoutState>(SHOP_CHECKOUT_EMPTY);
  const [checkoutErrors, setCheckoutErrors] = useState<{ desiredDate?: string; pickupTime?: string }>({});
  /** 입력 중인 쿠폰 코드 · 적용된 쿠폰 코드 · 쿠폰 오류 · 다시 계산 신호 */
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState('');
  const [couponErr, setCouponErr] = useState('');
  const [couponNonce, setCouponNonce] = useState(0);
  const [couponBusy, setCouponBusy] = useState(false);
  /** 서버 미리보기 (쿠폰 · 대량 할인 · 배송비 · 추가 배송비 · 예상 적립) — 최종 금액은 주문 접수 때 서버가 다시 계산 */
  const [preview, setPreview] = useState<ShopPreview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewErr, setPreviewErr] = useState('');
  const selectedSaved = savedAddressId ? addresses.find((a) => a.id === savedAddressId) ?? null : null;
  /** 키보드가 올라와 시트 본문이 줄면 — 그 높이(headroom)를 받아 주소 검색 WebView 높이를 맞춘다 */
  const [sheetKeyboard, setSheetKeyboard] = useState<SheetKeyboardInfo>({ keyboardHeight: 0, bodyMaxHeight: null });
  const postcodeBaseHeight = Math.max(360, Math.min(560, winH * 0.6));
  const postcodeHeight = postcodeViewHeight({
    baseHeight: postcodeBaseHeight,
    bodyMaxHeight: sheetKeyboard.bodyMaxHeight,
    // 주소 검색 오류 상자(다시 불러오기 버튼 포함)가 뜬 때는 그 자리만큼 덜 준다
    chromeHeight: POSTCODE_CHROME_HEIGHT + (postcodeError ? 90 : 0),
  });
  /** 폼 칸이 스크롤 본문 어디에 있는지 — 필수값이 빠졌을 때 그 칸으로 스크롤하려고 잰다 */
  const fieldYRef = useRef<Record<string, number>>({});
  const scrollSeqRef = useRef(0);
  const [scrollReq, setScrollReq] = useState<{ y: number; seq: number } | null>(null);

  // 시트를 새로 열면 장바구니부터 — 다만 바로구매(directLine)면 곧장 주문/견적 요청 폼으로
  // (접수 완료 화면은 닫는 순간 끝난다)
  useEffect(() => {
    if (visible && !wasOpen.current) {
      wasOpen.current = visible;
      setView(directLine ? 'form' : 'cart');
      setErrors({});
      setFormError('');
      setFormErrorKind('');
      setScrollReq(null);
      setSubmitting(false);
      setPostcodeError('');
      setManualAddress(false);
      setSaveAddress(false);
      setAddressLabel('');
      setSavedAddressId(null);
      setDirectQty(directLine?.qty ?? 1);
      setReceipt(SHOP_RECEIPT_EMPTY);
      setReceiptErrors({});
      setLastReceiptText('');
      setCheckout(SHOP_CHECKOUT_EMPTY);
      setCheckoutErrors({});
      setCouponInput('');
      setAppliedCoupon('');
      setCouponErr('');
      setCouponBusy(false);
      setPreview(null);
      setPreviewBusy(false);
      setPreviewErr('');
      setForm(SHOP_ORDER_FORM_EMPTY);
      setPostcode('');
      setAddressBase('');
      setAddressDetail('');
      // 저장 배송지 불러오기 — 기본 배송지가 있으면 이름·연락처·주소를 자동으로 채운다
      let alive = true;
      loadShopAddresses()
        .then((list) => {
          if (!alive) return;
          setAddresses(list);
          const def = defaultShopAddress(list);
          if (def) {
            setSavedAddressId(def.id);
            setAddressLabel(def.label || '');
            setPostcode(def.postcode || '');
            setAddressBase(def.address || '');
            setAddressDetail(def.detail || '');
            setForm((f) => ({
              ...f,
              customerName: def.recipient || f.customerName,
              phone: def.phone || f.phone,
              siteAddress: shopAddressLine(def),
            }));
          }
        })
        .catch(() => {});
      return () => {
        alive = false;
      };
    }
    wasOpen.current = visible;
    return undefined;
  }, [visible, directLine]);

  const direct = !!directLine;
  /** 이번 주문의 품목 — 바로구매면 누른 한 품목만(폼 안 수량 directQty 반영), 장바구니면 담아 둔 전체 */
  const orderLines = useMemo<ShopCartLine[]>(
    () =>
      directLine
        ? [{ ...directLine, qty: Math.max(1, Math.min(SHOP_MAX_QTY, Math.floor(Number(directQty) || 1))) }]
        : lines,
    [directLine, directQty, lines],
  );
  const count = cartCount(orderLines);
  const lineCount = cartLineCount(orderLines);
  const subtotal = cartSubtotal(orderLines, bySku);
  const shipInfo = shippingInfo || SHOP_SHIPPING_DEFAULT;
  const shipping = shopShippingSummary(subtotal, shipInfo);
  const shippingHint = shipping.isFreeShipping
    ? subtotal > 0
      ? '무료배송'
      : ''
    : shopShippingHint(shipping);
  const details = useMemo(
    () => orderLines.map((line) => ({ line, key: cartLineKey(line), product: bySku[line.sku] ?? null })),
    [orderLines, bySku],
  );
  /** 품절된 품목 — 담기 전에 품절이 됐을 수 있다(서버도 거부 · 2027-01-02 · 0043) */
  const soldOutItem = details.find((d) => d.product?.isSoldOut) || null;
  // 지금은 계좌이체(무통장 입금)만 고를 수 있다 — 카드·간편결제는 PG 연동 후
  const payOn = payMethod === 'bank_transfer';
  const bank = bankInfo || SHOP_BANK_INFO;
  const bankReady = shopBankInfoReady(bank);
  const bankText = shopBankInfoText(bank);

  /** 칸 위치를 잰다 — ScrollView 본문 기준 y (필수값이 빠졌을 때 그 칸으로 스크롤) */
  const measureField = (key: string) => (e: LayoutChangeEvent) => {
    fieldYRef.current[key] = e.nativeEvent.layout.y;
  };
  /** 첫 오류 칸이 보이게 본문을 스크롤한다 (BottomSheet.scrollToY) */
  const scrollToErrorField = (key: string) => {
    const y = fieldYRef.current[key];
    if (typeof y !== 'number') return;
    scrollSeqRef.current += 1;
    setScrollReq({ y: Math.max(0, y - 12), seq: scrollSeqRef.current });
  };
  /** 필수값 요약을 띄워 둔 상태라면 — 남은 칸 오류에 맞춰 요약을 다시 맞추고, 다 고쳤으면 지운다 */
  const refreshOrderSummary = (
    nextErrors: Partial<Record<ShopOrderField, string>>,
    nextForm: ShopOrderForm,
  ) => {
    if (formErrorKind !== 'order') return;
    const summary = shopOrderErrorSummary(nextErrors, nextForm);
    setFormError(summary);
    if (!summary) setFormErrorKind('');
  };
  const refreshReceiptSummary = (nextErrors: Partial<Record<ShopReceiptField, string>>) => {
    if (formErrorKind !== 'receipt') return;
    const summary = shopReceiptErrorSummary(nextErrors);
    setFormError(summary);
    if (!summary) setFormErrorKind('');
  };

  /* ── 7~12차: 받는 방법 · 수령 희망일 · 픽업 시간대 · 쿠폰 미리보기 (2027-01-02) ── */
  const today = shopKstToday();
  const dateChoices = useMemo(() => shopDateChoices(today, 7), [today]);
  const pickupSlots = shopPickupSlots(feed.pickup.slots);
  const isPickup = checkout.deliveryType === 'pickup';
  /** 남은 재고보다 많은 수량 — 서버도 400 stock_shortage 로 막는다 */
  const stockIssue = details.find(
    (d) => d.product && !d.product.isSoldOut && !shopStockShortage(d.product, d.line.qty).ok,
  );
  /**
   * 서버 미리보기(쿠폰 · 대량 할인 · 배송비 · 제주/도서산간 추가 배송비 · 예상 적립)를
   * 품목 · 받는 방법 · 쿠폰 · 주소가 바뀔 때마다 다시 받는다(250ms 묶음).
   */
  useEffect(() => {
    if (!visible || view !== 'form') return;
    if (orderLines.length === 0) return;
    let alive = true;
    const payload = shopPreviewPayload(orderLines, {
      deliveryType: checkout.deliveryType,
      couponCode: appliedCoupon,
      siteAddress: form.siteAddress,
    });
    const timer = setTimeout(() => {
      setPreviewBusy(true);
      apiPreviewShopOrder(payload, getStoredToken())
        .then((raw) => {
          if (!alive) return;
          const pv = parseShopPreview(raw);
          if (pv) {
            setPreview(pv);
            setPreviewErr('');
          }
        })
        .catch((e) => {
          if (!alive) return;
          const err = e as ApiClientError;
          if (err?.code === 'invalid_coupon') {
            // 잘못된 쿠폰 — 안내를 띄우고 쿠폰을 비워 다시 계산한다
            setCouponErr(err.message || '사용할 수 없는 쿠폰이에요.');
            setAppliedCoupon('');
            setPreview(null);
          } else {
            setPreviewErr(err?.message || '금액을 다시 계산하지 못했어요.');
          }
        })
        .finally(() => {
          if (!alive) return;
          setPreviewBusy(false);
          setCouponBusy(false);
        });
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [visible, view, orderLines, checkout.deliveryType, appliedCoupon, couponNonce, form.siteAddress]);

  /** 쿠폰 적용 — 서버 미리보기로 확인한다(잘못된 코드면 안내 후 쿠폰을 비운다) */
  const applyCoupon = () => {
    const code = normalizeShopCouponCode(couponInput);
    if (!code) {
      setCouponErr('쿠폰 코드를 입력해 주세요.');
      return;
    }
    setCouponErr('');
    setCouponBusy(true);
    setAppliedCoupon(code);
    setCouponNonce((n) => n + 1);
  };

  /** 적용된 쿠폰 빼기 */
  const clearCoupon = () => {
    setAppliedCoupon('');
    setCouponInput('');
    setCouponErr('');
    setCouponBusy(false);
  };

  /** 화면에 보여 줄 금액 — 서버 미리보기가 있으면 그 값, 없으면(로딩 전) 로컬 계산 */
  const totals = preview
    ? {
        itemsSubtotalKrw: preview.itemsSubtotalKrw,
        bulkDiscountKrw: preview.bulkDiscountKrw,
        bulkRuleText: preview.bulkRuleText,
        couponDiscountKrw: preview.couponDiscountKrw,
        couponName: preview.couponName,
        couponCode: preview.couponCode,
        shippingFeeKrw: preview.shippingFeeKrw,
        extraShippingFeeKrw: preview.extraShippingFeeKrw,
        extraShippingRegionLabel: preview.extraShippingRegionLabel,
        totalKrw: preview.totalKrw,
        estimatedPoints: preview.estimatedPoints,
        pointsNote: preview.pointsNote,
        deliveryType: preview.deliveryType,
      }
    : {
        itemsSubtotalKrw: subtotal,
        bulkDiscountKrw: 0,
        bulkRuleText: '',
        couponDiscountKrw: 0,
        couponName: '',
        couponCode: '',
        shippingFeeKrw: isPickup ? 0 : shipping.shippingFeeKrw,
        extraShippingFeeKrw: 0,
        extraShippingRegionLabel: '',
        totalKrw: Math.max(0, subtotal + (isPickup ? 0 : shipping.shippingFeeKrw)),
        estimatedPoints: 0,
        pointsNote: '',
        deliveryType: checkout.deliveryType,
      };
  const couponApplied = !!preview && !!preview.couponCode && preview.couponDiscountKrw > 0;
  const goodsAfterDiscount = Math.max(0, totals.itemsSubtotalKrw - totals.bulkDiscountKrw - totals.couponDiscountKrw);

  const setField = (key: ShopOrderField, value: string) => {
    const nextForm = { ...form, [key]: value };
    setForm(nextForm);
    if (errors[key]) {
      const nextErrors = { ...errors };
      delete nextErrors[key];
      setErrors(nextErrors);
      // 사용자가 그 칸을 고치기 시작하면 칸 오류와 함께 요약 문구도 자연스럽게 지운다
      refreshOrderSummary(nextErrors, nextForm);
    }
  };

  const goForm = () => {
    if (cartLimitError(lines)) {
      notify(cartLimitError(lines) || '장바구니를 확인해 주세요.');
      return;
    }
    if (soldOutItem) {
      notify(`품절된 품목이 있어요 · ${soldOutItem.product?.name || soldOutItem.line.sku}`);
      return;
    }
    setErrors({});
    setFormError('');
    setFormErrorKind('');
    setView('form');
  };

  const submit = async () => {
    if (submitting) return;
    if (soldOutItem) {
      setErrors({});
      setFormError(`품절된 품목이 있어요: ${soldOutItem.product?.name || soldOutItem.line.sku}. 장바구니에서 빼고 다시 요청해 주세요.`);
      setFormErrorKind('other');
      return;
    }
    const checked = validateShopOrderForm(form);
    if (!checked.ok) {
      setErrors(checked.errors);
      // 2027-01-02 대표님 지시: 버튼을 누르면 버튼 위 요약 상자에 「필수 항목을 입력해 주세요 · 이름, 휴대폰 번호」를
      // 띄우고, 첫 오류 칸이 화면에 보이게 스크롤해서 아무 일도 안 일어난 것처럼 보이지 않게 한다
      setFormError(shopOrderErrorSummary(checked.errors, form));
      setFormErrorKind('order');
      scrollToErrorField(checked.firstError || 'customerName');
      return;
    }
    const receiptChecked = validateShopReceiptForm(receipt);
    if (!receiptChecked.ok) {
      setErrors({});
      setReceiptErrors(receiptChecked.errors);
      setFormError(shopReceiptErrorSummary(receiptChecked.errors) || '증빙 신청 내용을 확인해 주세요.');
      setFormErrorKind('receipt');
      scrollToErrorField('receipt');
      return;
    }
    setReceiptErrors({});
    // 받는 방법 · 수령 희망일 · 픽업 시간대 · 쿠폰 (2027-01-02 · 0048~0053)
    if (stockIssue?.product) {
      setErrors({});
      setFormError(`남은 재고가 ${stockIssue.product.stock}개예요 · ${stockIssue.product.name}. 수량을 줄여 주세요.`);
      setFormErrorKind('other');
      return;
    }
    const checkoutChecked = validateShopCheckout(checkout, today);
    if (!checkoutChecked.ok) {
      setCheckoutErrors(checkoutChecked.errors);
      setErrors({});
      setFormError(
        checkoutChecked.errors.desiredDate ||
          checkoutChecked.errors.pickupTime ||
          '받는 방법과 수령 희망일을 확인해 주세요.',
      );
      setFormErrorKind('other');
      scrollToErrorField(checkoutChecked.firstError || 'delivery');
      return;
    }
    setCheckoutErrors({});
    const limit = cartLimitError(orderLines);
    if (limit) {
      if (!direct) setView('cart');
      notify(limit);
      return;
    }
    setErrors({});
    setFormError('');
    setFormErrorKind('');
    setSubmitting(true);
    try {
      // 결제 방법(계좌이체)은 새 필드 없이 메모 끝에 표식으로 붙여 보낸다 — 서버 스키마 그대로
      const payment = payOn ? { method: payMethod, depositorName: depositor } : null;
      const res = await apiCreateShopOrder(
        shopOrderPayload(orderLines, checked.value, payment, shopReceiptPayload(receiptChecked.value), {
          deliveryType: checkoutChecked.value.deliveryType,
          desiredDate: checkoutChecked.value.desiredDate,
          pickupTime: checkoutChecked.value.pickupTime,
          couponCode: appliedCoupon || checkoutChecked.value.couponCode,
        }),
      );
      const baseRec = shopOrderFromSubmitResponse(res);
      if (!baseRec) {
        throw new ApiClientError(0, 'bad_response', '접수 결과를 확인하지 못했어요. 잠시 후 내 주문에서 확인해 주세요.');
      }
      // 휴대폰 번호는 기기 기록에만 남긴다 — 「내 주문」의 주문 취소·반품/교환 요청에서 본인 확인에 쓴다
      const rec = { ...baseRec, phone: shopPhoneDigits(checked.value.phone), claim: null };
      await saveShopOrder(rec);
      // 「다음에도 쓰기」 — 이 배송지를 기기에 저장(고른 저장 배송지가 있으면 그 항목을 갱신)
      if (saveAddress) {
        const draft = shopAddressDraftFromForm({
          label: addressLabel,
          customerName: checked.value.customerName,
          phone: checked.value.phone,
          postcode,
          address: addressBase,
          detail: addressDetail,
          siteAddress: checked.value.siteAddress,
        });
        if (draft.address || draft.detail) {
          const prev = savedAddressId ? addresses.find((a) => a.id === savedAddressId) : null;
          try {
            const nextList = await saveShopAddress({
              ...draft,
              ...(prev ? { id: prev.id, isDefault: prev.isDefault } : {}),
            });
            setAddresses(nextList);
          } catch {
            /* 배송지 저장 실패는 주문 접수를 막지 않는다 */
          }
        }
      }
      // 바로구매는 이번 한 품목만의 주문 — 기존 장바구니는 그대로 둔다
      if (!direct) clearShopCart();
      setLastOrder(rec);
      setLastReceiptText(shopReceiptSummary(receiptChecked.value));
      setLastPay(payment ? { method: payment.method, depositor: depositor.trim() || checked.value.customerName } : null);
      setForm((f) => ({ ...f, memo: '' }));
      setDepositor('');
      setView('done');
      notify(`주문/견적 요청을 접수했어요 · ${rec.orderNo}`);
    } catch (e) {
      const err = e as ApiClientError;
      if (err && err.fields && typeof err.fields === 'object') {
        const fe: Partial<Record<ShopOrderField, string>> = {};
        const ce: { desiredDate?: string; pickupTime?: string } = {};
        for (const key of Object.keys(err.fields)) {
          const val = String(err.fields[key]);
          if ((SHOP_ORDER_FIELDS as string[]).includes(key)) fe[key as ShopOrderField] = val;
          else if (key === 'desiredDate') ce.desiredDate = val;
          else if (key === 'pickupTime') ce.pickupTime = val;
          else if (key === 'couponCode') {
            // 쿠폰 오류 — 쿠폰을 비워 다시 계산하게 한다
            setCouponErr(val);
            setAppliedCoupon('');
          }
        }
        setErrors(fe);
        setCheckoutErrors(ce);
      }
      setFormError(err && err.message ? err.message : '요청을 보내지 못했어요. 잠시 후 다시 시도해 주세요.');
      setFormErrorKind('other');
    } finally {
      setSubmitting(false);
    }
  };

  /* ── 저장 배송지 · 주소 검색 도우미 ── */
  /** 저장 배송지 하나를 폼에 채운다 (선택) */
  const applySavedAddress = (a: ShopAddress) => {
    setSavedAddressId(a.id);
    setManualAddress(false);
    setPostcode(a.postcode || '');
    setAddressBase(a.address || '');
    setAddressDetail(a.detail || '');
    setAddressLabel(a.label || '');
    const nextForm: ShopOrderForm = {
      ...form,
      customerName: a.recipient || form.customerName,
      phone: a.phone || form.phone,
      siteAddress: shopAddressLine(a),
    };
    setForm(nextForm);
    const nextErrors = { ...errors };
    delete nextErrors.customerName;
    delete nextErrors.phone;
    delete nextErrors.siteAddress;
    setErrors(nextErrors);
    refreshOrderSummary(nextErrors, nextForm);
  };

  const openPostcode = useCallback(() => {
    setPostcodeError('');
    setPostcodeKey((k) => k + 1);
    setView('postcode');
  }, []);

  /** 주소 검색에서 주소를 골랐다 — 주소 칸에 채우고 주문서로 돌아간다 */
  const onPostcodeSelect = (r: ShopPostcodeResult) => {
    setPostcode(r.postcode);
    setAddressBase(r.address);
    setAddressDetail('');
    setSavedAddressId(null);
    setManualAddress(false);
    setPostcodeError('');
    const nextForm: ShopOrderForm = { ...form, siteAddress: composeShopAddress(r.postcode, r.address, '') };
    setForm(nextForm);
    const nextErrors = { ...errors };
    delete nextErrors.siteAddress;
    setErrors(nextErrors);
    refreshOrderSummary(nextErrors, nextForm);
    setView('form');
  };

  const onPostcodeError = useCallback(() => {
    setPostcodeError('주소 검색을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.');
  }, []);

  /** 상세 주소가 바뀌면 기존 siteAddress 에 합쳐 다시 만든다 */
  const onDetailChange = (v: string) => {
    setAddressDetail(v);
    setField('siteAddress', composeShopAddress(postcode, addressBase, v));
  };

  const onMakeDefault = async (id: string) => {
    const next = await makeDefaultShopAddress(id);
    setAddresses(next);
    notify('기본 배송지로 지정했어요');
  };

  const onDeleteSaved = async (id: string) => {
    const next = await deleteShopAddress(id);
    setAddresses(next);
    if (savedAddressId === id) setSavedAddressId(null);
    notify('배송지를 삭제했어요');
  };

  /* ── 증빙 입력 도우미 (세금계산서 · 현금영수증) ── */
  const setReceiptField = <K extends keyof ShopReceiptForm>(key: K, value: ShopReceiptForm[K]) => {
    setReceipt((r) => ({ ...r, [key]: value }));
    if (key !== 'type' && receiptErrors[key as ShopReceiptField]) {
      const nextErrors = { ...receiptErrors };
      delete nextErrors[key as ShopReceiptField];
      setReceiptErrors(nextErrors);
      // 증빙 오류 요약을 띄워 둔 상태라면 — 그 칸을 고치기 시작하면 함께 지운다
      refreshReceiptSummary(nextErrors);
    }
  };
  const pickReceiptType = (type: ShopReceiptType) => {
    setReceipt((r) => ({ ...r, type }));
    setReceiptErrors({});
    refreshReceiptSummary({});
  };

  const title = view === 'done' ? '접수 완료' : view === 'postcode' ? '주소 검색' : view === 'form' ? '주문 · 견적 요청' : '장바구니';
  const subtitle =
    view === 'done'
      ? '내 주문에 저장했어요'
      : view === 'postcode'
        ? '도로명 · 지번 주소를 검색해 주세요'
        : view === 'form'
          ? direct
            ? '바로구매 · 연락처와 배송지를 남겨 주세요'
            : '연락처와 배송지를 남겨 주세요'
          : lineCount > 0
            ? `수량 ${count}개 · 합계 ${wonText(subtotal)}`
            : '담은 자재가 없어요';

  const footer =
    view === 'cart' && lineCount > 0 ? (
      <PrimaryButton label="주문/견적 요청하기" onPress={goForm} />
    ) : view === 'form' ? (
      <PrimaryButton
        label={submitting ? '보내는 중…' : '주문·견적 요청 접수'}
        disabled={submitting}
        onPress={() => void submit()}
      />
    ) : view === 'done' ? (
      <View style={styles.doneBtns}>
        <GhostButton label="계속 둘러보기" onPress={onBrowse} style={styles.doneBtn} />
        <PrimaryButton label="내 주문 보기" onPress={onViewOrders} style={styles.doneBtn} />
      </View>
    ) : null;

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      onDismiss={onDismiss}
      title={title}
      subtitle={subtitle}
      showClose
      footer={footer}
      scrollToY={scrollReq}
      onKeyboardInfo={setSheetKeyboard}
      scrollEnabled={view !== 'postcode'}>
      {view === 'cart' ? (
        lineCount === 0 ? (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Ionicons name="bag-handle-outline" size={28} color={colors.limeInk} />
            </View>
            <Text style={styles.emptyTitle}>장바구니가 비어 있어요</Text>
            <Text style={styles.emptySub}>
              마음에 드는 자재를 담아 보세요.{'\n'}요청을 남기면 내 주문에 차곡차곡 쌓여요.
            </Text>
            <PrimaryButton label="자재 둘러보기" onPress={onBrowse} style={styles.emptyBtn} />
          </View>
        ) : (
          <>
            {details.map(({ line, key, product }) => {
              const optText = product ? shopOptionText(product, line.options) : '';
              const unitPrice = product ? shopUnitPrice(product, line.options) : 0;
              return (
              <View key={key} style={styles.item}>
                <ShopPhoto
                  path={product?.image ?? ''}
                  style={styles.thumb}
                  recyclingKey={`shop-cart-${key}`}
                />
                <View style={styles.itemBody}>
                  <Text style={styles.itemBrand} numberOfLines={1}>
                    {product?.brand || '자재 편집샵'}
                  </Text>
                  <Text style={styles.itemName} numberOfLines={2}>
                    {product?.name || line.sku}
                  </Text>
                  {optText ? (
                    <Text style={styles.itemOpts} numberOfLines={2}>
                      {optText}
                    </Text>
                  ) : null}
                  <Text style={[styles.itemUnit, product?.isSoldOut && styles.itemSoldOut]} numberOfLines={1}>
                    {product?.isSoldOut
                      ? '품절된 품목이에요 · 장바구니에서 빼 주세요'
                      : product
                        ? `${wonText(unitPrice)} / ${shopUnitShort(product.unit) || product.unit}`
                        : '지금 취급하지 않는 품목이에요'}
                  </Text>
                  <View style={styles.itemFoot}>
                    <View style={styles.stepSmall}>
                      <PressableScale
                        onPress={() => setShopCartQty(key, line.qty - 1)}
                        haptic="light"
                        pressedScale={0.9}
                        style={styles.stepSmallBtn}
                        accessibilityRole="button"
                        accessibilityLabel={`${product?.name || line.sku} 수량 줄이기`}>
                        <Ionicons name="remove" size={15} color={colors.ink2} />
                      </PressableScale>
                      <Text style={styles.stepSmallQty}>{line.qty}</Text>
                      <PressableScale
                        onPress={() => setShopCartQty(key, line.qty + 1)}
                        disabled={line.qty >= SHOP_MAX_QTY}
                        haptic="light"
                        pressedScale={0.9}
                        style={styles.stepSmallBtn}
                        accessibilityRole="button"
                        accessibilityLabel={`${product?.name || line.sku} 수량 늘리기`}>
                        <Ionicons name="add" size={15} color={line.qty >= SHOP_MAX_QTY ? colors.ink4 : colors.ink2} />
                      </PressableScale>
                    </View>
                    <View style={styles.spacer} />
                    {product && !product.isSoldOut ? (
                      <Text style={styles.itemSum} numberOfLines={1}>
                        {wonText(unitPrice * line.qty)}
                      </Text>
                    ) : null}
                    <PressableScale
                      onPress={() => removeShopCartItem(key)}
                      haptic="light"
                      pressedScale={0.9}
                      style={styles.removeBtn}
                      accessibilityRole="button"
                      accessibilityLabel={`${product?.name || line.sku} 장바구니에서 빼기`}>
                      <Ionicons name="trash-outline" size={16} color={colors.danger} />
                    </PressableScale>
                  </View>
                </View>
              </View>
              );
            })}

            <View style={styles.sumBox} testID="shop-cart-totals">
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>상품 금액</Text>
                <Text style={styles.sumLine}>{wonText(shipping.itemsSubtotalKrw)}</Text>
              </View>
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>배송비</Text>
                <Text style={styles.sumLine} testID="shop-cart-shipping">
                  {shipping.shippingFeeKrw > 0 ? wonText(shipping.shippingFeeKrw) : '무료'}
                </Text>
              </View>
              {shippingHint ? (
                <Text style={styles.sumHint} testID="shop-cart-shipping-hint">
                  {shippingHint}
                </Text>
              ) : null}
              <View style={styles.sumDivider} />
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>총 결제 금액</Text>
                <Text style={styles.sumValue} testID="shop-cart-total">
                  {wonText(shipping.totalKrw)}
                </Text>
              </View>
              <Text style={styles.sumSub}>
                상품 {lineCount}종 · 수량 {count}개
              </Text>
              <Text style={styles.sumNote}>온라인 결제 준비 중 · 확정 견적 별도 안내</Text>
            </View>
            <Text style={styles.footNote}>
              요청을 남기면 확인 후 확정 견적과 입금·배송 방법을 안내드려요.
            </Text>
          </>
        )
      ) : view === 'postcode' ? (
        <View style={styles.pcWrap} testID="shop-postcode-view">
          <GhostButton
            label="주문서로 돌아가기"
            icon="chevron-back"
            small
            onPress={() => setView('form')}
            style={styles.backBtn}
          />
          {postcodeError ? (
            <View style={styles.errBox}>
              <Text style={styles.errText}>{postcodeError}</Text>
              <PressableScale
                onPress={() => {
                  setPostcodeError('');
                  setPostcodeKey((k) => k + 1);
                }}
                haptic="light"
                style={styles.pcRetry}
                accessibilityRole="button"
                accessibilityLabel="주소 검색 다시 불러오기">
                <Text style={styles.pcRetryText}>다시 불러오기</Text>
              </PressableScale>
            </View>
          ) : null}
          <ShopPostcodeView
            key={postcodeKey}
            height={postcodeHeight}
            onSelect={onPostcodeSelect}
            onError={onPostcodeError}
          />
          <Text style={styles.footNote}>주소를 고르면 주문서로 돌아와요.</Text>
        </View>
      ) : view === 'form' ? (
        <>
          <GhostButton
            label={direct ? '닫기' : '장바구니로 돌아가기'}
            icon={direct ? 'close' : 'chevron-back'}
            small
            onPress={() => {
              setErrors({});
              setFormError('');
              setFormErrorKind('');
              if (direct) onClose();
              else setView('cart');
            }}
            style={styles.backBtn}
          />

          <View style={styles.sumBox}>
            <View style={styles.sumRow}>
              <Text style={styles.sumLabel}>주문 품목</Text>
              <Text style={styles.sumCount}>
                {lineCount}종 · 수량 {count}개
              </Text>
            </View>
            {direct && details[0] ? (
              (() => {
                const d = details[0];
                const opt = d.product ? shopOptionText(d.product, d.line.options) : '';
                const up = d.product ? shopUnitPrice(d.product, d.line.options) : 0;
                const qty = orderLines[0]?.qty ?? directQty;
                return (
                  <View style={styles.directItem} testID="shop-direct-item">
                    <Text style={styles.directItemName} numberOfLines={2}>
                      {d.product?.name || d.line.sku}
                    </Text>
                    {opt ? <Text style={styles.sumItem}>{opt}</Text> : null}
                    <View style={styles.directFoot}>
                      <View style={styles.stepSmall} testID="shop-direct-qty">
                        <PressableScale
                          onPress={() => setDirectQty((q) => Math.max(1, q - 1))}
                          disabled={qty <= 1}
                          haptic="light"
                          pressedScale={0.9}
                          style={styles.stepSmallBtn}
                          accessibilityRole="button"
                          accessibilityLabel="바로구매 수량 줄이기">
                          <Ionicons name="remove" size={15} color={qty <= 1 ? colors.ink4 : colors.ink2} />
                        </PressableScale>
                        <Text style={styles.stepSmallQty} testID="shop-direct-qty-value">
                          {qty}
                        </Text>
                        <PressableScale
                          onPress={() => setDirectQty((q) => Math.min(SHOP_MAX_QTY, q + 1))}
                          disabled={qty >= SHOP_MAX_QTY}
                          haptic="light"
                          pressedScale={0.9}
                          style={styles.stepSmallBtn}
                          accessibilityRole="button"
                          accessibilityLabel="바로구매 수량 늘리기">
                          <Ionicons name="add" size={15} color={qty >= SHOP_MAX_QTY ? colors.ink4 : colors.ink2} />
                        </PressableScale>
                      </View>
                      <View style={styles.spacer} />
                      {d.product ? (
                        <Text style={styles.itemSum} testID="shop-direct-sum">
                          {wonText(up * qty)}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                );
              })()
            ) : (
              <>
                {details.slice(0, 3).map(({ line, key, product }) => {
                  const opt = product ? shopOptionText(product, line.options) : '';
                  return (
                    <Text key={key} style={styles.sumItem} numberOfLines={2}>
                      {product ? `${product.name} × ${line.qty}` : `${line.sku} × ${line.qty}`}
                      {opt ? `\n${opt}` : ''}
                    </Text>
                  );
                })}
                {details.length > 3 ? <Text style={styles.sumItem}>외 {details.length - 3}종</Text> : null}
              </>
            )}
            <View style={styles.sumDivider} />
            <View style={styles.sumRow}>
              <Text style={styles.sumLabel}>상품 금액</Text>
              <Text style={styles.sumLine} testID="shop-form-subtotal">{wonText(totals.itemsSubtotalKrw)}</Text>
            </View>
            {totals.bulkDiscountKrw > 0 ? (
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>
                  대량 발주 할인{totals.bulkRuleText ? ` (${totals.bulkRuleText})` : ''}
                </Text>
                <Text style={styles.sumDiscount} testID="shop-form-bulk-discount">
                  -{wonText(totals.bulkDiscountKrw)}
                </Text>
              </View>
            ) : null}
            {totals.couponDiscountKrw > 0 ? (
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>
                  쿠폰 할인{totals.couponName ? ` (${totals.couponName})` : ''}
                </Text>
                <Text style={styles.sumDiscount} testID="shop-form-coupon-discount">
                  -{wonText(totals.couponDiscountKrw)}
                </Text>
              </View>
            ) : null}
            <View style={styles.sumRow}>
              <Text style={styles.sumLabel}>
                {isPickup ? '배송비 (현장 픽업 · 0원)' : '배송비'}
              </Text>
              <Text style={styles.sumLine} testID="shop-form-shipping">
                {totals.shippingFeeKrw > 0 ? wonText(totals.shippingFeeKrw) : '무료'}
              </Text>
            </View>
            {totals.extraShippingFeeKrw > 0 ? (
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>
                  {totals.extraShippingRegionLabel || '제주·도서산간 추가 배송비'}
                </Text>
                <Text style={styles.sumLine} testID="shop-form-extra-shipping">
                  {wonText(totals.extraShippingFeeKrw)}
                </Text>
              </View>
            ) : null}
            {!isPickup && totals.shippingFeeKrw > 0 && !preview ? (
              <Text style={styles.sumHint}>{shippingHint}</Text>
            ) : null}
            <View style={styles.sumDivider} />
            <View style={styles.sumRow}>
              <Text style={styles.sumLabel}>총 결제 금액</Text>
              <Text style={styles.sumValue} testID="shop-form-total">
                {wonText(totals.totalKrw)}
              </Text>
            </View>
            {/* 예상 적립 — 로그인이면 N원, 비회원은 적립 없음 한 줄 안내 (2027-01-02 · 0053) */}
            {preview ? (
              totals.estimatedPoints > 0 ? (
                <Text style={styles.sumPoints} testID="shop-form-points">
                  예상 적립 {wonText(totals.estimatedPoints)}
                  {totals.pointsNote ? ` · ${totals.pointsNote}` : ''}
                </Text>
              ) : (
                <Text style={styles.sumPointsMuted} testID="shop-form-points">
                  {totals.pointsNote || '로그인 후 주문하면 적립금이 쌓여요. (비회원 주문은 적립 없음)'}
                </Text>
              )
            ) : previewBusy ? (
              <Text style={styles.sumPointsMuted}>금액을 다시 계산하는 중…</Text>
            ) : null}
            {previewErr ? <Text style={styles.fieldError}>{previewErr}</Text> : null}
            {stockIssue?.product ? (
              <Text style={styles.fieldError} testID="shop-form-stock-warn">
                남은 재고가 {shopStockShortage(stockIssue.product, stockIssue.line.qty).left ?? 0}개예요 ·{' '}
                {stockIssue.product.name}. 수량을 줄여 주세요.
              </Text>
            ) : null}
            {totals.bulkRuleText && totals.bulkDiscountKrw === 0 ? (
              <Text style={styles.sumHint} testID="shop-form-bulk-rule">
                대량 발주 할인 · {totals.bulkRuleText}
              </Text>
            ) : null}
          </View>

          {/* 받는 방법 — 택배 배송 / 현장 직접 방문 픽업 (2027-01-02 · 0048) */}
          <View style={styles.payBox} testID="shop-delivery-box" onLayout={measureField('delivery')}>
            <Text style={styles.payBoxLabel}>받는 방법</Text>
            {SHOP_DELIVERY_OPTIONS.map((opt) => {
              const on = checkout.deliveryType === opt.key;
              return (
                <PressableScale
                  key={opt.key}
                  onPress={() => {
                    setCheckout((c) => ({
                      ...c,
                      deliveryType: opt.key,
                      pickupTime: opt.key === 'pickup' ? c.pickupTime : '',
                    }));
                    setCheckoutErrors({});
                  }}
                  haptic="selection"
                  pressedScale={0.985}
                  style={[styles.payOpt, on && styles.payOptOn]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on, checked: on }}
                  aria-checked={on}
                  accessibilityLabel={`${opt.label} — ${opt.desc}`}
                  testID={`shop-delivery-${opt.key}`}>
                  <View style={[styles.radio, on && styles.radioOn]}>
                    {on ? <View style={styles.radioDot} /> : null}
                  </View>
                  <View style={styles.spacer}>
                    <Text style={styles.payOptTitle}>{opt.label}</Text>
                    <Text style={styles.payOptSub}>{opt.desc}</Text>
                  </View>
                  {on ? (
                    <View style={styles.payCheck}>
                      <Ionicons name="checkmark" size={14} color={colors.onLime} />
                    </View>
                  ) : null}
                </PressableScale>
              );
            })}

            {isPickup ? (
              <View style={styles.pickupBox} testID="shop-pickup-info">
                {feed.pickup.ready ? (
                  <>
                    <View style={styles.pickupRow}>
                      <Ionicons name="location-outline" size={15} color={colors.limeInk} />
                      <Text style={styles.pickupAddress}>{feed.pickup.address}</Text>
                    </View>
                    {feed.pickup.hours ? (
                      <Text style={styles.pickupGuide}>운영 시간 · {feed.pickup.hours}</Text>
                    ) : null}
                    {feed.pickup.guide ? <Text style={styles.pickupGuide}>{feed.pickup.guide}</Text> : null}
                  </>
                ) : (
                  <Text style={styles.pickupGuide}>
                    픽업 창고 주소 준비 중 — 주문 접수 후 찾아오실 곳을 안내드려요.
                  </Text>
                )}
                <Text style={styles.pickupGuide}>
                  현장 직접 방문 픽업은 배송비 0원이고, 배송지 주소는 적지 않아도 돼요.
                </Text>
              </View>
            ) : null}

            {/* 수령 희망일 — 오늘부터 7일(과거 날짜 없음). 픽업은 필수 · 택배는 선택 */}
            <View style={styles.fieldHead}>
              <Text style={styles.fieldLabel}>수령 희망일</Text>
              <Text style={isPickup ? styles.fieldReq : styles.fieldOpt}>{isPickup ? '필수' : '선택'}</Text>
            </View>
            <View style={styles.dateChips} testID="shop-desired-date-chips">
              {dateChoices.map((d) => {
                const on = checkout.desiredDate === d.ymd;
                return (
                  <PressableScale
                    key={d.ymd}
                    onPress={() => {
                      setCheckout((c) => ({ ...c, desiredDate: on ? '' : d.ymd }));
                      if (checkoutErrors.desiredDate) setCheckoutErrors((e) => ({ ...e, desiredDate: undefined }));
                    }}
                    haptic="selection"
                    pressedScale={0.95}
                    style={[styles.dateChip, on && styles.dateChipOn]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`수령 희망일 ${d.label} ${d.ymd}${on ? ' 선택됨' : ''}`}
                    testID={`shop-date-${d.ymd}`}>
                    <Text style={[styles.dateChipText, on && styles.dateChipTextOn]}>{d.label}</Text>
                  </PressableScale>
                );
              })}
            </View>
            {checkoutErrors.desiredDate ? (
              <Text style={styles.fieldError} testID="shop-desired-date-error">{checkoutErrors.desiredDate}</Text>
            ) : null}
            <Text style={styles.fieldHint}>
              {isPickup
                ? '픽업 방문 희망일을 골라 주세요. 오늘 이후 날짜만 고를 수 있어요.'
                : '배송받고 싶은 날이 있으면 골라 주세요. 비워 두면 확인 후 연락드려요.'}
            </Text>

            {/* 픽업 시간대 — 픽업일 때만 */}
            {isPickup ? (
              <>
                <View style={styles.fieldHead}>
                  <Text style={styles.fieldLabel}>픽업 시간대</Text>
                  <Text style={styles.fieldReq}>필수</Text>
                </View>
                <View style={styles.dateChips} testID="shop-pickup-time-chips">
                  {pickupSlots.map((sl) => {
                    const on = checkout.pickupTime === sl.code;
                    return (
                      <PressableScale
                        key={sl.code}
                        onPress={() => {
                          setCheckout((c) => ({ ...c, pickupTime: sl.code }));
                          if (checkoutErrors.pickupTime) setCheckoutErrors((e) => ({ ...e, pickupTime: undefined }));
                        }}
                        haptic="selection"
                        pressedScale={0.95}
                        style={[styles.dateChip, on && styles.dateChipOn]}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        accessibilityLabel={`픽업 시간대 ${sl.label}${on ? ' 선택됨' : ''}`}
                        testID={`shop-pickup-slot-${sl.code}`}>
                        <Text style={[styles.dateChipText, on && styles.dateChipTextOn]}>{sl.label}</Text>
                      </PressableScale>
                    );
                  })}
                </View>
                {checkoutErrors.pickupTime ? (
                  <Text style={styles.fieldError} testID="shop-pickup-time-error">{checkoutErrors.pickupTime}</Text>
                ) : null}
              </>
            ) : null}
          </View>

          {/* 쿠폰 코드 — 적용하면 서버 미리보기로 확인하고 주문 접수 때 서버가 다시 계산한다 (0053) */}
          <View style={styles.payBox} testID="shop-coupon-box">
            <Text style={styles.payBoxLabel}>쿠폰 코드</Text>
            <View style={styles.couponRow}>
              <TextInput
                value={couponInput}
                onChangeText={(v) => {
                  setCouponInput(v.toUpperCase());
                  if (couponErr) setCouponErr('');
                }}
                placeholder="쿠폰 코드를 입력하세요"
                placeholderTextColor={colors.ink4}
                style={[styles.input, styles.couponInput, !!couponErr && styles.inputErr]}
                maxLength={24}
                autoCapitalize="characters"
                autoCorrect={false}
                accessibilityLabel="쿠폰 코드"
                testID="shop-coupon-input"
              />
              {couponApplied ? (
                <GhostButton label="쿠폰 빼기" small onPress={clearCoupon} disabled={submitting} />
              ) : (
                <PrimaryButton
                  label={couponBusy ? '확인 중…' : '적용'}
                  onPress={applyCoupon}
                  disabled={couponBusy || submitting}
                  style={styles.couponBtn}
                />
              )}
            </View>
            {couponErr ? (
              <Text style={styles.fieldError} testID="shop-coupon-error">{couponErr}</Text>
            ) : couponApplied && preview ? (
              <Text style={styles.couponOk} testID="shop-coupon-applied">
                쿠폰 적용됨 · {preview.couponName || preview.couponCode} (-{wonText(preview.couponDiscountKrw)})
              </Text>
            ) : (
              <Text style={styles.fieldHint}>쿠폰이 있으면 코드를 넣고 적용을 눌러 주세요.</Text>
            )}
          </View>

          {/* 결제 방법 — 지금은 계좌이체(무통장 입금)만 고를 수 있고 카드·간편결제는 준비 중 */}
          <View style={styles.payBox} testID="shop-pay-methods">
            <Text style={styles.payBoxLabel}>결제 방법</Text>

            <PressableScale
              onPress={() => setPayMethod('bank_transfer')}
              haptic="selection"
              pressedScale={0.985}
              style={[styles.payOpt, payOn && styles.payOptOn]}
              accessibilityRole="radio"
              accessibilityState={{ selected: payOn, checked: payOn }}
              aria-checked={payOn}
              accessibilityLabel="계좌이체 (무통장 입금)">
              <View style={[styles.radio, payOn && styles.radioOn]}>
                {payOn ? <View style={styles.radioDot} /> : null}
              </View>
              <View style={styles.spacer}>
                <Text style={styles.payOptTitle}>계좌이체 (무통장 입금)</Text>
                <Text style={styles.payOptSub}>{bankReady ? bankText : SHOP_BANK_PENDING_TEXT}</Text>
              </View>
              {payOn ? (
                <View style={styles.payCheck}>
                  <Ionicons name="checkmark" size={14} color={colors.onLime} />
                </View>
              ) : null}
            </PressableScale>

            <View
              style={[styles.payOpt, styles.payOptOff]}
              accessibilityRole="radio"
              accessibilityState={{ selected: false, checked: false, disabled: true }}
              aria-checked={false}
              aria-disabled
              accessibilityLabel="카드·간편결제, 준비 중 (PG 연동 후 오픈)">
              <View style={styles.radioOff} />
              <View style={styles.spacer}>
                <Text style={styles.payOptOffTitle}>카드·간편결제</Text>
                <View style={styles.soonBadge}>
                  <Text style={styles.soonBadgeText}>준비 중 (PG 연동 후 오픈)</Text>
                </View>
              </View>
            </View>

            {payOn ? (
              <View style={styles.depoField}>
                <View style={styles.fieldHead}>
                  <Text style={styles.fieldLabel}>입금자명</Text>
                  <Text style={styles.fieldOpt}>선택</Text>
                </View>
                <TextInput
                  value={depositor}
                  onChangeText={setDepositor}
                  placeholder="다른 분이 입금하시면 그분 성함"
                  placeholderTextColor={colors.ink4}
                  style={styles.input}
                  maxLength={20}
                  autoCapitalize="words"
                  autoCorrect={false}
                  textContentType="name"
                  accessibilityLabel="입금자명 선택"
                />
                <Text style={styles.fieldHint}>비워 두면 주문자 이름과 동일하게 접수돼요.</Text>
                <Text style={styles.bankHint}>
                  {bankReady ? `입금 계좌 · ${bankText}` : SHOP_BANK_EMPTY_TEXT}
                </Text>
              </View>
            ) : null}
          </View>

          <View style={styles.payFoot}>
            <Ionicons name="information-circle-outline" size={16} color={colors.ink3} />
            <Text style={styles.payFootText}>
              지금은 요청 접수만 받아요. 카드·간편결제는 통신판매업 변경신고·PG 연동 후 열려요.
              {'\n'}
              {paymentNote || SHOP_PAYMENT_NOTE}
            </Text>
          </View>

          {/* 증빙 — 세금계산서 · 현금영수증 (2027-01-02 · 0043) */}
          <View style={styles.payBox} testID="shop-receipt-box" onLayout={measureField('receipt')}>
            <Text style={styles.payBoxLabel}>증빙 (세금계산서 · 현금영수증)</Text>
            {SHOP_RECEIPT_OPTIONS.map((opt) => {
              const on = receipt.type === opt.type;
              return (
                <PressableScale
                  key={opt.type}
                  onPress={() => pickReceiptType(opt.type)}
                  haptic="selection"
                  pressedScale={0.985}
                  style={[styles.payOpt, on && styles.payOptOn]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on, checked: on }}
                  aria-checked={on}
                  accessibilityLabel={`증빙 ${opt.label}`}>
                  <View style={[styles.radio, on && styles.radioOn]}>
                    {on ? <View style={styles.radioDot} /> : null}
                  </View>
                  <View style={styles.spacer}>
                    <Text style={styles.payOptTitle}>{opt.label}</Text>
                    <Text style={styles.payOptSub}>{opt.desc}</Text>
                  </View>
                  {on ? (
                    <View style={styles.payCheck}>
                      <Ionicons name="checkmark" size={14} color={colors.onLime} />
                    </View>
                  ) : null}
                </PressableScale>
              );
            })}

            {receipt.type === 'tax_invoice' ? (
              <View style={styles.depoField} testID="shop-receipt-tax">
                <View style={styles.fieldHead}>
                  <Text style={styles.fieldLabel}>사업자등록번호</Text>
                  <Text style={styles.fieldReq}>필수</Text>
                </View>
                <TextInput
                  value={receipt.bizNo}
                  onChangeText={(v) => setReceiptField('bizNo', shopBizNoDigits(v))}
                  placeholder="10자리 숫자"
                  placeholderTextColor={colors.ink4}
                  style={[styles.input, !!receiptErrors.bizNo && styles.inputErr]}
                  maxLength={10}
                  keyboardType="number-pad"
                  accessibilityLabel="세금계산서 사업자등록번호 필수"
                  testID="shop-receipt-bizno"
                />
                {receiptErrors.bizNo ? <Text style={styles.fieldError}>{receiptErrors.bizNo}</Text> : null}
                <View style={styles.fieldHead}>
                  <Text style={styles.fieldLabel}>상호</Text>
                  <Text style={styles.fieldReq}>필수</Text>
                </View>
                <TextInput
                  value={receipt.bizName}
                  onChangeText={(v) => setReceiptField('bizName', v)}
                  placeholder="예) 주식회사 아무것도두려워말라"
                  placeholderTextColor={colors.ink4}
                  style={[styles.input, !!receiptErrors.bizName && styles.inputErr]}
                  maxLength={SHOP_RECEIPT_LIMITS.bizNameMax}
                  autoCapitalize="words"
                  autoCorrect={false}
                  accessibilityLabel="세금계산서 상호 필수"
                  testID="shop-receipt-bizname"
                />
                {receiptErrors.bizName ? <Text style={styles.fieldError}>{receiptErrors.bizName}</Text> : null}
                <View style={styles.fieldHead}>
                  <Text style={styles.fieldLabel}>발행 받을 이메일</Text>
                  <Text style={styles.fieldReq}>필수</Text>
                </View>
                <TextInput
                  value={receipt.email}
                  onChangeText={(v) => setReceiptField('email', v)}
                  placeholder="세금계산서를 받아볼 이메일"
                  placeholderTextColor={colors.ink4}
                  style={[styles.input, !!receiptErrors.email && styles.inputErr]}
                  maxLength={SHOP_RECEIPT_LIMITS.emailMax}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  accessibilityLabel="세금계산서 발행 이메일 필수"
                  testID="shop-receipt-email"
                />
                {receiptErrors.email ? <Text style={styles.fieldError}>{receiptErrors.email}</Text> : null}
              </View>
            ) : null}

            {receipt.type === 'cash_receipt' ? (
              <View style={styles.depoField} testID="shop-receipt-cash">
                <View style={styles.fieldHead}>
                  <Text style={styles.fieldLabel}>휴대폰 번호 또는 사업자등록번호</Text>
                  <Text style={styles.fieldReq}>필수</Text>
                </View>
                <TextInput
                  value={receipt.cashIdentify}
                  onChangeText={(v) => setReceiptField('cashIdentify', shopCashIdentifyDigits(v))}
                  placeholder="010-0000-0000 또는 10자리"
                  placeholderTextColor={colors.ink4}
                  style={[styles.input, !!receiptErrors.cashIdentify && styles.inputErr]}
                  maxLength={11}
                  keyboardType="number-pad"
                  accessibilityLabel="현금영수증 번호 필수"
                  testID="shop-receipt-cash"
                />
                {receiptErrors.cashIdentify ? (
                  <Text style={styles.fieldError}>{receiptErrors.cashIdentify}</Text>
                ) : null}
                <View style={styles.fieldHead}>
                  <Text style={styles.fieldLabel}>용도</Text>
                  <Text style={styles.fieldReq}>필수</Text>
                </View>
                <View style={styles.reasonRow}>
                  {SHOP_CASH_USAGE_OPTIONS.map((u) => {
                    const on = receipt.cashUsage === u.value;
                    return (
                      <PressableScale
                        key={u.value}
                        onPress={() => setReceiptField('cashUsage', u.value)}
                        haptic="selection"
                        pressedScale={0.97}
                        style={[styles.reasonChip, on && styles.reasonChipOn]}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on, checked: on }}
                        aria-checked={on}
                        accessibilityLabel={`현금영수증 용도 ${u.label}`}>
                        <Text style={[styles.reasonChipText, on && styles.reasonChipTextOn]}>{u.label}</Text>
                      </PressableScale>
                    );
                  })}
                </View>
                {receiptErrors.cashUsage ? <Text style={styles.fieldError}>{receiptErrors.cashUsage}</Text> : null}
              </View>
            ) : null}
          </View>

          {/* 저장 배송지 — 사무실 · 충인동 현장 등 (기기 저장 · laim:shop:addresses:v1) */}
          {addresses.length > 0 ? (
            <View style={styles.addrBox} testID="shop-saved-addresses">
              <Text style={styles.addrBoxTitle}>저장 배송지</Text>
              {addresses.map((a) => {
                const on = savedAddressId === a.id;
                return (
                  <PressableScale
                    key={a.id}
                    onPress={() => applySavedAddress(a)}
                    haptic="selection"
                    pressedScale={0.985}
                    style={[styles.addrOpt, on && styles.addrOptOn]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on, checked: on }}
                    aria-checked={on}
                    accessibilityLabel={`저장 배송지 ${a.label}, ${a.recipient}, ${shopAddressLine(a)}`}>
                    <View style={[styles.radio, on && styles.radioOn]}>
                      {on ? <View style={styles.radioDot} /> : null}
                    </View>
                    <View style={styles.addrOptBody}>
                      <View style={styles.addrOptTop}>
                        <Text style={styles.addrOptLabel} numberOfLines={1}>
                          {a.label}
                        </Text>
                        {a.isDefault ? <Text style={styles.addrDefTag}>기본</Text> : null}
                      </View>
                      <Text style={styles.addrOptSub} numberOfLines={1}>
                        {[a.recipient, a.phone].filter(Boolean).join(' · ')}
                      </Text>
                      <Text style={styles.addrOptLine} numberOfLines={2}>
                        {shopAddressLine(a)}
                      </Text>
                    </View>
                  </PressableScale>
                );
              })}
              {selectedSaved ? (
                <View style={styles.addrActs}>
                  {!selectedSaved.isDefault ? (
                    <PressableScale
                      onPress={() => void onMakeDefault(selectedSaved.id)}
                      haptic="light"
                      hitSlop={6}
                      style={styles.addrAct}
                      accessibilityRole="button"
                      accessibilityLabel="이 배송지를 기본 배송지로 지정">
                      <Text style={styles.addrActText}>기본 배송지로</Text>
                    </PressableScale>
                  ) : null}
                  <PressableScale
                    onPress={() => void onDeleteSaved(selectedSaved.id)}
                    haptic="light"
                    hitSlop={6}
                    style={styles.addrAct}
                    accessibilityRole="button"
                    accessibilityLabel="이 배송지 삭제">
                    <Text style={styles.addrActDanger}>이 배송지 삭제</Text>
                  </PressableScale>
                </View>
              ) : null}
            </View>
          ) : null}

          <View onLayout={measureField('customerName')}>
            <Field
              label="이름"
              required
              value={form.customerName}
              onChangeText={(v) => setField('customerName', v)}
              placeholder="주문하시는 분 성함"
              error={errors.customerName}
              maxLength={SHOP_FORM_LIMITS.nameMax}
              autoCapitalize="words"
              textContentType="name"
            />
          </View>
          <View onLayout={measureField('phone')}>
            <Field
              label="휴대폰 번호"
              required
              value={form.phone}
              onChangeText={(v) => setField('phone', v)}
              placeholder="010-0000-0000"
              error={errors.phone}
              maxLength={20}
              keyboardType="phone-pad"
              textContentType="telephoneNumber"
            />
          </View>
          <View onLayout={measureField('email')}>
            <Field
              label="이메일"
              value={form.email}
              onChangeText={(v) => setField('email', v)}
              placeholder="견적서를 받아볼 이메일"
              error={errors.email}
              maxLength={SHOP_FORM_LIMITS.emailMax}
              keyboardType="email-address"
              textContentType="emailAddress"
            />
          </View>
          <View onLayout={measureField('companyName')}>
            <Field
              label="업체명"
              value={form.companyName}
              onChangeText={(v) => setField('companyName', v)}
              placeholder="업체 · 상호"
              error={errors.companyName}
              maxLength={SHOP_FORM_LIMITS.companyMax}
              autoCapitalize="words"
              textContentType="organizationName"
            />
          </View>
          {/* 배송지 주소 — 주소 검색(다음 우편번호) + 상세 주소, 검색이 안 되면 직접 입력 */}
          <View style={styles.field} testID="shop-address-block" onLayout={measureField('siteAddress')}>
            <View style={styles.fieldHead}>
              <Text style={styles.fieldLabel}>배송지 주소</Text>
              <Text style={styles.fieldOpt}>선택</Text>
            </View>
            {manualAddress ? (
              <>
                <TextInput
                  value={form.siteAddress}
                  onChangeText={(v) => setField('siteAddress', v)}
                  placeholder="배송지 주소를 직접 입력해 주세요"
                  placeholderTextColor={colors.ink4}
                  style={[styles.input, !!errors.siteAddress && styles.inputErr]}
                  maxLength={SHOP_FORM_LIMITS.addressMax}
                  autoCapitalize="words"
                  autoCorrect={false}
                  textContentType="fullStreetAddress"
                  accessibilityLabel="배송지 주소 직접 입력"
                  testID="shop-address-manual"
                />
                <PressableScale
                  onPress={() => {
                    setManualAddress(false);
                    setField('siteAddress', composeShopAddress(postcode, addressBase, addressDetail));
                  }}
                  haptic="light"
                  hitSlop={6}
                  style={styles.addrLinkBtn}
                  accessibilityRole="button"
                  accessibilityLabel="주소 검색으로 찾기">
                  <Text style={styles.addrLink}>주소 검색으로 찾기</Text>
                </PressableScale>
              </>
            ) : (
              <>
                <PressableScale
                  onPress={openPostcode}
                  haptic="light"
                  pressedScale={0.985}
                  style={styles.addrSearchRow}
                  testID="shop-address-search"
                  accessibilityRole="button"
                  accessibilityLabel={
                    addressBase
                      ? `주소 다시 검색, 지금 주소 ${shopAddressLine({ postcode, address: addressBase, detail: '' })}`
                      : '주소 검색'
                  }>
                  <Ionicons name="search-outline" size={16} color={colors.limeInk} />
                  <Text
                    style={[styles.addrSearchText, !addressBase && styles.addrSearchPlaceholder]}
                    numberOfLines={1}
                    testID="shop-address-base">
                    {addressBase ? shopAddressLine({ postcode, address: addressBase, detail: '' }) : '주소 검색'}
                  </Text>
                  <Text style={styles.addrSearchBtn}>찾기</Text>
                </PressableScale>
                <TextInput
                  value={addressDetail}
                  onChangeText={onDetailChange}
                  placeholder="상세 주소 (동 · 호수 · 층)"
                  placeholderTextColor={colors.ink4}
                  style={[styles.input, !!errors.siteAddress && styles.inputErr]}
                  maxLength={SHOP_ADDRESS_LIMITS.detailMax}
                  autoCapitalize="words"
                  autoCorrect={false}
                  textContentType="streetAddressLine2"
                  accessibilityLabel="상세 주소"
                  testID="shop-address-detail"
                />
                {errors.siteAddress ? <Text style={styles.fieldError}>{errors.siteAddress}</Text> : null}
                <PressableScale
                  onPress={() => {
                    setManualAddress(true);
                    setField('siteAddress', composeShopAddress(postcode, addressBase, addressDetail));
                  }}
                  haptic="light"
                  hitSlop={6}
                  style={styles.addrLinkBtn}
                  accessibilityRole="button"
                  accessibilityLabel="주소 검색이 안 되면 직접 입력">
                  <Text style={styles.addrLink}>주소 검색이 안 되면 직접 입력</Text>
                </PressableScale>
              </>
            )}
          </View>

          {/* 다음에도 쓰기 — 주문 접수 때 이 배송지를 기기에 저장 */}
          <PressableScale
            onPress={() => setSaveAddress((v) => !v)}
            haptic="selection"
            pressedScale={0.985}
            style={styles.saveRow}
            testID="shop-address-save-toggle"
            accessibilityRole="checkbox"
            accessibilityState={{ checked: saveAddress }}
            aria-checked={saveAddress}
            accessibilityLabel="다음에도 쓰기, 이 배송지를 저장">
            <View style={[styles.check, saveAddress && styles.checkOn]}>
              {saveAddress ? <Ionicons name="checkmark" size={14} color={colors.onLime} /> : null}
            </View>
            <Text style={styles.saveRowText}>다음에도 쓰기</Text>
            <Text style={styles.saveRowSub}>이 배송지를 기기에 저장해요</Text>
          </PressableScale>
          {saveAddress ? (
            <View style={styles.field}>
              <View style={styles.fieldHead}>
                <Text style={styles.fieldLabel}>배송지 별칭</Text>
                <Text style={styles.fieldOpt}>선택</Text>
              </View>
              <TextInput
                value={addressLabel}
                onChangeText={setAddressLabel}
                placeholder="사무실 · 충인동 현장"
                placeholderTextColor={colors.ink4}
                style={styles.input}
                maxLength={SHOP_ADDRESS_LIMITS.labelMax}
                autoCapitalize="words"
                autoCorrect={false}
                accessibilityLabel="배송지 별칭"
                testID="shop-address-label"
              />
            </View>
          ) : null}

          <View onLayout={measureField('memo')}>
            <Field
              label="요청 메모"
              value={form.memo}
              onChangeText={(v) => setField('memo', v)}
              placeholder="필요한 수량 · 색상 · 납기 등 참고하실 내용"
              error={errors.memo}
              maxLength={SHOP_FORM_LIMITS.memoMax}
              multiline
            />
          </View>

          {formError ? (
            <View style={styles.errBox} testID="shop-form-error">
              <Text style={styles.errText}>{formError}</Text>
            </View>
          ) : null}
        </>
      ) : (
        <View style={styles.done}>
          <View style={styles.doneIcon}>
            <Ionicons name="checkmark" size={34} color={colors.onLime} />
          </View>
          <Text style={styles.doneTitle}>주문/견적 요청을 접수했어요</Text>
          {lastOrder ? (
            <>
              <View style={styles.noBox}>
                <Text style={styles.noLabel}>주문번호</Text>
                <Text style={styles.no} selectable>
                  {lastOrder.orderNo}
                </Text>
                <View style={styles.statusChip}>
                  <View style={styles.statusDot} />
                  <Text style={styles.statusText}>{lastOrder.statusLabel}</Text>
                </View>
                <Text style={styles.noDate}>{shopOrderDateText(lastOrder.createdAt)} 접수</Text>
              </View>

                <View style={styles.sumBox} testID="shop-done-totals">
                  <View style={styles.sumRow}>
                    <Text style={styles.sumLabel}>상품 금액</Text>
                    <Text style={styles.sumLine}>{wonText(lastOrder.itemsSubtotalKrw || lastOrder.subtotalKrw)}</Text>
                  </View>
                  <View style={styles.sumRow}>
                    <Text style={styles.sumLabel}>배송비</Text>
                    <Text style={styles.sumLine}>
                      {lastOrder.shippingFeeKrw > 0 ? wonText(lastOrder.shippingFeeKrw) : '무료'}
                    </Text>
                  </View>
                  <View style={styles.sumDivider} />
                  <View style={styles.sumRow}>
                    <Text style={styles.sumLabel}>총 결제 금액</Text>
                    <Text style={styles.sumValue}>{wonText(lastOrder.totalKrw || lastOrder.subtotalKrw)}</Text>
                  </View>
                  <Text style={styles.sumSub}>
                    상품 {lastOrder.lineCount}종 · 수량 {lastOrder.itemCount}개
                  </Text>
                  {lastOrder.items.slice(0, 4).map((it, i) => (
                    <Text key={`${it.name}-${i}`} style={styles.sumItem} numberOfLines={2}>
                      {it.name} × {it.qty}
                      {it.optionsText ? `\n${it.optionsText}` : ''}
                    </Text>
                  ))}
                </View>

                {lastPay?.method === 'bank_transfer' ? (
                  <View style={styles.donePay} testID="shop-done-pay">
                    <View style={styles.donePayRow}>
                      <Text style={styles.donePayLabel}>결제 방법</Text>
                      <Text style={styles.donePayValue}>계좌이체 (무통장 입금)</Text>
                    </View>
                    <View style={styles.donePayRow}>
                      <Text style={styles.donePayLabel}>입금자명</Text>
                      <Text style={styles.donePayValue}>{lastPay.depositor}</Text>
                    </View>
                    {lastReceiptText ? (
                      <View style={styles.donePayRow} testID="shop-done-receipt">
                        <Text style={styles.donePayLabel}>증빙</Text>
                        <Text style={styles.donePayValue}>{lastReceiptText}</Text>
                      </View>
                    ) : null}
                    <Text style={styles.donePayPending}>입금 계좌 안내 대기 · 접수번호로 확인</Text>
                    <Text style={styles.donePaySub}>
                      {bankReady ? `입금 계좌 · ${bankText}` : SHOP_BANK_EMPTY_TEXT}
                    </Text>
                  </View>
                ) : null}

              <Text style={styles.doneNote}>
                내 주문에 저장했어요.{'\n'}확정 견적과 입금·배송 방법은 남겨 주신 연락처로 안내드려요.
              </Text>
            </>
          ) : null}
        </View>
      )}
    </BottomSheet>
  );
}

function Field({
  label,
  required,
  value,
  onChangeText,
  placeholder,
  error,
  maxLength,
  keyboardType,
  autoCapitalize,
  multiline,
  textContentType,
}: {
  label: string;
  required?: boolean;
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
  error?: string;
  maxLength?: number;
  keyboardType?: KeyboardTypeOptions;
  autoCapitalize?: TextInputProps['autoCapitalize'];
  multiline?: boolean;
  textContentType?: TextInputProps['textContentType'];
}) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.field}>
      <View style={styles.fieldHead}>
        <Text style={styles.fieldLabel}>{label}</Text>
        <Text style={required ? styles.fieldReq : styles.fieldOpt}>{required ? '필수' : '선택'}</Text>
      </View>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.ink4}
        style={[styles.input, multiline && styles.inputMulti, !!error && styles.inputErr]}
        maxLength={maxLength}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize ?? 'none'}
        autoCorrect={false}
        multiline={multiline}
        textContentType={textContentType}
        accessibilityLabel={`${label} ${required ? '필수' : '선택'}`}
      />
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
    </View>
  );
}

const makeStyles = () =>
  StyleSheet.create({
    spacer: { flex: 1, minWidth: 0 },
    empty: { alignItems: 'center', paddingTop: 14, paddingBottom: 12, paddingHorizontal: 6 },
    emptyIcon: {
      width: 64,
      height: 64,
      borderRadius: 32,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeDim,
      marginBottom: 12,
    },
    emptyTitle: { ...type.cardTitle, fontSize: 18, fontWeight: '800', textAlign: 'center' },
    emptySub: { ...type.body, marginTop: 6, color: colors.ink3, textAlign: 'center' },
    emptyBtn: { marginTop: 16, alignSelf: 'stretch' },

    item: {
      flexDirection: 'row',
      gap: 12,
      padding: 10,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    thumb: { width: 68, height: 68, borderRadius: radius.md, backgroundColor: colors.surface2 },
    itemBody: { flex: 1, minWidth: 0, gap: 2 },
    itemBrand: { ...type.badge, fontSize: 11.5, fontWeight: '800', letterSpacing: 0.3, color: colors.limeInk },
    itemName: { ...type.chip, fontSize: 14.5, lineHeight: 19, color: colors.ink, fontWeight: '700' },
    itemOpts: { ...type.small, fontSize: 12.5, lineHeight: 17, color: colors.ink2, fontWeight: '700' },
    itemUnit: { ...type.small, fontSize: 12, color: colors.ink3 },
    itemFoot: { marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 8 },
    stepSmall: {
      height: 32,
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: radius.pill,
      backgroundColor: colors.surface2,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      paddingHorizontal: 1,
    },
    stepSmallBtn: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
    stepSmallQty: {
      minWidth: 24,
      textAlign: 'center',
      fontSize: 14,
      lineHeight: 18,
      fontWeight: '800',
      color: colors.ink,
    },
    itemSum: { ...type.chip, fontSize: 15.5, fontWeight: '900', letterSpacing: -0.2, color: colors.ink },
    removeBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },

    sumBox: {
      marginTop: 2,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      paddingHorizontal: 14,
      paddingVertical: 12,
      gap: 5,
    },
    sumRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 },
    sumLabel: { ...type.sub, fontSize: 13, color: colors.ink2, fontWeight: '600' },
    sumCount: { ...type.sub, fontSize: 13, color: colors.ink2, fontWeight: '700' },
    sumLine: { ...type.chip, fontSize: 15, fontWeight: '800', letterSpacing: -0.2, color: colors.ink, fontVariant: ['tabular-nums'] },
    sumHint: { ...type.small, fontSize: 12, fontWeight: '700', color: colors.limeInk },
    sumValue: { fontSize: 22, lineHeight: 28, fontWeight: '900', letterSpacing: -0.4, color: colors.ink, fontVariant: ['tabular-nums'] },
    itemSoldOut: { color: colors.danger, fontWeight: '700' },
    sumSub: { ...type.small, color: colors.ink3 },
    sumItem: { ...type.small, fontSize: 12.5, lineHeight: 17, color: colors.ink3 },
    sumDivider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line2, marginVertical: 5 },
    sumNote: { ...type.small, fontSize: 12, fontWeight: '700', color: colors.limeInk, marginTop: 2 },
    reasonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    reasonChip: {
      minHeight: 40,
      justifyContent: 'center',
      paddingHorizontal: 14,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    reasonChipOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    reasonChipText: { fontSize: 13.5, lineHeight: 18, fontWeight: '700', color: colors.ink2 },
    reasonChipTextOn: { color: colors.onLime, fontWeight: '800' },
    footNote: { ...type.small, color: colors.ink3, lineHeight: 17, textAlign: 'center', marginTop: 2 },

    backBtn: { alignSelf: 'flex-start' },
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
    inputMulti: { minHeight: 96, textAlignVertical: 'top' },
    inputErr: { borderColor: colors.danger },
    fieldError: { ...type.small, fontSize: 12.5, color: colors.danger, fontWeight: '600' },

    /* ── 결제 방법 (계좌이체 · 카드 준비 중) ── */
    payBox: {
      gap: 8,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      padding: 12,
    },
    payBoxLabel: { ...type.chip, fontSize: 14, lineHeight: 19, color: colors.ink, fontWeight: '800' },
    payOpt: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.line2,
      paddingHorizontal: 12,
      paddingVertical: 11,
    },
    payOptOn: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    payOptOff: { opacity: 0.78 },
    payOptTitle: { ...type.chip, fontSize: 14.5, lineHeight: 19, color: colors.ink, fontWeight: '800' },
    payOptSub: { ...type.small, fontSize: 12.5, lineHeight: 17, color: colors.ink3, marginTop: 2 },
    payOptOffTitle: { ...type.chip, fontSize: 14.5, lineHeight: 19, color: colors.ink3, fontWeight: '700' },
    radio: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 2,
      borderColor: colors.ink3,
      alignItems: 'center',
      justifyContent: 'center',
    },
    radioOn: { borderColor: colors.limeInk },
    radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.limeInk },
    radioOff: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 2,
      borderColor: colors.ink4,
      opacity: 0.6,
    },
    payCheck: {
      width: 22,
      height: 22,
      borderRadius: 11,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.lime,
    },
    soonBadge: {
      alignSelf: 'flex-start',
      marginTop: 4,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radius.pill,
      backgroundColor: colors.surface2,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    soonBadgeText: { ...type.badge, fontSize: 11.5, lineHeight: 15, color: colors.ink3, fontWeight: '700' },
    depoField: { gap: 6, marginTop: 2 },
    fieldHint: { ...type.small, fontSize: 12, lineHeight: 17, color: colors.ink3 },
    /* 7~12차 — 할인 · 적립 · 픽업 · 날짜 · 쿠폰 (2027-01-02) */
    sumDiscount: { ...type.chip, fontSize: 14, fontWeight: '800', color: colors.limeInk, fontVariant: ['tabular-nums'] },
    sumPoints: { ...type.small, fontSize: 12.5, lineHeight: 17, color: colors.limeInk, fontWeight: '700' },
    sumPointsMuted: { ...type.small, fontSize: 12.5, lineHeight: 17, color: colors.ink3 },
    pickupBox: {
      gap: 4,
      padding: 12,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    pickupRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
    pickupAddress: { ...type.chip, flex: 1, fontSize: 13.5, fontWeight: '800', color: colors.ink },
    pickupGuide: { ...type.small, fontSize: 12, lineHeight: 17, color: colors.ink2 },
    dateChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    dateChip: {
      minHeight: 38,
      justifyContent: 'center',
      paddingHorizontal: 12,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.line2,
    },
    dateChipOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    dateChipText: { ...type.chip, fontSize: 13, fontWeight: '700', color: colors.ink2 },
    dateChipTextOn: { color: colors.onLime, fontWeight: '800' },
    couponRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    couponInput: { flex: 1, minWidth: 0 },
    couponBtn: { minHeight: 48, paddingHorizontal: 16 },
    couponOk: { ...type.small, fontSize: 12.5, lineHeight: 17, color: colors.limeInk, fontWeight: '700' },
    bankHint: { ...type.small, fontSize: 12.5, lineHeight: 17, color: colors.limeInk, fontWeight: '700' },
    payFoot: { flexDirection: 'row', alignItems: 'flex-start', gap: 7, paddingHorizontal: 2 },
    payFootText: { ...type.small, flex: 1, fontSize: 12, lineHeight: 17, color: colors.ink3 },
    errBox: {
      borderRadius: radius.md,
      backgroundColor: colors.dangerDim,
      borderWidth: 1,
      borderColor: colors.danger,
      paddingHorizontal: 13,
      paddingVertical: 10,
    },
    errText: { ...type.small, fontSize: 13, lineHeight: 18, color: colors.danger, fontWeight: '700' },

    /* ── 저장 배송지 · 주소 검색 · 바로구매 수량 (2027-01-02) ── */
    addrBox: {
      gap: 8,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      padding: 12,
    },
    addrBoxTitle: { ...type.chip, fontSize: 14, lineHeight: 19, color: colors.ink, fontWeight: '800' },
    addrOpt: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.line2,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    addrOptOn: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    addrOptBody: { flex: 1, minWidth: 0, gap: 2 },
    addrOptTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    addrOptLabel: { ...type.chip, fontSize: 14.5, lineHeight: 19, color: colors.ink, fontWeight: '800', flexShrink: 1 },
    addrDefTag: { ...type.badge, fontSize: 11.5, lineHeight: 15, color: colors.limeInk, fontWeight: '800' },
    addrOptSub: { ...type.small, fontSize: 12.5, lineHeight: 17, color: colors.ink2, fontWeight: '700' },
    addrOptLine: { ...type.small, fontSize: 12.5, lineHeight: 17, color: colors.ink3 },
    addrActs: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 2, paddingTop: 2 },
    addrAct: { minHeight: 28, justifyContent: 'center' },
    addrActText: { ...type.small, fontSize: 12.5, lineHeight: 17, color: colors.limeInk, fontWeight: '800' },
    addrActDanger: { ...type.small, fontSize: 12.5, lineHeight: 17, color: colors.danger, fontWeight: '700' },

    addrSearchRow: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.line2,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    addrSearchText: { ...type.chip, flex: 1, minWidth: 0, fontSize: 14.5, lineHeight: 19, color: colors.ink, fontWeight: '700' },
    addrSearchPlaceholder: { color: colors.ink4, fontWeight: '600' },
    addrSearchBtn: { ...type.chip, fontSize: 13.5, lineHeight: 18, color: colors.limeInk, fontWeight: '800' },
    addrLinkBtn: { alignSelf: 'flex-start', minHeight: 26, justifyContent: 'center' },
    addrLink: { ...type.small, fontSize: 12.5, lineHeight: 17, color: colors.limeInk, fontWeight: '700' },

    saveRow: { flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 40, paddingHorizontal: 2 },
    check: {
      width: 22,
      height: 22,
      borderRadius: 7,
      borderWidth: 2,
      borderColor: colors.ink3,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    saveRowText: { ...type.chip, fontSize: 14, lineHeight: 19, color: colors.ink, fontWeight: '800' },
    saveRowSub: { ...type.small, fontSize: 12, lineHeight: 17, color: colors.ink3, flexShrink: 1 },

    directItem: { gap: 4 },
    directItemName: { ...type.chip, fontSize: 14.5, lineHeight: 19, color: colors.ink, fontWeight: '800' },
    directFoot: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 },

    pcWrap: { gap: 10 },
    pcRetry: {
      alignSelf: 'flex-start',
      marginTop: 8,
      minHeight: 34,
      paddingHorizontal: 14,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.cardAccent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pcRetryText: { ...type.chip, fontSize: 13, lineHeight: 18, color: colors.limeInk, fontWeight: '800' },

    done: { alignItems: 'center', gap: 12, paddingTop: 6, paddingBottom: 4 },
    doneIcon: {
      width: 72,
      height: 72,
      borderRadius: 36,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.lime,
    },
    doneTitle: { ...type.cardTitle, fontSize: 19, fontWeight: '800', textAlign: 'center' },
    noBox: {
      alignSelf: 'stretch',
      alignItems: 'center',
      gap: 6,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      paddingHorizontal: 14,
      paddingVertical: 14,
    },
    noLabel: { ...type.small, color: colors.ink3, fontWeight: '600' },
    no: { fontSize: 21, lineHeight: 28, fontWeight: '800', letterSpacing: 1.2, color: colors.ink },
    statusChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
    },
    statusDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.limeInk },
    statusText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: colors.ink },
    noDate: { ...type.small, color: colors.ink3 },
    donePay: {
      alignSelf: 'stretch',
      gap: 4,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    donePayRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: 10,
    },
    donePayLabel: { ...type.small, color: colors.ink3, fontWeight: '600' },
    donePayValue: { ...type.chip, fontSize: 14, color: colors.ink, fontWeight: '800' },
    donePayPending: {
      ...type.chip,
      fontSize: 13.5,
      lineHeight: 19,
      color: colors.limeInk,
      fontWeight: '800',
      marginTop: 4,
    },
    donePaySub: { ...type.small, fontSize: 12.5, lineHeight: 17, color: colors.ink3 },
    doneNote: { ...type.sub, color: colors.ink3, textAlign: 'center', lineHeight: 19 },
    doneBtns: { flexDirection: 'row', alignItems: 'stretch', gap: 10 },
    doneBtn: { flex: 1 },
  });
