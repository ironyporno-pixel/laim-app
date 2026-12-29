import React, { useCallback, useRef, useState } from 'react';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ApiClientError,
  apiAttachSiteSplat,
  apiDeleteSite,
  apiDetachSiteSplat,
  apiGetSite,
  apiSetSiteRole,
  apiUpdateSite,
  getStoredToken,
} from '@/api/client';
import { BottomSheet } from '@/components/BottomSheet';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import { GhostButton, PrimaryButton } from '@/components/Buttons';
import { PressableScale } from '@/components/PressableScale';
import {
  GlassBackButton,
  GlassCard,
  SiteFormFields,
  SitePlaceholderRow,
  SiteSectionTitle,
  SiteSplatRow,
  SiteStatusBadge,
} from '@/components/SiteBits';
import { SwipeBack } from '@/components/SwipeBack';
import { tabScrollPaddingBottom } from '@/domain/plusMenuLayout';
import {
  EMPTY_SITE_FORM,
  SITE_ROLES,
  SITE_ROLE_HINTS,
  SITE_ROLE_LABELS,
  canAttachSiteSplat,
  canEditSite,
  canSeeMoneyTab,
  formatSiteDateTime,
  formatSitePeriod,
  formatSiteWhere,
  kstTodayYmd,
  siteDday,
  siteFormFromSite,
  siteOverviewTiles,
  siteRoleLabel,
  validateSiteForm,
  type SiteDetail,
  type SiteFormValues,
  type SiteRole,
  type SiteSplat,
} from '@/domain/sites';
import { useApp } from '@/store/AppStore';
import { useWalkSplat } from '@/store/WalkSplatStore';
import { GLASS } from '@/theme/spatial';

type SiteTab = 'overview' | 'schedule' | 'files' | 'money';

const TABS: { key: SiteTab; label: string }[] = [
  { key: 'overview', label: '개요' },
  { key: 'schedule', label: '일정' },
  { key: 'files', label: '자료' },
  { key: 'money', label: '돈' },
];

const AFTER_SHEET_CLOSE_MS = 320;

/**
 * 현장 상세 (/site/[id] · 2026-12-29 현장 노트 1단계)
 *
 *  · 머리: 이름 · 주소/평수 · 기간 · D-day · 「이 현장에서 나는?」 역할 칩
 *  · 탭 4개: 개요 · 일정 · 자료 · 돈 — 돈 탭은 관리자(owner)만 본다 (can_see_money)
 *  · 개요: 붙인 3D 스캔 카드(누르면 기존 3D 뷰어 openViewer) + 「3D 스캔 추가」
 *          → 새로 스캔(이 현장에 자동으로 붙음) 또는 이 기기의 최근 3D 스캔을 붙이기
 *          도면·견적서·자재·일정·돈은 ‘준비 중’ 자리만 (눌리지 않음 — 뒤 단계)
 *  · ⋯ 관리: 현장 정보 수정(관리자) · 이 현장에서 나는?(역할 설정) · 현장 삭제(관리자)
 */
