import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, Alert, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ApiClientError,
  apiAttachSiteSplat,
  apiCreateSiteInvite,
  apiCreateSiteLedgerEntry,
  apiCreateSiteMaterial,
  apiCreateSiteSchedule,
  apiCreateSiteSchedulePreset,
  apiDeleteSite,
  apiDeleteSiteLedgerEntry,
  apiDeleteSiteMaterial,
  apiDeleteSiteSchedule,
  apiDetachSiteSplat,
  apiGetSite,
  apiListSiteInvites,
  apiListSiteLedger,
  apiListSiteMaterials,
  apiListSiteSchedules,
  apiRevokeSiteInvite,
  apiSetSiteRole,
  apiUpdateSite,
  apiUpdateSiteLedgerEntry,
  apiUpdateSiteMaterial,
  apiUpdateSiteSchedule,
  getStoredToken,
} from '@/api/client';
import { BottomSheet } from '@/components/BottomSheet';
import { OnDevice3DViewerModal, type Viewer3dTarget } from '@/components/OnDevice3DViewerModal';
import { Saved3dList } from '@/components/Saved3dList';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import { GhostButton, PrimaryButton } from '@/components/Buttons';
import {
  InviteRow,
  LedgerFormFields,
  LedgerRow,
  MaterialFormFields,
  MaterialRow,
  MoneySummaryGrid,
} from '@/components/MoneyBits';
import { PressableScale } from '@/components/PressableScale';
import {
  GlassBackButton,
  GlassCard,
  SiteField,
  SiteFormError,
  SiteFormFields,
  SiteFormHint,
  SitePlaceholderRow,
  SiteSectionTitle,
  SiteSplatRow,
  SiteStatusBadge,
  SiteTextInput,
} from '@/components/SiteBits';
import { MonthCalendar, ScheduleCard, ScheduleFormFields } from '@/components/ScheduleBits';
import { SwipeBack } from '@/components/SwipeBack';
import { tabScrollPaddingBottom } from '@/domain/plusMenuLayout';
import {
  EMPTY_SCHEDULE_FORM,
  SCHEDULE_PRESET_COUNT,
  SCHEDULE_PRESET_TOTAL_DAYS,
  buildPresetPreview,
  formatYmdWithWeekday,
  kstTodayMonth,
  nextScheduleStatus,
  normalizeScheduleStatus,
  presetEndYmd,
  scheduleDayCounts,
  scheduleFormFromSchedule,
  scheduleStatusCounts,
  schedulesOnDate,
  shiftMonthKey,
  validateScheduleForm,
  type ScheduleFormValues,
  type SiteSchedule,
} from '@/domain/schedules';
import {
  EMPTY_LEDGER_FORM,
  EMPTY_MATERIAL_FORM,
  canSeeMaterials,
  canToggleMaterialStatus,
  formatWon,
  inviteRoleLabel,
  ledgerFormFromEntry,
  materialArrivalWarning,
  materialFormFromMaterial,
  nextMaterialStatus,
  normalizeMaterialStatus,
  parseQuoteAmountInput,
  validateLedgerForm,
  validateMaterialForm,
  type InviteRole,
  type LedgerFormValues,
  type MaterialFormValues,
  type SiteInvite,
  type SiteLedgerEntry,
  type SiteMaterialView,
  type SiteMoneySummary,
} from '@/domain/siteMoney';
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
  normalizeSiteDateInput,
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
import { saved3dScansForSite, type Saved3dScan } from '@/domain/lidar3dSaved';
import { deleteSaved3dScan, loadSaved3dScans } from '@/domain/lidar3dSavedStorage';

type SiteTab = 'overview' | 'schedule' | 'files' | 'money';

const TABS: { key: SiteTab; label: string }[] = [
  { key: 'overview', label: '개요' },
  { key: 'schedule', label: '일정' },
  { key: 'files', label: '자료' },
  { key: 'money', label: '돈' },
];

const AFTER_SHEET_CLOSE_MS = 320;

/**
 * 현장 상세 (/site/[id] · 2026-12-29 현장 노트 1~4단계)
 *
 *  · 머리: 이름 · 주소/평수 · 기간 · D-day · 「이 현장에서 나는?」 역할 칩
 *  · 탭 4개: 개요 · 일정 · 자료 · 돈 — 돈 탭은 관리자(owner)만 본다 (can_see_money)
 *  · 개요: 붙인 3D 스캔 카드(누르면 기존 3D 뷰어 openViewer) + 「3D 스캔 추가」
 *  · 일정(2단계): 월간 달력(이전/다음 달 · 오늘 · 일정 있는 날 점) + 날짜 선택 시 그날 일정 리스트
 *          + 일정 추가/편집/삭제 · 카드 탭으로 상태(할 일 ↔ 진행 중 ↔ 완료) · 공정 21종 기본 일정 채우기
 *  · 자료: 3D 스캔 + 자재 발주(작업자는 이름·도착일·공정·입고확인만)
 *  · 돈(3단계 · 관리자만): 견적 금액 · 지출 · 남은 예산 · 예상 이익 / 자재 발주 / 일당·입금·지출 원장
 *  · ⋯ 관리: 현장 정보 수정 · 사람 초대(4단계 초대 코드) · 이 현장에서 나는? · 현장 삭제
 */
