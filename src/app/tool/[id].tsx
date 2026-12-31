import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CalcTool, PayTool, StairTool, TileTool, UnitTool } from '@/components/CalcTools';
import { PressableScale } from '@/components/PressableScale';
import { SensorFallback } from '@/components/SensorFallback';
import { ToolFrame } from '@/components/ToolFrame';
import { ToolGuideSheet, useToolGuide } from '@/components/ToolGuideSheet';
import {
  decodeCalcSeed,
  encodeCalcSeed,
  getTool,
  isToolId,
  toolFallbackNotice,
  type ToolFallback,
  type ToolId,
  type ToolRuntimeEnv,
} from '@/domain/toolsCatalog';
import { colors, radius, sp, themedStyles, useThemeVersion } from '@/theme/tokens';
import { useWalkSplat } from '@/store/WalkSplatStore';
import { isArWorldTrackingSupported, isWalkNativeAvailable } from '../../../modules/laim-walk';

/**
 * 현장 도구 전체 화면 (/tool/[id]) — 도구 메뉴 그리드에서 박스를 누르면 아래에서 슬라이드 업으로 열린다.
 *  · 계산·기록 도구: ToolFrame(상단 LAIM · 도구명 + ? 설명서, 하단 큰 전원 버튼) 안에 본문 — 웹에서도 동작
 *  · 3D 스캔·프로젝터 매핑: 같은 ToolFrame 안에 기존 본문(ScanTool · MappingTool)
 *  · 카메라 레이저 레벨: 자체 풀스크린 화면(카메라 위 십자선) — 처음 안내·설명서는 그 화면 안에 붙어 있다
 *  · AR 줄자: 처음 안내를 닫으면 AR 줄자 카메라 화면이 바로 열리고, 닫으면 도구 메뉴로 돌아온다
 *  · 카메라·센서를 쓸 수 없는 기기(웹 등)에서는 SensorFallback 짧은 안내 + 치수 직접 입력 길을 보여 준다
 *
 *  ※ ScanTool(expo-roomplan) · ArRuler(LaimWalk 뷰) · CameraLaserLevel(expo-camera·expo-sensors) · MappingTool 은
 *    그 도구를 실제로 열 때만 지연 require 한다. 도구 메뉴·계산 도구만 쓰는 화면에서 네이티브 모듈이 미리 로드되지 않게.
 */

type ScanToolModule = typeof import('@/components/ScanTool');
type ArRulerModule = typeof import('@/components/ArRuler');
type LaserModule = typeof import('@/components/CameraLaserLevel');
type MappingModule = typeof import('@/components/MappingTool');
type DocScanModule = typeof import('@/components/DocScanTool');
type TourModule = typeof import('@/components/TourTool');
type NoiseModule = typeof import('@/components/NoiseMeterTool');
type SunModule = typeof import('@/components/SunCompassTool');
type Lidar3DModule = typeof import('@/components/Lidar3DTool');
type PipeMapModule = typeof import('@/components/PipeMapTool');
type DefectModule = typeof import('@/components/DefectCheckTool');
type ReceiptModule = typeof import('@/components/ReceiptTool');
type BoltModule = typeof import('@/components/BoltCheckerTool');
type CounterModule = typeof import('@/components/MaterialCounterTool');
type BubbleModule = typeof import('@/components/BubbleLevelTool');
type MagnetModule = typeof import('@/components/MetalDetectorTool');
type GeofenceModule = typeof import('@/components/GeofenceTool');
type New3dModule = typeof import('@/components/New3DTool');

const lazyCache = new Map<string, unknown>();
function lazyRequire<T>(key: string, load: () => T): T | null {
  if (lazyCache.has(key)) return lazyCache.get(key) as T | null;
  try {
    const mod = load();
    lazyCache.set(key, mod);
    return mod;
  } catch {
    lazyCache.set(key, null);
    return null;
  }
}

