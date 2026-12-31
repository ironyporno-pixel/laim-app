import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { AppImage } from './AppImage';
import { PressableScale } from './PressableScale';
import { ago } from './CommunityCard';
import { formatNumber } from '@/domain/format';
import { COMMUNITY_KIND_LABEL, communityListExcerpt, communityListMeta } from '@/domain/community';
import type { CommunityPost } from '@/domain/types';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

/**
 * 커뮤니티 피드의 컴팩트 목록 행 (2026-12-31 대표님 지시)
 * · 목록에서는 사진을 크게 펼치지 않고 **작은 썸네일(64×64)** 만 둔다 — 사진 없는 글은 글만
 * · 제목(최대 2줄) + 한 줄 요약 + 메타(카테고리·공정·작성자·시간·좋아요·댓글)
 * · 누르면 새 화면으로 넘어가지 않고 글 상세 **시트**가 피드 위로 올라온다 (onPress → PostDetailSheet)
 */
export function CommunityFeedRow({
  post: p,
  showKind,
  onPress,
  onToggleLike,
  onMore,
  onPressAuthor,
}: {
  post: CommunityPost;
  /** '전체·인기' 모아보기 피드처럼 카테고리를 섞어 보여 줄 때 — 메타 줄 앞에 카테고리 이름 */
  showKind?: boolean;
  /** 행을 누르면 글 상세 시트 열기 */
  onPress: () => void;
  onToggleLike: () => void;
  /** ⋯ 버튼 — 신고 · 차단 시트 열기 */
  onMore?: () => void;
  /** 작성자 이름을 누르면 공개 프로필 열기 (익명 글은 넘기지 않는다 — 행 누름으로 시트가 열린다) */
  onPressAuthor?: () => void;
}) {
  const meta = communityListMeta(p);
  const excerpt = communityListExcerpt(p.body);
  const thumb = p.photos && p.photos.length ? p.photos[0] : null;
  const morePhotos = p.photos && p.photos.length > 1 ? p.photos.length - 1 : 0;
  const topMeta = [showKind ? COMMUNITY_KIND_LABEL[p.kind] : '', meta].filter(Boolean).join(' · ');

  return (
    <PressableScale
      onPress={onPress}
      haptic="selection"
      style={styles.press}
      accessibilityRole="button"
      accessibilityLabel={`${p.title} 글 열기`}>
      <View style={[styles.row, p.kind === 'promo' && styles.promoRow, p.closed && styles.rowClosed]}>
        <View style={styles.main}>
          {topMeta ? (
            <Text style={styles.topMeta} numberOfLines={1}>
              {topMeta}
            </Text>
          ) : null}
          <Text style={styles.title} numberOfLines={2} lineBreakStrategyIOS="hangul-word">
            {p.title}
          </Text>
          {excerpt ? (
            <Text style={styles.body} numberOfLines={2} lineBreakStrategyIOS="hangul-word">
              {excerpt}
            </Text>
          ) : null}

          <View style={styles.metaRow}>
            <PressableScale
              onPress={onPressAuthor}
              disabled={!onPressAuthor}
              haptic="selection"
              hitSlop={6}
              accessibilityRole={onPressAuthor ? 'button' : undefined}
              accessibilityLabel={onPressAuthor ? `${p.author} 프로필 보기` : undefined}>
              <Text style={styles.author} numberOfLines={1}>
                {p.author}
              </Text>
            </PressableScale>
            {p.anon ? (
              <View style={styles.anonTag}>
                <Text style={styles.anonTagText}>익명</Text>
              </View>
            ) : null}
            {p.mine ? (
              <View style={styles.mineTag}>
                <Text style={styles.mineTagText}>내 글</Text>
              </View>
            ) : null}
            {p.kind === 'market' && p.closed ? (
              <View style={styles.closedTag}>
                <Text style={styles.closedTagText}>거래완료</Text>
              </View>
            ) : null}
            {p.kind === 'warn' ? (
              <View style={styles.factTag}>
                <Text style={styles.factTagText}>팩트체크 중</Text>
              </View>
            ) : null}
            {p.kind === 'promo' ? (
              <View style={styles.promoTag}>
                <Text style={styles.promoTagText}>홍보</Text>
              </View>
            ) : null}
            <Text style={styles.time} numberOfLines={1}>
              {ago(p.createdAt)}
            </Text>
            <View style={styles.flexSpacer} />
            {p.kind === 'market' && p.price != null ? (
              <Text style={styles.price} numberOfLines={1}>
                {p.price === 0 ? '무료 나눔' : `${formatNumber(p.price)}원`}
              </Text>
            ) : null}
            <PressableScale
              onPress={onToggleLike}
              haptic="selection"
              hitSlop={8}
              style={styles.countBtn}
              accessibilityRole="button"
              accessibilityLabel={p.liked ? '좋아요 취소' : '좋아요'}
              accessibilityState={{ selected: !!p.liked }}>
              <Ionicons name={p.liked ? 'heart' : 'heart-outline'} size={15} color={p.liked ? colors.limeInk : colors.ink4} />
              <Text style={[styles.countText, p.liked && { color: colors.limeInk }]}>{p.likes}</Text>
            </PressableScale>
            <View style={styles.countBtn} accessibilityLabel={`댓글 ${p.comments}개`}>
              <Ionicons name="chatbubble-outline" size={14} color={colors.ink4} />
              <Text style={styles.countText}>{p.comments}</Text>
            </View>
            {onMore && !p.mine ? (
              <PressableScale
                onPress={onMore}
                hitSlop={8}
                style={styles.moreBtn}
                accessibilityRole="button"
                accessibilityLabel="신고 또는 차단">
                <Ionicons name="ellipsis-horizontal" size={17} color={colors.ink4} />
              </PressableScale>
            ) : null}
          </View>
        </View>

        {thumb ? (
          <View style={styles.thumbWrap}>
            <AppImage source={{ uri: thumb, thumb: p.photoThumbs?.[0] }} tier="thumb" style={styles.thumb} transition={120} />
            {morePhotos > 0 ? (
              <View style={styles.thumbMore}>
                <Text style={styles.thumbMoreText}>+{morePhotos}</Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
    </PressableScale>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    press: { borderRadius: radius.lg },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      padding: 12,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      overflow: 'hidden',
    },
    promoRow: { borderColor: colors.cardAccent, backgroundColor: colors.surface2 },
    /** 거래완료 글은 안쪽만 흐리게 — 바깥 PressableScale 의 누림 opacity 와 겹치지 않게 */
    rowClosed: { opacity: 0.55 },
    main: { flex: 1, minWidth: 0, gap: 3 },
    topMeta: { ...type.small, color: colors.ink3, fontSize: 12.5, lineHeight: 17 },
    title: { ...type.body, color: colors.ink, fontWeight: '700', fontSize: 16.5, lineHeight: 22 },
    body: { ...type.sub, color: colors.ink2, fontSize: 14, lineHeight: 20 },
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
    flexSpacer: { flex: 1 },
    author: { ...type.small, color: colors.ink2, fontSize: 12.5, fontWeight: '700' },
    time: { ...type.small, color: colors.ink4, fontSize: 12 },
    countBtn: { flexDirection: 'row', alignItems: 'center', gap: 3 },
    countText: { ...type.small, color: colors.ink4, fontSize: 12, fontWeight: '600' },
    moreBtn: { marginLeft: 2, padding: 2 },
    price: { ...type.small, color: colors.limeInk, fontSize: 13, fontWeight: '800' },
    anonTag: {
      paddingHorizontal: 5,
      paddingVertical: 1,
      borderRadius: 5,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.cardAccent,
    },
    anonTagText: { fontSize: 10, lineHeight: 13, fontWeight: '800', color: colors.limeInk },
    mineTag: {
      paddingHorizontal: 5,
      paddingVertical: 1,
      borderRadius: 5,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.cardAccent,
    },
    mineTagText: { fontSize: 10, lineHeight: 13, fontWeight: '700', color: colors.limeInk },
    closedTag: {
      paddingHorizontal: 5,
      paddingVertical: 1,
      borderRadius: 5,
      backgroundColor: colors.surface3,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    closedTagText: { fontSize: 10, lineHeight: 13, fontWeight: '800', color: colors.ink2 },
    factTag: {
      paddingHorizontal: 5,
      paddingVertical: 1,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(242,227,166,0.14)',
      borderWidth: 1,
      borderColor: 'rgba(242,227,166,0.45)',
    },
    factTagText: { fontSize: 10, lineHeight: 13, fontWeight: '700', color: colors.gold },
    promoTag: {
      paddingHorizontal: 5,
      paddingVertical: 1,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.cardAccent,
    },
    promoTagText: { fontSize: 10, lineHeight: 13, fontWeight: '700', color: colors.limeInk },
    /** 작은 썸네일 — 목록에서는 64×64 정사각만 (사진 없는 글은 아예 표시하지 않는다) */
    thumbWrap: { width: 64, height: 64 },
    thumb: { width: 64, height: 64, borderRadius: radius.md, backgroundColor: colors.surface3 },
    thumbMore: {
      position: 'absolute',
      right: 3,
      bottom: 3,
      paddingHorizontal: 5,
      paddingVertical: 1,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(0,0,0,0.62)',
    },
    thumbMoreText: { fontSize: 10, lineHeight: 13, fontWeight: '800', color: '#FFFFFF' },
  }),
);