export default function SiteDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string; tab?: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  const paramTab = typeof params.tab === 'string' ? params.tab : '';
  const { notify } = useApp();
  const { openViewer, results, scanSite, job } = useWalkSplat();

  const [detail, setDetail] = useState<SiteDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [needLogin, setNeedLogin] = useState(false);
  const [tab, setTab] = useState<SiteTab>(paramTab === 'schedule' || paramTab === 'files' || paramTab === 'money' ? paramTab : 'overview');
  const tabRef = useRef<SiteTab>(tab);
  tabRef.current = tab;
  const appliedParamTabRef = useRef<string>(paramTab);

  const [menuOpen, setMenuOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [roleOpen, setRoleOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [detachTarget, setDetachTarget] = useState<SiteSplat | null>(null);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState<SiteFormValues>(EMPTY_SITE_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  /* ── 일정 (2단계) ── */
  const todayYmd = kstTodayYmd();
  const [schedules, setSchedules] = useState<SiteSchedule[]>([]);
  const [schedulesError, setSchedulesError] = useState<string | null>(null);
  const [calMonth, setCalMonth] = useState(kstTodayMonth());
  const [selectedYmd, setSelectedYmd] = useState(todayYmd);
  const schedulePickedRef = useRef(false);
  const [schSheetOpen, setSchSheetOpen] = useState(false);
  const [schEditing, setSchEditing] = useState<SiteSchedule | null>(null);
  const [schForm, setSchForm] = useState<ScheduleFormValues>(EMPTY_SCHEDULE_FORM);
  const [schError, setSchError] = useState<string | null>(null);
  const [schDeleteTarget, setSchDeleteTarget] = useState<SiteSchedule | null>(null);
  const [presetOpen, setPresetOpen] = useState(false);
  const [presetStart, setPresetStart] = useState('');
  const [presetError, setPresetError] = useState<string | null>(null);
  const [schBusy, setSchBusy] = useState(false);

  /* ── 자재 · 돈 · 초대 (3·4단계) ── */
  const [materials, setMaterials] = useState<SiteMaterialView[]>([]);
  const [materialsTotal, setMaterialsTotal] = useState(0);
  const [ledger, setLedger] = useState<SiteLedgerEntry[]>([]);
  const [summary, setSummary] = useState<SiteMoneySummary | null>(null);
  const [moneyError, setMoneyError] = useState<string | null>(null);
  const [matSheetOpen, setMatSheetOpen] = useState(false);
  const [matEditing, setMatEditing] = useState<SiteMaterialView | null>(null);
  const [matForm, setMatForm] = useState<MaterialFormValues>(EMPTY_MATERIAL_FORM);
  const [matError, setMatError] = useState<string | null>(null);
  const [matDeleteTarget, setMatDeleteTarget] = useState<SiteMaterialView | null>(null);
  const [ledSheetOpen, setLedSheetOpen] = useState(false);
  const [ledEditing, setLedEditing] = useState<SiteLedgerEntry | null>(null);
  const [ledForm, setLedForm] = useState<LedgerFormValues>(EMPTY_LEDGER_FORM);
  const [ledError, setLedError] = useState<string | null>(null);
  const [ledDeleteTarget, setLedDeleteTarget] = useState<SiteLedgerEntry | null>(null);
  const [moneyBusy, setMoneyBusy] = useState(false);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [quoteInput, setQuoteInput] = useState('');
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invites, setInvites] = useState<SiteInvite[]>([]);
  const [inviteRole, setInviteRole] = useState<InviteRole>('worker');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  /* ── 「3D 라이다」 저장분(기기 로컬 · 빌드 30) — 이 현장에 연결된 3D 를 여기서도 「3D로 보기」로 연다 ── */
  const [localScans, setLocalScans] = useState<Saved3dScan[]>([]);
  const [viewer3d, setViewer3d] = useState<Viewer3dTarget | null>(null);

  const refreshLocalScans = useCallback(async () => {
    try {
      setLocalScans(await loadSaved3dScans());
    } catch {
      /* 로컬 목록을 못 읽어도 현장 노트는 그대로 */
    }
  }, []);

  const openLocalScan = useCallback((item: Saved3dScan) => {
    setViewer3d({ usdz: item.usdzUri, saved: item });
  }, []);

  const confirmDeleteLocalScan = useCallback(
    (item: Saved3dScan) => {
      Alert.alert('저장된 3D를 지울까요?', `「${item.name}」을 이 기기에서 지워요. 현장 노트에 연결한 것도 같이 풀려요.`, [
        { text: '취소', style: 'cancel' },
        {
          text: '지우기',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              await deleteSaved3dScan(item.id);
              notify('저장된 3D를 지웠어요');
              await refreshLocalScans();
            })();
          },
        },
      ]);
    },
    [notify, refreshLocalScans],
  );

  const loadSchedules = useCallback(async (token: string, siteId: string) => {
    try {
      const res = await apiListSiteSchedules(token, siteId);
      setSchedules(Array.isArray(res.schedules) ? res.schedules : []);
      setSchedulesError(null);
    } catch (err) {
      setSchedulesError(err instanceof ApiClientError ? err.message : '일정을 불러오지 못했어요.');
    }
  }, []);

  const loadMoney = useCallback(async (token: string, siteId: string) => {
    try {
      const [matRes, ledRes] = await Promise.all([apiListSiteMaterials(token, siteId), apiListSiteLedger(token, siteId)]);
      setMaterials(matRes.materials ?? []);
      setMaterialsTotal(matRes.total ?? 0);
      setLedger(ledRes.entries ?? []);
      setSummary(ledRes.summary ?? null);
      setMoneyError(null);
    } catch (err) {
      setMoneyError(err instanceof ApiClientError ? err.message : '돈 내역을 불러오지 못했어요.');
    }
  }, []);

  const loadWorkerMaterials = useCallback(async (token: string, siteId: string) => {
    try {
      const matRes = await apiListSiteMaterials(token, siteId);
      setMaterials(matRes.materials ?? []);
    } catch {
      /* 작업자 자재 목록은 실패해도 다른 탭은 그대로 */
    }
  }, []);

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
      void loadSchedules(token, id);
      if (res.site.role === 'owner') void loadMoney(token, id);
      else if (res.site.role === 'worker') void loadWorkerMaterials(token, id);
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        setNeedLogin(true);
      }
      setErrorText(err instanceof ApiClientError ? err.message : '현장을 불러오지 못했어요.');
    } finally {
      setLoading(false);
    }
  }, [id, loadSchedules, loadMoney, loadWorkerMaterials]);

  useFocusEffect(
    useCallback(() => {
      // 내 달력에서 현장 상세 ?tab=schedule 로 들어오면 일정 탭을 다시 연다
      if (paramTab && appliedParamTabRef.current !== paramTab) {
        appliedParamTabRef.current = paramTab;
        if (paramTab === 'schedule' || paramTab === 'files' || paramTab === 'money') setTab(paramTab);
      }
      void load();
      void refreshLocalScans();
    }, [load, paramTab, refreshLocalScans]),
  );

  // 일정을 처음 불러왔을 때 — 오늘에 일정이 없으면 가장 가까운 일정 날짜로 달력을 옮긴다
  React.useEffect(() => {
    if (schedulePickedRef.current || schedules.length === 0) return;
    schedulePickedRef.current = true;
    const today = kstTodayYmd();
    const todayList = schedulesOnDate(schedules, today);
    if (todayList.length > 0) return;
    const sorted = [...schedules].sort((a, b) => (a.work_date < b.work_date ? -1 : a.work_date > b.work_date ? 1 : 0));
    const upcoming = sorted.find((s) => (s.end_date || s.work_date) >= today) || sorted[sorted.length - 1];
    if (upcoming) {
      setSelectedYmd(upcoming.work_date);
      setCalMonth(upcoming.work_date.slice(0, 7));
    }
  }, [schedules]);

  const dayCounts = useMemo(() => scheduleDayCounts(schedules, calMonth), [schedules, calMonth]);
  const selectedDaySchedules = useMemo(() => {
    const list = schedulesOnDate(schedules, selectedYmd);
    return [...list].sort((a, b) => (a.work_date < b.work_date ? -1 : a.work_date > b.work_date ? 1 : a.created_at - b.created_at));
  }, [schedules, selectedYmd]);
  const scheduleCounts = useMemo(() => scheduleStatusCounts(schedules), [schedules]);
  const presetPreview = useMemo(() => {
    const norm = normalizeSiteDateInput(presetStart, todayYmd);
    if (!norm.ok || !norm.value) return null;
    return { start: norm.value, end: presetEndYmd(norm.value), first: buildPresetPreview(norm.value).slice(0, 3) };
  }, [presetStart, todayYmd]);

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

  /* ── 일정 (2단계) ── */
  const canEditSchedule = !!detail && canEditSite(detail.role);
  const canToggleSchedule = !!detail && (detail.role === 'owner' || detail.role === 'worker');

  const moveMonth = (delta: number) => {
    const nextMonth = shiftMonthKey(calMonth, delta);
    setCalMonth(nextMonth);
    if (!selectedYmd.startsWith(nextMonth)) setSelectedYmd(`${nextMonth}-01`);
  };

  const pickDate = (ymd: string) => {
    setSelectedYmd(ymd);
    if (ymd.slice(0, 7) !== calMonth) setCalMonth(ymd.slice(0, 7));
  };

  const openAddSchedule = () => {
    if (!detail) return;
    if (!canEditSite(detail.role)) {
      notify('현장 관리자만 일정을 추가할 수 있어요');
      return;
    }
    setSchEditing(null);
    setSchForm({ ...EMPTY_SCHEDULE_FORM, workDate: selectedYmd || todayYmd });
    setSchError(null);
    setSchSheetOpen(true);
  };

  const openEditSchedule = (s: SiteSchedule) => {
    setSchEditing(s);
    setSchForm(scheduleFormFromSchedule(s));
    setSchError(null);
    setSchSheetOpen(true);
  };

  const saveSchedule = async () => {
    if (!detail) return;
    const token = getStoredToken();
    if (!token) return;
    const checked = validateScheduleForm(schForm, selectedYmd || todayYmd);
    if (!checked.ok || !checked.payload) {
      setSchError(checked.error ?? '입력한 내용을 다시 확인해 주세요.');
      return;
    }
    setSchBusy(true);
    setSchError(null);
    try {
      if (schEditing) {
        const res = await apiUpdateSiteSchedule(token, detail.id, schEditing.id, checked.payload);
        setSchedules((prev) => prev.map((x) => (x.id === res.schedule.id ? res.schedule : x)));
        notify('일정을 수정했어요');
      } else {
        const res = await apiCreateSiteSchedule(token, detail.id, checked.payload);
        setSchedules((prev) => [...prev, res.schedule]);
        setDetail((d) => (d ? { ...d, schedule_count: (d.schedule_count ?? 0) + 1 } : d));
        notify('일정을 추가했어요');
      }
      setSchSheetOpen(false);
      setSchEditing(null);
      pickDate(checked.payload.work_date);
    } catch (err) {
      setSchError(err instanceof ApiClientError ? err.message : '일정을 저장하지 못했어요.');
    } finally {
      setSchBusy(false);
    }
  };

  const cycleScheduleStatus = async (s: SiteSchedule) => {
    if (!detail) return;
    if (!canToggleSchedule) {
      notify('현장 관리자와 작업자만 일정 상태를 바꿀 수 있어요');
      return;
    }
    const token = getStoredToken();
    if (!token) return;
    const next = nextScheduleStatus(s.status);
    const prevStatus = s.status;
    setSchedules((prev) => prev.map((x) => (x.id === s.id ? { ...x, status: next } : x)));
    try {
      const res = await apiUpdateSiteSchedule(token, detail.id, s.id, { status: next });
      setSchedules((prev) => prev.map((x) => (x.id === res.schedule.id ? res.schedule : x)));
    } catch (err) {
      setSchedules((prev) => prev.map((x) => (x.id === s.id ? { ...x, status: prevStatus } : x)));
      notify(err instanceof ApiClientError ? err.message : '일정 상태를 바꾸지 못했어요.');
    }
  };

  const confirmDeleteSchedule = async () => {
    if (!detail || !schDeleteTarget) return;
    const token = getStoredToken();
    if (!token) return;
    setSchBusy(true);
    try {
      await apiDeleteSiteSchedule(token, detail.id, schDeleteTarget.id);
      setSchedules((prev) => prev.filter((x) => x.id !== schDeleteTarget.id));
      setDetail((d) => (d ? { ...d, schedule_count: Math.max(0, (d.schedule_count ?? 1) - 1) } : d));
      notify('일정을 삭제했어요');
      setSchDeleteTarget(null);
    } catch (err) {
      notify(err instanceof ApiClientError ? err.message : '일정을 삭제하지 못했어요.');
    } finally {
      setSchBusy(false);
    }
  };

  const openPreset = () => {
    if (!detail) return;
    if (!canEditSite(detail.role)) {
      notify('현장 관리자만 기본 일정을 채울 수 있어요');
      return;
    }
    setPresetStart(detail.start_date || selectedYmd || todayYmd);
    setPresetError(null);
    setPresetOpen(true);
  };

  const applyPreset = async () => {
    if (!detail) return;
    const token = getStoredToken();
    if (!token) return;
    const norm = normalizeSiteDateInput(presetStart, todayYmd);
    if (!norm.ok || !norm.value) {
      setPresetError(norm.error ?? '시작일을 2026-12-29 처럼 입력해 주세요.');
      return;
    }
    setSchBusy(true);
    setPresetError(null);
    try {
      const res = await apiCreateSiteSchedulePreset(token, detail.id, norm.value, schedules.length > 0);
      setSchedules(res.schedules ?? []);
      setDetail((d) => (d ? { ...d, schedule_count: res.created } : d));
      setPresetOpen(false);
      const first = res.schedules?.[0];
      if (first) pickDate(first.work_date);
      notify(`공정 21종 일정 ${res.created}개를 채웠어요`);
    } catch (err) {
      setPresetError(err instanceof ApiClientError ? err.message : '기본 일정을 채우지 못했어요.');
    } finally {
      setSchBusy(false);
    }
  };

  /* ── 돈 · 자재 · 원장 (3단계 · 관리자) ── */
  const openQuote = () => {
    if (!detail) return;
    if (!canEditSite(detail.role)) {
      notify('현장 관리자만 견적 금액을 넣을 수 있어요');
      return;
    }
    setQuoteInput(detail.quote_amount ? String(detail.quote_amount) : '');
    setQuoteError(null);
    setQuoteOpen(true);
  };

  const saveQuote = async () => {
    if (!detail) return;
    const token = getStoredToken();
    if (!token) return;
    const parsed = parseQuoteAmountInput(quoteInput);
    if (!parsed.ok) {
      setQuoteError(parsed.error);
      return;
    }
    setMoneyBusy(true);
    setQuoteError(null);
    try {
      const res = await apiUpdateSite(token, detail.id, { quote_amount: parsed.value });
      setDetail(res.site);
      setQuoteOpen(false);
      notify(parsed.value === null ? '견적 금액을 지웠어요' : '견적 금액을 저장했어요');
      if (res.site.role === 'owner') void loadMoney(token, detail.id);
    } catch (err) {
      setQuoteError(err instanceof ApiClientError ? err.message : '견적 금액을 저장하지 못했어요.');
    } finally {
      setMoneyBusy(false);
    }
  };

  const openAddMaterial = () => {
    if (!detail) return;
    if (!canEditSite(detail.role)) {
      notify('현장 관리자만 자재 발주를 추가할 수 있어요');
      return;
    }
    setMatEditing(null);
    setMatForm({ ...EMPTY_MATERIAL_FORM, arrivalDate: selectedYmd || todayYmd });
    setMatError(null);
    setMatSheetOpen(true);
  };

  const openEditMaterial = (m: SiteMaterialView) => {
    if (!detail || !canEditSite(detail.role)) return;
    setMatEditing(m);
    setMatForm(materialFormFromMaterial(m));
    setMatError(null);
    setMatSheetOpen(true);
  };

  const saveMaterial = async () => {
    if (!detail) return;
    const token = getStoredToken();
    if (!token) return;
    const owner = detail.role === 'owner';
    const checked = validateMaterialForm(matForm, { owner, todayYmd: selectedYmd || todayYmd });
    if (!checked.ok || !checked.payload) {
      setMatError(checked.error ?? '입력한 내용을 다시 확인해 주세요.');
      return;
    }
    setMoneyBusy(true);
    setMatError(null);
    try {
      if (matEditing) {
        const res = await apiUpdateSiteMaterial(token, detail.id, matEditing.id, checked.payload);
        setMaterials((prev) => prev.map((x) => (x.id === res.material.id ? { ...x, ...res.material } : x)));
        notify('자재 발주를 수정했어요');
      } else {
        const res = await apiCreateSiteMaterial(token, detail.id, checked.payload);
        setMaterials((prev) => [res.material, ...prev]);
        notify('자재 발주를 추가했어요');
      }
      setMatSheetOpen(false);
      setMatEditing(null);
      if (owner) void loadMoney(token, detail.id);
      else void loadWorkerMaterials(token, detail.id);
    } catch (err) {
      setMatError(err instanceof ApiClientError ? err.message : '자재 발주를 저장하지 못했어요.');
    } finally {
      setMoneyBusy(false);
    }
  };

  const cycleMaterialStatus = async (m: SiteMaterialView) => {
    if (!detail) return;
    if (!canToggleMaterialStatus(detail.role)) return;
    const token = getStoredToken();
    if (!token) return;
    const next = nextMaterialStatus(m.status);
    const prevStatus = normalizeMaterialStatus(m.status);
    setMaterials((list) => list.map((x) => (x.id === m.id ? { ...x, status: next } : x)));
    try {
      const res = await apiUpdateSiteMaterial(token, detail.id, m.id, { status: next });
      setMaterials((list) => list.map((x) => (x.id === res.material.id ? { ...x, ...res.material } : x)));
      if (detail.role === 'owner') void loadMoney(token, detail.id);
    } catch (err) {
      setMaterials((list) => list.map((x) => (x.id === m.id ? { ...x, status: prevStatus } : x)));
      notify(err instanceof ApiClientError ? err.message : '자재 상태를 바꾸지 못했어요.');
    }
  };

  const confirmDeleteMaterial = async () => {
    if (!detail || !matDeleteTarget) return;
    const token = getStoredToken();
    if (!token) return;
    setMoneyBusy(true);
    try {
      await apiDeleteSiteMaterial(token, detail.id, matDeleteTarget.id);
      setMaterials((prev) => prev.filter((x) => x.id !== matDeleteTarget.id));
      notify('자재 발주를 삭제했어요');
      setMatDeleteTarget(null);
      void loadMoney(token, detail.id);
    } catch (err) {
      notify(err instanceof ApiClientError ? err.message : '자재 발주를 삭제하지 못했어요.');
    } finally {
      setMoneyBusy(false);
    }
  };

  const sortLedger = (list: SiteLedgerEntry[]) =>
    [...list].sort((a, b) => {
      const ka = a.work_date || '9999-99-99';
      const kb = b.work_date || '9999-99-99';
      if (ka !== kb) return ka < kb ? -1 : 1;
      return a.created_at - b.created_at;
    });

  const openAddLedger = () => {
    if (!detail) return;
    if (!canEditSite(detail.role)) {
      notify('현장 관리자만 돈 내역을 추가할 수 있어요');
      return;
    }
    setLedEditing(null);
    setLedForm({ ...EMPTY_LEDGER_FORM, workDate: selectedYmd || todayYmd });
    setLedError(null);
    setLedSheetOpen(true);
  };

  const openEditLedger = (e: SiteLedgerEntry) => {
    setLedEditing(e);
    setLedForm(ledgerFormFromEntry(e));
    setLedError(null);
    setLedSheetOpen(true);
  };

  const saveLedger = async () => {
    if (!detail) return;
    const token = getStoredToken();
    if (!token) return;
    const checked = validateLedgerForm(ledForm, selectedYmd || todayYmd);
    if (!checked.ok || !checked.payload) {
      setLedError(checked.error ?? '입력한 내용을 다시 확인해 주세요.');
      return;
    }
    setMoneyBusy(true);
    setLedError(null);
    try {
      if (ledEditing) {
        const res = await apiUpdateSiteLedgerEntry(token, detail.id, ledEditing.id, checked.payload);
        setLedger((prev) => sortLedger(prev.map((x) => (x.id === res.entry.id ? res.entry : x))));
        setSummary(res.summary);
        notify('돈 내역을 수정했어요');
      } else {
        const res = await apiCreateSiteLedgerEntry(token, detail.id, {
          ...checked.payload,
          kind: checked.payload.kind,
          title: checked.payload.title,
          amount: checked.payload.amount,
        });
        setLedger((prev) => sortLedger([...prev, res.entry]));
        setSummary(res.summary);
        notify('돈 내역을 추가했어요');
      }
      setLedSheetOpen(false);
      setLedEditing(null);
    } catch (err) {
      setLedError(err instanceof ApiClientError ? err.message : '돈 내역을 저장하지 못했어요.');
    } finally {
      setMoneyBusy(false);
    }
  };

  const toggleLedgerPaid = async (e: SiteLedgerEntry) => {
    if (!detail) return;
    const token = getStoredToken();
    if (!token) return;
    try {
      const res = await apiUpdateSiteLedgerEntry(token, detail.id, e.id, { paid: !e.paid });
      setLedger((prev) => prev.map((x) => (x.id === res.entry.id ? res.entry : x)));
      setSummary(res.summary);
    } catch (err) {
      notify(err instanceof ApiClientError ? err.message : '입금 상태를 바꾸지 못했어요.');
    }
  };

  const confirmDeleteLedger = async () => {
    if (!detail || !ledDeleteTarget) return;
    const token = getStoredToken();
    if (!token) return;
    setMoneyBusy(true);
    try {
      const res = await apiDeleteSiteLedgerEntry(token, detail.id, ledDeleteTarget.id);
      setLedger((prev) => prev.filter((x) => x.id !== ledDeleteTarget.id));
      setSummary(res.summary);
      notify('돈 내역을 삭제했어요');
      setLedDeleteTarget(null);
    } catch (err) {
      notify(err instanceof ApiClientError ? err.message : '돈 내역을 삭제하지 못했어요.');
    } finally {
      setMoneyBusy(false);
    }
  };

  /* ── 사람 초대 (4단계 · 관리자) ── */
  const openInvites = () => {
    if (!detail) return;
    if (detail.role !== 'owner') {
      notify('현장 관리자만 사람을 초대할 수 있어요');
      return;
    }
    setInviteRole('worker');
    setInviteError(null);
    setInviteOpen(true);
    const token = getStoredToken();
    if (token) {
      apiListSiteInvites(token, detail.id)
        .then((res) => setInvites(res.invites ?? []))
        .catch(() => setInvites([]));
    }
  };

  const createInvite = async () => {
    if (!detail) return;
    const token = getStoredToken();
    if (!token) return;
    setInviteBusy(true);
    setInviteError(null);
    try {
      const res = await apiCreateSiteInvite(token, detail.id, { role: inviteRole });
      setInvites((prev) => [res.invite, ...prev.filter((x) => x.code !== res.invite.code)]);
      notify(`${inviteRoleLabel(res.invite.role)} 초대 코드를 만들었어요`);
    } catch (err) {
      setInviteError(err instanceof ApiClientError ? err.message : '초대 코드를 만들지 못했어요.');
    } finally {
      setInviteBusy(false);
    }
  };

  const copyInviteCode = async (code: string) => {
    try {
      await Clipboard.setStringAsync(code);
      notify('초대 코드를 복사했어요');
    } catch {
      notify('복사하지 못했어요. 코드를 길게 눌러 복사해 주세요');
    }
  };

  const shareInviteCode = async (inv: SiteInvite) => {
    if (!detail) return;
    try {
      await Share.share({
        message: `라임 현장 「${detail.title}」에 초대해요.\n앱 마이 → 내 달력 또는 현장 노트 → 코드로 합류 에서 아래 코드를 입력해 주세요.\n\n초대 코드: ${inv.code}`,
      });
    } catch {
      /* 공유 시트를 닫으면 아무 일도 안 한다 */
    }
  };

  const revokeInvite = async (code: string) => {
    if (!detail) return;
    const token = getStoredToken();
    if (!token) return;
    setInviteBusy(true);
    try {
      await apiRevokeSiteInvite(token, detail.id, code);
      setInvites((prev) => prev.filter((x) => x.code !== code));
      notify('초대 코드를 폐기했어요');
    } catch (err) {
      notify(err instanceof ApiClientError ? err.message : '초대 코드를 폐기하지 못했어요.');
    } finally {
      setInviteBusy(false);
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
  /** 이 현장에 연결된 「3D 라이다」 저장분 (기기 로컬 · 빌드 30) */
  const siteLocalScans = saved3dScansForSite(localScans, detail.id);

  const renderSplatList = () => (
    <View>
      {detail.splats.length === 0 && siteLocalScans.length === 0 ? (
        <View style={styles.emptyInline}>
          <Text style={styles.emptyInlineText}>아직 붙인 3D 스캔이 없어요</Text>
        </View>
      ) : null}
      {detail.splats.map((s) => (
        <SiteSplatRow
          key={s.job_id}
          splat={s}
          onOpen={() => openViewer(s.job_id)}
          onDetach={canAttach ? () => setDetachTarget(s) : undefined}
        />
      ))}
      {/* 빌드 30: 「3D 라이다」에서 이 현장을 체크해 저장한 3D (기기 로컬) — 누르면 「3D로 보기」 뷰어 */}
      {siteLocalScans.length > 0 ? (
        <View style={{ marginTop: detail.splats.length > 0 ? 10 : 0 }}>
          <Saved3dList
            items={siteLocalScans}
            onOpen={openLocalScan}
            onDelete={canAttach ? confirmDeleteLocalScan : undefined}
            heading={`3D 라이다 ${siteLocalScans.length}개 · 이 기기에 저장됨`}
          />
        </View>
      ) : null}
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

            {/* ── 일정 (2단계) ── */}
            {tab === 'schedule' ? (
              <View>
                <MonthCalendar
                  month={calMonth}
                  todayYmd={todayYmd}
                  selectedYmd={selectedYmd}
                  dayCounts={dayCounts}
                  onChangeMonth={moveMonth}
                  onSelectDate={pickDate}
                />

                <View style={styles.schHeadRow}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.schDayTitle} numberOfLines={1}>
                      {formatYmdWithWeekday(selectedYmd)}
                    </Text>
                    <Text style={styles.schDaySub} numberOfLines={1}>
                      {selectedDaySchedules.length > 0 ? `일정 ${selectedDaySchedules.length}개` : '이 날은 일정이 없어요'}
                    </Text>
                  </View>
                  {canEditSchedule ? (
                    <PressableScale
                      onPress={openAddSchedule}
                      haptic="medium"
                      pressedScale={0.95}
                      style={styles.addPill}
                      accessibilityRole="button"
                      accessibilityLabel="일정 추가">
                      <Ionicons name="add" size={18} color={GLASS.onLime} />
                      <Text style={styles.addPillText}>일정</Text>
                    </PressableScale>
                  ) : null}
                </View>

                {schedulesError ? (
                  <GlassCard style={styles.errorCardSm}>
                    <Text style={styles.errorText}>{schedulesError}</Text>
                    <PressableScale
                      onPress={() => {
                        const t = getStoredToken();
                        if (t && detail) void loadSchedules(t, detail.id);
                      }}
                      haptic="light"
                      style={styles.retryBtn}>
                      <Text style={styles.retryText}>다시 불러오기</Text>
                    </PressableScale>
                  </GlassCard>
                ) : null}

                {selectedDaySchedules.map((s) => (
                  <ScheduleCard
                    key={s.id}
                    schedule={s}
                    canEdit={canEditSchedule}
                    canToggle={canToggleSchedule}
                    busy={schBusy}
                    onToggleStatus={() => void cycleScheduleStatus(s)}
                    onEdit={() => openEditSchedule(s)}
                    onDelete={() => setSchDeleteTarget(s)}
                  />
                ))}

                {selectedDaySchedules.length === 0 && schedules.length > 0 ? (
                  <View style={styles.emptyInline}>
                    <Text style={styles.emptyInlineText}>
                      이 날에는 일정이 없어요. 달력에서 다른 날짜를 누르거나 ＋ 일정으로 추가해 보세요.
                    </Text>
                  </View>
                ) : null}

                {schedules.length === 0 ? (
                  <GlassCard style={styles.presetCard}>
                    <Ionicons name="calendar-number-outline" size={30} color={GLASS.lime} />
                    <Text style={styles.soonTitle}>아직 이 현장에 일정이 없어요</Text>
                    <Text style={styles.soonSub}>
                      공정 21종(보양 → 철거 → … → 청소)을 시작일부터 순서대로 한 번에 채울 수 있어요.
                    </Text>
                    {canEditSchedule ? (
                      <PrimaryButton
                        label={`공정 21종 기본 일정 채우기 (${SCHEDULE_PRESET_COUNT}개 · ${SCHEDULE_PRESET_TOTAL_DAYS}일)`}
                        onPress={openPreset}
                        style={{ marginTop: 6, alignSelf: 'stretch' }}
                      />
                    ) : (
                      <Text style={styles.moneyNote}>현장 관리자가 일정을 추가하면 여기에 보여요.</Text>
                    )}
                  </GlassCard>
                ) : (
                  <Text style={styles.schFootNote}>
                    전체 {schedules.length}개 · 할 일 {scheduleCounts.todo} · 진행 중 {scheduleCounts.doing} · 완료{' '}
                    {scheduleCounts.done}
                    {canToggleSchedule ? ' · 카드를 누르면 상태가 바뀌어요' : ''}
                  </Text>
                )}
              </View>
            ) : null}

            {/* ── 자료 ── */}
            {tab === 'files' ? (
              <View>
                <SiteSectionTitle>3D 스캔</SiteSectionTitle>
                {renderSplatList()}

                {canSeeMaterials(detail.role) ? (
                  <>
                    <View style={{ height: 10 }} />
                    <SiteSectionTitle>자재 발주 {materials.length}건</SiteSectionTitle>
                    {materials.length === 0 ? (
                      <View style={styles.emptyInline}>
                        <Text style={styles.emptyInlineText}>
                          {detail.role === 'owner'
                            ? '아직 등록한 자재 발주가 없어요. 돈 탭에서 추가해 보세요.'
                            : '아직 등록된 자재 발주가 없어요'}
                        </Text>
                      </View>
                    ) : (
                      materials.map((m) => (
                        <MaterialRow
                          key={m.id}
                          material={m}
                          showPrice={detail.role === 'owner'}
                          canEdit={false}
                          canToggle={canToggleMaterialStatus(detail.role)}
                          busy={moneyBusy}
                          warning={materialArrivalWarning(m, schedules)}
                          onToggleStatus={() => void cycleMaterialStatus(m)}
                        />
                      ))
                    )}
                    {detail.role === 'worker' ? (
                      <Text style={styles.moneyNote}>
                        자재 이름 · 도착일 · 입고 확인만 보여요. 단가·금액·거래처는 관리자만 봐요.
                      </Text>
                    ) : null}
                  </>
                ) : null}

                <View style={{ height: 10 }} />
                <SiteSectionTitle>도면 · 견적서 · 사진</SiteSectionTitle>
                <SitePlaceholderRow icon="map-outline" title="도면" hint="실측 도면 · AR 줄자 · 문서 스캔" />
                <SitePlaceholderRow icon="document-text-outline" title="견적서" hint="발행한 견적서" />
                <SitePlaceholderRow icon="images-outline" title="사진" hint="현장 사진 · 작업 기록" />
              </View>
            ) : null}

            {/* ── 돈 (관리자만 · 3단계) ── */}
            {tab === 'money' && detail.can_see_money ? (
              <View>
                <MoneySummaryGrid summary={summary} />

                <PressableScale
                  onPress={openQuote}
                  haptic="light"
                  pressedScale={0.98}
                  style={styles.quoteRow}
                  accessibilityRole="button"
                  accessibilityLabel="견적 금액 수정">
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.quoteLabel}>견적 금액</Text>
                    <Text style={styles.quoteValue} numberOfLines={1}>
                      {detail.quote_amount !== null && detail.quote_amount !== undefined
                        ? formatWon(detail.quote_amount)
                        : '아직 없어요 · 눌러서 입력'}
                    </Text>
                  </View>
                  <Ionicons name="create-outline" size={18} color={GLASS.lime} />
                </PressableScale>

                {moneyError ? (
                  <GlassCard style={styles.errorCardSm}>
                    <Text style={styles.errorText}>{moneyError}</Text>
                  </GlassCard>
                ) : null}

                <SiteSectionTitle
                  right={
                    <PressableScale
                      onPress={openAddMaterial}
                      haptic="light"
                      pressedScale={0.95}
                      style={styles.smallAddBtn}
                      accessibilityRole="button"
                      accessibilityLabel="자재 발주 추가">
                      <Ionicons name="add" size={15} color={GLASS.lime} />
                      <Text style={styles.smallAddText}>발주 추가</Text>
                    </PressableScale>
                  }>
                  자재 발주 {materials.length}건
                </SiteSectionTitle>
                {materials.length === 0 ? (
                  <View style={styles.emptyInline}>
                    <Text style={styles.emptyInlineText}>
                      아직 자재 발주가 없어요. 타일·수전 같은 발주를 넣으면 지출에 바로 잡혀요.
                    </Text>
                  </View>
                ) : (
                  materials.map((m) => (
                    <MaterialRow
                      key={m.id}
                      material={m}
                      showPrice
                      canEdit
                      canToggle
                      busy={moneyBusy}
                      warning={materialArrivalWarning(m, schedules)}
                      onToggleStatus={() => void cycleMaterialStatus(m)}
                      onEdit={() => openEditMaterial(m)}
                      onDelete={() => setMatDeleteTarget(m)}
                    />
                  ))
                )}

                <View style={{ height: 6 }} />
                <SiteSectionTitle
                  right={
                    <PressableScale
                      onPress={openAddLedger}
                      haptic="light"
                      pressedScale={0.95}
                      style={styles.smallAddBtn}
                      accessibilityRole="button"
                      accessibilityLabel="돈 내역 추가">
                      <Ionicons name="add" size={15} color={GLASS.lime} />
                      <Text style={styles.smallAddText}>내역 추가</Text>
                    </PressableScale>
                  }>
                  일당 · 입금 · 지출 {ledger.length}건
                </SiteSectionTitle>
                {ledger.length === 0 ? (
                  <View style={styles.emptyInline}>
                    <Text style={styles.emptyInlineText}>
                      아직 돈 내역이 없어요. 일당·운반비·발주자 입금을 넣으면 예상 이익이 자동으로 계산돼요.
                    </Text>
                  </View>
                ) : (
                  ledger.map((e) => (
                    <LedgerRow
                      key={e.id}
                      entry={e}
                      canTogglePaid
                      canEdit
                      busy={moneyBusy}
                      onTogglePaid={() => void toggleLedgerPaid(e)}
                      onEdit={() => openEditLedger(e)}
                      onDelete={() => setLedDeleteTarget(e)}
                    />
                  ))
                )}

                <Text style={styles.moneyNote}>
                  예상 이익 = 견적 금액 − 지출(자재 + 인건비 + 기타). 이 돈 탭은 현장 관리자에게만 보여요.
                </Text>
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
            {editable ? (
              <MenuRow
                icon="person-add-outline"
                title="사람 초대"
                hint="초대 코드로 작업자 · 발주자 계정을 들여요"
                onPress={() => openFromMenu(openInvites)}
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

        {/* 일정 추가 / 편집 (2단계) */}
        <BottomSheet
          visible={schSheetOpen}
          onClose={() => {
            if (!schBusy) {
              setSchSheetOpen(false);
              setSchEditing(null);
            }
          }}
          title={schEditing ? '일정 편집' : '일정 추가'}
          subtitle={schEditing ? `${formatYmdWithWeekday(schEditing.work_date)} · ${detail.title}` : `「${detail.title}」에 일정을 넣어요`}
          glass
          footer={
            <View style={styles.sheetFooter}>
              <GhostButton
                label="취소"
                onPress={() => {
                  setSchSheetOpen(false);
                  setSchEditing(null);
                }}
                disabled={schBusy}
                style={{ flex: 1 }}
              />
              <PrimaryButton
                label={schBusy ? '저장 중…' : schEditing ? '저장' : '추가'}
                onPress={() => void saveSchedule()}
                disabled={schBusy}
                style={{ flex: 1.4 }}
              />
            </View>
          }>
          <ScheduleFormFields
            values={schForm}
            onChange={(patch) => {
              setSchForm((prev) => ({ ...prev, ...patch }));
              if (schError) setSchError(null);
            }}
            error={schError}
          />
        </BottomSheet>

        {/* 공정 21종 기본 일정 채우기 */}
        <BottomSheet
          visible={presetOpen}
          onClose={() => {
            if (!schBusy) setPresetOpen(false);
          }}
          title="공정 21종 기본 일정 채우기"
          subtitle="시작일부터 공사 순서대로 21개 공정을 차례로 배치해요"
          glass
          footer={
            <View style={styles.sheetFooter}>
              <GhostButton label="취소" onPress={() => setPresetOpen(false)} disabled={schBusy} style={{ flex: 1 }} />
              <PrimaryButton
                label={schBusy ? '채우는 중…' : schedules.length > 0 ? '기존 일정 지우고 채우기' : '채우기'}
                onPress={() => void applyPreset()}
                disabled={schBusy}
                style={{ flex: 1.4 }}
              />
            </View>
          }>
          <View style={{ gap: 14 }}>
            <SiteField label="시작일" required>
              <SiteTextInput
                value={presetStart}
                onChangeText={(t) => {
                  setPresetStart(t);
                  if (presetError) setPresetError(null);
                }}
                placeholder="2027-01-04"
                maxLength={10}
                accessibilityLabel="기본 일정 시작일"
              />
            </SiteField>
            <SiteFormHint>
              보양 → 철거 → 폐기물 → 설비 → 전기 → … → 청소 · 총 {SCHEDULE_PRESET_COUNT}개 · {SCHEDULE_PRESET_TOTAL_DAYS}일
            </SiteFormHint>
            {presetPreview ? (
              <View style={styles.presetPreview}>
                <Text style={styles.presetPreviewTitle}>
                  {presetPreview.start} ~ {presetPreview.end}
                </Text>
                {presetPreview.first.map((p) => (
                  <Text key={p.process_code} style={styles.presetPreviewRow}>
                    · {p.title} {p.work_date.slice(5)}{p.end_date ? ` ~ ${p.end_date.slice(5)}` : ''}
                  </Text>
                ))}
                <Text style={styles.presetPreviewDim}>… 마지막 청소 일정까지 차례로 배치</Text>
              </View>
            ) : null}
            {schedules.length > 0 ? (
              <SiteFormHint>이 현장에는 이미 일정이 {schedules.length}개 있어요. 채우기를 누르면 기존 일정을 지우고 다시 채워요.</SiteFormHint>
            ) : null}
            <SiteFormError text={presetError} />
          </View>
        </BottomSheet>

        {/* 일정 삭제 확인 */}
        <ConfirmSheet
          visible={!!schDeleteTarget}
          title="이 일정을 삭제할까요?"
          message={schDeleteTarget ? `「${schDeleteTarget.title}」 · ${formatYmdWithWeekday(schDeleteTarget.work_date)}` : undefined}
          confirmLabel="삭제"
          busy={schBusy}
          onConfirm={() => void confirmDeleteSchedule()}
          onClose={() => {
            if (!schBusy) setSchDeleteTarget(null);
          }}
        />

        {/* 견적 금액 입력 (3단계) */}
        <BottomSheet
          visible={quoteOpen}
          onClose={() => {
            if (!moneyBusy) setQuoteOpen(false);
          }}
          title="견적 금액"
          subtitle="이 현장의 견적 금액 — 받을 돈으로 잡혀요"
          glass
          footer={
            <View style={styles.sheetFooter}>
              <GhostButton label="취소" onPress={() => setQuoteOpen(false)} disabled={moneyBusy} style={{ flex: 1 }} />
              <PrimaryButton
                label={moneyBusy ? '저장 중…' : '저장'}
                onPress={() => void saveQuote()}
                disabled={moneyBusy}
                style={{ flex: 1.4 }}
              />
            </View>
          }>
          <View style={{ gap: 14 }}>
            <SiteField label="견적 금액 (원)">
              <SiteTextInput
                value={quoteInput}
                onChangeText={(t) => {
                  setQuoteInput(t.replace(/[^0-9]/g, ''));
                  if (quoteError) setQuoteError(null);
                }}
                placeholder="9800000"
                keyboardType="number-pad"
                maxLength={12}
                accessibilityLabel="견적 금액"
              />
            </SiteField>
            <SiteFormHint>비워 두고 저장하면 견적 금액을 지워요. 예: 9,800,000원 → 9800000</SiteFormHint>
            <SiteFormError text={quoteError} />
          </View>
        </BottomSheet>

        {/* 자재 발주 추가 / 편집 */}
        <BottomSheet
          visible={matSheetOpen}
          onClose={() => {
            if (!moneyBusy) {
              setMatSheetOpen(false);
              setMatEditing(null);
            }
          }}
          title={matEditing ? '자재 발주 편집' : '자재 발주 추가'}
          subtitle={matEditing ? matEditing.name : `「${detail.title}」에 자재를 발주해요`}
          glass
          footer={
            <View style={styles.sheetFooter}>
              <GhostButton
                label="취소"
                onPress={() => {
                  setMatSheetOpen(false);
                  setMatEditing(null);
                }}
                disabled={moneyBusy}
                style={{ flex: 1 }}
              />
              <PrimaryButton
                label={moneyBusy ? '저장 중…' : matEditing ? '저장' : '추가'}
                onPress={() => void saveMaterial()}
                disabled={moneyBusy}
                style={{ flex: 1.4 }}
              />
            </View>
          }>
          <MaterialFormFields
            values={matForm}
            onChange={(patch) => {
              setMatForm((prev) => ({ ...prev, ...patch }));
              if (matError) setMatError(null);
            }}
            error={matError}
            owner={detail.role === 'owner'}
          />
        </BottomSheet>

        {/* 자재 삭제 확인 */}
        <ConfirmSheet
          visible={!!matDeleteTarget}
          title="이 자재 발주를 삭제할까요?"
          message={matDeleteTarget ? `${matDeleteTarget.name}${matDeleteTarget.amount !== undefined ? ` · ${formatWon(matDeleteTarget.amount)}` : ''}` : undefined}
          confirmLabel="삭제"
          busy={moneyBusy}
          onConfirm={() => void confirmDeleteMaterial()}
          onClose={() => {
            if (!moneyBusy) setMatDeleteTarget(null);
          }}
        />

        {/* 돈 내역 추가 / 편집 */}
        <BottomSheet
          visible={ledSheetOpen}
          onClose={() => {
            if (!moneyBusy) {
              setLedSheetOpen(false);
              setLedEditing(null);
            }
          }}
          title={ledEditing ? '돈 내역 편집' : '돈 내역 추가'}
          subtitle="일당 · 발주자 입금 · 기타 지출을 이 현장에 기록해요"
          glass
          footer={
            <View style={styles.sheetFooter}>
              <GhostButton
                label="취소"
                onPress={() => {
                  setLedSheetOpen(false);
                  setLedEditing(null);
                }}
                disabled={moneyBusy}
                style={{ flex: 1 }}
              />
              <PrimaryButton
                label={moneyBusy ? '저장 중…' : ledEditing ? '저장' : '추가'}
                onPress={() => void saveLedger()}
                disabled={moneyBusy}
                style={{ flex: 1.4 }}
              />
            </View>
          }>
          <LedgerFormFields
            values={ledForm}
            onChange={(patch) => {
              setLedForm((prev) => ({ ...prev, ...patch }));
              if (ledError) setLedError(null);
            }}
            error={ledError}
            todayHint={selectedYmd || todayYmd}
            members={detail.members}
          />
        </BottomSheet>

        {/* 돈 내역 삭제 확인 */}
        <ConfirmSheet
          visible={!!ledDeleteTarget}
          title="이 돈 내역을 삭제할까요?"
          message={ledDeleteTarget ? `${ledDeleteTarget.title} · ${formatWon(ledDeleteTarget.amount)}` : undefined}
          confirmLabel="삭제"
          busy={moneyBusy}
          onConfirm={() => void confirmDeleteLedger()}
          onClose={() => {
            if (!moneyBusy) setLedDeleteTarget(null);
          }}
        />

        {/* 사람 초대 — 초대 코드 (4단계 · 관리자) */}
        <BottomSheet
          visible={inviteOpen}
          onClose={() => {
            if (!inviteBusy) setInviteOpen(false);
          }}
          title="사람 초대"
          subtitle={`「${detail.title}」에 초대 코드로 작업자 · 발주자를 들여요`}
          glass>
          <View style={{ gap: 12 }}>
            <SiteSectionTitle>초대 역할 고르기</SiteSectionTitle>
            <View style={{ gap: 8 }}>
              {(['worker', 'client'] as InviteRole[]).map((r) => {
                const on = inviteRole === r;
                return (
                  <PressableScale
                    key={r}
                    onPress={() => setInviteRole(r)}
                    haptic="selection"
                    pressedScale={0.98}
                    style={[styles.roleOption, on && styles.roleOptionOn]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`${inviteRoleLabel(r)} 초대 코드 만들기`}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.roleOptionTitle, on && { color: GLASS.lime }]}>{inviteRoleLabel(r)}</Text>
                      <Text style={styles.roleOptionHint}>
                        {r === 'worker'
                          ? '일정 체크 · 자재 입고확인 · 3D 스캔 붙이기 (돈 탭은 안 보여요)'
                          : '일정 · 진행 상황 보기 (돈 탭 · 자재 단가는 안 보여요)'}
                      </Text>
                    </View>
                    {on ? <Ionicons name="checkmark-circle" size={22} color={GLASS.lime} /> : null}
                  </PressableScale>
                );
              })}
            </View>

            <PrimaryButton
              label={inviteBusy ? '만드는 중…' : `${inviteRoleLabel(inviteRole)} 초대 코드 만들기`}
              onPress={() => void createInvite()}
              disabled={inviteBusy}
            />
            <SiteFormError text={inviteError} />
            <SiteFormHint>
              초대 코드는 7일 동안 쓸 수 있어요. 상대가 자기 계정으로 로그인한 뒤 현장 목록의 「코드로 합류」에 코드를 넣으면 이 현장에 들어와요.
            </SiteFormHint>

            <SiteSectionTitle>활성 초대 코드 {invites.length}개</SiteSectionTitle>
            {invites.length === 0 ? (
              <View style={styles.emptyInline}>
                <Text style={styles.emptyInlineText}>아직 활성 초대 코드가 없어요. 위에서 역할을 고르고 만들어 보세요.</Text>
              </View>
            ) : (
              invites.map((inv) => (
                <InviteRow
                  key={inv.code}
                  invite={inv}
                  busy={inviteBusy}
                  onCopy={() => void copyInviteCode(inv.code)}
                  onShare={() => void shareInviteCode(inv)}
                  onRevoke={() => void revokeInvite(inv.code)}
                />
              ))
            )}

            <SiteSectionTitle>참여 멤버 {detail.members.length}명</SiteSectionTitle>
            {detail.members.map((m) => (
              <View key={m.user_id} style={styles.memberRow}>
                <View style={styles.memberDot} />
                <Text style={styles.memberName} numberOfLines={1}>
                  {m.user_name || '이름 없음'}
                </Text>
                <View style={styles.memberRoleTag}>
                  <Text style={styles.memberRoleText}>{SITE_ROLE_LABELS[m.role]}</Text>
                </View>
              </View>
            ))}
          </View>
        </BottomSheet>

        {/* 빌드 30: 앱 안 3D 뷰어 — 이 현장에 연결된 「3D 라이다」 저장분을 다시 연다 */}
        <OnDevice3DViewerModal
          target={viewer3d}
          onClose={() => setViewer3d(null)}
          onUpdated={(item) => {
            setViewer3d((prev) => (prev ? { ...prev, saved: item } : prev));
            void refreshLocalScans();
          }}
          onDeleted={() => void refreshLocalScans()}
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
  content: { paddingHorizontal: 16, paddingTop: 8, width: '100%', maxWidth: 900, alignSelf: 'center' },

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

  /* ── 일정 (2단계) ── */
  schHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  schDayTitle: {
    fontSize: 18.5,
    lineHeight: 24,
    fontWeight: '900',
    letterSpacing: -0.3,
    color: GLASS.text,
  },
  schDaySub: {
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
  schFootNote: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '600',
    color: GLASS.text4,
    textAlign: 'center',
    marginTop: 6,
    paddingHorizontal: 8,
  },
  presetCard: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 18,
    gap: 8,
    marginTop: 4,
  },
  presetPreview: {
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
    gap: 3,
  },
  presetPreviewTitle: {
    fontSize: 15.5,
    lineHeight: 21,
    fontWeight: '800',
    color: GLASS.lime,
    marginBottom: 3,
  },
  presetPreviewRow: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '700',
    color: GLASS.text2,
  },
  presetPreviewDim: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    color: GLASS.text4,
    marginTop: 2,
  },
  errorCardSm: {
    marginBottom: 10,
    gap: 8,
    alignItems: 'flex-start',
  },
  errorText: {
    fontSize: 14,
    lineHeight: 19,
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

  /* ── 돈 (3단계) ── */
  quoteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 16,
    backgroundColor: GLASS.cardStrong,
    borderWidth: 1,
    borderColor: GLASS.border,
    marginBottom: 12,
  },
  quoteLabel: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
    color: GLASS.text3,
  },
  quoteValue: {
    fontSize: 16.5,
    lineHeight: 22,
    fontWeight: '800',
    color: GLASS.text,
    marginTop: 2,
  },
  smallAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    minHeight: 34,
    paddingHorizontal: 11,
    borderRadius: 12,
    backgroundColor: GLASS.limeDim,
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.30)',
  },
  smallAddText: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '800',
    color: GLASS.lime,
  },

  /* ── 사람 초대 (4단계) ── */
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: GLASS.card,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  memberDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: GLASS.lime,
  },
  memberName: {
    flex: 1,
    minWidth: 0,
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '800',
    color: GLASS.text,
  },
  memberRoleTag: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  memberRoleText: {
    fontSize: 12,
    lineHeight: 15,
    fontWeight: '800',
    color: GLASS.text3,
  },
});