/** 어떤 이유로든 도구 모듈을 이 기기에서 열 수 없을 때의 짧은 안내 */
const GENERIC_FALLBACK: ToolFallback = {
  title: '이 기기에서는 카메라·센서를 쓸 수 없어요',
  body: '이 기기에서는 이 도구를 열 수 없어요. 계산·기록 도구는 그대로 쓸 수 있어요.',
  manualTool: 'calc',
  manualLabel: '치수 직접 넣어 계산하기',
};

function runtimeEnv(): ToolRuntimeEnv {
  return {
    platform: Platform.OS,
    walkNative: isWalkNativeAvailable(),
    arSupported: isArWorldTrackingSupported(),
  };
}

export default function ToolScreen() {
  useThemeVersion();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string; seed?: string; site?: string; siteTitle?: string }>();
  const id = isToolId(params.id) ? params.id : null;

  const close = () => {
    try {
      router.dismissTo('/(tabs)/tools');
    } catch {
      router.replace('/(tabs)/tools' as never);
    }
  };

  if (!id || getTool(id).open !== 'sheet') {
    return (
      <SafeAreaView style={styles.invalid}>
        <Ionicons name="construct-outline" size={40} color={colors.ink3} />
        <Text style={styles.invalidText}>도구를 찾을 수 없어요.</Text>
        <PressableScale onPress={close} style={styles.invalidBtn} haptic="medium">
          <Text style={styles.invalidBtnText}>도구 메뉴로</Text>
        </PressableScale>
      </SafeAreaView>
    );
  }

  return (
    <SheetTool
      id={id}
      seedParam={params.seed}
      siteId={typeof params.site === 'string' ? params.site : undefined}
      siteTitle={typeof params.siteTitle === 'string' ? params.siteTitle : undefined}
      onClose={close}
    />
  );
}

