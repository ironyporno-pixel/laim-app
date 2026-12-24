import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { PressableScale } from './PressableScale';
import { roleIcon } from './ProcessIcon';
import { ROLE_FILTERS } from '@/data/seed';
import { ROLE_META } from '@/domain/format';
import type { RoleFilter } from '@/domain/types';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

interface Props {
  visible: boolean;
  onClose: () => void;
  value: RoleFilter;
  onSelect: (r: RoleFilter) => void;
}

/** 홈 '역할 ▾' 필터 시트 — 전체 / 반장·팀 / 기공 / 준기공 / 조공 / 인부 */
export function RoleFilterSheet({ visible, onClose, value, onSelect }: Props) {
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="역할로 찾기"
      subtitle="모집 역할을 골라 현장에 맞는 공고만 봐요">
      <View style={styles.list}>
        {ROLE_FILTERS.map((r) => {
          const on = value === r;
          const isAll = r === '전체';
          const meta = isAll ? null : ROLE_META[r];
          return (
            <PressableScale
              key={r}
              onPress={() => {
                onSelect(r);
                onClose();
              }}
              style={[styles.row, on && styles.rowOn]}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${isAll ? '전체' : meta?.label} 역할`}>
              <View style={[styles.iconBox, on && styles.iconBoxOn]}>
                <Ionicons
                  name={isAll ? 'people-circle-outline' : roleIcon(r)}
                  size={20}
                  color={on ? colors.onLime : colors.ink2}
                />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.titleRow}>
                  <Text style={[styles.title, on && { color: colors.limeInk }]}>{isAll ? '전체' : meta?.label}</Text>
                  {meta && meta.full !== meta.label ? <Text style={styles.full}>{meta.full}</Text> : null}
                </View>
                <Text style={styles.hint} numberOfLines={1}>
                  {isAll ? '모든 역할의 공고를 봐요' : meta?.hint}
                </Text>
              </View>
              {on ? <Ionicons name="checkmark-circle" size={22} color={colors.limeInk} /> : null}
            </PressableScale>
          );
        })}
      </View>
    </BottomSheet>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  list: {
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  rowOn: {
    backgroundColor: colors.limeDim,
    borderColor: colors.cardAccent,
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.surface3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBoxOn: {
    backgroundColor: colors.lime,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  title: {
    ...type.bodyBold,
    fontSize: 16,
    color: colors.ink,
  },
  full: {
    ...type.small,
    color: colors.ink3,
    fontWeight: '600',
  },
  hint: {
    ...type.sub,
    color: colors.ink3,
    marginTop: 2,
  },
}));
