import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { AppImage } from '@/components/AppImage';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { BottomSheet } from '@/components/BottomSheet';
import { BrandFoot } from '@/components/BrandFoot';
import { FilterChip, PrimaryButton } from '@/components/Buttons';
import { CommunityFeedRow } from '@/components/CommunityFeedRow';
import { LoginSheet } from '@/components/LoginSheet';
import { PostActionSheet, type ReportTarget } from '@/components/PostActionSheet';
import { PostDetailSheet } from '@/components/PostDetailSheet';
import { PressableScale } from '@/components/PressableScale';
import { ProcessGrid } from '@/components/ProcessGrid';
import { SlidingTabs } from '@/components/SlidingTabs';
import { TabTopHeader, tabTopHeaderContentPadTop } from '@/components/TabTopHeader';
import type { CommunityKind, MarketCategory, Process } from '@/domain/types';
import {
  COMMUNITY_KIND_LABEL,
  isCommunityAnonKind,
  isCommunityKind,
  sortCommunityPopular,
} from '@/domain/community';
import { profileRouteForAuthor } from '@/domain/publicProfile';
import { isReportedHidden } from '@/domain/reports';
import { isBlockedAuthor } from '@/domain/blocking';
import { gridItemWidth } from '@/domain/layout';
import { tabFabScrollPaddingBottom } from '@/domain/plusMenuLayout';
import { useLayout } from '@/hooks/useLayout';
import { useApp, type NewCommunityInput } from '@/store/AppStore';
import { colors, radius, type, themedStyles } from '@/theme/tokens';
import { pickImages } from '@/utils/photoPicker';

type ProcFilter = Process | '전체';
type MarketFilter = MarketCategory | '전체';
/** 커뮤니티 8대 메뉴 — 'all'(전체·인기) 모아보기 피드 + 글쓰기 카테고리 7개 */
type FeedTab = 'all' | CommunityKind;

/** 8대 메뉴 칩 (2026-12-30 승인 시안 `laim-community-8tabs-mock.png`) */
const TABS: { key: FeedTab; label: string; a11y: string }[] = [
  { key: 'all', label: '🔥 전체·인기', a11y: '전체·인기' },
  { key: 'review', label: '💬 현장톡', a11y: '현장톡' },
  { key: 'pay', label: '💰 단가·일당', a11y: '단가·일당' },
  { key: 'warn', label: '⚠️ 주의·미수금', a11y: '주의·미수금' },
  { key: 'sos', label: '🆘 현장 SOS', a11y: '현장 SOS' },
  { key: 'tip', label: '🛠️ 시공 노하우', a11y: '시공 노하우' },
  { key: 'market', label: '🧰 장터·나눔', a11y: '장터·나눔' },
  { key: 'promo', label: '📣 팀·업체 홍보', a11y: '팀·업체 홍보' },
];

/** 글쓰기 카테고리 칩 — '전체·인기'는 모아보기 피드라 글쓰기에서 뺀다 */
const WRITE_KIND_CHIPS: { kind: CommunityKind; label: string }[] = [
  { kind: 'review', label: '💬 현장톡' },
  { kind: 'pay', label: '💰 단가·일당' },
  { kind: 'warn', label: '⚠️ 주의·미수금' },
  { kind: 'sos', label: '🆘 현장 SOS' },
  { kind: 'tip', label: '🛠️ 시공 노하우' },
  { kind: 'market', label: '🧰 장터·나눔' },
  { kind: 'promo', label: '📣 팀·업체 홍보' },
];

const MARKET_CATS: MarketCategory[] = ['남은 자재', '중고 공구', '기타'];

const TAB_COPY: Record<
  CommunityKind,
  {
    bodyLabel: string;
    bodyPh: string;
    titlePh: string;
    empty: string;
  }
