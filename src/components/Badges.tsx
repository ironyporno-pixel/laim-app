import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { roleIcon } from './ProcessIcon';
import { colors, getThemeSkin, isLightSkin, radius, type, themedStyles, useThemeVersion } from '@/theme/tokens';
import { levelSpec } from '@/domain/levels';
import { splitRoles } from '@/domain/format';
import type { ApplicantStatus, JobStatus, LevelKey, MyApplicationStatus, Process, WorkerRole } from '@/domain/types';

/** 급구 — 애시드 라임 배지 (라이트 C안: 차콜 #262F37 알약 + 흰 점·흰 글씨 11.5/600) */
export function UrgentBadge() {
  const light = isLightSkin(useThemeVersion());
  return (
    <View style={styles.urgent}>
      {light ? <View style={styles.urgentDot} /> : null}
      <Text style={styles.urgentText}>급구</Text>
    </View>
  );
}

/** 공정 칩 — 라이트 C안: 소프트 회색 알약(rgba(43,52,60,.065)·테두리 없음) 11.5/600 */
export function ProcessBadge({ process }: { process: Process }) {
  return (
    <View style={styles.proc}>
      <Text style={styles.procText}>{process}</Text>
    </View>
  );
}

/** 모집 역할 배지 — 반장/팀 · 기공 · 준기공 · 조공 · 인부 */
export function RoleBadge({ role, compact }: { role: string; compact?: boolean }) {
  return (
    <View style={[styles.role, compact && styles.roleCompact]}>
      <Ionicons name={roleIcon(role)} size={compact ? 11 : 12} color={colors.limeInk} />
      <Text style={[styles.roleText, compact && { fontSize: 11.5 }]}>{role}</Text>
    </View>
  );
}

/** 모집 역할이 여러 개일 때 배지를 나란히 — '기공, 조공' */
export function RoleBadges({ role, compact }: { role: string; compact?: boolean }) {
  const list = splitRoles(role);
  if (list.length <= 1) return <RoleBadge role={list[0] ?? '기공'} compact={compact} />;
  return (
    <>
      {list.map((r) => (
        <RoleBadge key={r} role={r} compact={compact} />
      ))}
    </>
  );
}

/** 내 공고 배지 */
export function MineBadge() {
  return (
    <View style={styles.mine}>
      <Text style={styles.mineText}>내 공고</Text>
    </View>
  );
}

/** 채용 완료 배지 — 마감·완료된 공고에 붙는 라임 아닌 회색조 알약 (2026-12-28) */
export function HiringClosedBadge() {
  return (
    <View style={styles.closed} accessibilityLabel="채용 완료">
      <Ionicons name="checkmark-done" size={12} color={colors.ink3} />
      <Text style={styles.closedText}>채용 완료</Text>
    </View>
  );
}

/** 사업자 인증 배지 */
export function BizBadge({ compact }: { compact?: boolean }) {
  return (
    <View style={[styles.biz, compact && { height: 20, paddingHorizontal: 6 }]}>
      <Text style={[styles.bizText, compact && { fontSize: 10.5 }]}>사업자 인증</Text>
    </View>
  );
}

/** 등급 배지 색 — 스킨이 바뀌면 다시 읽도록 함수로 계산한다 */
function levelLookOf(level: LevelKey): { label: string; bg?: string; border?: string; color: string } {
  switch (level) {
    case 'standard':
      return { label: '스탠다드', bg: colors.surface2, border: colors.cardBorder2, color: colors.ink };
    case 'pro':
      return { label: '프로', bg: colors.lime, color: colors.onLime };
    case 'master':
      return { label: '마스터', bg: colors.gold, color: colors.goldInk };
    case 'grandmaster':
      return { label: '그랜드마스터', border: colors.cardAccent, color: colors.gold };
    default:
      return { label: '베이직', border: colors.cardBorder2, color: colors.ink3 };
  }
}

/** 메이커 등급 배지 — 베이직 / 스탠다드 / 프로 / 마스터 / 그랜드마스터 */
export function LevelBadge({ level, size = 'md' }: { level: LevelKey; size?: 'sm' | 'md' }) {
  const look = levelLookOf(level);
  return (
    <View
      style={[
        styles.level,
        size === 'sm' && styles.levelSm,
        { backgroundColor: look.bg ?? 'transparent' },
        look.border ? { borderWidth: 1, borderColor: look.border } : null,
      ]}>
      <Text
        style={[
          styles.levelText,
          size === 'sm' && { fontSize: 10.5 },
          { color: look.color },
        ]}>
        {look.label}
      </Text>
    </View>
  );
}

/** 지원 상태 칩: 지원 완료 · 채팅중 · 작업 확정 · 작업 완료 · 다음에 */
type StatusTone = 'done' | 'chat' | 'confirmed' | 'completed' | 'passed' | 'open' | 'closed';

