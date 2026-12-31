import React, { useCallback, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiClientError, apiGetMyCalendar, getStoredToken } from '@/api/client';
import { PrimaryButton } from '@/components/Buttons';
import { PressableScale } from '@/components/PressableScale';
import { MonthCalendar, ScheduleCard } from '@/components/ScheduleBits';
import { GlassBackButton, GlassCard } from '@/components/SiteBits';
import { SwipeBack } from '@/components/SwipeBack';
import { tabScrollPaddingBottom } from '@/domain/plusMenuLayout';
import {
  formatYmdWithWeekday,
  kstTodayMonth,
  scheduleDayCounts,
  schedulesOnDate,
  shiftMonthKey,
  type MyCalendarSchedule,
} from '@/domain/schedules';
import { kstTodayYmd } from '@/domain/sites';
import { GLASS } from '@/theme/spatial';

/**
 * 마이 → 내 달력 (/site/calendar · 현장 노트 2단계 · 2026-12-29)
 *
 *  · GET /api/my/calendar?month=YYYY-MM — 내가 속한 모든 현장의 일정을 날짜별로 묶어 받아 온다
 *  · 월간 달력(이전/다음 달 · 오늘 · 일정 있는 날 점) + 날짜를 누르면 그날 내 모든 현장 일정 리스트
 *  · 일정 카드에는 현장 이름 배지 · 탭하면 그 현장 상세의 「일정」 탭으로 이동
 *  · 빈 상태: "+ 현장 노트에서 현장을 만들고 일정을 추가해 보세요"
 */
