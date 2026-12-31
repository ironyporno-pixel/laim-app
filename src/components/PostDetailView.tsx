import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppImage } from '@/components/AppImage';
import { Avatar } from '@/components/Avatar';
import { ProcessBadge } from '@/components/Badges';
import { BottomSheet } from '@/components/BottomSheet';
import { CircleIconButton, FilterChip, GhostButton, PrimaryButton } from '@/components/Buttons';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import { ago } from '@/components/CommunityCard';
import { LoginSheet } from '@/components/LoginSheet';
import { PostActionSheet, type ReportTarget } from '@/components/PostActionSheet';
import { PressableScale } from '@/components/PressableScale';
import { formatNumber } from '@/domain/format';
import { isReportedHidden } from '@/domain/reports';
import { pickImages } from '@/utils/photoPicker';
import { COMMUNITY_KIND_LABEL, communityListMeta } from '@/domain/community';
import { profileRouteForAuthor, profileRouteForComment } from '@/domain/publicProfile';
import type { CommunityKind, CommunityPost, MarketCategory } from '@/domain/types';
import { useApp } from '@/store/AppStore';
import { sharePost } from '@/utils/share';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

const KIND_LABEL: Record<CommunityKind, string> = COMMUNITY_KIND_LABEL;

/**
 * 커뮤니티 글 상세 내용 — 글 전체(+사진) · 좋아요 · 신고/차단/삭제 · 댓글 목록/쓰기
 * · 목록에서는 PostDetailSheet(아래에서 올라오는 시트) 안에 inSheet 로 들어간다
 * · 알림·공유 링크로 바로 들어오면 /post/[id] 화면이 그대로 이 내용을 보여 준다
 */