/** 상태 칩 색 — 스킨이 바뀌면 다시 읽도록 함수로 계산한다 */
function statusToneOf(tone: StatusTone): { bg: string; border?: string; color: string } {
  switch (tone) {
    case 'done':
      return { bg: colors.surface3, color: colors.ink2 };
    case 'chat':
      return { bg: colors.limeDim, border: colors.cardAccent, color: colors.limeInk };
    case 'confirmed':
      return { bg: colors.lime, color: colors.onLime };
    case 'completed':
      return { bg: colors.surface2, border: colors.cardBorder2, color: colors.ink };
    case 'passed':
      return { bg: colors.surface2, color: colors.ink4 };
    case 'open':
      return { bg: colors.limeDim, color: colors.limeInk };
    default:
      return { bg: colors.surface3, color: colors.ink3 };
  }
}

function toneOfStatus(status: MyApplicationStatus | ApplicantStatus): StatusTone {
  switch (status) {
    case '지원완료':
      return 'done';
    case '채팅중':
      return 'chat';
    case '작업확정':
      return 'confirmed';
    case '작업완료':
      return 'completed';
    case '다음에':
      return 'passed';
  }
}

function toneOfJobStatus(status: JobStatus): StatusTone {
  return status === '모집중' ? 'open' : status === '마감' ? 'closed' : 'completed';
}

function StatusPill({ label, tone }: { label: string; tone: StatusTone }) {
  const t = statusToneOf(tone);
  return (
    <View
      style={[
        styles.status,
        { backgroundColor: t.bg },
        t.border ? { borderWidth: 1, borderColor: t.border } : null,
      ]}>
      <Text style={[styles.statusText, { color: t.color }]}>{label}</Text>
    </View>
  );
}

export function ApplicationStatusChip({ status }: { status: MyApplicationStatus | ApplicantStatus }) {
  const label = status === '지원완료' ? '지원 완료' : status === '작업확정' ? '작업 확정' : status === '작업완료' ? '작업 완료' : status;
  return <StatusPill label={label} tone={toneOfStatus(status)} />;
}

export function JobStatusChip({ status }: { status: JobStatus }) {
  return <StatusPill label={status} tone={toneOfJobStatus(status)} />;
}

/** 신뢰도 한 줄 표시 (온도계 아이콘 없이 숫자만 쓰는 곳도 있어 분리) */
export function levelKo(level: LevelKey): string {
  return levelSpec(level).ko;
}

const styles = themedStyles(() => {
  const L = getThemeSkin() === 'white-lime';
  return StyleSheet.create({
  urgent: {
    height: L ? 22 : 24,
    paddingHorizontal: 8,
    borderRadius: L ? 999 : 7,
    backgroundColor: colors.lime,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: L ? 4 : 0,
  },
  /** 라이트 C안 — 배지 앞 흰 점 4px (mock `.tag.dark i`) */
  urgentDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.9)',
  },
  urgentText: {
    ...type.chip,
    fontSize: L ? 11.5 : 13,
    lineHeight: L ? 15 : 19,
    color: colors.onLime,
    fontWeight: L ? '600' : '700',
    letterSpacing: L ? -0.115 : undefined,
  },
  proc: {
    height: L ? 22 : 24,
    paddingHorizontal: 8,
    borderRadius: L ? 999 : 7,
    backgroundColor: L ? 'rgba(43,52,60,0.065)' : colors.surface3,
    borderWidth: L ? 0 : 1,
    borderColor: colors.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  procText: {
    ...type.chip,
    fontSize: L ? 11.5 : 13,
    lineHeight: L ? 15 : 19,
    color: colors.ink2,
    fontWeight: L ? '600' : '700',
    letterSpacing: L ? -0.115 : undefined,
  },
  role: {
    height: 24,
    paddingHorizontal: 8,
    borderRadius: 7,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.cardAccent,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  roleCompact: {
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 6,
    gap: 3,
  },
  roleText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
    color: colors.limeInk,
    letterSpacing: -0.1,
  },
  mine: {
    height: 24,
    paddingHorizontal: 8,
    borderRadius: 7,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.cardAccent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mineText: {
    ...type.chip,
    fontSize: 12.5,
    color: colors.limeInk,
    fontWeight: '700',
  },
  closed: {
    height: 24,
    paddingHorizontal: 8,
    borderRadius: 7,
    backgroundColor: colors.surface3,
    borderWidth: 1,
    borderColor: colors.cardBorder2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  closedText: {
    ...type.chip,
    fontSize: 12.5,
    lineHeight: 16,
    color: colors.ink3,
    fontWeight: '700',
  },
  biz: {
    height: 24,
    paddingHorizontal: 8,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: colors.cardAccent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bizText: {
    ...type.chip,
    fontSize: 12,
    color: colors.limeInk,
    fontWeight: '700',
  },
  level: {
    height: 24,
    paddingHorizontal: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  levelSm: {
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 7,
  },
  levelText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  status: {
    height: 26,
    paddingHorizontal: 9,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
  },
  });
});
