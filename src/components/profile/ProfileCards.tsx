import React, { useCallback, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { LayoutChangeEvent, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ago } from '@/components/CommunityCard';
import { PressableScale } from '@/components/PressableScale';
import { COMMUNITY_KIND_LABEL } from '@/domain/community';
import { formatPay } from '@/domain/format';
import {
  portfolioCaption,
  reactionChips,
  selfProjectTiles,
  type SelfProjectTile,
} from '@/domain/profileVariant';
import type {
  PublicPortfolioItem,
  PublicProfileReview,
  ReviewTagCount,
  SelfProjectSummary,
} from '@/domain/publicProfile';
import type { CommunityPost, Job, SeekerPost } from '@/domain/types';
import { GLASS } from '@/theme/spatial';

/**
 * 개인 프로필 페이지 v2 — 다크 에메랄드 유리 카드 섹션들 (2026-12-31 · 시안 3종)
 *
 *  · 이 화면은 사진(커버) 위에 얹히는 어두운 판이라 스킨과 무관하게 GLASS 팔레트 하나만 쓴다
 *    (홈 첫 화면의 공간 캔버스와 같은 톤).
 *  · 카드 = 반투명 유리(rgba(10,18,13,0.60)) + 1px 라임 림 글로우 + 윗변 라임 헤어라인
 *  · 모든 카드는 같은 뼈대(제목 · 오른쪽 액션 · 본문)를 쓴다.
 */

/* ───────────── 카드 뼈대 ───────────── */

function CardChrome() {
  return (
    <>
      <LinearGradient
        colors={GLASS.sheen}
        locations={[0, 0.42, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.7, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <LinearGradient
        colors={[...GLASS.rim]}
        locations={[0, 0.5, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.rim}
        pointerEvents="none"
      />
    </>
  );
}

function CardHead({
  title,
  actionLabel,
  onAction,
  right,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  right?: React.ReactNode;
}) {
  return (
    <View style={styles.head}>
      <Text style={styles.headTitle} numberOfLines={1} lineBreakStrategyIOS="hangul-word">
        {title}
      </Text>
      {right ??
        (actionLabel && onAction ? (
          <PressableScale
            onPress={onAction}
            haptic="selection"
            style={styles.headAction}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}>
            <Text style={styles.headActionText}>{actionLabel}</Text>
            <Ionicons name="chevron-forward" size={16} color={GLASS.lime} style={{ marginLeft: 1 }} />
          </PressableScale>
        ) : null)}
    </View>
  );
}

function EmptyBlock({ icon, text }: { icon: React.ComponentProps<typeof Ionicons>['name']; text: string }) {
  return (
    <View style={styles.empty}>
      <Ionicons name={icon} size={26} color={GLASS.text4} />
      <Text style={styles.emptyText}>{text}</Text>
    </View>
  );
}

/** 격자 칸 폭 — 카드 안쪽 실제 폭을 재서 (폭 - 간격) / 열 수 로 나눈다 */
function useGridWidth(cols: number, gap = 8) {
  const [boxW, setBoxW] = useState(0);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    setBoxW((prev) => (prev === w ? prev : w));
  }, []);
  const itemW = boxW > 0 ? Math.floor((boxW - gap * (cols - 1)) / cols) : Math.floor((358 - gap * (cols - 1)) / cols);
  return { onLayout, itemW };
}

/* ───────────── 포트폴리오 · 시공 사례 · 결과 사진 ───────────── */

export function PortfolioCard({
  items,
  total,
  title,
  unit,
  columns,
  captionMode,
  emptyText,
  emptyIcon,
  mine,
  onOpenAll,
  onOpenItem,
  onAdd,
}: {
  items: PublicPortfolioItem[];
  total: number;
  title: string;
  unit: string;
  columns: number;
  /** 업체 시공 사례 — 사진 아래 한 줄 캡션을 보여 준다 */
  captionMode: boolean;
  emptyText: string;
  emptyIcon: React.ComponentProps<typeof Ionicons>['name'];
  mine: boolean;
  onOpenAll: () => void;
  onOpenItem: (index: number) => void;
  onAdd?: () => void;
}) {
  const { onLayout, itemW } = useGridWidth(columns);
  const shown = items.slice(0, columns * 3);
  const rows: PublicPortfolioItem[][] = [];
  for (let i = 0; i < shown.length; i += columns) rows.push(shown.slice(i, i + columns));

  return (
    <View style={styles.card}>
      <CardChrome />
      <CardHead
        title={title}
        actionLabel={total > 0 ? `전체 ${total}${unit}` : undefined}
        onAction={total > 0 ? onOpenAll : undefined}
      />
      {shown.length === 0 ? (
        <View>
          <EmptyBlock icon={emptyIcon} text={emptyText} />
          {mine && onAdd ? (
            <PressableScale
              onPress={onAdd}
              haptic="selection"
              style={styles.emptyAdd}
              accessibilityRole="button"
              accessibilityLabel="사진 추가">
              <Ionicons name="add" size={17} color={GLASS.lime} />
              <Text style={styles.emptyAddText}>사진 추가</Text>
            </PressableScale>
          ) : null}
        </View>
      ) : (
        <View onLayout={onLayout}>
          {rows.map((row, ri) => (
            <View key={ri} style={[styles.gridRow, ri > 0 && { marginTop: 8 }]}>
              {row.map((it) => {
                const i = shown.indexOf(it);
                const cap = portfolioCaption(it);
                return (
                  <PressableScale
                    key={it.id}
                    onPress={() => onOpenItem(i)}
                    haptic="selection"
                    pressedScale={0.97}
                    style={[styles.cell, { width: itemW }]}
                    accessibilityRole="button"
                    accessibilityLabel={cap ? `${title} 사진 — ${cap}` : `${title} 사진 ${i + 1}`}>
                    <Image
                      source={{ uri: it.imageUrl }}
                      style={[styles.cellImg, { width: itemW, height: itemW }]}
                      contentFit="cover"
                      transition={120}
                    />
                    {captionMode && cap ? (
                      <Text style={styles.cellCaption} numberOfLines={1}>
                        {cap}
                      </Text>
                    ) : null}
                  </PressableScale>
                );
              })}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

/* ───────────── 받은 평판 (별점 · 태그 집계 · 후기) ───────────── */

function ReviewRow({ review }: { review: PublicProfileReview }) {
  return (
    <View style={styles.reviewRow}>
      <View style={styles.reviewHead}>
        <View style={styles.reviewAvatar}>
          <Text style={styles.reviewAvatarText}>{review.peerInitial || review.peerName.charAt(0)}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.reviewName} numberOfLines={1}>
            {review.peerName}
          </Text>
          <Text style={styles.reviewSub} numberOfLines={1}>
            {review.jobTitle} · {review.time}
          </Text>
        </View>
        <View style={styles.deltaChip}>
          <Text style={styles.deltaText}>{`+${review.delta.toFixed(1)}°`}</Text>
        </View>
      </View>
      {review.tags.length ? (
        <View style={styles.tagRow}>
          {review.tags.map((t, k) => (
            <View key={`${review.id}-${k}`} style={styles.tag}>
              <Text style={styles.tagText}>{t}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {review.note ? (
        <Text style={styles.reviewNote} lineBreakStrategyIOS="hangul-word">
          {review.note}
        </Text>
      ) : null}
    </View>
  );
}

function RatingBadge({ rating }: { rating: number | null }) {
  if (rating === null) return null;
  return (
    <View style={styles.ratingRow}>
      <Text style={styles.ratingValue}>{rating.toFixed(1)}</Text>
      <Ionicons name="star" size={16} color={GLASS.lime} />
    </View>
  );
}

export function ReputationCard({
  rating,
  tagCounts,
  reviews,
  trustLine,
}: {
  rating: number | null;
  tagCounts: ReviewTagCount[];
  reviews: PublicProfileReview[];
  trustLine: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? reviews : reviews.slice(0, 2);
  return (
    <View style={styles.card}>
      <CardChrome />
      <CardHead title="받은 평판" right={<RatingBadge rating={rating} />} />
      {tagCounts.length ? (
        <View style={styles.repChipWrap}>
          {tagCounts.map((t) => (
            <View key={t.tag} style={styles.repChip}>
              <Text style={styles.repChipText} numberOfLines={1}>
                {t.tag}
              </Text>
              <Text style={styles.repChipCount}>{t.count}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {reviews.length === 0 ? (
        <EmptyBlock icon="chatbubble-ellipses-outline" text="아직 받은 평판이 없어요" />
      ) : (
        <>
          <View style={styles.reviewList}>
            {shown.map((r, i) => (
              <View key={r.id} style={i > 0 ? styles.reviewDivider : undefined}>
                <ReviewRow review={r} />
              </View>
            ))}
          </View>
          {reviews.length > 2 ? (
            <PressableScale
              onPress={() => setExpanded((v) => !v)}
              haptic="selection"
              style={styles.moreBtn}
              accessibilityRole="button"
              accessibilityLabel={expanded ? '후기 접기' : '후기 더 보기'}>
              <Text style={styles.moreBtnText}>{expanded ? '접기' : `후기 더 보기 (${reviews.length})`}</Text>
              <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={15} color={GLASS.text3} />
            </PressableScale>
          ) : null}
        </>
      )}
      <Text style={styles.trustLine} numberOfLines={2}>
        {trustLine}
      </Text>
    </View>
  );
}

/* ───────────── 받은 반응 (셀프 소비자 — 별점 · 태그 · 한 줄 반응) ───────────── */

export function ReactionsCard({
  rating,
  tagCounts,
  reviews,
}: {
  rating: number | null;
  tagCounts: ReviewTagCount[];
  reviews: PublicProfileReview[];
}) {
  const [expanded, setExpanded] = useState(false);
  const withNote = useMemo(() => reviews.filter((r) => (r.note ?? '').trim().length > 0), [reviews]);
  const shown = expanded ? withNote : withNote.slice(0, 3);
  const hasAny = tagCounts.length > 0 || withNote.length > 0;
  return (
    <View style={styles.card}>
      <CardChrome />
      <CardHead title="받은 반응" right={<RatingBadge rating={rating} />} />
      {tagCounts.length ? (
        <View style={styles.repChipWrap}>
          {tagCounts.map((t) => (
            <View key={t.tag} style={styles.repChip}>
              <Text style={styles.repChipText} numberOfLines={1}>
                {t.tag}
              </Text>
              <Text style={styles.repChipCount}>{t.count}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {!hasAny ? (
        <EmptyBlock icon="heart-outline" text="아직 받은 반응이 없어요" />
      ) : withNote.length ? (
        <>
          <View style={styles.noteList}>
            {shown.map((r, i) => (
              <View key={r.id} style={[styles.noteRow, i > 0 && styles.noteDivider]}>
                <View style={styles.noteAvatar}>
                  <Text style={styles.reviewAvatarText}>{r.peerInitial || r.peerName.charAt(0)}</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.noteText} lineBreakStrategyIOS="hangul-word">
                    {r.note}
                  </Text>
                  <Text style={styles.reviewSub} numberOfLines={1}>
                    {r.peerName} · {r.jobTitle}
                  </Text>
                </View>
              </View>
            ))}
          </View>
          {withNote.length > 3 ? (
            <PressableScale
              onPress={() => setExpanded((v) => !v)}
              haptic="selection"
              style={styles.moreBtn}
              accessibilityRole="button"
              accessibilityLabel={expanded ? '반응 접기' : '반응 더 보기'}>
              <Text style={styles.moreBtnText}>{expanded ? '접기' : `반응 더 보기 (${withNote.length})`}</Text>
              <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={15} color={GLASS.text3} />
            </PressableScale>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

/* ───────────── 시공 분야 ───────────── */

export function SpecialtiesCard({
  chips,
  mine,
  onEdit,
}: {
  chips: string[];
  mine: boolean;
  onEdit?: () => void;
}) {
  return (
    <View style={styles.card}>
      <CardChrome />
      <CardHead
        title="시공 분야"
        actionLabel={mine ? '편집' : undefined}
        onAction={mine ? onEdit : undefined}
      />
      {chips.length ? (
        <View style={styles.specWrap}>
          {chips.map((c) => (
            <View key={c} style={styles.specChip}>
              <Text style={styles.specChipText}>{c}</Text>
            </View>
          ))}
        </View>
      ) : (
        <EmptyBlock icon="construct-outline" text="아직 시공 분야를 등록하지 않았어요" />
      )}
    </View>
  );
}

/* ───────────── 공사 기록 (셀프 소비자 2×2 타일) ───────────── */

export function SelfProjectCard({
  selfProject,
  mine,
  onEdit,
}: {
  selfProject: Partial<SelfProjectSummary>;
  mine: boolean;
  onEdit?: () => void;
}) {
  const tiles: SelfProjectTile[] = selfProjectTiles(selfProject);
  const any = tiles.some((t) => !t.empty);
  return (
    <View style={styles.card}>
      <CardChrome />
      <CardHead title="공사 기록" actionLabel={mine ? '기록 편집' : undefined} onAction={mine ? onEdit : undefined} />
      {!any && !mine ? (
        <EmptyBlock icon="clipboard-outline" text="아직 공사 기록이 없어요" />
      ) : (
        <View style={styles.tileGrid}>
          {tiles.map((t) => (
            <View key={t.key} style={styles.tile}>
              <Text style={styles.tileLabel}>{t.label}</Text>
              <Text style={[styles.tileValue, t.empty && styles.tileValueEmpty]} numberOfLines={1}>
                {t.value}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

/* ───────────── 결과 사진 (가로 스와이프 갤러리 + 반응 칩) ───────────── */

export function ResultsCard({
  items,
  total,
  reactions,
  mine,
  onOpenAll,
  onOpenItem,
  onAdd,
}: {
  items: PublicPortfolioItem[];
  total: number;
  reactions: { helpful: number; scrap: number };
  mine: boolean;
  onOpenAll: () => void;
  onOpenItem: (index: number) => void;
  onAdd?: () => void;
}) {
  const chips = reactionChips(reactions);
  return (
    <View style={styles.card}>
      <CardChrome />
      <CardHead
        title="결과 사진"
        actionLabel={total > 0 ? `전체 ${total}장` : undefined}
        onAction={total > 0 ? onOpenAll : undefined}
      />
      {items.length === 0 ? (
        <View>
          <EmptyBlock icon="images-outline" text="아직 결과 사진이 없어요" />
          {mine && onAdd ? (
            <PressableScale
              onPress={onAdd}
              haptic="selection"
              style={styles.emptyAdd}
              accessibilityRole="button"
              accessibilityLabel="결과 사진 추가">
              <Ionicons name="add" size={17} color={GLASS.lime} />
              <Text style={styles.emptyAddText}>사진 추가</Text>
            </PressableScale>
          ) : null}
        </View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.gallery}
          style={{ marginHorizontal: -16 }}>
          {items.map((it, i) => (
            <PressableScale
              key={it.id}
              onPress={() => onOpenItem(i)}
              haptic="selection"
              pressedScale={0.97}
              style={styles.galleryItem}
              accessibilityRole="button"
              accessibilityLabel={`결과 사진 ${i + 1}`}>
              <Image source={{ uri: it.imageUrl }} style={styles.galleryImg} contentFit="cover" transition={120} />
            </PressableScale>
          ))}
        </ScrollView>
      )}
      <View style={styles.reactionRow}>
        {chips.map((c) => (
          <View key={c.label} style={styles.reactionChip}>
            <Ionicons name={c.icon} size={16} color={GLASS.text2} />
            <Text style={styles.reactionLabel}>{c.label}</Text>
            <Text style={styles.reactionCount}>{c.count}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/* ───────────── 소개 · 보유 장비 ───────────── */

export function AboutCard({ bio, equipment }: { bio: string; equipment: string }) {
  return (
    <View style={styles.card}>
      <CardChrome />
      <CardHead title="소개" />
      {bio ? (
        <Text style={styles.bioText} lineBreakStrategyIOS="hangul-word">
          {bio}
        </Text>
      ) : null}
      {equipment ? (
        <View style={bio ? styles.equipBlock : undefined}>
          <Text style={styles.equipLabel}>보유 장비</Text>
          <Text style={styles.bioText} lineBreakStrategyIOS="hangul-word">
            {equipment}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/* ───────────── 사업자 정보 (업체) ───────────── */

export function BizInfoCard({
  name,
  accountType,
  role,
  dong,
  verifiedBiz,
  verifiedPhone,
  completedJobs,
  responseRate,
}: {
  name: string;
  accountType: string;
  role: string;
  dong: string;
  verifiedBiz: boolean;
  verifiedPhone: boolean;
  completedJobs: number;
  responseRate: number;
}) {
  const rows: Array<{ label: string; value: string; check?: boolean }> = [
    { label: '상호', value: name },
    { label: '회원 유형', value: accountType },
    ...(role && role !== accountType ? [{ label: '역할', value: role }] : []),
    { label: '활동 지역', value: dong || '—' },
    { label: '사업자 인증', value: verifiedBiz ? '인증 완료' : '미인증', check: verifiedBiz },
    { label: '휴대폰 인증', value: verifiedPhone ? '인증 완료' : '미인증', check: verifiedPhone },
    { label: '완료 시공', value: `${Math.max(0, completedJobs)}건` },
    { label: '응답률', value: `${Math.max(0, Math.round(responseRate))}%` },
  ];
  return (
    <View style={styles.card}>
      <CardChrome />
      <CardHead title="사업자 정보" />
      <View style={styles.bizList}>
        {rows.map((r, i) => (
          <View key={r.label} style={[styles.bizRow, i > 0 && styles.bizDivider]}>
            <Text style={styles.bizLabel}>{r.label}</Text>
            <View style={styles.bizValueRow}>
              {r.check ? <Ionicons name="checkmark-circle" size={15} color={GLASS.lime} /> : null}
              <Text style={styles.bizValue} numberOfLines={1}>
                {r.value}
              </Text>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

/* ───────────── 작업 이력 (공고 · 구직글 · 커뮤니티) ───────────── */

export type HistoryTabKey = 'jobs' | 'seekers' | 'posts';

export function HistoryCard({
  tab,
  onTab,
  jobs,
  seekerPosts,
  posts,
  counts,
  onOpenJob,
  onOpenSeeker,
  onOpenPost,
}: {
  tab: HistoryTabKey;
  onTab: (t: HistoryTabKey) => void;
  jobs: Job[];
  seekerPosts: SeekerPost[];
  posts: CommunityPost[];
  counts: { jobs: number; seekerPosts: number; posts: number };
  onOpenJob: (id: string) => void;
  onOpenSeeker: (id: string) => void;
  onOpenPost: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const totalCount = Math.max(counts.jobs, jobs.length) + Math.max(counts.seekerPosts, seekerPosts.length) + Math.max(counts.posts, posts.length);

  const tabs: Array<{ key: HistoryTabKey; label: string; count: number; icon: React.ComponentProps<typeof Ionicons>['name'] }> = [
    { key: 'jobs', label: '공고', count: Math.max(counts.jobs, jobs.length), icon: 'briefcase-outline' },
    { key: 'seekers', label: '구직글', count: Math.max(counts.seekerPosts, seekerPosts.length), icon: 'document-text-outline' },
    { key: 'posts', label: '커뮤니티', count: Math.max(counts.posts, posts.length), icon: 'chatbubbles-outline' },
  ];
  const activeCount = tabs.find((t) => t.key === tab)?.count ?? 0;
  const limit = expanded ? 20 : 3;

  type Row = { id: string; icon: React.ComponentProps<typeof Ionicons>['name']; title: string; sub: string; open: () => void };
  let rows: Row[] = [];
  if (tab === 'jobs') {
    rows = jobs.map((j) => ({
      id: j.id,
      icon: 'business-outline',
      title: j.title,
      sub: `${j.process} · ${j.dong} · ${formatPay(j.payType, j.payAmount)} · ${j.status}`,
      open: () => onOpenJob(j.id),
    }));
  } else if (tab === 'seekers') {
    rows = seekerPosts.map((p) => ({
      id: p.id,
      icon: 'document-text-outline',
      title: p.title,
      sub: `${p.process} · ${p.role} · ${formatPay(p.payType, p.payAmount)} · ${p.dong}`,
      open: () => onOpenSeeker(p.id),
    }));
  } else {
    rows = posts.map((p) => ({
      id: p.id,
      icon: 'chatbubbles-outline',
      title: p.title,
      sub: `${COMMUNITY_KIND_LABEL[p.kind]} · 좋아요 ${p.likes} · 댓글 ${p.comments} · ${ago(p.createdAt)}`,
      open: () => onOpenPost(p.id),
    }));
  }
  const shown = rows.slice(0, limit);

  return (
    <View style={styles.card}>
      <CardChrome />
      <CardHead
        title="작업 이력"
        actionLabel={totalCount > 0 ? (expanded ? '접기' : '전체 보기') : undefined}
        onAction={totalCount > 0 ? () => setExpanded((v) => !v) : undefined}
      />
      {totalCount === 0 ? (
        <EmptyBlock icon="briefcase-outline" text="아직 올린 공고·구직글·글이 없어요" />
      ) : (
        <>
          <View style={styles.histTabs}>
            {tabs.map((t) => {
              const active = t.key === tab;
              return (
                <PressableScale
                  key={t.key}
                  onPress={() => onTab(t.key)}
                  haptic="selection"
                  style={[styles.histTab, active && styles.histTabOn]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${t.label} ${t.count}`}>
                  <Text style={[styles.histTabText, active && styles.histTabTextOn]} numberOfLines={1}>
                    {`${t.label} ${t.count}`}
                  </Text>
                </PressableScale>
              );
            })}
          </View>
          {shown.length === 0 ? (
            <Text style={styles.histEmpty}>
              {tab === 'jobs' ? '올린 공고가 아직 없어요' : tab === 'seekers' ? '올린 구직글이 아직 없어요' : '쓴 글이 아직 없어요'}
            </Text>
          ) : (
            <View>
              {shown.map((r, i) => (
                <PressableScale
                  key={r.id}
                  onPress={r.open}
                  haptic="selection"
                  style={[styles.histRow, i > 0 && styles.histDivider]}
                  accessibilityRole="button"
                  accessibilityLabel={`${r.title} 보기`}>
                  <Ionicons name={r.icon} size={19} color={GLASS.lime} style={{ marginTop: 1 }} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.histTitle} numberOfLines={1}>
                      {r.title}
                    </Text>
                    <Text style={styles.histSub} numberOfLines={1}>
                      {r.sub}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={17} color={GLASS.text4} />
                </PressableScale>
              ))}
            </View>
          )}
          {activeCount > 3 && rows.length > 3 ? (
            <PressableScale
              onPress={() => setExpanded((v) => !v)}
              haptic="selection"
              style={styles.moreBtn}
              accessibilityRole="button"
              accessibilityLabel={expanded ? '이력 접기' : '이력 더 보기'}>
              <Text style={styles.moreBtnText}>{expanded ? '접기' : `${rows.length - 3}건 더 보기`}</Text>
              <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={15} color={GLASS.text3} />
            </PressableScale>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: GLASS.card,
    borderWidth: 1,
    borderColor: GLASS.border,
    borderRadius: 24,
    padding: 16,
    overflow: 'hidden',
  },
  rim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1.5,
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 28, marginBottom: 12 },
  headTitle: { fontSize: 18, lineHeight: 24, fontWeight: '700', letterSpacing: -0.3, color: GLASS.text, flexShrink: 1 },
  headAction: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4, paddingLeft: 8 },
  headActionText: { fontSize: 13.5, lineHeight: 18, fontWeight: '700', color: GLASS.lime },

  empty: { alignItems: 'center', gap: 8, paddingVertical: 22 },
  emptyText: { fontSize: 13.5, lineHeight: 19, color: GLASS.text3, textAlign: 'center' },
  emptyAdd: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    height: 38,
    borderRadius: 999,
    backgroundColor: GLASS.limeDim,
    borderWidth: 1,
    borderColor: GLASS.borderActive,
  },
  emptyAddText: { fontSize: 13.5, lineHeight: 18, fontWeight: '700', color: GLASS.lime },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  gridRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  cell: { borderRadius: 14 },
  cellImg: { borderRadius: 14, backgroundColor: GLASS.inset },
  cellCaption: { fontSize: 12.5, lineHeight: 17, fontWeight: '500', color: GLASS.text2, marginTop: 6 },

  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  ratingValue: { fontSize: 22, lineHeight: 27, fontWeight: '800', color: GLASS.lime, letterSpacing: -0.4 },

  repChipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  repChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 999,
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  repChipText: { fontSize: 13.5, lineHeight: 18, fontWeight: '600', color: GLASS.text2 },
  repChipCount: { fontSize: 13.5, lineHeight: 18, fontWeight: '800', color: GLASS.lime },

  reviewList: { marginTop: 14 },
  reviewDivider: { borderTopWidth: 1, borderTopColor: GLASS.borderSoft, marginTop: 12, paddingTop: 12 },
  reviewRow: { gap: 8 },
  reviewHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  reviewAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GLASS.limeDim,
    borderWidth: 1,
    borderColor: GLASS.borderActive,
  },
  reviewAvatarText: { fontSize: 13, fontWeight: '800', color: GLASS.lime },
  reviewName: { fontSize: 14, lineHeight: 19, fontWeight: '700', color: GLASS.text },
  reviewSub: { fontSize: 12, lineHeight: 16, fontWeight: '500', color: GLASS.text3, marginTop: 1 },
  deltaChip: {
    paddingHorizontal: 8,
    height: 24,
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: GLASS.limeDim,
    borderWidth: 1,
    borderColor: GLASS.border,
  },
  deltaText: { fontSize: 11.5, lineHeight: 15, fontWeight: '700', color: GLASS.lime },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tag: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  tagText: { fontSize: 11.5, lineHeight: 15, fontWeight: '600', color: GLASS.text3 },
  reviewNote: { fontSize: 14.5, lineHeight: 21, color: GLASS.text2 },

  moreBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 10, marginTop: 4 },
  moreBtnText: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: GLASS.text3 },
  trustLine: { fontSize: 12, lineHeight: 17, fontWeight: '500', color: GLASS.text3, marginTop: 12 },

  noteList: { marginTop: 2 },
  noteRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 4 },
  noteDivider: { borderTopWidth: 1, borderTopColor: GLASS.borderSoft, marginTop: 10, paddingTop: 12 },
  noteAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  noteText: { fontSize: 14.5, lineHeight: 21, fontWeight: '500', color: GLASS.text },

  specWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  specChip: {
    paddingHorizontal: 13,
    height: 34,
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  specChipText: { fontSize: 13.5, lineHeight: 18, fontWeight: '600', color: GLASS.text2 },

  tileGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: {
    width: '48.4%',
    flexGrow: 1,
    padding: 14,
    borderRadius: 16,
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
    gap: 6,
  },
  tileLabel: { fontSize: 12.5, lineHeight: 17, fontWeight: '500', color: GLASS.text3 },
  tileValue: { fontSize: 17, lineHeight: 23, fontWeight: '700', letterSpacing: -0.2, color: GLASS.text },
  tileValueEmpty: { color: GLASS.text4 },

  gallery: { paddingHorizontal: 16, gap: 8, paddingRight: 24 },
  galleryItem: { borderRadius: 16 },
  galleryImg: { width: 132, height: 132, borderRadius: 16, backgroundColor: GLASS.inset },
  reactionRow: { flexDirection: 'row', gap: 8, marginTop: 14 },
  reactionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 38,
    borderRadius: 14,
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  reactionLabel: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: GLASS.text2 },
  reactionCount: { fontSize: 13.5, lineHeight: 18, fontWeight: '800', color: GLASS.lime },

  bioText: { fontSize: 15, lineHeight: 23, color: GLASS.text2 },
  equipBlock: { marginTop: 12 },
  equipLabel: { fontSize: 12.5, lineHeight: 17, fontWeight: '600', color: GLASS.text3, marginBottom: 4 },

  bizList: {},
  bizRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 10 },
  bizDivider: { borderTopWidth: 1, borderTopColor: GLASS.borderSoft },
  bizLabel: { fontSize: 13.5, lineHeight: 18, fontWeight: '500', color: GLASS.text3 },
  bizValueRow: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  bizValue: { fontSize: 14, lineHeight: 19, fontWeight: '700', color: GLASS.text, flexShrink: 1 },

  histTabs: { flexDirection: 'row', gap: 6, marginBottom: 10 },
  histTab: {
    paddingHorizontal: 11,
    height: 32,
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  histTabOn: { backgroundColor: GLASS.lime, borderColor: GLASS.lime },
  histTabText: { fontSize: 12.5, lineHeight: 17, fontWeight: '700', color: GLASS.text2 },
  histTabTextOn: { color: GLASS.onLime },
  histEmpty: { fontSize: 13.5, lineHeight: 19, color: GLASS.text3, paddingVertical: 10 },
  histRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11 },
  histDivider: { borderTopWidth: 1, borderTopColor: GLASS.borderSoft },
  histTitle: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: GLASS.text },
  histSub: { fontSize: 12.5, lineHeight: 17, fontWeight: '500', color: GLASS.text3, marginTop: 2 },
});
