import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type KeyboardEvent,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiClientError, apiCreateSite, apiListSites, getStoredToken } from '@/api/client';
import { PressableScale } from '@/components/PressableScale';
import {
  formatSaved3dSizeLine,
  formatSaved3dTriangles,
  formatStartPoseProp,
  sanitizeNewSiteName,
  saved3dSitesLine,
  viewer3dErrorText,
  type Saved3dScan,
  type StartPose6,
} from '@/domain/lidar3dSaved';
import { deleteSaved3dScan, saveSaved3dScan, updateSaved3dScanSites } from '@/domain/lidar3dSavedStorage';
import { sheetMaxHeightWithKeyboard } from '@/domain/keyboardLayout';
import { get3DViewerView, is3DViewerAvailable, type Walk3DViewerStateEvent } from '../../modules/laim-walk';
import { useApp } from '@/store/AppStore';
import { colors, radius } from '@/theme/tokens';

/**
 * OnDevice3DViewerModal — 앱 안 3D 뷰어 (빌드 30 도입 · 빌드 31에서 **1인칭 로드뷰형**으로 개편)
 *
 *  · 기본은 「안에서 보기」: 스캔을 시작한 자리(첫 카메라 프레임 · startPose)에 눈높이 1.5m 로 서서 시작한다.
 *    화면을 끌면 둘러보기(위아래 ±60°), 아래 「앞으로·뒤로」를 누르고 있으면 걷는다 — 두 손가락 위/아래로도 걷는다.
 *    (계산·카메라·천장 숨기기는 네이티브 SceneKit 뷰 Walk3DViewer · Walk3DWalkCore)
 *  · 작은 칩 「밖에서 보기」로 빌드 30의 궤도 보기(돌리기·옮기기·핀치·자동 회전)로 바꾼다. 「천장 숨기기」 칩은
 *    천장 삼각형을 가려낸 지오메트리가 만들어졌을 때만 보인다.
 *  · 위: 닫기 · 「3D로 보기」 · 크기/삼각형 요약 · 모드·천장 칩 (SafeAreaView top inset — Dynamic Island 안 겹침)
 *  · 아래: 손동작 안내 · (안에서 보기) 앞으로/뒤로 버튼 · [저장] — 누르면 「내 현장」(현장 노트 sites) 목록에서
 *    하나/여러 개 체크(또는 새 현장 이름으로 만들기) → 이 기기 저장 목록(문서 폴더 laim-3d-saved/)에 USDZ 사본·
 *    썸네일·요약·시작 자세를 남기고, 체크한 현장에도 연결한다.
 *  · 이미 저장된 항목이면 [현장 연결] · [삭제].
 *  · 저장된 항목 목록은 「3D 라이다」 도구 화면 아래쪽(및 현장 상세)에서 다시 열 수 있다.
 *
 *  props:
 *   · target: { usdz, saved? , fresh? } — saved 가 있으면 이미 저장된 항목, 없으면 방금 만든 3D
 *   · onClose · onSaved(item) · onUpdated(item) · onDeleted(id)
 */
export interface Fresh3dMeta {
  name?: string;
  summary?: string;
  sizeM?: [number, number, number] | null;
  /** 빌드 31: 스캔 시작 카메라 자세 [px,py,pz, fx,fy,fz] */
  startPose?: StartPose6 | null;
  triangles?: number | null;
  vertices?: number | null;
  frames?: number | null;
  durationMs?: number | null;
  bytes?: number | null;
}

export interface Viewer3dTarget {
  usdz: string;
  saved?: Saved3dScan | null;
  fresh?: Fresh3dMeta | null;
}

type ViewerPhase = 'loading' | 'loaded' | 'error';

