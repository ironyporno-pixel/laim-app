import React, { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { FilterChip, PrimaryButton } from './Buttons';
import { PressableScale } from './PressableScale';
import { ProcessGrid } from './ProcessGrid';
import { PROCESSES } from '@/data/seed';
import type { AlertRule, AlertScope, Process, ProcessFilter } from '@/domain/types';
import { useApp } from '@/store/AppStore';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

const RADII = [5, 10, 20, 30] as const;
const DAYS: { label: string; days: number }[] = [
  { label: '아무때나', days: 0 },
  { label: '오늘', days: 0 },
  { label: '3일 안', days: 3 },
  { label: '7일 안', days: 7 },
];

/** 종 모양을 누르면 뜨는 '알림 받기' 기준 창 — 키워드 · 공정 · 반경 · 날짜 */
export function AlertSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { state, addAlert, removeAlert, toggleAlert } = useApp();
  const [scope, setScope] = useState<AlertScope>('jobs');
  const [keyword, setKeyword] = useState('');
  const [process, setProcess] = useState<ProcessFilter>('전체');
  const [radiusKm, setRadiusKm] = useState<number>(20);
  const [withinDays, setWithinDays] = useState<number>(3);

  const canSave = keyword.trim().length > 0 || process !== '전체';

  const save = () => {
    if (!canSave) return;
    addAlert({ scope, keyword, process, radiusKm: scope === 'jobs' ? radiusKm : 0, withinDays: scope === 'jobs' ? withinDays : 0 });
    setKeyword('');
    setProcess('전체');
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      scrollable
      title="알림 받기"
      subtitle="기준에 맞는 글이 새로 올라오면 알려 드려요"
      footer={<PrimaryButton label="알림 기준 저장" icon="notifications-outline" onPress={save} disabled={!canSave} />}>
      {state.alerts.length ? (
        <>
          <Text style={styles.label}>저장한 알림 기준</Text>
          {state.alerts.map((a) => (
            <View key={a.id} style={styles.ruleRow}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.ruleTitle} numberOfLines={1}>
                  {a.keyword ? `‘${a.keyword}’` : '키워드 없음'}
                </Text>
                <Text style={styles.ruleSub} numberOfLines={1}>
                  {ruleSummary(a)}
                </Text>
              </View>
              <Switch
                value={a.enabled}
                onValueChange={() => toggleAlert(a.id)}
                trackColor={{ false: colors.surface3, true: colors.lime }}
                thumbColor={a.enabled ? colors.onLime : colors.ink2}
                ios_backgroundColor={colors.surface3}
              />
              <PressableScale
                onPress={() => removeAlert(a.id)}
                style={styles.remove}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="알림 기준 삭제">
                <Ionicons name="close" size={18} color={colors.ink3} />
              </PressableScale>
            </View>
          ))}
        </>
      ) : null}

      <Text style={styles.label}>어디에 올라오는 글</Text>
      <View style={styles.chipRow}>
        <FilterChip label="구인글" active={scope === 'jobs'} onPress={() => setScope('jobs')} compact />
        <FilterChip label="커뮤니티" active={scope === 'community'} onPress={() => setScope('community')} compact />
      </View>

      <Text style={styles.label}>키워드</Text>
      <TextInput
        value={keyword}
        onChangeText={setKeyword}
        style={styles.input}
        placeholder="예) 목공, 장판, 잠실"
        placeholderTextColor={colors.ink4}
        maxLength={20}
        accessibilityLabel="키워드"
      />

      <Text style={styles.label}>공정</Text>
      <ProcessGrid
        selected={process === '전체' ? [] : [process]}
        includeAll
        onToggle={(p) => setProcess(p as ProcessFilter)}
        height={62}
      />

      {scope === 'jobs' ? (
        <>
          <Text style={styles.label}>반경</Text>
          <View style={styles.chipRow}>
            {RADII.map((km) => (
              <FilterChip key={km} label={`${km}km`} active={radiusKm === km} onPress={() => setRadiusKm(km)} compact />
            ))}
          </View>
          <Text style={styles.label}>시작일</Text>
          <View style={styles.chipRow}>
            {DAYS.map((d, i) => (
              <FilterChip
                key={d.label}
                label={d.label}
                active={withinDays === d.days && (d.label !== '아무때나' || i === 0 ? true : true)}
                onPress={() => setWithinDays(d.days)}
                compact
              />
            ))}
          </View>
        </>
      ) : null}
      <Text style={styles.fine}>기준은 여러 개 저장할 수 있어요. 켜 둔 기준에 맞는 글이 올라오면 알림이 와요.</Text>
    </BottomSheet>
  );
}

function ruleSummary(a: AlertRule): string {
  const parts: string[] = [a.scope === 'jobs' ? '구인글' : '커뮤니티'];
  if (a.process !== '전체') parts.push(a.process);
  if (a.scope === 'jobs') {
    if (a.radiusKm) parts.push(`${a.radiusKm}km`);
    if (a.withinDays) parts.push(`${a.withinDays}일 안`);
  }
  return parts.join(' · ');
}

const styles = themedStyles(() => StyleSheet.create({
  label: { ...type.small, color: colors.ink3, fontWeight: '700', marginTop: 14 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  input: {
    marginTop: 8,
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    ...type.body,
    color: colors.ink,
  },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    marginTop: 8,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  ruleTitle: { ...type.body, fontWeight: '700', color: colors.ink },
  ruleSub: { ...type.small, color: colors.ink3, marginTop: 2 },
  remove: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  fine: { ...type.small, color: colors.ink3, marginTop: 14, lineHeight: 18 },
}));
