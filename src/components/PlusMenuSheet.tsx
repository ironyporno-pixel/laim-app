import React, { useEffect, useState } from 'react';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Keyboard, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { PressableScale } from './PressableScale';
import {
  PLUS_MENU_METRICS,
  PLUS_MENU_SHORTCUTS,
  PLUS_MENU_TOOL_IDS,
  isCompactPlusMenu,
  toolCardWidth,
} from '@/domain/plusMenuLayout';
import type { ToolId } from '@/domain/toolsCatalog';
import { GLASS } from '@/theme/spatial';

type MciName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];
type IonName = React.ComponentProps<typeof Ionicons>['name'];

/** 현장 도구 3×2 그리드 6칸 — 모두 기존 toolsCatalog 도구로 바로 이어진다 */
const TOOLS: { id: ToolId; label: string; icon: MciName }[] = [
  { id: PLUS_MENU_TOOL_IDS[0], label: '3D 스캔', icon: 'cube-scan' },
  { id: PLUS_MENU_TOOL_IDS[1], label: '물량 계산', icon: 'calculator-variant-outline' },
  { id: PLUS_MENU_TOOL_IDS[2], label: '레이저 레벨', icon: 'crosshairs-gps' },
  { id: PLUS_MENU_TOOL_IDS[3], label: 'AR 줄자', icon: 'tape-measure' },
  { id: PLUS_MENU_TOOL_IDS[4], label: '일당·정산', icon: 'cash-multiple' },
  { id: PLUS_MENU_TOOL_IDS[5], label: '문서 스캔', icon: 'text-recognition' },
];

export interface PlusMenuSheetProps {
  visible: boolean;
  onClose: () => void;
  /** 맨 위 「현장 노트」 한 줄 → /site (현장 목록) — 체험 모드 LoginSheet 규칙은 TabBar 가 쓴다 */
  onOpenSites: () => void;
  /** 현장 도구 6칸 중 하나 → 기존 도구 라우팅(/tool/[id])으로 바로 이동 */
  onOpenTool: (id: ToolId) => void;
  /** 전체 보기 › → 도구 화면(/(tabs)/tools) */
  onViewAllTools: () => void;
  /** 등록 3줄 — 기존 go('/register' | '/seeker') 규칙(체험 모드 LoginSheet)은 TabBar 가 그대로 쓴다 */
  onRegister: () => void;
  onSeeker: () => void;
  /** 커뮤니티 글쓰기 — 커뮤니티 탭으로 이동해 글쓰기 시트를 바로 연다 (체험 모드 LoginSheet) */
  onCommunity: () => void;
  /** 바로 가기 — 도크에서 빠진 커뮤니티 탭으로 이동 (글쓰기 시트는 닫은 채) */
  onCommunityTab: () => void;
  /** AI 입력칸에서 말/검색 제출 → 시트를 닫고 홈의 기존 AI 커맨드 흐름으로 이어 간다 */
  onSubmitCommand: (text: string) => void;
  /** 마이크 — 시트를 닫고 홈의 기존 음성 받아쓰기(Whisper → AI 해석) 흐름을 연다 */
  onStartVoice: () => void;
}