export default function MyCalendarScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const todayYmd = kstTodayYmd();
  const [month, setMonth] = useState(kstTodayMonth());
  const [selectedYmd, setSelectedYmd] = useState(todayYmd);
  const [schedules, setSchedules] = useState<MyCalendarSchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [needLogin, setNeedLogin] = useState(false);

  const load = useCallback(async (m: string) => {
    const token = getStoredToken();
    if (!token) {
      setNeedLogin(true);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiGetMyCalendar(token, m);
      const list = Array.isArray(res.schedules)
        ? res.schedules
        : Object.values(res.days ?? {}).flat();
      setSchedules(list);
      setErrorText(null);
      setNeedLogin(false);
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        setNeedLogin(true);
      }
      setErrorText(err instanceof ApiClientError ? err.message : '내 달력을 불러오지 못했어요.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load(month);
    }, [load, month]),
  );

  const dayCounts = useMemo(() => scheduleDayCounts(schedules, month), [schedules, month]);
  const selectedDay = useMemo(() => {
    return schedulesOnDate(schedules, selectedYmd).sort((a, b) =>
      a.work_date < b.work_date ? -1 : a.work_date > b.work_date ? 1 : a.created_at - b.created_at,
    );
  }, [schedules, selectedYmd]);

  const moveMonth = (delta: number) => {
    const next = shiftMonthKey(month, delta);
    setMonth(next);
    if (!selectedYmd.startsWith(next)) setSelectedYmd(`${next}-01`);
  };

  const pickDate = (ymd: string) => {
    setSelectedYmd(ymd);
    if (ymd.slice(0, 7) !== month) setMonth(ymd.slice(0, 7));
  };

  const goBack = () => {
    try {
      router.back();
    } catch {
      router.replace('/(tabs)/my' as never);
    }
  };

  const openSiteSchedule = (s: MyCalendarSchedule) => {
    router.push({ pathname: '/site/[id]', params: { id: s.site_id, tab: 'schedule' } } as never);
  };

  return (
    <SwipeBack>
      <View style={styles.root}>
        <SafeAreaView edges={['top']} style={styles.safe}>
          <ScrollView
            contentContainerStyle={[styles.content, { paddingBottom: tabScrollPaddingBottom(insets.bottom) }]}
            showsVerticalScrollIndicator={false}>
            <View style={styles.bar}>
              <GlassBackButton onPress={goBack} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.title}>내 달력</Text>
                <Text style={styles.subTitle} numberOfLines={1}>
                  {schedules.length > 0 ? `이 달 일정 ${schedules.length}개 · 내 현장 전부` : '내 현장 일정을 날짜별로 모아 봐요'}
                </Text>
              </View>
            </View>

            {needLogin ? (
              <GlassCard style={styles.emptyCard}>
                <Ionicons name="lock-closed-outline" size={34} color={GLASS.lime} />
                <Text style={styles.emptyTitle}>로그인하면 내 달력을 쓸 수 있어요</Text>
                <Text style={styles.emptySub}>마이 탭에서 휴대폰 번호로 로그인한 뒤 다시 열어 주세요.</Text>
              </GlassCard>
            ) : (
              <>
                <MonthCalendar
                  month={month}
                  todayYmd={todayYmd}
                  selectedYmd={selectedYmd}
                  dayCounts={dayCounts}
                  onChangeMonth={moveMonth}
                  onSelectDate={pickDate}
                  testIDPrefix="mycal"
                />

                {errorText ? (
                  <GlassCard style={styles.errorCard}>
                    <Text style={styles.errorText}>{errorText}</Text>
                    <PressableScale onPress={() => void load(month)} haptic="light" style={styles.retryBtn}>
                      <Text style={styles.retryText}>다시 불러오기</Text>
                    </PressableScale>
                  </GlassCard>
                ) : null}

                <View style={styles.dayHead}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.dayTitle} numberOfLines={1}>
                      {formatYmdWithWeekday(selectedYmd)}
                    </Text>
                    <Text style={styles.daySub} numberOfLines={1}>
                      {loading
                        ? '불러오는 중…'
                        : selectedDay.length > 0
                          ? `일정 ${selectedDay.length}개`
                          : '이 날은 일정이 없어요'}
                    </Text>
                  </View>
                  {loading ? <ActivityIndicator size="small" color={GLASS.lime} /> : null}
                </View>

                {!loading && schedules.length === 0 && !errorText ? (
                  <GlassCard style={styles.emptyCard}>
                    <Ionicons name="calendar-outline" size={34} color={GLASS.lime} />
                    <Text style={styles.emptyTitle}>이 달에는 일정이 없어요</Text>
                    <Text style={styles.emptySub}>+ 현장 노트에서 현장을 만들고 일정을 추가해 보세요</Text>
                    <PrimaryButton
                      label="현장 노트 열기"
                      onPress={() => router.push('/site' as never)}
                      style={{ marginTop: 6, alignSelf: 'stretch' }}
                    />
                  </GlassCard>
                ) : null}

                {selectedDay.map((s) => (
                  <ScheduleCard
                    key={`${s.site_id}-${s.id}`}
                    schedule={s}
                    canEdit={false}
                    canToggle={false}
                    siteName={s.site_name}
                    onOpenSite={() => openSiteSchedule(s)}
                  />
                ))}

                {!loading && schedules.length > 0 && selectedDay.length === 0 ? (
                  <View style={styles.emptyInline}>
                    <Text style={styles.emptyInlineText}>
                      이 날에는 일정이 없어요. 달력에서 다른 날짜를 눌러 보세요.
                    </Text>
                  </View>
                ) : null}

                {schedules.length > 0 ? (
                  <Text style={styles.footNote}>
                    일정을 누르면 그 현장 상세의 일정 탭으로 이동해요. 상태 바꾸기·추가는 현장 상세에서 해요.
                  </Text>
                ) : null}
              </>
            )}
          </ScrollView>
        </SafeAreaView>
      </View>
    </SwipeBack>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: GLASS.bg },
  safe: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 8, width: '100%', maxWidth: 760, alignSelf: 'center' },

  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  title: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '900',
    letterSpacing: -0.5,
    color: GLASS.text,
  },
  subTitle: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: GLASS.text3,
    marginTop: 1,
  },

  dayHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  dayTitle: {
    fontSize: 18.5,
    lineHeight: 24,
    fontWeight: '900',
    letterSpacing: -0.3,
    color: GLASS.text,
  },
  daySub: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: GLASS.text3,
    marginTop: 1,
  },

  emptyCard: {
    alignItems: 'center',
    paddingVertical: 28,
    paddingHorizontal: 20,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: GLASS.text,
    marginTop: 4,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    color: GLASS.text3,
    textAlign: 'center',
  },
  emptyInline: {
    paddingVertical: 18,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)',
    borderStyle: 'dashed',
    alignItems: 'center',
    marginBottom: 8,
  },
  emptyInlineText: {
    fontSize: 14,
    fontWeight: '600',
    color: GLASS.text3,
    textAlign: 'center',
  },
  errorCard: {
    marginBottom: 12,
    gap: 10,
    alignItems: 'flex-start',
  },
  errorText: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '700',
    color: GLASS.danger,
  },
  retryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  retryText: {
    fontSize: 14,
    fontWeight: '800',
    color: GLASS.text,
  },
  footNote: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '600',
    color: GLASS.text4,
    textAlign: 'center',
    marginTop: 6,
    paddingHorizontal: 8,
  },
});
