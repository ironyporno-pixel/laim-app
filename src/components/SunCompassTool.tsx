import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as Location from 'expo-location';
import { Barometer, Magnetometer } from 'expo-sensors';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { PressableScale } from '@/components/PressableScale';
import { tapHaptic } from '@/components/toolKit';
import {
  COMPASS_8,
  SEASON_OPTIONS,
  SEOUL_COORDS,
  SEOUL_TZ_HOURS,
  SUN_EXPOSURE,
  compassIndex,
  compassPoint16,
  compassPoint8,
  facingLabel,
  floorEstimateLabel,
  formatDayLength,
  formatHM,
  formatHpa,
  formatMeters,
  formatSignedMeters,
  formatSunInterval,
  localParts,
  magneticHeadingFromXY,
  normalizeDeg,
  relativeAltitudeMeters,
  sameClockOnDate,
  seasonReferenceDate,
  smoothAngleDeg,
  smoothValue,
  solarPosition,
  sunExposure,
  sunIntervalsForDay,
  sunPathForDay,
  sunTimes,
  type SeasonId,
} from '@/domain/sunPosition';
import { colors, radius, sp, themedStyles, useThemeVersion } from '@/theme/tokens';

/**
 * 채광 · 방위 · 높이 도구 본문 — /tool/sun 전체 화면(ToolFrame) 안에서 연다.
 *
 *  1) 나침반 · 방위 — expo-location watchHeadingAsync(진북 기준, 위치 권한 없으면 자북)를 먼저 쓰고,
 *     각도가 안 오면 expo-sensors Magnetometer(평평하게 든 폰의 x·y)로 바꾼다.
 *     저주파 스무딩으로 바늘 떨림을 줄이고, 8방위가 바뀔 때만 가벼운 햅틱.
 *     웹·센서 없음·권한 거부 → 수동 모드(8방위 칩 + ±15°)로 방향을 직접 맞춘다.
 *  2) 채광 · 태양 — 위치(없으면 서울 기본값)와 시각으로 태양 방위·고도를 계산(NOAA 간략식, 외부 API 없음).
 *     지금 창(폰이 향한 방향)에 햇빛이 직접/비스듬히 드는지, 그늘인지 판정하고,
 *     그날 햇빛 드는 시간대와 태양 궤적(라임 점 = 햇빛 드는 때)을 보여 준다.
 *     계절 칩(지금·하지·춘·추분·동지)으로 일출·남중·일몰·남중 고도를 비교.
 *  3) 높이 — expo-sensors Barometer 기압으로 기준점(0m) 대비 상대 높이 Δh 와 약 몇 층인지.
 *     expo-location 해발 고도(coords.altitude · altitudeAccuracy)도 함께.
 *
 *  · 새 네이티브 패키지 없음 — 이미 앱에 있는 expo-location · expo-sensors · expo-haptics 만 쓴다(무료 OTA).
 *  · 모든 글씨 색은 테마 토큰(스킨 3종 대비 통과) — 라임 바탕 글씨는 colors.onLime, 라임 글씨는 colors.limeInk.
 */

/** 나침반 다이얼 지름(px) */
const DIAL_SIZE = 232;
/** 다이얼 눈금 24개(15° 간격) */
const TICK_STEP_DEG = 15;
const TICK_DEGREES = Array.from({ length: 360 / TICK_STEP_DEG }, (_, i) => i * TICK_STEP_DEG);
/** 다이얼 글자 8개(N·NE·E·SE·S·SW·W·NW) */
const DIAL_LABELS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
/** 바늘 스무딩 계수 — 0에 가까울수록 둔하다 */
const HEADING_ALPHA = 0.2;
/** 화면 갱신 최소 간격(ms) — 센서는 더 자주 와도 화면은 ~11Hz */
const HEADING_UI_MS = 90;
/** 방위 센서에서 각도가 안 올 때 자기센서로 바꾸기까지 기다리는 시간(ms) */
const HEADING_FALLBACK_MS = 2500;
/** 그 뒤에도 각도가 없으면 '센서 없음' 안내 */
const HEADING_TIMEOUT_MS = 5000;
/** 기압 스무딩 계수 */
const PRESSURE_ALPHA = 0.35;
/** 태양 위치 갱신 주기(ms) */
const SUN_REFRESH_MS = 20000;
/** 햇빛 시간대 계산 간격(분) */
const INTERVAL_STEP_MIN = 5;
/** 태양 궤적 점 개수 */
const ARC_SAMPLES = 49;
/** 태양 궤적 그림 높이(px) */
const ARC_HEIGHT = 76;
/** 수동 방위 ±버튼 한 번에 움직이는 각도 */
const MANUAL_STEP_DEG = 15;

type HeadingKind = 'true' | 'magnetic' | 'magnetometer' | 'none';

function exposureDot(exposure: keyof typeof SUN_EXPOSURE): string {
  if (exposure === 'direct') return colors.lime;
  if (exposure === 'oblique') return colors.gold;
  return colors.ink4;
}

