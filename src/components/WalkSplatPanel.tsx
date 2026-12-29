/**
 * WalkSplatPanel — ScanTool 아래쪽 '3D 스캔 (걸으며)' 저장 영역 (빌드 23 OTA · 2026-12-27)
 *
 *  · 백그라운드 3D 생성이 진행 중이면 맨 위에 작은 진행 카드
 *      (`3D 서버 켜는 중…` / `프레임 올리는 중…` / `3D 만드는 중…` + 경과 시간 + 예상 4~7분 + 진행 막대)
 *  · 실패하면 같은 카드에 안내 + [다시 시도] / [닫기]
 *  · 완성된 3D 스캔은 목록에 남아 탭 한 번으로 SplatViewerModal(전역 뷰어)을 연다
 */

import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Alert, Platform, StyleSheet, Text, View } from 'react-native';

import { PressableScale } from '@/components/PressableScale';
import { tapHaptic, toolStyles as ts } from '@/components/toolKit';
import {
  WALK_PRESETS,
  walkSplatCardLines,
  walkSplatErrorCta,
  walkSplatIsActive,
  walkSplatTimeAgo,
  type WalkSplatResult,
} from '@/domain/walkScan';
import { useWalkSplat } from '@/store/WalkSplatStore';
import { colors, radius, sp, themedStyles, useThemeVersion } from '@/theme/tokens';

/** 가우시안 개수 → '12.4만' 같은 짧은 표기 */
export function formatGaussians(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 100000000) return `${(n / 100000000).toFixed(1)}억`;
  if (n >= 10000) return `${Math.round(n / 1000) / 10}만`;
  return String(Math.round(n));
}