/**
 * 하단 중앙 `+` 메뉴 시트 (2026-12-28 대표님 승인 시안 `laim-tabbar-plus-menu-fits.png`)
 *
 *  · 제목·부제 없이 — 손잡이를 아래로 끌거나 바깥을 탭하면 닫힌다 (BottomSheet floating, X 버튼 없음 — 2026-12-28 대표님: "오른쪽 X 버튼은 없어도 될 것 같아")
 *  · 맨 위: 라임 림 알약형 AI 입력칸 `무엇이든 말하거나 검색...` (왼쪽 반짝이 · 오른쪽 마이크)
 *      → 입력/음성은 이 시트 안에서 따로 처리하지 않고, 닫히면서 홈 커맨드 시트(HomeCommandSheet)로 넘긴다
 *        (규칙 파서 · /api/home/command Gemini · /api/home/transcribe Whisper 를 그대로 재사용)
 *  · AI 입력칸 바로 아래: 「🏗 현장 노트」 한 줄 → 현장 목록(/site) (2026-12-29 현장 노트 1단계 — 메뉴를 늘리지 않고 여기 한 줄만)
 *  · 현장 도구: 라임 점 + 제목 + `전체 보기 ›`, 3×2 유리 카드 6칸 (3D 스캔·물량 계산·레이저 레벨·AR 줄자·일당·정산·문서 스캔)
 *  · 등록: 구인 글 등록 · 구직 글 등록 · 커뮤니티 글쓰기 세 줄 (부제 없이 제목 한 줄)
 *  · 바로 가기: 확정 B안 — 도크에서 빠진 커뮤니티 탭으로 가는 한 줄
 *  · 내용이 화면보다 길면 스크롤된다 (확정 B안 목업과 같이 max-height 안에서 스크롤)
 */
