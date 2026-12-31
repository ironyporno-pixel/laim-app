import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { Magnetometer, type MagnetometerMeasurement } from 'expo-sensors';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { ActionBtn, NoticeBox, SectionHead, ToolCard, WarnBox } from '@/components/FieldToolBits';
import { tapHaptic } from '@/components/toolKit';
import { buildBeepWavBytes } from '@/domain/studFinder';
import {
  METAL_CALIBRATION_SAMPLES,
  METAL_CAUTION,
  METAL_SAMPLE_INTERVAL_MS,
  METAL_USAGE_TIP,
  baselineFromSamples,
  deltaFromBaseline,
  formatDelta,
  formatMicroTesla,
  historyStats,
  magneticMagnitude,
  metalBand,
  pushHistory,
  shouldChirp,
  waveRatio,
  type MetalBandId,
  type MetalBaseline,
} from '@/domain/metalDetector';
import { colors, radius, sp, themedStyles, useThemeVersion } from '@/theme/tokens';

/**
 * 51번 「디지털 자석·금속 탐지기」 — 자기 센서(μT) 수치 · 파형 그래프 · 비프음/합틱.
 *
 *  · 벽 속 각재 찾기(stud-finder)와 별개 도구. 여기서는 자기장 세기(μT)와 최근 80샘플 파형을 큰 계기로 보여 주고,
 *    금속 반응이 나오면 비프음(220/500ms 간격)과 가벼운 진동으로 알려 준다.
 *  · 「기준 잡기」 — 금속이 없는 평평한 곳에서 8샘플(0.64초) 평균을 기준(0)으로.
 *  · 방해 주의 문구(케이스 자석·카드·키·스피커)를 항상 함께 보여 준다.
 */

type SensorStatus = 'checking' | 'ok' | 'unavailable';