> = {
  review: {
    bodyLabel: '내용',
    bodyPh: '현장에서 있었던 일이나 나누고 싶은 이야기를 적어 주세요',
    titlePh: '예) 잠실 현장 타일 반장님 진짜 깔끔하시네요',
    empty: '아직 현장톡이 없어요. 첫 이야기를 올려 보세요.',
  },
  pay: {
    bodyLabel: '내용',
    bodyPh: '공정·지역과 함께 요즘 단가나 일당을 적어 주세요',
    titlePh: '예) 잠실권 목공 일당, 요즘 얼마가 적당해요?',
    empty: '아직 단가·일당 글이 없어요.',
  },
  warn: {
    bodyLabel: '내용',
    bodyPh: '어떤 상황이었는지, 언제·얼마나인지 적어 주세요',
    titlePh: '예) 타일 40평 잔금 3주째 안 들어와요',
    empty: '아직 주의·미수금 사례가 없어요.',
  },
  sos: {
    bodyLabel: '내용',
    bodyPh: '어떤 공정에서 뭐가 막혔는지 적어 주세요. 사진 한 장이면 더 빨라요',
    titlePh: '예) 욕실 타일 줄눈이 계속 튀어요',
    empty: '아직 현장 SOS가 없어요.',
  },
  tip: {
    bodyLabel: '노하우',
    bodyPh: '현장에서 통한 기술이나 순서를 적어 주세요',
    titlePh: '예) 문틀 수평 잡는 순서',
    empty: '아직 이 공정의 시공 노하우가 없어요.',
  },
  market: {
    bodyLabel: '설명',
    bodyPh: '상태, 거래 방식, 거래 지역 등을 적어 주세요',
    titlePh: '예) 레이저 레벨기 중고 팝니다',
    empty: '아직 이 분류의 글이 없어요.',
  },
  promo: {
    bodyLabel: '소개 문구',
    bodyPh: '제공하는 작업이나 서비스, 혜택을 소개해 주세요',
    titlePh: '예) 방부목 · 합판 현장 직배송',
    empty: '아직 팀·업체 홍보가 없어요.',
  },
};

function isFeedTab(v: unknown): v is FeedTab {
  return v === 'all' || isCommunityKind(v);
}

