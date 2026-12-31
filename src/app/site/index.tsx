import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiClientError, apiCreateSite, apiJoinSiteByCode, apiListSites, getStoredToken } from '@/api/client';
import { BottomSheet } from '@/components/BottomSheet';
import { GhostButton, PrimaryButton } from '@/components/Buttons';
import { PressableScale } from '@/components/PressableScale';
import {
  GlassBackButton,
  GlassCard,
  SiteField,
  SiteFilterChips,
  SiteFormError,
  SiteFormFields,
  SiteFormHint,
  SiteStatusBadge,
  SiteTextInput,
} from '@/components/SiteBits';
import { SwipeBack } from '@/components/SwipeBack';
import { tabScrollPaddingBottom } from '@/domain/plusMenuLayout';
import {
  EMPTY_SITE_FORM,
  countSitesByStatus,
  filterSites,
  formatSitePeriod,
  formatSiteWhere,
  kstTodayYmd,
  siteCountBadges,
  siteDday,
  siteRoleLabel,
  validateSiteForm,
  type SiteFilter,
  type SiteFormValues,
  type SiteSummary,
} from '@/domain/sites';
import { useApp } from '@/store/AppStore';
import { normalizeInviteCodeInput, inviteCodeError } from '@/domain/siteMoney';
import { GLASS } from '@/theme/spatial';

/**
 * 현장 노트 — 현장 목록 (/site · 2026-12-29 1단계)
 *
 *  입구: 하단 + 시트 맨 위 「🏗 현장 노트」 한 줄 → 이 화면 (메뉴는 늘리지 않는다)
 *  · 위: 뒤로가기 · 「현장 노트」 + 진행 중인 현장 N개 · 「＋ 현장」
 *  · 필터 칩: 전체 · 진행 중 · 견적 · 마감
 *  · 카드: 이름 · 상태 뱃지 · 주소/평수 · 기간 · D-day · 붙은 것 개수(3D n, 0인 종류는 숨김)
 *  · 「＋ 현장」 시트: 이름 · 주소 · 평수 · 상태 · 기간 → 만들면 만든 사람이 자동 관리자(owner)
 *  · 서버: GET/POST /api/sites (projects/laim-web · 로그인 필요 · 체험 모드에서는 TabBar 가 로그인 시트를 먼저 띄운다)
 */
