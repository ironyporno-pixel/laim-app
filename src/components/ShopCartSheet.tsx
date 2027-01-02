import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, TextInput, View, type KeyboardTypeOptions, type TextInputProps } from 'react-native';

import { ApiClientError, apiCreateShopOrder } from '@/api/client';
import { BottomSheet } from './BottomSheet';
import { GhostButton, PrimaryButton } from './Buttons';
import { PressableScale } from './PressableScale';
import { ShopPhoto } from './ShopPhoto';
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
  shopBankInfoReady,
  shopBankInfoText,
  shopOptionText,
  shopUnitPrice,
  shopUnitShort,
  type ShopBankInfo,
  type ShopProduct,
  type ShopCatalog,
} from '@/domain/shopCatalog';
import {
  shopOrderDateText,
  shopOrderFromSubmitResponse,
  wonText,
  type ShopOrderRecord,
} from '@/domain/shopOrders';
import { clearShopCart, removeShopCartItem, setShopCartQty } from '@/store/ShopCartStore';
import { saveShopOrder } from '@/utils/shop';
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

type CartView = 'cart' | 'form' | 'done';

/**
 * 자재 편집샵 장바구니 + 주문/견적 요청 바텀 시트 (2027-01-02 — 앱 안 네이티브 /shop)
 *
 *  · 세 화면을 한 시트 안에서 바꾼다: `cart`(담은 목록 · 수량 조절 · 삭제 · 참고가 합계) →
 *    `form`(이름·휴대폰 필수, 이메일·업체명·현장 주소·메모 선택 · 결제 방법: 계좌이체만 선택, 카드·간편결제는 준비 중) →
 *    `done`(주문번호 LM-… · 내 주문에 자동 저장 · 「내 주문 보기」 / 「계속 둘러보기」)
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
  const [submitting, setSubmitting] = useState(false);
  const [lastOrder, setLastOrder] = useState<ShopOrderRecord | null>(null);
  const [payMethod, setPayMethod] = useState<ShopPayMethod>('bank_transfer');
  const [depositor, setDepositor] = useState('');
  const [lastPay, setLastPay] = useState<{ method: ShopPayMethod; depositor: string } | null>(null);
  const wasOpen = useRef(false);

  // 시트를 새로 열면 장바구니부터 — 다만 바로구매(directLine)면 곧장 주문/견적 요청 폼으로
  // (접수 완료 화면은 닫는 순간 끝난다)
  useEffect(() => {
    if (visible && !wasOpen.current) {
      setView(directLine ? 'form' : 'cart');
      setErrors({});
      setFormError('');
      setSubmitting(false);
    }
    wasOpen.current = visible;
  }, [visible, directLine]);

  const direct = !!directLine;
  /** 이번 주문의 품목 — 바로구매면 누른 한 품목만, 장바구니면 담아 둔 전체 */
  const orderLines = useMemo<ShopCartLine[]>(
    () => (directLine ? [directLine] : lines),
    [directLine, lines],
  );
  const count = cartCount(orderLines);
  const lineCount = cartLineCount(orderLines);
  const subtotal = cartSubtotal(orderLines, bySku);
  const details = useMemo(
    () => orderLines.map((line) => ({ line, key: cartLineKey(line), product: bySku[line.sku] ?? null })),
    [orderLines, bySku],
  );
  // 지금은 계좌이체(무통장 입금)만 고를 수 있다 — 카드·간편결제는 PG 연동 후
  const payOn = payMethod === 'bank_transfer';
  const bank = bankInfo || SHOP_BANK_INFO;
  const bankReady = shopBankInfoReady(bank);
  const bankText = shopBankInfoText(bank);

  const setField = (key: ShopOrderField, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (errors[key]) {
      setErrors((e) => {
        const next = { ...e };
        delete next[key];
        return next;
      });
    }
  };

  const goForm = () => {
    if (cartLimitError(lines)) {
      notify(cartLimitError(lines) || '장바구니를 확인해 주세요.');
      return;
    }
    setErrors({});
    setFormError('');
    setView('form');
  };

  const submit = async () => {
    if (submitting) return;
    const checked = validateShopOrderForm(form);
    if (!checked.ok) {
      setErrors(checked.errors);
      setFormError('');
      return;
    }
    const limit = cartLimitError(orderLines);
    if (limit) {
      if (!direct) setView('cart');
      notify(limit);
      return;
    }
    setErrors({});
    setFormError('');
    setSubmitting(true);
    try {
      // 결제 방법(계좌이체)은 새 필드 없이 메모 끝에 표식으로 붙여 보낸다 — 서버 스키마 그대로
      const payment = payOn ? { method: payMethod, depositorName: depositor } : null;
      const res = await apiCreateShopOrder(shopOrderPayload(orderLines, checked.value, payment));
      const rec = shopOrderFromSubmitResponse(res);
      if (!rec) {
        throw new ApiClientError(0, 'bad_response', '접수 결과를 확인하지 못했어요. 잠시 후 내 주문에서 확인해 주세요.');
      }
      await saveShopOrder(rec);
      // 바로구매는 이번 한 품목만의 주문 — 기존 장바구니는 그대로 둔다
      if (!direct) clearShopCart();
      setLastOrder(rec);
      setLastPay(payment ? { method: payment.method, depositor: depositor.trim() || checked.value.customerName } : null);
      setForm((f) => ({ ...f, memo: '' }));
      setDepositor('');
      setView('done');
      notify(`주문/견적 요청을 접수했어요 · ${rec.orderNo}`);
    } catch (e) {
      const err = e as ApiClientError;
      if (err && err.fields && typeof err.fields === 'object') {
        const fe: Partial<Record<ShopOrderField, string>> = {};
        for (const key of Object.keys(err.fields)) {
          if ((SHOP_ORDER_FIELDS as string[]).includes(key)) {
            fe[key as ShopOrderField] = String(err.fields[key]);
          }
        }
        setErrors(fe);
      }
      setFormError(err && err.message ? err.message : '요청을 보내지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setSubmitting(false);
    }
  };

  const title = view === 'done' ? '접수 완료' : view === 'form' ? '주문 · 견적 요청' : '장바구니';
  const subtitle =
    view === 'done'
      ? '내 주문에 저장했어요'
      : view === 'form'
        ? direct
          ? '바로구매 · 연락처와 현장 정보를 남겨 주세요'
          : '연락처와 현장 정보를 남겨 주세요'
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
    <BottomSheet visible={visible} onClose={onClose} onDismiss={onDismiss} title={title} subtitle={subtitle} showClose footer={footer}>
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
                  <Text style={styles.itemUnit} numberOfLines={1}>
                    {product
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
                    {product ? (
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

            <View style={styles.sumBox}>
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>합계</Text>
                <Text style={styles.sumValue}>{wonText(subtotal)}</Text>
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
      ) : view === 'form' ? (
        <>
          <GhostButton
            label={direct ? '닫기' : '장바구니로 돌아가기'}
            icon={direct ? 'close' : 'chevron-back'}
            small
            onPress={() => {
              setErrors({});
              setFormError('');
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
            <View style={styles.sumDivider} />
            <View style={styles.sumRow}>
              <Text style={styles.sumLabel}>합계</Text>
              <Text style={styles.sumValue}>{wonText(subtotal)}</Text>
            </View>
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
          <Field
            label="현장 주소"
            value={form.siteAddress}
            onChangeText={(v) => setField('siteAddress', v)}
            placeholder="시공 현장 주소"
            error={errors.siteAddress}
            maxLength={SHOP_FORM_LIMITS.addressMax}
            autoCapitalize="words"
            textContentType="fullStreetAddress"
          />
          <Field
            label="요청 메모"
            value={form.memo}
            onChangeText={(v) => setField('memo', v)}
            placeholder="필요한 수량 · 색상 · 납기 등 참고하실 내용"
            error={errors.memo}
            maxLength={SHOP_FORM_LIMITS.memoMax}
            multiline
          />

          {formError ? (
            <View style={styles.errBox}>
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

                <View style={styles.sumBox}>
                  <View style={styles.sumRow}>
                    <Text style={styles.sumLabel}>합계</Text>
                    <Text style={styles.sumValue}>{wonText(lastOrder.subtotalKrw)}</Text>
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
    sumValue: { fontSize: 22, lineHeight: 28, fontWeight: '900', letterSpacing: -0.4, color: colors.ink },
    sumSub: { ...type.small, color: colors.ink3 },
    sumItem: { ...type.small, fontSize: 12.5, lineHeight: 17, color: colors.ink3 },
    sumDivider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line2, marginVertical: 5 },
    sumNote: { ...type.small, fontSize: 12, fontWeight: '700', color: colors.limeInk, marginTop: 2 },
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