export function WalkSplatPanel() {
  useThemeVersion();
  const { job, results, openResultViewer, retryJob, dismissJob, removeResult } = useWalkSplat();
  const [now, setNow] = useState(() => Date.now());

  const active = !!job && walkSplatIsActive(job.phase);
  const failed = !!job && job.phase === 'error';
  const activeKey = active && job ? `${job.id}:${job.phase}` : null;

  // 진행 중에는 1초마다 경과 시간을 다시 그린다
  useEffect(() => {
    if (!activeKey) return;
    setNow(Date.now());
    const int = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(int);
  }, [activeKey]);

  if (!job && results.length === 0) return null;

  const lines = job ? walkSplatCardLines(job, now) : null;
  const errCta = failed && job ? walkSplatErrorCta(job) : 'none';
  const pct = lines && lines.progress !== null ? Math.max(4, Math.min(100, Math.round(lines.progress * 100))) : null;

  const confirmDelete = (r: WalkSplatResult) => {
    tapHaptic();
    const message = `'${r.title}' 3D 스캔을 목록에서 지울까요?`;
    if (Platform.OS === 'web') {
      const confirmFn = (globalThis as unknown as { confirm?: (m: string) => boolean }).confirm;
      if (typeof confirmFn === 'function' && confirmFn(message)) removeResult(r.jobId);
      return;
    }
    Alert.alert('3D 스캔 삭제', message, [
      { text: '취소', style: 'cancel' },
      { text: '삭제', style: 'destructive', onPress: () => removeResult(r.jobId) },
    ]);
  };

  return (
    <View style={ts.card}>
      <View style={ts.headRow}>
        <Text style={ts.cardTitle}>3D 스캔{results.length > 0 ? ` (${results.length})` : ''}</Text>
        {active ? <Text style={ts.countText}>3D 만드는 중…</Text> : null}
        {failed ? <Text style={[ts.countText, { color: colors.danger }]}>확인 필요</Text> : null}
      </View>
      <Text style={ts.cardSub} lineBreakStrategyIOS="hangul-word" textBreakStrategy="balanced">걸으며 모은 프레임으로 만든 3D예요. 누르면 3D로 걸어 들어가 볼 수 있어요.</Text>

      {/* 진행 중 / 실패 카드 */}
      {job && lines ? (
        <View style={[ls.jobCard, failed && ls.jobCardErr]}>
          <View style={ls.jobHead}>
            {active ? (
              <ActivityIndicator size="small" color={colors.limeInk} />
            ) : (
              <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
            )}
            <Text style={[ls.jobLabel, failed && { color: colors.danger }]} numberOfLines={2}>
              {lines.label}
            </Text>
            <Text style={ls.jobTitle} numberOfLines={1}>
              {job.title}
            </Text>
          </View>
          <Text style={[ls.jobDetail, failed && { color: colors.danger }]} lineBreakStrategyIOS="hangul-word" textBreakStrategy="balanced">
            {lines.detail}
          </Text>
          {active && pct !== null ? (
            <View style={ls.barTrack}>
              <View style={[ls.barFill, { width: `${pct}%` }]} />
            </View>
          ) : null}
          {active ? (
            <Text style={ls.jobNote}>
              완성되면 이 목록 맨 위에 자동으로 저장돼요. 그동안 라임을 계속 이용하셔도 돼요.
            </Text>
          ) : null}
          {failed ? (
            <View style={ls.jobActions}>
              {errCta === 'retry' ? (
                <PressableScale
                  onPress={() => {
                    tapHaptic();
                    void retryJob();
                  }}
                  style={ls.retryBtn}
                  haptic="medium"
                  accessibilityRole="button"
                  accessibilityLabel="3D 만들기 다시 시도"
                >
                  <Ionicons name="refresh" size={15} color={colors.onLime} />
                  <Text style={ls.retryText}>다시 시도</Text>
                </PressableScale>
              ) : null}
              <PressableScale
                onPress={dismissJob}
                style={[ls.dismissBtn, errCta !== 'retry' && { flex: 1 }]}
                haptic="light"
              >
                <Text style={ls.dismissText}>{errCta === 'retry' ? '닫기' : '확인'}</Text>
              </PressableScale>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* 완성돼 저장된 3D 스캔 목록 */}
      {results.length > 0 ? (
        <View style={ts.savedList}>
          {results.map((r) => (
            <View key={r.jobId} style={ts.savedItem}>
              <PressableScale
                onPress={() => {
                  tapHaptic();
                  openResultViewer(r);
                }}
                style={ts.savedItemMain}
                haptic="light"
                accessibilityRole="button"
                accessibilityLabel={`${r.title} 3D로 보기`}
              >
                <View style={ls.thumb}>
                  <Ionicons name="cube" size={18} color={colors.limeInk} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={ts.savedNameRow}>
                    <Text style={ts.savedName} numberOfLines={1}>
                      {r.title}
                    </Text>
                    <View style={ts.savedFloorTag}>
                      <Text style={ts.savedFloorTagText}>3D</Text>
                    </View>
                  </View>
                  <Text style={ts.savedDate}>{walkSplatTimeAgo(r.completedAt, now)}</Text>
                  <View style={ts.savedMetaRow}>
                    <Text style={ts.savedMetaPiece}>프레임 {r.frameCount}장</Text>
                    <Text style={ts.savedMetaPiece}>
                      ·&nbsp;{WALK_PRESETS[r.quality]?.label ?? r.quality}
                    </Text>
                    {r.gaussians ? (
                      <Text style={ts.savedMetaPiece}>·&nbsp;가우시안 {formatGaussians(r.gaussians)}</Text>
                    ) : null}
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.ink3} />
              </PressableScale>
              <View style={ts.savedActions}>
                <PressableScale
                  onPress={() => {
                    tapHaptic();
                    openResultViewer(r);
                  }}
                  style={ts.savedActionBtn}
                  haptic="light"
                >
                  <Ionicons name="walk-outline" size={14} color={colors.ink2} />
                  <Text style={ts.savedActionText}>3D로 보기</Text>
                </PressableScale>
                <PressableScale onPress={() => confirmDelete(r)} style={ts.savedActionBtn} haptic="light">
                  <Ionicons name="trash-outline" size={14} color={colors.danger} />
                  <Text style={[ts.savedActionText, ts.savedActionTextDanger]}>삭제</Text>
                </PressableScale>
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export default WalkSplatPanel;

const ls = themedStyles(() =>
  StyleSheet.create({
    jobCard: {
      marginTop: sp.md,
      paddingHorizontal: sp.md,
      paddingVertical: 12,
      borderRadius: radius.lg,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
      gap: 8,
    },
    jobCardErr: { backgroundColor: colors.dangerDim, borderColor: colors.danger },
    jobHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    jobLabel: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: '800', color: colors.ink },
    jobTitle: { fontSize: 11.5, fontWeight: '700', color: colors.ink3, maxWidth: 110 },
    jobDetail: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.ink2 },
    jobNote: { fontSize: 12, lineHeight: 17, fontWeight: '600', color: colors.ink3 },
    barTrack: { height: 6, borderRadius: 3, backgroundColor: colors.surface3, overflow: 'hidden' },
    barFill: { height: 6, borderRadius: 3, backgroundColor: colors.lime },
    jobActions: { flexDirection: 'row', gap: 8, marginTop: 2 },
    retryBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 42,
      borderRadius: radius.md,
      backgroundColor: colors.lime,
    },
    retryText: { fontSize: 14.5, fontWeight: '800', color: colors.onLime },
    dismissBtn: {
      minWidth: 84,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 42,
      paddingHorizontal: 14,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    dismissText: { fontSize: 14.5, fontWeight: '800', color: colors.ink2 },
    thumb: {
      width: 42,
      height: 42,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
  }),
);