export function PostDetailView({
  postId,
  onClose,
  onNavigate,
  onLoggedIn,
  inSheet = false,
}: {
  postId: string;
  /** 뒤로(화면) 또는 시트 닫기 */
  onClose: () => void;
  /** 다른 화면(공개 프로필 등)으로 넘어가기 — 시트에서는 시트를 닫은 뒤 넘긴다 */
  onNavigate?: (route: string) => void;
  /** 체험 모드 로그인 시트를 마친 뒤 — 없으면 onClose */
  onLoggedIn?: () => void;
  /** 시트 안에 들어간 모드 — 위쪽 세이프 에어리어를 비우지 않고, 닫기(X) 버튼을 쓴다 */
  inSheet?: boolean;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const go = useCallback(
    (route: string) => {
      if (onNavigate) onNavigate(route);
      else router.push(route as never);
    },
    [onNavigate, router],
  );
  const topInset = inSheet ? 0 : insets.top;
  const {
    state,
    mode,
    myReports,
    notify,
    toggleCommunityLike,
    toggleCommunityFavorite,
    loadCommunityPost,
    loadCommunityComments,
    addCommunityComment,
    removeCommunityComment,
    deleteCommunityPost,
    updateCommunityPost,
    setCommunityClosed,
  } = useApp();

  const [triedLoad, setTriedLoad] = useState(false);
  const [commentsLoaded, setCommentsLoaded] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ type: 'post' | 'comment'; id: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [closeBusy, setCloseBusy] = useState(false);

  const post = state.community.find((c) => c.id === postId);

  // state 에 없는 글이면 live 에서 GET /api/community/:id 로 불러온다
  useEffect(() => {
    let alive = true;
    if (post) {
      setTriedLoad(true);
      return;
    }
    (async () => {
      await loadCommunityPost(postId);
      if (alive) setTriedLoad(true);
    })();
    return () => {
      alive = false;
    };
  }, [postId, post, loadCommunityPost]);

  // 댓글 불러오기 (live) — 데모는 AppStore 에 있는 댓글(시드 · 기기 저장분)을 그대로 쓴다
  useEffect(() => {
    let alive = true;
    setCommentsLoaded(false);
    (async () => {
      await loadCommunityComments(postId);
      if (alive) setCommentsLoaded(true);
    })();
    return () => {
      alive = false;
    };
  }, [postId, mode, loadCommunityComments]);

  const allComments = state.communityComments[postId] ?? [];
  // 내가 신고한 댓글은 내 화면에서만 숨긴다
  const comments = useMemo(
    () => allComments.filter((c) => !isReportedHidden(myReports, 'comment', c.id)),
    [allComments, myReports],
  );

  const sendComment = useCallback(async () => {
    const text = input.trim();
    if (!text || sending) return;
    if (mode !== 'live') {
      setLoginOpen(true);
      return;
    }
    setSending(true);
    try {
      await addCommunityComment(postId, text);
      setInput('');
    } catch (err) {
      notify(err instanceof Error ? err.message : '댓글을 등록하지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setSending(false);
    }
  }, [addCommunityComment, input, mode, notify, postId, sending]);

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      if (deleteTarget.type === 'post') {
        await deleteCommunityPost(postId);
        setDeleteTarget(null);
        onClose();
      } else {
        await removeCommunityComment(postId, deleteTarget.id);
        setDeleteTarget(null);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : '삭제하지 못했어요.');
    } finally {
      setDeleting(false);
    }
  };

  const toggleClosed = async () => {
    if (!post || closeBusy) return;
    setCloseBusy(true);
    try {
      await setCommunityClosed(post.id, !post.closed);
      notify(post.closed ? '거래중으로 되돌렸어요' : '거래완료로 표시했어요');
    } catch (err) {
      notify(err instanceof Error ? err.message : '처리하지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setCloseBusy(false);
    }
  };

  // 내가 신고한 글 — 내 화면에서 바로 막는다 (관리자가 기각하면 다시 열린다)
  if (isReportedHidden(myReports, 'community', postId)) {
    return (
      <View style={[styles.root, { paddingTop: topInset + 12, paddingHorizontal: 16 }]}>
        <View style={styles.sheetTopRow}>
          <CircleIconButton
            icon={inSheet ? 'close' : 'chevron-back'}
            onPress={onClose}
            accessibilityLabel={inSheet ? '닫기' : '뒤로'}
          />
        </View>
        <View style={styles.centerBox}>
          <Ionicons name="eye-off-outline" size={34} color={colors.ink4} />
          <Text style={styles.centerTitle}>신고한 글이에요</Text>
          <Text style={styles.centerText}>운영진이 확인 중이에요. 기각되면 다시 볼 수 있어요.</Text>
        </View>
      </View>
    );
  }

  if (!post) {
    return (
      <View style={[styles.root, { paddingTop: topInset + 12, paddingHorizontal: 16 }]}>
        <View style={styles.sheetTopRow}>
          <CircleIconButton
            icon={inSheet ? 'close' : 'chevron-back'}
            onPress={onClose}
            accessibilityLabel={inSheet ? '닫기' : '뒤로'}
          />
        </View>
        <View style={styles.centerBox}>
          <Text style={styles.centerTitle}>{triedLoad ? '글을 찾을 수 없어요' : '글을 불러오는 중…'}</Text>
          {triedLoad ? <Text style={styles.centerText}>삭제됐거나 숨김 처리된 글이에요.</Text> : null}
        </View>
      </View>
    );
  }

  const meta = communityListMeta(post);
  const isMine = !!post.mine;
  // 찜(북마크) — 좋아요와 별개, 서버 저장 (state.communityFavorites 가 기준)
  const isFavorite = state.communityFavorites.includes(post.id);
  const commentCount = commentsLoaded || mode !== 'live' ? comments.length : post.comments;

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: topInset + (inSheet ? 2 : 8) }]}>
        <CircleIconButton
          icon={inSheet ? 'close' : 'chevron-back'}
          onPress={onClose}
          accessibilityLabel={inSheet ? '닫기' : '뒤로'}
          size={40}
        />
        <Text style={styles.headerTitle} numberOfLines={1}>
            커뮤니티 · {KIND_LABEL[post.kind]}
          </Text>
          <CircleIconButton
            icon="share-social-outline"
            onPress={() => void sharePost('post', post.id, post.title)}
            accessibilityLabel="글 공유하기"
            size={40}
          />
          {isMine ? (
            <CircleIconButton
              icon="trash-outline"
              onPress={() => setDeleteTarget({ type: 'post', id: post.id })}
              accessibilityLabel="글 삭제"
              size={40}
            />
          ) : (
            <CircleIconButton
              icon="ellipsis-horizontal"
              onPress={() =>
                setReportTarget({
                  id: post.id,
                  author: post.author,
                  userId: post.authorId,
                  targetType: 'community',
                  label: post.title,
                })
              }
              accessibilityLabel="신고 또는 차단"
              size={40}
            />
          )}
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={[styles.content, { paddingBottom: 24 }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets>
          {/* 글 카드 */}
          <View style={styles.card}>
            <LinearGradient
              colors={['rgba(200,255,62,0)', 'rgba(200,255,62,0.42)', 'rgba(200,255,62,0)']}
              locations={[0, 0.5, 1]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.rim}
              pointerEvents="none"
            />
            <View style={styles.authorRow}>
              {/* 작성자 — 익명 글은 프로필로 연결하지 않는다 (profileRouteForAuthor 가 null) */}
              <PressableScale
                onPress={
                  profileRouteForAuthor(post.authorId, post.anon)
                    ? () => go(profileRouteForAuthor(post.authorId, post.anon) as string)
                    : undefined
                }
                disabled={!profileRouteForAuthor(post.authorId, post.anon)}
                haptic="selection"
                style={styles.authorTap}
                accessibilityRole={profileRouteForAuthor(post.authorId, post.anon) ? 'button' : undefined}
                accessibilityLabel={profileRouteForAuthor(post.authorId, post.anon) ? `${post.author} 프로필 보기` : undefined}>
                <Avatar initial={post.initial} size={42} uri={post.mine ? state.me.photoUri ?? null : null} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={styles.author} numberOfLines={1}>
                      {post.author}
                    </Text>
                    {post.anon ? (
                      <View style={styles.mineTag}>
                        <Text style={styles.mineTagText}>익명</Text>
                      </View>
                    ) : null}
                    {post.mine ? (
                      <View style={styles.mineTag}>
                        <Text style={styles.mineTagText}>내 글</Text>
                      </View>
                    ) : null}
                    {post.kind === 'market' && post.closed ? (
                      <View style={styles.closedTag}>
                        <Text style={styles.closedTagText}>거래완료</Text>
                      </View>
                    ) : null}
                    {profileRouteForAuthor(post.authorId, post.anon) ? (
                      <Ionicons name="chevron-forward" size={15} color={colors.ink4} />
                    ) : null}
                  </View>
                  <Text style={styles.meta}>
                    {meta ? `${meta} · ` : ''}
                    {ago(post.createdAt)}
                  </Text>
                </View>
              </PressableScale>
              {post.kind === 'market' && post.marketCategory ? (
                <View style={styles.catTag}>
                  <Text style={styles.catTagText}>{post.marketCategory}</Text>
                </View>
              ) : null}
              {post.kind === 'warn' ? (
                <View style={styles.factTag}>
                  <Text style={styles.factTagText}>팩트체크 중</Text>
                </View>
              ) : null}
              {post.kind === 'promo' ? (
                <View style={styles.promoTag}>
                  <Text style={styles.promoTagText}>홍보</Text>
                </View>
              ) : null}
            </View>

            {post.kind !== 'market' && post.process ? (
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <ProcessBadge process={post.process} />
              </View>
            ) : null}

            <Text style={[styles.title, post.closed && styles.closedDim]} lineBreakStrategyIOS="hangul-word" textBreakStrategy="balanced">{post.title}</Text>
            {post.body ? <Text style={styles.body} lineBreakStrategyIOS="hangul-word">{post.body}</Text> : null}

            {post.photos && post.photos.length ? (
              <View style={styles.photos}>
                <AppImage
                  source={{ uri: post.photos[0], thumb: post.photoThumbs?.[0] }}
                  tier="full"
                  style={styles.photoMain}
                  transition={140}
                />
                {post.photos.length > 1 ? (
                  <View style={styles.photoRow}>
                    {post.photos.slice(1).map((uri, i) => (
                      <AppImage
                        key={`${i}-${uri.slice(-12)}`}
                        source={{ uri, thumb: post.photoThumbs?.[i + 1] }}
                        tier="full"
                        style={styles.photo}
                        transition={140}
                      />
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null}

            {post.kind === 'market' && post.price != null ? (
              <Text style={styles.price}>{post.price === 0 ? '무료 나눔' : `${formatNumber(post.price)}원`}</Text>
            ) : null}

            <View style={styles.actions}>
              <PressableScale
                onPress={() => toggleCommunityLike(post.id)}
                haptic="selection"
                hitSlop={8}
                style={styles.action}
                accessibilityRole="button"
                accessibilityLabel="좋아요">
                <Ionicons name={post.liked ? 'heart' : 'heart-outline'} size={20} color={post.liked ? colors.limeInk : colors.ink4} />
                <Text style={[styles.actionText, post.liked && { color: colors.limeInk }]}>{post.likes}</Text>
              </PressableScale>
              <View style={styles.action}>
                <Ionicons name="chatbubble-outline" size={18} color={colors.ink4} />
                <Text style={styles.actionText}>{commentCount}</Text>
              </View>
              <PressableScale
                onPress={() => toggleCommunityFavorite(post.id)}
                haptic="selection"
                hitSlop={8}
                style={styles.action}
                accessibilityRole="button"
                accessibilityLabel={isFavorite ? '찜 해제' : '찜하기'}
                accessibilityState={{ selected: isFavorite }}>
                <Ionicons name={isFavorite ? 'bookmark' : 'bookmark-outline'} size={18} color={isFavorite ? colors.limeInk : colors.ink4} />
                <Text style={[styles.actionText, isFavorite && { color: colors.limeInk }]}>{isFavorite ? '찜함' : '찜'}</Text>
              </PressableScale>
            </View>

            {isMine && post.kind === 'market' ? (
              <View style={styles.manageRow}>
                <GhostButton label="수정" icon="create-outline" small onPress={() => setEditOpen(true)} />
                <GhostButton
                  label={closeBusy ? '처리 중…' : post.closed ? '거래중으로' : '거래완료'}
                  icon={post.closed ? 'refresh-outline' : 'checkmark-done-outline'}
                  small
                  disabled={closeBusy}
                  onPress={() => void toggleClosed()}
                />
                <GhostButton label="삭제" icon="trash-outline" small onPress={() => setDeleteTarget({ type: 'post', id: post.id })} />
              </View>
            ) : null}
          </View>

          {/* 댓글 */}
          <View style={styles.commentHead}>
            <Text style={styles.commentHeadTitle}>댓글 {commentCount}</Text>
          </View>

          {comments.length === 0 ? (
            <View style={styles.emptyComments}>
              <Text style={styles.emptyCommentsText}>아직 댓글이 없어요. 첫 댓글을 남겨 보세요.</Text>
            </View>
          ) : (
            <View style={styles.commentList}>
              {comments.map((c, idx) => (
                <View key={c.id} style={[styles.commentRow, idx > 0 && styles.commentRowDivider]}>
                  <PressableScale
                    onPress={
                      profileRouteForComment(c)
                        ? () => go(profileRouteForComment(c) as string)
                        : undefined
                    }
                    disabled={!profileRouteForComment(c)}
                    haptic="selection"
                    accessibilityRole={profileRouteForComment(c) ? 'button' : undefined}
                    accessibilityLabel={profileRouteForComment(c) ? `${c.author} 프로필 보기` : undefined}>
                    <Avatar initial={c.initial} size={34} />
                  </PressableScale>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={styles.commentMetaRow}>
                      <PressableScale
                        onPress={
                          profileRouteForComment(c)
                            ? () => go(profileRouteForComment(c) as string)
                            : undefined
                        }
                        disabled={!profileRouteForComment(c)}
                        haptic="selection"
                        accessibilityRole={profileRouteForComment(c) ? 'button' : undefined}
                        accessibilityLabel={profileRouteForComment(c) ? `${c.author} 프로필 보기` : undefined}>
                        <Text style={styles.commentAuthor} numberOfLines={1}>
                          {c.author}
                        </Text>
                      </PressableScale>
                      {c.mine ? (
                        <View style={styles.mineTag}>
                          <Text style={styles.mineTagText}>내 댓글</Text>
                        </View>
                      ) : null}
                      <Text style={styles.commentTime}>{ago(c.createdAt)}</Text>
                      <View style={{ flex: 1 }} />
                      {c.mine ? (
                        <PressableScale
                          onPress={() => setDeleteTarget({ type: 'comment', id: c.id })}
                          hitSlop={10}
                          style={styles.commentAction}
                          accessibilityRole="button"
                          accessibilityLabel="댓글 삭제">
                          <Ionicons name="trash-outline" size={16} color={colors.ink4} />
                        </PressableScale>
                      ) : (
                        <PressableScale
                          onPress={() =>
                            setReportTarget({
                              id: c.id,
                              author: c.author,
                              userId: c.authorId,
                              targetType: 'comment',
                              label: c.body.length > 24 ? `${c.body.slice(0, 24)}…` : c.body,
                            })
                          }
                          hitSlop={10}
                          style={styles.commentAction}
                          accessibilityRole="button"
                          accessibilityLabel="댓글 신고 또는 차단">
                          <Ionicons name="ellipsis-horizontal" size={17} color={colors.ink4} />
                        </PressableScale>
                      )}
                    </View>
                    <Text style={styles.commentBody}>{c.body}</Text>
                  </View>
                </View>
              ))}
            </View>
          )}
        </ScrollView>

        {/* 댓글 입력 바 */}
        <View style={[styles.inputBar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          <Avatar initial={state.me.initial || '나'} size={34} uri={mode === 'live' ? state.me.photoUri ?? null : null} />
          <TextInput
            value={input}
            onChangeText={setInput}
            style={styles.input}
            placeholder="댓글을 입력하세요"
            placeholderTextColor={colors.ink4}
            multiline
            maxLength={500}
            accessibilityLabel="댓글 입력"
          />
          <PressableScale
            onPress={() => void sendComment()}
            disabled={sending || (mode === 'live' && !input.trim())}
            haptic="medium"
            style={[styles.sendBtn, (sending || (mode === 'live' && !input.trim())) && { opacity: 0.45 }]}
            accessibilityRole="button"
            accessibilityLabel="댓글 등록">
            <Ionicons name="arrow-up" size={20} color={colors.onLime} />
          </PressableScale>
        </View>

        <ConfirmSheet
          visible={!!deleteTarget}
          title={deleteTarget?.type === 'post' ? '이 글을 삭제할까요?' : '이 댓글을 삭제할까요?'}
          message={deleteTarget?.type === 'post' ? post.title : undefined}
          confirmLabel="삭제"
          busy={deleting}
          onConfirm={() => void confirmDelete()}
          onClose={() => setDeleteTarget(null)}
        />
        {isMine && post.kind === 'market' ? (
          <MarketEditSheet
            visible={editOpen}
            post={post}
            onClose={() => setEditOpen(false)}
            onSave={async (patch) => {
              await updateCommunityPost(post.id, patch);
              notify('글을 수정했어요');
              setEditOpen(false);
            }}
          />
        ) : null}
        <PostActionSheet target={reportTarget} onClose={() => setReportTarget(null)} />
        <LoginSheet
          visible={loginOpen}
          onClose={() => setLoginOpen(false)}
          onDone={() => {
            setLoginOpen(false);
            (onLoggedIn ?? onClose)();
          }}
        />
      </View>
  );
}

const MARKET_CATS: MarketCategory[] = ['남은 자재', '중고 공구', '기타'];

/** 장터·나눔 글 수정 시트 — 제목 · 분류 · 가격 · 사진 · 내용 */
function MarketEditSheet({
  visible,
  post,
  onClose,
  onSave,
}: {
  visible: boolean;
  post: CommunityPost;
  onClose: () => void;
  onSave: (patch: { title: string; body: string; photos: string[]; price: number; marketCategory: MarketCategory }) => Promise<void>;
}) {
  const [title, setTitle] = useState(post.title);
  const [body, setBody] = useState(post.body);
  const [price, setPrice] = useState(post.price != null ? String(post.price) : '');
  const [cat, setCat] = useState<MarketCategory>(post.marketCategory ?? '기타');
  const [photos, setPhotos] = useState<string[]>(post.photos ?? []);
  const [busy, setBusy] = useState(false);
  const priceNum = price.length > 0 ? Number(price) : NaN;
  const valid = title.trim().length > 0 && body.trim().length > 0 && Number.isFinite(priceNum) && priceNum >= 0;

  const save = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      await onSave({ title: title.trim(), body: body.trim(), photos, price: priceNum, marketCategory: cat });
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="글 수정"
      subtitle="장터·나눔 글을 고쳐요"
      footer={<PrimaryButton label={busy ? '저장 중…' : '수정 저장'} icon="checkmark-outline" onPress={() => void save()} disabled={!valid || busy} />}>
      <Text style={styles.editFieldLabel}>분류</Text>
      <View style={styles.editChipRow}>
        {MARKET_CATS.map((c) => (
          <FilterChip key={c} label={c} active={cat === c} onPress={() => setCat(c)} />
        ))}
      </View>
      <Text style={styles.editFieldLabel}>제목</Text>
      <TextInput value={title} onChangeText={setTitle} style={styles.editInput} placeholder="제목" placeholderTextColor={colors.ink4} maxLength={50} />
      <Text style={styles.editFieldLabel}>가격 (원)</Text>
      <TextInput
        value={price}
        onChangeText={(v) => setPrice(v.replace(/[^0-9]/g, '').slice(0, 9))}
        style={styles.editInput}
        placeholder="예) 30000 (0원이면 무료 나눔)"
        placeholderTextColor={colors.ink4}
        keyboardType="number-pad"
        maxLength={9}
      />
      <Text style={styles.editFieldLabel}>사진 (최대 10장)</Text>
      <View style={styles.editPhotoRow}>
        {photos.map((uri, i) => (
          <View key={`${i}-${uri.slice(-12)}`} style={styles.editPhotoWrap}>
            <AppImage source={uri} tier="thumb" style={styles.editPhotoThumb} transition={100} />
            <PressableScale
              onPress={() => setPhotos((prev) => prev.filter((_, idx) => idx !== i))}
              style={styles.editPhotoRemove}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="사진 삭제">
              {/* 사진 빼기 X — 동그라미 바탕(ink2) 위에서 대비가 서는 bg 색 */}
              <Ionicons name="close" size={14} color={colors.bg} />
            </PressableScale>
          </View>
        ))}
        {photos.length < 10 ? (
          <PressableScale
            onPress={async () => {
              const urls = await pickImages(10 - photos.length);
              if (urls.length) setPhotos((prev) => [...prev, ...urls].slice(0, 10));
            }}
            style={styles.editPhotoAdd}
            accessibilityRole="button"
            accessibilityLabel="사진 추가">
            <Ionicons name="camera-outline" size={22} color={colors.ink3} />
            <Text style={styles.editPhotoAddText}>{photos.length}/10</Text>
          </PressableScale>
        ) : null}
      </View>
      <Text style={styles.editFieldLabel}>내용</Text>
      <TextInput value={body} onChangeText={setBody} style={[styles.editInput, styles.editTextarea]} placeholder="내용" placeholderTextColor={colors.ink4} multiline maxLength={400} />
    </BottomSheet>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    sheetTopRow: { flexDirection: 'row', alignItems: 'center' },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 16,
      paddingBottom: 8,
    },
    headerTitle: { ...type.chip, flex: 1, textAlign: 'center', color: colors.ink2, fontSize: 15 },
    content: { paddingHorizontal: 16, paddingTop: 6, width: '100%', maxWidth: 760, alignSelf: 'center' },
    card: {
      padding: 16,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      gap: 10,
      overflow: 'hidden',
    },
    rim: { position: 'absolute', top: 0, left: 18, right: 18, height: 1.5 },
    authorRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    authorTap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
    author: { ...type.cardTitle, fontSize: 16, flexShrink: 1 },
    meta: { ...type.small, color: colors.ink3, marginTop: 2 },
    mineTag: {
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 6,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.cardAccent,
    },
    mineTagText: { fontSize: 10.5, lineHeight: 14, fontWeight: '700', color: colors.limeInk },
    catTag: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radius.pill,
      backgroundColor: colors.surface3,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    catTagText: { ...type.small, color: colors.ink2, fontWeight: '700' },
    promoTag: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.cardAccent,
    },
    promoTagText: { ...type.small, color: colors.limeInk, fontWeight: '700' },
    factTag: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(242,227,166,0.14)',
      borderWidth: 1,
      borderColor: 'rgba(242,227,166,0.45)',
    },
    factTagText: { ...type.small, color: colors.gold, fontWeight: '700' },
    title: { ...type.screenTitle, fontSize: 21, lineHeight: 29, marginTop: 4 },
    body: { ...type.body, color: colors.ink2, fontSize: 16, lineHeight: 25 },
    photos: { gap: 8, marginTop: 4 },
    photoMain: { width: '100%', aspectRatio: 16 / 10, borderRadius: radius.md, backgroundColor: colors.surface3 },
    photoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    photo: { width: 100, height: 100, borderRadius: radius.md, backgroundColor: colors.surface3 },
    price: { ...type.header, color: colors.limeInk, fontSize: 19 },
    actions: { flexDirection: 'row', gap: 18, marginTop: 4, alignItems: 'center' },
    action: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    actionText: { ...type.sub, color: colors.ink3, fontWeight: '700' },
    commentHead: { marginTop: 20, marginBottom: 8 },
    commentHeadTitle: { ...type.cardTitle },
    emptyComments: {
      paddingVertical: 22,
      paddingHorizontal: 16,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.cardBorder2,
      backgroundColor: colors.boxBg,
      alignItems: 'center',
    },
    emptyCommentsText: { ...type.sub, color: colors.ink3 },
    commentList: {
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 14,
    },
    commentRow: { flexDirection: 'row', gap: 10, paddingVertical: 12 },
    commentRowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
    commentMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    commentAuthor: { ...type.chip, fontSize: 14.5, lineHeight: 19, color: colors.ink, flexShrink: 1 },
    commentTime: { ...type.small, color: colors.ink4 },
    commentAction: { padding: 4, marginLeft: 4 },
    commentBody: { ...type.body, color: colors.ink2, fontSize: 15.5, lineHeight: 23, marginTop: 3 },
    inputBar: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: 8,
      paddingHorizontal: 16,
      paddingTop: 10,
      backgroundColor: colors.boxBg,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.cardBorder2,
    },
    input: {
      flex: 1,
      minHeight: 42,
      maxHeight: 110,
      borderRadius: radius.xl,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.line2,
      paddingHorizontal: 14,
      paddingVertical: 10,
      ...type.body,
      fontSize: 15.5,
      lineHeight: 21,
      color: colors.ink,
    },
    sendBtn: {
      width: 42,
      height: 42,
      borderRadius: 21,
      backgroundColor: colors.lime,
      alignItems: 'center',
      justifyContent: 'center',
    },
    centerBox: { marginTop: 80, alignItems: 'center', gap: 8 },
    centerTitle: { ...type.screenTitle, fontSize: 22, lineHeight: 30, textAlign: 'center' },
    centerText: { ...type.body, color: colors.ink2, textAlign: 'center' },
    closedTag: {
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 6,
      backgroundColor: colors.surface3,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    closedTagText: { fontSize: 10.5, lineHeight: 14, fontWeight: '800', color: colors.ink2 },
    closedDim: { opacity: 0.55 },
    manageRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
    editFieldLabel: { ...type.chip, color: colors.ink, fontSize: 15, marginTop: 4, marginBottom: -4 },
    editInput: {
      minHeight: 48,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.line2,
      paddingHorizontal: 14,
      paddingVertical: 11,
      ...type.body,
      color: colors.ink,
      fontSize: 15.5,
    },
    editTextarea: { minHeight: 96, textAlignVertical: 'top' },
    editChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    editPhotoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    editPhotoWrap: { width: 78, height: 78 },
    editPhotoThumb: { width: 78, height: 78, borderRadius: radius.md, backgroundColor: colors.surface3 },
    editPhotoRemove: {
      position: 'absolute',
      top: -6,
      right: -6,
      width: 24,
      height: 24,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.ink2,
      borderWidth: 2,
      borderColor: colors.bg,
    },
    editPhotoAdd: {
      width: 78,
      height: 78,
      borderRadius: radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      borderStyle: 'dashed',
    },
    editPhotoAddText: { ...type.small, color: colors.ink4, fontWeight: '700' },
  }),
);
