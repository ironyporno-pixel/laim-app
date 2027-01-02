import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { GhostButton, PrimaryButton } from './Buttons';
import { PressableScale } from './PressableScale';
import { ShopPhoto } from './ShopPhoto';
import { SHOP_MAX_QTY } from '@/domain/shopCart';
import {
  shopDefaultOptions,
  shopOptionDelta,
  shopUnitPrice,
  shopUnitShort,
  type ShopProduct,
} from '@/domain/shopCatalog';
import { wonText } from '@/domain/shopOrders';
import { colors, radius, type, useThemeVersion, useThemedStyles } from '@/theme/tokens';

export interface ShopDetailSheetProps {
  /** null 이면 닫힌다 — 닫히는 모션 동안에는 마지막 상품을 그대로 보여 준다 */
  product: ShopProduct | null;
  onClose: () => void;
  /** 담기 — 상품 상세의 수량 스테퍼 값 + 고른 옵션 { 그룹id: 선택지id } 을 그대로 넘긴다 */
  onAdd: (sku: string, qty: number, options?: Record<string, string>) => void;
  /** 바로구매 — 스테퍼에 고른 수량·옵션 그대로, 이 상품 하나만 주문/견적 요청 폼을 연다 */
  onBuyNow: (sku: string, qty: number, options?: Record<string, string>) => void;
  /**
   * iOS 상세 시트 Modal 이 완전히 내려간 뒤 한 번 불린다 (BottomSheet onDismiss 를 그대로 전달).
   * 바로구매처럼 상세를 닫고 바로 다음 시트(ShopCartSheet)를 여는 쪽이 이 시점에 연다 — 겹쳐 열면 iOS 가 무시한다.
   */
  onDismiss?: () => void;
}

/**
 * 자재 편집샵 상품 상세 바텀 시트 (2027-01-02 — 앱 안 네이티브 /shop)
 *
 *  · 큰 사진 · 브랜드/카테고리/SKU 칩 · 금액과 단위 · 입고 예상 · 옵션 선택(텍스트 칩) · 설명 · 상세 스펙 표
 *  · 옵션(2027-01-02): 그룹마다 첫 선택지가 기본값이라 고르지 않아도 주문된다. 고른 옵션의 추가금이 그 자리에서
 *    단가·합계에 반영된다. 칩은 아이콘 없이 글자만 — 선택된 칩에만 라임 표시가 드러난다.
 *  · 금액은 '12,000원' (자릿수 콤마 + 원) · 금액 앞 단서 문구는 화면에 쓰지 않는다(2027-01-02 대표님 지시).
 *  · 아래 고정 footer: 수량 스테퍼(− qty +) + 합계 → 「장바구니 담기」(보조 유리) + 「바로구매」(라임 주)
 *  · BottomSheet(공용) 를 그대로 쓴다 — 스킨(white-lime · black-lime · laser)에 맞춰 판·글씨가 바뀐다.
 */
