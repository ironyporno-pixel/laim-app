import React, { useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';

import { ActionBtn, EmptyBox, NoticeBox, SectionHead, ToolCard, WarnBox } from '@/components/FieldToolBits';
import { PressableScale } from '@/components/PressableScale';
import { tapHaptic } from '@/components/toolKit';
import {
  BOLT_CAUTION,
  HARDWARE_KINDS,
  REFERENCE_OBJECTS,
  measureHardware,
  normalizeBoltPoint,
  referenceInfo,
  type BoltPoint,
  type HardwareKind,
  type ReferenceId,
} from '@/domain/boltCheck';
import { colors, radius, sp, themedStyles, useThemeVersion } from '@/theme/tokens';
import { pickToolPhoto, type ToolPhoto } from '@/utils/toolPhoto';

/**
 * 22번 「볼트·피스·경첩 규격 체커」 — 카메라 사진에 기준 물체(신용카드·동전)와 볼트/피스/경첩을 나란히 놓고
 * 두 점씩 찍어 길이·굵이(mm)를 대략 추정해 규격 후보(예: M4×30)를 제시한다.
 *
 *  · 기준(카드·동전) → 길이 → 굵이 순서로 두 점씩 누르면 끝난 측정은 다음 칸으로 넘어간다.
 *  · 비율 계산(targetMm = refMm × 목표 픽셀 ÷ 기준 픽셀)은 domain/boltCheck.ts 순수 함수.
 *  · 결과는 '대략 추정' — 정밀 체결 전 실측 권장 안내를 항상 크게 보여 준다.
 */

type Mode = 'ref' | 'length' | 'diameter';
type PointMap = Record<Mode, BoltPoint[]>;

const MODE_INFO: Record<Mode, { label: string; color: string; hint: string }> = {
  ref: { label: '기준', color: '#3BA7FF', hint: '기준 물체의 양 끝을 누르세요 (예: 카드 긴 변)' },
  length: { label: '길이', color: '#FFC93C', hint: '볼트·피스·경첩의 길이 양 끝을 누르세요' },
  diameter: { label: '굵이', color: '#FF7A7A', hint: '굵이(지름) 양 끝을 누르세요 — 경첩은 안 재도 돼요' },
};

function MeasureSegment({
  a,
  b,
  w,
  h,
  color,
  label,
}: {
  a: BoltPoint;
  b: BoltPoint;
  w: number;
  h: number;
  color: string;
  label: string;
}) {
  const x1 = a.x * w;
  const y1 = a.y * h;
  const dx = (b.x - a.x) * w;
  const dy = (b.y - a.y) * h;
  const len = Math.hypot(dx, dy);
  if (len < 0.5) return null;
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  return (
    <>
      <View
        pointerEvents="none"
        style={[
          styles.segment,
          {
            left: x1,
            top: y1 - 2,
            width: len,
            backgroundColor: color,
            transform: [{ rotate: `${deg}deg` }],
            transformOrigin: '0% 50%',
          } as never,
        ]}
      />
      <View pointerEvents="none" style={[styles.point, { left: a.x * w - 8, top: a.y * h - 8, backgroundColor: color }]} />
      <View pointerEvents="none" style={[styles.point, { left: b.x * w - 8, top: b.y * h - 8, backgroundColor: color }]} />
      <View pointerEvents="none" style={[styles.lineTag, { left: mx * w + 10, top: my * h - 14, borderColor: color }]}>
        <Text style={styles.lineTagText}>{label}</Text>
      </View>
    </>
  );
}

export function BoltCheckerTool() {
  useThemeVersion();
  const [photo, setPhoto] = useState<ToolPhoto | null>(null);
  const [refId, setRefId] = useState<ReferenceId>('cardLong');
  const [kind, setKind] = useState<HardwareKind>('bolt');
  const [mode, setMode] = useState<Mode>('ref');
  const [points, setPoints] = useState<PointMap>({ ref: [], length: [], diameter: [] });
  const [notice, setNotice] = useState<string | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const stageRef = useRef<React.ComponentRef<typeof View> | null>(null);

  const ref = referenceInfo(refId);

  const pick = async (source: 'camera' | 'library') => {
    tapHaptic();
    setNotice(null);
    const p = await pickToolPhoto(source);
    if (!p) {
      setNotice('사진을 가져오지 못했어요. 카메라·보관함 권한을 확인해 주세요.');
      return;
    }
    setPhoto(p);
    setPoints({ ref: [], length: [], diameter: [] });
    setMode('ref');
  };

  const setModeManual = (m: Mode) => {
    tapHaptic();
    setMode(m);
  };

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize({ w: width, h: height });
  };

  const addPoint = (p: BoltPoint) => {
    tapHaptic();
    const cur = points[mode];
    const next = cur.length >= 2 ? [p] : [...cur, p];
    setPoints({ ...points, [mode]: next });
    if (next.length === 2) {
      if (mode === 'ref') setMode('length');
      else if (mode === 'length' && points.diameter.length < 2) setMode('diameter');
    }
  };

  const onStagePress = (e: GestureResponderEvent) => {
    if (!photo || !size.w || !size.h) return;
    const ne = e.nativeEvent as unknown as { locationX?: number; locationY?: number; pageX?: number; pageY?: number };
    if (typeof ne.locationX === 'number' && typeof ne.locationY === 'number') {
      addPoint(normalizeBoltPoint({ x: ne.locationX / size.w, y: ne.locationY / size.h }));
      return;
    }
    if (typeof ne.pageX === 'number' && typeof ne.pageY === 'number') {
      stageRef.current?.measureInWindow((x, y, mw, mh) => {
        if (mw && mh) addPoint(normalizeBoltPoint({ x: (ne.pageX! - x) / mw, y: (ne.pageY! - y) / mh }));
      });
    }
  };

  const undoMode = () => {
    tapHaptic();
    setPoints((prev) => ({ ...prev, [mode]: prev[mode].slice(0, -1) }));
  };

  const resetPoints = () => {
    tapHaptic();
    setPoints({ ref: [], length: [], diameter: [] });
    setMode('ref');
    setNotice(null);
  };

  const result = useMemo(() => {
    if (!photo) return null;
    const toPair = (arr: BoltPoint[]): [BoltPoint, BoltPoint] | null => (arr.length === 2 ? [arr[0], arr[1]] : null);
    return measureHardware(
      {
        refMm: ref.mm,
        width: photo.width,
        height: photo.height,
        ref: toPair(points.ref),
        length: toPair(points.length),
        diameter: toPair(points.diameter),
      },
      kind,
    );
  }, [photo, ref.mm, points, kind]);

  const refDone = points.ref.length === 2;
  const lengthDone = points.length.length === 2;
  const suggestion = result?.suggestion ?? null;

  /* ───── 사진 없는 처음 화면 ───── */
  if (!photo) {
    return (
      <>
        {notice ? <NoticeBox text={notice} /> : null}
        <ToolCard>
          <View style={styles.heroIcon}>
            <Ionicons name="construct-outline" size={26} color={colors.limeInk} />
          </View>
          <Text style={styles.heroTitle}>카드·동전과 나란히 놓고 규격을 대략 재 보세요</Text>
          <Text style={styles.heroBody}>
            신용카드(긴 변 85.6mm)나 동전을 볼트·피스·경첩 옆에 놓고 찍은 사진에서, 기준 → 길이 → 굵이 순서로 두 점씩
            누르면 규격 후보를 알려 드려요.
          </Text>
          <View style={styles.row}>
            <ActionBtn label="카메라로 찍기" icon="camera-outline" kind="primary" onPress={() => void pick('camera')} style={styles.flexBtn} />
            <ActionBtn label="사진 고르기" icon="images-outline" onPress={() => void pick('library')} style={styles.flexBtn} />
          </View>
        </ToolCard>

        <ToolCard>
          <SectionHead title="기준 물체" right="카드·동전 실제 mm" />
          {REFERENCE_OBJECTS.map((r) => (
            <View key={r.id} style={styles.refRow}>
              <Text style={styles.refName}>{r.label}</Text>
              <Text style={styles.refMm}>{r.mm} mm</Text>
            </View>
          ))}
          <WarnBox text={BOLT_CAUTION} icon="warning-outline" />
          <Text style={styles.hint}>사진은 이 기기 밖으로 나가지 않아요. 측정한 값을 저장하지 않고 화면에서만 보여 줘요.</Text>
        </ToolCard>
      </>
    );
  }

  /* ───── 사진 + 측정 ───── */
  return (
    <>
      {notice ? <NoticeBox text={notice} /> : null}

      <ToolCard>
        <SectionHead title="1. 어떤 규격?" right="볼트 · 피스 · 경첩" />
        <View style={styles.chipRow}>
          {HARDWARE_KINDS.map((k) => {
            const on = kind === k.id;
            return (
              <PressableScale
                key={k.id}
                onPress={() => {
                  tapHaptic();
                  setKind(k.id);
                }}
                style={[styles.chip, on && styles.chipOn]}
                haptic="light"
                accessibilityRole="button"
                accessibilityLabel={`${k.label} 규격`}
                accessibilityState={{ selected: on }}
              >
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{k.label}</Text>
                <Text style={[styles.chipSub, on && styles.chipTextOn]}>{k.example}</Text>
              </PressableScale>
            );
          })}
        </View>

        <SectionHead title="2. 기준 물체" right={`${ref.mm} mm`} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.refChipRow}>
          {REFERENCE_OBJECTS.map((r) => {
            const on = refId === r.id;
            return (
              <PressableScale
                key={r.id}
                onPress={() => {
                  tapHaptic();
                  setRefId(r.id);
                }}
                style={[styles.chip, on && styles.chipOn]}
                haptic="light"
                accessibilityRole="button"
                accessibilityLabel={`${r.label} ${r.mm}mm 기준`}
                accessibilityState={{ selected: on }}
              >
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{r.short}</Text>
                <Text style={[styles.chipSub, on && styles.chipTextOn]}>{r.mm}mm</Text>
              </PressableScale>
            );
          })}
        </ScrollView>
      </ToolCard>

      <ToolCard>
        <SectionHead title="3. 사진 위에서 두 점씩 누르기" right={`${size.w > 0 ? '' : ''}`} />
        <View style={styles.modeRow}>
          {(['ref', 'length', 'diameter'] as Mode[]).map((m) => {
            const on = mode === m;
            const done = points[m].length === 2;
            return (
              <PressableScale
                key={m}
                onPress={() => setModeManual(m)}
                style={[styles.modeBtn, on && styles.modeBtnOn]}
                haptic="light"
                accessibilityRole="button"
                accessibilityLabel={`${MODE_INFO[m].label} 재기`}
                accessibilityState={{ selected: on }}
              >
                <View style={[styles.modeDot, { backgroundColor: MODE_INFO[m].color }]} />
                <Text style={[styles.modeText, on && styles.modeTextOn]}>
                  {MODE_INFO[m].label} {done ? '✓' : `${points[m].length}/2`}
                </Text>
              </PressableScale>
            );
          })}
        </View>
        <Text style={styles.hint}>{MODE_INFO[mode].hint}</Text>

        <View ref={stageRef} onLayout={onLayout} style={[styles.stage, { aspectRatio: photo.width / Math.max(1, photo.height) }]}>
          <Pressable onPress={onStagePress} style={StyleSheet.absoluteFill} accessibilityLabel="사진 — 두 점을 눌러 재기">
          <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} contentFit="fill" />
          {size.w > 0
            ? (['ref', 'length', 'diameter'] as Mode[]).map((m) => {
                const pts = points[m];
                if (pts.length === 2) {
                  return (
                    <MeasureSegment
                      key={m}
                      a={pts[0]}
                      b={pts[1]}
                      w={size.w}
                      h={size.h}
                      color={MODE_INFO[m].color}
                      label={MODE_INFO[m].label}
                    />
                  );
                }
                if (pts.length === 1) {
                  return (
                    <View
                      key={m}
                      pointerEvents="none"
                      style={[styles.point, { left: pts[0].x * size.w - 8, top: pts[0].y * size.h - 8, backgroundColor: MODE_INFO[m].color }]}
                    />
                  );
                }
                return null;
              })
            : null}
          <View pointerEvents="none" style={styles.stageTag}>
            <Text style={styles.stageTagText}>{MODE_INFO[mode].label} · 두 점 누르기</Text>
          </View>
          </Pressable>
        </View>

        <View style={styles.row}>
          <ActionBtn label="한 점 되돌리기" icon="arrow-undo-outline" kind="ghost" disabled={points[mode].length === 0} onPress={undoMode} style={styles.flexBtn} />
          <ActionBtn label="점 지우기" icon="refresh-outline" kind="ghost" onPress={resetPoints} style={styles.flexBtn} />
        </View>
        <View style={styles.row}>
          <ActionBtn label="카메라로 다시" icon="camera-outline" onPress={() => void pick('camera')} style={styles.flexBtn} />
          <ActionBtn label="사진 바꾸기" icon="images-outline" onPress={() => void pick('library')} style={styles.flexBtn} />
        </View>
      </ToolCard>

      <ToolCard>
        <SectionHead title="4. 규격 후보 (대략)" right={refDone ? '기준 측정됨' : '기준을 먼저 재 주세요'} />
        {!refDone ? (
          <EmptyBox icon="resize-outline" text="기준 물체(카드·동전)의 양 끝을 먼저 눌러 주세요." />
        ) : !lengthDone ? (
          <EmptyBox icon="resize-outline" text="이제 볼트·피스·경첩의 길이 양 끝을 눌러 주세요." />
        ) : suggestion ? (
          <>
            <View style={styles.bigBox}>
              <Text style={styles.bigLabel}>후보 규격</Text>
              <Text style={styles.bigVal}>{suggestion.sizeLabel}</Text>
              <Text style={styles.bigDetail}>{suggestion.detail}</Text>
            </View>
            <View style={styles.valueGrid}>
              <View style={styles.valueCell}>
                <Text style={styles.valueVal}>{result?.lengthMm !== null && result?.lengthMm !== undefined ? `${result.lengthMm}mm` : '—'}</Text>
                <Text style={styles.valueLabel}>실측 길이</Text>
              </View>
              <View style={styles.valueDiv} />
              <View style={styles.valueCell}>
                <Text style={styles.valueVal}>
                  {result?.diameterMm !== null && result?.diameterMm !== undefined ? `${result.diameterMm}mm` : '—'}
                </Text>
                <Text style={styles.valueLabel}>실측 굵이</Text>
              </View>
              <View style={styles.valueDiv} />
              <View style={styles.valueCell}>
                <Text style={styles.valueVal}>{suggestion.lengthStdMm ?? '—'}mm</Text>
                <Text style={styles.valueLabel}>가까운 표준</Text>
              </View>
            </View>
            <Text style={styles.hint}>
              기준 {ref.label} {ref.mm}mm · 기준 픽셀 {result?.refPx ?? 0} · 표준값과의 차이 길이{' '}
              {suggestion.lengthDiffMm ?? 0}mm
              {suggestion.diameterDiffMm !== null ? ` · 굵이 ${suggestion.diameterDiffMm}mm` : ''}
            </Text>
          </>
        ) : (
          <EmptyBox icon="help-circle-outline" text="길이를 다시 재 주세요." />
        )}
        <WarnBox text={BOLT_CAUTION} icon="warning-outline" />
      </ToolCard>
    </>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    row: { flexDirection: 'row', gap: sp.sm },
    flexBtn: { flex: 1 },
    hint: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.ink3 },

    heroIcon: {
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: colors.limeDim,
      alignItems: 'center',
      justifyContent: 'center',
      alignSelf: 'center',
    },
    heroTitle: { fontSize: 18, lineHeight: 25, fontWeight: '800', color: colors.ink, textAlign: 'center' },
    heroBody: { fontSize: 14.5, lineHeight: 21, fontWeight: '500', color: colors.ink2, textAlign: 'center' },
    refRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
    refName: { fontSize: 14.5, fontWeight: '700', color: colors.ink2 },
    refMm: { fontSize: 14.5, fontWeight: '800', color: colors.limeInk },

    chipRow: { flexDirection: 'row', gap: 8 },
    chip: {
      minHeight: 50,
      paddingHorizontal: 14,
      paddingVertical: 6,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    chipOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    chipText: { fontSize: 14.5, fontWeight: '800', color: colors.ink },
    chipSub: { fontSize: 11.5, fontWeight: '700', color: colors.ink3, marginTop: 1 },
    chipTextOn: { color: colors.onLime },
    refChipRow: { gap: 8, paddingVertical: 2 },

    modeRow: { flexDirection: 'row', gap: 6 },
    modeBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      minHeight: 42,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    modeBtnOn: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    modeDot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1, borderColor: colors.bg },
    modeText: { fontSize: 13.5, fontWeight: '800', color: colors.ink2 },
    modeTextOn: { color: colors.limeInk },

    stage: {
      width: '100%',
      borderRadius: radius.lg,
      overflow: 'hidden',
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    segment: {
      position: 'absolute',
      height: 4,
      borderRadius: 2,
      shadowColor: '#000000',
      shadowOpacity: 0.8,
      shadowRadius: 3,
      shadowOffset: { width: 0, height: 0 },
      elevation: 3,
    },
    point: {
      position: 'absolute',
      width: 16,
      height: 16,
      borderRadius: 8,
      borderWidth: 2,
      borderColor: '#FFFFFF',
    },
    lineTag: {
      position: 'absolute',
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(0,0,0,0.72)',
      borderWidth: 1,
    },
    lineTagText: { fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' },
    stageTag: {
      position: 'absolute',
      left: 10,
      bottom: 10,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(0,0,0,0.62)',
    },
    stageTagText: { fontSize: 12, fontWeight: '800', color: '#FFFFFF' },

    bigBox: {
      alignItems: 'center',
      gap: 4,
      paddingVertical: sp.lg,
      paddingHorizontal: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    bigLabel: { fontSize: 13, fontWeight: '700', color: colors.ink3 },
    bigVal: { fontSize: 30, lineHeight: 36, fontWeight: '900', color: colors.limeInk },
    bigDetail: { fontSize: 13.5, lineHeight: 19, fontWeight: '600', color: colors.ink2, textAlign: 'center' },

    valueGrid: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    valueCell: { flex: 1, alignItems: 'center' },
    valueVal: { fontSize: 18, lineHeight: 24, fontWeight: '900', color: colors.ink },
    valueLabel: { fontSize: 11.5, fontWeight: '700', color: colors.ink3, marginTop: 1 },
    valueDiv: { width: 1, height: 24, backgroundColor: colors.line },
  }),
);