export function PlusMenuSheet({
  visible,
  onClose,
  onOpenSites,
  onOpenTool,
  onViewAllTools,
  onRegister,
  onSeeker,
  onCommunity,
  onCommunityTab,
  onSubmitCommand,
  onStartVoice,
}: PlusMenuSheetProps) {
  const { width: winW, height: winH } = useWindowDimensions();
  const compact = isCompactPlusMenu(winH);
  const m = compact ? PLUS_MENU_METRICS.compact : PLUS_MENU_METRICS.regular;
  const cardW = toolCardWidth(winW);
  const [text, setText] = useState('');

  useEffect(() => {
    if (!visible) setText('');
  }, [visible]);

  const submit = () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setText('');
    Keyboard.dismiss();
    onSubmitCommand(trimmed);
  };

  const micPress = () => {
    Keyboard.dismiss();
    onStartVoice();
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      floating
      scrollable>
      <View>
        {/* ── AI 말하기 · 검색 입력칸 ── */}
        <View style={[styles.aiWrap, { marginBottom: m.aiGap, borderRadius: m.aiPill / 2 }]}>
          <View style={[styles.aiPill, { height: m.aiPill, borderRadius: m.aiPill / 2 }]}>
            <LinearGradient
              colors={GLASS.sheen}
              start={{ x: 0, y: 0 }}
              end={{ x: 0, y: 1 }}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
            <LinearGradient
              colors={GLASS.rim}
              locations={[0, 0.5, 1]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.aiRim}
              pointerEvents="none"
            />
            <Ionicons name="sparkles" size={18} color={GLASS.lime} />
            <TextInput
              value={text}
              onChangeText={setText}
              onSubmitEditing={submit}
              placeholder="무엇이든 말하거나 검색..."
              placeholderTextColor="rgba(255,255,255,0.46)"
              style={styles.aiInput}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
              selectionColor={GLASS.lime}
              accessibilityLabel="무엇이든 말하거나 검색"
            />
            {text.length > 0 ? (
              <PressableScale
                onPress={() => setText('')}
                hitSlop={8}
                haptic="selection"
                style={styles.clearBtn}
                accessibilityRole="button"
                accessibilityLabel="입력 지우기">
                <Ionicons name="close-circle" size={19} color={GLASS.text4} />
              </PressableScale>
            ) : null}
            <PressableScale
              onPress={micPress}
              hitSlop={6}
              haptic="medium"
              pressedScale={0.9}
              style={styles.micBtn}
              accessibilityRole="button"
              accessibilityLabel="음성으로 말하기">
              <Ionicons name="mic" size={21} color={GLASS.lime} />
            </PressableScale>
          </View>
        </View>

        {/* ── 현장 노트 한 줄 (AI 입력칸 바로 아래 · 2026-12-29 현장 노트 1단계) ── */}
        <PressableScale
          onPress={onOpenSites}
          haptic="light"
          pressedScale={0.98}
          style={[styles.siteNote, { minHeight: m.optionRow + 6, marginBottom: m.sectionBetween }]}
          accessibilityRole="button"
          accessibilityLabel="현장 노트">
          <LinearGradient
            colors={GLASS.rim}
            locations={[0, 0.5, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.siteNoteRim}
            pointerEvents="none"
          />
          <View
            style={[
              styles.optionIcon,
              { width: compact ? 34 : 38, height: compact ? 34 : 38, borderRadius: (compact ? 34 : 38) * 0.34 },
            ]}>
            <MaterialCommunityIcons name="crane" size={compact ? 19 : 21} color={GLASS.lime} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.siteNoteTitle, compact && styles.optionTitleCompact]} numberOfLines={1}>
              현장 노트
            </Text>
          </View>
          <Text style={styles.siteNoteHint} numberOfLines={1}>
            내 현장
          </Text>
          <Ionicons name="chevron-forward" size={18} color={GLASS.text4} />
        </PressableScale>

        {/* ── 현장 도구 ── */}
        <View style={[styles.sectionHead, { minHeight: m.sectionHead, marginBottom: m.sectionGap }]}>
          <View style={styles.sectionDot} />
          <Text style={[styles.sectionTitle, compact && styles.sectionTitleCompact]}>현장 도구</Text>
          <View style={{ flex: 1 }} />
          <PressableScale
            onPress={onViewAllTools}
            hitSlop={10}
            haptic="selection"
            style={styles.moreBtn}
            accessibilityRole="button"
            accessibilityLabel="현장 도구 전체 보기">
            <Text style={styles.moreText} numberOfLines={1}>
              전체 보기
            </Text>
            <Ionicons name="chevron-forward" size={14} color={GLASS.text4} />
          </PressableScale>
        </View>

        <View style={[styles.grid, { gap: m.gap, marginBottom: m.sectionBetween }]}>
          {TOOLS.map((t) => (
            <PressableScale
              key={t.id}
              onPress={() => onOpenTool(t.id)}
              haptic="light"
              pressedScale={0.96}
              style={[styles.toolCard, { width: cardW, height: m.toolCard }]}
              accessibilityRole="button"
              accessibilityLabel={t.label}>
              <LinearGradient
                colors={['rgba(200,255,62,0)', 'rgba(200,255,62,0.38)', 'rgba(200,255,62,0)']}
                locations={[0, 0.5, 1]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.toolRim}
                pointerEvents="none"
              />
              <MaterialCommunityIcons name={t.icon} size={compact ? 22 : 26} color={GLASS.lime} />
              <Text
                style={[styles.toolLabel, compact && styles.toolLabelCompact]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}>
                {t.label}
              </Text>
            </PressableScale>
          ))}
        </View>

        {/* ── 바로 가기 (확정 B안: 도크에서 빠진 커뮤니티로 이동) ── */}
        <View style={[styles.sectionHead, { minHeight: m.sectionHead, marginBottom: m.sectionGap }]}>
          <View style={styles.sectionDot} />
          <Text style={[styles.sectionTitle, compact && styles.sectionTitleCompact]}>바로 가기</Text>
        </View>

        <View style={{ gap: m.gap, marginBottom: m.sectionBetween }}>
          {PLUS_MENU_SHORTCUTS.map((s) => (
            <PlusOption
              key={s.tab}
              icon={s.icon}
              title={s.label}
              height={m.shortcutRow}
              iconSize={compact ? 32 : 38}
              compact={compact}
              onPress={onCommunityTab}
            />
          ))}
        </View>

        {/* ── 등록 ── */}
        <View style={[styles.sectionHead, { minHeight: m.sectionHead, marginBottom: m.sectionGap }]}>
          <View style={styles.sectionDot} />
          <Text style={[styles.sectionTitle, compact && styles.sectionTitleCompact]}>등록</Text>
        </View>

        <View style={{ gap: m.gap }}>
          <PlusOption
            icon="briefcase-outline"
            title="구인 글 등록"
            height={m.optionRow}
            iconSize={compact ? 32 : 38}
            compact={compact}
            onPress={onRegister}
          />
          <PlusOption
            icon="create-outline"
            title="구직 글 등록"
            height={m.optionRow}
            iconSize={compact ? 32 : 38}
            compact={compact}
            onPress={onSeeker}
          />
          <PlusOption
            icon="chatbubble-ellipses-outline"
            title="커뮤니티 글쓰기"
            height={m.optionRow}
            iconSize={compact ? 32 : 38}
            compact={compact}
            onPress={onCommunity}
          />
        </View>
      </View>
    </BottomSheet>
  );
}

