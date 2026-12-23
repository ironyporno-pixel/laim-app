import React, { useEffect, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AlertSheet } from '@/components/AlertSheet';
import { Avatar } from '@/components/Avatar';
import { ProcessBadge } from '@/components/Badges';
import { BottomSheet } from '@/components/BottomSheet';
import { FilterChip, PrimaryButton } from '@/components/Buttons';
import { LoginSheet } from '@/components/LoginSheet';
import { PressableScale } from '@/components/PressableScale';
import { ProcessGrid } from '@/components/ProcessGrid';
import { SlidingTabs } from '@/components/SlidingTabs';
import type { CommunityKind, CommunityPost, MarketCategory, Process } from '@/domain/types';
import { formatNumber } from '@/domain/format';
import { useApp, type NewCommunityInput } from '@/store/AppStore';
import { colors, radius, shadow, sp, type, themedStyles } from '@/theme/tokens';
import { pickImages } from '@/utils/photoPicker';

type ProcFilter = Process | '전체';
type MarketFilter = MarketCategory | '전체';

const TABS: { key: CommunityKind; label: string }[] = [
  { key: 'review', label: '작업후기' },
  { key: 'tip', label: '기술공유' },
  { key: 'market', label: '중고장터' },
  { key: 'promo', label: '셀프홍보' },
];

const MARKET_CATS: MarketCategory[] = ['남은 자재', '중고 공구', '기타'];

const TAB_COPY: Record<
  CommunityKind,
  {
    sub: string;
    writeA11y: string;
    writeTitle: string;
    writeBtn: string;
    bodyLabel: string;
    bodyPh: string;
    titlePh: string;
    empty: string;
  }
> = {
  review: {
    sub: '현장을 마친 작업자들의 솔직한 후기',
    writeA11y: '작업후기 글쓰기',
    writeTitle: '작업후기 쓰기',
    writeBtn: '후기 올리기',
    bodyLabel: '후기 내용',
    bodyPh: '어떤 현장이었는지, 어떻게 진행됐는지 적어 주세요',
    titlePh: '예) 잠실 아파트 목공 마감 후기',
    empty: '아직 이 공정의 작업후기가 없어요.',
  },
  tip: {
    sub: '현장에서 통하는 기술과 노하우를 나눠요',
    writeA11y: '기술공유 글쓰기',
    writeTitle: '기술공유 쓰기',
    writeBtn: '공유 올리기',
    bodyLabel: '공유할 내용',
    bodyPh: '현장에서 통한 팁이나 노하우를 적어 주세요',
    titlePh: '예) 문틀 수평 잡는 순서',
    empty: '아직 이 공정의 기술공유가 없어요.',
  },
  market: {
    sub: '남은 자재와 중고 공구를 서로 나눠요',
    writeA11y: '중고장터 글쓰기',
    writeTitle: '중고장터에 올리기',
    writeBtn: '판매글 올리기',
    bodyLabel: '설명',
    bodyPh: '상태, 거래 방식, 거래 지역 등을 적어 주세요',
    titlePh: '예) 레이저 레벨기 중고 팝니다',
    empty: '아직 이 분류의 판매글이 없어요.',
  },
  promo: {
    sub: '업체·자재상의 작업과 서비스를 알려 주세요',
    writeA11y: '셀프홍보 글쓰기',
    writeTitle: '셀프홍보 올리기',
    writeBtn: '홍보 올리기',
    bodyLabel: '소개 문구',
    bodyPh: '제공하는 작업이나 서비스, 혜택을 소개해 주세요',
    titlePh: '예) 방부목 · 합판 현장 직배송',
    empty: '아직 이 공정의 셀프홍보가 없어요.',
  },
};