export function SunCompassTool() {
  useThemeVersion();

  const [now, setNow] = useState<Date>(() => new Date());
  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [altitude, setAltitude] = useState<{ m: number; acc: number | null } | null>(null);
  const [locState, setLocState] = useState<'idle' | 'ok' | 'denied' | 'failed' | 'web'>('idle');

  const [heading, setHeading] = useState<number | null>(null);
  const [headingKind, setHeadingKind] = useState<HeadingKind>('none');
  const [headingTimedOut, setHeadingTimedOut] = useState(false);
  const [manualMode, setManualMode] = useState<boolean>(Platform.OS === 'web');
  const [manualHeading, setManualHeading] = useState(180);

  const [season, setSeason] = useState<SeasonId>('now');

  const [pressure, setPressure] = useState<number | null>(null);
  const [basePressure, setBasePressure] = useState<number | null>(null);
  const [baroAvailable, setBaroAvailable] = useState<boolean | null>(null);

  /* ── 센서 콜백에서 쓰는 ref ── */
  const rawHeadingRef = useRef<number | null>(null);
  const lastHeadingUiAtRef = useRef(0);
  const lastCompassIdxRef = useRef<number | null>(null);
  const pressureRef = useRef<number | null>(null);

  /* ── 시각 20초마다 갱신 ── */
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), SUN_REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  /* ── 방위(나침반) 센서 ── */
  const applyHeading = useCallback((deg: number, kind: HeadingKind) => {
    if (!Number.isFinite(deg)) return;
    const smoothed = smoothAngleDeg(rawHeadingRef.current, deg, HEADING_ALPHA);
    rawHeadingRef.current = smoothed;
    const nowMs = Date.now();
    if (nowMs - lastHeadingUiAtRef.current < HEADING_UI_MS) return;
    lastHeadingUiAtRef.current = nowMs;
    setHeading(smoothed);
    setHeadingKind(kind);
    setHeadingTimedOut(false);
    const idx = compassIndex(smoothed, 8);
    if (lastCompassIdxRef.current !== null && lastCompassIdxRef.current !== idx) {
      if (Platform.OS !== 'web') {
        Haptics.selectionAsync().catch(() => {});
      }
    }
    lastCompassIdxRef.current = idx;
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    let alive = true;
    let headingSub: { remove: () => void } | null = null;
    let magSub: { remove: () => void } | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null;

    const startMagnetometer = async () => {
      if (!alive) return;
      try {
        const ok = await Magnetometer.isAvailableAsync();
        if (!ok || !alive) return;
        Magnetometer.setUpdateInterval(80);
        magSub = Magnetometer.addListener((m) => {
          applyHeading(magneticHeadingFromXY(m.x, m.y), 'magnetometer');
        });
      } catch {
        /* 자기센서도 없으면 수동 모드 안내 */
      }
    };

    (async () => {
      try {
        headingSub = await Location.watchHeadingAsync((h) => {
          if (!alive) return;
          const useTrue = h.trueHeading >= 0;
          const deg = useTrue ? h.trueHeading : h.magHeading;
          if (!(deg >= 0) || !Number.isFinite(deg)) return;
          applyHeading(deg, useTrue ? 'true' : 'magnetic');
        });
        fallbackTimer = setTimeout(() => {
          if (alive && rawHeadingRef.current === null) void startMagnetometer();
        }, HEADING_FALLBACK_MS);
      } catch {
        void startMagnetometer();
      }
      timeoutTimer = setTimeout(() => {
        if (alive && rawHeadingRef.current === null) setHeadingTimedOut(true);
      }, HEADING_TIMEOUT_MS);
    })();

    return () => {
      alive = false;
      if (fallbackTimer) clearTimeout(fallbackTimer);
      if (timeoutTimer) clearTimeout(timeoutTimer);
      try {
        headingSub?.remove();
      } catch {
        /* 이미 정리됨 */
      }
      try {
        magSub?.remove();
      } catch {
        /* 이미 정리됨 */
      }
    };
  }, [applyHeading]);

  /* ── 위치(위도·경도·해발 고도) ── */
  useEffect(() => {
    if (Platform.OS === 'web') {
      setLocState('web');
      return;
    }
    let alive = true;
    (async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (!alive) return;
        if (!perm.granted) {
          setLocState('denied');
          return;
        }
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        if (!alive) return;
        setCoords({ lat: pos.coords.latitude, lon: pos.coords.longitude });
        const alt = pos.coords.altitude;
        if (typeof alt === 'number' && Number.isFinite(alt)) {
          const acc = pos.coords.altitudeAccuracy;
          setAltitude({
            m: alt,
            acc: typeof acc === 'number' && Number.isFinite(acc) ? acc : null,
          });
        }
        setLocState('ok');
      } catch {
        if (alive) setLocState((s) => (s === 'ok' ? s : 'failed'));
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  /* ── 기압계 ── */
  useEffect(() => {
    let alive = true;
    let sub: { remove: () => void } | null = null;
    (async () => {
      try {
        const ok = await Barometer.isAvailableAsync();
        if (!alive) return;
        setBaroAvailable(!!ok);
        if (!ok) return;
        Barometer.setUpdateInterval(1000);
        sub = Barometer.addListener(({ pressure: p }) => {
          if (!alive || !Number.isFinite(p) || p <= 0) return;
          pressureRef.current = smoothValue(pressureRef.current, p, PRESSURE_ALPHA);
          setPressure(pressureRef.current);
        });
      } catch {
        if (alive) setBaroAvailable(false);
      }
    })();
    return () => {
      alive = false;
      try {
        sub?.remove();
      } catch {
        /* 이미 정리됨 */
      }
    };
  }, []);

  /* ── 기준점(0m) 잡기 ── */
  const captureBase = useCallback(() => {
    tapHaptic();
    const p = pressureRef.current ?? pressure;
    if (p !== null) setBasePressure(p);
  }, [pressure]);

  /* ── 화면에 쓰는 값들 ── */
  const usingSeoul = coords === null;
  const lat = usingSeoul ? SEOUL_COORDS.lat : coords.lat;
  const lon = usingSeoul ? SEOUL_COORDS.lon : coords.lon;
  const tz = usingSeoul ? SEOUL_TZ_HOURS : -now.getTimezoneOffset() / 60;

  const sensorLive = heading !== null && headingKind !== 'none';
  const autoFacing = !manualMode && sensorLive;
  const facing = normalizeDeg(autoFacing ? (heading as number) : manualHeading);
  /** 햇빛 시간대·궤적은 5° 단위로 반올림한 방향으로 계산 — 방위가 떨려도 다시 계산하지 않게 */
  const facingQ = normalizeDeg(Math.round(facing / 5) * 5);
  const dirIdx = compassIndex(facing, 8);

  const refDate = useMemo(() => seasonReferenceDate(now, season, tz), [now, season, tz]);
  const evalDate = useMemo(
    () => (season === 'now' ? now : sameClockOnDate(now, refDate, tz)),
    [now, season, refDate, tz],
  );

  const sunPos = useMemo(() => solarPosition(evalDate, lat, lon, tz), [evalDate, lat, lon, tz]);
  const times = useMemo(() => sunTimes(refDate, lat, lon, tz), [refDate, lat, lon, tz]);
  const exposure = sunExposure(sunPos.azimuthDeg, sunPos.elevationDeg, facing);
  const exposureInfo = SUN_EXPOSURE[exposure];
  const path = useMemo(
    () => sunPathForDay(refDate, lat, lon, tz, facingQ, ARC_SAMPLES),
    [refDate, lat, lon, tz, facingQ],
  );
  const intervals = useMemo(
    () => sunIntervalsForDay(refDate, lat, lon, tz, facingQ, INTERVAL_STEP_MIN),
    [refDate, lat, lon, tz, facingQ],
  );

  const clockMin = localParts(evalDate, tz).minutesOfDay;
  const markerIdx = useMemo(() => {
    if (path.length === 0) return -1;
    let best = -1;
    let bestDiff = Infinity;
    for (let i = 0; i < path.length; i += 1) {
      const d = Math.abs(path[i].minuteOfDay - clockMin);
      if (d < bestDiff) {
        bestDiff = d;
        best = i;
      }
    }
    // 궤적 점 간격의 절반을 넘으면 해가 진 것으로 보고 표시하지 않는다
    const gap = path.length > 1 ? (path[path.length - 1].minuteOfDay - path[0].minuteOfDay) / (path.length - 1) : 30;
    return bestDiff <= gap / 2 + 0.01 ? best : -1;
  }, [path, clockMin]);

  const seasonInfo = SEASON_OPTIONS.find((s) => s.id === season) ?? SEASON_OPTIONS[0];

  const sourceLabel = manualMode
    ? '수동'
    : !sensorLive
      ? headingTimedOut
        ? '센서 없음'
        : '확인 중'
      : headingKind === 'true'
        ? '진북 · 실시간'
        : headingKind === 'magnetic'
          ? '자북 · 실시간'
          : '자기센서 · 실시간';
  const sourceDot = autoFacing ? colors.lime : headingTimedOut && !manualMode ? colors.gold : colors.ink4;
  const sourceDesc = manualMode
    ? '수동 조절 중 — 8방위 칩이나 ±15° 버튼으로 창 방향을 맞춰 주세요.'
    : !sensorLive
      ? headingTimedOut
        ? '이 기기에서는 방위 센서를 읽지 못했어요. 「수동으로 맞추기」로 방향을 직접 맞춰 주세요.'
        : '방위를 읽는 중… 폰 윗면을 창 밖으로 향해 주세요.'
      : headingKind === 'true'
        ? '진북 기준 실시간 — 폰 윗면을 창 밖으로 향해 주세요.'
        : headingKind === 'magnetic'
          ? '자북 기준 실시간 — 위치 권한이 없어 진북 보정이 빠져 있어요(약 8° 차이).'
          : '자기센서 기준 실시간 — 폰을 평평하게 들고 창 밖으로 향해 주세요.';

  const adjustManual = (delta: number) => {
    tapHaptic();
    setManualHeading((v) => normalizeDeg(v + delta));
  };

  const setManualDir = (deg: number) => {
    tapHaptic();
    setManualHeading(deg);
  };

  /* ── 높이 ── */
  const deltaM = basePressure !== null && pressure !== null ? relativeAltitudeMeters(pressure, basePressure) : null;
  const baroDot = baroAvailable === null ? colors.gold : baroAvailable ? colors.lime : colors.ink4;

  /* ── 위치 안내 문구 ── */
  const locationNote = usingSeoul
    ? locState === 'denied'
      ? `위치 권한이 없어 서울 기준(${SEOUL_COORDS.lat.toFixed(2)}, ${SEOUL_COORDS.lon.toFixed(2)})으로 계산해요.`
      : locState === 'web'
        ? `웹에서는 서울 기준(${SEOUL_COORDS.lat.toFixed(2)}, ${SEOUL_COORDS.lon.toFixed(2)})으로 계산해요.`
        : locState === 'failed'
          ? `위치를 읽지 못해 서울 기준(${SEOUL_COORDS.lat.toFixed(2)}, ${SEOUL_COORDS.lon.toFixed(2)})으로 계산해요.`
          : `위치를 읽는 중… (서울 기준 ${SEOUL_COORDS.lat.toFixed(2)}, ${SEOUL_COORDS.lon.toFixed(2)})`
    : `현재 위치 기준 (${lat.toFixed(2)}, ${lon.toFixed(2)})`;

  return (
    <View style={styles.root}>
      {/* ───────── 1. 나침반 · 방위 ───────── */}
      <View style={styles.card}>
        <View style={styles.cardHead}>
          <Text style={styles.cardTitle}>나침반 · 방위</Text>
          <View style={styles.badge}>
            <View style={[styles.badgeDot, { backgroundColor: sourceDot }]} />
            <Text style={styles.badgeText}>{sourceLabel}</Text>
          </View>
        </View>

        <View style={styles.dialWrap}>
          <View style={[styles.dial, { transform: [{ rotate: `${-facing}deg` }] }]}>
            {TICK_DEGREES.map((deg) => {
              const major = deg % 45 === 0;
              return (
                <View key={`tick-${deg}`} style={[styles.tickHolder, { transform: [{ rotate: `${deg}deg` }] }]}>
                  <View style={[major ? styles.tickMajor : styles.tickMinor, deg === 0 && styles.tickNorth]} />
                </View>
              );
            })}
            {DIAL_LABELS.map((label, i) => {
              const deg = i * 45;
              return (
                <View key={`lbl-${label}`} style={[styles.tickHolder, { transform: [{ rotate: `${deg}deg` }] }]}>
                  <Text
                    style={[
                      styles.dialLabel,
                      deg === 0 && styles.dialLabelNorth,
                      // 다이얼이 -facing 만큼 도니, 글자는 화면에서 늘 바로 서게 상쇄한다
                      { transform: [{ rotate: `${facing - deg}deg` }] },
                    ]}>
                    {label}
                  </Text>
                </View>
              );
            })}
          </View>

          <View style={styles.pointer} pointerEvents="none" />

          <View style={styles.centerReadout} pointerEvents="none">
            <Text style={styles.centerFacing}>{facingLabel(facing)}</Text>
            <Text style={styles.centerDeg}>{Math.round(facing)}°</Text>
          </View>
        </View>

        <Text style={styles.dialSub}>
          16방위 {compassPoint16(facing)} · {sourceDesc}
        </Text>

        {Platform.OS !== 'web' ? (
          <View style={styles.ctrlRow}>
            <PressableScale
              style={[styles.btn, manualMode && styles.btnOn]}
              onPress={() => {
                tapHaptic();
                setManualMode((v) => !v);
              }}
              haptic="light"
              pressedScale={0.97}
              accessibilityRole="button"
              accessibilityLabel={manualMode ? '센서 방위로 돌아가기' : '수동으로 방향 맞추기'}>
              <Ionicons name="hand-left-outline" size={17} color={colors.limeInk} />
              <Text style={[styles.btnText, manualMode && styles.btnTextOn]}>
                {manualMode ? '센서 방위로 돌아가기' : '수동으로 맞추기'}
              </Text>
            </PressableScale>
          </View>
        ) : null}

        {manualMode ? (
          <View style={styles.manualBox}>
            <View style={styles.dirRow}>
              {COMPASS_8.map((name, i) => {
                const on = dirIdx === i;
                return (
                  <PressableScale
                    key={name}
                    style={[styles.dirChip, on && styles.dirChipOn]}
                    onPress={() => setManualDir(i * 45)}
                    haptic="light"
                    pressedScale={0.95}
                    accessibilityRole="button"
                    accessibilityLabel={`${name}향으로 맞추기`}>
                    <Text style={[styles.dirChipText, on && styles.dirChipTextOn]}>{name}</Text>
                  </PressableScale>
                );
              })}
            </View>
            <View style={styles.stepRow}>
              <PressableScale
                style={styles.stepBtn}
                onPress={() => adjustManual(-MANUAL_STEP_DEG)}
                haptic="light"
                pressedScale={0.94}
                accessibilityRole="button"
                accessibilityLabel={`방위 ${MANUAL_STEP_DEG}도 줄이기`}>
                <Text style={styles.stepBtnText}>−{MANUAL_STEP_DEG}°</Text>
              </PressableScale>
              <Text style={styles.manualValue}>{Math.round(facing)}°</Text>
              <PressableScale
                style={styles.stepBtn}
                onPress={() => adjustManual(MANUAL_STEP_DEG)}
                haptic="light"
                pressedScale={0.94}
                accessibilityRole="button"
                accessibilityLabel={`방위 ${MANUAL_STEP_DEG}도 늘리기`}>
                <Text style={styles.stepBtnText}>+{MANUAL_STEP_DEG}°</Text>
              </PressableScale>
            </View>
          </View>
        ) : null}
      </View>

      {/* ───────── 2. 채광 · 태양 위치 ───────── */}
      <View style={styles.card}>
        <View style={styles.cardHead}>
          <Text style={styles.cardTitle}>채광 · 태양 위치</Text>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{usingSeoul ? '서울 기준' : '현재 위치 기준'}</Text>
          </View>
        </View>

        <View style={styles.seasonRow}>
          {SEASON_OPTIONS.map((opt) => {
            const on = season === opt.id;
            return (
              <PressableScale
                key={opt.id}
                style={[styles.seasonChip, on && styles.seasonChipOn]}
                onPress={() => {
                  tapHaptic();
                  setSeason(opt.id);
                }}
                haptic="light"
                pressedScale={0.95}
                accessibilityRole="button"
                accessibilityLabel={`${opt.label} 기준으로 보기`}>
                <Text style={[styles.seasonChipText, on && styles.seasonChipTextOn]}>{opt.label}</Text>
              </PressableScale>
            );
          })}
        </View>
        <Text style={styles.seasonNote}>
          {seasonInfo.label} 기준 · {seasonInfo.dateLabel} · 지금 시각({formatHM(clockMin)})의 태양 위치
        </Text>

        <View style={styles.sunBox}>
          <View style={styles.sunStatusRow}>
            <View style={[styles.sunDot, { backgroundColor: exposureDot(exposure) }]} />
            <Text style={styles.sunStatus}>{exposureInfo.label}</Text>
          </View>
          <Text style={styles.sunHint}>{exposureInfo.hint}</Text>
          <View style={styles.metaRow}>
            <Text style={styles.metaText}>태양 방위 {Math.round(sunPos.azimuthDeg)}°</Text>
            <Text style={styles.metaDot}>·</Text>
            <Text style={styles.metaText}>고도 {Math.round(sunPos.elevationDeg)}°</Text>
            <Text style={styles.metaDot}>·</Text>
            <Text style={styles.metaText}>{compassPoint8(sunPos.azimuthDeg)}쪽</Text>
          </View>
          <Text style={styles.sunFacing}>
            지금 보는 창 방향 {facingLabel(facing)} {Math.round(facing)}°
          </Text>
        </View>

        {/* 태양 궤적 — 일출~일몰을 같은 간격으로 나눈 점. 라임 = 이 창에 햇빛이 드는 때 */}
        <View style={styles.arcBlock}>
          <View style={styles.arcWrap}>
            <View style={styles.arcHorizon} />
            <View style={styles.arcRow}>
              {path.map((pt, i) => {
                const bottom = 2 + Math.round((Math.max(0, pt.elevationDeg) / 90) * ARC_HEIGHT);
                if (i === markerIdx) {
                  return (
                    <View key={`pt-${i}`} style={styles.arcCol}>
                      <View style={[styles.dotNow, { marginBottom: bottom }]} />
                    </View>
                  );
                }
                const dotStyle =
                  pt.exposure === 'direct'
                    ? styles.dotDirect
                    : pt.exposure === 'oblique'
                      ? styles.dotOblique
                      : styles.dotShade;
                return (
                  <View key={`pt-${i}`} style={styles.arcCol}>
                    <View style={[dotStyle, { marginBottom: bottom }]} />
                  </View>
                );
              })}
            </View>
          </View>
          <View style={styles.arcFoot}>
            <Text style={styles.arcFootText}>일출 {formatHM(times.sunriseMin)}</Text>
            <Text style={styles.arcFootText}>남중 {formatHM(times.solarNoonMin)}</Text>
            <Text style={styles.arcFootText}>일몰 {formatHM(times.sunsetMin)}</Text>
          </View>
          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View style={styles.legendDirect} />
              <Text style={styles.legendText}>직접 드는 때</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={styles.legendOblique} />
              <Text style={styles.legendText}>비스듬히</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={styles.legendShade} />
              <Text style={styles.legendText}>그늘</Text>
            </View>
          </View>
        </View>

        <View style={styles.statsBox}>
          <View style={styles.statCell}>
            <Text style={styles.statVal}>{formatHM(times.sunriseMin)}</Text>
            <Text style={styles.statLabel}>일출</Text>
          </View>
          <View style={styles.statDiv} />
          <View style={styles.statCell}>
            <Text style={styles.statVal}>{formatHM(times.solarNoonMin)}</Text>
            <Text style={styles.statLabel}>남중</Text>
          </View>
          <View style={styles.statDiv} />
          <View style={styles.statCell}>
            <Text style={styles.statVal}>{formatHM(times.sunsetMin)}</Text>
            <Text style={styles.statLabel}>일몰</Text>
          </View>
        </View>
        <Text style={styles.noonLine}>
          남중 고도 {times.noonElevationDeg.toFixed(1)}° · 낮 길이 {formatDayLength(times.dayLengthMin)}
        </Text>

        <View style={styles.listBox}>
          <Text style={styles.listTitle}>이 창에 햇빛 드는 시간</Text>
          {intervals.length === 0 ? (
            <Text style={styles.listEmpty}>
              {facingLabel(facing)} 창으로는 그날 햇빛이 거의 들지 않아요.
            </Text>
          ) : (
            intervals.map((iv, i) => (
              <View key={`iv-${i}`} style={styles.ivRow}>
                <Text style={styles.ivTime}>{formatSunInterval(iv)}</Text>
                <Text style={styles.ivNote}>
                  {iv.hasDirect && iv.directStartMin !== null
                    ? `직접 드는 때 ${formatHM(iv.directStartMin)}~${formatHM(iv.directEndMin)}`
                    : '비스듬히 드는 때'}
                </Text>
              </View>
            ))
          )}
        </View>

        <Text style={styles.helperText}>{locationNote}</Text>
        <Text style={styles.helperText}>
          간략 계산식이라 ±1~2분·±1~2° 오차가 있어요. 차양·건너편 건물은 반영하지 않아요.
        </Text>
      </View>

      {/* ───────── 3. 높이 · 기압계 ───────── */}
      <View style={styles.card}>
        <View style={styles.cardHead}>
          <Text style={styles.cardTitle}>높이 · 기압계</Text>
          <View style={styles.badge}>
            <View style={[styles.badgeDot, { backgroundColor: baroDot }]} />
            <Text style={styles.badgeText}>
              {baroAvailable === null ? '확인 중' : baroAvailable ? '기압계 사용' : '기압계 없음'}
            </Text>
          </View>
        </View>

        {baroAvailable ? (
          <View style={styles.altBox}>
            <Text style={styles.altLabel}>기준점에서의 높이</Text>
            <Text style={styles.altNum}>{deltaM !== null ? formatSignedMeters(deltaM) : '—'}</Text>
            <Text style={styles.altNote}>
              {deltaM !== null
                ? `${floorEstimateLabel(deltaM)} · 3.0m를 1층으로 본 참고치예요.`
                : '「현재 높이를 0m로」를 눌러 기준점을 잡으세요.'}
            </Text>
            <View style={styles.metaRow}>
              <Text style={styles.metaText}>현재 {pressure !== null ? formatHpa(pressure) : '—'}</Text>
              <Text style={styles.metaDot}>·</Text>
              <Text style={styles.metaText}>기준 {basePressure !== null ? formatHpa(basePressure) : '없음'}</Text>
            </View>
            <PressableScale
              style={[styles.btn, styles.btnPrimary, pressure === null && styles.btnDisabled]}
              onPress={captureBase}
              haptic="medium"
              pressedScale={0.96}
              accessibilityRole="button"
              accessibilityLabel="현재 높이를 기준점 0미터로 잡기">
              <Ionicons name="locate-outline" size={18} color={colors.onLime} />
              <Text style={styles.btnPrimaryText}>현재 높이를 0m로</Text>
            </PressableScale>
            <Text style={styles.helperText}>
              계단을 오르내리면 기압 변화로 높이 차이를 알려 줘요. 날씨가 바뀌면 기준이 조금씩 밀릴 수 있어요.
            </Text>
          </View>
        ) : (
          <View style={styles.noBaroRow}>
            <View style={styles.iconCircle}>
              <Ionicons name="speedometer-outline" size={20} color={colors.limeInk} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.noBaroTitle}>
                {baroAvailable === null ? '기압계를 확인하는 중…' : '이 기기에서는 기압계를 쓸 수 없어요'}
              </Text>
              <Text style={styles.noBaroText}>
                상대 높이는 아이폰 기압계가 있는 기기에서 재요. 대신 아래 GPS 해발 고도를 볼 수 있어요.
              </Text>
            </View>
          </View>
        )}

        <View style={styles.gpsBox}>
          <Text style={styles.gpsLabel}>GPS 해발 고도</Text>
          <View style={styles.gpsRow}>
            <Text style={styles.gpsNum}>
              {altitude
                ? formatMeters(altitude.m)
                : locState === 'denied'
                  ? '권한 없음'
                  : locState === 'web'
                    ? '웹에서는 미지원'
                    : locState === 'failed'
                      ? '확인 실패'
                      : '확인 중'}
            </Text>
            {altitude && altitude.acc !== null ? (
              <Text style={styles.gpsAcc}>±{altitude.acc.toFixed(0)}m</Text>
            ) : null}
          </View>
          <Text style={styles.helperText}>실내·지하에서는 오차가 클 수 있어요.</Text>
        </View>
      </View>
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    root: { gap: sp.md },
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: sp.lg,
      gap: sp.md,
    },
    cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: sp.sm },
    cardTitle: { fontSize: 16.5, lineHeight: 22, fontWeight: '800', color: colors.ink, flexShrink: 1 },
    badge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 30,
      paddingHorizontal: 10,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    badgeDot: { width: 8, height: 8, borderRadius: 4 },
    badgeText: { fontSize: 12.5, fontWeight: '800', color: colors.ink2 },

    /* 나침반 다이얼 */
    dialWrap: {
      alignSelf: 'center',
      width: DIAL_SIZE,
      height: DIAL_SIZE,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dial: {
      position: 'absolute',
      left: 0,
      top: 0,
      width: DIAL_SIZE,
      height: DIAL_SIZE,
      borderRadius: DIAL_SIZE / 2,
      borderWidth: 1.5,
      borderColor: colors.limeLine,
      backgroundColor: colors.inset,
    },
    tickHolder: {
      position: 'absolute',
      left: 0,
      top: 0,
      width: DIAL_SIZE,
      height: DIAL_SIZE,
      alignItems: 'center',
    },
    tickMinor: { marginTop: 8, width: 2, height: 7, borderRadius: 1, backgroundColor: colors.ink4, opacity: 0.55 },
    tickMajor: { marginTop: 7, width: 3, height: 13, borderRadius: 1.5, backgroundColor: colors.ink3 },
    tickNorth: { width: 4, height: 18, backgroundColor: colors.limeInk },
    dialLabel: {
      marginTop: 24,
      fontSize: 14,
      lineHeight: 18,
      fontWeight: '800',
      color: colors.ink3,
    },
    dialLabelNorth: { fontSize: 16, lineHeight: 20, fontWeight: '900', color: colors.limeInk },
    pointer: {
      position: 'absolute',
      top: -4,
      width: 0,
      height: 0,
      borderLeftWidth: 9,
      borderRightWidth: 9,
      borderTopWidth: 13,
      borderLeftColor: 'transparent',
      borderRightColor: 'transparent',
      borderTopColor: colors.lime,
    },
    centerReadout: {
      width: 128,
      height: 128,
      borderRadius: 64,
      backgroundColor: colors.bg,
      borderWidth: 1,
      borderColor: colors.line2,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
    },
    centerFacing: { fontSize: 30, lineHeight: 36, fontWeight: '800', letterSpacing: -0.6, color: colors.ink },
    centerDeg: {
      fontSize: 20,
      lineHeight: 24,
      fontWeight: '800',
      color: colors.limeInk,
      fontVariant: ['tabular-nums'],
    },
    dialSub: { fontSize: 13, lineHeight: 19, fontWeight: '600', color: colors.ink2, textAlign: 'center' },

    ctrlRow: { flexDirection: 'row', gap: sp.sm },
    btn: {
      flex: 1,
      minHeight: 48,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      paddingHorizontal: 10,
    },
    btnOn: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    btnPrimary: { backgroundColor: colors.lime, borderColor: colors.lime },
    btnDisabled: { opacity: 0.45 },
    btnText: { fontSize: 14.5, fontWeight: '800', color: colors.limeInk },
    btnTextOn: { color: colors.limeInk },
    btnPrimaryText: { fontSize: 15, fontWeight: '800', color: colors.onLime },

    manualBox: {
      gap: sp.sm,
      padding: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    dirRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    dirChip: {
      flexGrow: 1,
      flexBasis: '22%',
      minHeight: 38,
      borderRadius: radius.sm,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 4,
    },
    dirChipOn: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    dirChipText: { fontSize: 13.5, fontWeight: '800', color: colors.ink2 },
    dirChipTextOn: { color: colors.limeInk },
    stepRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: sp.sm },
    stepBtn: {
      minWidth: 76,
      minHeight: 40,
      borderRadius: radius.sm,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 10,
    },
    stepBtnText: { fontSize: 14, fontWeight: '800', color: colors.limeInk },
    manualValue: {
      minWidth: 76,
      textAlign: 'center',
      fontSize: 18,
      lineHeight: 24,
      fontWeight: '800',
      color: colors.ink,
      fontVariant: ['tabular-nums'],
    },

    /* 채광 · 태양 */
    seasonRow: { flexDirection: 'row', gap: 6 },
    seasonChip: {
      flex: 1,
      minHeight: 40,
      borderRadius: radius.sm,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 4,
    },
    seasonChipOn: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    seasonChipText: { fontSize: 13.5, fontWeight: '800', color: colors.ink2 },
    seasonChipTextOn: { color: colors.limeInk },
    seasonNote: { fontSize: 12, lineHeight: 17, fontWeight: '600', color: colors.ink3, marginTop: -4 },
    sunBox: {
      gap: 6,
      padding: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    sunStatusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    sunDot: { width: 12, height: 12, borderRadius: 6 },
    sunStatus: { fontSize: 20, lineHeight: 26, fontWeight: '800', color: colors.ink },
    sunHint: { fontSize: 13.5, lineHeight: 19, fontWeight: '600', color: colors.ink2 },
    metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6, rowGap: 2 },
    metaText: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: colors.ink3, fontVariant: ['tabular-nums'] },
    metaDot: { fontSize: 13, fontWeight: '700', color: colors.ink4 },
    sunFacing: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: colors.limeInk },
    arcBlock: { gap: 6 },
    arcWrap: { height: ARC_HEIGHT + 12, position: 'relative', paddingHorizontal: 2 },
    arcHorizon: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 4,
      height: 1,
      backgroundColor: colors.line2,
    },
    arcRow: { flexDirection: 'row', alignItems: 'flex-end', height: ARC_HEIGHT + 12 },
    arcCol: { flex: 1, height: ARC_HEIGHT + 8, alignItems: 'center', justifyContent: 'flex-end' },
    dotDirect: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.limeInk },
    dotOblique: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: colors.limeInk, opacity: 0.5 },
    dotShade: { width: 4, height: 4, borderRadius: 2, backgroundColor: colors.ink4, opacity: 0.45 },
    dotNow: { width: 13, height: 13, borderRadius: 6.5, borderWidth: 2.5, borderColor: colors.ink, backgroundColor: colors.lime },
    arcFoot: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 },
    arcFootText: { fontSize: 11.5, fontWeight: '700', color: colors.ink3, fontVariant: ['tabular-nums'] },
    legendRow: { flexDirection: 'row', alignItems: 'center', gap: sp.md, flexWrap: 'wrap' },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    legendDirect: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: colors.limeInk },
    legendOblique: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.limeInk, opacity: 0.5 },
    legendShade: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: colors.ink4, opacity: 0.45 },
    legendText: { fontSize: 11.5, fontWeight: '600', color: colors.ink3 },

    statsBox: {
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingVertical: sp.sm,
    },
    statCell: { flex: 1, alignItems: 'center', gap: 2 },
    statVal: { fontSize: 19, lineHeight: 24, fontWeight: '800', color: colors.limeInk, fontVariant: ['tabular-nums'] },
    statLabel: { fontSize: 11.5, fontWeight: '700', color: colors.ink3 },
    statDiv: { width: 1, alignSelf: 'stretch', backgroundColor: colors.line, marginVertical: 4 },
    noonLine: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: colors.ink2, marginTop: -4 },

    listBox: {
      gap: 6,
      padding: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    listTitle: { fontSize: 13, fontWeight: '800', color: colors.ink2 },
    listEmpty: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.ink3 },
    ivRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: sp.sm, flexWrap: 'wrap' },
    ivTime: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.limeInk, fontVariant: ['tabular-nums'] },
    ivNote: { fontSize: 12, fontWeight: '600', color: colors.ink3, flexShrink: 1 },
    helperText: { fontSize: 12, lineHeight: 17, fontWeight: '500', color: colors.ink4 },

    /* 높이 */
    altBox: {
      gap: sp.sm,
      padding: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
    },
    altLabel: { fontSize: 12.5, fontWeight: '700', color: colors.ink3 },
    altNum: {
      fontSize: 46,
      lineHeight: 54,
      fontWeight: '800',
      letterSpacing: -1.2,
      color: colors.limeInk,
      fontVariant: ['tabular-nums'],
    },
    altNote: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.ink2, textAlign: 'center' },
    noBaroRow: { flexDirection: 'row', alignItems: 'center', gap: sp.sm },
    iconCircle: {
      width: 42,
      height: 42,
      borderRadius: 21,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
      alignItems: 'center',
      justifyContent: 'center',
    },
    noBaroTitle: { fontSize: 15, lineHeight: 20, fontWeight: '800', color: colors.ink },
    noBaroText: { fontSize: 12.5, lineHeight: 17, fontWeight: '500', color: colors.ink3, marginTop: 2 },
    gpsBox: {
      gap: 4,
      padding: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    gpsLabel: { fontSize: 12.5, fontWeight: '700', color: colors.ink3 },
    gpsRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
    gpsNum: { fontSize: 24, lineHeight: 30, fontWeight: '800', color: colors.ink, fontVariant: ['tabular-nums'] },
    gpsAcc: { fontSize: 13, fontWeight: '700', color: colors.ink3 },
  }),
);