export function ShopDetailSheet({ product, onClose, onAdd, onBuyNow, onDismiss }: ShopDetailSheetProps) {
  useThemeVersion();
  const styles = useThemedStyles(makeStyles);
  const [shown, setShown] = useState<ShopProduct | null>(product);
  const [qty, setQty] = useState(1);
  /** 고른 옵션 { 그룹id: 선택지id } — 상품을 열면 기본 옵션(각 그룹 첫 선택지)으로 시작 */
  const [selected, setSelected] = useState<Record<string, string>>({});

  useEffect(() => {
    if (product) {
      setShown(product);
      setQty(1);
      setSelected(shopDefaultOptions(product));
    }
  }, [product]);

  const visible = !!product;
  const p = shown;
  const unit = p ? shopUnitShort(p.unit) || p.unit : '';
  const optionGroups = p?.options ?? [];
  const optionDelta = p ? shopOptionDelta(p, selected) : 0;
  const unitPrice = p ? shopUnitPrice(p, selected) : 0;
  const lineTotal = unitPrice * qty;

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      onDismiss={onDismiss}
      showClose
      footer={
        p ? (
          <View style={styles.foot}>
            <View style={styles.footTop}>
              <View style={styles.stepper}>
                <PressableScale
                  onPress={() => setQty((q) => Math.max(1, q - 1))}
                  disabled={qty <= 1}
                  haptic="light"
                  pressedScale={0.9}
                  style={styles.stepBtn}
                  accessibilityRole="button"
                  accessibilityLabel="수량 줄이기">
                  <Ionicons name="remove" size={18} color={qty <= 1 ? colors.ink4 : colors.ink} />
                </PressableScale>
                <Text style={styles.stepQty} accessibilityLabel={`수량 ${qty}`}>
                  {qty}
                </Text>
                <PressableScale
                  onPress={() => setQty((q) => Math.min(SHOP_MAX_QTY, q + 1))}
                  disabled={qty >= SHOP_MAX_QTY}
                  haptic="light"
                  pressedScale={0.9}
                  style={styles.stepBtn}
                  accessibilityRole="button"
                  accessibilityLabel="수량 늘리기">
                  <Ionicons name="add" size={18} color={qty >= SHOP_MAX_QTY ? colors.ink4 : colors.ink} />
                </PressableScale>
              </View>
              <View style={styles.footSum}>
                <Text style={styles.footSumLabel}>수량 {qty} · 합계</Text>
                <Text style={styles.footSumValue}>{wonText(lineTotal)}</Text>
              </View>
            </View>
            {p.isSoldOut ? (
              // 품절 — 담기·바로구매 비활성 (2027-01-02 · 0043)
              <View style={styles.footBtns}>
                <PrimaryButton label="품절된 상품이에요" disabled onPress={() => {}} style={styles.buyBtn} />
              </View>
            ) : (
              <View style={styles.footBtns}>
                <GhostButton
                  label="장바구니 담기"
                  onPress={() => onAdd(p.sku, qty, optionDelta > 0 || optionGroups.length > 0 ? selected : undefined)}
                  style={styles.cartBtn}
                />
                <PrimaryButton
                  label="바로구매"
                  onPress={() => onBuyNow(p.sku, qty, optionDelta > 0 || optionGroups.length > 0 ? selected : undefined)}
                  style={styles.buyBtn}
                />
              </View>
            )}
          </View>
        ) : null
      }>
      {p ? (
        <View style={styles.body}>
          <ShopPhoto path={p.image} style={styles.hero} recyclingKey={`shop-detail-${p.sku}`} />

          <View style={styles.brandRow}>
            <Text style={styles.brand} numberOfLines={1}>
              {p.brand}
            </Text>
            <View style={styles.chips}>
              <View style={styles.chip}>
                <Text style={styles.chipText}>{p.categoryLabel}</Text>
              </View>
              <View style={styles.chip}>
                <Text style={styles.chipText}>{p.sku}</Text>
              </View>
              {p.isSoldOut ? (
                <View style={styles.chipSoldOut} testID="shop-detail-soldout">
                  <Text style={styles.chipSoldOutText}>품절</Text>
                </View>
              ) : null}
            </View>
          </View>

          <Text style={styles.name}>{p.name}</Text>
          {p.spec ? <Text style={styles.spec}>{p.spec}</Text> : null}

          <View style={styles.priceRow}>
            <Text style={styles.price}>{wonText(unitPrice)}</Text>
            {unit ? <Text style={styles.priceUnit}>/ {unit}</Text> : null}
          </View>
          {optionDelta > 0 ? (
            <Text style={styles.priceBreak}>
              {wonText(p.refPriceKrw)} + 옵션 {wonText(optionDelta)}
            </Text>
          ) : null}
          {p.isSoldOut ? (
            <Text style={styles.soldOutNote}>지금은 품절이에요. 다시 입고되면 주문할 수 있어요.</Text>
          ) : null}

          {optionGroups.length > 0 ? (
            <View style={styles.optBox}>
              {optionGroups.map((g) => (
                <View key={g.id} style={styles.optGroup}>
                  <Text style={styles.optLabel}>{g.label}</Text>
                  <View style={styles.optChips}>
                    {g.choices.map((c) => {
                      const on = (selected[g.id] ?? g.choices[0].id) === c.id;
                      return (
                        <PressableScale
                          key={`${g.id}-${c.id}`}
                          onPress={() => setSelected((cur) => ({ ...cur, [g.id]: c.id }))}
                          haptic="selection"
                          pressedScale={0.96}
                          style={[styles.optChip, on && styles.optChipOn]}
                          accessibilityRole="button"
                          accessibilityState={{ selected: on }}
                          accessibilityLabel={`${g.label} ${c.label}${c.priceDeltaKrw > 0 ? ` 추가금 ${wonText(c.priceDeltaKrw)}` : ''}${on ? ' 선택됨' : ''}`}>
                          <Text style={[styles.optChipText, on && styles.optChipTextOn]}>
                            {on ? '✓ ' : ''}
                            {c.label}
                            {c.priceDeltaKrw > 0 ? ` +${wonText(c.priceDeltaKrw)}` : ''}
                          </Text>
                        </PressableScale>
                      );
                    })}
                  </View>
                </View>
              ))}
            </View>
          ) : null}

          {p.leadTime ? (
            <View style={styles.leadRow}>
              <Ionicons name="time-outline" size={15} color={colors.limeInk} />
              <Text style={styles.leadText}>입고 예상 {p.leadTime}</Text>
            </View>
          ) : null}

          {p.description ? <Text style={styles.desc}>{p.description}</Text> : null}

          {p.details.length > 0 ? (
            <View style={styles.table}>
              {p.details.map((d, i) => (
                <View key={`${d.label}-${i}`} style={[styles.row, i < p.details.length - 1 && styles.rowLine]}>
                  <Text style={styles.rowLabel}>{d.label}</Text>
                  <Text style={styles.rowValue}>{d.value}</Text>
                </View>
              ))}
            </View>
          ) : null}

          <Text style={styles.notice}>
            요청을 남기면 확인 후 확정 견적과 입금·배송 방법을 안내드려요.
          </Text>
        </View>
      ) : null}
    </BottomSheet>
  );
}

