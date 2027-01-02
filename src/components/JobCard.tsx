import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';

import { AppImage } from './AppImage';
import { BorderBeam } from './BorderBeam';
import { LightGlassFill } from './LightGlass';
import { PressableScale } from './PressableScale';
import { processIcon, processTint } from './ProcessIcon';
import { ApplicationStatusChip, HiringClosedBadge, MineBadge, ProcessBadge, RoleBadges, UrgentBadge } from './Badges';
import { JOB_IMAGES } from '@/data/images';
import { formatPay, startInLabel, timeAgo } from '@/domain/format';
import type { MyApplicationStatus } from '@/domain/types';
import type { JobItem } from '@/store/AppStore';
import { colors, isLightSkin, radius, type, useThemedStyles, useThemeVersion } from '@/theme/tokens';

interface Props {
  item: JobItem;
  favorite: boolean;
  onPress: () => void;
  onToggleFavorite: () => void;
  applicationStatus?: MyApplicationStatus;
}

/**
 * 홈 피드 · 구인 목록 카드 — A안(균형형, 2026-12-29 대표님 확정 시안 `laim-jobcard-thumb-mock.png`)
 * · 카드 안쪽 사면 여백 12, 왼쪽에 96×96 둥근 정사각 썸네일(모서리 14), 사진↔본문 12
 * · 본문: 배지 · 제목(15.5 Bold) · 일당(15.5 Bold) · 메타 한 줄(동네 · 거리 · 시작일)
 * · 오른쪽 칼럼: 위 시간 · 아래 찜 — 시간은 두 자리(`23시간 전`)도 안 잘리게 폭을 줄이지 않는다
 *
 * 2027-01-02 C안 — 라이트(white-lime)는 진짜 유리 카드(GlassView/폴백) + 3줄(배지·제목·금액):
 *   부제(동네·거리·시작일) · 시간 · 역할 칩을 덜어 내고 썸네일 76 · 제목 16.5/600 · 금액 17.5/700 tabular.
 *   다크 스킨(black-lime · laser)은 기존 카드 그대로다.
 */