export function OnDevice3DViewerModal({
  target,
  onClose,
  onSaved,
  onUpdated,
  onDeleted,
}: {
  target: Viewer3dTarget | null;
  onClose: () => void;
  onSaved?: (item: Saved3dScan) => void;
  onUpdated?: (item: Saved3dScan) => void;
  onDeleted?: (id: string) => void;
}) {
  const { notify } = useApp();
  const Viewer3D = useMemo(() => get3DViewerView(), []);
  const nativeOk = useMemo(() => is3DViewerAvailable(), []);
  const lastTargetRef = useRef<Viewer3dTarget | null>(null);
  if (target) lastTargetRef.current = target;
  const t = target ?? lastTargetRef.current;

  const [phase, setPhase] = useState<ViewerPhase>('loading');
  const [reason, setReason] = useState<string | null>(null);
  const [autoRotate, setAutoRotate] = useState(false);
  /** 빌드 31: 안에서 보기(1인칭 로드뷰 · 기본) / 밖에서 보기(궤도) */
  const [mode, setMode] = useState<'walk' | 'orbit'>('walk');
  /** 빌드 31: 천장 보이기(기본 true) / 숨기기 */
  const [showCeiling, setShowCeiling] = useState(true);
  /** 빌드 31: 누르고 있는 동안 걷기 */
  const [move, setMove] = useState<'forward' | 'back' | null>(null);
  /** 빌드 31: 천장 숨기기를 쓸 수 있는 USDZ 인지 (네이티브 onState.ceiling) */
  const [ceilingAvailable, setCeilingAvailable] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [savingBusy, setSavingBusy] = useState(false);

  const usdz = t?.usdz ?? '';

  // 새 3D 를 열 때마다 상태 초기화 — 기본은 1인칭(안에서 보기)
  useEffect(() => {
    if (!usdz) return;
    setPhase('loading');
    setReason(null);
    setAutoRotate(false);
    setMode('walk');
    setShowCeiling(true);
    setMove(null);
    setCeilingAvailable(false);
    setPickerOpen(false);
    if (!nativeOk) {
      setPhase('error');
      setReason('unsupported');
    }
  }, [usdz, nativeOk]);

  // 모달을 닫으면 걷기 정지
  useEffect(() => {
    if (!target) setMove(null);
  }, [target]);

  const onViewerState = useCallback((e: { nativeEvent: Walk3DViewerStateEvent }) => {
    const ev = e?.nativeEvent;
    if (!ev) return;
    if (ev.state === 'loaded') {
      setPhase('loaded');
      setReason(null);
      setCeilingAvailable(!!ev.ceiling);
    } else if (ev.state === 'error') {
      setPhase('error');
      setReason(ev.reason ?? null);
    } else {
      setPhase('loading');
    }
  }, []);

  const saved = t?.saved ?? null;
  const startPoseProp = formatStartPoseProp(saved ? saved.startPose : (t?.fresh?.startPose ?? null));
  const sizeLine = formatSaved3dSizeLine(saved ? saved.sizeM : (t?.fresh?.sizeM ?? null));
  const triLine = formatSaved3dTriangles(saved ? saved.triangles : (t?.fresh?.triangles ?? null));
  const headline =
    [sizeLine ? `크기 ${sizeLine}` : '', triLine ? `${triLine} 삼각형` : ''].filter(Boolean).join(' · ') ||
    saved?.summary ||
    t?.fresh?.summary ||
    '';
  const sitesLine = saved ? saved3dSitesLine(saved) : '';

  const confirmDelete = useCallback(() => {
    if (!saved) return;
    Alert.alert('저장된 3D를 지울까요?', `「${saved.name}」을 이 기기에서 지워요. 현장 노트에 연결한 것도 같이 풀려요.`, [
      { text: '취소', style: 'cancel' },
      {
        text: '지우기',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            await deleteSaved3dScan(saved.id);
            notify('저장된 3D를 지웠어요');
            onDeleted?.(saved.id);
            onClose();
          })();
        },
      },
    ]);
  }, [notify, onClose, onDeleted, saved]);

  const handleConfirmSites = useCallback(
    async (chosen: { id: string; title: string }[]) => {
      if (!t || savingBusy) return;
      setSavingBusy(true);
      try {
        if (t.saved) {
          const updated = await updateSaved3dScanSites(t.saved.id, chosen);
          if (updated) {
            notify(
              chosen.length
                ? `현장 연결을 바꿨어요 · 「${chosen.map((s) => s.title || '현장').join(' · ')}」`
                : '현장 연결을 모두 풀었어요',
            );
            onUpdated?.(updated);
          } else {
            notify('저장된 3D를 찾지 못했어요');
          }
        } else {
          const res = await saveSaved3dScan({
            sourceUsdzUri: t.usdz,
            name: t.fresh?.name,
            summary: t.fresh?.summary,
            sizeM: t.fresh?.sizeM ?? null,
            startPose: t.fresh?.startPose ?? null,
            triangles: t.fresh?.triangles ?? null,
            vertices: t.fresh?.vertices ?? null,
            frames: t.fresh?.frames ?? null,
            durationMs: t.fresh?.durationMs ?? null,
            bytes: t.fresh?.bytes ?? null,
            sites: chosen,
          });
          if (res.ok && res.item) {
            const dropNote = res.dropped && res.dropped.length ? ` · 오래된 ${res.dropped.length}개 정리` : '';
            notify(
              chosen.length
                ? `저장했어요 · 「${chosen.map((s) => s.title || '현장').join(' · ')}」에 연결${dropNote}`
                : `저장했어요 — 「3D 라이다」 아래 목록에서 다시 볼 수 있어요${dropNote}`,
            );
            onSaved?.(res.item);
          } else {
            notify(
              res.reason === 'file_missing'
                ? '3D 파일을 찾지 못해 저장하지 못했어요. 다시 만들어 주세요.'
                : '저장하지 못했어요. 한 번 더 시도해 주세요.',
            );
          }
        }
        setPickerOpen(false);
      } finally {
        setSavingBusy(false);
      }
    },
    [notify, onSaved, onUpdated, savingBusy, t],
  );

  return (
    <Modal
      visible={!!target}
      animationType="fade"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={() => {
        if (pickerOpen) setPickerOpen(false);
        else onClose();
      }}>
      <View style={styles.root}>
        <StatusBar style="light" />
        {t && Viewer3D && usdz ? (
          <Viewer3D
            url={usdz}
            autoRotate={autoRotate && mode === 'orbit'}
            mode={mode}
            startPose={startPoseProp}
            move={mode === 'walk' ? move : null}
            showCeiling={showCeiling}
            onState={onViewerState}
            style={StyleSheet.absoluteFill}
          />
        ) : null}

        {/* 로딩 · 오류 */}
        {phase === 'loading' && nativeOk ? (
          <View style={styles.centerOverlay} pointerEvents="none">
            <ActivityIndicator size="large" color={colors.lime} />
            <Text style={styles.centerTitle}>3D를 여는 중…</Text>
          </View>
        ) : null}
        {phase === 'error' ? (
          <View style={styles.centerOverlay}>
            <View style={styles.errorIcon}>
              <Ionicons name="cube-outline" size={32} color={colors.lime} />
            </View>
            <Text style={styles.centerTitle}>{viewer3dErrorText(reason)}</Text>
            <Text style={styles.centerSub}>
              {reason === 'unsupported'
                ? '「AR로 보기」는 지금도 쓸 수 있어요. 새 빌드를 설치하면 여기서 손으로 돌려 볼 수 있어요.'
                : '파일이 사라졌다면 다시 스캔해 3D를 만들어 주세요.'}
            </Text>
            <PressableScale onPress={onClose} style={styles.errorBtn} haptic="light" accessibilityLabel="닫기">
              <Text style={styles.errorBtnText}>닫기</Text>
            </PressableScale>
          </View>
        ) : null}

        {/* 상단 헤더 — SafeAreaView top inset 으로 Dynamic Island/노치를 피한다 */}
        <SafeAreaView edges={['top']} style={styles.topWrap} pointerEvents="box-none">
          <View style={styles.topBar}>
            <PressableScale
              onPress={onClose}
              style={styles.iconBtn}
              haptic="light"
              accessibilityRole="button"
              accessibilityLabel="3D 뷰어 닫기">
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </PressableScale>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title} numberOfLines={1}>
                3D로 보기
              </Text>
              <Text style={styles.subtitle} numberOfLines={2}>
                {saved ? saved.name : headline || '시작한 자리에서 둘러보세요'}
              </Text>
              {saved && headline ? (
                <Text style={styles.subtitle2} numberOfLines={1}>
                  {headline}
                </Text>
              ) : null}
            </View>
            {mode === 'orbit' ? (
              <PressableScale
                onPress={() => setAutoRotate((v) => !v)}
                style={[styles.iconBtn, autoRotate && styles.iconBtnOn]}
                haptic="light"
                accessibilityRole="button"
                accessibilityState={{ selected: autoRotate }}
                accessibilityLabel={autoRotate ? '자동 회전 끄기' : '자동 회전 켜기'}>
                <Ionicons name="sync-outline" size={20} color={autoRotate ? colors.onLime : '#FFFFFF'} />
              </PressableScale>
            ) : null}
          </View>

          {/* 빌드 31: 작은 칩 — 「밖에서 보기/안에서 보기」 모드 전환 · 「천장 숨기기」 */}
          {phase === 'loaded' ? (
            <View style={styles.chipRow} pointerEvents="box-none">
              <PressableScale
                onPress={() => {
                  setMove(null);
                  setMode((m) => {
                    const next = m === 'walk' ? 'orbit' : 'walk';
                    if (next === 'walk') setAutoRotate(false);
                    return next;
                  });
                }}
                style={[styles.chip, mode === 'orbit' && styles.chipOn]}
                haptic="light"
                accessibilityRole="button"
                accessibilityLabel={mode === 'walk' ? '밖에서 보기로 바꾸기' : '안에서 보기로 바꾸기'}>
                <Ionicons
                  name={mode === 'walk' ? 'cube-outline' : 'walk-outline'}
                  size={15}
                  color={mode === 'orbit' ? colors.onLime : '#FFFFFF'}
                />
                <Text style={[styles.chipText, mode === 'orbit' && styles.chipTextOn]}>
                  {mode === 'walk' ? '밖에서 보기' : '안에서 보기'}
                </Text>
              </PressableScale>
              {ceilingAvailable ? (
                <PressableScale
                  onPress={() => setShowCeiling((v) => !v)}
                  style={[styles.chip, !showCeiling && styles.chipOn]}
                  haptic="light"
                  accessibilityRole="button"
                  accessibilityState={{ selected: !showCeiling }}
                  accessibilityLabel={showCeiling ? '천장 숨기기' : '천장 다시 보이기'}>
                  <Ionicons
                    name={showCeiling ? 'eye-off-outline' : 'eye-outline'}
                    size={15}
                    color={!showCeiling ? colors.onLime : '#FFFFFF'}
                  />
                  <Text style={[styles.chipText, !showCeiling && styles.chipTextOn]}>
                    {showCeiling ? '천장 숨기기' : '천장 보이기'}
                  </Text>
                </PressableScale>
              ) : null}
            </View>
          ) : null}
        </SafeAreaView>

        {/* 하단 — 손동작 안내 + 걷기 버튼 + 저장/삭제 */}
        <SafeAreaView edges={['bottom']} style={styles.bottomWrap} pointerEvents="box-none">
          <View style={styles.hintRow}>
            <Ionicons name="hand-left-outline" size={14} color="rgba(255,255,255,0.78)" />
            <Text style={styles.hintText}>
              {mode === 'walk'
                ? '끌면 둘러보기 · 앞으로/뒤로는 누르고 있기'
                : '한 손가락: 돌리기 · 두 손가락: 옮기기 · 핀치: 확대·축소'}
            </Text>
          </View>

          {/* 빌드 31: 안에서 보기 — 누르고 있는 동안 걷기 (두 손가락 위/아래로도 걷는다) */}
          {mode === 'walk' && phase === 'loaded' ? (
            <View style={styles.walkRow}>
              <PressableScale
                onPressIn={() => setMove('back')}
                onPressOut={() => setMove(null)}
                style={styles.walkBtn}
                haptic="light"
                accessibilityRole="button"
                accessibilityLabel="뒤로 걷기 — 누르고 있는 동안">
                <Ionicons name="arrow-down" size={19} color="#FFFFFF" />
                <Text style={styles.walkBtnText}>뒤로</Text>
              </PressableScale>
              <PressableScale
                onPressIn={() => setMove('forward')}
                onPressOut={() => setMove(null)}
                style={[styles.walkBtn, styles.walkBtnPrimary]}
                haptic="medium"
                accessibilityRole="button"
                accessibilityLabel="앞으로 걷기 — 누르고 있는 동안">
                <Ionicons name="arrow-up" size={19} color={colors.onLime} />
                <Text style={styles.walkBtnTextPrimary}>앞으로</Text>
              </PressableScale>
            </View>
          ) : null}

          {saved ? (
            <>
              <View style={styles.rowBtns}>
                <PressableScale
                  onPress={() => setPickerOpen(true)}
                  style={styles.ghostBtn}
                  haptic="light"
                  accessibilityRole="button"
                  accessibilityLabel="현장 연결 바꾸기">
                  <Ionicons name="business-outline" size={16} color="#FFFFFF" />
                  <Text style={styles.ghostBtnText}>현장 연결</Text>
                </PressableScale>
                <PressableScale
                  onPress={confirmDelete}
                  style={styles.ghostBtn}
                  haptic="light"
                  accessibilityRole="button"
                  accessibilityLabel="저장된 3D 지우기">
                  <Ionicons name="trash-outline" size={16} color="#FF9E9E" />
                  <Text style={styles.ghostBtnDanger}>지우기</Text>
                </PressableScale>
              </View>
              <Text style={styles.savedNote} numberOfLines={2}>
                {sitesLine ? `연결한 현장: ${sitesLine}` : '연결한 현장 없음 · 「현장 연결」로 현장 노트에 붙일 수 있어요'}
              </Text>
            </>
          ) : (
            <>
              <PressableScale
                onPress={() => setPickerOpen(true)}
                style={[styles.saveBtn, phase !== 'loaded' && styles.btnOff]}
                haptic="medium"
                disabled={phase !== 'loaded'}
                accessibilityRole="button"
                accessibilityLabel="이 3D 저장하기">
                <Ionicons name="bookmark-outline" size={19} color={colors.onLime} />
                <Text style={styles.saveBtnText}>저장</Text>
              </PressableScale>
              <Text style={styles.savedNote} numberOfLines={2}>
                저장하면 「3D 라이다」 목록에 쌓이고, 체크한 현장에도 붙어요
              </Text>
            </>
          )}
        </SafeAreaView>

        {/* 현장 고르기 — 같은 Modal 안의 아래 판 (Modal 위에 Modal 을 또 띄우지 않는다) */}
        {pickerOpen && t ? (
          <SitePickerPanel
            key={`${t.usdz}-${t.saved?.id ?? 'new'}`}
            mode={t.saved ? 'edit' : 'new'}
            initialSelected={t.saved ? t.saved.siteIds : []}
            busy={savingBusy}
            onCancel={() => setPickerOpen(false)}
            onConfirm={handleConfirmSites}
          />
        ) : null}
      </View>
    </Modal>
  );
}