export default function SiteListScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { notify } = useApp();
  // 다른 화면(채팅방 확정 카드 등)에서 「현장 노트에 추가」로 넘어오면 새 현장 시트를 미리 채워 연다
  const params = useLocalSearchParams<{ new?: string; title?: string; address?: string }>();
  const prefilledRef = useRef(false);

  const [sites, setSites] = useState<SiteSummary[]>([]);
  const [filter, setFilter] = useState<SiteFilter>('all');
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [needLogin, setNeedLogin] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState<SiteFormValues>(EMPTY_SITE_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // 4단계 — 초대 코드로 합류 (작업자·발주자 계정)
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joinBusy, setJoinBusy] = useState(false);

  const load = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setNeedLogin(true);
      setLoading(false);
      return;
    }
    try {
      const res = await apiListSites(token);
      setSites(Array.isArray(res.sites) ? res.sites : []);
      setErrorText(null);
      setNeedLogin(false);
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        setNeedLogin(true);
      }
      setErrorText(err instanceof ApiClientError ? err.message : '현장 목록을 불러오지 못했어요.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const openCreate = () => {
    setForm(EMPTY_SITE_FORM);
    setFormError(null);
    setCreateOpen(true);
  };

  // 채팅방 확정 카드 → 「현장 노트에 추가」: 제목·주소를 들고 /site?new=1 로 들어오면 새 현장 시트를 바로 연다
  useEffect(() => {
    if (prefilledRef.current) return;
    if (params.new !== '1' && params.new !== 'true') return;
    prefilledRef.current = true;
    const title = typeof params.title === 'string' ? params.title : '';
    const address = typeof params.address === 'string' ? params.address : '';
    setForm({ ...EMPTY_SITE_FORM, title: title.slice(0, 60), address: address.slice(0, 120) });
    setFormError(null);
    setCreateOpen(true);
    try {
      router.setParams({ new: undefined, title: undefined, address: undefined } as never);
    } catch {
      /* 파라미터 정리는 실패해도 무방 */
    }
  }, [params.new, params.title, params.address, router]);

  const openJoin = () => {
    setJoinCode('');
    setJoinError(null);
    setJoinOpen(true);
  };

  const submitJoin = async () => {
    const token = getStoredToken();
    if (!token) {
      notify('로그인이 필요해요');
      return;
    }
    const err = inviteCodeError(joinCode);
    if (err) {
      setJoinError(err);
      return;
    }
    setJoinBusy(true);
    setJoinError(null);
    try {
      const res = await apiJoinSiteByCode(token, normalizeInviteCodeInput(joinCode));
      setJoinOpen(false);
      notify(
        res.joined
          ? `「${res.site.title}」에 ${siteRoleLabel(res.role)}(으)로 합류했어요`
          : `이미 「${res.site.title}」의 ${siteRoleLabel(res.role)}예요`,
      );
      void load();
      router.push({ pathname: '/site/[id]', params: { id: res.site.id } } as never);
    } catch (e) {
      setJoinError(e instanceof ApiClientError ? e.message : '초대 코드로 합류하지 못했어요.');
    } finally {
      setJoinBusy(false);
    }
  };

  const submitCreate = async () => {
    const token = getStoredToken();
    if (!token) {
      notify('로그인이 필요해요');
      return;
    }
    const checked = validateSiteForm(form, kstTodayYmd());
    if (!checked.ok || !checked.payload) {
      setFormError(checked.error ?? '입력한 내용을 다시 확인해 주세요.');
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      const res = await apiCreateSite(token, checked.payload);
      setSites((prev) => [res.site, ...prev.filter((s) => s.id !== res.site.id)]);
      setCreateOpen(false);
      notify('현장을 만들었어요');
      router.push({ pathname: '/site/[id]', params: { id: res.site.id } } as never);
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : '현장을 만들지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const now = Date.now();
  const counts = countSitesByStatus(sites);
  const visible = filterSites(sites, filter);

  return (
    <SwipeBack>
      <View style={styles.root}>
        <SafeAreaView edges={['top']} style={styles.safe}>
          <ScrollView
            contentContainerStyle={[styles.content, { paddingBottom: tabScrollPaddingBottom(insets.bottom) }]}
            showsVerticalScrollIndicator={false}>
            {/* 상단 바 — 뒤로 · 제목 · + 현장 */}
            <View style={styles.bar}>
              <GlassBackButton
                onPress={() => {
                  try {
                    router.back();
                  } catch {
                    router.replace('/(tabs)/home' as never);
                  }
                }}
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.title}>현장 노트</Text>
                <Text style={styles.subTitle} numberOfLines={1}>
                  {sites.length === 0 ? '현장을 만들면 여기에 모여요' : `진행 중인 현장 ${counts.active}개`}
                </Text>
              </View>
              <PressableScale
                onPress={openCreate}
                haptic="medium"
                pressedScale={0.95}
                style={styles.addPill}
                accessibilityRole="button"
                accessibilityLabel="현장 만들기">
                <Ionicons name="add" size={18} color={GLASS.onLime} />
                <Text style={styles.addPillText}>현장</Text>
              </PressableScale>
            </View>

            {needLogin ? (
              <GlassCard style={styles.emptyCard}>
                <Ionicons name="lock-closed-outline" size={34} color={GLASS.lime} />
                <Text style={styles.emptyTitle}>로그인하면 현장 노트를 쓸 수 있어요</Text>
                <Text style={styles.emptySub}>마이 탭에서 휴대폰 번호로 로그인한 뒤 다시 열어 주세요.</Text>
              </GlassCard>
            ) : loading ? (
              <View style={styles.loadingWrap}>
                <ActivityIndicator color={GLASS.lime} />
                <Text style={styles.loadingText}>현장을 불러오는 중…</Text>
              </View>
            ) : (
              <>
                {!errorText ? (
                  <PressableScale
                    onPress={openJoin}
                    haptic="light"
                    pressedScale={0.985}
                    style={styles.joinRow}
                    accessibilityRole="button"
                    accessibilityLabel="초대 코드로 합류">
                    <View style={styles.joinIconBox}>
                      <Ionicons name="key-outline" size={20} color={GLASS.lime} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.joinTitle}>코드로 합류</Text>
                      <Text style={styles.joinSub} numberOfLines={1}>
                        초대 코드를 넣으면 그 현장에 작업자·발주자로 들어와요
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={GLASS.text4} />
                  </PressableScale>
                ) : null}

                <SiteFilterChips value={filter} onChange={setFilter} />

                {errorText ? (
                  <GlassCard style={styles.errorCard}>
                    <Text style={styles.errorText}>{errorText}</Text>
                    <PressableScale onPress={() => void load()} haptic="light" style={styles.retryBtn}>
                      <Text style={styles.retryText}>다시 불러오기</Text>
                    </PressableScale>
                  </GlassCard>
                ) : null}

                {sites.length === 0 && !errorText ? (
                  <GlassCard style={styles.emptyCard}>
                    <Ionicons name="business-outline" size={34} color={GLASS.lime} />
                    <Text style={styles.emptyTitle}>아직 만든 현장이 없어요</Text>
                    <Text style={styles.emptySub}>
                      현장을 만들면 3D 스캔·도면·견적서가 그 현장에 붙어요.
                    </Text>
                    <PrimaryButton
                      label="＋ 첫 현장 만들기"
                      onPress={openCreate}
                      style={{ marginTop: 6, alignSelf: 'stretch' }}
                    />
                  </GlassCard>
                ) : null}

                {sites.length > 0 && visible.length === 0 ? (
                  <View style={styles.filterEmpty}>
                    <Text style={styles.filterEmptyText}>
                      {filter === 'active'
                        ? '진행 중인 현장이 없어요'
                        : filter === 'quote'
                          ? '견적 단계의 현장이 없어요'
                          : '마감한 현장이 없어요'}
                    </Text>
                  </View>
                ) : null}

                {visible.map((site) => (
                  <SiteListCard
                    key={site.id}
                    site={site}
                    now={now}
                    onPress={() =>
                      router.push({ pathname: '/site/[id]', params: { id: site.id } } as never)
                    }
                  />
                ))}

                {sites.length > 0 ? (
                  <Text style={styles.footNote}>
                    현장을 누르면 상세. 현장마다 3D·도면·견적·일정·발주가 그 안에 붙어 있어요.
                  </Text>
                ) : null}
              </>
            )}
          </ScrollView>
        </SafeAreaView>

        {/* 새 현장 만들기 */}
        <BottomSheet
          visible={createOpen}
          onClose={() => {
            if (!busy) setCreateOpen(false);
          }}
          title="새 현장"
          subtitle="현장을 만들면 3D 스캔·도면·견적서가 이 현장에 붙어요"
          glass
          footer={
            <View style={styles.sheetFooter}>
              <GhostButton
                label="취소"
                onPress={() => setCreateOpen(false)}
                disabled={busy}
                style={{ flex: 1 }}
              />
              <PrimaryButton
                label={busy ? '만드는 중…' : '만들기'}
                onPress={() => void submitCreate()}
                disabled={busy}
                style={{ flex: 1.4 }}
              />
            </View>
          }>
          <SiteFormFields
            values={form}
            onChange={(patch) => {
              setForm((prev) => ({ ...prev, ...patch }));
              if (formError) setFormError(null);
            }}
            error={formError}
          />
        </BottomSheet>

        {/* 코드로 합류 (4단계) */}
        <BottomSheet
          visible={joinOpen}
          onClose={() => {
            if (!joinBusy) setJoinOpen(false);
          }}
          title="코드로 합류"
          subtitle="현장 관리자가 알려 준 초대 코드를 넣어요"
          glass
          footer={
            <View style={styles.sheetFooter}>
              <GhostButton label="취소" onPress={() => setJoinOpen(false)} disabled={joinBusy} style={{ flex: 1 }} />
              <PrimaryButton
                label={joinBusy ? '합류하는 중…' : '합류'}
                onPress={() => void submitJoin()}
                disabled={joinBusy}
                style={{ flex: 1.4 }}
              />
            </View>
          }>
          <View style={{ gap: 14 }}>
            <SiteField label="초대 코드" required>
              <SiteTextInput
                value={joinCode}
                onChangeText={(t) => {
                  setJoinCode(t.toUpperCase());
                  if (joinError) setJoinError(null);
                }}
                placeholder="예: K7M2P9QX"
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={12}
                style={{ letterSpacing: 2, fontSize: 20, fontWeight: '800' }}
                accessibilityLabel="초대 코드"
              />
            </SiteField>
            <SiteFormHint>
              영문 대문자·숫자 6~8자리예요. 작업자로 초대받으면 일정 체크·자재 입고확인을, 발주자로 초대받으면 진행 상황 보기를 할 수 있어요.
            </SiteFormHint>
            <SiteFormError text={joinError} />
          </View>
        </BottomSheet>
      </View>
    </SwipeBack>
  );
}

