import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { FilterChip, type IoniconName } from './Buttons';
import { SHOP_SORTS, shopSortOption, type ShopSortKey } from '@/domain/shopFeed';
import { colors, radius, type, useThemedStyles } from '@/theme/tokens';

/**
 * 자재 편집샵 정렬 선택 시트 (2027-01-02)
 *
 *  · 구인구직 정렬/필터 시트(JobsFilterSheet)와 같은 알약(FilterChip) 스타일 — 공용 BottomSheet 위에 다섯 알약.
 *  · 추천순 · 가까운 순 · 날짜 순 · 낮은 가격순 · 높은 가격순.
 *  · 「가까운 순」은 기기 위치가 있어야 고를 수 있다 — 부모(shop.tsx)가 위치·픽업 창고 좌표를 확인하고,
 *    안 되면 안내를 띄우고 이전 정렬을 그대로 둔다(이 시트는 고른 값을 onChange 로 넘기기만 한다).
 *  · 알약을 누르면 바로 반영하고 시트를 닫는다(적용 버튼 없음 — 정렬 하나라 바로).
 */

const SORT_ICONS: Record<ShopSortKey, IoniconName> = {
  recommended: 'sparkles-outline',
  near: 'navigate-outline',
  date: 'calendar-outline',
  price_asc: 'pricetag-outline',
  price_desc: 'pricetag-outline',
};

export function ShopSortSheet({
  visible,
  onClose,
  value,
  onChange,
}: {
  visible: boolean;
  onClose: () => void;
  value: ShopSortKey;
  onChange: (key: ShopSortKey) => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const current = shopSortOption(value);
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="정렬"
      subtitle="자재를 보여 줄 순서를 골라 주세요"
      showClose>
      <View style={styles.card} testID="shop-sort-sheet">
        <Text style={styles.groupTitle}>정렬 순서</Text>
        <View style={styles.chipWrap}>
          {SHOP_SORTS.map((s) => (
            <FilterChip
              key={s.key}
              label={s.label}
              icon={SORT_ICONS[s.key]}
              active={value === s.key}
              onPress={() => onChange(s.key)}
              testID={`shop-sort-${s.key}`}
            />
          ))}
        </View>
        <Text style={styles.hint} testID="shop-sort-hint">
          {current.label} — {current.desc}
        </Text>
      </View>
      <Text style={styles.note}>
        가까운 순은 기기 위치를 허용했을 때만 고를 수 있어요. 상품·업체 주소 좌표가 없는 동안에는 픽업 창고까지의
        거리만 보여 드려요.
      </Text>
    </BottomSheet>
  );
}

const makeStyles = () =>
  StyleSheet.create({
    card: {
      gap: 10,
      padding: 14,
      borderRadius: radius.xl,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    groupTitle: { ...type.chip, fontSize: 14, fontWeight: '800', color: colors.ink },
    chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    hint: { ...type.small, fontSize: 12.5, color: colors.ink3, fontWeight: '600' },
    note: { ...type.small, fontSize: 12, lineHeight: 17, color: colors.ink3, marginTop: 10 },
  });