function SheetTool({
  id,
  seedParam,
  siteId,
  siteTitle,
  onClose,
}: {
  id: ToolId;
  seedParam?: string;
  /** 현장 상세 '3D 스캔 추가'로 열었을 때 — 완성된 스캔을 이 현장에 붙인다 (현장 노트 1단계 · 2026-12-29) */
  siteId?: string;
  siteTitle?: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const env = runtimeEnv();
  const fallback = toolFallbackNotice(id, env);
  const [seed, setSeed] = useState(() => decodeCalcSeed(seedParam));
  const { setScanSite } = useWalkSplat();

  useEffect(() => {
    setSeed(decodeCalcSeed(seedParam));
  }, [seedParam]);

  // 3D 스캔 도구를 열 때 어느 현장에서 왔는지 기억한다 — 현장에서 왔으면 완성된 스캔을 그 현장에 붙이고,
  // 도구 메뉴에서 열었으면 붙일 현장을 비운다 (현장 노트 1단계 · 2026-12-29)
  useEffect(() => {
    if (id !== 'scan') return;
    if (siteId && /^[0-9a-f]{24}$/.test(siteId)) setScanSite({ siteId, siteTitle: siteTitle ?? '' });
    else setScanSite(null);
  }, [id, siteId, siteTitle, setScanSite]);

  if (id === 'lidar3d') {
    return <Lidar3DRoute fallback={fallback} onClose={onClose} />;
  }

  // 2026-12-31 대표님 「New 3D」 — 찍기 · 360° 로드뷰 만들기 · 만든 것 목록을 한 화면에 모은 새 도구.
  // 기존 3D 스캔·3D 라이다·360° 로드뷰 화면은 거치지 않는다(그 화면들은 손대지 않는다).
  if (id === 'new-3d') {
    const mod = lazyRequire<New3dModule>('new-3d', () => require('@/components/New3DTool') as New3dModule);
    const Tool = mod?.New3DTool ?? null;
    return (
      <ToolFrame key="new-3d" tool="new-3d" onClose={onClose}>
        {Tool ? <Tool /> : <SensorFallback info={GENERIC_FALLBACK} />}
      </ToolFrame>
    );
  }

  if (id === 'level') {
    if (fallback) {
      return (
        <ToolFrame tool="level" onClose={onClose}>
          <SensorFallback info={fallback} />
        </ToolFrame>
      );
    }
    const mod = lazyRequire<LaserModule>('laser', () => require('@/components/CameraLaserLevel') as LaserModule);
    const Laser = mod?.CameraLaserLevelTool ?? null;
    if (!Laser) {
      return (
        <ToolFrame tool="level" onClose={onClose}>
          <SensorFallback info={GENERIC_FALLBACK} />
        </ToolFrame>
      );
    }
    // 카메라 레이저 레벨 — 자체 풀스크린 화면(Modal). 처음 안내·? 설명서는 그 화면 안에서 뜬다
    return <Laser onClose={onClose} />;
  }

  if (id === 'ruler') {
    return <RulerRoute fallback={fallback} onClose={onClose} />;
  }

  if (id === 'scan') {
    const mod = lazyRequire<ScanToolModule>('scan', () => require('@/components/ScanTool') as ScanToolModule);
    const Scan = mod?.ScanTool ?? null;
    return (
      <ToolFrame key="scan" tool="scan" onClose={onClose}>
        {Scan ? (
          <Scan
            onSendToCalc={(nextSeed) => {
              router.replace({
                pathname: '/tool/[id]',
                params: { id: 'calc', seed: encodeCalcSeed(nextSeed) },
              } as never);
            }}
          />
        ) : (
          <SensorFallback info={fallback ?? GENERIC_FALLBACK} />
        )}
      </ToolFrame>
    );
  }

  if (id === 'mapping') {
    const mod = lazyRequire<MappingModule>('mapping', () => require('@/components/MappingTool') as MappingModule);
    const Mapping = mod?.MappingTool ?? null;
    return (
      <ToolFrame key="mapping" tool="mapping" onClose={onClose}>
        {Mapping ? <Mapping /> : <SensorFallback info={GENERIC_FALLBACK} />}
      </ToolFrame>
    );
  }

  if (id === 'docscan') {
    if (fallback) {
      return (
        <ToolFrame key="docscan" tool="docscan" onClose={onClose}>
          <SensorFallback info={fallback} />
        </ToolFrame>
      );
    }
    const mod = lazyRequire<DocScanModule>('docscan', () => require('@/components/DocScanTool') as DocScanModule);
    const DocScan = mod?.DocScanTool ?? null;
    return (
      <ToolFrame key="docscan" tool="docscan" onClose={onClose}>
        {DocScan ? <DocScan /> : <SensorFallback info={GENERIC_FALLBACK} />}
      </ToolFrame>
    );
  }

  if (id === 'tour') {
    if (fallback) {
      return (
        <ToolFrame key="tour" tool="tour" onClose={onClose}>
          <SensorFallback info={fallback} />
        </ToolFrame>
      );
    }
    const mod = lazyRequire<TourModule>('tour', () => require('@/components/TourTool') as TourModule);
    const Tour = mod?.TourTool ?? null;
    return (
      <ToolFrame key="tour" tool="tour" onClose={onClose}>
        {Tour ? <Tour /> : <SensorFallback info={GENERIC_FALLBACK} />}
      </ToolFrame>
    );
  }

  if (id === 'sun') {
    const mod = lazyRequire<SunModule>('sun', () => require('@/components/SunCompassTool') as SunModule);
    const Sun = mod?.SunCompassTool ?? null;
    return (
      <ToolFrame key="sun" tool="sun" onClose={onClose}>
        {Sun ? <Sun /> : <SensorFallback info={GENERIC_FALLBACK} />}
      </ToolFrame>
    );
  }

  if (id === 'noise') {
    if (fallback) {
      return (
        <ToolFrame key="noise" tool="noise" onClose={onClose}>
          <SensorFallback info={fallback} />
        </ToolFrame>
      );
    }
    const mod = lazyRequire<NoiseModule>('noise', () => require('@/components/NoiseMeterTool') as NoiseModule);
    const Noise = mod?.NoiseMeterTool ?? null;
    return (
      <ToolFrame key="noise" tool="noise" onClose={onClose}>
        {Noise ? <Noise /> : <SensorFallback info={GENERIC_FALLBACK} />}
      </ToolFrame>
    );
  }

  // 2026-12-31 새 현장 도구 7종 (무료 OTA · 100% JS)
  if (id === 'pipemap') {
    const mod = lazyRequire<PipeMapModule>('pipemap', () => require('@/components/PipeMapTool') as PipeMapModule);
    const Tool = mod?.PipeMapTool ?? null;
    return (
      <ToolFrame key="pipemap" tool="pipemap" onClose={onClose}>
        {Tool ? <Tool /> : <SensorFallback info={GENERIC_FALLBACK} />}
      </ToolFrame>
    );
  }
  if (id === 'defect') {
    const mod = lazyRequire<DefectModule>('defect', () => require('@/components/DefectCheckTool') as DefectModule);
    const Tool = mod?.DefectCheckTool ?? null;
    return (
      <ToolFrame key="defect" tool="defect" onClose={onClose}>
        {Tool ? <Tool /> : <SensorFallback info={GENERIC_FALLBACK} />}
      </ToolFrame>
    );
  }
  if (id === 'receipt') {
    const mod = lazyRequire<ReceiptModule>('receipt', () => require('@/components/ReceiptTool') as ReceiptModule);
    const Tool = mod?.ReceiptTool ?? null;
    return (
      <ToolFrame key="receipt" tool="receipt" onClose={onClose}>
        {Tool ? <Tool /> : <SensorFallback info={GENERIC_FALLBACK} />}
      </ToolFrame>
    );
  }
  if (id === 'bolt') {
    const mod = lazyRequire<BoltModule>('bolt', () => require('@/components/BoltCheckerTool') as BoltModule);
    const Tool = mod?.BoltCheckerTool ?? null;
    return (
      <ToolFrame key="bolt" tool="bolt" onClose={onClose}>
        {Tool ? <Tool /> : <SensorFallback info={GENERIC_FALLBACK} />}
      </ToolFrame>
    );
  }
  if (id === 'counter') {
    const mod = lazyRequire<CounterModule>('counter', () => require('@/components/MaterialCounterTool') as CounterModule);
    const Tool = mod?.MaterialCounterTool ?? null;
    return (
      <ToolFrame key="counter" tool="counter" onClose={onClose}>
        {Tool ? <Tool /> : <SensorFallback info={GENERIC_FALLBACK} />}
      </ToolFrame>
    );
  }
  if (id === 'bubble') {
    const mod = lazyRequire<BubbleModule>('bubble', () => require('@/components/BubbleLevelTool') as BubbleModule);
    const Tool = mod?.BubbleLevelTool ?? null;
    return (
      <ToolFrame key="bubble" tool="bubble" onClose={onClose}>
        {Tool ? <Tool /> : <SensorFallback info={GENERIC_FALLBACK} />}
      </ToolFrame>
    );
  }
  if (id === 'magnet') {
    const mod = lazyRequire<MagnetModule>('magnet', () => require('@/components/MetalDetectorTool') as MagnetModule);
    const Tool = mod?.MetalDetectorTool ?? null;
    return (
      <ToolFrame key="magnet" tool="magnet" onClose={onClose}>
        {Tool ? <Tool /> : <SensorFallback info={GENERIC_FALLBACK} />}
      </ToolFrame>
    );
  }

  // 32번 현장 출퇴근 지오펜스 자동 알림 (빌드 31+ 네이티브 · 웹·구형 빌드는 화면이 직접 안내)
  if (id === 'geofence') {
    const mod = lazyRequire<GeofenceModule>('geofence', () => require('@/components/GeofenceTool') as GeofenceModule);
    const Tool = mod?.GeofenceTool ?? null;
    return (
      <ToolFrame key="geofence" tool="geofence" onClose={onClose}>
        {Tool ? <Tool /> : <SensorFallback info={GENERIC_FALLBACK} />}
      </ToolFrame>
    );
  }

  const body =
    id === 'pay' ? (
      <PayTool />
    ) : id === 'unit' ? (
      <UnitTool />
    ) : id === 'stair' ? (
      <StairTool />
    ) : id === 'tile' ? (
      <TileTool />
    ) : (
      <CalcTool
        seed={seed}
        onClearSeed={() => {
          setSeed(null);
          router.setParams({ seed: '' } as never);
        }}
      />
    );

  return (
    <ToolFrame key={id} tool={id} onClose={onClose}>
      {body}
    </ToolFrame>
  );
}

/** 3D 라이다 — 자체 풀스크린(온디바이스 3D: 폰 안에서 LiDAR 메시 + 사진 텍스처 → USDZ → AR Quick Look) */
function Lidar3DRoute({ fallback, onClose }: { fallback: ToolFallback | null; onClose: () => void }) {
  if (fallback) {
    return (
      <ToolFrame tool="lidar3d" onClose={onClose}>
        <SensorFallback info={fallback} />
      </ToolFrame>
    );
  }
  const mod = lazyRequire<Lidar3DModule>('lidar3d', () => require('@/components/Lidar3DTool') as Lidar3DModule);
  const Lidar3D = mod?.Lidar3DTool ?? null;
  if (!Lidar3D) {
    return (
      <ToolFrame tool="lidar3d" onClose={onClose}>
        <SensorFallback info={GENERIC_FALLBACK} />
      </ToolFrame>
    );
  }
  return <Lidar3D onClose={onClose} />;
}

/** AR 줄자 — 처음 안내를 확인하면 AR 카메라 화면이 바로 열린다 (안내를 이미 봤으면 곧장) */
function RulerRoute({ fallback, onClose }: { fallback: ToolFallback | null; onClose: () => void }) {
  const guide = useToolGuide('ruler');

  if (fallback) {
    return (
      <ToolFrame tool="ruler" onClose={onClose}>
        <SensorFallback info={fallback} />
      </ToolFrame>
    );
  }

  const mod = lazyRequire<ArRulerModule>('ruler', () => require('@/components/ArRuler') as ArRulerModule);
  const ArRuler = mod?.ArRulerTool ?? null;

  return (
    <View style={styles.rulerRoot}>
      {guide.ready && !guide.firstOpen && ArRuler ? <ArRuler autoOpen onClosed={onClose} /> : null}
      {guide.ready && !guide.firstOpen && !ArRuler ? (
        <ToolFrame tool="ruler" onClose={onClose}>
          <SensorFallback info={GENERIC_FALLBACK} />
        </ToolFrame>
      ) : null}
      {guide.firstOpen ? (
        <ToolGuideSheet tool="ruler" mode="first" onClose={guide.confirmFirst} />
      ) : null}
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    rulerRoot: { flex: 1, backgroundColor: '#000000' },
    invalid: {
      flex: 1,
      backgroundColor: colors.bg,
      alignItems: 'center',
      justifyContent: 'center',
      gap: sp.md,
      padding: sp.xl,
    },
    invalidText: { fontSize: 17, fontWeight: '700', color: colors.ink2 },
    invalidBtn: {
      minHeight: 48,
      paddingHorizontal: 22,
      borderRadius: radius.pill,
      backgroundColor: colors.lime,
      alignItems: 'center',
      justifyContent: 'center',
    },
    invalidBtnText: { fontSize: 16, fontWeight: '800', color: colors.onLime },
  }),
);
