import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';

import { PressableScale } from './PressableScale';
import { processIcon, processTint } from './ProcessIcon';
import { ApplicationStatusChip, HiringClosedBadge, MineBadge, ProcessBadge, RoleBadges, UrgentBadge } from './Badges';
import { JOB_IMAGES } from '@/data/images';
import { formatPay, startInLabel, timeAgo } from '@/domain/format';
import type { MyApplicationStatus } from '@/domain/types';
import type { JobItem } from '@/store/AppStore';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

interface Props {
  item: JobItem;
  favorite: boolean;
  onPress: () => void;
  onToggleFavorite: () => void;
  applicationStatus?: MyApplicationStatus;
}

/** 홈 피드 작업 카드 — 사진 · 배지 · 제목 15.5 Bold · 일당 15.5 Bold · 거리/시작일 · 찜 */
export function JobCard({ item, favorite, onPress, onToggleFavorite, applicationStatus }: Props) {
  const { job, distanceKm } = item;
  const tint = processTint(job.process);
  /** 마감·완료 — 채용이 끝난 공고는 흐리게 + '채용 완료' 회색조 배지 (목록 맨 아래) */
  const closed = job.status !== '모집중';

  return (
    <PressableScale
      onPress={onPress}
      style={styles.cardPress}
      accessibilityRole="button"
      accessibilityLabel={closed ? `${job.title}, 채용 완료` : job.title}>
      {/* 흐리게(opacity)는 안쪽 카드에 — PressableScale 의 누림 opacity 가 바깥 스타일을 덮어쓰기 때문 */}
      <View style={[styles.card, closed && styles.cardClosed]}>
        {job.photos?.[0] || job.imageKey ? (
        <Image
          source={job.photos?.[0] ? { uri: job.photos[0] } : JOB_IMAGES[job.imageKey as Exclude<typeof job.imageKey, null | undefined>]}
          style={styles.thumb}
          contentFit="cover"
          transition={120}
        />
      ) : (
        <View
          style={[styles.thumb, styles.thumbEmpty, { backgroundColor: tint.bg, borderRightColor: tint.border }]}
          accessibilityLabel={`${job.process} 공정 · 현장 사진 없음`}>
          <View style={[styles.thumbGlyph, { backgroundColor: tint.chip, borderColor: tint.border }]}>
            <Ionicons name={processIcon(job.process)} size={24} color={tint.icon} />
          </View>
          <Text style={[styles.thumbEmptyText, { color: tint.label }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
            {job.process}
          </Text>
        </View>
      )}
      <View style={styles.body}>
        <View style={styles.badges}>
          {closed ? <HiringClosedBadge /> : null}
          {job.urgent ? <UrgentBadge /> : null}
          <ProcessBadge process={job.process} />
          <RoleBadges role={job.role} />
          {job.mine ? <MineBadge /> : null}
          {applicationStatus ? <ApplicationStatusChip status={applicationStatus} /> : null}
        </View>
        <Text style={styles.title} numberOfLines={2} lineBreakStrategyIOS="hangul-word" textBreakStrategy="balanced">
          {job.title}
        </Text>
        <Text style={styles.pay} numberOfLines={1}>
          {formatPay(job.payType, job.payAmount)}
        </Text>
        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <Ionicons name="location-outline" size={14} color={colors.ink3} />
            <Text style={styles.metaText} numberOfLines={1}>
              {job.dong} · {distanceKm.toFixed(1)}km
            </Text>
          </View>
          <View style={styles.metaItem}>
            <Ionicons name="calendar-outline" size={13} color={colors.ink3} />
            <Text style={styles.metaText} numberOfLines={1}>
              {startInLabel(job.startInDays)}
            </Text>
          </View>
        </View>
      </View>
      <View style={styles.side}>
        <Text style={styles.time} numberOfLines={1}>{timeAgo(job.minsAgo)}</Text>
        <PressableScale
          onPress={onToggleFavorite}
          haptic="selection"
          hitSlop={10}
          style={styles.heart}
          accessibilityRole="button"
          accessibilityLabel={favorite ? '찜 해제' : '찜하기'}
          accessibilityState={{ selected: favorite }}>
          <Ionicons name={favorite ? 'heart' : 'heart-outline'} size={22} color={favorite ? colors.limeInk : colors.ink4} />
        </PressableScale>
      </View>
      </View>
    </PressableScale>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  /** 누림 opacity 애니메이션이 붙는 바깥 — 흐리기는 안쪽 card View 가 맡는다 */
  cardPress: {
    borderRadius: radius.lg,
  },
  card: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    overflow: 'hidden',
  },
  /** 채용 완료 공고 — 카드 전체를 살짝 흐리게 해 목록에서 눈에 덜 띄게 */
  cardClosed: {
    opacity: 0.6,
  },
  thumb: {
    width: 94,
    alignSelf: 'stretch',
    backgroundColor: colors.surface3,
  },
  thumbEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderRightWidth: 1,
  },
  thumbGlyph: {
    width: 42,
    height: 42,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbEmptyText: {
    ...type.small,
    fontSize: 12.5,
    lineHeight: 16,
    color: colors.ink2,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: 4,
    paddingVertical: 12,
    paddingLeft: 12,
    paddingRight: 4,
  },
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 5,
  },
  title: {
    ...type.cardTitle,
    fontSize: 15.5,
    lineHeight: 21,
    marginTop: 1,
  },
  pay: {
    ...type.cardTitle,
    fontSize: 15.5,
    lineHeight: 21,
    color: colors.limeInk,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 2,
    marginTop: 1,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  metaText: {
    ...type.sub,
    fontSize: 12,
    lineHeight: 17,
    color: colors.ink2,
    fontWeight: '600',
  },
  side: {
    width: 54,
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingRight: 8,
  },
  time: {
    ...type.small,
    color: colors.ink4,
    fontSize: 10.5,
    lineHeight: 14,
    marginTop: 2,
  },
  heart: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
