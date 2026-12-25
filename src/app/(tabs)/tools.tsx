import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import {
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/PressableScale';
import { pickImages } from '@/utils/photoPicker';
import { colors, radius, sp, themedStyles, type, useThemeVersion } from '@/theme/tokens';

type ToolKey = 'calc' | 'compare' | 'level';
type LossRate = 5 | 10 | 15;

const TOOL_TABS: { key: ToolKey; label: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { key: 'calc', label: '물량 계산', icon: 'calculator-outline' },
  { key: 'compare', label: '비포·애프터', icon: 'layers-outline' },
  { key: 'level', label: '수평·각도', icon: 'compass-outline' },
];

const LOSS_RATES: LossRate[] = [5, 10, 15];
const OPACITY_STEPS = [0, 0.35, 0.5, 0.7, 1];

function parseNum(v: string, fallback = 0): number {
  const n = Number(String(v).replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? n : fallback;
}

function fmt(n: number): string {
  return n.toLocaleString('ko-KR');
}

export default function ToolsScreen() {
  useThemeVersion();
  const [active, setActive] = useState<ToolKey>('calc');

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>현장 도구</Text>
          <Text style={styles.subtitle}>실측 · 감리 · 물량 계산을 현장에서 바로</Text>
        </View>
      </View>

      <View style={styles.tabWrap}>
        {TOOL_TABS.map((t) => {
          const on = active === t.key;
          return (
            <PressableScale
              key={t.key}
              onPress={() => setActive(t.key)}
              haptic="selection"
              style={[styles.toolChip, on && styles.toolChipOn]}>
              <Ionicons
                name={t.icon}
                size={16}
                color={on ? colors.onLime : colors.ink3}
              />
              <Text style={[styles.toolChipText, on && styles.toolChipTextOn]}>
                {t.label}
              </Text>
            </PressableScale>
          );
        })}
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled">
        {active === 'calc' ? <MaterialCalcTool /> : null}
        {active === 'compare' ? <BeforeAfterTool /> : null}
        {active === 'level' ? <LevelTool /> : null}
        <View style={styles.footerPad} />
      </ScrollView>
    </SafeAreaView>
  );
}

/* ───────────────────── 1. 자재 물량 계산기 ───────────────────── */

function MaterialCalcTool() {
  const [widthM, setWidthM] = useState('4.5');
  const [depthM, setDepthM] = useState('3.6');
  const [heightM, setHeightM] = useState('2.35');
  const [loss, setLoss] = useState<LossRate>(10);

  const calc = useMemo(() => {
    const w = Math.max(0.5, parseNum(widthM, 0));
    const d = Math.max(0.5, parseNum(depthM, 0));
    const h = Math.max(1.8, parseNum(heightM, 2.3));
    const factor = 1 + loss / 100;

    const floorM2 = w * d;
    const pyeong = floorM2 / 3.305785;
    const wallM2 = 2 * (w + d) * h;

    // 600×600 타일 1박스 = 1.44㎡ (4장 기준)
    const tileBoxes = Math.ceil((floorM2 * factor) / 1.44);
    // 강마루 1박스 = 약 3.2㎡ (1평 기준)
    const floorBoxes = Math.ceil((floorM2 * factor) / 3.2);
    // 실크 도배지 1롤 = 약 5평(벽+천장 포함 실면적 약 15㎡/롤 기준 간이 산출)
    const wallpaperRolls = Math.ceil(((wallM2 + floorM2) * factor) / 15);
    // 수성 페인트 4L = 1회 약 36㎡ / 2회 기준 18㎡
    const paint4L = Math.ceil((wallM2 * factor) / 18);
    // 석고보드 9.5T (900×1800 = 1.62㎡)
    const gypsumSheets = Math.ceil((wallM2 * factor) / 1.62);

    return {
      floorM2: floorM2.toFixed(1),
      pyeong: pyeong.toFixed(1),
      wallM2: wallM2.toFixed(1),
      tileBoxes,
      floorBoxes,
      wallpaperRolls,
      paint4L,
      gypsumSheets,
    };
  }, [widthM, depthM, heightM, loss]);

  const rows = [
    { label: '실크 도배지 (벽+천장)', value: `${fmt(calc.wallpaperRolls)}롤`, note: '1롤 ≈ 15㎡ 기준' },
    { label: '600×600 타일 (바닥)', value: `${fmt(calc.tileBoxes)}박스`, note: '1박스 4장 · 1.44㎡' },
    { label: '강마루 (바닥)', value: `${fmt(calc.floorBoxes)}박스`, note: '1박스 ≈ 3.2㎡' },
    { label: '수성 페인트 (2회 도장)', value: `${fmt(calc.paint4L)}통`, note: '4L 1통 ≈ 18㎡' },
    { label: '석고보드 9.5T (벽체)', value: `${fmt(calc.gypsumSheets)}장`, note: '900×1800 · 1.62㎡' },
  ];

  return (
    <View style={styles.section}>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>공간 치수 입력 (m)</Text>
        <View style={styles.inputRow}>
          <View style={styles.inputCol}>
            <Text style={styles.fieldLabel}>가로</Text>
            <TextInput
              value={widthM}
              onChangeText={setWidthM}
              keyboardType="decimal-pad"
              placeholder="4.5"
              placeholderTextColor={colors.ink4}
              style={styles.input}
            />
          </View>
          <View style={styles.inputCol}>
            <Text style={styles.fieldLabel}>세로</Text>
            <TextInput
              value={depthM}
              onChangeText={setDepthM}
              keyboardType="decimal-pad"
              placeholder="3.6"
              placeholderTextColor={colors.ink4}
              style={styles.input}
            />
          </View>
          <View style={styles.inputCol}>
            <Text style={styles.fieldLabel}>천장고</Text>
            <TextInput
              value={heightM}
              onChangeText={setHeightM}
              keyboardType="decimal-pad"
              placeholder="2.35"
              placeholderTextColor={colors.ink4}
              style={styles.input}
            />
          </View>
        </View>

        <Text style={[styles.fieldLabel, { marginTop: sp.lg }]}>로스율 (여유 물량)</Text>
        <View style={styles.lossRow}>
          {LOSS_RATES.map((rate) => {
            const on = loss === rate;
            return (
              <PressableScale
                key={rate}
                onPress={() => setLoss(rate)}
                haptic="selection"
                style={[styles.lossBtn, on && styles.lossBtnOn]}>
                <Text style={[styles.lossText, on && styles.lossTextOn]}>+{rate}%</Text>
              </PressableScale>
            );
          })}
        </View>

        <View style={styles.summaryStrip}>
          <View style={styles.summaryItem}>
            <Text style={styles.summaryVal}>{calc.pyeong}평</Text>
            <Text style={styles.summaryKey}>바닥 {calc.floorM2}㎡</Text>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryItem}>
            <Text style={styles.summaryVal}>{calc.wallM2}㎡</Text>
            <Text style={styles.summaryKey}>벽면 전체</Text>
          </View>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>예상 필요 물량</Text>
        <Text style={styles.cardSub}>로스율 +{loss}% 반영 · 개구부(창/문) 미차감 기준</Text>
        <View style={styles.resultList}>
          {rows.map((r, i) => (
            <View
              key={r.label}
              style={[styles.resultRow, i < rows.length - 1 && styles.rowBorder]}>
              <View style={styles.resultLeft}>
                <Text style={styles.resultLabel}>{r.label}</Text>
                <Text style={styles.resultNote}>{r.note}</Text>
              </View>
              <Text style={styles.resultValue}>{r.value}</Text>
            </View>
          ))}
        </View>
      </View>

      <View style={styles.hintCard}>
        <Ionicons name="information-circle-outline" size={18} color={colors.ink3} />
        <Text style={styles.hintText}>
          현장 발주 전 실측·개구부(창문·도어)·타일 패턴 로스를 꼭 한 번 더 확인하세요.
        </Text>
      </View>
    </View>
  );
}

