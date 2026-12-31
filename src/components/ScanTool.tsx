import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { Camera } from 'expo-camera';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Alert, Linking, Platform, ScrollView, Share, Text, TextInput, View } from 'react-native';

import { PressableScale } from '@/components/PressableScale';
import { RoomPlanDiagram } from '@/components/RoomPlanDiagram';
import { ScanPhotoViewer } from '@/components/ScanPhotoViewer';
import { ScanRoadviewGuide } from '@/components/ScanRoadviewGuide';
import { WalkSplatPanel } from '@/components/WalkSplatPanel';
import { useWalkSplat } from '@/store/WalkSplatStore';
import { Chip, ResultRow, SumCell, tapHaptic, toolStyles as styles } from '@/components/toolKit';
import {
  PYEONG,
  buildCalcSeed,
  buildQuoteStudioUrl,
  buildSummaryText,
  fmtMm,
  heightSpreadNote,
  parseRoomPlanExport,
  type CalcSeed,
  type FloorPlanModel,
  type RoomPlanSummary,
} from '@/domain/roomplan';
import {
  FLOOR_TAGS,
  exportModeLabel,
  formatScanDate,
  sanitizeFloorTag,
  scanPhotoSpec,
  scanSpecPieces,
  type ScanExportMode,
  type ScanFloorValue,
  type ScanPhoto,
  type ScanPhotoKind,
  type ScanShareLink,
  type StoredScan,
} from '@/domain/scanStore';
import {
  formatScanShareProgress,
  scanShareLabelFor,
} from '@/domain/scanShare';
import {
  addPhotosToStore,
  deleteScanFromStore,
  loadScanSettings,
  loadStoredScans,
  removePhotoFromStore,
  saveScanFromResult,
  saveScanSettings,
  storedFileExists,
  updateScanInStore,
  updateScanShareInStore,
} from '@/domain/scanStorage';
import { detectScanDevice, type ScanDevice } from '@/domain/scanDevice';
import { colors, sp } from '@/theme/tokens';
import { pickScanImages } from '@/utils/scanPhotoPicker';
import { ScanShareClientError, deleteScanShare, uploadScanShare } from '@/utils/scanShareApi';
import { loadLastWalkScan } from '@/utils/walkScanStorage';
import {
  getWalkCameraCapabilities,
  isQuickLookAvailable,
  isWalkNativeAvailable,
  presentQuickLook,
} from '../../modules/laim-walk';

/**
 * 3D 스캔 도구 본문 — /tool/scan 전체 화면(ToolFrame) 안에서 연다.
 *  · 걸며 3D 스캔(빌드 21+ WalkScanModal)은 네이티브 모듈이 있을 때만 지연 require 로 불러온다.
 *  · 지금 인라인 UI(방 스캔 · 저장 목록 · 사진/360° · 공유 · 물량/견적 연동)는 (tabs)/tools.tsx 에서 그대로 옮겨 왔다.
 */

type WalkScanModalComponent = React.ComponentType<{
  onClose: () => void;
  roomSummary?: RoomPlanSummary | null;
  onGoCalc?: () => void;
  onMakeRoadview?: () => void;
}>;

/**
 * 3D 스캔 기기 판단 — 이 휴대폰이 LiDAR 3D 실측 스캔(방 스캔)을 할 수 있는지.
 *  · iOS: LaimWalk 모듈의 getCameraCapabilities().lidarMeshSupported (빌드 22+ · Swift 추가 없음)
 *  · 렌즈 목록이 비어 있으면 값을 못 읽은 것 → 판단 실패(null) → 로드뷰 안내로 안전 폴백
 *  · 안드로이드·웹: LiDAR 없음과 같은 값(false)
 */
function readScanDevice(): ScanDevice {
  let lidar: boolean | null = null;
  const nativeAvailable = isWalkNativeAvailable();
  if (nativeAvailable) {
    try {
      const caps = getWalkCameraCapabilities();
      lidar = caps.lenses.length > 0 ? caps.lidarMeshSupported === true : null;
    } catch {
      lidar = null;
    }
  }
  return detectScanDevice({ platform: Platform.OS, nativeAvailable, lidarMeshSupported: lidar });
}

/**
 * 걸며 3D 스캔 모달 — LaimWalk 네이티브 모듈(빌드 21+)이 있는 바이너리에서만 불러온다.
 * (빌드 20 이하에 OTA 로 내려가도 require 단계에서 네이티브 뷰를 건드리지 않도록 지연 로드)
 */
function loadWalkScanModal(): WalkScanModalComponent | null {
  if (Platform.OS === 'web') return null;
  try {
    if (!isWalkNativeAvailable()) return null;
    const mod = require('@/components/WalkScanModal') as typeof import('@/components/WalkScanModal');
    return mod?.WalkScanModal ?? null;
  } catch {
    return null;
  }
}


const SHORT_WALL_M = 0.7;
/** 짧은 조각 벽이 이만큼(4개) 이상일 때만 접기 버튼을 띄운다 */
const SHORT_WALL_COLLAPSE_MIN = 4;

/**
 * expo-roomplan 은 모듈을 불러오는 순간 RoomPlanView(네이티브 뷰)를 만든다 → 웹·비 iOS 에서는 require 하면 크래시.
 * 그래서 iOS 에서만 지연 require 하고, 그 밖의 기기(웹·안드로이드)에서는 쓰지 않는 상태를 돌려준다.
 * (기존 (tabs)/tools.tsx 는 이 모듈을 최상단에서 정적 import 해 웹 번들이 실패했다)
 */
type RoomPlanModule = typeof import('expo-roomplan');
let cachedRoomPlan: RoomPlanModule | null | undefined;
function getRoomPlanModule(): RoomPlanModule | null {
  if (Platform.OS !== 'ios') return null;
  if (cachedRoomPlan === undefined) {
    try {
      cachedRoomPlan = require('expo-roomplan') as RoomPlanModule;
    } catch {
      cachedRoomPlan = null;
    }
  }
  return cachedRoomPlan;
}

const NO_ROOM_PLAN = {
  startRoomPlan: async (_name: string) => {},
  roomScanStatus: 'idle',
  scanUrl: null as string | null,
  jsonUrl: null as string | null,
  errorMessage: null as string | null,
};