export default function SiteDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  const { notify } = useApp();
  const { openViewer, results, scanSite, job } = useWalkSplat();

  const [detail, setDetail] = useState<SiteDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [needLogin, setNeedLogin] = useState(false);
  const [tab, setTab] = useState<SiteTab>('overview');
  const tabRef = useRef<SiteTab>(tab);
  tabRef.current = tab;

  const [menuOpen, setMenuOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [roleOpen, setRoleOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [detachTarget, setDetachTarget] = useState<SiteSplat | null>(null);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState<SiteFormValues>(EMPTY_SITE_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) {
      setErrorText('현장을 찾을 수 없어요.');
      setLoading(false);
      return;
    }
    const token = getStoredToken();
    if (!token) {
      setNeedLogin(true);
      setLoading(false);
      return;
    }
    try {
      const res = await apiGetSite(token, id);
      setDetail(res.site);
      setErrorText(null);
      setNeedLogin(false);
      if (tabRef.current === 'money' && !canSeeMoneyTab(res.site)) setTab('overview');
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        setNeedLogin(true);
      }
      setErrorText(err instanceof ApiClientError ? err.message : '현장을 불러오지 못했어요.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const goBack = () => {
    try {
      router.back();
    } catch {
      router.replace('/site' as never);
    }
  };

  const afterSheet = (fn: () => void) => {
    setTimeout(() => {
      try {
        fn();
      } catch {
        /* 내비게이션 준비 전이면 무시 */
      }
    }, AFTER_SHEET_CLOSE_MS);
  };

  const openFromMenu = (fn: () => void) => {
    setMenuOpen(false);
    afterSheet(fn);
  };

  /* ── 3D 스캔 추가 ── */
  const openAddScan = () => {
    if (!detail) return;
    if (!canAttachSiteSplat(detail.role)) {
      notify('현장 관리자와 작업자만 3D 스캔을 붙일 수 있어요');
      return;
    }
    setAddOpen(true);
  };

  const startNewScan = () => {
    if (!detail) return;
    setAddOpen(false);
    afterSheet(() =>
      router.push({
        pathname: '/tool/[id]',
        params: { id: 'scan', site: detail.id, siteTitle: detail.title },
      } as never),
    );
  };

  const attachRecent = async (splat: { jobId: string; title?: string }) => {
    if (!detail) return;
    const token = getStoredToken();
    if (!token) {
      notify('로그인이 필요해요');
      return;
    }
    setBusy(true);
    try {
      const res = await apiAttachSiteSplat(token, detail.id, splat.jobId);
      setDetail(res.site);
      setAddOpen(false);
      setTab('overview');
      notify(`「${detail.title}」에 3D 스캔을 붙였어요`);
    } catch (err) {
      notify(err instanceof ApiClientError ? err.message : '3D 스캔을 붙이지 못했어요.');
    } finally {
      setBusy(false);
    }
  };

  const confirmDetach = async () => {
    if (!detail || !detachTarget) return;
    const token = getStoredToken();
    if (!token) return;
    setBusy(true);
    try {
      const res = await apiDetachSiteSplat(token, detail.id, detachTarget.job_id);
      setDetail(res.site);
      notify('현장에서 3D 스캔을 뗐어요');
      setDetachTarget(null);
    } catch (err) {
      notify(err instanceof ApiClientError ? err.message : '3D 스캔을 떼지 못했어요.');
    } finally {
      setBusy(false);
    }
  };

  /* ── 현장 정보 수정 ── */
  const openEdit = () => {
    if (!detail) return;
    setForm(siteFormFromSite(detail));
    setFormError(null);
    setEditOpen(true);
  };

  const saveEdit = async () => {
    if (!detail) return;
    const token = getStoredToken();
    if (!token) return;
    const checked = validateSiteForm(form, kstTodayYmd());
    if (!checked.ok || !checked.payload) {
      setFormError(checked.error ?? '입력한 내용을 다시 확인해 주세요.');
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      const res = await apiUpdateSite(token, detail.id, checked.payload);
      setDetail(res.site);
      setEditOpen(false);
      notify('현장 정보를 저장했어요');
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : '현장 정보를 저장하지 못했어요.');
    } finally {
      setBusy(false);
    }
  };

  /* ── 내 역할 설정 ── */
  const chooseRole = async (next: SiteRole) => {
    if (!detail) return;
    if (next === detail.role) {
      setRoleOpen(false);
      return;
    }
    const token = getStoredToken();
    if (!token) return;
    setBusy(true);
    try {
      const res = await apiSetSiteRole(token, detail.id, next);
      setDetail(res.site);
      if (next !== 'owner' && tab === 'money') setTab('overview');
      setRoleOpen(false);
      notify(`이 현장에서 '${SITE_ROLE_LABELS[next]}'(으)로 볼게요`);
    } catch (err) {
      notify(err instanceof ApiClientError ? err.message : '역할을 바꾸지 못했어요.');
    } finally {
      setBusy(false);
    }
  };

  /* ── 현장 삭제 ── */
  const confirmDelete = async () => {
    if (!detail) return;
    const token = getStoredToken();
    if (!token) return;
    setBusy(true);
    try {
      await apiDeleteSite(token, detail.id);
      setDeleteOpen(false);
      notify('현장을 삭제했어요');
      goBack();
    } catch (err) {
      notify(err instanceof ApiClientError ? err.message : '현장을 삭제하지 못했어요.');
    } finally {
      setBusy(false);
    }
  };

  /* ───────────── 화면 ───────────── */

  if (loading) {
    return (
      <View style={styles.root}>
        <SafeAreaView edges={['top']} style={styles.safe}>
          <View style={styles.centerWrap}>
            <ActivityIndicator color={GLASS.lime} />
            <Text style={styles.centerText}>현장을 불러오는 중…</Text>
          </View>
        </SafeAreaView>
      </View>
    );
  }

  if (needLogin || !detail) {
    return (
      <SwipeBack>
        <View style={styles.root}>
          <SafeAreaView edges={['top']} style={styles.safe}>
            <ScrollView contentContainerStyle={styles.content}>
              <View style={styles.bar}>
                <GlassBackButton onPress={goBack} />
                <Text style={styles.barTitle}>현장 노트</Text>
              </View>
              <GlassCard style={styles.emptyCard}>
                <Ionicons
                  name={needLogin ? 'lock-closed-outline' : 'alert-circle-outline'}
                  size={34}
                  color={GLASS.lime}
                />
                <Text style={styles.emptyTitle}>
                  {needLogin ? '로그인이 필요해요' : errorText ?? '현장을 찾을 수 없어요.'}
                </Text>
                {!needLogin ? (
                  <PrimaryButton label="다시 불러오기" onPress={() => void load()} style={{ marginTop: 6, alignSelf: 'stretch' }} />
                ) : null}
              </GlassCard>
            </ScrollView>
          </SafeAreaView>
        </View>
      </SwipeBack>
    );
  }

  const where = formatSiteWhere(detail);
  const dday = siteDday(detail.start_date, detail.end_date, Date.now());
  const period = formatSitePeriod(detail.start_date, detail.end_date);
  const ddayColor = dday.tone === 'soon' ? GLASS.danger : dday.tone === 'active' ? GLASS.lime : GLASS.text4;
  const tabs = detail.can_see_money ? TABS : TABS.filter((t) => t.key !== 'money');
  const tiles = siteOverviewTiles(detail.counts);
  const canAttach = canAttachSiteSplat(detail.role);
  const editable = canEditSite(detail.role);
  const attachedIds = new Set(detail.splats.map((s) => s.job_id));
  const recentResults = results.filter((r) => !attachedIds.has(r.jobId)).slice(0, 6);
  const pendingThisSite = !!scanSite && scanSite.siteId === detail.id && !!job;

  const renderSplatList = () => (
    <View>
      {detail.splats.length === 0 ? (
        <View style={styles.emptyInline}>
          <Text style={styles.emptyInlineText}>아직 붙인 3D 스캔이 없어요</Text>
        </View>
      ) : (
        detail.splats.map((s) => (
          <SiteSplatRow
            key={s.job_id}
            splat={s}
            onOpen={() => openViewer(s.job_id)}
            onDetach={canAttach ? () => setDetachTarget(s) : undefined}
          />
        ))
      )}
      {pendingThisSite ? (
        <View style={styles.pendingRow}>
          <ActivityIndicator size="small" color={GLASS.lime} />
          <Text style={styles.pendingText}>3D 스캔을 만들고 있어요 · 완성되면 이 현장에 붙어요</Text>
        </View>
      ) : null}
      {canAttach ? (
        <PressableScale
          onPress={openAddScan}
          haptic="medium"
          pressedScale={0.985}
          style={styles.addScanRow}
          accessibilityRole="button"
          accessibilityLabel="3D 스캔 추가">
          <View style={styles.addScanIcon}>
            <Ionicons name="add" size={22} color={GLASS.lime} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.addScanTitle}>3D 스캔 추가</Text>
            <Text style={styles.addScanSub}>새로 스캔하거나 이 기기의 최근 3D 스캔을 이 현장에 붙여요</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={GLASS.text4} />
        </PressableScale>
      ) : null}
    </View>
  );

  return (
    <SwipeBack>
      <View style={styles.root}>
        <SafeAreaView edges={['top']} style={styles.safe}>
          <ScrollView
            contentContainerStyle={[styles.content, { paddingBottom: tabScrollPaddingBottom(insets.bottom) }]}
            showsVerticalScrollIndicator={false}>
            {/* 상단 바 */}
            <View style={styles.bar}>
              <GlassBackButton onPress={goBack} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.barTitle} numberOfLines={1}>
                  {detail.title}
                </Text>
                {where ? (
                  <Text style={styles.barSub} numberOfLines={1}>
                    {where}
                  </Text>
                ) : null}
              </View>
              <PressableScale
                onPress={() => setMenuOpen(true)}
                haptic="light"
                hitSlop={8}
                pressedScale={0.92}
                style={styles.menuBtn}
                accessibilityRole="button"
                accessibilityLabel="현장 관리 메뉴">
                <Ionicons name="ellipsis-horizontal" size={22} color={GLASS.text} />
              </PressableScale>
            </View>

            {/* 머리 — 상태 · 기간 · D-day · 내 역할 */}
            <GlassCard style={styles.hero}>
              <View style={styles.heroTop}>
                <SiteStatusBadge status={detail.status} />
                <View style={{ flex: 1 }} />
                <Text style={styles.heroPeriod} numberOfLines={1}>
                  {period}
                  {dday.label && period !== '기간 미정' ? (
                    <Text style={[styles.heroDday, { color: ddayColor }]}>{` · ${dday.label}`}</Text>
                  ) : dday.label ? (
                    <Text style={[styles.heroDday, { color: ddayColor }]}>{dday.label}</Text>
                  ) : null}
                </Text>
              </View>

              <PressableScale
                onPress={() => setRoleOpen(true)}
                haptic="selection"
                pressedScale={0.98}
                style={styles.rolePill}
                accessibilityRole="button"
                accessibilityLabel={`이 현장에서 나는 ${siteRoleLabel(detail.role)}, 역할 바꾸기`}>
                <View style={styles.rolePillDot} />
                <Text style={styles.rolePillLabel}>이 현장에서 나는?</Text>
                <Text style={styles.rolePillValue}>{siteRoleLabel(detail.role)}</Text>
                <Ionicons name="chevron-down" size={16} color={GLASS.text3} />
              </PressableScale>

              {detail.members.length > 0 ? (
                <Text style={styles.membersText} numberOfLines={2}>
                  함께하는 사람 ·{' '}
                  {detail.members
                    .map((m) => `${m.user_name || '이름 없음'} (${SITE_ROLE_LABELS[m.role]})`)
                    .join(', ')}
                </Text>
              ) : null}
            </GlassCard>

            {/* 붙은 것 4칸 */}
            <View style={styles.tilesRow}>
              {tiles.map((t) => {
                const on = t.count > 0;
                return (
                  <View key={t.key} style={styles.tile}>
                    <MaterialCommunityIcons
                      name={t.key === 'splats' ? 'cube-scan' : t.key === 'drawings' ? 'ruler-square' : t.key === 'quotes' ? 'file-document-outline' : 'package-variant-closed'}
                      size={22}
                      color={on ? GLASS.lime : GLASS.text4}
                    />
                    <Text style={[styles.tileLabel, !on && styles.tileDim]} numberOfLines={1}>
                      {t.label}
                    </Text>
                    <Text style={[styles.tileCount, on && styles.tileCountOn]} numberOfLines={1}>
                      {t.count}
                      {t.unit}
                    </Text>
                  </View>
                );
              })}
            </View>

            {/* 탭 4개 (돈 탭은 관리자만) */}
            <View style={styles.tabRow}>
              {tabs.map((t) => {
                const on = tab === t.key;
                return (
                  <PressableScale
                    key={t.key}
                    onPress={() => setTab(t.key)}
                    haptic="selection"
                    pressedScale={0.96}
                    style={[styles.tabBtn, on && styles.tabBtnOn]}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`${t.label} 탭`}>
                    <Text style={[styles.tabText, on && styles.tabTextOn]} numberOfLines={1}>
                      {t.label}
                    </Text>
                  </PressableScale>
                );
              })}
            </View>

            {/* ── 개요 ── */}
            {tab === 'overview' ? (
              <View>
                <SiteSectionTitle>3D 스캔</SiteSectionTitle>
                {renderSplatList()}

                <View style={{ height: 10 }} />
                <SiteSectionTitle>다음 단계</SiteSectionTitle>
                <SitePlaceholderRow icon="map-outline" title="도면" hint="실측 도면 · AR 줄자 도면이 여기에 모여요" />
                <SitePlaceholderRow icon="document-text-outline" title="견적서" hint="수공간 견적서를 현장에 붙이면 여기에 보여요" />
                <SitePlaceholderRow icon="cube-outline" title="자재 · 발주" hint="발주 내역과 지출이 여기에 모여요" />
              </View>
            ) : null}

            {/* ── 일정 ── */}
            {tab === 'schedule' ? (
              <GlassCard style={styles.soonCard}>
                <Ionicons name="calendar-outline" size={32} color={GLASS.lime} />
                <Text style={styles.soonTitle}>일정 달력은 다음 단계에서 열려요</Text>
                <Text style={styles.soonSub}>
                  공정 21종 자동 배분 · 작업자 배정 · 자재 도착일이 이 탭에 모여요.
                </Text>
                <View style={styles.soonTagWide}>
                  <Text style={styles.soonTagWideText}>준비 중 · 2단계</Text>
                </View>
              </GlassCard>
            ) : null}

            {/* ── 자료 ── */}
            {tab === 'files' ? (
              <View>
                <SiteSectionTitle>3D 스캔</SiteSectionTitle>
                {renderSplatList()}
                <View style={{ height: 10 }} />
                <SiteSectionTitle>도면 · 견적서 · 사진</SiteSectionTitle>
                <SitePlaceholderRow icon="map-outline" title="도면" hint="실측 도면 · AR 줄자 · 문서 스캔" />
                <SitePlaceholderRow icon="document-text-outline" title="견적서" hint="발행한 견적서" />
                <SitePlaceholderRow icon="images-outline" title="사진" hint="현장 사진 · 작업 기록" />
              </View>
            ) : null}

            {/* ── 돈 (관리자만) ── */}
            {tab === 'money' && detail.can_see_money ? (
              <View>
                <View style={styles.moneyGrid}>
                  {[
                    { k: '견적 금액', v: '—' },
                    { k: '지출', v: '—' },
                    { k: '남은 예산', v: '—' },
                    { k: '예상 이익', v: '—' },
                  ].map((b) => (
                    <View key={b.k} style={styles.moneyBox}>
                      <Text style={styles.moneyKey}>{b.k}</Text>
                      <Text style={styles.moneyValue}>{b.v}</Text>
                      <Text style={styles.moneySub}>준비 중</Text>
                    </View>
                  ))}
                </View>
                <GlassCard style={styles.soonCard}>
                  <MaterialCommunityIcons name="cash-multiple" size={30} color={GLASS.lime} />
                  <Text style={styles.soonTitle}>금액은 3단계에서 열려요</Text>
                  <Text style={styles.soonSub}>
                    견적서와 자재 발주·지출을 이 현장에 붙이면 견적 금액 · 지출 · 남은 예산 · 예상 이익이
                    자동으로 합산돼요.
                  </Text>
                  <View style={styles.soonTagWide}>
                    <Text style={styles.soonTagWideText}>준비 중 · 3단계</Text>
                  </View>
                </GlassCard>
                <Text style={styles.moneyNote}>이 돈 탭은 현장 관리자에게만 보여요. 작업자·발주자에게는 보이지 않아요.</Text>
              </View>
            ) : null}
          </ScrollView>
        </SafeAreaView>

        {/* ⋯ 현장 관리 메뉴 */}
        <BottomSheet
          visible={menuOpen}
          onClose={() => setMenuOpen(false)}
          title="현장 관리"
          subtitle={detail.title}
          glass>
          <View style={{ gap: 8 }}>
            {editable ? (
              <MenuRow
                icon="create-outline"
                title="현장 정보 수정"
                hint="이름 · 주소 · 평수 · 상태 · 기간"
                onPress={() => openFromMenu(openEdit)}
              />
            ) : null}
            <MenuRow
              icon="people-outline"
              title="이 현장에서 나는?"
              hint={`지금 · ${siteRoleLabel(detail.role)}`}
              onPress={() => openFromMenu(() => setRoleOpen(true))}
            />
            {editable ? (
              <MenuRow
                icon="trash-outline"
                title="현장 삭제"
                hint="붙인 3D 스캔 연결만 지우고 결과는 남아요"
                danger
                onPress={() => openFromMenu(() => setDeleteOpen(true))}
              />
            ) : (
              <Text style={styles.menuNote}>
                현장 정보 수정 · 삭제는 관리자만 할 수 있어요. 역할은 「이 현장에서 나는?」에서 바꿀 수 있어요.
              </Text>
            )}
          </View>
        </BottomSheet>

        {/* 이 현장에서 나는? — 역할 설정 */}
        <BottomSheet
          visible={roleOpen}
          onClose={() => {
            if (!busy) setRoleOpen(false);
          }}
          title="이 현장에서 나는?"
          subtitle="역할에 따라 보이는 탭이 달라져요 · 현장마다 사람마다 따로 정해요"
          glass>
          <View style={{ gap: 8 }}>
            {SITE_ROLES.map((r) => {
              const on = detail.role === r;
              return (
                <PressableScale
                  key={r}
                  onPress={() => void chooseRole(r)}
                  haptic="selection"
                  pressedScale={0.98}
                  disabled={busy}
                  style={[styles.roleOption, on && styles.roleOptionOn]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${SITE_ROLE_LABELS[r]}로 설정`}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.roleOptionTitle, on && { color: GLASS.lime }]}>
                      {SITE_ROLE_LABELS[r]}
                    </Text>
                    <Text style={styles.roleOptionHint}>{SITE_ROLE_HINTS[r]}</Text>
                  </View>
                  {on ? <Ionicons name="checkmark-circle" size={22} color={GLASS.lime} /> : null}
                </PressableScale>
              );
            })}
          </View>
        </BottomSheet>

        {/* 현장 정보 수정 */}
        <BottomSheet
          visible={editOpen}
          onClose={() => {
            if (!busy) setEditOpen(false);
          }}
          title="현장 정보 수정"
          subtitle={detail.title}
          glass
          footer={
            <View style={styles.sheetFooter}>
              <GhostButton label="취소" onPress={() => setEditOpen(false)} disabled={busy} style={{ flex: 1 }} />
              <PrimaryButton
                label={busy ? '저장 중…' : '저장'}
                onPress={() => void saveEdit()}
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

        {/* 3D 스캔 추가 */}
        <BottomSheet
          visible={addOpen}
          onClose={() => {
            if (!busy) setAddOpen(false);
          }}
          title="3D 스캔 추가"
          subtitle={`「${detail.title}」에 3D 스캔을 붙여요`}
          glass>
          <View style={{ gap: 10 }}>
            <MenuRow
              icon="scan-outline"
              title="새로 3D 스캔하기"
              hint="스캔이 완성되면 이 현장에 자동으로 붙어요"
              onPress={startNewScan}
            />
            <SiteSectionTitle>이 기기의 최근 3D 스캔 붙이기</SiteSectionTitle>
            {recentResults.length === 0 ? (
              <Text style={styles.menuNote}>
                붙일 수 있는 최근 3D 스캔이 이 기기에 없어요. 새로 3D 스캔을 해 보세요.
              </Text>
            ) : (
              recentResults.map((r) => (
                <PressableScale
                  key={r.jobId}
                  onPress={() => void attachRecent({ jobId: r.jobId, title: r.title })}
                  haptic="light"
                  pressedScale={0.98}
                  disabled={busy}
                  style={styles.recentRow}
                  accessibilityRole="button"
                  accessibilityLabel={`${r.title} 3D 스캔 현장에 붙이기`}>
                  <View style={styles.addScanIcon}>
                    <MaterialCommunityIcons name="cube-scan" size={20} color={GLASS.lime} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.recentTitle} numberOfLines={1}>
                      {r.title}
                    </Text>
                    <Text style={styles.recentSub} numberOfLines={1}>
                      {`걷기 스캔 ${r.frameCount}장 · ${formatSiteDateTime(r.completedAt)}`}
                    </Text>
                  </View>
                  <Text style={styles.splatGo}>{busy ? '…' : '붙이기'}</Text>
                </PressableScale>
              ))
            )}
          </View>
        </BottomSheet>

        {/* 3D 스캔 떼기 확인 */}
        <ConfirmSheet
          visible={!!detachTarget}
          title="3D 스캔을 현장에서 뗄까요?"
          message="3D 스캔 결과는 지워지지 않아요. 이 현장에서만 떼어요."
          confirmLabel="떼기"
          busy={busy}
          onConfirm={() => void confirmDetach()}
          onClose={() => {
            if (!busy) setDetachTarget(null);
          }}
        />

        {/* 현장 삭제 확인 */}
        <ConfirmSheet
          visible={deleteOpen}
          title="현장을 삭제할까요?"
          message="이 현장에 붙인 3D 스캔 연결만 지워지고, 3D 스캔 결과는 남아요."
          confirmLabel="삭제"
          busy={busy}
          onConfirm={() => void confirmDelete()}
          onClose={() => {
            if (!busy) setDeleteOpen(false);
          }}
        />
      </View>
    </SwipeBack>
  );
}

function MenuRow({
  icon,
  title,
  hint,
  onPress,
  danger,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  hint?: string;
  onPress: () => void;
  danger?: boolean;
}) {
  return (
    <PressableScale
      onPress={onPress}
      haptic="light"
      pressedScale={0.98}
      style={[styles.menuRow, danger && styles.menuRowDanger]}
      accessibilityRole="button"
      accessibilityLabel={title}>
      <View style={[styles.menuIcon, danger && styles.menuIconDanger]}>
        <Ionicons name={icon} size={20} color={danger ? GLASS.danger : GLASS.lime} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.menuTitle, danger && { color: GLASS.danger }]} numberOfLines={1}>
          {title}
        </Text>
        {hint ? (
          <Text style={styles.menuHint} numberOfLines={2}>
            {hint}
          </Text>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color={GLASS.text4} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: GLASS.bg },
  safe: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 8 },

  centerWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  centerText: { fontSize: 14, fontWeight: '600', color: GLASS.text3 },

  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  barTitle: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: GLASS.text,
  },
  barSub: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: GLASS.text3,
    marginTop: 1,
  },
  menuBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GLASS.cardStrong,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },

  emptyCard: {
    alignItems: 'center',
    paddingVertical: 30,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 17,
    lineHeight: 23,
    fontWeight: '800',
    color: GLASS.text,
    textAlign: 'center',
  },

  hero: {
    marginBottom: 12,
    backgroundColor: 'rgba(14,26,18,0.72)',
    borderColor: 'rgba(200,255,62,0.22)',
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  heroPeriod: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '700',
    color: GLASS.text2,
  },
  heroDday: { fontWeight: '800' },
  rolePill: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.border,
  },
  rolePillDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: GLASS.lime,
  },
  rolePillLabel: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '700',
    color: GLASS.text3,
  },
  rolePillValue: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '800',
    color: GLASS.lime,
  },
  membersText: {
    marginTop: 10,
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    color: GLASS.text4,
  },

  tilesRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  tile: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: 4,
    borderRadius: 16,
    backgroundColor: GLASS.card,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
    gap: 4,
  },
  tileLabel: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '800',
    color: GLASS.text2,
  },
  tileDim: { color: GLASS.text4 },
  tileCount: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '800',
    color: GLASS.text4,
  },
  tileCountOn: { color: GLASS.lime },

  tabRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 14,
  },
  tabBtn: {
    flex: 1,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  tabBtnOn: {
    backgroundColor: GLASS.lime,
    borderColor: GLASS.lime,
  },
  tabText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: GLASS.text3,
  },
  tabTextOn: { color: GLASS.onLime },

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
  },
  pendingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: GLASS.limeDim,
    borderWidth: 1,
    borderColor: GLASS.border,
    marginBottom: 8,
  },
  pendingText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '700',
    color: GLASS.text2,
  },
  addScanRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 16,
    backgroundColor: 'rgba(200,255,62,0.07)',
    borderWidth: 1,
    borderColor: GLASS.border,
  },
  addScanIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GLASS.limeDim,
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.30)',
  },
  addScanTitle: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: GLASS.text,
  },
  addScanSub: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: GLASS.text3,
    marginTop: 2,
  },

  soonCard: {
    alignItems: 'center',
    paddingVertical: 26,
    paddingHorizontal: 20,
    gap: 8,
  },
  soonTitle: {
    fontSize: 17,
    lineHeight: 23,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: GLASS.text,
    textAlign: 'center',
  },
  soonSub: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    color: GLASS.text3,
    textAlign: 'center',
  },
  soonTagWide: {
    marginTop: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  soonTagWideText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: GLASS.text3,
  },

  moneyGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  moneyBox: {
    flexBasis: '48%',
    flexGrow: 1,
    padding: 14,
    borderRadius: 16,
    backgroundColor: GLASS.card,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  moneyKey: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '700',
    color: GLASS.text3,
  },
  moneyValue: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '900',
    color: GLASS.text2,
    marginTop: 4,
  },
  moneySub: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    color: GLASS.text4,
    marginTop: 2,
  },
  moneyNote: {
    marginTop: 4,
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    color: GLASS.text4,
    textAlign: 'center',
  },

  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 16,
    backgroundColor: GLASS.cardStrong,
    borderWidth: 1,
    borderColor: GLASS.border,
  },
  menuRowDanger: {
    borderColor: 'rgba(255,138,122,0.30)',
  },
  menuIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GLASS.limeDim,
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.30)',
  },
  menuIconDanger: {
    backgroundColor: GLASS.dangerDim,
    borderColor: 'rgba(255,138,122,0.30)',
  },
  menuTitle: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: GLASS.text,
  },
  menuHint: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: GLASS.text3,
    marginTop: 2,
  },
  menuNote: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '600',
    color: GLASS.text3,
    paddingHorizontal: 4,
    paddingVertical: 6,
  },

  roleOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 16,
    backgroundColor: GLASS.cardStrong,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  roleOptionOn: {
    borderColor: GLASS.borderActive,
    backgroundColor: 'rgba(200,255,62,0.08)',
  },
  roleOptionTitle: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: GLASS.text,
  },
  roleOptionHint: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: GLASS.text3,
    marginTop: 2,
  },

  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 16,
    backgroundColor: GLASS.cardStrong,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  recentTitle: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '800',
    color: GLASS.text,
  },
  recentSub: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    color: GLASS.text3,
    marginTop: 2,
  },
  splatGo: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '800',
    color: GLASS.lime,
  },

  sheetFooter: {
    flexDirection: 'row',
    gap: 10,
  },
});