/** 커뮤니티 — 전체·인기 · 현장톡 · 단가·일당 · 주의·미수금 · 현장 SOS · 시공 노하우 · 장터·나눔 · 팀·업체 홍보 8대 메뉴 */
export default function CommunityScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const layout = useLayout();
  /** 2열 이상(폴드 펼침·태블릿)이면 피드를 그리드로 — 휴대폰은 지금 그대로 한 줄 피드 */
  const grid = layout.columns > 1;
  const cardW = gridItemWidth(layout, 12);
  const params = useLocalSearchParams<{ tab?: string; t?: string; w?: string }>();
  const { state, mode, blocked, myReports, notify, refreshCommunity, toggleCommunityLike, addCommunityPost } = useApp();
  const [tab, setTab] = useState<FeedTab>(isFeedTab(params.tab) ? params.tab : 'all');
  const [loginOpen, setLoginOpen] = useState(false);
  const [procFilter, setProcFilter] = useState<ProcFilter>('전체');
  const [marketCat, setMarketCat] = useState<MarketFilter>('전체');
  const [query, setQuery] = useState('');
  const [procSheetOpen, setProcSheetOpen] = useState(false);
  const [writeOpen, setWriteOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  /** 목록에서 누른 글 — 새 화면으로 넘어가지 않고 아래에서 올라오는 시트로 보여 준다 */
  const [sheetPostId, setSheetPostId] = useState<string | null>(null);

  // 시트에서 공개 프로필 같은 다른 화면으로 넘어갈 때: 시트를 먼저 내린 뒤 화면을 넘긴다
  const navigateFromSheet = useCallback(
    (route: string) => {
      setSheetPostId(null);
      setTimeout(() => router.push(route as never), 240);
    },
    [router],
  );

  // 홈 '더보기' → /community?tab=market|promo|review|tip 로 들어오면 그 탭으로 연다
  useEffect(() => {
    if (isFeedTab(params.tab)) setTab(params.tab);
  }, [params.tab, params.t]);

  // 실서버 모드: 탭에 들어올 때 서버 커뮤니티 글 · 댓글 수 · 내 신고 내역을 다시 불러온다
  useFocusEffect(
    useCallback(() => {
      if (mode === 'live') void refreshCommunity();
    }, [mode, refreshCommunity]),
  );

  // 글쓰기 FAB(WriteFab) → /community?w=... 로 들어오면 글쓰기 시트를 바로 연다 (체험 모드는 LoginSheet, 같은 값으로 반복 열지 않는다)
  const lastWriteReq = useRef<string | null>(null);
  useEffect(() => {
    const w = params.w;
    if (!w || lastWriteReq.current === w) return;
    lastWriteReq.current = w;
    if (mode === 'live') setWriteOpen(true);
    else setLoginOpen(true);
  }, [params.w, mode]);

  const posts = useMemo(() => {
    // 내가 신고한 글은 내 화면에서 바로 숨긴다 (관리자가 기각하면 다시 보인다)
    // 차단은 서버 계정 id(user_blocks) 가 있으면 id 로, 체험 차단은 이름으로 거른다
    let list = state.community.filter(
      (p) => !isBlockedAuthor(blocked, p) && !isReportedHidden(myReports, 'community', p.id),
    );
    if (tab !== 'all') list = list.filter((p) => p.kind === tab);
    if (tab === 'market') {
      if (marketCat !== '전체') list = list.filter((p) => p.marketCategory === marketCat);
    } else if (tab === 'tip' && procFilter !== '전체') {
      list = list.filter((p) => p.process === procFilter);
    }
    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter((p) =>
        [p.title, p.body, p.author, p.process, p.sponsor, p.marketCategory].some((v) =>
          (v ?? '').toLowerCase().includes(q),
        ),
      );
    }
    // 전체·인기 = 좋아요·댓글 가중 + 최신 글 가산으로 정렬한 모아보기 피드
    const sorted = tab === 'all' ? sortCommunityPopular(list) : [...list].sort((a, b) => b.createdAt - a.createdAt);
    // 거래완료 글은 아래로 — 거래중인 글이 먼저 보인다
    return [...sorted].sort((a, b) => Number(!!a.closed) - Number(!!b.closed));
  }, [state.community, blocked, myReports, tab, marketCat, procFilter, query]);

  const selectProc = (p: ProcFilter) => {
    setProcFilter(p);
  };

  const handleWrite = async (input: NewCommunityInput) => {
    try {
      await addCommunityPost(input);
    } catch (err) {
      notify(err instanceof Error ? err.message : '글을 올리지 못했어요. 잠시 후 다시 시도해 주세요.');
      return;
    }
    // 방금 올린 글이 보고 있는 필터·탭에 가려지지 않게
    if (input.kind === 'market') {
      if (marketCat !== '전체' && input.marketCategory && marketCat !== input.marketCategory) setMarketCat('전체');
    } else if (input.kind === 'tip' && procFilter !== '전체' && procFilter !== input.process) {
      setProcFilter('전체');
    }
    if (tab !== 'all' && tab !== input.kind) setTab(input.kind);
    setWriteOpen(false);
  };

  const emptyText = query.trim()
    ? '검색 결과가 없어요.'
    : tab === 'all'
      ? '아직 올라온 글이 없어요.'
      : TAB_COPY[tab].empty;

  const initialWriteKind: CommunityKind = tab === 'all' ? 'review' : tab;

  return (
    <View style={[styles.root, layout.navWidth > 0 && { paddingLeft: layout.navWidth }]}>
      <SafeAreaView edges={['top']} style={styles.safe}>
        <ScrollView
          contentContainerStyle={[
            styles.content,
            {
              width: '100%',
              maxWidth: layout.gridMax,
              alignSelf: 'center',
              paddingHorizontal: layout.gutter,
              paddingTop: tabTopHeaderContentPadTop(6),
              paddingBottom: tabFabScrollPaddingBottom(insets.bottom),
            },
          ]}
          showsVerticalScrollIndicator={false}>
          {/* 상단 가로 스크롤 칩 8개 — 전체·인기 · 현장톡 · 단가·일당 · 주의·미수금 · 현장 SOS · 시공 노하우 · 장터·나눔 · 팀·업체 홍보 */}
          <SlidingTabs<FeedTab>
            options={TABS.map((t) => ({ key: t.key, label: t.label, accessibilityLabel: t.a11y }))}
            value={tab}
            onChange={(k) => setTab(k)}
            scrollable
            gap={6}
            style={styles.tabBar}
            tabStyle={styles.tabItem}
            textStyle={styles.tabText}
          />

          {/* 커뮤니티 검색 + 글쓰기 — 2026-12-31 글쓰기 FAB 이 오브 퀵 액션으로 통일되며 글쓰기 입구를 이 줄 오른쪽에 두었다
              (넓은 화면에서는 검색칸·버튼이 끝까지 늘지 않게 560 으로 묶는다) */}
          <View style={[styles.searchRowWrap, !layout.phone && styles.wideCap]}>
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
            </View>
            <PressableScale
              onPress={() => (mode === 'live' ? setWriteOpen(true) : setLoginOpen(true))}
              haptic="selection"
              pressedScale={0.95}
              style={styles.writeBtn}
              accessibilityRole="button"
              accessibilityLabel="커뮤니티 글쓰기">
              <Ionicons name="create-outline" size={17} color={colors.onLime} />
              <Text style={styles.writeBtnText}>글쓰기</Text>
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
          ) : tab === 'tip' ? (
            <View style={styles.filterRow}>
              <PressableScale
                onPress={() => setProcSheetOpen(true)}
                style={[styles.procBtn, procFilter !== '전체' && styles.procBtnOn]}
                accessibilityRole="button"
                accessibilityLabel={`${procFilter} · 공정 선택`}>
                <Text style={[styles.procBtnText, procFilter !== '전체' && { color: colors.limeInk }]}>
                  {procFilter} · 공정 선택
                </Text>
                <Ionicons name="chevron-down" size={16} color={procFilter !== '전체' ? colors.limeInk : colors.ink3} />
              </PressableScale>
              <Text style={styles.countText}>{posts.length}개</Text>
            </View>
          ) : (
            <View style={styles.filterRow}>
              <Text style={styles.countText}>{posts.length}개</Text>
            </View>
          )}

          {posts.length === 0 ? (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>{emptyText}</Text>
            </View>
          ) : null}

          <View style={[grid ? styles.feedGrid : styles.feedList, { marginTop: 12 }]}>
            {posts.map((p) => (
              <View key={p.id} style={grid ? { width: cardW } : undefined}>
                <CommunityFeedRow
                  post={p}
                  showKind={tab === 'all'}
                  onPress={() => setSheetPostId(p.id)}
                  onPressAuthor={
                    profileRouteForAuthor(p.authorId, p.anon)
                      ? () => router.push(profileRouteForAuthor(p.authorId, p.anon) as never)
                      : undefined
                  }
                  onToggleLike={() => toggleCommunityLike(p.id)}
                  onMore={() =>
                    setReportTarget({
                      id: p.id,
                      author: p.author,
                      userId: p.authorId,
                      targetType: 'community',
                      label: p.title,
                    })
                  }
                />
              </View>
            ))}
          </View>

          <BrandFoot />
        </ScrollView>
      </SafeAreaView>

      {/* 고정 상단 헤더 — 홈처럼 LAIM 워드마크·호흡 점 + 알림 종·마이 아이콘 (스크롤해도 제자리) */}
      <TabTopHeader topInset={insets.top} backdrop />

      <PostActionSheet target={reportTarget} onClose={() => setReportTarget(null)} />

      {/* 글 상세 시트 — 목록에서 글을 누르면 아래에서 올라온다 (페이지 이동 없음) */}
      <PostDetailSheet postId={sheetPostId} onClose={() => setSheetPostId(null)} onNavigate={navigateFromSheet} />

      {/* 공정 선택 바텀시트 (시공 노하우) */}
      <BottomSheet
        visible={procSheetOpen}
        onClose={() => setProcSheetOpen(false)}
        title="공정 선택"
        subtitle="공정을 고르면 그 공정의 글만 모아 보여요">
        <ProcessGrid
          selected={[procFilter]}
          includeAll
          onToggle={(p) => {
            selectProc(p as ProcFilter);
            setProcSheetOpen(false);
          }}
        />
        <Text style={styles.sheetFoot}>선택한 공정의 글만 보여요 · 언제든 다시 바꿀 수 있어요</Text>
      </BottomSheet>

      {/* 글쓰기 바텀시트 — 카테고리 7개 중 고르고, 익명은 현장톡·단가·일당·주의·미수금에서만 */}
      <WriteSheet
        visible={writeOpen}
        initialKind={initialWriteKind}
        initialProcess={tab === 'tip' && procFilter !== '전체' ? procFilter : undefined}
        onClose={() => setWriteOpen(false)}
        onSubmit={handleWrite}
      />
      <LoginSheet
        visible={loginOpen}
        aboveDock
        onClose={() => setLoginOpen(false)}
        onDone={() => {
          setLoginOpen(false);
          router.replace('/home');
        }}
      />
    </View>
  );
}

