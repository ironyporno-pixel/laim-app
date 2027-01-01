import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { FilterChip, GhostButton, PrimaryButton, type IoniconName } from './Buttons';
import {
  DEFAULT_JOB_SORT,
  DEFAULT_SEEKER_SORT,
  JOB_DATE_OPTIONS,
  JOB_PAY_OPTIONS,
  ROLE_FILTER_OPTIONS,
  SEEKER_CAREER_OPTIONS,
  SEEKER_TAGS_OPTIONS,
  SEEKER_TEMP_OPTIONS,
  isDefaultJobFilters,
  isDefaultSeekerFilters,
  type JobDetailFilters,
  type JobSortMode,
  type SeekerDetailFilters,
  type SeekerSortMode,
} from '@/domain/jobFilters';
import type { PayType, RoleFilter } from '@/domain/types';
import { colors, radius, useThemedStyles } from '@/theme/tokens';

/**
 * 구인·구직 정렬 + 상세 필터 통합 유리 시트 (2027-01-01 대표님 "필터 안에 추천순 날짜순 다넣어도 되잖아").
 *
 *  · jobs.tsx 의 가로 정렬 칩 줄을 없애고, 제목 줄 오른쪽 `정렬/필터 ⌄` 유리 알약 버튼 하나로 연다.
 *  · 여기서 고른 값은 '초안(draft)'이다 — 부모(jobs.tsx)가 초안을 들고 있고, 이 시트는 값과 변경 콜백만 받는다.
 *    `적용하기 (N건)` 을 누르면 부모가 실제 목록에 반영하고 닫는다. 초기화는 초안을 기본값으로 되돌린다.
 *  · matchCount 는 부모가 초안 기준으로 실시간 계산해 넘긴다 (고를 때마다 건수 미리보기).
 *  · 시트 껍데기·색은 기존 LocationSheet(공용 BottomSheet)와 같은 테마 토큰을 쓴다 —
 *    black-lime · laser 는 어두운 유리, white-lime 은 밝은 유리로 스킨에 따라 바뀐다.
 */

interface BaseProps {
  visible: boolean;
  onClose: () => void;
  /** 초안을 기본값으로 되돌린다 (적용은 '적용하기'로) */
  onReset: () => void;
  /** 초안 그대로 목록에 반영하고 닫는다 */
  onApply: () => void;
  /** 초안에 맞는 지금 매칭 건수 (실시간 미리보기) */
  matchCount: number;
}

type Props = BaseProps &
  (
    | {
        board: 'jobs';
        sort: JobSortMode;
        filters: JobDetailFilters;
        onChangeSort: (sort: JobSortMode) => void;
        onChangeFilters: (filters: JobDetailFilters) => void;
      }
    | {
        board: 'seekers';
        sort: SeekerSortMode;
        filters: SeekerDetailFilters;
        onChangeSort: (sort: SeekerSortMode) => void;
        onChangeFilters: (filters: SeekerDetailFilters) => void;
      }
  );

const JOB_SORTS: { key: JobSortMode; icon: IoniconName }[] = [
  { key: '추천순', icon: 'sparkles-outline' },
  { key: '가까운 순', icon: 'navigate-outline' },
  { key: '날짜 순', icon: 'calendar-outline' },
];

const SEEKER_SORTS: { key: SeekerSortMode; icon: IoniconName }[] = [
  { key: '추천순', icon: 'sparkles-outline' },
  { key: '신뢰도 순', icon: 'speedometer-outline' },
  { key: '경력 순', icon: 'briefcase-outline' },
  { key: '날짜 순', icon: 'calendar-outline' },
];

export function JobsFilterSheet(props: Props) {
  return props.board === 'jobs' ? <JobsFilterBody {...props} /> : <SeekerFilterBody {...props} />;
}

/** 시트 안 한 묶음 — 유리 카드(위 광택 · 얇은 림) 안에 제목과 칩 줄 */
function Group({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.group}>
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(255,255,255,0.07)', 'rgba(255,255,255,0.015)', 'rgba(255,255,255,0)']}
        locations={[0, 0.45, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.groupHead}>
        <Text style={styles.groupTitle}>{title}</Text>
        {hint ? <Text style={styles.groupHint}>{hint}</Text> : null}
      </View>
      <View style={styles.chipRow}>{children}</View>
    </View>
  );
}

/** 하단 액션 — 왼쪽 초기화(기본값이면 비활성) · 오른쪽 적용하기 (N건) */
function SheetFooter({
  canReset,
  matchCount,
  onReset,
  onApply,
}: {
  canReset: boolean;
  matchCount: number;
  onReset: () => void;
  onApply: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.footerRow}>
      {/* PressableScale 의 누림 opacity(1)가 버튼 disabled opacity 를 덮으므로 바깥 View 에서 흐리게 */}
      <View style={!canReset && styles.footerDisabled}>
        <GhostButton label="초기화" onPress={onReset} disabled={!canReset} style={styles.resetBtn} />
      </View>
      <PrimaryButton label={`적용하기 (${matchCount}건)`} onPress={onApply} style={styles.applyBtn} />
    </View>
  );
}

function JobRoleChips({
  value,
  onSelect,
}: {
  value: RoleFilter;
  onSelect: (r: RoleFilter) => void;
}) {
  return (
    <>
      {ROLE_FILTER_OPTIONS.map((r) => (
        <FilterChip key={r} label={r} active={value === r} onPress={() => onSelect(r)} compact />
      ))}
    </>
  );
}