/* ───────────────────── 2. 비포/애프터 동일 각도 비교 ───────────────────── */

function BeforeAfterTool() {
  const [siteName, setSiteName] = useState('잠실 현장');
  const [processName, setProcessName] = useState('목공 · 도배');
  const [beforeUri, setBeforeUri] = useState<string | null>(null);
  const [afterUri, setAfterUri] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<number>(0.5);

  const today = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
  }, []);

  const pickPhoto = useCallback(async (target: 'before' | 'after') => {
    const list = await pickImages(1);
    if (!list[0]) return;
    if (target === 'before') setBeforeUri(list[0]);
    else setAfterUri(list[0]);
  }, []);

  const takePhoto = useCallback(async (target: 'before' | 'after') => {
    if (Platform.OS === 'web') {
      await pickPhoto(target);
      return;
    }
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return;
    const res = await ImagePicker.launchCameraAsync({ quality: 0.78 });
    if (res.canceled || !res.assets[0]?.uri) return;
    if (target === 'before') setBeforeUri(res.assets[0].uri);
    else setAfterUri(res.assets[0].uri);
  }, [pickPhoto]);

  return (
    <View style={styles.section}>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>현장 기록 정보</Text>
        <View style={styles.metaRow}>
          <View style={styles.inputCol}>
            <Text style={styles.fieldLabel}>현장명</Text>
            <TextInput
              value={siteName}
              onChangeText={setSiteName}
              style={styles.input}
              placeholder="현장명"
              placeholderTextColor={colors.ink4}
            />
          </View>
          <View style={styles.inputCol}>
            <Text style={styles.fieldLabel}>공정명</Text>
            <TextInput
              value={processName}
              onChangeText={setProcessName}
              style={styles.input}
              placeholder="공정명"
              placeholderTextColor={colors.ink4}
            />
          </View>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>비포 · 애프터 겹쳐 보기</Text>
        <Text style={styles.cardSub}>두 장을 올려 투명도별로 각도·마감 차이를 확인하세요</Text>

        <View style={styles.previewBox}>
          {beforeUri || afterUri ? (
            <>
              {beforeUri ? (
                <Image source={{ uri: beforeUri }} style={styles.previewImg} resizeMode="cover" />
              ) : null}
              {afterUri ? (
                <Image
                  source={{ uri: afterUri }}
                  style={[styles.previewImg, { opacity: beforeUri ? overlay : 1 }]}
                  resizeMode="cover"
                />
              ) : null}
              <View style={styles.watermark}>
                <Text style={styles.watermarkText}>
                  {siteName || '현장'} · {processName || '공정'} · {today}
                </Text>
              </View>
            </>
          ) : (
            <View style={styles.emptyPreview}>
              <Ionicons name="camera-outline" size={32} color={colors.ink4} />
              <Text style={styles.emptyPreviewText}>아래 버튼으로 시공 전·후 사진을 넣어 보세요</Text>
            </View>
          )}
        </View>

        <View style={styles.actionRow}>
          <PressableScale onPress={() => takePhoto('before')} style={styles.photoBtn}>
            <Ionicons name="image-outline" size={16} color={colors.ink} />
            <Text style={styles.photoBtnText}>{beforeUri ? '비포 다시 찍기' : '비포 사진'}</Text>
          </PressableScale>
          <PressableScale onPress={() => takePhoto('after')} style={[styles.photoBtn, styles.photoBtnPrimary]}>
            <Ionicons name="camera-outline" size={16} color={colors.onLime} />
            <Text style={styles.photoBtnTextPrimary}>{afterUri ? '애프터 다시 찍기' : '애프터 사진'}</Text>
          </PressableScale>
        </View>

        {beforeUri && afterUri ? (
          <View style={styles.opacityWrap}>
            <Text style={styles.fieldLabel}>겹침 비율 (애프터 투명도)</Text>
            <View style={styles.lossRow}>
              {OPACITY_STEPS.map((val) => {
                const on = Math.abs(overlay - val) < 0.01;
                return (
                  <PressableScale
                    key={val}
                    onPress={() => setOverlay(val)}
                    haptic="selection"
                    style={[styles.opacityChip, on && styles.lossBtnOn]}>
                    <Text style={[styles.lossText, on && styles.lossTextOn]}>
                      {Math.round(val * 100)}%
                    </Text>
                  </PressableScale>
                );
              })}
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/* ───────────────────── 3. 수평계 · 기울기 각도기 ───────────────────── */

function LevelTool() {
  const [angle, setAngle] = useState(0);
  const [sensorActive, setSensorActive] = useState(false);

  const isFlat = Math.abs(angle) < 0.6;

  useEffect(() => {
    if (isFlat && sensorActive) {
      Haptics.selectionAsync().catch(() => {});
    }
  }, [isFlat, sensorActive]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const handler = (e: DeviceOrientationEvent) => {
      if (typeof e.gamma === 'number') {
        setSensorActive(true);
        const clamped = Math.max(-45, Math.min(45, e.gamma));
        setAngle(Number(clamped.toFixed(1)));
      }
    };
    window.addEventListener('deviceorientation', handler);
    return () => window.removeEventListener('deviceorientation', handler);
  }, []);

  const nudge = (delta: number) => {
    setSensorActive(false);
    setAngle((prev) => Number(Math.max(-45, Math.min(45, prev + delta)).toFixed(1)));
  };

  return (
    <View style={styles.section}>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>수평 · 기울기 각도기</Text>
        <Text style={styles.cardSub}>
          {sensorActive
            ? '기기 기울기 센서 연동 중'
            : '기울기 테스트 중 · 정밀 실시간 센서는 다음 빌드에서 연동 예정'}
        </Text>

        <View style={styles.levelStage}>
          <View style={styles.levelGuideH} />
          <View style={styles.levelGuideV} />
          <View
            style={[
              styles.levelBar,
              isFlat && styles.levelBarFlat,
              { transform: [{ rotate: `${angle}deg` }] },
            ]}>
            <View style={[styles.levelBubble, isFlat && styles.levelBubbleFlat]} />
          </View>
          <Text style={[styles.angleText, isFlat && styles.angleTextFlat]}>
            {angle > 0 ? `+${angle.toFixed(1)}°` : `${angle.toFixed(1)}°`}
          </Text>
          <Text style={styles.angleState}>
            {isFlat ? '수평 맞음' : angle > 0 ? '오른쪽 기울어짐' : '왼쪽 기울어짐'}
          </Text>
        </View>

        <View style={styles.nudgeRow}>
          <PressableScale onPress={() => nudge(-5)} style={styles.nudgeBtn}>
            <Text style={styles.nudgeText}>-5°</Text>
          </PressableScale>
          <PressableScale onPress={() => nudge(-0.5)} style={styles.nudgeBtn}>
            <Text style={styles.nudgeText}>-0.5°</Text>
          </PressableScale>
          <PressableScale onPress={() => { setSensorActive(false); setAngle(0); }} style={[styles.nudgeBtn, styles.nudgeZero]}>
            <Text style={styles.nudgeZeroText}>0° 기준</Text>
          </PressableScale>
          <PressableScale onPress={() => nudge(0.5)} style={styles.nudgeBtn}>
            <Text style={styles.nudgeText}>+0.5°</Text>
          </PressableScale>
          <PressableScale onPress={() => nudge(5)} style={styles.nudgeBtn}>
            <Text style={styles.nudgeText}>+5°</Text>
          </PressableScale>
        </View>
      </View>

      <View style={styles.hintCard}>
        <Ionicons name="sparkles-outline" size={18} color={colors.limeInk} />
        <Text style={styles.hintText}>
          아이폰 17 Pro의 LiDAR 3D 공간 스캔(RoomPlan)과 라이브 카메라 AR 수평계는 정식 네이티브 빌드(TestFlight) 단계에서 이 탭에 그대로 추가돼요.
        </Text>
      </View>
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    paddingHorizontal: sp.xl,
    paddingTop: sp.md,
    paddingBottom: sp.sm,
  },
  title: { ...type.screenTitle, color: colors.ink },
  subtitle: { ...type.sub, color: colors.ink3, marginTop: 4 },
  tabWrap: {
    flexDirection: 'row',
    paddingHorizontal: sp.xl,
    paddingVertical: sp.sm,
    gap: sp.sm,
  },
  toolChip: {
    flex: 1,
    minHeight: 42,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: sp.sm,
  },
  toolChipOn: {
    backgroundColor: colors.lime,
  },
  toolChipText: {
    ...type.chip,
    fontSize: 13.5,
    color: colors.ink3,
  },
  toolChipTextOn: {
    color: colors.onLime,
  },
  scroll: { flex: 1 },
  content: { paddingHorizontal: sp.xl, paddingTop: sp.sm },
  section: { gap: sp.md },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.cardBorder,
    padding: sp.xl,
  },
  cardTitle: { ...type.cardTitle, color: colors.ink },
  cardSub: { ...type.small, color: colors.ink3, marginTop: 4 },
  inputRow: { flexDirection: 'row', gap: sp.sm, marginTop: sp.lg },
  metaRow: { flexDirection: 'row', gap: sp.sm, marginTop: sp.md },
  inputCol: { flex: 1 },
  fieldLabel: { ...type.small, color: colors.ink3, marginBottom: 6 },
  input: {
    backgroundColor: colors.inset,
    borderRadius: radius.md,
    minHeight: 46,
    paddingHorizontal: sp.md,
    color: colors.ink,
    fontSize: 16,
    fontWeight: '600',
  },
  lossRow: { flexDirection: 'row', gap: sp.sm, marginTop: 4 },
  lossBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.md,
    backgroundColor: colors.inset,
    alignItems: 'center',
    justifyContent: 'center',
  },
  opacityChip: {
    flex: 1,
    minHeight: 36,
    borderRadius: radius.md,
    backgroundColor: colors.inset,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lossBtnOn: { backgroundColor: colors.lime },
  lossText: { ...type.chip, color: colors.ink2, fontSize: 13 },
  lossTextOn: { color: colors.onLime },
  summaryStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inset,
    borderRadius: radius.lg,
    marginTop: sp.lg,
    paddingVertical: sp.md,
  },
  summaryItem: { flex: 1, alignItems: 'center' },
  summaryVal: { ...type.header, color: colors.limeInk },
  summaryKey: { ...type.small, color: colors.ink3, marginTop: 2 },
  summaryDivider: { width: StyleSheet.hairlineWidth, height: 28, backgroundColor: colors.line2 },
  resultList: { marginTop: sp.md },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: sp.md,
  },
  rowBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  resultLeft: { flex: 1, paddingRight: sp.md },
  resultLabel: { ...type.bodyBold, fontSize: 15, color: colors.ink },
  resultNote: { ...type.small, color: colors.ink4, marginTop: 2 },
  resultValue: { ...type.header, fontSize: 18, color: colors.limeInk },
  previewBox: {
    marginTop: sp.lg,
    aspectRatio: 4 / 3,
    borderRadius: radius.lg,
    backgroundColor: colors.inset,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewImg: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%' },
  emptyPreview: { alignItems: 'center', gap: sp.sm, padding: sp.xl },
  emptyPreviewText: { ...type.sub, color: colors.ink4, textAlign: 'center' },
  watermark: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 10,
    backgroundColor: 'rgba(14,15,16,0.68)',
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 5,
    alignSelf: 'flex-start',
  },
  watermarkText: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
  actionRow: { flexDirection: 'row', gap: sp.sm, marginTop: sp.md },
  photoBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: radius.md,
    backgroundColor: colors.inset,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  photoBtnPrimary: { backgroundColor: colors.lime },
  photoBtnText: { ...type.chip, color: colors.ink },
  photoBtnTextPrimary: { ...type.chip, color: colors.onLime },
  opacityWrap: { marginTop: sp.lg },
  levelStage: {
    marginTop: sp.lg,
    height: 220,
    borderRadius: radius.lg,
    backgroundColor: colors.inset,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  levelGuideH: {
    position: 'absolute',
    left: 20,
    right: 20,
    height: 1,
    backgroundColor: colors.line2,
  },
  levelGuideV: {
    position: 'absolute',
    top: 24,
    bottom: 24,
    width: 1,
    backgroundColor: colors.line,
  },
  levelBar: {
    width: '72%',
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.ink3,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  levelBarFlat: { backgroundColor: colors.lime },
  levelBubble: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.ink,
  },
  levelBubbleFlat: { backgroundColor: colors.onLime },
  angleText: { ...type.screenTitle, fontSize: 32, lineHeight: 38, color: colors.ink },
  angleTextFlat: { color: colors.limeInk },
  angleState: { ...type.sub, color: colors.ink3, marginTop: 4 },
  nudgeRow: { flexDirection: 'row', gap: 6, marginTop: sp.md },
  nudgeBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.md,
    backgroundColor: colors.inset,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nudgeZero: { backgroundColor: colors.limeDim },
  nudgeText: { ...type.small, fontWeight: '700', color: colors.ink2 },
  nudgeZeroText: { ...type.small, fontWeight: '700', color: colors.limeInk },
  hintCard: {
    flexDirection: 'row',
    gap: sp.sm,
    backgroundColor: colors.boxBg,
    borderRadius: radius.lg,
    padding: sp.lg,
    alignItems: 'flex-start',
  },
  hintText: { ...type.small, color: colors.ink3, flex: 1, lineHeight: 19 },
  footerPad: { height: 28 },
}));
