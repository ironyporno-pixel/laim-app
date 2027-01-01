import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';

import { Avatar } from './Avatar';
import { ago } from './CommunityCard';
import { ProcessBadge, RoleBadge } from './Badges';
import { PressableScale } from './PressableScale';
import { formatPay } from '@/domain/format';
import type { SeekerPost } from '@/domain/types';
import { colors, radius, useThemedStyles } from '@/theme/tokens';

/** 신뢰도 한 줄 — '신뢰도 42.8 · 평판 12' (있는 값만, 없으면 null) */
function reliabilityLine(p: SeekerPost): string | null {
  const parts: string[] = [];
  if (typeof p.temp === 'number') parts.push(`신뢰도 ${p.temp.toFixed(1)}`);
  if (typeof p.tagsCount === 'number') parts.push(`평판 ${p.tagsCount}`);
  return parts.length ? parts.join(' · ') : null;
}

/**
 * 구직 카드 — 이름 아래에 신뢰도·평판 줄과 공정·경력·지역 줄을 나눠 여유 있게 읽히게 한다.
 * (글자 13.5/19 · 색 대비 ink2~ink3 · 제목은 한글 어절 단위로 줄바꿈)
 *
 * compact — 구인구직 구직 목록용 한 줄 컴팩트 행 (2027-01-01 12:30 대표님
 * "구직도 구인처럼 — 썸네일 넣고, 누르면 밑에서 올라오는 거"): 왼쪽 64px 이니셜 아바타 +
 * 구인 카드(JobCard)와 같은 유리 카드 톤(위 광택·오른쪽 아래 라임 번짐·바닥 림 글로우) · 분야/역할 칩 ·
 * 이름·신뢰도/평판 · 희망 급여(라임) · 한 줄 요약 · 지역/경력/가능일. work.tsx 찜 목록은 원래 카드 그대로.
 */
