import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import {
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { PressableScale } from '@/components/PressableScale';
import { AutoRoadviewModal } from '@/components/AutoRoadviewModal';
import { RoadviewTourViewer } from '@/components/RoadviewTourViewer';
import { TourShareModal } from '@/components/TourShareModal';
import { TourSweepModal, type TourSweepMeta, type TourSweepPick } from '@/components/TourSweepModal';
import {
  TOUR_FLOORS,
  TOUR_SHOOT_TIP,
  activeTourGaps,
  checklistItems,
  countLinks,
  formatTourDate,
  sortedSpots,
  suggestionLine,
  suggestSpotName,
  type Tour,
  type TourFloor,
  type TourSpot,
} from '@/domain/tourStore';
import {
  addLinkInStore,
  addSpotToStore,
  createTourInStore,
  deleteTourFromStore,
  ignoreTourGapInStore,
  loadTours,
  removeLinkInStore,
  removeSpotFromStore,
  renameTourInStore,
  replaceSpotPhotoInStore,
  updateTourSpotInStore,
} from '@/domain/tourStorage';
import { pickScanImages } from '@/utils/scanPhotoPicker';
import { colors, radius, sp, themedStyles, type, useThemeVersion } from '@/theme/tokens';
import { isWalkNativeAvailable } from '../../modules/laim-walk';

/**
 * 360° 로드뷰 투어 도구 — 무료·GPU 없음
 *
 *  · 현장(투어)을 만들고, 지점마다 그 자리에서 찍어 붙인다.
 *    - 「360° 한 바퀴 돌며 찍기」: 누르고 제자리에서 한 바퀴 돌면 TourSweepModal 이 프레임을 모아
 *      하나의 360° 파노라마로 이어 붙여(무료 · 기기 안 WebView 캔버스) 그 지점 사진으로 저장한다.
 *    - 「찍기」/「앨범에서」: 사진 한 장을 고르는 예전 방식 (파노라마 모드는 360° 로 이어 돌려 본다).
 *  · 뷰어(RoadviewTourViewer)에서 보는 방향에 화살표를 놓아 다음 지점으로 이어 준다.
 *  · 촬영 지점 안내 코치 — 기본 순서(현관 → 거실 → 주방 → 방 … → 욕실 → 베란다 → 계단)로
 *    다음에 찍을 곳을 한 줄로 알려 주고, 찍은 곳은 체크된다. 직접 이름을 넣거나 칸을 건너뛰어도 된다.
 */

function tick() {
  if (Platform.OS !== 'web') {
    try {
      Haptics.selectionAsync().catch(() => {});
    } catch {
      /* 무시 */
    }
  }
}

export function TourTool() {
  useThemeVersion();
  const router = useRouter();
  // 3D 스캔 미지원 화면의 「최근 걷기 스캔으로 로드뷰 만들기」로 들어오면(?auto=1) 자동 로드뷰를 바로 연다
  const params = useLocalSearchParams<{ auto?: string }>();
  const [tours, setTours] = useState<Tour[]>([]);
  const toursRef = useRef<Tour[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [customName, setCustomName] = useState('');
  const [editingSpotId, setEditingSpotId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editFloor, setEditFloor] = useState<TourFloor>('');
  const [viewer, setViewer] = useState<{ tourId: string; spotId: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** 360° 한 바퀴 스윕 촬영 모달 — 열려 있으면 그 지점(tourId·이름)을 들고 있다 */
  const [sweep, setSweep] = useState<{ tourId: string; name: string } | null>(null);
  /** 자동 로드뷰 — 최근 걷기 스캔 한 번으로 지점·파노라마·화살표를 자동으로 만든다 */
  const [autoOpen, setAutoOpen] = useState(false);
  /** 공유 링크 모달 — 투어 상세의 「공유 링크 만들기」 */
  const [shareTourId, setShareTourId] = useState<string | null>(null);
  useEffect(() => {
    if (params?.auto === '1') setAutoOpen(true);
  }, [params?.auto]);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const apply = (list: Tour[]) => {
    toursRef.current = list;
    setTours(list);
  };

  const showNotice = useCallback((text: string, ms = 2400) => {
    setNotice(text);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), ms);
  }, []);

  useEffect(() => {
    let alive = true;
    loadTours().then((list) => {
      if (!alive) return;
      apply(list);
      setLoaded(true);
    });
    return () => {
      alive = false;
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    };
  }, []);

  const selected = selectedId ? tours.find((t) => t.id === selectedId) ?? null : null;

  /* ───────── 투어 만들기 · 이름 바꾸기 · 삭제 ───────── */

  const newTour = async () => {
    tick();
    const res = await createTourInStore(toursRef.current);
    apply(res.list);
    setSelectedId(res.tour.id);
    setCustomName('');
    setEditingSpotId(null);
    showNotice('새 현장 투어를 만들었어요');
  };

  const beginRename = (tour: Tour) => {
    tick();
    setRenamingId(tour.id);
    setRenameText(tour.name);
  };

  const saveRename = async (id: string) => {
    tick();
    if (!renameText.trim()) {
      setRenamingId(null);
      return;
    }
    const res = await renameTourInStore(toursRef.current, id, renameText);
    apply(res.list);
    setRenamingId(null);
  };

  const doDeleteTour = async (id: string) => {
    const res = await deleteTourFromStore(toursRef.current, id);
    if (!res.removed) return;
    apply(res.list);
    if (selectedId === id) setSelectedId(null);
    if (renamingId === id) setRenamingId(null);
    showNotice('투어를 삭제했어요');
  };

  const confirmDeleteTour = (tour: Tour) => {
    tick();
    const message = `'${tour.name}' 투어를 지울까요? 찍어 둔 사진도 함께 지워져요.`;
    if (Platform.OS === 'web') {
      const confirmFn = (globalThis as unknown as { confirm?: (m: string) => boolean }).confirm;
      if (typeof confirmFn === 'function' && confirmFn(message)) void doDeleteTour(tour.id);
      return;
    }
    Alert.alert('투어 삭제', message, [
      { text: '취소', style: 'cancel' },
      { text: '삭제', style: 'destructive', onPress: () => void doDeleteTour(tour.id) },
    ]);
  };

  /* ───────── 지점 찍기 · 이름/층 · 사진 바꾸기 · 삭제 ───────── */

  const addSpot = async (tour: Tour, source: 'camera' | 'library', name?: string) => {
    if (busy) return;
    tick();
    setBusy(true);
    try {
      const picks = await pickScanImages(source, { multiple: false });
      if (picks.length === 0) return;
      const res = await addSpotToStore(toursRef.current, tour.id, picks[0], {
        name: name?.trim() || customName.trim() || suggestSpotName(tour),
      });
      if (res.full) {
        showNotice('지점은 투어당 60곳까지 찍을 수 있어요');
        return;
      }
      if (!res.spot) return;
      apply(res.list);
      setCustomName('');
      showNotice(`'${res.spot.name}' 지점을 추가했어요`);
    } catch {
      // 권한 거부·취소·지원하지 않는 형식
    } finally {
      setBusy(false);
    }
  };

  const changeSpotPhoto = async (tour: Tour, spot: TourSpot) => {
    if (busy) return;
    tick();
    setBusy(true);
    try {
      const picks = await pickScanImages('library', { multiple: false });
      if (picks.length === 0) return;
      const res = await replaceSpotPhotoInStore(toursRef.current, tour.id, spot.id, picks[0]);
      if (!res.spot) return;
      apply(res.list);
      showNotice('사진을 바꿨어요');
    } catch {
      // 취소·실패
    } finally {
      setBusy(false);
    }
  };

  /* ───────── 360° 한 바퀴 스윕 촬영 ───────── */

  /** 이 바이너리(빌드 21+ LaimWalk)에서 한 바퀴 회전 캡처를 쓸 수 있는지 (웹 미리보기 제외) */
  const sweepAvailable = Platform.OS !== 'web' && isWalkNativeAvailable();

  const startSweep = (tour: Tour, name?: string) => {
    tick();
    if (busy) return;
    if (!sweepAvailable) {
      showNotice('360° 한 바퀴 촬영은 아이폰 앱 새 빌드에서 열려요');
      return;
    }
    setSweep({ tourId: tour.id, name: name?.trim() || customName.trim() || suggestSpotName(tour) });
  };

  /** 스윕 모달이 파노라마(또는 실패 시 한 장 사진)를 넘겨주면 지점으로 저장한다 */
  const handleSweepDone = async (pick: TourSweepPick, meta: TourSweepMeta) => {
    const target = sweep;
    if (!target) return;
    const res = await addSpotToStore(toursRef.current, target.tourId, pick, {
      name: target.name,
      photoType: meta.sweep ? 'pano' : undefined,
    });
    if (res.full) {
      showNotice('지점은 투어당 60곳까지 찍을 수 있어요');
      return;
    }
    if (!res.spot) return;
    apply(res.list);
    setCustomName('');
    showNotice(
      meta.sweep
        ? `'${res.spot.name}' 지점을 360° 파노라마로 추가했어요`
        : `'${res.spot.name}' 지점을 사진 한 장으로 추가했어요`,
    );
  };

  const beginEditSpot = (spot: TourSpot) => {
    tick();
    setEditingSpotId(spot.id);
    setEditName(spot.name);
    setEditFloor(spot.floor);
  };

  const saveEditSpot = async (tour: Tour, spotId: string) => {
    tick();
    const res = await updateTourSpotInStore(toursRef.current, tour.id, spotId, {
      name: editName,
      floor: editFloor,
    });
    if (!res.spot) return;
    apply(res.list);
    setEditingSpotId(null);
    showNotice('지점 이름·층을 저장했어요');
  };

  const doDeleteSpot = async (tour: Tour, spot: TourSpot) => {
    const res = await removeSpotFromStore(toursRef.current, tour.id, spot.id);
    if (!res.removed) return;
    apply(res.list);
    if (editingSpotId === spot.id) setEditingSpotId(null);
    showNotice('지점을 삭제했어요');
  };

  const confirmDeleteSpot = (tour: Tour, spot: TourSpot) => {
    tick();
    const message = `'${spot.name}' 지점을 지울까요? 이 지점으로 이어진 화살표도 함께 사라져요.`;
    if (Platform.OS === 'web') {
      const confirmFn = (globalThis as unknown as { confirm?: (m: string) => boolean }).confirm;
      if (typeof confirmFn === 'function' && confirmFn(message)) void doDeleteSpot(tour, spot);
      return;
    }
    Alert.alert('지점 삭제', message, [
      { text: '취소', style: 'cancel' },
      { text: '삭제', style: 'destructive', onPress: () => void doDeleteSpot(tour, spot) },
    ]);
  };

  /* ───────── 뷰어에서 화살표 놓기·지우기 ───────── */

  const handleAddLink = async (
    tourId: string,
    fromSpotId: string,
    toSpotId: string,
    yawDeg: number,
    bidirectional: boolean,
  ): Promise<Tour | null> => {
    const res = await addLinkInStore(toursRef.current, tourId, fromSpotId, { toSpotId, yawDeg, bidirectional });
    if (!res.added || !res.tour) return null;
    apply(res.list);
    return res.tour;
  };

  const handleRemoveLink = async (tourId: string, spotId: string, linkId: string): Promise<Tour | null> => {
    const res = await removeLinkInStore(toursRef.current, tourId, spotId, linkId);
    if (!res.removed || !res.tour) return null;
    apply(res.list);
    return res.tour;
  };

  /** 안 찍힌 곳 닫기 — 「여기는 안 찍어요」를 누르면 투어에 저장되어 다시 안 뜨다 */
  const handleIgnoreGap = async (tourId: string, gapId: string): Promise<Tour | null> => {
    const res = await ignoreTourGapInStore(toursRef.current, tourId, gapId);
    if (!res.tour) return null;
    apply(res.list);
    return res.tour;
  };

  /** 「다시 찍으러 가기」 — 뷰어를 닫고 걷기 스캔 화면으로 (거기서 한 번 더 걸으면 새 로드뷰가 만들어져요) */
  const handleReshoot = (tourId: string) => {
    tick();
    setViewer(null);
    void tourId;
    router.push({ pathname: '/tool/[id]', params: { id: 'scan' } } as never);
  };

  /* ───────── 자동 로드뷰 (걷기 스캔 한 번 → 지점·파노라마·화살표 자동) ───────── */

  const handleAutoCreated = useCallback(async (tourId: string) => {
    const list = await loadTours();
    apply(list);
    setSelectedId(tourId);
    showNotice('걷기 스캔으로 자동 로드뷰를 만들었어요', 3000);
  }, [showNotice]);

  const handleAutoOpenTour = useCallback((tourId: string) => {
    setAutoOpen(false);
    setSelectedId(tourId);
    setViewer({ tourId, spotId: null });
  }, []);

  /* ───────── 화면 ───────── */

  const renderEmpty = () => (
    <View style={styles.card}>
      <Text style={styles.emptyTitle}>지점마다 찍고 화살표로 걸어 다니며 보기 · 무료</Text>
      <Text style={styles.cardSub}>
        현장을 한 바퀴 돌며 찍은 사진 위에 화살표를 놓아, 다른 사람이 그 자리에서 둘러보듯 따라 걸을 수 있어요.
      </Text>
      <PressableScale onPress={() => void newTour()} style={styles.primaryBtn} haptic="medium">
        <Ionicons name="add" size={20} color={colors.onLime} />
        <Text style={styles.primaryBtnText}>새 현장 투어 만들기</Text>
      </PressableScale>
      <PressableScale
        onPress={() => {
          tick();
          setAutoOpen(true);
        }}
        style={styles.addTourBtn}
        haptic="medium"
      >
        <Ionicons name="footsteps-outline" size={18} color={colors.limeInk} />
        <Text style={styles.addTourText}>최근 걷기 스캔으로 자동 로드뷰</Text>
      </PressableScale>
      <View style={styles.steps}>
        <StepRow n={1} text="투어 만들기 — 현장 이름만 정하면 돼요" />
        <StepRow n={2} text="지점마다 그 자리에 서서 한 바퀴 돌며 찍기" />
        <StepRow n={3} text="화살표로 이어 놓고, 누르면 그 지점으로 걸어가요" />
      </View>
    </View>
  );

  const renderTourList = () => (
    <>
      {notice ? <Notice text={notice} /> : null}
      <PressableScale onPress={() => void newTour()} style={styles.addTourBtn} haptic="medium">
        <Ionicons name="add" size={18} color={colors.limeInk} />
        <Text style={styles.addTourText}>새 현장 투어 만들기</Text>
      </PressableScale>
      <PressableScale
        onPress={() => {
          tick();
          setAutoOpen(true);
        }}
        style={styles.autoBtn}
        haptic="medium"
      >
        <Ionicons name="footsteps-outline" size={18} color={colors.limeInk} />
        <Text style={styles.addTourText}>최근 걷기 스캔으로 자동 로드뷰</Text>
      </PressableScale>

      {tours.map((tour) => {
        const spotCount = tour.spots.length;
        const linkCount = countLinks(tour);
        const renaming = renamingId === tour.id;
        return (
          <View key={tour.id} style={styles.tourCard}>
            <View style={styles.tourHead}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.tourName} numberOfLines={1}>
                  {tour.name}
                </Text>
                <Text style={styles.tourMeta}>
                  지점 {spotCount}곳 · 화살표 {linkCount}개
                  {activeTourGaps(tour).length > 0 ? ` · 안 찍힌 곳 ${activeTourGaps(tour).length}곳` : ''} · {formatTourDate(tour.updatedAt)}
                </Text>
              </View>
              <PressableScale onPress={() => beginRename(tour)} style={styles.iconBtn} haptic="light" accessibilityLabel="투어 이름 바꾸기">
                <Ionicons name="create-outline" size={16} color={colors.ink2} />
              </PressableScale>
              <PressableScale onPress={() => confirmDeleteTour(tour)} style={styles.iconBtn} haptic="light" accessibilityLabel="투어 삭제">
                <Ionicons name="trash-outline" size={16} color={colors.danger} />
              </PressableScale>
            </View>

            {renaming ? (
              <View style={styles.panel}>
                <TextInput
                  value={renameText}
                  onChangeText={setRenameText}
                  placeholder="현장 이름"
                  placeholderTextColor={colors.ink4}
                  style={styles.input}
                  autoFocus
                />
                <View style={styles.row2}>
                  <PressableScale onPress={() => setRenamingId(null)} style={styles.subBtn} haptic="light">
                    <Text style={styles.subBtnText}>취소</Text>
                  </PressableScale>
                  <PressableScale onPress={() => void saveRename(tour.id)} style={[styles.subBtn, styles.subBtnOn]} haptic="light">
                    <Text style={styles.subBtnTextOn}>저장</Text>
                  </PressableScale>
                </View>
              </View>
            ) : null}

            <View style={styles.row2}>
              <PressableScale
                onPress={() => {
                  tick();
                  setSelectedId(tour.id);
                  setEditingSpotId(null);
                  setCustomName('');
                }}
                style={[styles.subBtn, styles.subBtnOn]}
                haptic="light"
              >
                <Ionicons name="images-outline" size={16} color={colors.limeInk} />
                <Text style={styles.subBtnTextOn}>지점 찍기·관리</Text>
              </PressableScale>
              <PressableScale
                onPress={() => {
                  if (spotCount === 0) {
                    showNotice('먼저 지점을 찍어 주세요');
                    return;
                  }
                  tick();
                  setViewer({ tourId: tour.id, spotId: null });
                }}
                style={[styles.subBtn, spotCount === 0 && styles.btnDim]}
                haptic="light"
              >
                <Ionicons name="play-outline" size={16} color={colors.ink2} />
                <Text style={styles.subBtnText}>투어 시작</Text>
              </PressableScale>
            </View>
          </View>
        );
      })}
    </>
  );

  const renderTourDetail = (tour: Tour) => {
    const spots = sortedSpots(tour);
    const items = checklistItems(tour);
    const nextLine = suggestionLine(tour);
    const suggested = suggestSpotName(tour);
    const nameToUse = customName.trim() || suggested;
    return (
      <>
        <View style={styles.detailHead}>
          <PressableScale
            onPress={() => {
              tick();
              setSelectedId(null);
              setEditingSpotId(null);
            }}
            style={styles.backBtn}
            haptic="light"
          >
            <Ionicons name="chevron-back" size={18} color={colors.ink2} />
            <Text style={styles.backText}>투어 목록</Text>
          </PressableScale>
          <Text style={styles.detailName} numberOfLines={1}>
            {tour.name}
          </Text>
        </View>

        {notice ? <Notice text={notice} /> : null}

        {/* 촬영 지점 안내 코치 */}
        <View style={[styles.card, { borderColor: colors.limeLine }]}>
          <View style={styles.coachHead}>
            <Ionicons name="compass-outline" size={18} color={colors.limeInk} />
            <Text style={styles.coachTitle}>다음에 찍을 곳</Text>
          </View>
          <Text style={styles.coachLine}>{nextLine}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.checkRow}>
            {items.map((it) => (
              <PressableScale
                key={it.name}
                onPress={() => {
                  tick();
                  if (it.done) {
                    setViewer({ tourId: tour.id, spotId: it.spotId });
                  } else {
                    setCustomName(it.name);
                    showNotice(`'${it.name}' 자리를 찍어 주세요`);
                  }
                }}
                style={[styles.checkChip, it.done && styles.checkChipDone, customName.trim() === it.name && styles.checkChipPick]}
                haptic="light"
              >
                <Ionicons
                  name={it.done ? 'checkmark-circle' : 'ellipse-outline'}
                  size={15}
                  color={it.done ? colors.limeInk : colors.ink3}
                />
                <Text style={[styles.checkChipText, it.done && styles.checkChipTextDone]}>{it.name}</Text>
              </PressableScale>
            ))}
          </ScrollView>
          <Text style={styles.tipLine}>{TOUR_SHOOT_TIP}</Text>

          <Text style={styles.fieldLabel}>지점 이름</Text>
          <TextInput
            value={customName}
            onChangeText={setCustomName}
            placeholder={`다음: ${suggested}`}
            placeholderTextColor={colors.ink4}
            style={styles.input}
          />
          <PressableScale
            onPress={() => startSweep(tour, nameToUse)}
            style={[styles.sweepBtn, busy && styles.btnDim]}
            haptic="medium"
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={`${nameToUse} 자리 360도 한 바퀴 촬영`}
          >
            <View style={styles.sweepIcon}>
              <Ionicons name="sync-outline" size={19} color={colors.onLime} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.sweepBtnText} numberOfLines={1}>
                360° 한 바퀴 돌며 찍기
              </Text>
              <Text style={styles.sweepBtnSub} numberOfLines={1}>
                누르고 제자리에서 한 바퀴 돌면 파노라마로 이어 붙여요
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.onLime} />
          </PressableScale>
          <View style={styles.row2}>
            <PressableScale
              onPress={() => void addSpot(tour, 'camera', customName || suggested)}
              style={[styles.subBtn, busy && styles.btnDim]}
              haptic="medium"
              disabled={busy}
            >
              <Ionicons name="camera-outline" size={17} color={colors.ink2} />
              <Text style={styles.subBtnText} numberOfLines={1}>
                {nameToUse} 한 장
              </Text>
            </PressableScale>
            <PressableScale
              onPress={() => void addSpot(tour, 'library', customName || suggested)}
              style={[styles.subBtn, busy && styles.btnDim]}
              haptic="medium"
              disabled={busy}
            >
              <Ionicons name="images-outline" size={17} color={colors.ink2} />
              <Text style={styles.subBtnText}>앨범에서</Text>
            </PressableScale>
          </View>
        </View>

        {/* 안 찍힌 곳 — 한 번 닫으면 다시 안 뜨는 안내 (강제하지 않음) */}
        {activeTourGaps(tour).length > 0 ? (
          <View style={styles.card}>
            <View style={styles.headRow}>
              <Text style={styles.cardTitle}>안 찍힌 곳 ({activeTourGaps(tour).length})</Text>
              <PressableScale onPress={() => handleReshoot(tour.id)} style={styles.startMini} haptic="medium">
                <Ionicons name="walk-outline" size={13} color={colors.onLime} />
                <Text style={styles.startMiniText}>다시 찍으러 가기</Text>
              </PressableScale>
            </View>
            {activeTourGaps(tour).map((g) => (
              <View key={g.id} style={styles.gapRow}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.gapTitle} numberOfLines={1}>
                    {g.floor ? `${g.floor} · ` : ''}
                    {g.title}
                  </Text>
                  <Text style={styles.gapHint}>{g.hint}</Text>
                </View>
                <PressableScale
                  onPress={() => void handleIgnoreGap(tour.id, g.id)}
                  style={styles.gapBtn}
                  haptic="light"
                  disabled={busy}
                >
                  <Ionicons name="eye-off-outline" size={14} color={colors.ink2} />
                  <Text style={styles.smallBtnText}>여기는 안 찍어요</Text>
                </PressableScale>
              </View>
            ))}
          </View>
        ) : null}

        {/* 찍은 지점 목록 */}
        <View style={styles.card}>
          <View style={styles.headRow}>
            <Text style={styles.cardTitle}>찍은 지점 ({spots.length})</Text>
            {spots.length > 0 ? (
              <PressableScale
                onPress={() => {
                  tick();
                  setViewer({ tourId: tour.id, spotId: null });
                }}
                style={styles.startMini}
                haptic="medium"
              >
                <Ionicons name="play" size={13} color={colors.onLime} />
                <Text style={styles.startMiniText}>투어 시작</Text>
              </PressableScale>
            ) : null}
          </View>
          {spots.length === 0 ? (
            <Text style={styles.hint}>아직 찍은 지점이 없어요. 위에서 첫 지점을 찍어 보세요.</Text>
          ) : (
            <View style={styles.spotList}>
              {spots.map((spot, idx) => {
                const editing = editingSpotId === spot.id;
                return (
                  <View key={spot.id} style={styles.spotItem}>
                    <PressableScale
                      onPress={() => {
                        tick();
                        setViewer({ tourId: tour.id, spotId: spot.id });
                      }}
                      style={styles.spotMain}
                      haptic="light"
                    >
                      <Image source={{ uri: spot.photoUri }} style={styles.spotThumb} contentFit="cover" />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={styles.spotNameRow}>
                          <Text style={styles.spotIdx}>{idx + 1}</Text>
                          {spot.floor ? (
                            <View style={styles.floorBadge}>
                              <Text style={styles.floorBadgeText}>{spot.floor}</Text>
                            </View>
                          ) : null}
                          <Text style={styles.spotName} numberOfLines={1}>
                            {spot.name}
                          </Text>
                        </View>
                        <Text style={styles.spotMeta}>
                          {spot.photoType === 'equirect'
                            ? '360° 사진'
                            : spot.photoType === 'pano'
                              ? '파노라마'
                              : '일반 사진'}
                          {spot.links.length > 0 ? ` · 화살표 ${spot.links.length}개` : ' · 연결 없음'}
                        </Text>
                      </View>
                      <Ionicons name="eye-outline" size={17} color={colors.ink3} />
                    </PressableScale>

                    <View style={styles.spotActions}>
                      <PressableScale onPress={() => beginEditSpot(spot)} style={styles.smallBtn} haptic="light">
                        <Ionicons name="create-outline" size={14} color={colors.ink2} />
                        <Text style={styles.smallBtnText}>이름·층</Text>
                      </PressableScale>
                      <PressableScale
                        onPress={() => void changeSpotPhoto(tour, spot)}
                        style={styles.smallBtn}
                        haptic="light"
                        disabled={busy}
                      >
                        <Ionicons name="refresh-outline" size={14} color={colors.ink2} />
                        <Text style={styles.smallBtnText}>사진 바꾸기</Text>
                      </PressableScale>
                      <PressableScale onPress={() => confirmDeleteSpot(tour, spot)} style={styles.smallBtn} haptic="light">
                        <Ionicons name="trash-outline" size={14} color={colors.danger} />
                        <Text style={[styles.smallBtnText, { color: colors.danger }]}>삭제</Text>
                      </PressableScale>
                    </View>

                    {editing ? (
                      <View style={styles.panel}>
                        <Text style={styles.fieldLabel}>지점 이름</Text>
                        <TextInput
                          value={editName}
                          onChangeText={setEditName}
                          placeholder="예: 거실"
                          placeholderTextColor={colors.ink4}
                          style={styles.input}
                        />
                        <Text style={styles.fieldLabel}>층</Text>
                        <View style={styles.chipWrap}>
                          {(['', ...TOUR_FLOORS] as const).map((f) => {
                            const on = editFloor === f;
                            return (
                              <PressableScale
                                key={f || 'none'}
                                onPress={() => {
                                  tick();
                                  setEditFloor(f);
                                }}
                                style={[styles.floorChip, on && styles.floorChipOn]}
                                haptic="light"
                              >
                                <Text style={[styles.floorChipText, on && styles.floorChipTextOn]}>
                                  {f || '선택 안 함'}
                                </Text>
                              </PressableScale>
                            );
                          })}
                        </View>
                        <View style={styles.row2}>
                          <PressableScale onPress={() => setEditingSpotId(null)} style={styles.subBtn} haptic="light">
                            <Text style={styles.subBtnText}>취소</Text>
                          </PressableScale>
                          <PressableScale
                            onPress={() => void saveEditSpot(tour, spot.id)}
                            style={[styles.subBtn, styles.subBtnOn]}
                            haptic="light"
                          >
                            <Text style={styles.subBtnTextOn}>저장</Text>
                          </PressableScale>
                        </View>
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          )}
        </View>

        <Text style={styles.hintBottom}>
          360° 한 바퀴 촬영본은 좌우로 끝없이 돌려 볼 수 있어요. 사진 한 장으로 찍어도 그대로 투어를 만들 수 있어요.
        </Text>

        {spots.length > 0 ? (
          <PressableScale onPress={() => setShareTourId(tour.id)} style={styles.autoBtn} haptic="medium">
            <Ionicons name="link-outline" size={17} color={colors.limeInk} />
            <Text style={styles.addTourText}>공유 링크 만들기</Text>
          </PressableScale>
        ) : null}
      </>
    );
  };

  if (!loaded) {
    return (
      <View style={styles.card}>
        <Text style={styles.hint}>불러오는 중…</Text>
      </View>
    );
  }

  const viewerTour = viewer ? tours.find((t) => t.id === viewer.tourId) ?? null : null;

  return (
    <View style={{ gap: sp.md }}>
      {selected ? renderTourDetail(selected) : tours.length === 0 ? renderEmpty() : renderTourList()}
      {viewer && viewerTour ? (
        <RoadviewTourViewer
          visible
          tour={viewerTour}
          initialSpotId={viewer.spotId}
          onClose={() => {
            tick();
            setViewer(null);
          }}
          onAddLink={handleAddLink}
          onRemoveLink={handleRemoveLink}
          onIgnoreGap={handleIgnoreGap}
          onReshoot={handleReshoot}
        />
      ) : null}
      {shareTourId ? (
        <TourShareModal
          visible
          tour={tours.find((t) => t.id === shareTourId) ?? null}
          onClose={() => {
            tick();
            setShareTourId(null);
          }}
        />
      ) : null}
      {autoOpen ? (
        <AutoRoadviewModal
          visible
          onClose={() => {
            tick();
            setAutoOpen(false);
          }}
          onCreated={(tourId) => void handleAutoCreated(tourId)}
          onOpenTour={handleAutoOpenTour}
        />
      ) : null}
      {sweep ? (
        <TourSweepModal
          spotName={sweep.name}
          onClose={() => {
            tick();
            setSweep(null);
          }}
          onDone={handleSweepDone}
        />
      ) : null}
    </View>
  );
}

function StepRow({ n, text }: { n: number; text: string }) {
  return (
    <View style={styles.stepRow}>
      <View style={styles.stepDot}>
        <Text style={styles.stepDotText}>{n}</Text>
      </View>
      <Text style={styles.stepText}>{text}</Text>
    </View>
  );
}

function Notice({ text }: { text: string }) {
  return (
    <View style={styles.notice}>
      <Ionicons name="checkmark-circle" size={15} color={colors.limeInk} />
      <Text style={styles.noticeText}>{text}</Text>
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.xl,
      padding: sp.lg,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      gap: sp.sm,
    },
    cardTitle: { ...type.cardTitle },
    cardSub: { ...type.small, color: colors.ink3, lineHeight: 18 },
    headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: sp.sm },
    hint: { ...type.small, color: colors.ink3, lineHeight: 18 },
    hintBottom: { ...type.small, color: colors.ink3, lineHeight: 18, paddingHorizontal: 4, paddingBottom: sp.sm },
    emptyTitle: { fontSize: 16, lineHeight: 23, fontWeight: '800', color: colors.ink },
    primaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 50,
      marginTop: sp.sm,
      borderRadius: radius.md,
      backgroundColor: colors.lime,
    },
    primaryBtnText: { fontSize: 16, fontWeight: '800', color: colors.onLime },
    steps: { gap: 8, marginTop: sp.sm },
    stepRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    stepDot: {
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepDotText: { fontSize: 12.5, fontWeight: '800', color: colors.limeInk },
    stepText: { ...type.small, fontSize: 13.5, color: colors.ink2, flex: 1, lineHeight: 19 },
    notice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      alignSelf: 'flex-start',
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    noticeText: { ...type.small, fontSize: 12.5, fontWeight: '800', color: colors.limeInk },
    addTourBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 46,
      borderRadius: radius.md,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    autoBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 46,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    addTourText: { ...type.chip, fontSize: 14.5, fontWeight: '800', color: colors.limeInk },
    tourCard: {
      backgroundColor: colors.surface,
      borderRadius: radius.xl,
      padding: sp.lg,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      gap: sp.sm,
    },
    tourHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    tourName: { ...type.cardTitle, fontSize: 17 },
    tourMeta: { ...type.small, color: colors.ink3, marginTop: 2 },
    iconBtn: {
      width: 38,
      height: 38,
      borderRadius: 19,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    row2: { flexDirection: 'row', gap: sp.sm, marginTop: 4 },
    subBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 44,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 8,
    },
    subBtnOn: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    subBtnText: { ...type.small, fontSize: 13.5, fontWeight: '700', color: colors.ink2 },
    subBtnTextOn: { ...type.small, fontSize: 13.5, fontWeight: '800', color: colors.limeInk },
    sweepBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      minHeight: 60,
      marginTop: 4,
      paddingHorizontal: 12,
      borderRadius: radius.md,
      backgroundColor: colors.lime,
    },
    sweepIcon: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(14,15,16,0.12)',
    },
    sweepBtnText: { fontSize: 16, fontWeight: '800', color: colors.onLime },
    sweepBtnSub: { fontSize: 12, fontWeight: '700', color: 'rgba(14,15,16,0.72)', marginTop: 1 },
    btnDim: { opacity: 0.5 },
    panel: {
      gap: sp.sm,
      marginTop: 4,
      padding: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    input: {
      minHeight: 46,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 12,
      color: colors.ink,
      fontSize: 16,
      fontWeight: '700',
    },
    fieldLabel: { ...type.small, fontWeight: '600', color: colors.ink3, marginTop: 2 },
    detailHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    backBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      minHeight: 38,
      paddingRight: 10,
      paddingLeft: 4,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    backText: { ...type.small, fontSize: 13, fontWeight: '700', color: colors.ink2 },
    detailName: { ...type.header, fontSize: 18, flex: 1 },
    coachHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    coachTitle: { ...type.chip, fontSize: 14, fontWeight: '800', color: colors.limeInk },
    coachLine: { fontSize: 16, lineHeight: 23, fontWeight: '800', color: colors.ink },
    checkRow: { gap: 6, paddingVertical: 4, paddingRight: 4 },
    checkChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      minHeight: 36,
      paddingHorizontal: 10,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    checkChipDone: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    checkChipPick: { borderColor: colors.lime, borderWidth: 1.5 },
    checkChipText: { ...type.small, fontSize: 13, fontWeight: '700', color: colors.ink3 },
    checkChipTextDone: { color: colors.limeInk, fontWeight: '800' },
    tipLine: { ...type.small, fontSize: 12.5, color: colors.ink3, lineHeight: 18 },
    chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    floorChip: {
      minHeight: 36,
      paddingHorizontal: 11,
      borderRadius: radius.sm,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    floorChipOn: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    floorChipText: { ...type.small, fontSize: 13, fontWeight: '700', color: colors.ink2 },
    floorChipTextOn: { color: colors.limeInk },
    startMini: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      minHeight: 34,
      paddingHorizontal: 12,
      borderRadius: radius.pill,
      backgroundColor: colors.lime,
    },
    startMiniText: { fontSize: 13, fontWeight: '800', color: colors.onLime },
    spotList: { gap: sp.sm, marginTop: 4 },
    spotItem: {
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      overflow: 'hidden',
    },
    spotMain: { flexDirection: 'row', alignItems: 'center', gap: sp.sm, padding: sp.sm },
    spotThumb: { width: 62, height: 48, borderRadius: radius.sm, backgroundColor: colors.surface2 },
    spotNameRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    spotIdx: { ...type.small, fontSize: 12, fontWeight: '800', color: colors.ink3 },
    floorBadge: {
      paddingHorizontal: 6,
      paddingVertical: 1,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    floorBadgeText: { fontSize: 10.5, fontWeight: '800', color: colors.limeInk },
    spotName: { fontSize: 15, fontWeight: '800', color: colors.ink, flexShrink: 1 },
    spotMeta: { ...type.small, fontSize: 11.5, color: colors.ink3, marginTop: 2 },
    spotActions: {
      flexDirection: 'row',
      gap: 6,
      paddingHorizontal: sp.sm,
      paddingBottom: sp.sm,
    },
    smallBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      minHeight: 36,
      borderRadius: radius.sm,
      backgroundColor: colors.surface2,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 4,
    },
    smallBtnText: { fontSize: 12, fontWeight: '700', color: colors.ink2 },
    gapRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 6,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.cardBorder,
    },
    gapTitle: { fontSize: 13.5, fontWeight: '800', color: colors.ink },
    gapHint: { fontSize: 12, fontWeight: '600', color: colors.ink3, marginTop: 2, lineHeight: 17 },
    gapBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      minHeight: 36,
      borderRadius: radius.sm,
      backgroundColor: colors.surface2,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 8,
    },
  }),
);