function SiteListCard({ site, now, onPress }: { site: SiteSummary; now: number; onPress: () => void }) {
  const where = formatSiteWhere(site);
  const dday = siteDday(site.start_date, site.end_date, now);
  const badges = siteCountBadges(site.counts, site.schedule_count ?? 0);
  const period = formatSitePeriod(site.start_date, site.end_date);
  const ddayColor =
    dday.tone === 'soon' ? GLASS.danger : dday.tone === 'active' ? GLASS.lime : GLASS.text4;

  return (
    <GlassCard onPress={onPress} style={styles.siteCard} accessibilityLabel={`${site.title} 현장 상세`}>
      <View style={styles.siteTop}>
        <Text style={styles.siteName} numberOfLines={1}>
          {site.title}
        </Text>
        <SiteStatusBadge status={site.status} />
      </View>
      {where ? (
        <Text style={styles.siteWhere} numberOfLines={1}>
          {where}
        </Text>
      ) : null}
      <Text style={styles.sitePeriod} numberOfLines={1}>
        {period}
        {dday.label && period !== '기간 미정' ? (
          <Text style={[styles.siteDday, { color: ddayColor }]}>{` · ${dday.label}`}</Text>
        ) : dday.label ? (
          <Text style={[styles.siteDday, { color: ddayColor }]}>{dday.label}</Text>
        ) : null}
      </Text>
      <View style={styles.tagRow}>
        {badges.map((b) => (
          <View key={b.key} style={styles.tag}>
            <Text style={styles.tagLabel}>
              {b.label} <Text style={styles.tagCount}>{b.count}</Text>
            </Text>
          </View>
        ))}
        {site.role !== 'owner' ? (
          <View style={[styles.tag, styles.roleTag]}>
            <Text style={styles.roleTagText}>{`내 역할 · ${siteRoleLabel(site.role)}`}</Text>
          </View>
        ) : null}
        {badges.length === 0 ? <Text style={styles.noTagText}>붙은 것 없음</Text> : null}
      </View>
    </GlassCard>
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
    marginBottom: 16,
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
  addPill: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: GLASS.lime,
    shadowColor: GLASS.lime,
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 3 },
  },
  addPillText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    color: GLASS.onLime,
  },

  loadingWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    gap: 10,
  },
  loadingText: {
    fontSize: 14,
    fontWeight: '600',
    color: GLASS.text3,
  },

  emptyCard: {
    alignItems: 'center',
    paddingVertical: 30,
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

  filterEmpty: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  filterEmptyText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: GLASS.text3,
  },

  siteCard: {
    marginBottom: 12,
  },
  siteTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  siteName: {
    flex: 1,
    fontSize: 19,
    lineHeight: 25,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: GLASS.text,
  },
  siteWhere: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
    color: GLASS.text3,
    marginTop: 5,
  },
  sitePeriod: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '700',
    color: GLASS.text2,
    marginTop: 9,
  },
  siteDday: {
    fontWeight: '800',
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 11,
  },
  tag: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  tagLabel: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
    color: GLASS.text2,
  },
  tagCount: {
    color: GLASS.lime,
    fontWeight: '800',
  },
  roleTag: {
    backgroundColor: GLASS.limeDim,
  },
  roleTagText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '800',
    color: GLASS.lime,
  },
  noTagText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '600',
    color: GLASS.text4,
  },
  footNote: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '600',
    color: GLASS.text4,
    textAlign: 'center',
    marginTop: 6,
    paddingHorizontal: 10,
  },

  sheetFooter: {
    flexDirection: 'row',
    gap: 10,
  },

  joinRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: 'rgba(200,255,62,0.07)',
    borderWidth: 1,
    borderColor: GLASS.border,
    marginBottom: 12,
  },
  joinIconBox: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GLASS.limeDim,
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.30)',
  },
  joinTitle: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: GLASS.text,
  },
  joinSub: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: GLASS.text3,
    marginTop: 2,
  },
});
