import React, { useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Switch, Text, View } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { FilterChip, PrimaryButton } from './Buttons';
import { PressableScale } from './PressableScale';
import { DONG_LIST } from '@/data/seed';
import { formatNumber, haversineKm } from '@/domain/format';
import type { SeekerPost } from '@/domain/types';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

/** 급구 반경 선택지 (km) */
export const URGENT_RADII = [5, 10, 20, 30] as const;
/** 급구 1건 이용료 (원) */
export const URGENT_FEE = 4900;

const PAY_METHODS = ['신용·체크카드', '카카오페이', '토스페이'] as const;
export type UrgentPayMethod = (typeof PAY_METHODS)[number];

interface Props {
  visible: boolean;
  onClose: () => void;
  /** 급구로 올릴 공고의 동네 이름 — 반경 계산 기준 */
  dongName: string;
  /** 구직글 목록 — 반경 안에 몇 명이 있는지 미리 보여 준다 */
  seekers: SeekerPost[];
  radiusKm: number;
  onChangeRadius: (km: number) => void;
  /** 지역 보호: 반경을 알림에만 쓰고 정확한 위치는 노출하지 않는다 */
  protectArea: boolean;
  onChangeProtectArea: (on: boolean) => void;
  onPay: (method: UrgentPayMethod) => void;
}

/** 급구로 올리기 안내 — 반경 안의 '가능' 기술자에게 알림 · 유료 결제 */
export function UrgentSheet({
  visible,
  onClose,
  dongName,
  seekers,
  radiusKm,
  onChangeRadius,
  protectArea,
  onChangeProtectArea,
  onPay,
}: Props) {
  const [step, setStep] = useState<'guide' | 'pay'>('guide');
  const [method, setMethod] = useState<UrgentPayMethod>('신용·체크카드');

  const center = DONG_LIST.find((d) => d.name === dongName) ?? DONG_LIST[0];
  const nearCount = useMemo(() => {
    return seekers.filter((p) => {
      const d = DONG_LIST.find((x) => x.name === p.dong);
      if (!d) return true;
      return haversineKm(center.lat, center.lng, d.lat, d.lng) <= radiusKm;
    }).length;
  }, [seekers, center, radiusKm, dongName]);

  const close = () => {
    setStep('guide');
    onClose();
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={close}
      title={step === 'guide' ? '급구로 올리기' : '결제'}
      subtitle={step === 'guide' ? '반경 안의 기술자에게 바로 알림이 가요' : `${formatNumber(URGENT_FEE)}원`}
      footer={
        step === 'guide' ? (
          <PrimaryButton
            label={`${formatNumber(URGENT_FEE)}원 결제하고 급구로 올리기`}
            icon="flash"
            onPress={() => setStep('pay')}
          />
        ) : (
          <PrimaryButton
            label={`${formatNumber(URGENT_FEE)}원 결제하기`}
            icon="card-outline"
            onPress={() => {
              setStep('guide');
              onPay(method);
            }}
          />
        )
      }>
      {step === 'guide' ? (
        <>
          <View style={styles.guideBox}>
            <View style={styles.guideRow}>
              <Ionicons name="notifications-outline" size={18} color={colors.limeInk} />
              <Text style={styles.guideText}>
                {dongName} 기준 {radiusKm}km 안에서 ‘일 가능’으로 해 둔 기술자에게 바로 알림이 가요.
              </Text>
            </View>
            <View style={styles.guideRow}>
              <Ionicons name="shield-checkmark-outline" size={18} color={colors.limeInk} />
              <Text style={styles.guideText}>
                지역 보호를 켜면 반경은 알림에만 쓰고, 정확한 현장 위치는 보여 주지 않아요.
              </Text>
            </View>
            <View style={styles.guideRow}>
              <Ionicons name="flame-outline" size={18} color={colors.limeInk} />
              <Text style={styles.guideText}>급구 배지가 붙고 홈 피드 맨 위에 먼저 보여요.</Text>
            </View>
          </View>

          <Text style={styles.label}>알림 반경</Text>
          <View style={styles.chipRow}>
            {URGENT_RADII.map((km) => (
              <FilterChip key={km} label={`${km}km`} active={radiusKm === km} onPress={() => onChangeRadius(km)} compact />
            ))}
          </View>
          <Text style={styles.near}>지금 이 반경에 구직글을 올린 기술자 · {nearCount}명</Text>

          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.switchLabel}>지역 보호</Text>
              <Text style={styles.switchSub}>동네와 반경만 보여 주고 상세 주소는 채팅에서 알려요.</Text>
            </View>
            <Switch
              value={protectArea}
              onValueChange={onChangeProtectArea}
              trackColor={{ false: colors.surface3, true: colors.lime }}
              thumbColor={protectArea ? colors.onLime : colors.ink2}
              ios_backgroundColor={colors.surface3}
            />
          </View>

          <View style={styles.feeRow}>
            <Text style={styles.feeLabel}>급구 1건 이용료</Text>
            <Text style={styles.feeValue}>{formatNumber(URGENT_FEE)}원</Text>
          </View>
          <Text style={styles.finePrint}>결제 후 바로 알림이 가요. 급구는 한 번 결제하면 24시간 동안 유지돼요.</Text>
        </>
      ) : (
        <>
          <View style={styles.feeRow}>
            <Text style={styles.feeLabel}>결제 금액</Text>
            <Text style={styles.feeValue}>{formatNumber(URGENT_FEE)}원</Text>
          </View>
          <Text style={styles.label}>결제 수단</Text>
          <View style={{ gap: 8 }}>
            {PAY_METHODS.map((m) => (
              <PressableScale
                key={m}
                onPress={() => setMethod(m)}
                style={[styles.payRow, method === m && styles.payRowOn]}
                accessibilityRole="button"
                accessibilityState={{ selected: method === m }}>
                <Text style={[styles.payText, method === m && styles.payTextOn]}>{m}</Text>
                {method === m ? <Ionicons name="checkmark-circle" size={20} color={colors.limeInk} /> : null}
              </PressableScale>
            ))}
          </View>
          <Text style={styles.finePrint}>결제는 토스페이먼츠 PG로 연결될 예정이라, 지금은 시험 결제로 처리돼요.</Text>
        </>
      )}
    </BottomSheet>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  guideBox: {
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    padding: 14,
    gap: 10,
  },
  guideRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  guideText: { ...type.sub, color: colors.ink2, flex: 1, lineHeight: 20 },
  label: { ...type.small, color: colors.ink3, fontWeight: '700', marginTop: 16 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  near: { ...type.small, color: colors.ink2, marginTop: 8, fontWeight: '600' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 16,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  switchLabel: { ...type.body, color: colors.ink, fontWeight: '700' },
  switchSub: { ...type.small, color: colors.ink3, marginTop: 2 },
  feeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 16,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  feeLabel: { ...type.body, color: colors.ink2, fontWeight: '600' },
  feeValue: { ...type.cardTitle, color: colors.limeInk },
  finePrint: { ...type.small, color: colors.ink3, marginTop: 8, lineHeight: 18 },
  payRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 52,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  payRowOn: { borderColor: colors.cardAccent },
  payText: { ...type.body, color: colors.ink, fontWeight: '600' },
  payTextOn: { color: colors.limeInk, fontWeight: '800' },
}));
