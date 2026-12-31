import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { Accelerometer } from 'expo-sensors';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ActionBtn, NoticeBox, SectionHead, ToolCard } from '@/components/FieldToolBits';
import { PressableScale } from '@/components/PressableScale';
import { tapHaptic } from '@/components/toolKit';
import {
  BUBBLE_RANGE_DEG,
  BUBBLE_SMOOTH_ALPHA,
  DEFAULT_SLOPE_PRESET,
  EMPTY_TILT,
  LEVEL_TOLERANCE_DEG,
  SLOPE_PRESETS,
  SLOPE_TOLERANCE_PP,
  applyZero,
  bubbleOffset,
  formatDeg,
  formatPct,
  formatSignedDeg,
  gradeVerdict,
  levelHysteresis,
  makeZero,
  mmPerMeter,
  ratioLabelFromPercent,
  slopeDirectionLabel,
  slopePercentFromTilt,
  tiltFromAccel,
  type TiltReading,
  type TiltZero,
} from '@/domain/bubbleLevel';
import { colors, radius, sp, themedStyles, useThemeVersion } from '@/theme/tokens';

/**
 * 50번 「2축 물방울 수평계」 + 56번 배수 구배 모드 + 180° 영점 보정(0° 잡기)
 *
 *  · 폰을 평평하게 눕혀 바닥·가구·가전에 대고 보는 원형 2축 물방울 수평계(가속도계 · expo-sensors).
 *  · 두 축 |기울기| ≤ 0.5° 이면 라임색 「수평」 + 가벼운 합틱(들어올 때 한 번, ±0.8° 밖으로 나가면 해제).
 *  · 「0° 잡기」 — 지금 자세를 영점으로 잡으면 폰을 180° 돌려 놓아도 그 자세가 0°로 유지된다.
 *  · 배수 구배 모드 — 1/50(2%) · 1/80 · 1/100(1%) · 1/200 목표와 실측 구배(%)·1/N·1m당 mm 를 비교(±0.25%p).
 */

const DIAL = 236;
const BUBBLE_TRAVEL = (DIAL / 2) * 0.82;
const BAR_MAX_PCT_DEFAULT = 4;

type Mode = 'bubble' | 'slope';

