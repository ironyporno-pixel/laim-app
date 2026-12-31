import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';

import { AppImage } from './AppImage';
import { Avatar } from './Avatar';
import { ProcessBadge } from './Badges';
import { PressableScale } from './PressableScale';
import { formatNumber } from '@/domain/format';
import { COMMUNITY_KIND_LABEL } from '@/domain/community';
import type { CommunityPost } from '@/domain/types';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

/** 홈·커뮤니티에서 함께 쓰는 게시글 카드 */
export function ago(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const m = Math.floor(diff / 60000);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}시간 전`;
  return `${Math.floor(h / 24)}일 전`;
}

export function CommunityCard({
  post: p,
  mePhoto,
  showKind,
  onToggleLike,
  favorite,
  onToggleFavorite,
  onMore,
  onPress,
  onPressAuthor,
}: {
  post: CommunityPost;
  mePhoto: string | null;
  /** '전체·인기' 모아보기 피드처럼 카테고리를 섞어 보여 줄 때 — 메타 줄 앞에 카테고리 이름 */
  showKind?: boolean;
  onToggleLike: () => void;
  /** 찜 상태 — onToggleFavorite 를 넘길 때만 찜(북마크) 버튼이 보인다 */
  favorite?: boolean;
  /** 찜(북마크) 토글 — 좋아요와 별개 */
  onToggleFavorite?: () => void;
  /** ⋯ 버튼 — 신고 · 차단 시트 열기 */
  onMore?: () => void;
  /** 카드를 누르면 글 상세 화면 열기 */
  onPress?: () => void;
  /** 작성자 아바타·이름을 누르면 공개 프로필 열기 (익명 글은 넘기지 않는다 — onPress 로 글 상세) */
  onPressAuthor?: () => void;
}) {
  const meta =
    p.kind === 'market'
      ? [p.process, p.marketCategory ?? '기타'].filter(Boolean).join(' · ')
      : p.kind === 'promo'
        ? [p.sponsor, p.process].filter(Boolean).join(' · ')
        : p.process ?? '';

  return (
    <View style={[styles.card, p.kind === 'promo' && styles.promoCard, p.closed && styles.cardClosed]}>
      {/* 상단 1px 라임 림 글로우 — 다크 에메랄드 유리 카드 (2026-12-28 6탭 디자인 패키지) */}
      <LinearGradient
        colors={['rgba(200,255,62,0)', 'rgba(200,255,62,0.42)', 'rgba(200,255,62,0)']}
        locations={[0, 0.5, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.rim}
        pointerEvents="none"
      />
      <View style={styles.head}>
        {/* 작성자 아바타·이름 — 공개 프로필(onPressAuthor)로. 익명 글이면 onPress 가 undefined 라 글 상세로 */}
        <PressableScale
          onPress={onPressAuthor ?? onPress}
          haptic="selection"
          accessibilityRole="button"
          accessibilityLabel={onPressAuthor ? `${p.author} 프로필 보기` : `${p.title} 상세 보기`}>
          <Avatar initial={p.initial} size={38} uri={p.mine ? mePhoto : null} />
        </PressableScale>
        <View style={styles.headBody}>
          <PressableScale
            onPress={onPressAuthor ?? onPress}
            haptic="selection"
            accessibilityRole="button"
            accessibilityLabel={onPressAuthor ? `${p.author} 프로필 보기` : `${p.title} 상세 보기`}>
            <View style={styles.authorRow}>
              <Text style={styles.author} numberOfLines={1}>
                {p.author}
              </Text>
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
              {onPressAuthor ? <Ionicons name="chevron-forward" size={14} color={colors.ink4} /> : null}
            </View>
          </PressableScale>
          <PressableScale
            onPress={onPress}
            haptic="selection"
            accessibilityRole="button"
            accessibilityLabel={`${p.title} 상세 보기`}>
            <Text style={styles.meta} numberOfLines={1}>
              {showKind ? `${COMMUNITY_KIND_LABEL[p.kind]} · ` : ''}
              {meta ? `${meta} · ` : ''}
              {ago(p.createdAt)}
            </Text>
          </PressableScale>
        </View>
        {p.kind === 'market' && p.marketCategory ? (
          <View style={styles.marketTag}>
            <Text style={styles.marketTagText}>{p.marketCategory}</Text>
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
        {onMore && !p.mine ? (
          <PressableScale
            onPress={onMore}
            hitSlop={10}
            style={styles.moreBtn}
            accessibilityRole="button"
            accessibilityLabel="신고 또는 차단">
            <Ionicons name="ellipsis-horizontal" size={19} color={colors.ink4} />
          </PressableScale>
        ) : null}
      </View>

      <PressableScale
        onPress={onPress}
        haptic="selection"
        style={styles.tapBody}
        accessibilityRole="button"
        accessibilityLabel={`${p.title} 상세 보기`}>
        {p.kind !== 'market' && p.process ? (
          <View style={styles.badgeRow}>
            <ProcessBadge process={p.process} />
          </View>
        ) : null}

        <Text style={styles.postTitle}>{p.title}</Text>
        <Text style={styles.postBody}>{p.body}</Text>
        {p.photos && p.photos.length ? (
          <View style={styles.postPhotos}>
            <AppImage
              source={{ uri: p.photos[0], thumb: p.photoThumbs?.[0] }}
              tier="thumb"
              style={styles.postPhotoMain}
              transition={120}
            />
            {p.photos.length > 1 ? (
              <View style={styles.postPhotoRow}>
                {p.photos.slice(1).map((uri, i) => (
                  <AppImage
                    key={`${i}-${uri.slice(-12)}`}
                    source={{ uri, thumb: p.photoThumbs?.[i + 1] }}
                    tier="thumb"
                    style={styles.postPhoto}
                    transition={120}
                  />
                ))}
              </View>
            ) : null}
          </View>
        ) : null}

        {p.kind === 'market' && p.price != null ? (
          <Text style={styles.price}>{p.price === 0 ? '무료 나눔' : `${formatNumber(p.price)}원`}</Text>
        ) : null}
      </PressableScale>

      <View style={styles.actions}>
        <PressableScale
          onPress={onToggleLike}
          haptic="selection"
          hitSlop={8}
          style={styles.action}
          accessibilityRole="button"
          accessibilityLabel="좋아요">
          <Ionicons name={p.liked ? 'heart' : 'heart-outline'} size={18} color={p.liked ? colors.limeInk : colors.ink4} />
          <Text style={[styles.actionText, p.liked && { color: colors.limeInk }]}>{p.likes}</Text>
        </PressableScale>
        <PressableScale
          onPress={onPress}
          haptic="selection"
          hitSlop={8}
          style={styles.action}
          accessibilityRole="button"
          accessibilityLabel="댓글 보기">
          <Ionicons name="chatbubble-outline" size={17} color={colors.ink4} />
          <Text style={styles.actionText}>{p.comments}</Text>
        </PressableScale>
        {onToggleFavorite ? (
          <PressableScale
            onPress={onToggleFavorite}
            haptic="selection"
            hitSlop={8}
            style={styles.action}
            accessibilityRole="button"
            accessibilityLabel={favorite ? '찜 해제' : '찜하기'}
            accessibilityState={{ selected: !!favorite }}>
            <Ionicons name={favorite ? 'bookmark' : 'bookmark-outline'} size={17} color={favorite ? colors.limeInk : colors.ink4} />
            <Text style={[styles.actionText, favorite && { color: colors.limeInk }]}>{favorite ? '찜함' : '찜'}</Text>
          </PressableScale>
        ) : null}
      </View>
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  card: {
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 8,
    overflow: 'hidden',
  },
  rim: {
    position: 'absolute',
    top: 0,
    left: 18,
    right: 18,
    height: 1.5,
  },
  promoCard: { borderColor: colors.cardAccent, backgroundColor: colors.surface2 },
  cardClosed: { opacity: 0.55 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headBody: { flex: 1, minWidth: 0 },
  tapBody: { gap: 8 },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  author: { ...type.cardTitle, fontSize: 16, flexShrink: 1 },
  meta: { ...type.small, color: colors.ink3, marginTop: 2 },
  moreBtn: { marginLeft: 'auto', padding: 4 },
  mineTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.cardAccent,
  },
  mineTagText: { fontSize: 10.5, lineHeight: 14, fontWeight: '700', color: colors.limeInk },
  closedTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: colors.surface3,
    borderWidth: 1,
    borderColor: colors.cardBorder2,
  },
  closedTagText: { fontSize: 10.5, lineHeight: 14, fontWeight: '800', color: colors.ink2 },
  anonTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.cardAccent,
  },
  anonTagText: { fontSize: 10.5, lineHeight: 14, fontWeight: '800', color: colors.limeInk },
  factTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(242,227,166,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(242,227,166,0.45)',
  },
  factTagText: { ...type.small, color: colors.gold, fontWeight: '700' },
  marketTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.surface3,
    borderWidth: 1,
    borderColor: colors.cardBorder2,
  },
  marketTagText: { ...type.small, color: colors.ink2, fontWeight: '700' },
  promoTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.cardAccent,
  },
  promoTagText: { ...type.small, color: colors.limeInk, fontWeight: '700' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  price: { ...type.cardTitle, fontSize: 17, color: colors.limeInk, fontWeight: '700' },
  postTitle: { ...type.body, color: colors.ink, fontWeight: '700' },
  postBody: { ...type.sub, color: colors.ink2, lineHeight: 20 },
  actions: { flexDirection: 'row', gap: 16, marginTop: 2 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  actionText: { ...type.small, color: colors.ink4 },
  postPhotos: { gap: 6, marginTop: 8 },
  postPhotoMain: { width: '100%', aspectRatio: 16 / 10, borderRadius: radius.md, backgroundColor: colors.surface3 },
  postPhotoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  postPhoto: { width: 92, height: 92, borderRadius: radius.md, backgroundColor: colors.surface3 },
}));