/* ───────────────────────── 현장 고르기 판 ───────────────────────── */

interface PickerSite {
  id: string;
  title: string;
  address?: string;
  area_pyeong?: number | null;
  role?: string;
  status?: string;
}

function roleText(role?: string): string {
  if (role === 'owner') return '관리자';
  if (role === 'worker') return '작업자';
  if (role === 'client') return '발주자';
  return '';
}

function SitePickerPanel({
  mode,
  initialSelected,
  busy,
  onCancel,
  onConfirm,
}: {
  mode: 'new' | 'edit';
  initialSelected: string[];
  busy: boolean;
  onCancel: () => void;
  onConfirm: (sites: { id: string; title: string }[]) => Promise<void> | void;
}) {
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  const [kbHeight, setKbHeight] = useState(0);
  const [loading, setLoading] = useState(true);
  const [needLogin, setNeedLogin] = useState(false);
  const [sites, setSites] = useState<PickerSite[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>(initialSelected);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);

  // iOS 키보드 높이 — 판을 키보드 위로 올리고 높이를 (화면 − 키보드) 안으로 제한한다
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const onFrame = (e: KeyboardEvent) => setKbHeight(Math.max(0, e.endCoordinates?.height ?? 0));
    const onHide = () => setKbHeight(0);
    const a = Keyboard.addListener('keyboardWillChangeFrame', onFrame);
    const b = Keyboard.addListener('keyboardWillHide', onHide);
    return () => {
      a.remove();
      b.remove();
    };
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      const token = getStoredToken();
      if (!token) {
        if (alive) {
          setNeedLogin(true);
          setLoading(false);
        }
        return;
      }
      try {
        const res = await apiListSites(token);
        if (!alive) return;
        const list = (Array.isArray(res.sites) ? res.sites : []) as unknown as PickerSite[];
        setSites(list);
      } catch (err) {
        if (!alive) return;
        if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) setNeedLogin(true);
        setLoadError(err instanceof ApiClientError ? err.message : '내 현장 목록을 불러오지 못했어요.');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const toggle = useCallback((id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    setFormError(null);
  }, []);

  const confirm = useCallback(async () => {
    if (busy || creating) return;
    setFormError(null);
    const chosen: { id: string; title: string }[] = [];
    for (const s of sites) {
      if (selected.includes(s.id)) chosen.push({ id: s.id, title: s.title });
    }
    const name = sanitizeNewSiteName(newName);
    if (name) {
      const token = getStoredToken();
      if (!token) {
        setFormError('로그인하면 새 현장을 만들 수 있어요.');
        return;
      }
      setCreating(true);
      try {
        const res = await apiCreateSite(token, { title: name });
        const created = res?.site;
        if (created?.id) {
          chosen.push({ id: created.id, title: created.title || name });
          setSites((prev) => [...prev, { id: created.id, title: created.title || name }]);
        }
      } catch (err) {
        setFormError(err instanceof ApiClientError ? err.message : '새 현장을 만들지 못했어요. 한 번 더 시도해 주세요.');
        setCreating(false);
        return;
      }
      setCreating(false);
    }
    await onConfirm(chosen);
  }, [busy, creating, newName, onConfirm, selected, sites]);

  // iOS 키보드 높이 — 판을 키보드 위로 올리고, 높이를 (화면 − 키보드 − 위 여백) 안으로 제한한다
  //  (그래야 위쪽 제목·체크 목록이 화면 밖으로 밀려 잘리지 않고, 안쪽 ScrollView 가 스크롤된다)
  const panelMaxH = sheetMaxHeightWithKeyboard({ winH, kbHeight, topInset: insets.top });
  const working = busy || creating;

  return (
    <View style={styles.pickerRoot}>
      <Pressable style={StyleSheet.absoluteFill} onPress={() => (working ? undefined : onCancel())} accessibilityLabel="현장 고르기 닫기" />
      <View style={[styles.pickerPanel, { marginBottom: kbHeight, maxHeight: panelMaxH }]}>
        <View style={styles.pickerHead}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.pickerTitle}>어느 현장에 저장할까요?</Text>
            <Text style={styles.pickerSub}>체크한 현장의 현장 노트에도 이 3D가 붙어요 · 여러 개 체크할 수 있어요</Text>
          </View>
          <PressableScale
            onPress={() => (working ? undefined : onCancel())}
            style={styles.pickerClose}
            haptic="light"
            accessibilityRole="button"
            accessibilityLabel="닫기">
            <Ionicons name="close" size={20} color="#FFFFFF" />
          </PressableScale>
        </View>

        {loading ? (
          <View style={styles.pickerCenter}>
            <ActivityIndicator size="small" color={colors.lime} />
            <Text style={styles.pickerCenterText}>내 현장 목록을 불러오는 중…</Text>
          </View>
        ) : (
          <ScrollView
            style={styles.pickerScroll}
            contentContainerStyle={styles.pickerBody}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            {needLogin ? (
              <View style={styles.pickerNotice}>
                <Ionicons name="lock-closed-outline" size={16} color={colors.gold} />
                <Text style={styles.pickerNoticeText}>
                  로그인하면 「내 현장」 목록에서 골라 연결할 수 있어요. 지금은 이 기기에만 저장돼요.
                </Text>
              </View>
            ) : (
              <>
                {loadError ? <Text style={styles.pickerError}>{loadError}</Text> : null}
                {!loadError && sites.length === 0 ? (
                  <Text style={styles.pickerEmpty}>아직 현장이 없어요. 아래에 새 현장 이름을 적으면 만들어서 연결돼요.</Text>
                ) : null}
                {sites.map((s) => {
                  const on = selected.includes(s.id);
                  const meta = [
                    [s.address ?? '', s.area_pyeong ? `${s.area_pyeong}평` : ''].filter(Boolean).join(' · '),
                    roleText(s.role),
                    s.status === 'closed' ? '마감' : s.status === 'quote' ? '견적' : '',
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <PressableScale
                      key={s.id}
                      onPress={() => toggle(s.id)}
                      style={[styles.siteRow, on && styles.siteRowOn]}
                      haptic="selection"
                      pressedScale={0.985}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={`${s.title} 현장 ${on ? '체크됨' : '체크'}`}>
                      <Ionicons
                        name={on ? 'checkbox' : 'square-outline'}
                        size={22}
                        color={on ? colors.lime : 'rgba(255,255,255,0.55)'}
                      />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.siteRowTitle} numberOfLines={1}>
                          {s.title}
                        </Text>
                        {meta ? (
                          <Text style={styles.siteRowMeta} numberOfLines={1}>
                            {meta}
                          </Text>
                        ) : null}
                      </View>
                    </PressableScale>
                  );
                })}

                {/* 새 현장 간단 만들기 */}
                <View style={styles.newSiteRow}>
                  <Ionicons name="add-circle-outline" size={22} color={colors.lime} />
                  <TextInput
                    value={newName}
                    onChangeText={(text) => {
                      setNewName(text);
                      setFormError(null);
                    }}
                    placeholder="새 현장 이름 (예: 잠실주택)"
                    placeholderTextColor="rgba(255,255,255,0.45)"
                    style={styles.newSiteInput}
                    maxLength={60}
                    returnKeyType="done"
                    editable={!working}
                    accessibilityLabel="새 현장 이름"
                  />
                </View>
                <Text style={styles.newSiteHint}>이름을 적고 [저장하기] 를 누르면 새 현장을 만들고 거기에 붙여요</Text>
              </>
            )}
            {formError ? <Text style={styles.pickerError}>{formError}</Text> : null}
          </ScrollView>
        )}

        <View style={styles.pickerFooter}>
          <PressableScale
            onPress={() => (working ? undefined : onCancel())}
            style={[styles.pickerCancelBtn, working && styles.btnOff]}
            haptic="light"
            disabled={working}
            accessibilityRole="button"
            accessibilityLabel="취소">
            <Text style={styles.pickerCancelText}>취소</Text>
          </PressableScale>
          <PressableScale
            onPress={() => void confirm()}
            style={[styles.pickerOkBtn, (working || loading) && styles.btnOff]}
            haptic="medium"
            disabled={working || loading}
            accessibilityRole="button"
            accessibilityLabel={mode === 'edit' ? '현장 연결 바꾸기' : '저장하기'}>
            {working ? (
              <ActivityIndicator size="small" color={colors.onLime} />
            ) : (
              <Ionicons name="bookmark-outline" size={18} color={colors.onLime} />
            )}
            <Text style={styles.pickerOkText}>
              {working
                ? '저장 중…'
                : needLogin
                  ? '이 기기에만 저장'
                  : mode === 'edit'
                    ? '연결 바꾸기'
                    : '저장하기'}
            </Text>
          </PressableScale>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0B0D0A' },
  centerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 30,
    gap: 12,
    backgroundColor: 'rgba(8,10,7,0.72)',
  },
  centerTitle: { fontSize: 16.5, lineHeight: 22, fontWeight: '800', color: '#FFFFFF', textAlign: 'center' },
  centerSub: { fontSize: 13.5, lineHeight: 19, fontWeight: '500', color: 'rgba(255,255,255,0.72)', textAlign: 'center' },
  errorIcon: {
    width: 66,
    height: 66,
    borderRadius: 33,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(200,255,62,0.12)',
  },
  errorBtn: {
    marginTop: 6,
    minHeight: 48,
    paddingHorizontal: 28,
    borderRadius: radius.lg,
    backgroundColor: colors.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBtnText: { fontSize: 16, fontWeight: '800', color: colors.onLime },

  topWrap: { position: 'absolute', top: 0, left: 0, right: 0 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  iconBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(10,14,10,0.62)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnOn: { backgroundColor: colors.lime, borderColor: colors.lime },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '800', color: '#FFFFFF' },
  subtitle: { fontSize: 12.5, lineHeight: 17, fontWeight: '700', color: 'rgba(255,255,255,0.86)' },
  subtitle2: { fontSize: 11.5, lineHeight: 16, fontWeight: '600', color: 'rgba(255,255,255,0.66)' },

  /* 빌드 31: 작은 칩 — 모드 전환(밖에서 보기/안에서 보기) · 천장 숨기기 */
  chipRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingBottom: 4,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(10,14,10,0.62)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  chipOn: { backgroundColor: colors.lime, borderColor: colors.lime },
  chipText: { fontSize: 12.5, fontWeight: '800', color: '#FFFFFF' },
  chipTextOn: { color: colors.onLime },

  /* 빌드 31: 안에서 보기 — 누르고 있는 동안 걷는 버튼 */
  walkRow: { flexDirection: 'row', gap: 8 },
  walkBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 50,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(10,14,10,0.66)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  walkBtnPrimary: { backgroundColor: colors.lime, borderColor: colors.lime },
  walkBtnText: { fontSize: 16, fontWeight: '800', color: '#FFFFFF' },
  walkBtnTextPrimary: { fontSize: 16, fontWeight: '800', color: colors.onLime },

  bottomWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 14, paddingBottom: 8, gap: 8 },
  hintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(10,14,10,0.58)',
    alignSelf: 'center',
  },
  hintText: { fontSize: 12, fontWeight: '600', color: 'rgba(255,255,255,0.82)', flexShrink: 1 },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 54,
    borderRadius: radius.lg,
    backgroundColor: colors.lime,
  },
  saveBtnText: { fontSize: 17.5, fontWeight: '800', color: colors.onLime },
  btnOff: { opacity: 0.5 },
  savedNote: { fontSize: 11.5, lineHeight: 15, fontWeight: '600', color: 'rgba(255,255,255,0.7)', textAlign: 'center' },
  rowBtns: { flexDirection: 'row', gap: 8 },
  ghostBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 48,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(10,14,10,0.66)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  ghostBtnText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
  ghostBtnDanger: { fontSize: 15, fontWeight: '800', color: '#FF9E9E' },

  /* ── 현장 고르기 판 ── */
  pickerRoot: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  pickerPanel: {
    backgroundColor: 'rgba(11,17,13,0.985)',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: 'rgba(200,255,62,0.26)',
    overflow: 'hidden',
  },
  pickerHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 10,
  },
  pickerTitle: { fontSize: 19, lineHeight: 25, fontWeight: '800', color: '#FFFFFF' },
  pickerSub: { marginTop: 3, fontSize: 12.5, lineHeight: 17, fontWeight: '500', color: 'rgba(255,255,255,0.72)' },
  pickerClose: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  pickerCenter: { alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 28 },
  pickerCenterText: { fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.72)' },
  pickerScroll: { flexShrink: 1 },
  pickerBody: { paddingHorizontal: 16, paddingBottom: 10, gap: 8 },
  pickerNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  pickerNoticeText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '600', color: 'rgba(255,255,255,0.86)' },
  pickerEmpty: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: 'rgba(255,255,255,0.7)', paddingVertical: 4 },
  pickerError: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: '#FF9E9E' },
  siteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 54,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  siteRowOn: { backgroundColor: 'rgba(200,255,62,0.12)', borderColor: 'rgba(200,255,62,0.55)' },
  siteRowTitle: { fontSize: 15.5, fontWeight: '800', color: '#FFFFFF' },
  siteRowMeta: { marginTop: 2, fontSize: 12, fontWeight: '600', color: 'rgba(255,255,255,0.65)' },
  newSiteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    minHeight: 52,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    marginTop: 2,
  },
  newSiteInput: { flex: 1, minHeight: 48, fontSize: 15, fontWeight: '700', color: '#FFFFFF', paddingVertical: 0 },
  newSiteHint: { fontSize: 11.5, lineHeight: 16, fontWeight: '500', color: 'rgba(255,255,255,0.55)', paddingHorizontal: 2 },
  pickerFooter: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 14 },
  pickerCancelBtn: {
    flex: 1,
    minHeight: 50,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  pickerCancelText: { fontSize: 15.5, fontWeight: '800', color: '#FFFFFF' },
  pickerOkBtn: {
    flex: 1.6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minHeight: 50,
    borderRadius: radius.lg,
    backgroundColor: colors.lime,
  },
  pickerOkText: { fontSize: 15.5, fontWeight: '800', color: colors.onLime },
});
