import React, { useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CircleIconButton, FilterChip, PrimaryButton } from '@/components/Buttons';
import { JobCard } from '@/components/JobCard';
import { LocationSheet } from '@/components/LocationSheet';
import { PressableScale } from '@/components/PressableScale';
import { processIcon } from '@/components/ProcessIcon';
import { RegisterFab } from '@/components/RegisterFab';
import { PROCESSES } from '@/data/seed';
import type { ProcessFilter } from '@/domain/types';
import { filteredJobItems, getDong, useApp } from '@/store/AppStore';
import { colors, radius, type } from '@/theme/tokens';

const PROCESS_FILTERS: ProcessFilter[] = ['전체', ...PROCESSES];

export default function HomeScreen() {
  const router = useRouter();
  const {
    state,
    setProcess,
    setUrgentOnly,
    setSortByDistance,
    setDateFilter,
    setQuery,
    toggleFavorite,
  } = useApp();
  const [locOpen, setLocOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  const dong = getDong(state);
  const items = useMemo(() => filteredJobItems(state), [state]);

  const hasFilter =
    state.process !== '전체' ||
    state.urgentOnly ||
    state.dateFilter !== '전체' ||
    state.sortByDistance ||
    state.query.trim().length > 0;

  const resetFilters = () => {
    setProcess('전체');
    setUrgentOnly(false);
    setDateFilter('전체');
    setSortByDistance(false);
    setQuery('');
  };

  return (
    <View style={styles.root}>
      <SafeAreaView edges={['top']} style={styles.safe}>
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled">
          {/* 상단 바 */}
          <View style={styles.topBar}>
            <View style={styles.brandRow}>
              <Text style={styles.brandKo}>라임</Text>
              <Text style={styles.brandEn}>LAIM</Text>
            </View>
            <CircleIconButton
              icon={searchOpen ? 'close' : 'search'}
              onPress={() => {
                setSearchOpen((v) => !v);
                if (searchOpen) setQuery('');
              }}
              accessibilityLabel={searchOpen ? '검색 닫기' : '검색'}
              variant="plain"
              size={42}
            />
          </View>

          {searchOpen ? (
            <View style={styles.searchRow}>
              <Ionicons name="search" size={18} color={colors.ink3} />
              <TextInput
                value={state.query}
                onChangeText={setQuery}
                placeholder="작업 · 공정 · 동네 검색"
                placeholderTextColor={colors.ink4}
                style={styles.searchInput}
                autoFocus
                returnKeyType="search"
              />
            </View>
          ) : null}

          {/* 동네 · 반경 · 날짜 */}
          <View style={styles.locRow}>
            <PressableScale
              onPress={() => setLocOpen(true)}
              style={styles.locBtn}
              accessibilityRole="button"
              accessibilityLabel={`${dong.name}, 동네 변경`}>
              <Text style={styles.locName}>{dong.name}</Text>
              <Ionicons name="chevron-down" size={20} color={colors.lime} />
            </PressableScale>
            <FilterChip label={`반경 ${state.radiusKm}km`} onPress={() => setLocOpen(true)} compact />
            <FilterChip label={`날짜 ${state.dateFilter}`} onPress={() => setLocOpen(true)} compact />
          </View>

          {/* 공정 아이콘 — 전체 · 목궁 · 전기 · 타일 · 도배 · 설비 · 철거 (한 줄 7칸) */}
          <View style={styles.procRow}>
            {PROCESS_FILTERS.map((p) => {
              const on = state.process === p;
              return (
                <PressableScale
                  key={p}
                  onPress={() => setProcess(p)}
                  style={[styles.procTile, on && styles.procTileOn]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${p} 공정`}>
                  <Ionicons name={processIcon(p)} size={22} color={on ? colors.onLime : colors.ink2} />
                  <Text
                    style={[styles.procLabel, on && { color: colors.onLime }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}>
                    {p}
                  </Text>
                </PressableScale>
              );
            })}
          </View>

          {/* 필터 */}
          <View style={styles.filterRow}>
            <FilterChip
              label="추천순"
              icon="sparkles-outline"
              active={!state.sortByDistance}
              onPress={() => setSortByDistance(false)}
              compact
            />
            <FilterChip
              label="가까운 순"
              icon="navigate-outline"
              active={state.sortByDistance}
              onPress={() => setSortByDistance(!state.sortByDistance)}
              compact
            />
            <FilterChip
              label="급구만"
              icon="alert-circle-outline"
              active={state.urgentOnly}
              onPress={() => setUrgentOnly(!state.urgentOnly)}
              compact
            />
          </View>

          {/* 섹션 헤드 */}
          <View style={styles.secHead}>
            <View style={{ flex: 1 }}>
              <Text style={styles.secTitle}>지금 진행 중인 작업</Text>
              <Text style={styles.secSub}>
                {dong.name} 반경 {state.radiusKm}km · {items.length}건
              </Text>
            </View>
            {hasFilter ? (
              <PressableScale onPress={resetFilters} hitSlop={8} accessibilityRole="button" accessibilityLabel="필터 초기화">
                <Text style={styles.reset}>필터 초기화</Text>
              </PressableScale>
            ) : null}
          </View>

          {/* 작업 카드 리스트 */}
          {items.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="search-outline" size={30} color={colors.ink4} />
              <Text style={styles.emptyTitle}>조건에 맞는 작업이 없어요</Text>
              <Text style={styles.emptyText}>반경을 넓히거나 필터를 바꿔서 다시 찾아보세요.</Text>
              <View style={styles.emptyBtns}>
                <PrimaryButton label="동네 · 반경 바꾸기" onPress={() => setLocOpen(true)} style={{ flexGrow: 1 }} />
                {hasFilter ? (
                  <PressableScale onPress={resetFilters} style={styles.emptyReset} accessibilityRole="button">
                    <Text style={styles.emptyResetText}>필터 초기화</Text>
                  </PressableScale>
                ) : null}
              </View>
            </View>
          ) : (
            <View style={styles.list}>
              {items.map((item) => (
                <JobCard
                  key={item.job.id}
                  item={item}
                  favorite={state.favorites.includes(item.job.id)}
                  applicationStatus={state.myApplications.find((a) => a.jobId === item.job.id)?.status}
                  onPress={() => router.push(`/job/${item.job.id}`)}
                  onToggleFavorite={() => toggleFavorite(item.job.id)}
                />
              ))}
              <Text style={styles.listFoot}>
                라임은 동네 반경 안의 현장과 기술자를 가장 빠르게 이어 드려요.
              </Text>
            </View>
          )}
        </ScrollView>
      </SafeAreaView>

      <RegisterFab />
      <LocationSheet visible={locOpen} onClose={() => setLocOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  safe: { flex: 1 },
  content: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 120,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    flex: 1,
  },
  brandKo: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '900',
    color: colors.lime,
    letterSpacing: -0.8,
  },
  brandEn: {
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: 0.5,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    marginBottom: 8,
  },
  searchInput: {
    flex: 1,
    ...type.body,
    color: colors.ink,
    paddingVertical: 10,
    fontSize: 15,
  },
  locRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
    marginBottom: 2,
  },
  locBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginRight: 2,
  },
  locName: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.5,
  },
  procRow: {
    flexDirection: 'row',
    gap: 5,
    marginTop: 14,
  },
  procTile: {
    flex: 1,
    minWidth: 0,
    height: 68,
    borderRadius: 15,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 1,
  },
  procTileOn: {
    backgroundColor: colors.lime,
    borderColor: colors.lime,
  },
  procLabel: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
    color: colors.ink2,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 14,
  },
  secHead: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 12,
    marginTop: 20,
    marginBottom: 12,
  },
  secTitle: {
    ...type.header,
    fontSize: 20,
  },
  secSub: {
    ...type.sub,
    marginTop: 3,
  },
  reset: {
    ...type.chip,
    fontSize: 13.5,
    color: colors.lime,
    paddingBottom: 2,
  },
  list: {
    gap: 10,
  },
  listFoot: {
    ...type.small,
    textAlign: 'center',
    color: colors.ink4,
    marginTop: 10,
    marginBottom: 6,
    paddingHorizontal: 12,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: 34,
    paddingHorizontal: 18,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.line2,
    backgroundColor: colors.bg2,
    gap: 6,
  },
  emptyTitle: {
    ...type.cardTitle,
    marginTop: 4,
  },
  emptyText: {
    ...type.sub,
    textAlign: 'center',
    marginBottom: 10,
  },
  emptyBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'stretch',
  },
  emptyReset: {
    minHeight: 52,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.line2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyResetText: {
    ...type.chip,
    fontSize: 14.5,
    color: colors.ink,
  },
});
