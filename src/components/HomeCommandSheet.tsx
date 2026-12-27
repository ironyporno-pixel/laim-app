import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ago } from './CommunityCard';
import { PressableScale } from './PressableScale';
import { formatPay } from '@/domain/format';
import type { CommunityKind, CommunityPost, Job, SeekerPost } from '@/domain/types';
import { SPATIAL, payManShort } from '@/theme/spatial';

type QuickId = 'scan' | 'level' | 'ruler' | 'calc';

const QUICK_ACTIONS: { id: QuickId | 'write'; label: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { id: 'scan', label: '3D 스캔', icon: 'cube-outline' },
  { id: 'level', label: '레이저 레벨', icon: 'git-commit-outline' },
  { id: 'ruler', label: 'AR 줄자', icon: 'resize-outline' },
  { id: 'calc', label: '물량 계산', icon: 'calculator-outline' },
  { id: 'write', label: '공고 쓰기', icon: 'create-outline' },
];

const COMMUNITY_LABEL: Record<CommunityKind, string> = {
  review: '작업후기',
  tip: '기술공유',
  market: '중고장터',
  promo: '셀프홍보',
};

export interface HomeCommandSheetProps {
  visible: boolean;
  onClose: () => void;
  /** 모집 중인 공고 전체 (동네 반경과 무관하게 검색) */
  jobs: Job[];
  seekers: SeekerPost[];
  posts: CommunityPost[];
  /** 최근 올라온 구인 — 검색어가 없을 때 '요즘 올라온 구인'에 보여 줄 목록 */
  recentJobs: Job[];
  onOpenJob: (jobId: string) => void;
  onOpenSeeker: () => void;
  onOpenCommunity: (kind?: CommunityKind) => void;
  onQuickTool: (toolId: QuickId) => void;
  onWriteJob: () => void;
}

/**
 * 홈 커맨드 시트 — '무엇이든 말하거나 검색...' 커맨드 바를 누르면 아래에서 올라오는 어두운 유리 시트
 * · 검색어가 없을 때: 빠른 실행(3D 스캔 · 레이저 레벨 · AR 줄자 · 물량 계산 · 공고 쓰기) + 요즘 올라온 구인
 * · 검색어를 넣으면: 구인 · 구직 · 커뮤니티 글을 한 번에 찾아 보여 준다
 * (1단계: 앱 안의 가벼운 인앱 검색 · 빠른 실행 — 음성 명령은 다음 단계)
 */