export function SeekerCard({
  post: p,
  onPress,
  favorite,
  onToggleFavorite,
  compact = false,
}: {
  post: SeekerPost;
  onPress?: () => void;
  /** 찜 상태 — onToggleFavorite 를 넘길 때만 오른쪽 chevron 대신 하트 버튼이 보인다 */
  favorite?: boolean;
  onToggleFavorite?: () => void;
  /** 구인구직 구직 목록용 한 줄 컴팩트 행 (기본은 큰 카드 — work.tsx 찜 목록) */
  compact?: boolean;
}) {
  const styles = useThemedStyles(makeStyles);
  const line = reliabilityLine(p);
  if (compact) {
    return (
      <PressableScale
        onPress={onPress}
        haptic="selection"
        style={styles.cardPress}
        accessibilityRole="button"
        accessibilityLabel={`${p.name} 구직글 상세 보기`}>
        <View style={styles.card}>
          {/* 구인 카드(JobCard)와 같은 유리 카드 — 위→아래 결 · 오른쪽 아래 라임 번짐 · 바닥 라임 림 */}
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(255,255,255,0.075)', 'rgba(255,255,255,0.018)', 'rgba(255,255,255,0)']}
            locations={[0, 0.42, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(200,255,62,0)', colors.limeDim]}
            start={{ x: 0.25, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.cornerGlow}
          />
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(200,255,62,0)', colors.limeLine, 'rgba(200,255,62,0)']}
            locations={[0, 0.5, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.rimGlow}
          />
          {/* 왼쪽 64px 자리 — 사진이 없으면 이니셜 아바타 (빈 자리로 두지 않는다) */}
          <Avatar initial={p.initial} size={64} />
          <View style={styles.compactBody}>
            <View style={styles.compactBadges}>
              <ProcessBadge process={p.process} />
              <RoleBadge role={p.role} compact />
            </View>
            <View style={styles.compactNameRow}>
              <Text style={styles.compactName} numberOfLines={1}>
                {p.name}
              </Text>
              {line ? (
                <View style={styles.compactReliability}>
                  <Ionicons name="shield-checkmark-outline" size={12} color={colors.limeInk} />
                  <Text style={styles.compactReliabilityText} numberOfLines={1}>
                    {line}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.compactPay} numberOfLines={1}>
              {p.payType === '협의' ? '희망 급여 · 협의' : `희망 급여 · ${formatPay(p.payType, p.payAmount)}`}
            </Text>
            <Text style={styles.compactSummary} numberOfLines={1} lineBreakStrategyIOS="hangul-word">
              {p.title}
            </Text>
            <Text style={styles.compactMeta} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
              {p.dong} · 경력 {p.careerYears}년 · {p.available}
            </Text>
          </View>
          <View style={styles.compactSide}>
            <Text style={styles.compactTime} numberOfLines={1}>
              {ago(p.createdAt)}
            </Text>
            {onToggleFavorite ? (
              <PressableScale
                onPress={onToggleFavorite}
                haptic="selection"
                hitSlop={10}
                style={styles.heart}
                accessibilityRole="button"
                accessibilityLabel={favorite ? '구직자 찜 해제' : '구직자 찜하기'}
                accessibilityState={{ selected: !!favorite }}>
                <Ionicons
                  name={favorite ? 'heart' : 'heart-outline'}
                  size={22}
                  color={favorite ? colors.limeInk : colors.ink4}
                />
              </PressableScale>
            ) : (
              <Ionicons name="chevron-forward" size={20} color={colors.ink4} />
            )}
          </View>
        </View>
      </PressableScale>
    );
  }
  return (
    <PressableScale
      onPress={onPress}
      haptic="selection"
      style={styles.seekerCard}
      accessibilityRole="button"
      accessibilityLabel={`${p.name} 구직글 상세 보기`}>
      {/* 유리 결 · 오른쪽 아래 라임 번짐 · 바닥 라임 림 글로우 — 구인 카드(JobCard)와 같은 유리 카드 스타일 */}
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(255,255,255,0.075)', 'rgba(255,255,255,0.018)', 'rgba(255,255,255,0)']}
        locations={[0, 0.42, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(200,255,62,0)', colors.limeDim]}
        start={{ x: 0.25, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.cornerGlow}
      />
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(200,255,62,0)', colors.limeLine, 'rgba(200,255,62,0)']}
        locations={[0, 0.5, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.rimGlow}
      />
      <View style={styles.seekerInner}>
      <View style={styles.seekerHead}>
        <Avatar initial={p.initial} size={44} />
        <View style={styles.headText}>
          <Text style={styles.seekerName} numberOfLines={1} lineBreakStrategyIOS="hangul-word">
            {p.name}
          </Text>
          {line ? (
            <View style={styles.reliabilityRow}>
              <Ionicons name="shield-checkmark-outline" size={14} color={colors.limeInk} />
              <Text style={styles.seekerReliability} numberOfLines={1}>
                {line}
              </Text>
            </View>
          ) : null}
          <Text style={styles.seekerSub} numberOfLines={2} lineBreakStrategyIOS="hangul-word">
            {p.process} · {p.role} · 경력 {p.careerYears}년 · {p.dong}
          </Text>
        </View>
        {onToggleFavorite ? (
          <PressableScale
            onPress={onToggleFavorite}
            haptic="selection"
            hitSlop={10}
            style={styles.heart}
            accessibilityRole="button"
            accessibilityLabel={favorite ? '구직자 찜 해제' : '구직자 찜하기'}
            accessibilityState={{ selected: !!favorite }}>
            <Ionicons name={favorite ? 'heart' : 'heart-outline'} size={22} color={favorite ? colors.limeInk : colors.ink4} />
          </PressableScale>
        ) : (
          <Ionicons name="chevron-forward" size={20} color={colors.ink4} />
        )}
      </View>
      <Text
        style={styles.seekerTitle}
        numberOfLines={2}
        lineBreakStrategyIOS="hangul-word"
        textBreakStrategy="balanced">
        {p.title}
      </Text>
      <Text style={styles.seekerBody} lineBreakStrategyIOS="hangul-word">
        {p.body}
      </Text>
      <View style={styles.seekerBadges}>
        <ProcessBadge process={p.process} />
        <RoleBadge role={p.role} />
      </View>
      <Text style={styles.seekerMeta}>
        {p.payType === '협의' ? '희망 급여 · 협의' : `희망 급여 · ${formatPay(p.payType, p.payAmount)}`} · {p.available}
      </Text>
      </View>
    </PressableScale>
  );
}

const makeStyles = () =>
  StyleSheet.create({
  /** 컴팩트 행(구인구직 구직 목록) — 구인 카드(JobCard)와 같은 유리 카드 결 */
  cardPress: {
    borderRadius: radius.lg,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line2,
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOpacity: 0.28,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
  },
  compactBody: { flex: 1, minWidth: 0, gap: 3, marginLeft: 12 },
  compactBadges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  compactNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  compactName: { fontSize: 15.5, lineHeight: 21, fontWeight: '700', letterSpacing: -0.2, color: colors.ink, flexShrink: 1 },
  compactReliability: { flexDirection: 'row', alignItems: 'center', gap: 3, flexShrink: 1 },
  compactReliabilityText: { fontSize: 11.5, lineHeight: 16, fontWeight: '600', color: colors.ink2 },
  compactPay: { fontSize: 14.5, lineHeight: 20, fontWeight: '700', color: colors.limeInk },
  compactSummary: { fontSize: 12.5, lineHeight: 17, fontWeight: '500', color: colors.ink2 },
  compactMeta: { fontSize: 11.5, lineHeight: 16, fontWeight: '600', color: colors.ink3, letterSpacing: -0.1 },
  /** 오른쪽 칼럼 — 위 등록 시각, 아래 찜/chevron (구인 카드와 같은 결) */
  compactSide: {
    minWidth: 46,
    alignSelf: 'stretch',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginLeft: 4,
    paddingVertical: 2,
  },
  compactTime: { fontSize: 10.5, lineHeight: 14, fontWeight: '500', color: colors.ink4, marginTop: 2 },
  seekerCard: {
    padding: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line2,
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOpacity: 0.28,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
  },
  seekerInner: { gap: 10 },
  /** 오른쪽 아래 모서리에서 은은하게 번지는 라임 빛 */
  cornerGlow: {
    position: 'absolute',
    right: -34,
    bottom: -40,
    width: 150,
    height: 130,
    borderRadius: 75,
    opacity: 0.55,
  },
  /** 바닥 얇은 라임 림 글로우 */
  rimGlow: {
    position: 'absolute',
    left: 22,
    right: 22,
    bottom: 0,
    height: 1.5,
    opacity: 0.8,
  },
  seekerHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heart: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -4,
  },
  headText: { flex: 1, minWidth: 0, gap: 3 },
  seekerName: { fontSize: 18, lineHeight: 24, fontWeight: '700', letterSpacing: -0.3, color: colors.ink },
  reliabilityRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  seekerReliability: { fontSize: 13.5, lineHeight: 19, fontWeight: '600', color: colors.ink2 },
  seekerSub: { fontSize: 13.5, lineHeight: 19, fontWeight: '500', color: colors.ink3 },
  seekerTitle: {
    fontSize: 16.5,
    lineHeight: 24,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: colors.ink,
    marginTop: 2,
  },
  seekerBody: { fontSize: 14.5, lineHeight: 22, fontWeight: '400', color: colors.ink2 },
  seekerBadges: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  seekerMeta: { fontSize: 13.5, lineHeight: 19, fontWeight: '600', color: colors.ink2 },
});
