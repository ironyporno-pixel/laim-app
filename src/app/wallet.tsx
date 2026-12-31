import React, { useCallback, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiClientError, apiGetMyWallet, apiSetWalletEntryPaid, getStoredToken } from '@/api/client';
import { PrimaryButton } from '@/components/Buttons';
import { LedgerRow } from '@/components/MoneyBits';
import { PressableScale } from '@/components/PressableScale';
import { GlassBackButton, GlassCard, SiteSectionTitle } from '@/components/SiteBits';
import { SwipeBack } from '@/components/SwipeBack';
import { tabScrollPaddingBottom } from '@/domain/plusMenuLayout';
import { formatYmdWithWeekday, kstTodayMonth, monthTitle, shiftMonthKey } from '@/domain/schedules';
import {
  formatWon,
  formatWonShort,
  groupWalletEntriesByDate,
  walletSummaryTiles,
  type WalletResponse,
  type WalletSiteRollup,
} from '@/domain/siteMoney';
import { siteRoleLabel } from '@/domain/sites';
import { useApp } from '@/store/AppStore';
import { GLASS } from '@/theme/spatial';

/**
 * 마이 → 내 지갑 (/wallet · 현장 노트 3단계 · 2026-12-29)
 *
 *  · GET /api/my/wallet?month=YYYY-MM — 행위(현장에서 나는 역할)에 따라 내역이 다르게 붙는다
 *      · 관리자 현장: 받을 돈(견적) · 받은 돈(발주자 입금) · 나갈 돈(자재 + 인건비 + 기타)
 *      · 작업자 현장: 내 일당 · 정산 내역만 (입금 완료/대기 토글)
 *      · 발주자 현장: 낼 돈 · 입금한 내역
 *  · 월별 합계 카드 네 칸(받을 돈 / 나갈 돈 / 내 일당 / 낼 돈 — 실제 데이터가 있는 항목만 강조)
 *  · 현장별 카드(누르면 그 현장으로) · 날짜별 내역 리스트
 *  · 빈 상태: "현장에 견적·자재·일당을 기록하면 여기에 자동으로 모여요"
 */
