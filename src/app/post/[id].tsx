import React from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';

import { PostDetailView } from '@/components/PostDetailView';
import { SwipeBack } from '@/components/SwipeBack';
import { colors, themedStyles } from '@/theme/tokens';

/**
 * 커뮤니티 글 상세 화면 — 알림 딥링크 · 공유 링크(/post/:id)로 바로 들어오는 길.
 * 커뮤니티 목록에서는 이 화면으로 넘어가지 않고 PostDetailSheet(아래에서 올라오는 시트)가 같은 내용을 보여 준다.
 */
export default function CommunityPostDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();
  const postId = params.id;

  return (
    <SwipeBack>
      <KeyboardAvoidingView
        style={styles.root}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <PostDetailView postId={postId} onClose={() => router.back()} onLoggedIn={() => router.back()} />
      </KeyboardAvoidingView>
    </SwipeBack>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
  }),
);