export function HomeCommandSheet({
  visible,
  onClose,
  jobs,
  seekers,
  posts,
  recentJobs,
  onOpenJob,
  onOpenSeeker,
  onOpenCommunity,
  onQuickTool,
  onWriteJob,
}: HomeCommandSheetProps) {
  const insets = useSafeAreaInsets();
  const { width: winW } = useWindowDimensions();
  const [query, setQuery] = useState('');
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  // 열 때마다 새 검색 — 닫으면 검색어를 비운다
  useEffect(() => {
    if (!visible) setQuery('');
    else setTimeout(() => inputRef.current?.focus(), 120);
  }, [visible]);

  const q = query.trim().toLowerCase();

  const jobHits = useMemo(() => {
    if (!q) return [];
    return jobs
      .filter((j) => `${j.title} ${j.site} ${j.dong} ${j.process} ${j.role} ${j.contractor}`.toLowerCase().includes(q))
      .slice(0, 5);
  }, [jobs, q]);

  const seekerHits = useMemo(() => {
    if (!q) return [];
    return seekers
      .filter((p) => `${p.title} ${p.name} ${p.dong} ${p.process} ${p.role} ${p.body}`.toLowerCase().includes(q))
      .slice(0, 4);
  }, [seekers, q]);

  const postHits = useMemo(() => {
    if (!q) return [];
    return posts
      .filter((p) => `${p.title} ${p.author} ${p.body}`.toLowerCase().includes(q))
      .slice(0, 4);
  }, [posts, q]);

  const hasHits = jobHits.length + seekerHits.length + postHits.length > 0;

  const sheetMaxW = Math.min(winW, 560);
  const innerW = sheetMaxW - 36;
  const tileW = Math.floor((innerW - 20) / 3);

  const pressQuick = (id: QuickId | 'write') => {
    onClose();
    if (id === 'write') onWriteJob();
    else onQuickTool(id);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="검색 시트 닫기" />
        <View style={[styles.sheetWrap, { maxWidth: sheetMaxW }]}>
          <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 14) + 8 }]}>
            <View style={styles.handle} />

            {/* 검색 입력 */}
            <View style={styles.inputRow}>
              <Ionicons name="sparkles" size={18} color={SPATIAL.lime} />
              <TextInput
                ref={inputRef}
                value={query}
                onChangeText={setQuery}
                placeholder="무엇이든 말하거나 검색..."
                placeholderTextColor="rgba(255,255,255,0.42)"
                style={styles.input}
                returnKeyType="search"
                autoCorrect={false}
                autoCapitalize="none"
                selectionColor={SPATIAL.lime}
                accessibilityLabel="검색어 입력"
              />
              {query.length > 0 ? (
                <PressableScale
                  onPress={() => setQuery('')}
                  hitSlop={10}
                  haptic="selection"
                  style={styles.inputBtn}
                  accessibilityRole="button"
                  accessibilityLabel="검색어 지우기">
                  <Ionicons name="close-circle" size={19} color={SPATIAL.text3} />
                </PressableScale>
              ) : null}
              <PressableScale
                onPress={onClose}
                hitSlop={10}
                haptic="light"
                style={styles.inputBtn}
                accessibilityRole="button"
                accessibilityLabel="닫기">
                <Ionicons name="close" size={20} color={SPATIAL.text2} />
              </PressableScale>
            </View>

            <ScrollView
              style={styles.scroll}
              contentContainerStyle={styles.scrollBody}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}>
              {q ? (
                <>
                  <Text style={styles.sectionLabel}>검색 결과</Text>
                  {!hasHits ? (
                    <View style={styles.emptyBox}>
                      <Ionicons name="search-outline" size={22} color={SPATIAL.text4} />
                      <Text style={styles.emptyTitle}>'{query.trim()}' 에 맞는 글이 없어요</Text>
                      <Text style={styles.emptySub}>다른 검색어를 입력하거나 아래 빠른 실행을 눌러 보세요.</Text>
                    </View>
                  ) : null}

                  {jobHits.map((j) => (
                    <PressableScale
                      key={`job-${j.id}`}
                      onPress={() => {
                        onClose();
                        onOpenJob(j.id);
                      }}
                      style={styles.resultRow}
                      accessibilityRole="button"
                      accessibilityLabel={`구인 ${j.title}`}>
                      <View style={styles.resultIcon}>
                        <Ionicons name="briefcase-outline" size={16} color={SPATIAL.lime} />
                      </View>
                      <View style={styles.resultBody}>
                        <Text style={styles.resultTitle} numberOfLines={1}>
                          {j.title}
                        </Text>
                        <Text style={styles.resultMeta} numberOfLines={1}>
                          {j.dong} · {formatPay(j.payType, j.payAmount)}
                        </Text>
                      </View>
                      <View style={styles.kindJob}>
                        <Text style={styles.kindJobText}>구인</Text>
                      </View>
                    </PressableScale>
                  ))}

                  {seekerHits.map((p) => (
                    <PressableScale
                      key={`seeker-${p.id}`}
                      onPress={() => {
                        onClose();
                        onOpenSeeker();
                      }}
                      style={styles.resultRow}
                      accessibilityRole="button"
                      accessibilityLabel={`구직 ${p.title}`}>
                      <View style={styles.resultIcon}>
                        <Ionicons name="person-outline" size={16} color={SPATIAL.lime} />
                      </View>
                      <View style={styles.resultBody}>
                        <Text style={styles.resultTitle} numberOfLines={1}>
                          {p.title}
                        </Text>
                        <Text style={styles.resultMeta} numberOfLines={1}>
                          {p.dong} · {p.process} · {p.role}
                        </Text>
                      </View>
                      <View style={styles.kindSeeker}>
                        <Text style={styles.kindSeekerText}>구직</Text>
                      </View>
                    </PressableScale>
                  ))}

                  {postHits.map((p) => (
                    <PressableScale
                      key={`post-${p.id}`}
                      onPress={() => {
                        onClose();
                        onOpenCommunity(p.kind);
                      }}
                      style={styles.resultRow}
                      accessibilityRole="button"
                      accessibilityLabel={`${COMMUNITY_LABEL[p.kind]} ${p.title}`}>
                      <View style={styles.resultIcon}>
                        <Ionicons name="chatbubble-ellipses-outline" size={16} color={SPATIAL.lime} />
                      </View>
                      <View style={styles.resultBody}>
                        <Text style={styles.resultTitle} numberOfLines={1}>
                          {p.title}
                        </Text>
                        <Text style={styles.resultMeta} numberOfLines={1}>
                          {p.author} · {ago(p.createdAt)}
                        </Text>
                      </View>
                      <View style={styles.kindSeeker}>
                        <Text style={styles.kindSeekerText}>{COMMUNITY_LABEL[p.kind]}</Text>
                      </View>
                    </PressableScale>
                  ))}
                </>
              ) : null}

              <Text style={styles.sectionLabel}>빠른 실행</Text>
              <View style={styles.tileWrap}>
                {QUICK_ACTIONS.map((a) => (
                  <PressableScale
                    key={a.id}
                    onPress={() => pressQuick(a.id)}
                    haptic="light"
                    style={[styles.tile, { width: tileW }]}
                    accessibilityRole="button"
                    accessibilityLabel={a.label}>
                    <View style={styles.tileIcon}>
                      <Ionicons name={a.icon} size={19} color={SPATIAL.lime} />
                    </View>
                    <Text style={styles.tileLabel} numberOfLines={1}>
                      {a.label}
                    </Text>
                  </PressableScale>
                ))}
              </View>

              {!q && recentJobs.length > 0 ? (
                <>
                  <Text style={styles.sectionLabel}>요즘 올라온 구인</Text>
                  {recentJobs.map((j) => (
                    <PressableScale
                      key={`recent-${j.id}`}
                      onPress={() => {
                        onClose();
                        onOpenJob(j.id);
                      }}
                      style={styles.resultRow}
                      accessibilityRole="button"
                      accessibilityLabel={`구인 ${j.title}`}>
                      <View style={styles.resultIcon}>
                        <Ionicons name="briefcase-outline" size={16} color={SPATIAL.lime} />
                      </View>
                      <View style={styles.resultBody}>
                        <Text style={styles.resultTitle} numberOfLines={1}>
                          {j.title}
                        </Text>
                        <Text style={styles.resultMeta} numberOfLines={1}>
                          {j.dong} · {j.process}
                        </Text>
                      </View>
                      <Text style={styles.payText}>{payManShort(j.payAmount)}</Text>
                    </PressableScale>
                  ))}
                </>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, justifyContent: 'flex-end' },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: SPATIAL.scrim,
  },
  sheetWrap: {
    width: '100%',
    alignSelf: 'center',
  },
  sheet: {
    maxHeight: '86%',
    backgroundColor: '#0A0F0C',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: 'rgba(200,255,62,0.16)',
    paddingHorizontal: 18,
    paddingTop: 8,
  },
  handle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.18)',
    marginBottom: 12,
  },
  inputRow: {
    height: 52,
    borderRadius: 26,
    paddingLeft: 14,
    paddingRight: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.055)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.30)',
  },
  input: {
    flex: 1,
    minWidth: 0,
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '600',
    color: SPATIAL.text,
    paddingVertical: 0,
  },
  inputBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { marginTop: 4 },
  scrollBody: { paddingBottom: 10 },
  sectionLabel: {
    marginTop: 16,
    marginBottom: 10,
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '800',
    letterSpacing: 0.6,
    color: SPATIAL.limeSoft,
  },
  tileWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  tile: {
    paddingVertical: 13,
    paddingHorizontal: 6,
    borderRadius: 18,
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
  },
  tileIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: SPATIAL.limeDim,
    borderWidth: 1,
    borderColor: SPATIAL.limeLine,
  },
  tileLabel: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '800',
    color: SPATIAL.text,
    letterSpacing: -0.1,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 11,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.07)',
  },
  resultIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: SPATIAL.limeDim,
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.22)',
  },
  resultBody: { flex: 1, minWidth: 0 },
  resultTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    color: SPATIAL.text,
    letterSpacing: -0.2,
  },
  resultMeta: {
    marginTop: 2,
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '500',
    color: SPATIAL.text3,
  },
  kindJob: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: SPATIAL.lime,
  },
  kindJobText: { fontSize: 11.5, lineHeight: 14, fontWeight: '900', color: SPATIAL.onLime },
  kindSeeker: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  kindSeekerText: { fontSize: 11.5, lineHeight: 14, fontWeight: '800', color: SPATIAL.text2 },
  payText: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '900',
    color: SPATIAL.lime,
    letterSpacing: -0.2,
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 22,
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.035)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    borderStyle: 'dashed',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '800',
    color: SPATIAL.text2,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '500',
    color: SPATIAL.text3,
    textAlign: 'center',
  },
});

export default HomeCommandSheet;