/* ───────────────────────── 글쓰기 시트 ───────────────────────── */

function WriteSheet({
  visible,
  initialKind,
  initialProcess,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  initialKind: CommunityKind;
  initialProcess?: Process;
  onClose: () => void;
  onSubmit: (input: NewCommunityInput) => void | Promise<void>;
}) {
  const [kind, setKind] = useState<CommunityKind>(initialKind);
  const [anon, setAnon] = useState(isCommunityAnonKind(initialKind));
  const [process, setProcess] = useState<Process | undefined>(initialProcess);
  const [marketCat, setMarketCat] = useState<MarketCategory>('남은 자재');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [price, setPrice] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  /** 글쓰다 키보드에 가리지 않게 시트를 아래로 스크롤시키는 트리거 */
  const [focusTick, setFocusTick] = useState(0);

  const copy = TAB_COPY[kind];
  const anonAllowed = isCommunityAnonKind(kind);
  const needsProcess = kind === 'tip';

  // 시트를 열 때마다 새 폼으로 시작한다
  useEffect(() => {
    if (visible) {
      setKind(initialKind);
      setAnon(isCommunityAnonKind(initialKind));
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
  }, [visible, initialKind]);

  const priceNum = price.length > 0 ? Number(price) : NaN;
  const valid =
    title.trim().length > 0 &&
    body.trim().length > 0 &&
    (kind === 'market'
      ? Number.isFinite(priceNum) && priceNum >= 0
      : needsProcess
        ? !!process
        : true);

  const pickKind = (k: CommunityKind) => {
    setKind(k);
    // 익명 토글은 익명 가능 카테고리에서만 — 바꿀 때 그 카테고리 기본값(켜짐)으로 맞춘다
    setAnon(isCommunityAnonKind(k));
  };

  const submit = () => {
    if (!valid || busy) return;
    setBusy(true);
    Promise.resolve(
      onSubmit({
        kind,
        process: needsProcess ? process : undefined,
        marketCategory: kind === 'market' ? marketCat : undefined,
        title: title.trim(),
        body: body.trim(),
        price: kind === 'market' ? priceNum : undefined,
        photos,
        anon: anonAllowed ? anon : undefined,
      }),
    )
      .catch(() => {})
      .finally(() => setBusy(false));
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="글쓰기"
      subtitle="카테고리를 고르고 내용을 적으면 바로 올라가요"
      scrollToEndKey={focusTick}
      footer={
        <PrimaryButton
          label={busy ? '올리는 중…' : `‘${COMMUNITY_KIND_LABEL[kind]}’에 올리기`}
          icon="paper-plane-outline"
          onPress={submit}
          disabled={!valid || busy}
        />
      }>
      <Text style={styles.fieldLabel}>카테고리 (필수 · 1개)</Text>
      <View style={styles.chipRow}>
        {WRITE_KIND_CHIPS.map((c) => (
          <FilterChip key={c.kind} label={c.label} active={kind === c.kind} onPress={() => pickKind(c.kind)} />
        ))}
        <Text style={styles.kindHint}>‘전체·인기’는 모아보기 피드라 골라서 올릴 수 없어요</Text>
      </View>

      {anonAllowed ? (
        <View style={styles.anonCard}>
          <View style={styles.anonIcon}>
            <Ionicons name="eye-off-outline" size={18} color={colors.limeInk} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.anonTitle}>익명으로 올리기</Text>
            <Text style={styles.anonSub}>
              {process ? `이름 대신 ‘익명의 ${process} 작업자’로 보여요` : '이름 대신 ‘익명의 현장 작업자’로 보여요'}
            </Text>
          </View>
          <Switch
            value={anon}
            onValueChange={setAnon}
            trackColor={{ false: colors.surface3, true: colors.lime }}
            thumbColor={anon ? colors.onLime : '#FFFFFF'}
            ios_backgroundColor={colors.surface3}
            accessibilityLabel="익명으로 올리기"
          />
        </View>
      ) : null}

      {kind === 'warn' ? (
        <Text style={styles.kindHint}>사실 확인 전까지 ‘팩트체크 중’으로 표시돼요</Text>
      ) : null}

      {kind === 'market' ? (
        <>
          <Text style={styles.fieldLabel}>분류 선택 (필수)</Text>
          <View style={styles.chipRow}>
            {MARKET_CATS.map((c) => (
              <FilterChip key={c} label={c} active={marketCat === c} onPress={() => setMarketCat(c)} />
            ))}
          </View>
        </>
      ) : null}

      {needsProcess ? (
        <>
          <Text style={styles.fieldLabel}>공정 선택 (필수)</Text>
          <ProcessGrid layout="row" selected={process ? [process] : []} onToggle={(p) => setProcess(p as Process)} />
        </>
      ) : null}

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
            <AppImage source={uri} tier="thumb" style={styles.photoThumb} transition={100} />
            <PressableScale
              onPress={() => setPhotos((prev) => prev.filter((_, idx) => idx !== i))}
              style={styles.photoRemove}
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
  /** 넓은 화면에서 검색칸이 화면 끝까지 늘지 않게 하는 최대 폭 */
  wideCap: { maxWidth: 560 },
  feedList: { gap: 8 },
  /** 폴드 펼침·태블릿 피드 — 2열/3열 카드 그리드 (카드 폭은 화면 폭에서 계산해 넣는다) */
  feedGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'flex-start' },
  tabBar: { marginBottom: 10 },
  tabItem: { minHeight: 38, paddingHorizontal: 12 },
  tabText: { fontSize: 13.5 },
  searchRowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  searchRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  /** 커뮤니티 글쓰기 — WriteSheet(8대 메뉴 글쓰기 시트)를 바로 연다 */
  writeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.lime,
  },
  writeBtnText: { ...type.chip, fontSize: 14, color: colors.onLime, fontWeight: '800' },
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
    borderColor: colors.cardBorder,
  },
  procBtnOn: {
    backgroundColor: colors.limeDim,
    borderColor: colors.cardAccent,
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
  kindHint: {
    ...type.small,
    color: colors.ink4,
    fontSize: 12,
  },
  anonCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  anonIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.cardAccent,
  },
  anonTitle: {
    ...type.body,
    color: colors.ink,
    fontWeight: '800',
    fontSize: 15,
  },
  anonSub: {
    ...type.small,
    color: colors.ink3,
    marginTop: 1,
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
    borderColor: colors.cardBorder2,
    borderStyle: 'dashed',
  },
  photoAddText: { ...type.small, color: colors.ink4, fontWeight: '700' },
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
