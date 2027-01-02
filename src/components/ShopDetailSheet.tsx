import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { GhostButton, PrimaryButton } from './Buttons';
import { PressableScale } from './PressableScale';
import { ShopPhoto } from './ShopPhoto';
import { SHOP_MAX_QTY } from '@/domain/shopCart';
import { shopUnitShort, type ShopProduct } from '@/domain/shopCatalog';
import { wonText } from '@/domain/shopOrders';
import { colors, radius, type, useThemeVersion, useThemedStyles } from '@/theme/tokens';

export interface ShopDetailSheetProps {
  /** null 이면 닫힌다 — 닫히는 모션 동안에는 마지막 상품을 그대로 보여 준다 */
  product: ShopProduct | null;
  onClose: () => void;
  /** 담기 — 상품 상세의 수량 스테퍼 값을 그대로 넘긴다 */
  onAdd: (sku: string, qty: number) => void;
  /** 바로구매 — 스테퍼에 고른 수량 그대로, 이 상품 하나만 주문/견적 요청 폼을 연다 */
  onBuyNow: (sku: string, qty: number) => void;
}

/**
 * 자재 편집샵 상품 상세 바텀 시트 (2027-01-02 — 앱 안 네이티브 /shop)
 *
 *  · 큰 사진 · 브랜드/카테고리/SKU 칩 · 참고가(예시) 금액과 단위 · 입고 예상 · 설명 · 상세 스펙 표
 *  · 아래 고정 footer: 수량 스테퍼(− qty +) + 참고가 합계 → 「장바구니 담기」(보조 유리) + 「바로구매」(라임 주)
 *  · BottomSheet(공용) 를 그대로 쓴다 — 스킨(white-lime · black-lime · laser)에 맞춰 판·글씨가 바뀐다.
 */
export function ShopDetailSheet({ product, onClose, onAdd, onBuyNow }: ShopDetailSheetProps) {
  useThemeVersion();
  const styles = useThemedStyles(makeStyles);
  const [shown, setShown] = useState<ShopProduct | null>(product);
  const [qty, setQty] = useState(1);

  useEffect(() => {
    if (product) {
      setShown(product);
      setQty(1);
    }
  }, [product]);

  const visible = !!product;
  const p = shown;
  const unit = p ? shopUnitShort(p.unit) || p.unit : '';

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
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
                <Text style={styles.footSumLabel}>참고가(예시) · 수량 {qty}</Text>
                <Text style={styles.footSumValue}>{wonText(p.refPriceKrw * qty)}</Text>
              </View>
            </View>
            <View style={styles.footBtns}>
              <GhostButton
                label="장바구니 담기"
                icon="bag-add-outline"
                onPress={() => onAdd(p.sku, qty)}
                style={styles.cartBtn}
              />
              <PrimaryButton
                label="바로구매"
                icon="flash-outline"
                onPress={() => onBuyNow(p.sku, qty)}
                style={styles.buyBtn}
              />
            </View>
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
            </View>
          </View>

          <Text style={styles.name}>{p.name}</Text>
          {p.spec ? <Text style={styles.spec}>{p.spec}</Text> : null}

          <View style={styles.priceRow}>
            <Text style={styles.priceLabel}>참고가(예시)</Text>
            <Text style={styles.price}>{wonText(p.refPriceKrw)}</Text>
            {unit ? <Text style={styles.priceUnit}>/ {unit}</Text> : null}
          </View>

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
            모든 가격은 참고가(예시)예요. 실제 결제는 없고, 요청을 남기면 확정 견적을 안내드려요.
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
    priceLabel: { ...type.small, color: colors.ink3, fontWeight: '600' },
    price: { fontSize: 24, lineHeight: 31, fontWeight: '800', letterSpacing: -0.5, color: colors.ink },
    priceUnit: { ...type.sub, color: colors.ink3 },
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
      fontSize: 20,
      lineHeight: 26,
      fontWeight: '800',
      letterSpacing: -0.3,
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