export function BubbleLevelTool() {
  useThemeVersion();
  useKeepAwake();
  const [mode, setMode] = useState<Mode>('bubble');
  const [raw, setRaw] = useState<TiltReading>(EMPTY_TILT);
  const [zero, setZero] = useState<TiltZero | null>(null);
  const [sensor, setSensor] = useState<'checking' | 'ok' | 'unavailable'>('checking');
  const [steady, setSteady] = useState(false); // 물방울 모드 — 수평 유지(히스테리시스)
  const [presetId, setPresetId] = useState<string>(DEFAULT_SLOPE_PRESET.id);
  const [gradeOk, setGradeOk] = useState(false);

  const smoothRef = useRef<{ x: number; y: number; z: number } | null>(null);
  const steadyRef = useRef(false);
  const gradeOkRef = useRef(false);

  useEffect(() => {
    let alive = true;
    let sub: { remove: () => void } | null = null;
    (async () => {
      try {
        const ok = await Accelerometer.isAvailableAsync();
        if (!alive) return;
        if (!ok) {
          setSensor('unavailable');
          return;
        }
        Accelerometer.setUpdateInterval(60);
        setSensor('ok');
        sub = Accelerometer.addListener((m) => {
          if (!alive) return;
          const prev = smoothRef.current;
          const a = BUBBLE_SMOOTH_ALPHA;
          const sm = prev
            ? { x: prev.x + (m.x - prev.x) * a, y: prev.y + (m.y - prev.y) * a, z: prev.z + (m.z - prev.z) * a }
            : { x: m.x, y: m.y, z: m.z };
          smoothRef.current = sm;
          setRaw(tiltFromAccel(sm));
        });
      } catch {
        if (alive) setSensor('unavailable');
      }
    })();
    return () => {
      alive = false;
      try {
        sub?.remove();
      } catch {
        /* 이미 정리됨 */
      }
      smoothRef.current = null;
    };
  }, []);

  const reading = useMemo(() => applyZero(raw, zero), [raw, zero]);
  const preset = SLOPE_PRESETS.find((p) => p.id === presetId) ?? DEFAULT_SLOPE_PRESET;
  const slopePct = useMemo(() => slopePercentFromTilt(reading), [reading]);
  const verdict = useMemo(() => gradeVerdict(slopePct, preset.percent), [slopePct, preset.percent]);

  /* ── 합틱: 물방울 수평에 들어올 때 / 구배가 목표에 들어올 때 ── */
  useEffect(() => {
    if (!reading.valid) {
      if (steadyRef.current) {
        steadyRef.current = false;
        setSteady(false);
      }
      return;
    }
    const nextSteady = levelHysteresis(steadyRef.current, reading, LEVEL_TOLERANCE_DEG);
    if (nextSteady !== steadyRef.current) {
      steadyRef.current = nextSteady;
      setSteady(nextSteady);
      if (nextSteady && Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
    }
  }, [reading]);

  useEffect(() => {
    const ok = verdict.status === 'ok';
    if (ok !== gradeOkRef.current) {
      gradeOkRef.current = ok;
      setGradeOk(ok);
      if (ok && Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
    }
  }, [verdict.status]);

  const captureZero = useCallback(() => {
    tapHaptic();
    const z = makeZero(raw);
    if (z) setZero(z);
  }, [raw]);

  const clearZero = useCallback(() => {
    tapHaptic();
    setZero(null);
  }, []);

  const level = steady && reading.valid;
  const off = bubbleOffset(reading, BUBBLE_RANGE_DEG);
  const bx = DIAL / 2 + off.x * BUBBLE_TRAVEL;
  const by = DIAL / 2 + off.y * BUBBLE_TRAVEL;

  const barMax = Math.max(BAR_MAX_PCT_DEFAULT, Math.ceil(preset.percent * 2));
  const zoneLeft = Math.max(0, ((preset.percent - SLOPE_TOLERANCE_PP) / barMax) * 100);
  const zoneWidth = Math.min(100 - zoneLeft, ((SLOPE_TOLERANCE_PP * 2) / barMax) * 100);
  const markerLeft = Math.min(100, Math.max(0, (slopePct / barMax) * 100));

  return (
    <>
      <View style={styles.modeRow}>
        {(['bubble', 'slope'] as Mode[]).map((m) => {
          const on = mode === m;
          return (
            <PressableScale
              key={m}
              onPress={() => {
                tapHaptic();
                setMode(m);
              }}
              style={[styles.modeBtn, on && styles.modeBtnOn]}
              haptic="light"
              accessibilityRole="button"
              accessibilityLabel={m === 'bubble' ? '물방울 수평 모드' : '배수 구배 모드'}
              accessibilityState={{ selected: on }}
            >
              <Ionicons name={m === 'bubble' ? 'ellipse-outline' : 'trending-down-outline'} size={18} color={on ? colors.onLime : colors.limeInk} />
              <Text style={[styles.modeText, on && styles.modeTextOn]}>{m === 'bubble' ? '물방울 수평' : '배수 구배'}</Text>
            </PressableScale>
          );
        })}
      </View>

      {sensor === 'unavailable' ? (
        <NoticeBox
          icon="warning-outline"
          text="이 기기에서는 가속도 센서를 쓸 수 없어요(웹 미리보기 등). 아이폰 앱에서 폰을 평평하게 눕혀 보세요."
        />
      ) : null}

      {mode === 'bubble' ? (
        <>
          <ToolCard style={level ? styles.cardLevel : undefined}>
            <SectionHead title="2축 물방울 수평" right={level ? '수평' : reading.valid ? '기울어짐' : sensor === 'ok' ? '센서 준비 중' : '센서 없음'} />
            <View style={styles.dialWrap}>
              <View style={[styles.dial, level && styles.dialLevel]}>
                <View style={[styles.crossH, level && styles.crossOn]} pointerEvents="none" />
                <View style={[styles.crossV, level && styles.crossOn]} pointerEvents="none" />
                <View style={styles.centerRing} pointerEvents="none" />
                <View style={[styles.bubble, level && styles.bubbleLevel, { left: bx - 15, top: by - 15 }]} pointerEvents="none" />
              </View>
            </View>
            <View style={styles.bigRow}>
              <Text style={styles.bigDeg}>{formatDeg(reading.totalDeg)}</Text>
              {level ? (
                <View style={styles.levelBadge}>
                  <Ionicons name="checkmark" size={16} color={colors.onLime} />
                  <Text style={styles.levelBadgeText}>수평</Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.subDeg}>
              가로 {formatSignedDeg(reading.xDeg)} · 세로 {formatSignedDeg(reading.yDeg)}
            </Text>
            <Text style={styles.hint}>
              폰을 평평하게 눕혀 바닥·가구·가전에 대고 보세요. 가운데 고리 안에 기포가 들어오면 수평(±0.5°)이에요. 들어올 때
              가볍게 울려요.
            </Text>
          </ToolCard>

          <ToolCard>
            <SectionHead title="0° 잡기 · 영점 보정" right={zero ? '보정 중' : '없음'} />
            <Text style={styles.zeroText}>
              {zero
                ? `지금은 영점을 뺀 값이에요. 영점: 가로 ${formatSignedDeg(zero.xDeg)} · 세로 ${formatSignedDeg(zero.yDeg)}`
                : '수평인 게 확실한 바닥·가구에 폰을 놓고 「0° 잡기」를 누르면 그 자세가 0°가 돼요.'}
            </Text>
            <View style={styles.row}>
              <ActionBtn label="0° 잡기" icon="locate-outline" kind="primary" disabled={!reading.valid} onPress={captureZero} style={styles.flexBtn} />
              <ActionBtn label="영점 지우기" icon="close-outline" kind="ghost" disabled={!zero} onPress={clearZero} style={styles.flexBtn} />
            </View>
            <Text style={styles.hint}>폰을 180° 돌려 놓아도 영점은 그대로 유지돼요(두 축 값을 빼기 때문).</Text>
          </ToolCard>
        </>
      ) : (
        <>
          <ToolCard style={gradeOk ? styles.cardLevel : undefined}>
            <SectionHead title="배수 구배 모드" right={verdict.label} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.presetRow}>
              {SLOPE_PRESETS.map((p) => {
                const on = presetId === p.id;
                return (
                  <PressableScale
                    key={p.id}
                    onPress={() => {
                      tapHaptic();
                      setPresetId(p.id);
                    }}
                    style={[styles.presetChip, on && styles.presetChipOn]}
                    haptic="light"
                    accessibilityRole="button"
                    accessibilityLabel={`${p.label} 목표 구배`}
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[styles.presetText, on && styles.presetTextOn]}>{p.label}</Text>
                  </PressableScale>
                );
              })}
            </ScrollView>

            <View style={styles.bigRow}>
              <Text style={styles.bigDeg}>{formatPct(slopePct)}</Text>
              {gradeOk ? (
                <View style={styles.levelBadge}>
                  <Ionicons name="checkmark" size={16} color={colors.onLime} />
                  <Text style={styles.levelBadgeText}>맞음</Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.subDeg}>
              {ratioLabelFromPercent(slopePct)} · 1m당 {mmPerMeter(slopePct)}mm · {slopeDirectionLabel(reading)}
            </Text>

            <View style={styles.barWrap}>
              <View style={styles.barTrack}>
                <View style={[styles.barZone, { left: `${zoneLeft}%`, width: `${zoneWidth}%` }]} />
                <View style={[styles.barMarker, { left: `${markerLeft}%` }]} />
              </View>
              <View style={styles.barLabels}>
                <Text style={styles.barLabel}>0%</Text>
                <Text style={styles.barLabel}>
                  목표 {preset.percent}% (±{SLOPE_TOLERANCE_PP}%p)
                </Text>
                <Text style={styles.barLabel}>{barMax}%</Text>
              </View>
            </View>

            <View style={[styles.verdictBox, gradeOk ? styles.verdictOk : styles.verdictOff]}>
              <Text style={styles.verdictTitle}>{verdict.label}</Text>
              <Text style={styles.verdictHint}>{verdict.hint}</Text>
            </View>
            <Text style={styles.hint}>
              목표 {preset.label} · 기울기 {preset.angleDeg}° · 1m당 {preset.mmPerM}mm. 폰의 긴 쪽을 물이 빠지는 방향에 맞춰
              평평하게 대고 재세요.
            </Text>
          </ToolCard>

          <ToolCard>
            <SectionHead title="0° 잡기 · 영점 보정" right={zero ? '보정 중' : '없음'} />
            <Text style={styles.zeroText}>
              {zero
                ? `영점을 뺀 구배예요. 영점: 가로 ${formatSignedDeg(zero.xDeg)} · 세로 ${formatSignedDeg(zero.yDeg)}`
                : '바닥 기준면에 폰을 놓고 「0° 잡기」를 누르면 그 면이 0°가 돼요.'}
            </Text>
            <View style={styles.row}>
              <ActionBtn label="0° 잡기" icon="locate-outline" kind="primary" disabled={!reading.valid} onPress={captureZero} style={styles.flexBtn} />
              <ActionBtn label="영점 지우기" icon="close-outline" kind="ghost" disabled={!zero} onPress={clearZero} style={styles.flexBtn} />
            </View>
          </ToolCard>
        </>
      )}

      <ToolCard>
        <Text style={styles.hint}>
          휴대폰 가속도 센서 기준이라 ±0.5~1° 정도 오차가 있어요. 정밀 시공 기준은 레이저 레벨기·수평자로 한 번 더 확인하세요.
        </Text>
      </ToolCard>
    </>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    modeRow: { flexDirection: 'row', gap: sp.sm },
    modeBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 48,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    modeBtnOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    modeText: { fontSize: 15, fontWeight: '800', color: colors.ink2 },
    modeTextOn: { color: colors.onLime },

    cardLevel: { borderColor: colors.limeLine },
    row: { flexDirection: 'row', gap: sp.sm },
    flexBtn: { flex: 1 },
    hint: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.ink3 },

    dialWrap: { alignItems: 'center', justifyContent: 'center', paddingVertical: sp.sm },
    dial: {
      width: DIAL,
      height: DIAL,
      borderRadius: DIAL / 2,
      borderWidth: 3,
      borderColor: colors.ink4,
      backgroundColor: colors.inset,
      position: 'relative',
    },
    dialLevel: { borderColor: colors.lime },
    crossH: { position: 'absolute', left: 14, right: 14, top: DIAL / 2 - 1, height: 2, backgroundColor: colors.line2 },
    crossV: { position: 'absolute', top: 14, bottom: 14, left: DIAL / 2 - 1, width: 2, backgroundColor: colors.line2 },
    crossOn: { backgroundColor: colors.limeLine },
    centerRing: {
      position: 'absolute',
      left: DIAL / 2 - 28,
      top: DIAL / 2 - 28,
      width: 56,
      height: 56,
      borderRadius: 28,
      borderWidth: 2,
      borderColor: colors.limeLine,
    },
    bubble: {
      position: 'absolute',
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: colors.gold,
      borderWidth: 3,
      borderColor: colors.ink,
    },
    bubbleLevel: { backgroundColor: colors.lime, borderColor: colors.onLime },

    bigRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
    bigDeg: { fontSize: 44, lineHeight: 52, fontWeight: '900', color: colors.ink, fontVariant: ['tabular-nums'] },
    levelBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingHorizontal: 11,
      paddingVertical: 5,
      borderRadius: radius.pill,
      backgroundColor: colors.lime,
    },
    levelBadgeText: { fontSize: 14.5, fontWeight: '900', color: colors.onLime },
    subDeg: { fontSize: 16, fontWeight: '800', color: colors.ink2, textAlign: 'center', fontVariant: ['tabular-nums'] },

    zeroText: { fontSize: 14.5, lineHeight: 21, fontWeight: '600', color: colors.ink2 },

    presetRow: { gap: 8, paddingVertical: 2 },
    presetChip: {
      minHeight: 42,
      paddingHorizontal: 13,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    presetChipOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    presetText: { fontSize: 14, fontWeight: '800', color: colors.ink2 },
    presetTextOn: { color: colors.onLime },

    barWrap: { gap: 6, paddingVertical: 4 },
    barTrack: { height: 18, borderRadius: 9, backgroundColor: colors.inset, borderWidth: 1, borderColor: colors.cardBorder, position: 'relative', overflow: 'hidden' },
    barZone: { position: 'absolute', top: 0, bottom: 0, backgroundColor: colors.limeDim, borderLeftWidth: 1, borderRightWidth: 1, borderColor: colors.limeLine },
    barMarker: { position: 'absolute', top: -1, width: 8, height: 20, marginLeft: -4, borderRadius: 4, backgroundColor: colors.lime, borderWidth: 1, borderColor: colors.onLime },
    barLabels: { flexDirection: 'row', justifyContent: 'space-between' },
    barLabel: { fontSize: 11.5, fontWeight: '700', color: colors.ink3 },

    verdictBox: { gap: 3, paddingVertical: sp.md, paddingHorizontal: sp.md, borderRadius: radius.lg, borderWidth: 1 },
    verdictOk: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    verdictOff: { backgroundColor: colors.inset, borderColor: colors.cardBorder },
    verdictTitle: { fontSize: 16.5, fontWeight: '800', color: colors.ink },
    verdictHint: { fontSize: 13.5, lineHeight: 19, fontWeight: '600', color: colors.ink2 },
  }),
);