const makeStyles = () =>
  StyleSheet.create({
    body: { gap: 10, paddingBottom: 4 },
    hero: {
      width: '100%',
      aspectRatio: 4 / 3,
      borderRadius: radius.lg,
      backgroundColor: colors.surface2,
    },
    brandRow: {
      marginTop: 4,
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
    },
    brand: {
      ...type.badge,
      fontSize: 12.5,
      letterSpacing: 0.4,
      color: colors.limeInk,
      fontWeight: '800',
    },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    chip: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    chipText: {
      ...type.badge,
      fontSize: 11.5,
      fontWeight: '600',
      color: colors.ink3,
    },
    chipSoldOut: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radius.pill,
      backgroundColor: colors.ink,
    },
    chipSoldOutText: { ...type.badge, fontSize: 11.5, fontWeight: '800', color: colors.bg },
    soldOutNote: { ...type.small, fontSize: 13, fontWeight: '700', color: colors.danger, marginTop: -2 },
    name: {
      ...type.header,
      fontSize: 21,
      lineHeight: 28,
      fontWeight: '800',
      letterSpacing: -0.4,
      color: colors.ink,
    },
    spec: { ...type.sub, fontSize: 13.5, lineHeight: 19, color: colors.ink3 },
    priceRow: {
      marginTop: 2,
      flexDirection: 'row',
      alignItems: 'baseline',
      flexWrap: 'wrap',
      gap: 6,
    },
    price: { fontSize: 28, lineHeight: 35, fontWeight: '900', letterSpacing: -0.6, color: colors.ink },
    priceUnit: { ...type.sub, color: colors.ink3, fontWeight: '600' },
    priceBreak: { ...type.small, fontSize: 12.5, color: colors.ink3, fontWeight: '600', marginTop: -4 },

    /* 옵션 선택 — 아이콘 없이 글자 칩 · 선택된 칩에만 라임 표시 */
    optBox: { gap: 12, marginTop: 4, marginBottom: 2 },
    optGroup: { gap: 7 },
    optLabel: { ...type.chip, fontSize: 14, fontWeight: '800', color: colors.ink },
    optChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    optChip: {
      minHeight: 42,
      justifyContent: 'center',
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.line2,
    },
    optChipOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    optChipText: { fontSize: 14, lineHeight: 19, fontWeight: '700', color: colors.ink2 },
    optChipTextOn: { color: colors.onLime, fontWeight: '800' },
    leadRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    leadText: { ...type.sub, fontSize: 13.5, color: colors.ink2, fontWeight: '600' },
    desc: { ...type.body, fontSize: 14.5, lineHeight: 22, color: colors.ink2 },
    table: {
      marginTop: 2,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      paddingHorizontal: 14,
    },
    row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 10 },
    rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line2 },
    rowLabel: { ...type.sub, fontSize: 13, lineHeight: 19, color: colors.ink3, width: 78 },
    rowValue: { ...type.sub, flex: 1, fontSize: 13.5, lineHeight: 19, color: colors.ink, fontWeight: '600' },
    notice: { ...type.small, color: colors.ink3, lineHeight: 17, marginTop: 2 },
    foot: { gap: 10 },
    footTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    footSum: { flex: 1, minWidth: 0, alignItems: 'flex-end' },
    footSumLabel: { ...type.small, fontSize: 12, color: colors.ink3, fontWeight: '600' },
    footSumValue: {
      fontSize: 24,
      lineHeight: 30,
      fontWeight: '900',
      letterSpacing: -0.4,
      color: colors.ink,
    },
    footBtns: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
    cartBtn: { flex: 1 },
    buyBtn: { flex: 1 },
    stepper: {
      height: 52,
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: radius.pill,
      backgroundColor: colors.surface2,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      paddingHorizontal: 2,
    },
    stepBtn: { width: 42, height: 46, alignItems: 'center', justifyContent: 'center' },
    stepQty: {
      minWidth: 30,
      textAlign: 'center',
      fontSize: 16.5,
      lineHeight: 22,
      fontWeight: '800',
      color: colors.ink,
    },
  });