function PlusOption({
  icon,
  title,
  height,
  iconSize,
  compact,
  onPress,
}: {
  icon: IonName;
  title: string;
  height: number;
  iconSize: number;
  compact: boolean;
  onPress: () => void;
}) {
  return (
    <PressableScale
      onPress={onPress}
      haptic="light"
      pressedScale={0.98}
      style={[styles.option, { minHeight: height }]}
      accessibilityRole="button"
      accessibilityLabel={title}>
      <View
        style={[
          styles.optionIcon,
          { width: iconSize, height: iconSize, borderRadius: iconSize * 0.34 },
        ]}>
        <Ionicons name={icon} size={compact ? 18 : 20} color={GLASS.lime} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.optionTitle, compact && styles.optionTitleCompact]} numberOfLines={1}>
          {title}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={GLASS.text4} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  /* AI 입력칸 — 라임 림 알약 */
  aiWrap: {
    shadowColor: GLASS.lime,
    shadowOpacity: 0.28,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  aiPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 16,
    paddingRight: 2,
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.055)',
    borderWidth: 1.2,
    borderColor: 'rgba(200,255,62,0.55)',
    overflow: 'hidden',
  },
  aiRim: {
    position: 'absolute',
    top: 0,
    left: 22,
    right: 22,
    height: 1.5,
  },
  aiInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '600',
    letterSpacing: -0.2,
    color: GLASS.text,
    paddingVertical: 0,
  },
  clearBtn: {
    width: 28,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* 섹션 제목 — 고정 높이 대신 minHeight 로 두고 줄높이를 넉넉히 잡아 한글 받침(전·보)이 잘리지 않게 한다 */
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  sectionDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: GLASS.lime,
  },
  sectionTitle: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: GLASS.text,
  },
  sectionTitleCompact: {
    fontSize: 16,
    lineHeight: 23,
  },
  moreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    gap: 1,
    paddingVertical: 0,
  },
  moreText: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '600',
    color: GLASS.text3,
  },

  /* 현장 도구 3×2 그리드 */
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  toolCard: {
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 9,
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    backgroundColor: 'rgba(255,255,255,0.045)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.16)',
    overflow: 'hidden',
  },
  toolRim: {
    position: 'absolute',
    top: 0,
    left: 10,
    right: 10,
    height: 1.5,
  },
  toolLabel: {
    fontSize: 13.5,
    lineHeight: 17,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: GLASS.text,
    maxWidth: '100%',
  },
  toolLabelCompact: {
    fontSize: 12.5,
    lineHeight: 16,
  },

  /* 현장 노트 한 줄 — AI 입력칸 바로 아래, 등록 줄과 같은 유리를 라임 림으로 살짝 띄운다 */
  siteNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 18,
    backgroundColor: GLASS.cardStrong,
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.34)',
    overflow: 'hidden',
  },
  siteNoteRim: {
    position: 'absolute',
    top: 0,
    left: 18,
    right: 18,
    height: 1.5,
  },
  siteNoteTitle: {
    fontSize: 16.5,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: GLASS.text,
  },
  siteNoteHint: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '700',
    color: GLASS.text4,
  },

  /* 등록 3줄 */
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 18,
    backgroundColor: 'rgba(12,22,16,0.68)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.16)',
  },
  optionIcon: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GLASS.limeDim,
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.36)',
  },
  optionTitle: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: GLASS.text,
  },
  optionTitleCompact: {
    fontSize: 15,
    lineHeight: 19,
  },
});

export default PlusMenuSheet;