export function JobCard({ item, favorite, onPress, onToggleFavorite, applicationStatus }: Props) {
  // 스킨(블랙 ↔ 화이트 라임)이 바뀌면 유리 카드 색을 다시 그린다 (useThemedStyles 가 스킨 버전에 묶어 다시 만든다)
  const styles = useThemedStyles(makeStyles);
  const light = isLightSkin(useThemeVersion());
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
      <View style={[styles.card, light && styles.cardLight, closed && styles.cardClosed]}>
        {/* 급구 카드 — 라임 테두리 안쪽을 밝은 라임 빛줄기가 천천히 한 바퀴 돈다 (모집 중인 급구만 · 채용 완료는 정지).
            C안 — 라이트에서는 테두리에 라임을 쓰지 않아 급구 배지로만 표시한다 (다크는 그대로). */}
        {job.urgent && !closed && !light ? <BorderBeam /> : null}
        {light ? (
          /* C안 — 낮은 흰 불투명도(0.42~0.58) 유리 + 흰 하이라이트 (GlassView 또는 같은 값의 폴백) */
          <LightGlassFill radius={24} />
        ) : (
          <>
            {/* 유리 결(위→아래 은은한 광택) · 오른쪽 아래 라임 번짐 · 바닥 라임 림 글로우 — 2026-12-31 유리 카드 스타일 */}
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
          </>
        )}
        {job.photos?.[0] || job.imageKey ? (
          <AppImage
            source={job.photos?.[0] ? { uri: job.photos[0], thumb: job.photoThumbs?.[0] } : JOB_IMAGES[job.imageKey as Exclude<typeof job.imageKey, null | undefined>]}
            tier="thumb"
            style={[styles.thumb, light && styles.thumbLight]}
            transition={120}
          />
        ) : (
          <View
            style={[
              styles.thumb,
              light && styles.thumbLight,
              styles.thumbEmpty,
              light ? styles.thumbEmptyLight : { backgroundColor: tint.bg, borderColor: tint.border },
            ]}
            accessibilityLabel={`${job.process} 공정 · 현장 사진 없음`}>
            <View style={[styles.thumbGlyph, light ? styles.thumbGlyphLight : { backgroundColor: tint.chip, borderColor: tint.border }]}>
              <Ionicons name={processIcon(job.process)} size={light ? 20 : 22} color={light ? colors.ink3 : tint.icon} />
            </View>
            <Text style={[styles.thumbEmptyText, light ? styles.thumbEmptyTextLight : { color: tint.label }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
              {job.process}
            </Text>
          </View>
        )}
        <View style={[styles.body, light && styles.bodyLight]}>
          <View style={styles.badges}>
            {closed ? <HiringClosedBadge /> : null}
            {job.urgent ? <UrgentBadge /> : null}
            <ProcessBadge process={job.process} />
            {/* C안 — 라이트에서는 역할 칩(반장/팀 등)을 덜어 낸다 (다크는 그대로) */}
            {light ? null : <RoleBadges role={job.role} />}
            {job.mine ? <MineBadge /> : null}
            {applicationStatus ? <ApplicationStatusChip status={applicationStatus} /> : null}
          </View>
          <Text
            style={[styles.title, light && styles.titleLight]}
            numberOfLines={light ? 1 : 2}
            lineBreakStrategyIOS="hangul-word"
            textBreakStrategy="balanced">
            {job.title}
          </Text>
          <Text style={[styles.pay, light && styles.payLight]} numberOfLines={1}>
            {formatPay(job.payType, job.payAmount)}
          </Text>
          {/* 메타는 아이콘 없이 한 줄 — '잠실동 · 0.2km · 4일 내 시작' (C안: 라이트에서는 숨김) */}
          {light ? null : (
            <Text style={styles.metaText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
              {job.dong} · {distanceKm.toFixed(1)}km · {startInLabel(job.startInDays)}
            </Text>
          )}
        </View>
        <View style={[styles.side, light && styles.sideLight]}>
          {light ? null : (
            <Text style={styles.time} numberOfLines={1}>{timeAgo(job.minsAgo)}</Text>
          )}
          <PressableScale
            onPress={onToggleFavorite}
            haptic="selection"
            hitSlop={10}
            style={styles.heart}
            accessibilityRole="button"
            accessibilityLabel={favorite ? '찜 해제' : '찜하기'}
            accessibilityState={{ selected: favorite }}>
            <Ionicons
              name={favorite ? 'heart' : 'heart-outline'}
              size={22}
              color={favorite ? colors.limeInk : light ? colors.ink3 : colors.ink4}
            />
          </PressableScale>
        </View>
      </View>
    </PressableScale>
  );
}

const makeStyles = () => {
  return StyleSheet.create({
  /** 누림 opacity 애니메이션이 붙는 바깥 — 흐리기는 안쪽 card View 가 맡는다 */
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
  /** C안 — 라이트 유리 카드: 바탕은 LightGlassFill · 1px 흰 테두리(.72) · 쿨 그림자 · 라운드 24 · 여백 14 */
  cardLight: {
    padding: 14,
    backgroundColor: 'transparent',
    borderRadius: 24,
    borderColor: 'rgba(255,255,255,0.72)',
    overflow: 'visible',
    boxShadow: '0px 8px 24px rgba(60,80,100,0.10), 0px 2px 5px rgba(60,80,100,0.05)',
  },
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
  /** 바닥 얇은 라임 림 글로우 — 가운데가 밝고 양끝으로 사라진다 */
  rimGlow: {
    position: 'absolute',
    left: 22,
    right: 22,
    bottom: 0,
    height: 1.5,
    opacity: 0.8,
  },
  /** 채용 완료 공고 — 카드 전체를 살짝 흐리게 해 목록에서 눈에 덜 띄게 */
  cardClosed: {
    opacity: 0.6,
  },
  /** A안 썸네일 — 96×96 둥근 정사각 */
  thumb: {
    width: 96,
    height: 96,
    borderRadius: 14,
    overflow: 'hidden',
    flexShrink: 0,
    backgroundColor: colors.surface3,
  },
  /** C안 — 라이트 76×76 모서리 18 (mock .thumb) */
  thumbLight: {
    width: 76,
    height: 76,
    borderRadius: 18,
  },
  /** 사진 없는 공정 — 같은 둥근 사각형 안에 공정 아이콘 + 이름 */
  thumbEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderWidth: 1,
  },
  thumbGlyph: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /** C안 — 라이트 사진 없는 공정 썸네일은 중성 회색(라임 계열 색 없음) */
  thumbEmptyLight: {
    backgroundColor: 'rgba(43,52,60,0.055)',
    borderColor: 'rgba(43,52,60,0.06)',
  },
  thumbGlyphLight: {
    backgroundColor: 'rgba(43,52,60,0.05)',
    borderColor: 'transparent',
  },
  thumbEmptyTextLight: {
    color: colors.ink3,
    fontWeight: '600',
  },
  thumbEmptyText: {
    ...type.small,
    fontSize: 12,
    lineHeight: 15,
    color: colors.ink2,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: 4,
    marginLeft: 12,
  },
  bodyLight: {
    gap: 4,
    marginLeft: 14,
  },
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 4,
  },
  title: {
    ...type.cardTitle,
    fontSize: 15.5,
    lineHeight: 21,
    marginTop: 1,
  },
  /** C안 — 16.5 / 600 / -.022em / 1.32 */
  titleLight: {
    fontSize: 16.5,
    lineHeight: 22,
    fontWeight: '600',
    letterSpacing: -0.36,
    marginTop: 1,
  },
  pay: {
    ...type.cardTitle,
    fontSize: 15.5,
    lineHeight: 21,
    color: colors.limeInk,
  },
  /** C안 — 금액 17.5 / 700 / -.022em / tabular / 잉크 #2B343C */
  payLight: {
    fontSize: 17.5,
    lineHeight: 22,
    fontWeight: '700',
    letterSpacing: -0.385,
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  },
  metaText: {
    ...type.sub,
    fontSize: 11.5,
    lineHeight: 16,
    color: colors.ink2,
    fontWeight: '600',
    letterSpacing: -0.1,
    marginTop: 1,
  },
  /** 오른쪽 칼럼 — 위 시간, 아래 찜. 폭은 내용에 맞춰 늘어나되 최소 46 */
  side: {
    minWidth: 46,
    alignSelf: 'stretch',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginLeft: 4,
    paddingVertical: 2,
  },
  /** C안 — 라이트는 시간이 없으니 찜 하트만 가운데 */
  sideLight: {
    minWidth: 36,
    justifyContent: 'center',
    paddingVertical: 0,
    marginLeft: 2,
  },
  time: {
    ...type.small,
    color: colors.ink4,
    fontSize: 10.5,
    lineHeight: 14,
    marginTop: 2,
    flexShrink: 0,
  },
  heart: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    /** 아이콘 오른쪽 끝을 시간 글자 오른쪽 끝과 맞춘다 */
    marginRight: -6,
  },
  });
};