export function ScanTool({
  onSendToCalc,
  onRequestScrollTop,
}: {
  onSendToCalc: (seed: CalcSeed) => void;
  onRequestScrollTop?: () => void;
}) {
  const router = useRouter();
  // 기기 판단 — 화면에 들어올 때 한 번 판단해 상태로 들고 있는다
  //   LiDAR 있음(아이폰 프로) → 지금의 3D 실측 스캔 화면 · 없음·판단 실패·비아이폰 → 360° 로드뷰 안내 화면
  const device = useMemo(() => readScanDevice(), []);
  const roadviewGuide = device.mode !== 'scan3d';
  // 걷기 스캔은 iOS + LaimWalk 네이티브 모듈(빌드 21+)이 있을 때만 이 화면에서 시작할 수 있다
  const walkNative = roadviewGuide && Platform.OS === 'ios' && isWalkNativeAvailable();
  // 미지원 화면 — 최근 걷기 스캔(24시간 안 · 프레임 남음)이 있으면 주 버튼이 바로 자동 로드뷰로 이어진다
  const [recentWalk, setRecentWalk] = useState<{ savedAt: number; frames: number } | null>(null);
  const refreshRecentWalk = useCallback(() => {
    loadLastWalkScan()
      .then((saved) => {
        setRecentWalk(saved ? { savedAt: saved.savedAt, frames: saved.scan.frames.length } : null);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (roadviewGuide) refreshRecentWalk();
  }, [roadviewGuide, refreshRecentWalk]);

  // 스캔 내보내기 방식: parametric(도면용·깔끔한 화이트, 기본) / model(실제 질감·사진 느낌, iOS 17+)
  const [exportMode, setExportMode] = useState<ScanExportMode>('parametric');
  const rp = getRoomPlanModule();
  // iOS 에서만 RoomPlan 훅을 부른다 (플랫폼별로 고정된 조건이라 렌더마다 훅 순서가 바뀌지 않는다)
  const roomPlanState = rp
    ? rp.useRoomPlan({
        exportType: exportMode === 'model' ? rp.ExportType.Model : rp.ExportType.Parametric,
        sendFileLoc: true,
      })
    : NO_ROOM_PLAN;
  const { startRoomPlan, roomScanStatus, scanUrl, jsonUrl, errorMessage } = roomPlanState;
  const [starting, setStarting] = useState(false);
  const [parsed, setParsed] = useState<{ summary: RoomPlanSummary; plan: FloorPlanModel } | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [readingJson, setReadingJson] = useState(false);

  // ── 걸으며 3D 스캔 (빌드 21+ LaimWalk 네이티브 모듈) ──
  const { setCalcHandler } = useWalkSplat();
  const [walkOpen, setWalkOpen] = useState(false);
  const [WalkModal, setWalkModal] = useState<WalkScanModalComponent | null>(null);
  const [walkNotice, setWalkNotice] = useState<string | null>(null);

  // ── 저장된 스캔 (자동 저장 · 목록 · 이름/층수 수정 · 삭제 · 보내기 · 현장 사진/360°) ──
  const [scans, setScans] = useState<StoredScan[]>([]);
  const scansRef = useRef<StoredScan[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editFloor, setEditFloor] = useState<ScanFloorValue>('');
  const [shareOpenId, setShareOpenId] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ scanId: string; photo: ScanPhoto } | null>(null);
  // 벽 목록 표: 700mm 미만 짧은 조각 벽이 많을 때 접어 두고 펼쳐서 본다
  const [shortWallsOpen, setShortWallsOpen] = useState(false);
  // ── 앱 안 AR Quick Look(빌드 25 · M1) · 원격 공유 링크(「링크 공유」) ──
  const [linkBusyKey, setLinkBusyKey] = useState<string | null>(null);
  const [linkProgress, setLinkProgress] = useState<{ key: string; text: string } | null>(null);
  // 아직 목록에 저장되기 전의 현재 결과에 대해 만든 공유 링크
  const [quickShare, setQuickShare] = useState<{ scanUrl: string; link: ScanShareLink } | null>(null);
  const autoSavedRef = useRef<string | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const done = rp != null && roomScanStatus === rp.ScanStatus.OK;
  const canceled = rp != null && roomScanStatus === rp.ScanStatus.Canceled;

  const applyScans = (list: StoredScan[]) => {
    scansRef.current = list;
    setScans(list);
  };

  const showNotice = (text: string, ms = 2600) => {
    setSavedNotice(text);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setSavedNotice(null), ms);
  };

  // 전역 3D 뷰어의 '물량 계산기로' — 이 화면이 열려 있을 때 방 스캔 요약을 물량 계산기로 넘긴다
  useEffect(() => {
    setCalcHandler(() => {
      const summary = scansRef.current[0]?.summary ?? null;
      const seed = summary ? buildCalcSeed(summary) : null;
      if (seed) onSendToCalc(seed);
    });
    return () => setCalcHandler(null);
  }, [setCalcHandler, onSendToCalc]);

  // 앱을 열면 저장 목록과 스캔 설정(내보내기 방식)을 불러온다 (최신순 · 최대 40건)
  useEffect(() => {
    let alive = true;
    loadStoredScans().then((list) => {
      if (!alive) return;
      scansRef.current = list;
      setScans(list);
    });
    loadScanSettings().then((settings) => {
      if (!alive) return;
      setExportMode(settings.exportMode);
    });
    return () => {
      alive = false;
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const changeExportMode = (mode: ScanExportMode) => {
    if (mode === exportMode) return;
    setExportMode(mode);
    saveScanSettings({ exportMode: mode }).catch(() => {});
  };

  // 스캔이 끝나면(OK) 치수 JSON 을 읽어 요약 + 2D 평면 모델을 만든다
  useEffect(() => {
    let alive = true;
    if (!done || !jsonUrl) return;
    setReadingJson(true);
    setParseError(null);
    fetch(jsonUrl)
      .then((res) => res.text())
      .then((txt) => {
        if (!alive) return;
        const result = parseRoomPlanExport(txt);
        if (result) {
          setParsed(result);
        } else {
          setParsed(null);
          setParseError('치수 JSON을 읽지 못했어요. 아래 JSON 공유 버튼으로 파일을 확인해 보세요.');
        }
      })
      .catch(() => {
        if (!alive) return;
        setParsed(null);
        setParseError('저장된 치수 파일을 불러오지 못했어요. JSON 공유 버튼으로 열어 보세요.');
      })
      .finally(() => {
        if (alive) setReadingJson(false);
      });
    return () => {
      alive = false;
    };
  }, [done, jsonUrl]);

  // 치수 파싱이 끝나면 목록에 자동 저장 (같은 jsonUrl 이면 중복 저장하지 않음)
  useEffect(() => {
    if (!done || !jsonUrl || !parsed) return;
    if (autoSavedRef.current === jsonUrl) return;
    autoSavedRef.current = jsonUrl;
    let alive = true;
    (async () => {
      try {
        const outcome = await saveScanFromResult(scansRef.current, {
          summary: parsed.summary,
          plan: parsed.plan,
          scanUrl,
          jsonUrl,
          mode: exportMode,
        });
        if (!alive) return;
        if (outcome.added) {
          scansRef.current = outcome.list;
          setScans(outcome.list);
          setSelectedId(outcome.record.id);
          showNotice('목록에 자동 저장됐어요', 3000);
        } else {
          setSelectedId(outcome.record.id);
        }
      } catch {
        // 저장에 실패해도 아래 현재 결과 보기는 그대로 동작한다
      }
    })();
    return () => {
      alive = false;
    };
  }, [done, jsonUrl, parsed, scanUrl, exportMode]);

  const openWalkScan = () => {
    tapHaptic();
    const mod = loadWalkScanModal();
    if (!mod) {
      setWalkNotice('걸으며 3D 스캔은 앱을 새 빌드(21)로 업데이트하면 열려요.');
      return;
    }
    setWalkNotice(null);
    setWalkModal(() => mod);
    setWalkOpen(true);
  };

  /** 360° 로드뷰 도구로 — auto=true 면 그 화면에서 「최근 걷기 스캔으로 자동 로드뷰」가 바로 열린다 */
  const openTours = (auto: boolean) => {
    tapHaptic();
    router.replace(
      { pathname: '/tool/[id]', params: auto ? { id: 'tour', auto: '1' } : { id: 'tour' } } as never,
    );
  };

  const start = async () => {
    tapHaptic();
    setStarting(true);
    setParsed(null);
    setParseError(null);
    setSelectedId(null);
    setEditingId(null);
    setShareOpenId(null);
    setSavedNotice(null);
    autoSavedRef.current = null;
    try {
      await startRoomPlan(`라임_현장스캔_${Date.now()}`);
    } catch {
      // 권한 거부·LiDAR 미지원 기기 등
    } finally {
      setStarting(false);
    }
  };

  const shareText = async (message: string, title: string) => {
    tapHaptic();
    try {
      await Share.share({ message, title });
    } catch {
      // 사용자가 공유 시트를 닫은 경우
    }
  };

  const shareFileUrl = async (url: string | null, label: string) => {
    if (!url) return;
    tapHaptic();
    try {
      await Share.share({ url, title: label });
    } catch {
      // 사용자가 공유 시트를 닫은 경우
    }
  };

  const openQuoteStudio = async (url: string) => {
    tapHaptic();
    try {
      // 앱 안 브라우저 시트로 열면 완료 후 앱으로 돌아온다 (실패 시 시스템 브라우저)
      await WebBrowser.openBrowserAsync(url);
    } catch {
      Linking.openURL(url).catch(() => {});
    }
  };

  const openSavedScan = (scan: StoredScan) => {
    tapHaptic();
    setEditingId(null);
    setShareOpenId(null);
    setShortWallsOpen(false);
    setParseError(null);
    setSelectedId(scan.id);
    onRequestScrollTop?.();
  };

  const closeSavedScan = () => {
    tapHaptic();
    setSelectedId(null);
    setShortWallsOpen(false);
    setParsed(null);
    setParseError(null);
  };

  const beginEditScan = (scan: StoredScan) => {
    tapHaptic();
    setShareOpenId(null);
    setEditingId(scan.id);
    setEditName(scan.name);
    setEditFloor(sanitizeFloorTag(scan.floorTag));
  };

  const saveEditScan = async (id: string) => {
    tapHaptic();
    const res = await updateScanInStore(scansRef.current, id, { name: editName, floorTag: editFloor });
    if (!res.record) return;
    applyScans(res.list);
    setEditingId(null);
    showNotice('이름·층수를 저장했어요');
  };

  const deleteScanNow = async (id: string) => {
    const res = await deleteScanFromStore(scansRef.current, id);
    if (!res.removed) return;
    applyScans(res.list);
    // 원격 공유 링크가 있으면 서버에서도 끊는다 (best effort — 실패해도 목록 삭제는 유지)
    if (res.removed.share?.token) {
      deleteScanShare(res.removed.share.token).catch(() => {});
    }
    if (selectedId === id) {
      setSelectedId(null);
      setParsed(null);
      setParseError(null);
    }
    if (editingId === id) setEditingId(null);
    if (shareOpenId === id) setShareOpenId(null);
    showNotice('스캔을 삭제했어요');
  };

  const confirmDeleteScan = (scan: StoredScan) => {
    tapHaptic();
    const message = `'${scan.name}' 스캔을 목록에서 지울까요? 저장된 3D·JSON 파일도 함께 지워져요.`;
    if (Platform.OS === 'web') {
      // 웹 미리보기에서는 RN Alert 가 동작하지 않아 브라우저 확인창을 쓴다
      const confirmFn = (globalThis as unknown as { confirm?: (m: string) => boolean }).confirm;
      if (typeof confirmFn === 'function' && confirmFn(message)) void deleteScanNow(scan.id);
      return;
    }
    Alert.alert('스캔 삭제', message, [
      { text: '취소', style: 'cancel' },
      { text: '삭제', style: 'destructive', onPress: () => void deleteScanNow(scan.id) },
    ]);
  };

  /* ───── 현장 사진 · 파노라마/360° 사진 (촬영/앨범 → 문서 폴더로 복사 → 보기/삭제) ───── */
  const addScanPhotos = async (scanId: string, source: 'camera' | 'library', kind: ScanPhotoKind) => {
    tapHaptic();
    try {
      const picks = await pickScanImages(source, {
        multiple: true,
        selectionLimit: kind === 'pano' ? 3 : 8,
      });
      if (picks.length === 0) return;
      const res = await addPhotosToStore(scansRef.current, scanId, picks, kind);
      if (!res.record) return;
      applyScans(res.list);
      if (res.added > 0) {
        showNotice(
          kind === 'pano' ? `360° 사진 ${res.added}장을 추가했어요` : `현장 사진 ${res.added}장을 추가했어요`,
        );
      }
    } catch {
      // 권한 거부·취소·지원하지 않는 형식
    }
  };

  const doDeletePhoto = async (scanId: string, photoId: string) => {
    const res = await removePhotoFromStore(scansRef.current, scanId, photoId);
    if (!res.removed) return;
    applyScans(res.list);
    setViewer((cur) => (cur && cur.photo.id === photoId ? null : cur));
    showNotice('사진을 삭제했어요');
  };

  const confirmDeletePhoto = (scanId: string, photo: ScanPhoto) => {
    tapHaptic();
    const message =
      photo.kind === 'pano' ? '이 360° 사진을 스캔에서 지울까요?' : '이 현장 사진을 스캔에서 지울까요?';
    if (Platform.OS === 'web') {
      const confirmFn = (globalThis as unknown as { confirm?: (m: string) => boolean }).confirm;
      if (typeof confirmFn === 'function' && confirmFn(message)) void doDeletePhoto(scanId, photo.id);
      return;
    }
    Alert.alert('사진 삭제', message, [
      { text: '취소', style: 'cancel' },
      { text: '삭제', style: 'destructive', onPress: () => void doDeletePhoto(scanId, photo.id) },
    ]);
  };

  const openPhotoViewer = (scanId: string, photo: ScanPhoto) => {
    tapHaptic();
    setViewer({ scanId, photo });
  };

  /* ───── 앱 안 AR Quick Look (빌드 25 · M1) — RoomPlan USDZ 를 Quick Look(AR)으로 띄운다 ───── */

  const arCameraDeniedAlert = (url: string, label: string, message: string) => {
    Alert.alert('카메라 권한이 필요해요', message, [
      { text: '닫기', style: 'cancel' },
      { text: '공유 시트로 내보내기', onPress: () => void shareFileUrl(url, label) },
      {
        text: '설정 열기',
        onPress: () => {
          Linking.openSettings().catch(() => {});
        },
      },
    ]);
  };

  const openArQuickLook = async (url: string | null, label: string) => {
    tapHaptic();
    if (!url || !storedFileExists(url)) {
      Alert.alert('3D 파일이 없어요', '이 스캔의 3D 파일(USDZ)이 기기에 남아 있지 않아요. 다시 스캔해 주세요.');
      return;
    }
    if (Platform.OS !== 'ios' || !isQuickLookAvailable()) {
      Alert.alert(
        'AR로 보기',
        'AR로 보기는 앱을 새 빌드(25)로 업데이트하면 열려요. 지금은 공유 시트로 3D 파일을 내보낸 뒤 파일 앱에서 길게 눌러 열 수 있어요.',
        [
          { text: '닫기', style: 'cancel' },
          { text: '공유 시트로 내보내기', onPress: () => void shareFileUrl(url, label) },
        ],
      );
      return;
    }
    // AR Quick Look 이 AR 카메라를 쓴다 — 권한이 없으면 먼저 요청하고, 거부면 설정 안내 + 공유 폴백
    try {
      const perm = await Camera.getCameraPermissionsAsync();
      if (!perm.granted) {
        if (perm.canAskAgain) {
          const asked = await Camera.requestCameraPermissionsAsync();
          if (!asked.granted) {
            arCameraDeniedAlert(
              url,
              label,
              'AR로 보려면 라임 앱의 카메라 권한이 필요해요. 설정에서 카메라를 허용해 주세요.',
            );
            return;
          }
        } else {
          arCameraDeniedAlert(
            url,
            label,
            'AR로 보려면 라임 앱의 카메라 권한이 필요해요. 설정에서 카메라를 허용해 주세요.',
          );
          return;
        }
      }
    } catch {
      // 권한 확인을 못 하면 Quick Look 이 자체 안내를 띄운다
    }

    const res = await presentQuickLook(url);
    if (res.ok) return;
    if (res.reason === 'camera_denied') {
      arCameraDeniedAlert(
        url,
        label,
        'AR로 보려면 라임 앱의 카메라 권한이 필요해요. 설정에서 카메라를 허용해 주세요.',
      );
      return;
    }
    if (res.reason === 'file_missing' || res.reason === 'bad_url' || res.reason === 'not_usdz') {
      Alert.alert('AR로 열 수 없어요', '이 스캔의 3D 파일(USDZ)을 찾지 못했어요. 다시 스캔해 주세요.');
      return;
    }
    if (res.reason === 'unsupported_device') {
      Alert.alert('AR로 보기', '이 기기에서는 AR Quick Look 을 열 수 없어요. 공유 시트로 3D 파일을 내보낼 수 있어요.', [
        { text: '닫기', style: 'cancel' },
        { text: '공유 시트로 내보내기', onPress: () => void shareFileUrl(url, label) },
      ]);
      return;
    }
    // 그 밖의 실패(no_presenter · failed · unsupported 등) → 기존 Share 시트 폴백
    Alert.alert('AR로 보지 못했어요', '공유 시트로 3D 파일을 내보낸 뒤 파일 앱에서 길게 눌러 AR로 열어 볼 수 있어요.', [
      { text: '닫기', style: 'cancel' },
      { text: '공유 시트로 내보내기', onPress: () => void shareFileUrl(url, label) },
    ]);
  };

  /* ───── 원격 공유 링크 — USDZ 를 라임 서버에 나눠 올려 https://laim.co.kr/s/<token> 만들기 ───── */

  const createShareLink = async (p: {
    key: string;
    scanUrl: string | null;
    name: string;
    record: StoredScan | null;
  }) => {
    tapHaptic();
    if (linkBusyKey) return;
    if (!p.scanUrl || !storedFileExists(p.scanUrl)) {
      Alert.alert('3D 파일이 없어요', '이 스캔의 3D 파일(USDZ)이 기기에 남아 있지 않아 링크를 만들 수 없어요. 다시 스캔해 주세요.');
      return;
    }
    setLinkBusyKey(p.key);
    setLinkProgress({ key: p.key, text: '공유 링크 준비 중…' });
    try {
      const out = await uploadScanShare(p.scanUrl, scanShareLabelFor(p.name), {
        onProgress: (done, total) => setLinkProgress({ key: p.key, text: formatScanShareProgress(done, total) }),
      });
      const link: ScanShareLink = {
        token: out.token,
        url: out.url,
        createdAt: new Date().toISOString(),
        bytes: out.bytes,
      };
      if (p.record) {
        const res = await updateScanShareInStore(scansRef.current, p.record.id, link);
        if (res.record) applyScans(res.list);
      } else {
        setQuickShare({ scanUrl: p.scanUrl, link });
      }
      showNotice('공유 링크를 만들었어요');
    } catch (err) {
      const message =
        err instanceof ScanShareClientError
          ? err.message
          : '공유 링크를 만들지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.';
      Alert.alert('공유 링크를 만들지 못했어요', message);
    } finally {
      setLinkBusyKey(null);
      setLinkProgress(null);
    }
  };

  const copyShareLink = async (url: string) => {
    tapHaptic();
    try {
      await Clipboard.setStringAsync(url);
      showNotice('공유 링크를 복사했어요');
    } catch {
      Alert.alert('복사하지 못했어요', '링크를 길게 눌러 복사해 주세요.');
    }
  };

  const shareLinkSheet = async (link: ScanShareLink) => {
    tapHaptic();
    try {
      await Share.share({
        message: `라임 3D 스캔이에요. 아이폰 사파리에서 열면 AR로 실제 공간에 띄워 볼 수 있어요.\n${link.url}`,
        url: link.url,
        title: '라임 3D 스캔',
      });
    } catch {
      // 공유 시트를 닫은 경우
    }
  };

  const openShareLinkInBrowser = async (url: string) => {
    tapHaptic();
    // 인앱 브라우저 시트는 AR Quick Look 을 못 띄울 수 있어 기본 사파리로 연다
    Linking.openURL(url).catch(() => {
      Alert.alert('링크를 열지 못했어요', url);
    });
  };

  const removeShareLink = (p: { key: string; link: ScanShareLink; record: StoredScan | null }) => {
    tapHaptic();
    const doRemove = async () => {
      setLinkBusyKey(p.key);
      try {
        await deleteScanShare(p.link.token);
        if (p.record) {
          const res = await updateScanShareInStore(scansRef.current, p.record.id, null);
          if (res.record) applyScans(res.list);
        } else {
          setQuickShare((cur) => (cur && cur.link.token === p.link.token ? null : cur));
        }
        showNotice('공유 링크를 끊었어요');
      } catch (err) {
        const message =
          err instanceof ScanShareClientError
            ? err.message
            : '링크를 끊지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.';
        Alert.alert('링크를 끊지 못했어요', message);
      } finally {
        setLinkBusyKey(null);
      }
    };
    Alert.alert(
      '공유 링크 끊기',
      '이 링크로는 더 이상 3D 스캔을 볼 수 없어요. 링크를 받은 사람도 바로 열 수 없게 돼요.',
      [
        { text: '취소', style: 'cancel' },
        { text: '링크 끊기', style: 'destructive', onPress: () => void doRemove() },
      ],
    );
  };

  /** 원격 공유 링크 블록 — 결과 카드와 저장 목록 '보내기' 패널이 같이 쓴다 */
  const renderShareLinkSection = (p: {
    shareKey: string;
    scanUrl: string | null;
    name: string;
    record: StoredScan | null;
    link: ScanShareLink | null;
    compact?: boolean;
  }) => {
    const busy = linkBusyKey === p.shareKey;
    const busyText = linkProgress && linkProgress.key === p.shareKey ? linkProgress.text : '공유 링크 준비 중…';
    if (p.link) {
      return (
        <View style={styles.shareLinkBox}>
          <Text style={styles.shareLinkLabel}>공유 링크 · 받는 사람은 로그인 없이 열 수 있어요</Text>
          <Text selectable style={styles.shareLinkUrl}>
            {p.link.url}
          </Text>
          <View style={styles.scanActionRow}>
            <PressableScale
              onPress={() => copyShareLink(p.link!.url)}
              style={[styles.scanSubBtn, styles.scanSubBtnPrimary]}
              haptic="light"
            >
              <Ionicons name="copy-outline" size={15} color={colors.limeInk} />
              <Text style={styles.scanSubBtnTextPrimary}>복사</Text>
            </PressableScale>
            <PressableScale onPress={() => shareLinkSheet(p.link!)} style={styles.scanSubBtn} haptic="light">
              <Ionicons name="share-outline" size={15} color={colors.ink2} />
              <Text style={styles.scanSubBtnText}>공유 시트</Text>
            </PressableScale>
            <PressableScale
              onPress={() => openShareLinkInBrowser(p.link!.url)}
              style={styles.scanSubBtn}
              haptic="light"
            >
              <Ionicons name="open-outline" size={15} color={colors.ink2} />
              <Text style={styles.scanSubBtnText}>열기</Text>
            </PressableScale>
          </View>
          <PressableScale
            onPress={() => removeShareLink({ key: p.shareKey, link: p.link!, record: p.record })}
            style={styles.scanSubBtnFull}
            haptic="light"
          >
            <Ionicons name="link-outline" size={16} color={colors.ink2} />
            <Text style={styles.scanSubBtnText}>{busy ? '링크 끊는 중…' : '링크 끊기'}</Text>
          </PressableScale>
        </View>
      );
    }
    return (
      <View style={p.compact ? undefined : styles.scanBridgeBox}>
        <PressableScale
          onPress={() =>
            createShareLink({
              key: p.shareKey,
              scanUrl: p.scanUrl,
              name: p.name,
              record: p.record,
            })
          }
          style={[styles.scanSubBtnFull, styles.scanBridgeBtn, styles.scanSubBtnPrimary]}
          haptic="light"
        >
          <Ionicons name="link-outline" size={16} color={colors.limeInk} />
          <Text style={styles.scanSubBtnTextPrimary}>{busy ? busyText : '링크 공유 (현장 밖에서 보기)'}</Text>
        </PressableScale>
        {p.compact ? null : (
          <Text style={styles.hintText}>
            3D 파일을 라임 서버에 올려 공유 링크를 만들어요. 링크를 받은 사람은 로그인 없이 아이폰 사파리에서 AR로
            실제 공간에 띄워 볼 수 있어요. (최대 60MB)
          </Text>
        )}
      </View>
    );
  };

  // 현재 결과 뷰: 선택한 저장 스캔 → 없으면 방금 스캔한 결과
  const selected = selectedId ? scans.find((s) => s.id === selectedId) ?? null : null;

  type ResultView = {
    summary: RoomPlanSummary;
    plan: FloorPlanModel;
    scanUrl: string | null;
    jsonUrl: string | null;
    record: StoredScan | null;
  };

  const view: ResultView | null = selected
    ? {
        summary: selected.summary,
        plan: selected.plan,
        scanUrl: selected.scanUrl,
        jsonUrl: selected.jsonUrl,
        record: selected,
      }
    : done && parsed
      ? { summary: parsed.summary, plan: parsed.plan, scanUrl, jsonUrl, record: null }
      : null;

  // 결과 뷰 한 벌: 요약 · 2D 평면도 · 치수 표 · 물량/견적 연동 · 공유
  const renderResult = (v: ResultView) => {
    const sum = v.summary;
    const calcSeed = buildCalcSeed(sum);
    const studioUrl = buildQuoteStudioUrl(sum);
    const scanFileOk = storedFileExists(v.scanUrl);
    const jsonFileOk = storedFileExists(v.jsonUrl);
    const heightNote = heightSpreadNote(sum);
    const shareKey = v.record ? v.record.id : '__current__';
    const shareLink: ScanShareLink | null =
      v.record?.share ?? (v.scanUrl && quickShare && quickShare.scanUrl === v.scanUrl ? quickShare.link : null);
    const shortWallCount = sum.walls.filter((w) => w.widthM < SHORT_WALL_M).length;
    const longWallCount = sum.walls.length - shortWallCount;
    // 700mm 미만 조각 벽이 4개 이상이면 기본은 접어 두고 버튼으로 펼친다
    const collapsibleWalls = shortWallCount >= SHORT_WALL_COLLAPSE_MIN && longWallCount > 0;
    const visibleWalls = collapsibleWalls && !shortWallsOpen ? sum.walls.filter((w) => w.widthM >= SHORT_WALL_M) : sum.walls;
    return (
      <View style={styles.scanDoneWrap}>
        {v.record ? (
          <View style={styles.scanOpenHead}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.scanOpenLabel}>저장된 스캔</Text>
              <Text style={styles.scanOpenName} numberOfLines={1}>
                {v.record.name}
                {v.record.floorTag ? ` · ${v.record.floorTag}` : ''} · {exportModeLabel(v.record.mode)}
              </Text>
            </View>
            <PressableScale onPress={closeSavedScan} style={styles.scanOpenClose} haptic="light">
              <Ionicons name="close" size={14} color={colors.ink2} />
              <Text style={styles.scanOpenCloseText}>닫기</Text>
            </PressableScale>
          </View>
        ) : null}

        <View style={styles.sumBox}>
          <SumCell
            val={sum.floorSqm !== null ? `${(sum.floorSqm / PYEONG).toFixed(1)}평` : '-'}
            label={
              sum.floorSqm !== null
                ? `${sum.floorEstimated ? '추정 ' : ''}${sum.floorSqm.toFixed(1)}㎡`
                : '바닥 면적'
            }
          />
          <View style={styles.sumDiv} />
          <SumCell val={`${sum.wallTotalSqm.toFixed(1)}㎡`} label={`벽 ${sum.walls.length}면`} />
          <View style={styles.sumDiv} />
          <SumCell val={sum.avgHeightM > 0 ? `${sum.avgHeightM.toFixed(2)}m` : '-'} label="평균 천장고" />
        </View>

        <View style={styles.scanMetaRow}>
          <Text style={styles.scanMetaText}>둘레 {sum.perimeterM.toFixed(2)}m</Text>
          <Text style={styles.scanMetaDot}>·</Text>
          <Text style={styles.scanMetaText}>문 {sum.doors.length}</Text>
          <Text style={styles.scanMetaDot}>·</Text>
          <Text style={styles.scanMetaText}>창문 {sum.windows.length}</Text>
          {sum.openings.length > 0 ? (
            <>
              <Text style={styles.scanMetaDot}>·</Text>
              <Text style={styles.scanMetaText}>개구부 {sum.openings.length}</Text>
            </>
          ) : null}
        </View>

        {heightNote ? <Text style={styles.scanHeightNote}>{heightNote}</Text> : null}

        {/* 2D 평면도 — 스캔한 벽·문·창문을 위에서 본 도면 (RN View 절대 위치 + 회전) */}
        <View style={styles.planBox}>
          <View style={styles.planHeadRow}>
            <Text style={styles.planTitle}>2D 평면도</Text>
            <Text style={styles.planCap}>
              위에서 본 벽 구조 · 치수 mm{v.plan.roomCount > 1 ? ` · 방 ${v.plan.roomCount}개` : ''}
            </Text>
          </View>
          <RoomPlanDiagram
            plan={v.plan}
            areaText={
              sum.floorSqm !== null
                ? `${sum.floorEstimated ? '≈' : ''}${(sum.floorSqm / PYEONG).toFixed(1)}평`
                : ''
            }
          />
        </View>

        {sum.walls.length > 0 ? (
          <View style={styles.scanTable}>
            {visibleWalls.map((w, idx) => (
              <ResultRow
                key={w.id}
                name={w.id}
                note={`가로 ${fmtMm(w.widthM)} × 높이 ${fmtMm(w.heightM)}`}
                val={`${w.areaSqm.toFixed(1)}㎡`}
                last={idx === visibleWalls.length - 1}
              />
            ))}
            {collapsibleWalls ? (
              <PressableScale
                onPress={() => {
                  tapHaptic();
                  setShortWallsOpen((open) => !open);
                }}
                style={styles.shortWallToggle}
                haptic="light"
                accessibilityLabel="짧은 조각 벽 펼치기"
              >
                <Text style={styles.shortWallToggleText}>
                  {shortWallsOpen
                    ? `짧은 조각 벽 ${shortWallCount}개 접기`
                    : `짧은 조각 벽 ${shortWallCount}개 포함 · 펼쳐서 보기`}
                </Text>
                <Ionicons name={shortWallsOpen ? 'chevron-up' : 'chevron-down'} size={14} color={colors.ink2} />
              </PressableScale>
            ) : null}
          </View>
        ) : null}

        {sum.doors.length > 0 || sum.windows.length > 0 ? (
          <View style={styles.scanTable}>
            {sum.doors.map((d, idx) => (
              <ResultRow
                key={`door-${idx}`}
                name={`문 ${idx + 1}`}
                note="폭 × 높이"
                val={`${fmtMm(d.widthM)} × ${fmtMm(d.heightM)}`}
                last={idx === sum.doors.length - 1 && sum.windows.length === 0}
              />
            ))}
            {sum.windows.map((w, idx) => (
              <ResultRow
                key={`win-${idx}`}
                name={`창문 ${idx + 1}`}
                note="폭 × 높이"
                val={`${fmtMm(w.widthM)} × ${fmtMm(w.heightM)}`}
                last={idx === sum.windows.length - 1}
              />
            ))}
          </View>
        ) : null}

        {/* 후속 3종 — 물량 계산기 자동 입력 · (위) 2D 평면도 · 수공간 견적 스튜디오 연동 */}
        {calcSeed || studioUrl ? (
          <View style={styles.scanBridgeBox}>
            {calcSeed ? (
              <PressableScale
                onPress={() => {
                  tapHaptic();
                  onSendToCalc(calcSeed);
                }}
                style={[styles.scanSubBtnFull, styles.scanBridgeBtn, styles.scanSubBtnPrimary]}
                haptic="light"
              >
                <Ionicons name="calculator-outline" size={16} color={colors.limeInk} />
                <Text style={styles.scanSubBtnTextPrimary}>물량 계산기로 보내기</Text>
              </PressableScale>
            ) : null}
            {studioUrl ? (
              <PressableScale
                onPress={() => openQuoteStudio(studioUrl)}
                style={[styles.scanSubBtnFull, styles.scanBridgeBtn, styles.scanSubBtnPrimary]}
                haptic="light"
              >
                <Ionicons name="document-text-outline" size={16} color={colors.limeInk} />
                <Text style={styles.scanSubBtnTextPrimary}>수공간 견적 스튜디오로 보내기</Text>
              </PressableScale>
            ) : null}
            <Text style={styles.hintText}>
              물량 계산기는 스캔의 바닥·벽 면적을 그대로 써요. 견적 스튜디오에는 바닥·벽·천장고·문·창문 요약이
              넘어가요.
            </Text>
          </View>
        ) : null}

        {/* 앱 안 AR Quick Look (빌드 25 · M1) — 실제 바닥에 1:1로 세워 걸어 다니며 본다 */}
        {scanFileOk ? (
          <View style={styles.scanBridgeBox}>
            <PressableScale
              onPress={() => openArQuickLook(v.scanUrl, v.record?.name ?? '라임 3D 스캔 (USDZ)')}
              style={[styles.scanSubBtnFull, styles.scanBridgeBtn, styles.scanSubBtnPrimary]}
              haptic="medium"
            >
              <Ionicons name="cube" size={17} color={colors.limeInk} />
              <Text style={styles.scanSubBtnTextPrimary}>AR로 보기 — 실제 공간에 띄워 보기</Text>
            </PressableScale>
          </View>
        ) : null}

        {scanFileOk || jsonFileOk ? (
          <View style={styles.scanActionRow}>
            {scanFileOk ? (
              <PressableScale
                onPress={() => shareFileUrl(v.scanUrl, '라임 3D 스캔 (USDZ)')}
                style={[styles.scanSubBtn, styles.scanSubBtnPrimary]}
                haptic="light"
              >
                <Ionicons name="cube-outline" size={16} color={colors.limeInk} />
                <Text style={styles.scanSubBtnTextPrimary}>3D 파일 공유</Text>
              </PressableScale>
            ) : null}
            {jsonFileOk ? (
              <PressableScale
                onPress={() => shareFileUrl(v.jsonUrl, '라임 스캔 치수 (JSON)')}
                style={styles.scanSubBtn}
                haptic="light"
              >
                <Ionicons name="document-text-outline" size={16} color={colors.ink2} />
                <Text style={styles.scanSubBtnText}>JSON 공유</Text>
              </PressableScale>
            ) : null}
          </View>
        ) : null}

        {/* 원격 공유 링크 — 현장 밖에서도 3D·AR로 보기 (링크를 받은 사람만 · 로그인 불필요) */}
        {Platform.OS !== 'web' && scanFileOk
          ? renderShareLinkSection({
              shareKey,
              scanUrl: v.scanUrl,
              name: v.record?.name ?? '라임 3D 스캔',
              record: v.record,
              link: shareLink,
            })
          : null}

        <PressableScale
          onPress={() => shareText(buildSummaryText(sum), '라임 3D 스캔 치수 요약')}
          style={styles.scanSubBtnFull}
          haptic="light"
        >
          <Ionicons name="share-outline" size={16} color={colors.ink2} />
          <Text style={styles.scanSubBtnText}>치수 요약 공유·복사</Text>
        </PressableScale>

        {/* 현장 실제 사진 · 파노라마/360° 사진 (저장된 스캔에만 버팀) */}
        {v.record ? (
          <View style={styles.photoBox}>
            <View style={styles.planHeadRow}>
              <Text style={styles.planTitle}>현장 사진 ({(v.record.photos ?? []).length})</Text>
              <Text style={styles.planCap}>사진을 누르면 크게 · 360°는 돌려 볼 수 있어요</Text>
            </View>
            {(v.record.photos ?? []).length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.photoRow}
              >
                {(v.record.photos ?? []).map((p) => (
                  <View key={p.id} style={styles.photoThumbWrap}>
                    <PressableScale
                      onPress={() => openPhotoViewer(v.record!.id, p)}
                      style={styles.photoThumbBtn}
                      haptic="light"
                    >
                      <Image source={{ uri: p.uri }} style={styles.photoThumb} contentFit="cover" />
                      {p.kind === 'pano' ? (
                        <View style={styles.photoPanoTag}>
                          <Text style={styles.photoPanoTagText}>360°</Text>
                        </View>
                      ) : null}
                    </PressableScale>
                    <PressableScale
                      onPress={() => confirmDeletePhoto(v.record!.id, p)}
                      style={styles.photoDel}
                      haptic="light"
                      accessibilityLabel="사진 삭제"
                    >
                      <Ionicons name="close" size={12} color="#FFFFFF" />
                    </PressableScale>
                  </View>
                ))}
              </ScrollView>
            ) : (
              <Text style={styles.hintText}>
                현장 사진을 붙여 두면 스캔과 함께 다시 볼 수 있어요.
              </Text>
            )}
            <View style={styles.photoAddRow}>
              <PressableScale
                onPress={() => addScanPhotos(v.record!.id, 'camera', 'photo')}
                style={styles.photoAddBtn}
                haptic="light"
              >
                <Ionicons name="camera-outline" size={15} color={colors.ink2} />
                <Text style={styles.photoAddText}>촬영</Text>
              </PressableScale>
              <PressableScale
                onPress={() => addScanPhotos(v.record!.id, 'library', 'photo')}
                style={styles.photoAddBtn}
                haptic="light"
              >
                <Ionicons name="images-outline" size={15} color={colors.ink2} />
                <Text style={styles.photoAddText}>앨범</Text>
              </PressableScale>
            </View>
            <PressableScale
              onPress={() => addScanPhotos(v.record!.id, 'library', 'pano')}
              style={[styles.scanSubBtnFull, styles.scanBridgeBtn]}
              haptic="light"
            >
              <Ionicons name="sync-circle-outline" size={16} color={colors.limeInk} />
              <Text style={styles.scanSubBtnTextPrimary}>파노라마 / 360° 사진 추가</Text>
            </PressableScale>
            <Text style={styles.hintText}>
              아이폰 파노라마·360° 카메라 사진을 올려 좌우로 돌려 볼 수 있어요. 구면 자동 스티칭·3D 공간 재구성은
              지원하지 않아요.
            </Text>
          </View>
        ) : null}
      </View>
    );
  };

  // 저장된 스캔 목록 카드 — 최신순 · 열기 · 이름/층수 수정 · 보내기 · 삭제
  const renderSavedScans = () => (
    <View style={styles.card}>
      <View style={styles.headRow}>
        <Text style={styles.cardTitle}>저장된 스캔 ({scans.length})</Text>
        {savedNotice ? <Text style={styles.countText}>{savedNotice}</Text> : null}
      </View>
      <Text style={styles.cardSub}>
        누르면 2D 평면도·치수·물량·견적 연동을 다시 열어요.
      </Text>

      {scans.length === 0 ? (
        <View style={styles.savedEmpty}>
          <Ionicons name="scan-outline" size={22} color={colors.ink4} />
          <Text style={styles.savedEmptyText}>스캔하면 여기에 자동 저장돼요</Text>
        </View>
      ) : (
        <View style={styles.savedList}>
          {scans.map((scan) => {
            const active = scan.id === selectedId;
            const editing = editingId === scan.id;
            const shareOpen = shareOpenId === scan.id;
            const scanFileOk = storedFileExists(scan.scanUrl);
            const jsonFileOk = storedFileExists(scan.jsonUrl);
            return (
              <View key={scan.id} style={[styles.savedItem, active && styles.savedItemOn]}>
                <PressableScale onPress={() => openSavedScan(scan)} style={styles.savedItemMain} haptic="light">
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={styles.savedNameRow}>
                      <Text style={styles.savedName} numberOfLines={1}>
                        {scan.name}
                      </Text>
                      {scan.floorTag ? (
                        <View style={styles.savedFloorTag}>
                          <Text style={styles.savedFloorTagText}>{scan.floorTag}</Text>
                        </View>
                      ) : null}
                      <View style={styles.savedModeTag}>
                        <Text style={styles.savedModeTagText}>{exportModeLabel(scan.mode)}</Text>
                      </View>
                      {scan.share ? (
                        <View style={styles.savedFloorTag}>
                          <Text style={styles.savedFloorTagText}>공유 중</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.savedDate}>{formatScanDate(scan.createdAt)}</Text>
                    <View style={styles.savedMetaRow}>
                      {[...scanSpecPieces(scan.summary), scanPhotoSpec(scan.photos)]
                        .filter((piece): piece is string => !!piece)
                        .map((piece, i) => (
                          <Text key={`meta-${i}`} style={styles.savedMetaPiece}>
                            {i === 0 ? piece : `·\u00a0${piece}`}
                          </Text>
                        ))}
                    </View>
                  </View>
                  <Ionicons name={active ? 'chevron-up' : 'chevron-forward'} size={16} color={colors.ink3} />
                </PressableScale>

                {editing ? (
                  <View style={styles.savedPanel}>
                    <Text style={styles.savedPanelLabel}>현장명</Text>
                    <TextInput
                      value={editName}
                      onChangeText={setEditName}
                      placeholder="예: 잠실 17평 거실"
                      placeholderTextColor={colors.ink4}
                      style={styles.input}
                    />
                    <Text style={styles.savedPanelLabel}>층수</Text>
                    <View style={styles.chipRow}>
                      {(['', ...FLOOR_TAGS] as const).map((tag) => (
                        <Chip
                          key={tag || 'none'}
                          label={tag || '선택 안 함'}
                          active={editFloor === tag}
                          onPress={() => setEditFloor(tag)}
                          compact
                        />
                      ))}
                    </View>
                    <View style={styles.scanActionRow}>
                      <PressableScale
                        onPress={() => {
                          tapHaptic();
                          setEditingId(null);
                        }}
                        style={styles.scanSubBtn}
                        haptic="light"
                      >
                        <Text style={styles.scanSubBtnText}>취소</Text>
                      </PressableScale>
                      <PressableScale
                        onPress={() => saveEditScan(scan.id)}
                        style={[styles.scanSubBtn, styles.scanSubBtnPrimary]}
                        haptic="light"
                      >
                        <Text style={styles.scanSubBtnTextPrimary}>저장</Text>
                      </PressableScale>
                    </View>
                  </View>
                ) : (
                  <>
                    <View style={styles.savedActions}>
                      <PressableScale
                        onPress={() => {
                          tapHaptic();
                          setEditingId(null);
                          setShareOpenId(shareOpen ? null : scan.id);
                        }}
                        style={styles.savedActionBtn}
                        haptic="light"
                      >
                        <Ionicons name="share-outline" size={14} color={colors.ink2} />
                        <Text style={styles.savedActionText}>보내기</Text>
                      </PressableScale>
                      <PressableScale onPress={() => beginEditScan(scan)} style={styles.savedActionBtn} haptic="light">
                        <Ionicons name="create-outline" size={14} color={colors.ink2} />
                        <Text style={styles.savedActionText}>이름·층수</Text>
                      </PressableScale>
                      <PressableScale onPress={() => confirmDeleteScan(scan)} style={styles.savedActionBtn} haptic="light">
                        <Ionicons name="trash-outline" size={14} color={colors.danger} />
                        <Text style={[styles.savedActionText, styles.savedActionTextDanger]}>삭제</Text>
                      </PressableScale>
                    </View>
                    {shareOpen ? (
                      <View style={styles.savedPanel}>
                        {scanFileOk ? (
                          <PressableScale
                            onPress={() => openArQuickLook(scan.scanUrl, scan.name)}
                            style={[styles.scanSubBtnFull, styles.scanBridgeBtn, styles.scanSubBtnPrimary]}
                            haptic="light"
                          >
                            <Ionicons name="cube" size={16} color={colors.limeInk} />
                            <Text style={styles.scanSubBtnTextPrimary}>AR로 보기</Text>
                          </PressableScale>
                        ) : null}
                        {Platform.OS !== 'web' && scanFileOk
                          ? renderShareLinkSection({
                              shareKey: scan.id,
                              scanUrl: scan.scanUrl,
                              name: scan.name,
                              record: scan,
                              link: scan.share ?? null,
                              compact: true,
                            })
                          : null}
                        <PressableScale
                          onPress={() => shareText(buildSummaryText(scan.summary), '라임 3D 스캔 치수 요약')}
                          style={styles.scanSubBtnFull}
                          haptic="light"
                        >
                          <Ionicons name="document-text-outline" size={16} color={colors.limeInk} />
                          <Text style={styles.scanSubBtnTextPrimary}>치수 요약 보내기</Text>
                        </PressableScale>
                        {scanFileOk ? (
                          <PressableScale
                            onPress={() => shareFileUrl(scan.scanUrl, '라임 3D 스캔 (USDZ)')}
                            style={styles.scanSubBtnFull}
                            haptic="light"
                          >
                            <Ionicons name="cube-outline" size={16} color={colors.ink2} />
                            <Text style={styles.scanSubBtnText}>3D 파일 (USDZ) 보내기</Text>
                          </PressableScale>
                        ) : null}
                        {jsonFileOk ? (
                          <PressableScale
                            onPress={() => shareFileUrl(scan.jsonUrl, '라임 스캔 치수 (JSON)')}
                            style={styles.scanSubBtnFull}
                            haptic="light"
                          >
                            <Ionicons name="code-slash-outline" size={16} color={colors.ink2} />
                            <Text style={styles.scanSubBtnText}>JSON 파일 보내기</Text>
                          </PressableScale>
                        ) : null}
                        {!scanFileOk && !jsonFileOk ? (
                          <Text style={styles.hintText}>
                            파일이 기기에 남아 있지 않아 치수 요약으로 보낼 수 있어요.
                          </Text>
                        ) : null}
                      </View>
                    ) : null}
                  </>
                )}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );

  const photoViewer = (
    <ScanPhotoViewer
      visible={!!viewer}
      photo={viewer?.photo ?? null}
      scanName={viewer ? scans.find((s) => s.id === viewer.scanId)?.name : undefined}
      onClose={() => setViewer(null)}
      onDelete={viewer ? (p) => confirmDeletePhoto(viewer.scanId, p) : undefined}
    />
  );

  if (roadviewGuide) {
    // ── 미지원 기기(아이폰 일반 모델 · 안드로이드 · 판단 실패) — 3D 스캔 대신 걷기 스캔 → 360° 로드뷰 안내 화면 ──
    //    LiDAR 방 스캔 버튼은 빼고, 걷기 스캔으로 로드뷰를 만드는 길을 크게 안내한다.
    //    저장된 3D 스캔은 그대로 열어 볼 수 있다.
    const selectedView: ResultView | null = selected
      ? {
          summary: selected.summary,
          plan: selected.plan,
          scanUrl: selected.scanUrl,
          jsonUrl: selected.jsonUrl,
          record: selected,
        }
      : null;
    return (
      <View style={{ gap: sp.md }}>
        <ScanRoadviewGuide
          recentWalk={walkNative ? recentWalk : null}
          walkAvailable={walkNative}
          onWalkScan={openWalkScan}
          onMakeRoadview={() => openTours(true)}
          onOpenTours={() => openTours(false)}
        />
        {walkNotice ? <Text style={styles.hintText}>{walkNotice}</Text> : null}
        {selectedView ? <View style={styles.card}>{renderResult(selectedView)}</View> : null}

        {/* 걷기 스캔 — 백그라운드 3D 생성 진행 카드 + 완성 저장 목록 (걷기 스캔이 되는 기기에서만) */}
        {walkNative ? <WalkSplatPanel /> : null}

        {renderSavedScans()}
        {photoViewer}
        {walkOpen && WalkModal ? (
          <WalkModal
            onClose={() => {
              setWalkOpen(false);
              // 걷기 스캔을 마치고 돌아왔는지 확인 → 주 버튼이 「최근 걷기 스캔으로 로드뷰 만들기」로 바뀐다
              refreshRecentWalk();
            }}
            onMakeRoadview={() => {
              // 걷기 스캔 결과 버튼 한 번 → 바로 자동 로드뷰(파노라마·화살표·계단 자동)로 이어서 열기
              setWalkOpen(false);
              openTours(true);
            }}
            roomSummary={scans[0]?.summary ?? null}
            onGoCalc={
              scans[0]?.summary
                ? () => {
                    const seed = buildCalcSeed(scans[0].summary);
                    if (seed) onSendToCalc(seed);
                  }
                : undefined
            }
          />
        ) : null}
      </View>
    );
  }

  return (
    <View style={{ gap: sp.md }}>
      <View style={[styles.card, { borderColor: colors.limeLine }]}>
        <View style={styles.headRow}>
          <Text style={styles.cardTitle}>걸으며 3D 스캔</Text>
          <View style={styles.walkBadge}>
            <Text style={styles.walkBadgeText}>NEW</Text>
          </View>
        </View>
        <Text style={styles.cardSub}>
          걷는 동안 카메라가 프레임을 모아 3D 공간으로 만들어요. 두 지점을 찍어 거리도 잴 수 있어요.
        </Text>
        <PressableScale onPress={openWalkScan} style={styles.scanBtn} haptic="medium">
          <Ionicons name="walk-outline" size={18} color={colors.onLime} />
          <Text style={styles.scanBtnText}>걸으며 스캔 시작</Text>
        </PressableScale>
        {walkNotice ? <Text style={styles.hintText}>{walkNotice}</Text> : null}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>방 스캔 (LiDAR)</Text>
        <Text style={styles.cardSub}>
          방을 한 바퀴 훑으면 벽·문·창문 치수가 자동으로 잡혀요.
        </Text>

        <Text style={styles.fieldLabel}>스캔 방식</Text>
        <View style={styles.chipRow}>
          <Chip
            label="도면용(깔끔한 화이트)"
            active={exportMode === 'parametric'}
            onPress={() => changeExportMode('parametric')}
          />
          <Chip
            label="실제 질감(사진 느낌)"
            active={exportMode === 'model'}
            onPress={() => changeExportMode('model')}
          />
        </View>
        <Text style={styles.hintText}>
          {exportMode === 'model'
            ? '실제 질감 모드는 사진 질감이 입혀진 3D 모델로 저장돼요(iOS 17 이상). 파일이 커질 수 있어요.'
            : '도면용은 벽·바닥이 깔끔한 화이트 모델로 저장돼요.'}
        </Text>

        <PressableScale onPress={start} style={styles.scanBtn} haptic="medium">
          <Ionicons name="scan-outline" size={18} color={colors.onLime} />
          <Text style={styles.scanBtnText}>
            {starting ? '스캔 화면 여는 중…' : done ? '다시 스캔하기' : '방 스캔 시작'}
          </Text>
        </PressableScale>

        {savedNotice ? (
          <View style={styles.savedToast}>
            <Ionicons name="checkmark-circle" size={15} color={colors.limeInk} />
            <Text style={styles.savedToastText}>{savedNotice}</Text>
          </View>
        ) : null}

        {view ? (
          renderResult(view)
        ) : done && (readingJson || parseError) ? (
          <View style={styles.scanDoneWrap}>
            {readingJson ? (
              <View style={styles.bigBox}>
                <Text style={styles.bigLabel}>스캔 완료</Text>
                <Text style={styles.bigNote}>치수를 정리하는 중…</Text>
              </View>
            ) : (
              <>
                <View style={styles.bigBox}>
                  <Text style={styles.bigLabel}>스캔 완료</Text>
                  <Text style={styles.bigVal}>3D 파일 저장됨</Text>
                  {parseError ? <Text style={styles.bigNote}>{parseError}</Text> : null}
                </View>
                <View style={styles.scanActionRow}>
                  {scanUrl ? (
                    <PressableScale
                      onPress={() => openArQuickLook(scanUrl, '라임 3D 스캔 (USDZ)')}
                      style={[styles.scanSubBtn, styles.scanSubBtnPrimary]}
                      haptic="light"
                    >
                      <Ionicons name="cube" size={16} color={colors.limeInk} />
                      <Text style={styles.scanSubBtnTextPrimary}>AR로 보기</Text>
                    </PressableScale>
                  ) : null}
                  {scanUrl ? (
                    <PressableScale
                      onPress={() => shareFileUrl(scanUrl, '라임 3D 스캔 (USDZ)')}
                      style={[styles.scanSubBtn, styles.scanSubBtnPrimary]}
                      haptic="light"
                    >
                      <Ionicons name="cube-outline" size={16} color={colors.limeInk} />
                      <Text style={styles.scanSubBtnTextPrimary}>3D 파일 공유</Text>
                    </PressableScale>
                  ) : null}
                  {jsonUrl ? (
                    <PressableScale
                      onPress={() => shareFileUrl(jsonUrl, '라임 스캔 치수 (JSON)')}
                      style={styles.scanSubBtn}
                      haptic="light"
                    >
                      <Ionicons name="document-text-outline" size={16} color={colors.ink2} />
                      <Text style={styles.scanSubBtnText}>JSON 공유</Text>
                    </PressableScale>
                  ) : null}
                </View>
              </>
            )}
          </View>
        ) : null}

        {canceled ? (
          <Text style={styles.hintText}>스캔이 취소됐어요. 다시 시작해 보세요.</Text>
        ) : null}

        {errorMessage ? <Text style={styles.hintText}>{errorMessage}</Text> : null}

        <Text style={styles.hintText} lineBreakStrategyIOS="hangul-word" textBreakStrategy="balanced">
          방을 한 바퀴 돌며 모서리까지 비춰 주세요. 결과는 자동 저장돼요.
        </Text>
      </View>

      {/* 걷며 3D 스캔 — 백그라운드 생성 진행 카드 + 완성 저장 목록 (탭하면 3D 뷰어) */}
      <WalkSplatPanel />

      {renderSavedScans()}
      {photoViewer}
      {walkOpen && WalkModal ? (
        <WalkModal
          onClose={() => setWalkOpen(false)}
          roomSummary={scans[0]?.summary ?? null}
          onGoCalc={
            scans[0]?.summary
              ? () => {
                  const seed = buildCalcSeed(scans[0].summary);
                  if (seed) onSendToCalc(seed);
                }
              : undefined
          }
        />
      ) : null}
    </View>
  );
}