function JobsFilterBody({
  visible,
  onClose,
  sort,
  filters,
  onChangeSort,
  onChangeFilters,
  onReset,
  onApply,
  matchCount,
}: Extract<Props, { board: 'jobs' }>) {
  const set = (patch: Partial<JobDetailFilters>) => onChangeFilters({ ...filters, ...patch });
  const togglePay = (pt: PayType) => {
    const has = filters.payTypes.includes(pt);
    set({ payTypes: has ? filters.payTypes.filter((x) => x !== pt) : [...filters.payTypes, pt] });
  };
  const canReset = sort !== DEFAULT_JOB_SORT || !isDefaultJobFilters(filters);

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="구인 정렬 · 필터"
      subtitle="정렬을 고르고 조건을 더하면 적용 전에 맞는 공고 수를 바로 보여 드려요."
      footer={<SheetFooter canReset={canReset} matchCount={matchCount} onReset={onReset} onApply={onApply} />}>
      <Group title="정렬" hint="하나만 골라요">
        {JOB_SORTS.map((s) => (
          <FilterChip
            key={s.key}
            label={s.key}
            icon={s.icon}
            active={sort === s.key}
            onPress={() => onChangeSort(s.key)}
            compact
          />
        ))}
      </Group>
      <Group title="역할" hint="하나만 골라요">
        <JobRoleChips value={filters.role} onSelect={(r) => set({ role: r })} />
      </Group>
      <Group title="급여 형태" hint="여러 개 골라도 돼요">
        {JOB_PAY_OPTIONS.map((pt) => {
          const on = filters.payTypes.includes(pt);
          return (
            <FilterChip
              key={pt}
              label={pt}
              icon={on ? 'checkmark' : undefined}
              active={on}
              onPress={() => togglePay(pt)}
              compact
            />
          );
        })}
      </Group>
      <Group title="투입 날짜">
        {JOB_DATE_OPTIONS.map((d) => (
          <FilterChip
            key={d}
            label={d}
            active={filters.dateFilter === d}
            onPress={() => set({ dateFilter: d })}
            compact
          />
        ))}
      </Group>
      <Group title="급구">
        <FilterChip
          label="급구만"
          icon="alert-circle-outline"
          active={filters.urgentOnly}
          onPress={() => set({ urgentOnly: !filters.urgentOnly })}
          compact
        />
      </Group>
    </BottomSheet>
  );
}

function SeekerFilterBody({
  visible,
  onClose,
  sort,
  filters,
  onChangeSort,
  onChangeFilters,
  onReset,
  onApply,
  matchCount,
}: Extract<Props, { board: 'seekers' }>) {
  const set = (patch: Partial<SeekerDetailFilters>) => onChangeFilters({ ...filters, ...patch });
  const canReset = sort !== DEFAULT_SEEKER_SORT || !isDefaultSeekerFilters(filters);

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="구직 정렬 · 필터"
      subtitle="정렬을 고르고 조건을 더하면 적용 전에 맞는 작업자 수를 바로 보여 드려요."
      footer={<SheetFooter canReset={canReset} matchCount={matchCount} onReset={onReset} onApply={onApply} />}>
      <Group title="정렬" hint="하나만 골라요">
        {SEEKER_SORTS.map((s) => (
          <FilterChip
            key={s.key}
            label={s.key}
            icon={s.icon}
            active={sort === s.key}
            onPress={() => onChangeSort(s.key)}
            compact
          />
        ))}
      </Group>
      <Group title="역할" hint="하나만 골라요">
        <JobRoleChips value={filters.role} onSelect={(r) => set({ role: r })} />
      </Group>
      <Group title="경력">
        {SEEKER_CAREER_OPTIONS.map((o) => (
          <FilterChip
            key={o.label}
            label={o.label}
            active={filters.careerMin === o.min}
            onPress={() => set({ careerMin: o.min })}
            compact
          />
        ))}
      </Group>
      <Group title="신뢰도" hint="카드의 신뢰도 기준">
        {SEEKER_TEMP_OPTIONS.map((o) => (
          <FilterChip
            key={o.label}
            label={o.label}
            active={filters.minTemp === o.min}
            onPress={() => set({ minTemp: o.min })}
            compact
          />
        ))}
      </Group>
      <Group title="평판" hint="받은 추천 태그 수">
        {SEEKER_TAGS_OPTIONS.map((o) => (
          <FilterChip
            key={o.label}
            label={o.label}
            active={filters.minTags === o.min}
            onPress={() => set({ minTags: o.min })}
            compact
          />
        ))}
      </Group>
    </BottomSheet>
  );
}

/** 알약 버튼에 보여 줄 정렬 이름 — 필터가 걸렸으면 ' · N' 을 붙인다 (예: 추천순 · 2) */
export function filterPillLabel(sortName: string, filterCount: number): string {
  return filterCount > 0 ? `${sortName} · ${filterCount}` : sortName;
}

// 시트 안 칩은 공용 FilterChip 을 쓰므로 여기서는 묶음·하단 버튼만 스스로 그린다.
const makeStyles = () =>
  StyleSheet.create({
    group: {
      padding: 14,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.line2,
      gap: 10,
      overflow: 'hidden',
    },
    groupHead: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: 8,
    },
    groupTitle: {
      fontSize: 14.5,
      lineHeight: 20,
      fontWeight: '800',
      letterSpacing: -0.2,
      color: colors.ink,
    },
    groupHint: {
      fontSize: 11.5,
      lineHeight: 16,
      fontWeight: '500',
      color: colors.ink4,
    },
    chipRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6,
    },
    footerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    resetBtn: {
      minHeight: 52,
      paddingHorizontal: 18,
      flexGrow: 0,
    },
    /** 기본값(바꾼 것 없음)일 때 초기화를 흐리게 — 눌리지 않는 게 보이게 */
    footerDisabled: {
      opacity: 0.42,
    },
    applyBtn: {
      flex: 1,
      minHeight: 52,
    },
  });