export default function WalletScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { notify } = useApp();
  const [month, setMonth] = useState(kstTodayMonth());
  const [wallet, setWallet] = useState<WalletResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [needLogin, setNeedLogin] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (m: string) => {
    const token = getStoredToken();
    if (!token) {
      setNeedLogin(true);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiGetMyWallet(token, m);
      setWallet(res);
      setErrorText(null);
      setNeedLogin(false);
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        setNeedLogin(true);
      }
      setErrorText(err instanceof ApiClientError ? err.message : '내 지갑을 불러오지 못했어요.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load(month);
    }, [load, month]),
  );

  const moveMonth = (delta: number) => setMonth((prev) => shiftMonthKey(prev, delta));

  const summary = wallet?.summary;
  const tiles = useMemo(() => walletSummaryTiles(summary), [summary]);
  const grouped = useMemo(() => groupWalletEntriesByDate(wallet?.entries ?? []), [wallet]);
  const hasActivity = !!wallet && (wallet.entries.length > 0 || tiles.some((t) => t.active));

  const togglePaid = async (entryId: string, paid: boolean) => {
    const token = getStoredToken();
    if (!token) return;
    setBusyId(entryId);
    try {
      await apiSetWalletEntryPaid(token, entryId, paid);
      await load(month);
    } catch (err) {
      notify(err instanceof ApiClientError ? err.message : '입금 상태를 바꾸지 못했어요.');
    } finally {
      setBusyId(null);
    }
  };

  const goBack = () => {
    try {
      router.back();
    } catch {
      router.replace('/(tabs)/my' as never);
    }
  };

  const openSite = (site: WalletSiteRollup) => {
    router.push({ pathname: '/site/[id]', params: { id: site.site_id, tab: site.role === 'owner' ? 'money' : 'schedule' } } as never);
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
                <Text style={styles.title}>내 지갑</Text>
                <Text style={styles.subTitle} numberOfLines={1}>
                  내 현장에서 한 일(역할)에 따라 돈 내역이 모여요
                </Text>
              </View>
            </View>

            {/* 월 이동 */}
            <View style={styles.monthRow}>
              <PressableScale onPress={() => moveMonth(-1)} haptic="selection" hitSlop={6} pressedScale={0.9} style={styles.monthNav} accessibilityRole="button" accessibilityLabel="이전 달">
                <Ionicons name="chevron-back" size={22} color={GLASS.text} />
              </PressableScale>
              <Text style={styles.monthTitle}>{monthTitle(month)}</Text>
              <PressableScale onPress={() => moveMonth(1)} haptic="selection" hitSlop={6} pressedScale={0.9} style={styles.monthNav} accessibilityRole="button" accessibilityLabel="다음 달">
                <Ionicons name="chevron-forward" size={22} color={GLASS.text} />
              </PressableScale>
            </View>

            {needLogin ? (
              <GlassCard style={styles.emptyCard}>
                <Ionicons name="lock-closed-outline" size={34} color={GLASS.lime} />
                <Text style={styles.emptyTitle}>로그인하면 내 지갑을 쓸 수 있어요</Text>
                <Text style={styles.emptySub}>마이 탭에서 휴대폰 번호로 로그인한 뒤 다시 열어 주세요.</Text>
              </GlassCard>
            ) : (
              <>
                {/* 월별 합계 카드 4칸 — 데이터가 있는 항목만 강조 */}
                <View style={styles.tileGrid}>
                  {tiles.map((t) => (
                    <View key={t.key} style={[styles.tile, t.active && styles.tileActive]}>
                      <Text style={[styles.tileLabel, t.active && { color: GLASS.lime }]}>{t.label}</Text>
                      <Text style={[styles.tileValue, !t.active && styles.tileValueDim]} numberOfLines={1}>
                        {t.active ? formatWonShort(t.amount) : '—'}
                      </Text>
                      <Text style={styles.tileHint} numberOfLines={2}>
                        {t.hint}
                      </Text>
                    </View>
                  ))}
                </View>

                {errorText ? (
                  <GlassCard style={styles.errorCard}>
                    <Text style={styles.errorText}>{errorText}</Text>
                    <PressableScale onPress={() => void load(month)} haptic="light" style={styles.retryBtn}>
                      <Text style={styles.retryText}>다시 불러오기</Text>
                    </PressableScale>
                  </GlassCard>
                ) : null}

                {loading && !wallet ? (
                  <View style={styles.loadingWrap}>
                    <ActivityIndicator color={GLASS.lime} />
                    <Text style={styles.loadingText}>내 지갑을 불러오는 중…</Text>
                  </View>
                ) : null}

                {!loading && !errorText && !hasActivity ? (
                  <GlassCard style={styles.emptyCard}>
                    <Ionicons name="wallet-outline" size={34} color={GLASS.lime} />
                    <Text style={styles.emptyTitle}>이 달에는 돈 내역이 없어요</Text>
                    <Text style={styles.emptySub}>현장에 견적·자재·일당을 기록하면 여기에 자동으로 모여요</Text>
                    <PrimaryButton
                      label="현장 노트 열기"
                      onPress={() => router.push('/site' as never)}
                      style={{ marginTop: 6, alignSelf: 'stretch' }}
                    />
                  </GlassCard>
                ) : null}

                {wallet && wallet.sites.length > 0 && hasActivity ? (
                  <>
                    <View style={{ height: 12 }} />
                    <SiteSectionTitle>현장별</SiteSectionTitle>
                    {wallet.sites.map((s) => (
                      <WalletSiteCard key={s.site_id} site={s} onPress={() => openSite(s)} />
                    ))}
                  </>
                ) : null}

                {grouped.length > 0 ? (
                  <>
                    <View style={{ height: 12 }} />
                    <SiteSectionTitle>날짜별 내역 {wallet?.entries.length ?? 0}건</SiteSectionTitle>
                    {grouped.map((g) => (
                      <View key={g.ymd || 'none'} style={styles.dateGroup}>
                        <Text style={styles.dateHead}>{g.ymd ? formatYmdWithWeekday(g.ymd) : '날짜 없음'}</Text>
                        {g.items.map((e) => (
                          <LedgerRow
                            key={e.id}
                            entry={e}
                            siteName={e.site_name}
                            canTogglePaid={e.can_toggle_paid}
                            canEdit={false}
                            busy={busyId === e.id}
                            onTogglePaid={() => void togglePaid(e.id, !e.paid)}
                          />
                        ))}
                      </View>
                    ))}
                  </>
                ) : null}

                {hasActivity ? (
                  <Text style={styles.footNote}>
                    입금 완료/대기 토글은 관리자 또는 내 명의 내역(일당·입금)에서만 바꿀 수 있어요. 자세한 내역은 현장 상세에서 관리해요.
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

function WalletSiteCard({ site, onPress }: { site: WalletSiteRollup; onPress: () => void }) {
  const lines: { label: string; value: string; accent?: boolean }[] = [];
  if (site.role === 'owner') {
    lines.push({ label: '견적 금액', value: formatWon(site.quote_amount ?? 0) });
    lines.push({ label: '받은 돈', value: formatWon(site.collected ?? 0), accent: (site.collected ?? 0) > 0 });
    lines.push({ label: '나갈 돈', value: formatWon(site.payable ?? 0), accent: (site.payable ?? 0) > 0 });
  } else if (site.role === 'worker') {
    lines.push({ label: '내 일당', value: formatWon(site.my_labor_total ?? 0), accent: (site.my_labor_total ?? 0) > 0 });
    lines.push({ label: '입금 완료', value: formatWon(site.my_labor_paid ?? 0), accent: (site.my_labor_paid ?? 0) > 0 });
    lines.push({ label: '입금 대기', value: formatWon(site.my_labor_unpaid ?? 0), accent: (site.my_labor_unpaid ?? 0) > 0 });
  } else {
    lines.push({ label: '입금한 돈', value: formatWon(site.client_paid ?? 0), accent: (site.client_paid ?? 0) > 0 });
    lines.push({ label: '낼 돈', value: formatWon(site.client_due ?? 0), accent: (site.client_due ?? 0) > 0 });
  }
  return (
    <PressableScale
      onPress={onPress}
      haptic="light"
      pressedScale={0.985}
      style={styles.siteCard}
      accessibilityRole="button"
      accessibilityLabel={`${site.site_name} 현장 열기`}>
      <View style={styles.siteTop}>
        <View style={styles.roleTag}>
          <Text style={styles.roleTagText}>{siteRoleLabel(site.role)}</Text>
        </View>
        <Text style={styles.siteName} numberOfLines={1}>
          {site.site_name}
        </Text>
        <Ionicons name="chevron-forward" size={17} color={GLASS.text4} />
      </View>
      <View style={styles.siteLines}>
        {lines.map((l) => (
          <View key={l.label} style={styles.siteLine}>
            <Text style={styles.siteLineLabel}>{l.label}</Text>
            <Text style={[styles.siteLineValue, l.accent && { color: GLASS.lime }]} numberOfLines={1}>
              {l.value}
            </Text>
          </View>
        ))}
      </View>
    </PressableScale>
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

  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  monthNav: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  monthTitle: {
    fontSize: 19,
    lineHeight: 25,
    fontWeight: '900',
    letterSpacing: -0.3,
    color: GLASS.text,
  },

  tileGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 4,
  },
  tile: {
    flexBasis: '48%',
    flexGrow: 1,
    padding: 14,
    borderRadius: 16,
    backgroundColor: GLASS.card,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  tileActive: {
    borderColor: GLASS.borderActive,
    backgroundColor: 'rgba(200,255,62,0.07)',
  },
  tileLabel: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '800',
    color: GLASS.text3,
  },
  tileValue: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '900',
    letterSpacing: -0.4,
    color: GLASS.text,
    marginTop: 4,
  },
  tileValueDim: {
    color: GLASS.text4,
  },
  tileHint: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '600',
    color: GLASS.text4,
    marginTop: 3,
  },

  loadingWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    gap: 10,
  },
  loadingText: {
    fontSize: 14,
    fontWeight: '600',
    color: GLASS.text3,
  },

  emptyCard: {
    alignItems: 'center',
    paddingVertical: 28,
    paddingHorizontal: 20,
    gap: 8,
    marginTop: 8,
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
  errorCard: {
    marginTop: 8,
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

  siteCard: {
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 16,
    backgroundColor: GLASS.card,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
    marginBottom: 8,
    gap: 8,
  },
  siteTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  roleTag: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
    backgroundColor: GLASS.limeDim,
  },
  roleTagText: {
    fontSize: 11.5,
    lineHeight: 14,
    fontWeight: '800',
    color: GLASS.lime,
  },
  siteName: {
    flex: 1,
    minWidth: 0,
    fontSize: 16.5,
    lineHeight: 21,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: GLASS.text,
  },
  siteLines: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  siteLine: {
    flexBasis: '30%',
    flexGrow: 1,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 11,
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  siteLineLabel: {
    fontSize: 11.5,
    lineHeight: 14,
    fontWeight: '700',
    color: GLASS.text3,
  },
  siteLineValue: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '800',
    color: GLASS.text2,
    marginTop: 2,
  },

  dateGroup: {
    marginBottom: 4,
  },
  dateHead: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '800',
    color: GLASS.text3,
    marginBottom: 6,
    marginTop: 4,
    paddingHorizontal: 2,
  },
  footNote: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '600',
    color: GLASS.text4,
    textAlign: 'center',
    marginTop: 8,
    paddingHorizontal: 8,
  },
});
