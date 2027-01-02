import React, { useCallback, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import { Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { apiOpsTicket, apiVendorAppTicket, getStoredToken } from '@/api/client';
import { Avatar } from '@/components/Avatar';
import { BizBadge, LevelBadge, RoleBadge } from '@/components/Badges';
import { LightGlassFill } from '@/components/LightGlass';
import { PressableScale } from '@/components/PressableScale';
import { tabTopHeaderContentPadTop } from '@/components/TabTopHeader';
import { TempGauge } from '@/components/TempGauge';
import { LEVELS, levelOf, levelSpec, nextLevelInfo } from '@/domain/levels';
import { MY_ACTIVITY_TILES, myActivityTileSub } from '@/domain/mySettings';
import { shopOrderTileSub } from '@/domain/shopOrders';
import { useShopOrdersOpen } from '@/store/ShopOrdersStore';
import { loadShopOrders } from '@/utils/shop';
import { tabFabScrollPaddingBottom } from '@/domain/plusMenuLayout';
import { useLayout } from '@/hooks/useLayout';
import type { LevelMetrics } from '@/domain/types';
import { useApp } from '@/store/AppStore';
import { colors, getThemeSkin, isLightSkin, radius, type, useThemedStyles, useThemeVersion } from '@/theme/tokens';
import type { ThemePref } from '@/theme/tokens';

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

export interface MyPanelProps {
  /** 'screen' = /(tabs)/my 탭 화면 · 'sheet' = 헤더 마이 아이콘으로 연 오버레이 시트 안 */
  variant?: 'screen' | 'sheet';
  /** 다른 화면으로 이동 — 시트에서는 오버레이를 먼저 닫고 이동하도록 호스트가 감싼다 */
  onNavigate?: (action: () => void) => void;
  /** 로그인 시트 열기 (체험 모드 로그인 카드) */
  onOpenLogin?: () => void;
  /** 프로필 카드를 누르면 「내 프로필 · 설정」 카드를 연다 — 호스트가 오버레이를 닫거나 카드를 여는 걸 감싼다 */
  onOpenSettings?: () => void;
  /** 「내 주문」 타일을 누르면 자재 편집샵 주문/견적 요청 내역 시트(ShopOrdersSheet)를 연다 — 호스트가 연다 */
  onOpenOrders?: () => void;
}

/**
 * 마이 내용 — /(tabs)/my 탭 화면과 헤더 마이 아이콘 오버레이 시트가 함께 쓴다 (2026-12-28 분리).
 * 시트 안에서는 로그인 같은 모달을 호스트가 이어서 열고, 화면 이동은 오버레이를 닫은 뒤에 한다.
 *
 * 2026-12-30 개편: 본문은 내 정보·내 활동·목록 중심으로 두고, 계정 일(프로필 편집·약관·문의·초기화·탈퇴·로그아웃)은
 * 프로필 카드를 누르면 열리는 「내 프로필 · 설정」 카드(SettingsSheet)로 옮겼다.
 */
export function MyPanel({ variant = 'screen', onNavigate, onOpenLogin, onOpenSettings, onOpenOrders }: MyPanelProps) {
  // 스킨이 바뀌면 스타일 객체를 새로 만들어 JSX 가 확실히 다시 그려지게 한다 (useThemeVersion 구독 포함)
  const styles = useThemedStyles(makeStyles);
  // 2027-01-02 C안 — 라이트(white-lime): 진짜 유리 카드 + 부가 문구를 덜어 낸 마이 화면 (다크는 그대로)
  const light = isLightSkin(useThemeVersion());
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const layout = useLayout();
  const { state, mode, regulars, notify, themeSkin, themePref, setThemePref } = useApp();
  const me = state.me;
  const sheet = variant === 'sheet';
  /** 지금 켜져 있는 화면 테마 — 고른 값이 있으면 그 값, 없으면 서버 스킨을 따른다(white-lime=라이트, 그 외=다크) */
  const currentPref: ThemePref = themePref ?? (themeSkin === 'white-lime' ? 'light' : 'dark');
  /** 시트에서는 오버레이를 먼저 닫고 이동하도록 호스트가 감싼다 */
  const navigate = (action: () => void) => (onNavigate ? onNavigate(action) : action());
  /** 「내 주문」 타일 부제 — 기기에 저장된 자재 편집샵 주문/견적 요청 건수 (2027-01-02) */
  const [shopOrderCount, setShopOrderCount] = useState(0);
  const ordersSheetOpen = useShopOrdersOpen();
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      loadShopOrders()
        .then((list) => {
          if (alive) setShopOrderCount(list.length);
        })
        .catch(() => {});
      return () => {
        alive = false;
      };
    }, [ordersSheetOpen]),
  );
  const reviewsCount = React.useMemo(
    () => state.rooms.reduce(
      (n, r) => n + r.messages.filter((m) => m.kind === 'review' && m.review?.direction === 'to-me').length,
      0,
    ),
    [state.rooms],
  );

  const metrics: LevelMetrics = useMemo(
    () => ({
      temp: me.temp,
      completedJobs: me.completedJobs,
      rehires: me.rehires,
      tagsCount: me.tagsReceived.length,
      noShows: 0,
    }),
    [me],
  );
  const myLevel = levelOf(metrics);
  const next = nextLevelInfo(metrics);
  const nextSpec = next.next;
  /** 이름 옆 회원 유형 칩 — 아래 라임 역할 배지와 같은 말이면(예: 건축가·설계자) 두 번 보이므로 숨긴다 */
  const accountTypeLabel = me.accountType || '작업자';
  const showAccountType = accountTypeLabel !== me.role;
  /** '메이커 등급' 섹션 — 기본은 접힘, 헤더를 누르면 5단계 설명이 펼쳐진다 */
  const [levelOpen, setLevelOpen] = useState(false);

  const tagCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of me.tagsReceived) map.set(t, (map.get(t) ?? 0) + 1);
    return Array.from(map.entries()).map(([tag, count]) => ({ tag, count }));
  }, [me.tagsReceived]);

  /** 내 활동 · 목록 카드 타일 부제에 넣는 지금 숫자 */
  const tileSubCtx = useMemo(
    () => ({ reviewsCount, tagsCount: me.tagsReceived.length, regularsCount: regulars.length }),
    [reviewsCount, me.tagsReceived.length, regulars.length],
  );

  // 앱에 로그인된 관리자면 1회용 티켓(60초)을 받아 콘솔에 그대로 입장시킨다.
  // 티켓을 못 받으면 예전처럼 콘솔 로그인 화면으로 보낸다.
  const openAdminConsole = async () => {
    let entryPath = '/ops-k9m2/';
    const token = getStoredToken();
    if (token) {
      try {
        const res = await apiOpsTicket(token);
        if (res.ticket) entryPath = `/ops-k9m2/#t=${encodeURIComponent(res.ticket)}`;
      } catch {
        /* 티켓 발급 실패 → 기존 콘솔 로그인 화면으로 폴백 */
      }
    }
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.location) {
        window.location.assign(entryPath);
      }
      return;
    }
    Linking.openURL(`https://laim.co.kr${entryPath}`).catch(() => {
      notify('관리자 콘솔을 열 수 없어요.');
    });
  };

  /**
   * 업체(공급사) 담당자 — 앱 로그인 세션으로 1회용 티켓(60초)을 받아 업체 콘솔(`/vendor/#t=…`)에 바로 들어간다 (2027-01-02 · 0047).
   *  · 티켓을 못 받으면 예전처럼 업체 콘솔 로그인 화면으로 보낸다.
   */
  const openVendorConsole = async () => {
    let entryPath = '/vendor/';
    const token = getStoredToken();
    if (token) {
      try {
        const res = await apiVendorAppTicket(token);
        if (res.ticket) entryPath = `/vendor/#t=${encodeURIComponent(res.ticket)}`;
      } catch {
        /* 티켓 발급 실패 → 업체 콘솔 로그인 화면으로 폴백 */
      }
    }
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.location) {
        window.location.assign(entryPath);
      }
      return;
    }
    Linking.openURL(`https://laim.co.kr${entryPath}`).catch(() => {
      notify('업체 콘솔을 열 수 없어요.');
    });
  };

  /** 이 줄이 관리자 콘솔인지 업체 콘솔인지 — 관리자면 관리자 콘솔, 아니면(업체 담당자) 업체 콘솔 */
  const isVendorConsole = !(me.isAdmin === true) && me.isVendor === true;

  return (
    <ScrollView
      contentContainerStyle={[
        styles.content,
        sheet && styles.contentSheet,
        // 넓은 화면(탭 화면): 내용을 760 읽기 단에 가운데로 모으고 여백을 넓힌다 (휴대폰·시트 안은 그대로)
        !sheet && {
          width: '100%',
          maxWidth: layout.contentMax,
          alignSelf: 'center',
          paddingHorizontal: layout.gutter,
        },
        sheet
          ? { paddingTop: 0, paddingBottom: 8 }
          : { paddingTop: tabTopHeaderContentPadTop(8), paddingBottom: tabFabScrollPaddingBottom(insets.bottom) },
      ]}
      showsVerticalScrollIndicator={false}>
      <Text style={styles.title}>마이</Text>

        {/* 현장 노트 입구 (2026-12-30) — 맨 위 「내 현장」 · 「내 달력」 · 「내 지갑」 · 「내 주문」 네 칸 (진짜 화면으로 이동)
            2027-01-02: 같은 줄 끝에 「내 주문」 — 자재 편집샵 주문/견적 요청 내역 시트를 연다 */}
        <View style={styles.quickTiles}>
          <PressableScale
            onPress={() => navigate(() => router.push('/site' as never))}
            haptic="light"
            style={[styles.quickTileCol, styles.quickTileCard]}
            accessibilityRole="button"
            accessibilityLabel="내 현장, 현장 노트 열기">
            {light ? <LightGlassFill radius={20} /> : null}
            <View style={[styles.quickIconBox, light && styles.quickIconBoxL]}>
              {light ? (
                <Ionicons name="business-outline" size={23} color={colors.ink} />
              ) : (
                <Ionicons name="business-outline" size={21} color={colors.limeInk} />
              )}
            </View>
            <Text style={styles.quickTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>내 현장</Text>
            {light ? null : <Text style={styles.quickSub} numberOfLines={2}>현장 노트 · 3D</Text>}
          </PressableScale>
          <PressableScale
            onPress={() => navigate(() => router.push('/site/calendar' as never))}
            haptic="light"
            style={[styles.quickTileCol, styles.quickTileCard]}
            accessibilityRole="button"
            accessibilityLabel="내 달력, 내 현장 일정 모아보기">
            {light ? <LightGlassFill radius={20} /> : null}
            <View style={[styles.quickIconBox, light && styles.quickIconBoxL]}>
              {light ? (
                <Ionicons name="calendar-outline" size={23} color={colors.ink} />
              ) : (
                <Ionicons name="calendar-outline" size={21} color={colors.limeInk} />
              )}
            </View>
            <Text style={styles.quickTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>내 달력</Text>
            {light ? null : <Text style={styles.quickSub} numberOfLines={2}>일정 모아보기</Text>}
          </PressableScale>
          <PressableScale
            onPress={() => navigate(() => router.push('/wallet' as never))}
            haptic="light"
            style={[styles.quickTileCol, styles.quickTileCard]}
            accessibilityRole="button"
            accessibilityLabel="내 지갑, 받을 돈과 나갈 돈·내 일당">
            {light ? <LightGlassFill radius={20} /> : null}
            <View style={[styles.quickIconBox, light && styles.quickIconBoxL]}>
              {light ? (
                <Ionicons name="wallet-outline" size={23} color={colors.ink} />
              ) : (
                <Ionicons name="wallet-outline" size={21} color={colors.limeInk} />
              )}
            </View>
            <Text style={styles.quickTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>내 지갑</Text>
            {light ? null : <Text style={styles.quickSub} numberOfLines={2}>받을 돈 · 나갈 돈</Text>}
          </PressableScale>
          <PressableScale
            onPress={() => onOpenOrders?.()}
            haptic="light"
            style={[styles.quickTileCol, styles.quickTileCard]}
            accessibilityRole="button"
            accessibilityLabel="내 주문, 자재 편집샵 주문과 견적 요청 내역">
            {light ? <LightGlassFill radius={20} /> : null}
            <View style={[styles.quickIconBox, light && styles.quickIconBoxL]}>
              {light ? (
                <Ionicons name="receipt-outline" size={23} color={colors.ink} />
              ) : (
                <Ionicons name="receipt-outline" size={21} color={colors.limeInk} />
              )}
            </View>
            <Text style={styles.quickTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>내 주문</Text>
            {light ? null : <Text style={styles.quickSub} numberOfLines={2}>{shopOrderTileSub(shopOrderCount)}</Text>}
          </PressableScale>
        </View>

        {/* 체험 모드일 때 — 로그인 · 회원가입 바로가기 */}
        {mode === 'demo' ? (
          <PressableScale
            onPress={() => onOpenLogin?.()}
            style={[styles.loginCard, light && styles.loginCardL]}
            haptic="medium"
            accessibilityRole="button"
            accessibilityLabel="로그인, 회원가입">
            {/* C안 `.banner` — 차콜 세로 그라데이션(#35414B→#262F37) · 위쪽 55% 얕은 광택 · 쿨 그림자 */}
            {light ? (
              <>
                <LinearGradient
                  pointerEvents="none"
                  colors={['#35414B', '#262F37']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 0, y: 1 }}
                  style={[StyleSheet.absoluteFill, styles.loginCardFill]}
                />
                <LinearGradient
                  pointerEvents="none"
                  colors={['rgba(255,255,255,0.10)', 'rgba(255,255,255,0)']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 0, y: 1 }}
                  style={styles.loginCardGloss}
                />
              </>
            ) : null}
            <View style={{ flex: 1 }}>
              <Text style={styles.loginTitle}>로그인 · 회원가입</Text>
              {/* C안 — 라이트에서는 배너 설명문을 덜어 낸다 (다크는 그대로) */}
              {light ? null : (
                <Text style={styles.loginSub}>휴대폰 번호로 가입하면 올린 글이 실제로 올라가요</Text>
              )}
            </View>
            <Ionicons name="arrow-forward" size={light ? 20 : 18} color={colors.onLime} />
          </PressableScale>
        ) : null}

        {/* 통합 계정 프로필 — 누르면 「내 프로필 · 설정」 카드가 열리고 첫 줄 「프로필 편집」 으로 닿는다 (2026-12-30) */}
        <PressableScale
          onPress={() => onOpenSettings?.()}
          haptic="light"
          style={[styles.profileCard, light && styles.profileCardL]}
          accessibilityRole="button"
          accessibilityLabel="프로필과 설정 열기">
          {/* C안 — 라이트는 진짜 유리 카드(GlassView/폴백). 다크·밝은 미스트는 그대로 */}
          {light ? (
            <LightGlassFill radius={24} />
          ) : currentPref === 'light' ? (
            <LinearGradient
              pointerEvents="none"
              colors={['rgba(255,255,255,0)', 'rgba(240,243,246,0.60)', 'rgba(226,232,238,0.85)']}
              locations={[0.3, 0.78, 1]}
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          <View>
            <Avatar initial={me.initial} size={58} highlight uri={me.photoUri} />
            <View style={[styles.avatarCam, light && styles.avatarCamL]}>
              <Ionicons name="camera" size={12} color={colors.onLime} />
            </View>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={styles.nameRow}>
              <Text style={styles.name} numberOfLines={1}>
                {me.name}
              </Text>
              {showAccountType ? (
                <View style={[styles.unified, light && styles.unifiedL]}>
                  <Text style={styles.unifiedText}>{accountTypeLabel}</Text>
                </View>
              ) : null}
            </View>
            {/* C안 — 라이트에서는 프로필 부제(동네·공정·경력)와 칩 3개(등급·역할·휴대폰)를 덜어 낸다 */}
            {light ? null : (
              <Text style={styles.profileSub} numberOfLines={1}>
                {me.dong} · {me.processes.join(' · ')} · 경력 {me.careerYears}년
              </Text>
            )}
            {light ? null : (
              <View style={styles.profileBadges}>
                <LevelBadge level={myLevel} size="sm" />
                <RoleBadge role={me.role} compact />
                {me.verifiedPhone ? (
                  <View style={styles.phoneBadge}>
                    <Text style={styles.phoneBadgeText}>휴대폰 인증</Text>
                  </View>
                ) : null}
                {me.verifiedBiz ? <BizBadge compact /> : null}
                <Text style={styles.responseText}>응답률 {me.responseRate}%</Text>
              </View>
            )}
          </View>
          <Ionicons name="chevron-forward" size={18} color={light ? colors.ink3 : colors.ink4} />
        </PressableScale>

        {/* 신뢰도 + 등급 진행바 */}
        <View style={[styles.tempCard, light && styles.tempCardL]}>
          {light ? <LightGlassFill radius={24} /> : null}
          <View style={styles.tempTop}>
            <View style={{ flex: 1 }}>
              <Text style={styles.tempLabel}>신뢰도</Text>
              <View style={styles.tempValueRow}>
                <Text style={styles.tempValue}>{me.temp.toFixed(1)}</Text>
                <LevelBadge level={myLevel} />
              </View>
            </View>
            <View style={styles.levelPath}>
              <Text style={styles.levelPathText}>
                {light ? `Lv.${next.current.lv}` : `Lv.${next.current.lv} ${next.current.ko}`}
              </Text>
              {/* C안 — 라이트에서는 '프로 →' 다음 등급 안내를 덜어 낸다 (다크는 그대로) */}
              {light ? null : (
                <>
                  <Text style={styles.levelPathArrow}>→</Text>
                  <Text style={styles.levelPathNext}>
                    {nextSpec ? `Lv.${nextSpec.lv} ${nextSpec.ko}` : '최고 등급'}
                  </Text>
                </>
              )}
            </View>
          </View>

          <TempGauge temp={me.temp} />

          <View style={[styles.progressBox, light && styles.progressBoxL]}>
            <View style={styles.progressHead}>
              <Text style={styles.progressLabel}>
                {light
                  ? nextSpec
                    ? `${nextSpec.ko}까지`
                    : '등급 진행률'
                  : nextSpec
                    ? `${nextSpec.ko} 등급 진행률`
                    : '등급 진행률'}
              </Text>
              <Text style={styles.progressPct}>{Math.round(next.progress * 100)}%</Text>
            </View>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.round(next.progress * 100)}%` }]} />
            </View>
            {/* C안 — 라이트에서는 "프로까지 작업 2건 · 신뢰도 12.2 남았어요"를 덜어 낸다 */}
            {light ? null : <Text style={styles.progressSummary}>{next.summary}</Text>}
          </View>

          <View style={styles.statRow}>
            <Stat label="완료 작업" value={`${me.completedJobs}건`} />
            <Stat label="재호출" value={`${me.rehires}회`} />
            <Stat label="받은 평판" value={`${me.tagsReceived.length}개`} />
            <Stat label="노쇼" value="0건" />
          </View>
        </View>

        {/* 화면 테마 — [다크 | 라이트] (2027-01-01 대표님 지시) · 누르면 바로 저장되고 앱 전체가 즉시 바뀐다 */}
        <View style={[styles.themeCard, currentPref === 'light' && styles.themeCardLight, light && styles.themeCardGlass]}>
          {light ? <LightGlassFill radius={22} /> : null}
          <View style={styles.themeLabelWrap}>
            <View style={styles.themeIconBox}>
              <Ionicons
                name={currentPref === 'light' ? 'sunny-outline' : 'moon-outline'}
                size={18}
                color={colors.limeInk}
              />
            </View>
            <View style={{ flexShrink: 1 }}>
              <Text style={styles.themeLabel}>화면 테마</Text>
              <Text style={styles.themeSub}>이 기기에 저장돼요</Text>
            </View>
          </View>
          <View style={styles.themeSeg} accessibilityRole="tablist">
            {(['dark', 'light'] as const).map((pref) => {
              const on = currentPref === pref;
              return (
                <PressableScale
                  key={pref}
                  onPress={() => {
                    if (!on) setThemePref(pref);
                  }}
                  haptic="selection"
                  pressedScale={0.95}
                  style={[styles.themeOpt, on && styles.themeOptOn]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={pref === 'dark' ? '화면 테마 다크' : '화면 테마 라이트'}>
                  <Text style={[styles.themeOptText, on && styles.themeOptTextOn]}>
                    {pref === 'dark' ? '다크' : '라이트'}
                  </Text>
                </PressableScale>
              );
            })}
          </View>
        </View>

        {/* 받은 평판 */}
        <View style={styles.sectionHead}>
          <Text style={styles.sectionTitle}>받은 평판</Text>
        </View>
        {tagCounts.length === 0 ? (
          <View style={styles.emptyTags}>
            <Text style={styles.emptyTagsText}>아직 받은 평판이 없어요. 작업을 완료하면 서로 남길 수 있어요.</Text>
          </View>
        ) : (
          <View style={styles.tagWrap}>
            {tagCounts.map(({ tag, count }) => (
              <View key={tag} style={styles.tagPill}>
                <Ionicons name="thumbs-up" size={12} color={colors.limeInk} />
                <Text style={styles.tagText}>{tag}</Text>
                {count > 1 ? <Text style={styles.tagCount}>×{count}</Text> : null}
              </View>
            ))}
          </View>
        )}

        {/* 등급 안내 — 기본은 접힘, 누르면 5단계 설명이 펼쳐진다 */}
        <PressableScale
          style={styles.levelHead}
          onPress={() => setLevelOpen((open) => !open)}
          haptic="selection"
          accessibilityRole="button"
          accessibilityState={{ expanded: levelOpen }}
          accessibilityLabel={levelOpen ? '메이커 등급 설명 접기' : '메이커 등급 설명 펼치기'}>
          <Text style={styles.levelHeadTitle}>메이커 등급</Text>
          <LevelBadge level={myLevel} size="sm" />
          <View style={{ flex: 1 }} />
          <Ionicons name={levelOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.ink3} />
        </PressableScale>
        {levelOpen ? (
          <Animated.View entering={FadeInDown.duration(220)} exiting={FadeOutUp.duration(140)}>
            <Text style={styles.levelSub}>베이직 → 스탠다드 → 프로 → 마스터 → 그랜드마스터</Text>
            <View style={styles.levelList}>
              {LEVELS.map((spec) => {
                const cur = spec.key === myLevel;
                return (
                  <View key={spec.key} style={[styles.levelRow, cur && styles.levelRowCur]}>
                    <LevelBadge level={spec.key} size="sm" />
                    <Text style={styles.levelCond} numberOfLines={2}>
                      {spec.key === 'rookie'
                        ? '가입 완료'
                        : [
                            spec.minJobs > 0 ? `완료 ${spec.minJobs}건+` : null,
                            spec.minTemp > 0 ? `신뢰도 ${spec.minTemp}+` : null,
                            spec.minRehires > 0 ? `재호출 ${spec.minRehires}회+` : null,
                            spec.minTags > 0 ? `평판 ${spec.minTags}개+` : null,
                            spec.key === 'master' ? '노쇼 0건' : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                    </Text>
                    {cur ? <Text style={styles.levelCurrent}>현재</Text> : null}
                  </View>
                );
              })}
            </View>
          </Animated.View>
        ) : null}

        {/* 관리자 콘솔 — 실서버 관리자에게만 보이는 강조 카드 (자주 쓰는 줄이라 마이 탭에 둔다)
            업체 담당자 계정(isVendor)이면 같은 자리가 업체 콘솔(/vendor/#t=…) 입구로 바뀐다 (2027-01-02 · 0047) */}
        {mode === 'live' && (me.isAdmin === true || me.isVendor === true) ? (
          <PressableScale
            onPress={isVendorConsole ? openVendorConsole : openAdminConsole}
            haptic="light"
            style={styles.adminCard}
            testID="console-card"
            accessibilityRole="button"
            accessibilityLabel={isVendorConsole ? '업체 콘솔' : '관리자 콘솔'}>
            <View style={styles.adminIconBox}>
              <Ionicons name={isVendorConsole ? 'storefront-outline' : 'construct-outline'} size={20} color={colors.limeInk} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.adminTitle}>{isVendorConsole ? '업체 콘솔' : '관리자 콘솔'}</Text>
              <Text style={styles.adminSub} numberOfLines={1}>
                {isVendorConsole ? '상품 · 주문 · 문의 채팅 · 정산' : '운영 현황 · 회원 · 공고 · 신고 · 스킨 설정'}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.ink4} />
          </PressableScale>
        ) : null}

        {/* 내 활동 · 목록 — 줄줄이 메뉴 대신 카드 타일 5칸 (2026-12-30 개편) */}
        <View style={styles.sectionHead}>
          <View style={styles.sectionTitleRow}>
            <View style={styles.sectionDot} />
            <Text style={styles.sectionTitle}>내 활동 · 목록</Text>
          </View>
          <Text style={styles.sectionSub}>프로필 편집 · 약관 · 로그아웃은 위 프로필 카드를 누르면 열려요</Text>
        </View>
        <View style={styles.activityGrid}>
          {MY_ACTIVITY_TILES.map((tile) => (
            <PressableScale
              key={tile.key}
              onPress={() => navigate(() => router.push(tile.route as never))}
              haptic="light"
              style={[styles.activityTile, layout.tablet && styles.activityTileWide]}
              accessibilityRole="button"
              accessibilityLabel={tile.label}>
              {light ? <LightGlassFill radius={22} /> : null}
              <View style={styles.activityIconBox}>
                <Ionicons name={tile.icon as IoniconName} size={20} color={colors.limeInk} />
              </View>
              <Text style={styles.activityTitle} numberOfLines={1}>
                {tile.label}
              </Text>
              <Text style={styles.activitySub} numberOfLines={2}>
                {myActivityTileSub(tile.key, tileSubCtx)}
              </Text>
            </PressableScale>
          ))}
        </View>

        <Text style={styles.footBrand}>라임 LAIM · Link. Architecture. Interior. Makers.</Text>
        <Text style={styles.footVer}>
          {mode === 'live'
            ? 'v1.0.0 · 라임 서버 연결됨'
            : 'v1.0.0 체험 빌드 · 샘플 데이터로 동작해요'}
        </Text>
    </ScrollView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const makeStyles = () => {
  /** 2027-01-02 C안 — 라이트(white-lime) 전용 유리 카드·타이포. 다크 스킨은 기존 값 그대로 */
  const L = getThemeSkin() === 'white-lime';
  return StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  safe: { flex: 1 },
  content: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 44,
  },
  /** 오버레이 시트 안에서는 시트 판의 여백을 그대로 쓴다 */
  contentSheet: {
    paddingHorizontal: 0,
    paddingTop: 0,
    paddingBottom: 8,
  },
  title: {
    ...type.screenTitle,
    marginBottom: 14,
  },
  quickTiles: {
    flexDirection: 'row',
    gap: 7,
    marginBottom: 12,
  },
  /** 네 칸이 화면 너비를 똑같이 나눠 쓴다 — 부제는 두 줄까지 접힌다 (2027-01-02 「내 주문」 네 번째 칸) */
  quickTileCol: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
  },
  /** 라이트 미니멀 — 유리 카드 한 칸(아이콘·제목·부제 가운데 정렬, 글씨가 한 글자씩 떨어지지 않는 크기) */
  quickTileCard: {
    paddingVertical: L ? 14 : 11,
    paddingHorizontal: 4,
    borderRadius: L ? 20 : radius.lg,
    minHeight: L ? 86 : undefined,
    justifyContent: L ? 'center' : undefined,
    backgroundColor: L ? 'transparent' : colors.surface,
    borderWidth: 1,
    borderColor: L ? 'rgba(255,255,255,0.72)' : colors.cardBorder,
    ...(L
      ? { boxShadow: '0px 8px 24px rgba(60,80,100,0.10), 0px 2px 5px rgba(60,80,100,0.05)' as const }
      : null),
  },
  /** C안 `.tile` — 아이콘 23 잉크 · 이름 12.5/600 · 부제 없음 */
  quickIconBoxL: {
    width: 24,
    height: 24,
    borderRadius: 0,
    backgroundColor: 'transparent',
    marginBottom: 3,
  },
  quickTile: {
    flex: 1,
    padding: 14,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 4,
  },
  quickIconBox: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.limeDim,
    marginBottom: 3,
  },
  quickTitle: {
    fontSize: L ? 12.5 : 14.5,
    lineHeight: L ? 15 : 19,
    fontWeight: L ? '600' : '800',
    letterSpacing: L ? -0.19 : -0.2,
    color: colors.ink,
    textAlign: 'center',
  },
  quickSub: {
    fontSize: 10.5,
    lineHeight: 14,
    fontWeight: '600',
    letterSpacing: -0.2,
    color: colors.ink3,
    textAlign: 'center',
    marginTop: 1,
  },
  loginCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: L ? 20 : 16,
    paddingVertical: L ? 15 : 14,
    borderRadius: L ? 24 : radius.xl,
    backgroundColor: colors.lime,
    marginBottom: 12,
    ...(L ? { overflow: 'hidden' as const, boxShadow: '0px 8px 20px rgba(43,52,60,0.20)' as const } : null),
  },
  /** C안 `.banner` — 차콜 그라데이션(#35414B→#262F37) 이 바탕을 덮는다 */
  loginCardL: {
    backgroundColor: '#262F37',
  },
  loginCardFill: {
    borderRadius: 24,
  },
  /** 배너 위 55% 높이의 얕은 광택 */
  loginCardGloss: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: '55%',
  },
  loginTitle: {
    fontSize: L ? 18 : 16,
    lineHeight: L ? 23 : 21,
    fontWeight: L ? '600' : '800',
    letterSpacing: L ? -0.4 : undefined,
    color: colors.onLime,
  },
  loginSub: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
    color: colors.onLime,
    opacity: 0.8,
    marginTop: 2,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    overflow: 'hidden',
  },
  /** C안 `.profile` — 유리 라운드 24 · 여백 14 16 14 14 · 쿨 그림자 */
  profileCardL: {
    paddingTop: 14,
    paddingBottom: 14,
    paddingLeft: 14,
    paddingRight: 16,
    borderRadius: 24,
    backgroundColor: 'transparent',
    borderColor: 'rgba(255,255,255,0.72)',
    overflow: 'visible',
    boxShadow: '0px 8px 24px rgba(60,80,100,0.10), 0px 2px 5px rgba(60,80,100,0.05)',
  },
  avatarCam: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.lime,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.bg,
  },
  avatarCamL: {
    borderColor: 'rgba(255,255,255,0.9)',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  name: {
    fontSize: 21,
    lineHeight: 27,
    fontWeight: L ? '600' : '700',
    color: colors.ink,
    letterSpacing: L ? -0.59 : -0.4,
    flexShrink: 1,
  },
  unifiedL: {
    backgroundColor: 'rgba(43,52,60,0.07)',
    borderColor: 'transparent',
    borderRadius: 7,
  },
  unified: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: colors.surface3,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  unifiedText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
    color: colors.ink2,
  },
  profileSub: {
    ...type.sub,
    marginTop: 3,
  },
  phoneBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.cardBorder2,
  },
  phoneBadgeText: {
    ...type.small,
    fontSize: 10.5,
    color: colors.ink2,
    fontWeight: '700',
  },
  profileBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 7,
  },
  responseText: {
    ...type.small,
    color: colors.ink3,
    fontWeight: '600',
  },
  tempCard: {
    marginTop: 12,
    padding: 18,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 14,
  },
  /** C안 `.trust` — 유리 라운드 24 · 여백 18 · 쿨 그림자 */
  tempCardL: {
    borderRadius: 24,
    backgroundColor: 'transparent',
    borderColor: 'rgba(255,255,255,0.72)',
    boxShadow: '0px 8px 24px rgba(60,80,100,0.10), 0px 2px 5px rgba(60,80,100,0.05)',
  },
  tempTop: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
  },
  tempLabel: {
    ...type.sub,
    color: colors.ink3,
  },
  tempValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  tempValue: {
    fontSize: L ? 44 : 38,
    lineHeight: L ? 48 : 44,
    fontWeight: '700',
    color: L ? colors.ink : colors.limeInk,
    letterSpacing: L ? -1.76 : -1,
    ...(L ? { fontVariant: ['tabular-nums' as const] } : null),
  },
  levelPath: {
    alignItems: 'flex-end',
    gap: 1,
    paddingBottom: 4,
  },
  levelPathText: {
    ...type.small,
    color: colors.ink3,
    ...(L ? { fontSize: 13, lineHeight: 18, fontWeight: '600' as const, letterSpacing: -0.156, color: colors.ink2 } : null),
  },
  levelPathArrow: {
    ...type.small,
    color: colors.ink4,
    fontSize: 11,
  },
  levelPathNext: {
    ...type.chip,
    fontSize: 13.5,
    color: colors.ink,
  },
  progressBox: {
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.inset,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 8,
  },
  /** C안 — 라이트는 박스 없이 카드 안에 바로 놓는다 (라벨·52% 한 줄 + 6pt 바) */
  progressBoxL: {
    padding: 0,
    borderRadius: 0,
    backgroundColor: 'transparent',
    borderWidth: 0,
    borderColor: 'transparent',
    gap: 6,
  },
  progressHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  progressLabel: {
    ...type.chip,
    fontSize: L ? 13 : 13.5,
    fontWeight: L ? '500' : '500',
    letterSpacing: L ? -0.065 : undefined,
    color: L ? colors.ink3 : colors.ink2,
  },
  progressPct: {
    ...type.chip,
    fontSize: L ? 13.5 : 13.5,
    fontWeight: L ? '700' : '500',
    letterSpacing: L ? -0.2 : undefined,
    color: L ? colors.ink : colors.limeInk,
    ...(L ? { fontVariant: ['tabular-nums' as const] } : null),
  },
  progressTrack: {
    height: L ? 6 : 8,
    borderRadius: L ? 3 : 4,
    backgroundColor: L ? 'rgba(43,52,60,0.09)' : colors.surface3,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: L ? 3 : 4,
    backgroundColor: L ? '#28313A' : colors.lime,
  },
  progressSummary: {
    ...type.sub,
    color: colors.ink2,
    lineHeight: 19,
  },
  statRow: {
    flexDirection: 'row',
    gap: 8,
  },
  stat: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: L ? 9 : 10,
    borderRadius: L ? 14 : radius.md,
    backgroundColor: L ? 'rgba(43,52,60,0.055)' : colors.inset,
    borderWidth: L ? 0 : 1,
    borderColor: colors.cardBorder,
  },
  statValue: {
    ...type.cardTitle,
    fontSize: L ? 18 : 16.5,
    lineHeight: L ? 22 : undefined,
    fontWeight: L ? '700' : undefined,
    letterSpacing: L ? -0.36 : undefined,
    ...(L ? { fontVariant: ['tabular-nums' as const] } : null),
  },
  statLabel: {
    ...type.small,
    fontSize: L ? 11 : 11.5,
    fontWeight: L ? '500' : undefined,
    letterSpacing: L ? -0.055 : undefined,
    color: L ? colors.ink3 : undefined,
    marginTop: L ? 1 : 2,
  },
  /** 화면 테마 [다크 | 라이트] — 한 줄 유리 카드 */
  themeCard: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  themeLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 1,
  },
  themeIconBox: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.limeDim,
  },
  themeLabel: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: colors.ink,
  },
  themeSub: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '600',
    color: colors.ink4,
    marginTop: 1,
  },
  /** 라이트 테마 — 화면 테마 카드는 중성 화이트 유리 (라임 틴트 제거) */
  themeCardLight: {
    backgroundColor: 'rgba(255,255,255,0.86)',
    borderColor: 'rgba(255,255,255,0.96)',
  },
  /** C안 — 라이트에서는 다른 유리 카드와 같은 진짜 유리(LightGlassFill) */
  themeCardGlass: {
    backgroundColor: 'transparent',
    borderColor: 'rgba(255,255,255,0.72)',
    boxShadow: '0px 8px 24px rgba(60,80,100,0.10), 0px 2px 5px rgba(60,80,100,0.05)',
  },
  themeSeg: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    padding: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.inset,
    borderWidth: 1,
    borderColor: colors.cardBorder2,
  },
  themeOpt: {
    height: 34,
    paddingHorizontal: 15,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  themeOptOn: {
    backgroundColor: colors.lime,
  },
  themeOptText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '800',
    color: colors.ink3,
  },
  themeOptTextOn: {
    color: colors.onLime,
  },
  sectionHead: {
    marginTop: 22,
    marginBottom: 10,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  sectionDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.lime,
  },
  sectionTitle: {
    ...type.header,
    fontSize: 18,
    lineHeight: 24,
  },
  sectionSub: {
    ...type.small,
    marginTop: 3,
    color: colors.ink3,
  },
  emptyTags: {
    padding: 16,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.cardBorder2,
    backgroundColor: colors.boxBg,
  },
  emptyTagsText: {
    ...type.sub,
    textAlign: 'center',
    lineHeight: 19,
  },
  tagWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  tagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.cardAccent,
  },
  tagText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: colors.limeInk,
  },
  tagCount: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    color: colors.limeInk,
    opacity: 0.85,
  },
  levelHead: {
    marginTop: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  levelHeadTitle: {
    ...type.header,
    fontSize: 18,
    lineHeight: 24,
  },
  levelSub: {
    ...type.small,
    marginTop: 2,
    marginBottom: 10,
  },
  levelList: {
    gap: 6,
  },
  levelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  levelRowCur: {
    borderColor: colors.cardAccent,
    backgroundColor: colors.limeDim,
  },
  levelCond: {
    ...type.sub,
    flex: 1,
    color: colors.ink2,
    fontSize: 12.5,
    lineHeight: 17,
  },
  levelCurrent: {
    ...type.small,
    fontSize: 11.5,
    color: colors.limeInk,
    fontWeight: '700',
  },
  /** 관리자 콘솔 — 실서버 관리자에게만 보이는 라임 강조 카드 */
  adminCard: {
    marginTop: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radius.xl,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.cardAccent,
  },
  adminIconBox: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  adminTitle: {
    ...type.bodyBold,
    fontSize: 16.5,
  },
  adminSub: {
    ...type.small,
    marginTop: 2,
    color: colors.ink2,
  },
  /** 내 활동 · 목록 — 카드 타일 2열 그리드 (마지막 한 칸은 한 줄을 다 채운다) */
  activityGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  /** 태블릿: 활동 타일을 3열로 (휴대폰·폴드 펼침은 2열 유지) */
  activityTileWide: {
    flexBasis: '30%',
  },
  activityTile: {
    flexBasis: '47%',
    flexGrow: 1,
    minHeight: 108,
    padding: 14,
    borderRadius: radius.xl,
    backgroundColor: L ? 'transparent' : colors.surface,
    borderWidth: 1,
    borderColor: L ? 'rgba(255,255,255,0.72)' : colors.cardBorder,
    gap: 3,
    ...(L ? { boxShadow: '0px 8px 24px rgba(60,80,100,0.10), 0px 2px 5px rgba(60,80,100,0.05)' as const } : null),
  },
  activityIconBox: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.limeDim,
    marginBottom: 5,
  },
  activityTitle: {
    fontSize: 16.5,
    lineHeight: 22,
    fontWeight: L ? '600' : '800',
    letterSpacing: L ? -0.36 : -0.2,
    color: colors.ink,
  },
  activitySub: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    color: colors.ink4,
  },
  footBrand: {
    ...type.small,
    textAlign: 'center',
    color: colors.ink3,
    marginTop: 24,
  },
  footVer: {
    ...type.small,
    textAlign: 'center',
    color: colors.ink4,
    marginTop: 4,
  },
  withdrawBtns: {
    flexDirection: 'row',
    gap: 8,
  },
  withdrawText: {
    ...type.body,
    fontSize: 15.5,
    lineHeight: 23,
    color: colors.ink2,
  },
  withdrawNote: {
    flexDirection: 'row',
    gap: 8,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.cardAccent,
  },
  withdrawNoteText: {
    ...type.sub,
    flex: 1,
    color: colors.ink,
    lineHeight: 19,
  },
  });
};