function ago(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const m = Math.floor(diff / 60000);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}시간 전`;
  return `${Math.floor(h / 24)}일 전`;
}

/** 커뮤니티 — 작업후기 · 기술공유 · 중고장터 · 셀프홍보 4개 탭 */
export default function CommunityScreen() {
  const router = useRouter();
  const { state, mode, toggleCommunityLike, addCommunityPost } = useApp();
  const [tab, setTab] = useState<CommunityKind>('review');
  const [loginOpen, setLoginOpen] = useState(false);
  const [procFilter, setProcFilter] = useState<Record<'review' | 'tip' | 'promo', ProcFilter>>({
    review: '전체',
    tip: '전체',
    promo: '전체',
  });
  const [marketCat, setMarketCat] = useState<MarketFilter>('전체');
  const [query, setQuery] = useState('');
  const [alertOpen, setAlertOpen] = useState(false);
  const [procSheetOpen, setProcSheetOpen] = useState(false);
  const [writeOpen, setWriteOpen] = useState(false);

  const copy = TAB_COPY[tab];
  const curProc: ProcFilter = tab === 'market' ? '전체' : procFilter[tab];

  const posts = useMemo(() => {
    let list = state.community.filter((p) => p.kind === tab);
    if (tab === 'market') {
      if (marketCat !== '전체') list = list.filter((p) => p.marketCategory === marketCat);
    } else if (curProc !== '전체') {
      list = list.filter((p) => p.process === curProc);
    }
    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter((p) =>
        [p.title, p.body, p.author, p.process, p.sponsor, p.marketCategory].some((v) =>
          (v ?? '').toLowerCase().includes(q),
        ),
      );
    }
    return [...list].sort((a, b) => b.createdAt - a.createdAt);
  }, [state.community, tab, marketCat, curProc, query]);

  const selectProc = (p: ProcFilter) => {
    if (tab === 'market') return;
    setProcFilter((prev) => ({ ...prev, [tab]: p }));
  };

  const handleWrite = (input: NewCommunityInput) => {
    addCommunityPost(input);
    // 방금 올린 글이 보고 있는 필터에 가려지지 않게 — 필터가 다르면 '전체'로 풀어 준다
    if (input.kind === 'market') {
      if (marketCat !== '전체' && input.marketCategory && marketCat !== input.marketCategory) setMarketCat('전체');
    } else if (procFilter[input.kind] !== '전체' && procFilter[input.kind] !== input.process) {
      setProcFilter((prev) => ({ ...prev, [input.kind]: '전체' }));
    }
    setWriteOpen(false);
  };

  return (
    <View style={styles.root}>
      <SafeAreaView edges={['top']} style={styles.safe}>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.headRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>커뮤니티</Text>
              <Text style={styles.subtitle}>{copy.sub}</Text>
            </View>
          </View>

          {/* 상단 슬라이딩 탭 4개 — 작업후기 · 기술공유 · 중고장터 · 셀프홍보 */}
          <SlidingTabs<CommunityKind>
            options={TABS}
            value={tab}
            onChange={(k) => setTab(k)}
            style={styles.tabBar}
            tabStyle={styles.tabItem}
            textStyle={styles.tabText}
          />

          {/* 커뮤니티 검색 — 제목 · 내용 · 작성자 · 공정 */}
          <View style={styles.searchRow}>
            <Ionicons name="search" size={18} color={colors.ink3} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="제목 · 내용 · 작성자 · 공정 검색"
              placeholderTextColor={colors.ink4}
              style={styles.searchInput}
              returnKeyType="search"
              accessibilityLabel="커뮤니티 검색"
            />
            {query.length > 0 ? (
              <PressableScale
                onPress={() => setQuery('')}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="커뮤니티 검색어 지우기">
                <Ionicons name="close-circle" size={18} color={colors.ink3} />
              </PressableScale>
            ) : null}
            <PressableScale
              onPress={() => setAlertOpen(true)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="알림 받기 설정">
              <Ionicons name="notifications-outline" size={20} color={colors.ink2} />
            </PressableScale>
          </View>

          {/* 탭 안쪽 필터 */}
          {tab === 'market' ? (
            <SlidingTabs<MarketFilter>
              options={[
                { key: '전체', label: '전체' },
                ...MARKET_CATS.map((c) => ({ key: c as MarketFilter, label: c })),
              ]}
              value={marketCat}
              onChange={(k) => setMarketCat(k)}
              style={styles.subFilter}
              tabStyle={styles.subTab}
              textStyle={styles.subTabText}
            />
          ) : (
            <View style={styles.filterRow}>
              <PressableScale
                onPress={() => setProcSheetOpen(true)}
                style={[styles.procBtn, curProc !== '전체' && styles.procBtnOn]}
                accessibilityRole="button"
                accessibilityLabel={`${curProc} · 공정 선택`}>
                <Text style={[styles.procBtnText, curProc !== '전체' && { color: colors.limeInk }]}>
                  {curProc} · 공정 선택
                </Text>
                <Ionicons name="chevron-down" size={16} color={curProc !== '전체' ? colors.limeInk : colors.ink3} />
              </PressableScale>
              <Text style={styles.countText}>{posts.length}개</Text>
            </View>
          )}

          {posts.length === 0 ? (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>{query.trim() ? '검색 결과가 없어요.' : copy.empty}</Text>
            </View>
          ) : null}

          <View style={{ gap: 12, marginTop: 12 }}>
            {posts.map((p) => (
              <PostCard key={p.id} post={p} mePhoto={state.me.photoUri ?? null} onToggleLike={() => toggleCommunityLike(p.id)} />
            ))}
          </View>
        </ScrollView>
      </SafeAreaView>

      {/* 우하단 글쓰기 플로팅 버튼 — 홈의 등록 버튼과 같은 자리 */}
      <PressableScale
        onPress={() => (mode === 'live' ? setWriteOpen(true) : setLoginOpen(true))}
        haptic="medium"
        style={styles.writeBtn}
        accessibilityRole="button"
        accessibilityLabel={copy.writeA11y}>
        <Ionicons name="create-outline" size={19} color={colors.onLime} />
        <Text style={styles.writeText}>글쓰기</Text>
      </PressableScale>

      {/* 공정 선택 바텀시트 (작업후기 · 기술공유 · 셀프홍보) */}
      <BottomSheet
        visible={procSheetOpen}
        onClose={() => setProcSheetOpen(false)}
        title="공정 선택"
        subtitle="공정을 고르면 그 공정의 글만 모아 보여요">
        <ProcessGrid
          selected={[curProc]}
          includeAll
          onToggle={(p) => {
            selectProc(p as ProcFilter);
            setProcSheetOpen(false);
          }}
        />
        <Text style={styles.sheetFoot}>선택한 공정의 글만 보여요 · 언제든 다시 바꿀 수 있어요</Text>
      </BottomSheet>

      {/* 글쓰기 바텀시트 — 현재 탭에 맞는 폼 */}
      <WriteSheet
        visible={writeOpen}
        kind={tab}
        initialProcess={curProc !== '전체' ? curProc : undefined}
        onClose={() => setWriteOpen(false)}
        onSubmit={handleWrite}
      />
      <AlertSheet visible={alertOpen} onClose={() => setAlertOpen(false)} />
      <LoginSheet
        visible={loginOpen}
        onClose={() => setLoginOpen(false)}
        onDone={() => {
          setLoginOpen(false);
          router.replace('/home');
        }}
      />
    </View>
  );
}

/* ───────────────────────── 게시글 카드 ───────────────────────── */

function PostCard({
  post: p,
  mePhoto,
  onToggleLike,
}: {
  post: CommunityPost;
  mePhoto: string | null;
  onToggleLike: () => void;
}) {
  const meta =
    p.kind === 'market'
      ? [p.process, p.marketCategory ?? '기타'].filter(Boolean).join(' · ')
      : p.kind === 'promo'
        ? [p.sponsor, p.process].filter(Boolean).join(' · ')
        : p.process ?? '';

  return (
    <View style={[styles.card, p.kind === 'promo' && styles.promoCard]}>
      <View style={styles.head}>
        <Avatar initial={p.initial} size={38} uri={p.mine ? mePhoto : null} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.authorRow}>
            <Text style={styles.author} numberOfLines={1}>
              {p.author}
            </Text>
            {p.mine ? (
              <View style={styles.mineTag}>
                <Text style={styles.mineTagText}>내 글</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.meta}>
            {meta ? `${meta} · ` : ''}
            {ago(p.createdAt)}
          </Text>
        </View>
        {p.kind === 'market' && p.marketCategory ? (
          <View style={styles.marketTag}>
            <Text style={styles.marketTagText}>{p.marketCategory}</Text>
          </View>
        ) : null}
        {p.kind === 'promo' ? (
          <View style={styles.promoTag}>
            <Text style={styles.promoTagText}>홍보</Text>
          </View>
        ) : null}
      </View>

      {p.kind !== 'market' && p.process ? (
        <View style={styles.badgeRow}>
          <ProcessBadge process={p.process} />
        </View>
      ) : null}

      <Text style={styles.postTitle}>{p.title}</Text>
      <Text style={styles.postBody}>{p.body}</Text>
      {p.photos && p.photos.length ? (
        <View style={styles.postPhotos}>
          <Image source={{ uri: p.photos[0] }} style={styles.postPhotoMain} contentFit="cover" transition={120} />
          {p.photos.length > 1 ? (
            <View style={styles.postPhotoRow}>
              {p.photos.slice(1).map((uri, i) => (
                <Image
                  key={`${i}-${uri.slice(-12)}`}
                  source={{ uri }}
                  style={styles.postPhoto}
                  contentFit="cover"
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
        <View style={styles.action}>
          <Ionicons name="chatbubble-outline" size={17} color={colors.ink4} />
          <Text style={styles.actionText}>{p.comments}</Text>
        </View>
      </View>
    </View>
  );
}

/* ───────────────────────── 글쓰기 시트 ───────────────────────── */

function WriteSheet({
  visible,
  kind,
  initialProcess,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  kind: CommunityKind;
  initialProcess?: Process;
  onClose: () => void;
  onSubmit: (input: NewCommunityInput) => void;
}) {
  const copy = TAB_COPY[kind];
  const [process, setProcess] = useState<Process | undefined>(initialProcess);
  const [marketCat, setMarketCat] = useState<MarketCategory>('남은 자재');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [price, setPrice] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  /** 글쓰다 키보드에 가리지 않게 시트를 아래로 스크롤시키는 트리거 */
  const [focusTick, setFocusTick] = useState(0);

  // 시트를 열 때마다 새 폼으로 시작한다
  useEffect(() => {
    if (visible) {
      setProcess(initialProcess);
      setMarketCat('남은 자재');
      setTitle('');
      setBody('');
      setPrice('');
      setPhotos([]);
      setFocusTick(0);
    }
    // initialProcess 는 열 때의 값만 쓰면 된다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, kind]);

  const priceNum = price.length > 0 ? Number(price) : NaN;
  const valid =
    title.trim().length > 0 &&
    body.trim().length > 0 &&
    (kind === 'market' ? Number.isFinite(priceNum) && priceNum >= 0 : !!process);

  const submit = () => {
    if (!valid) return;
    onSubmit({
      kind,
      process: kind === 'market' ? undefined : process,
      marketCategory: kind === 'market' ? marketCat : undefined,
      title: title.trim(),
      body: body.trim(),
      price: kind === 'market' ? priceNum : undefined,
      photos,
    });
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={copy.writeTitle}
      subtitle={
        kind === 'market'
          ? '분류·제목·가격·설명을 적어 올리면 중고장터에 바로 보여요'
          : '공정을 고르고 제목과 내용을 적어 올리면 바로 보여요'
      }
      scrollToEndKey={focusTick}
      footer={<PrimaryButton label={copy.writeBtn} icon="paper-plane-outline" onPress={submit} disabled={!valid} />}>
      {kind === 'market' ? (
        <>
          <Text style={styles.fieldLabel}>분류 선택 (필수)</Text>
          <View style={styles.chipRow}>
            {MARKET_CATS.map((c) => (
              <FilterChip key={c} label={c} active={marketCat === c} onPress={() => setMarketCat(c)} />
            ))}
          </View>
        </>
      ) : (
        <>
          <Text style={styles.fieldLabel}>공정 선택 (필수)</Text>
          <ProcessGrid
            selected={process ? [process] : []}
            onToggle={(p) => setProcess(p as Process)}
            height={66}
          />
        </>
      )}

      <Text style={styles.fieldLabel}>제목</Text>
      <TextInput
        value={title}
        onChangeText={setTitle}
        style={styles.input}
        placeholder={copy.titlePh}
        placeholderTextColor={colors.ink4}
        maxLength={50}
        accessibilityLabel="제목"
      />

      {kind === 'market' ? (
        <>
          <Text style={styles.fieldLabel}>가격 (원)</Text>
          <TextInput
            value={price}
            onChangeText={(v) => setPrice(v.replace(/[^0-9]/g, '').slice(0, 9))}
            style={styles.input}
            placeholder="예) 30000 (0원이면 무료 나눔)"
            placeholderTextColor={colors.ink4}
            keyboardType="number-pad"
            maxLength={9}
            accessibilityLabel="가격"
          />
        </>
      ) : null}

      <Text style={styles.fieldLabel}>사진 (선택 · 최대 10장)</Text>
      <View style={styles.photoRow}>
        {photos.map((uri, i) => (
          <View key={`${i}-${uri.slice(-12)}`} style={styles.photoWrap}>
            <Image source={{ uri }} style={styles.photoThumb} contentFit="cover" transition={100} />
            <PressableScale
              onPress={() => setPhotos((prev) => prev.filter((_, idx) => idx !== i))}
              style={styles.photoRemove}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="사진 삭제">
              <Ionicons name="close" size={14} color={colors.ink} />
            </PressableScale>
          </View>
        ))}
        {photos.length < 10 ? (
          <PressableScale
            onPress={async () => {
              const urls = await pickImages(10 - photos.length);
              if (urls.length) setPhotos((prev) => [...prev, ...urls].slice(0, 10));
            }}
            style={styles.photoAdd}
            accessibilityRole="button"
            accessibilityLabel="사진 추가">
            <Ionicons name="camera-outline" size={22} color={colors.ink3} />
            <Text style={styles.photoAddText}>{photos.length}/10</Text>
          </PressableScale>
        ) : null}
      </View>

      <Text style={styles.fieldLabel}>{copy.bodyLabel}</Text>
      <TextInput
        value={body}
        onChangeText={(t) => {
          setBody(t);
          setFocusTick((n) => n + 1);
        }}
        onFocus={() => setFocusTick((n) => n + 1)}
        style={[styles.input, styles.textarea]}
        placeholder={copy.bodyPh}
        placeholderTextColor={colors.ink4}
        multiline
        maxLength={400}
        accessibilityLabel="내용"
      />
    </BottomSheet>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  safe: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 120 },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  title: { ...type.screenTitle },
  subtitle: { ...type.sub, color: colors.ink3, marginTop: 4 },
  writeBtn: {
    position: 'absolute',
    right: 16,
    bottom: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 52,
    paddingLeft: 12,
    paddingRight: 18,
    borderRadius: radius.pill,
    backgroundColor: colors.lime,
    ...shadow,
    shadowOpacity: 0.32,
    shadowRadius: 16,
  },
  writeText: {
    fontSize: 16.5,
    lineHeight: 22,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: colors.onLime,
  },
  tabBar: { marginBottom: 10 },
  tabItem: { minHeight: 40, paddingHorizontal: 10 },
  tabText: { fontSize: 14 },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    ...type.body,
    color: colors.ink,
    paddingVertical: 0,
    paddingTop: 0,
    paddingBottom: 0,
    lineHeight: 20,
    fontSize: 14.5,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  procBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: 13,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  procBtnOn: {
    backgroundColor: colors.limeDim,
    borderColor: colors.limeLine,
  },
  procBtnText: {
    ...type.chip,
    fontSize: 13.5,
    color: colors.ink2,
  },
  countText: {
    ...type.small,
    color: colors.ink3,
    marginLeft: 'auto',
  },
  subFilter: { padding: 3 },
  subTab: { flex: 1, minHeight: 36, paddingHorizontal: 2 },
  subTabText: { fontSize: 13 },
  empty: { paddingVertical: 40, alignItems: 'center' },
  emptyText: { ...type.sub, color: colors.ink3 },
  card: {
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    gap: 8,
  },
  promoCard: { borderColor: colors.limeLine, backgroundColor: colors.surface2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  author: { ...type.cardTitle, fontSize: 16, flexShrink: 1 },
  meta: { ...type.small, color: colors.ink3, marginTop: 2 },
  mineTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.limeLine,
  },
  mineTagText: { fontSize: 10.5, lineHeight: 14, fontWeight: '700', color: colors.limeInk },
  marketTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.surface3,
    borderWidth: 1,
    borderColor: colors.line2,
  },
  marketTagText: { ...type.small, color: colors.ink2, fontWeight: '700' },
  promoTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.limeLine,
  },
  promoTagText: { ...type.small, color: colors.limeInk, fontWeight: '700' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  price: { ...type.cardTitle, fontSize: 17, color: colors.limeInk, fontWeight: '700' },
  postTitle: { ...type.body, color: colors.ink, fontWeight: '700' },
  postBody: { ...type.sub, color: colors.ink2, lineHeight: 20 },
  actions: { flexDirection: 'row', gap: 16, marginTop: 2 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  actionText: { ...type.small, color: colors.ink4 },
  sheetFoot: {
    ...type.small,
    textAlign: 'center',
    color: colors.ink4,
    marginTop: 2,
  },
  fieldLabel: {
    ...type.chip,
    color: colors.ink,
    fontSize: 15,
    marginTop: 4,
    marginBottom: -4,
  },
  photoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  photoWrap: { width: 78, height: 78 },
  photoThumb: { width: 78, height: 78, borderRadius: radius.md, backgroundColor: colors.surface3 },
  photoRemove: {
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
  photoAdd: {
    width: 78,
    height: 78,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line2,
    borderStyle: 'dashed',
  },
  photoAddText: { ...type.small, color: colors.ink4, fontWeight: '700' },
  postPhotos: { gap: 6, marginTop: 8 },
  postPhotoMain: { width: '100%', aspectRatio: 16 / 10, borderRadius: radius.md, backgroundColor: colors.surface3 },
  postPhotoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  postPhoto: { width: 92, height: 92, borderRadius: radius.md, backgroundColor: colors.surface3 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: {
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
  textarea: {
    minHeight: 96,
    textAlignVertical: 'top',
  },
}));