export function MetalDetectorTool() {
  useThemeVersion();
  useKeepAwake();
  const [sensorStatus, setSensorStatus] = useState<SensorStatus>('checking');
  const [mag, setMag] = useState<number | null>(null);
  const [delta, setDelta] = useState(0);
  const [history, setHistory] = useState<number[]>([]);
  const [baseline, setBaseline] = useState<MetalBaseline | null>(null);
  const [baselineAt, setBaselineAt] = useState<number | null>(null);
  const [calibrating, setCalibrating] = useState(false);
  const [calCount, setCalCount] = useState(0);
  const [soundOn, setSoundOn] = useState(true);

  const baselineRef = useRef<MetalBaseline | null>(null);
  const calibratingRef = useRef(false);
  const calSamplesRef = useRef<number[]>([]);
  const lastChirpRef = useRef<number>(Number.NaN);
  const soundOnRef = useRef(true);
  const beepPlayerRef = useRef<AudioPlayer | null>(null);

  useEffect(() => {
    soundOnRef.current = soundOn;
  }, [soundOn]);

  /* ── 삑 소리 WAV 준비 (실패해도 조용히 진동만) ── */
  useEffect(() => {
    if (Platform.OS === 'web' || !soundOn) return;
    let alive = true;
    let player: AudioPlayer | null = null;
    (async () => {
      try {
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, interruptionMode: 'doNotMix' });
        const file = new File(Paths.cache, 'laim-metal-beep.wav');
        try {
          if (file.exists) file.delete();
        } catch {
          /* 없으면 새로 만든다 */
        }
        file.create({ overwrite: true, intermediates: true });
        await file.write(buildBeepWavBytes());
        if (!alive) return;
        player = createAudioPlayer({ uri: file.uri }, { updateInterval: 200, keepAudioSessionActive: true });
        beepPlayerRef.current = player;
      } catch {
        beepPlayerRef.current = null;
      }
    })();
    return () => {
      alive = false;
      try {
        player?.remove();
      } catch {
        /* 무시 */
      }
      if (beepPlayerRef.current === player) beepPlayerRef.current = null;
    };
  }, [soundOn]);

  /* ── 자기 센서 구독 ── */
  useEffect(() => {
    let alive = true;
    let sub: { remove: () => void } | null = null;
    (async () => {
      try {
        const ok = await Magnetometer.isAvailableAsync();
        if (!alive) return;
        if (!ok) {
          setSensorStatus('unavailable');
          return;
        }
        Magnetometer.setUpdateInterval(METAL_SAMPLE_INTERVAL_MS);
        setSensorStatus('ok');
        sub = Magnetometer.addListener((m: MagnetometerMeasurement) => {
          if (!alive) return;
          const value = magneticMagnitude(m.x, m.y, m.z);
          setMag(value);
          setHistory((prev) => pushHistory(prev, value));

          if (calibratingRef.current) {
            const buf = calSamplesRef.current;
            buf.push(value);
            setCalCount(buf.length);
            if (buf.length >= METAL_CALIBRATION_SAMPLES) {
              const base = baselineFromSamples(buf);
              calSamplesRef.current = [];
              calibratingRef.current = false;
              setCalibrating(false);
              setCalCount(0);
              if (base) {
                baselineRef.current = base;
                setBaseline(base);
                setBaselineAt(Date.now());
                setDelta(0);
                lastChirpRef.current = Number.NaN;
                if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
              }
            }
            return;
          }

          const base = baselineRef.current;
          if (!base) return;
          const d = deltaFromBaseline(value, base);
          setDelta(d);
          const now = Date.now();
          if (shouldChirp(d, lastChirpRef.current, now)) {
            lastChirpRef.current = now;
            if (Platform.OS !== 'web') {
              Haptics.impactAsync(d >= 20 ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            }
            const player = beepPlayerRef.current;
            if (soundOnRef.current && player) {
              const play = () => {
                try {
                  player.play();
                } catch {
                  /* 무시 */
                }
              };
              try {
                player.seekTo(0).then(play).catch(play);
              } catch {
                play();
              }
            }
          }
        });
      } catch {
        if (alive) setSensorStatus('unavailable');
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

  const startCalibration = useCallback(() => {
    tapHaptic();
    calSamplesRef.current = [];
    calibratingRef.current = true;
    setCalibrating(true);
    setCalCount(0);
    setBaseline(null);
    baselineRef.current = null;
    setDelta(0);
    lastChirpRef.current = Number.NaN;
  }, []);

  const clearBaseline = useCallback(() => {
    tapHaptic();
    baselineRef.current = null;
    setBaseline(null);
    setBaselineAt(null);
    setDelta(0);
    setHistory([]);
  }, []);

  const band = useMemo(() => metalBand(delta), [delta]);
  const stats = useMemo(() => historyStats(history), [history]);
  const hasBaseline = !!baseline;
  const gaugePct = Math.min(100, Math.max(0, (Math.max(0, delta) / 30) * 100));
  const maxBars = 80;
  const bars = history.slice(-maxBars);

  const bandStyleMap: Record<MetalBandId, { bg: string; text: string }> = {
    quiet: { bg: colors.inset, text: colors.ink2 },
    notice: { bg: colors.limeDim, text: colors.limeInk },
    found: { bg: colors.lime, text: colors.onLime },
    strong: { bg: colors.lime, text: colors.onLime },
  };

  return (
    <>
      {sensorStatus === 'unavailable' ? (
        <NoticeBox
          icon="warning-outline"
          text="이 기기에서는 자기 센서를 쓸 수 없어요(웹 미리보기 등). 아이폰 앱에서 폰을 벽·바닥에 대고 훑어보세요."
        />
      ) : null}

      {!hasBaseline ? (
        <NoticeBox
          icon="locate-outline"
          text={
            calibrating
              ? `기준을 잡는 중… ${calCount}/${METAL_CALIBRATION_SAMPLES} — 폰을 가만히 두세요.`
              : '먼저 금속이 없는 평평한 곳에서 「기준 잡기」를 눌러 주세요. 주변 자기장을 0으로 맞춘 뒤 차이를 재요.'
          }
        />
      ) : null}

      <ToolCard style={band.id === 'strong' || band.id === 'found' ? styles.cardHot : undefined}>
        <SectionHead title="자기장 세기" right={hasBaseline ? band.label : '기준 전'} />
        <View style={styles.magRow}>
          <Text style={styles.magVal}>{mag !== null ? mag.toFixed(1) : '—'}</Text>
          <Text style={styles.magUnit}>μT</Text>
        </View>
        <View style={styles.deltaRow}>
          <View style={[styles.bandBadge, { backgroundColor: bandStyleMap[band.id].bg }]}>
            <Text style={[styles.bandBadgeText, { color: bandStyleMap[band.id].text }]}>{band.label}</Text>
          </View>
          <Text style={styles.deltaText}>기준 대비 {hasBaseline ? formatDelta(delta) : '—'}</Text>
        </View>
        <Text style={styles.bandHint}>{hasBaseline ? band.hint : '기준을 잡으면 평소 자기장에서 얼마나 올라갔는지 보여 줘요.'}</Text>

        <View style={styles.gaugeWrap}>
          <View style={styles.gaugeTrack}>
            <View style={[styles.gaugeFill, { width: `${gaugePct}%` }]} />
            <View style={[styles.gaugeMark, { left: `${(8 / 30) * 100}%` }]} />
            <View style={[styles.gaugeMark, { left: `${(20 / 30) * 100}%` }]} />
          </View>
          <View style={styles.gaugeLabels}>
            <Text style={styles.gaugeLabel}>0</Text>
            <Text style={styles.gaugeLabel}>8 금속 반응</Text>
            <Text style={styles.gaugeLabel}>20 강한 반응</Text>
            <Text style={styles.gaugeLabel}>30 μT</Text>
          </View>
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statCell}>
            <Text style={styles.statVal}>{formatMicroTesla(stats.min)}</Text>
            <Text style={styles.statLabel}>최소</Text>
          </View>
          <View style={styles.statDiv} />
          <View style={styles.statCell}>
            <Text style={styles.statVal}>{formatMicroTesla(stats.avg)}</Text>
            <Text style={styles.statLabel}>평균</Text>
          </View>
          <View style={styles.statDiv} />
          <View style={styles.statCell}>
            <Text style={styles.statVal}>{formatMicroTesla(stats.max)}</Text>
            <Text style={styles.statLabel}>최대</Text>
          </View>
        </View>
      </ToolCard>

      <ToolCard>
        <SectionHead title="파형 (최근 80샘플)" right={history.length > 0 ? `${history.length}개` : '샘플 없음'} />
        <View style={styles.waveBox}>
          {bars.length === 0 ? (
            <Text style={styles.waveEmpty}>센서 값이 들어오면 여기에 파형이 그려져요.</Text>
          ) : (
            bars.map((v, i) => {
              const ratio = waveRatio(v);
              const hot = hasBaseline && v - (baseline?.mean ?? 0) >= 8;
              return <View key={i} style={[styles.waveBar, hot && styles.waveBarHot, { height: Math.max(2, Math.round(ratio * 86)) }]} />;
            })
          )}
        </View>
        <Text style={styles.hint}>세로축 0~150 μT · 막대가 갑자기 솟는 자리가 철근·철물·나사가 있는 곳이에요.</Text>
      </ToolCard>

      <ToolCard>
        <SectionHead title="기준 잡기" right={baseline ? `기준 ${formatMicroTesla(baseline.mean)}` : '기준 없음'} />
        <Text style={styles.baselineText}>
          {baseline
            ? `기준: 평균 ${formatMicroTesla(baseline.mean)} · 흔들림 ±${baseline.std} μT (${baseline.count}샘플). 금속에서 떨어진 평평한 곳에서 다시 잡으면 0이 새로 맞춰져요.`
            : '금속·전자기기에서 떨어진 평평한 곳에 폰을 두고 눌러 주세요. 8샘플(약 0.6초)을 모아 기준으로 삼아요.'}
        </Text>
        <View style={styles.row}>
          <ActionBtn label={calibrating ? `잡는 중… ${calCount}/${METAL_CALIBRATION_SAMPLES}` : '기준 잡기'} icon="locate-outline" kind="primary" disabled={sensorStatus !== 'ok' || calibrating} onPress={startCalibration} style={styles.flexBtn} />
          <ActionBtn label="기준 지우기" icon="close-outline" kind="ghost" disabled={!baseline || calibrating} onPress={clearBaseline} style={styles.flexBtn} />
        </View>
        <ActionBtn
          label={soundOn ? '비프음 켜짐 · 끄기' : '비프음 꺼짐 · 켜기'}
          icon={soundOn ? 'volume-high-outline' : 'volume-mute-outline'}
          kind="ghost"
          onPress={() => {
            tapHaptic();
            setSoundOn((v) => !v);
          }}
        />
        <Text style={styles.hint}>{METAL_USAGE_TIP}</Text>
      </ToolCard>

      <WarnBox text={METAL_CAUTION} icon="warning-outline" />
    </>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    cardHot: { borderColor: colors.limeLine },
    row: { flexDirection: 'row', gap: sp.sm },
    flexBtn: { flex: 1 },
    hint: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.ink3 },

    magRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 6 },
    magVal: { fontSize: 56, lineHeight: 64, fontWeight: '900', color: colors.ink, fontVariant: ['tabular-nums'] },
    magUnit: { fontSize: 20, fontWeight: '800', color: colors.ink3 },
    deltaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
    bandBadge: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: radius.pill },
    bandBadgeText: { fontSize: 14.5, fontWeight: '900' },
    deltaText: { fontSize: 16, fontWeight: '800', color: colors.ink2, fontVariant: ['tabular-nums'] },
    bandHint: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.ink2, textAlign: 'center' },

    gaugeWrap: { gap: 5 },
    gaugeTrack: { height: 16, borderRadius: 8, backgroundColor: colors.inset, borderWidth: 1, borderColor: colors.cardBorder, overflow: 'hidden', position: 'relative' },
    gaugeFill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: colors.lime },
    gaugeMark: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: colors.ink3, opacity: 0.5 },
    gaugeLabels: { flexDirection: 'row', justifyContent: 'space-between' },
    gaugeLabel: { fontSize: 11, fontWeight: '700', color: colors.ink3 },

    statsRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: sp.md, borderRadius: radius.lg, backgroundColor: colors.inset, borderWidth: 1, borderColor: colors.cardBorder },
    statCell: { flex: 1, alignItems: 'center' },
    statVal: { fontSize: 15, fontWeight: '800', color: colors.ink },
    statLabel: { fontSize: 11.5, fontWeight: '700', color: colors.ink3, marginTop: 1 },
    statDiv: { width: 1, height: 22, backgroundColor: colors.line },

    waveBox: {
      height: 96,
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: 2,
      paddingHorizontal: 8,
      paddingBottom: 4,
      paddingTop: 4,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      overflow: 'hidden',
    },
    waveEmpty: { flex: 1, alignSelf: 'center', textAlign: 'center', fontSize: 13, fontWeight: '600', color: colors.ink3 },
    waveBar: { flex: 1, minWidth: 1, borderRadius: 1.5, backgroundColor: colors.ink4 },
    waveBarHot: { backgroundColor: colors.lime },

    baselineText: { fontSize: 14.5, lineHeight: 21, fontWeight: '600', color: colors.ink2 },
  }),
);
