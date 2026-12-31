import React, { useCallback, useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GhostButton, CircleIconButton } from '@/components/Buttons';
import { PublicProfileNotFound, PublicProfileScreen } from '@/components/PublicProfileScreen';
import { SwipeBack } from '@/components/SwipeBack';
import { apiGetPublicProfile, ApiClientError, getStoredToken } from '@/api/client';
import { normalizePublicProfile, type PublicProfileResponse } from '@/domain/publicProfile';
import { colors, type, themedStyles } from '@/theme/tokens';

type Phase = 'loading' | 'ready' | 'notfound' | 'error';

/**
 * /user/:id — 다른 회원 공개 프로필
 *   서버 GET /api/users/:id 를 읽어 프로필을 보여 준다. 없는 회원·탈퇴·정지 회원은 404 → 친절한 빈 화면.
 */
export default function PublicProfileRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string }>();
  const userId = typeof params.id === 'string' ? params.id : '';
  const [phase, setPhase] = useState<Phase>('loading');
  const [data, setData] = useState<PublicProfileResponse | null>(null);
  const [errorText, setErrorText] = useState('');

  const load = useCallback(async () => {
    if (!userId) {
      setPhase('notfound');
      return;
    }
    setPhase('loading');
    try {
      const res = await apiGetPublicProfile(userId, getStoredToken());
      const normalized = normalizePublicProfile(res);
      if (!normalized) {
        setPhase('notfound');
        return;
      }
      setData(normalized);
      setPhase('ready');
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 404) {
        setPhase('notfound');
        return;
      }
      setErrorText(err instanceof Error ? err.message : '프로필을 불러오지 못했어요.');
      setPhase('error');
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (phase === 'ready' && data) {
    return <PublicProfileScreen data={data} />;
  }

  if (phase === 'notfound') {
    return <PublicProfileNotFound onBack={() => router.back()} />;
  }

  if (phase === 'error') {
    return (
      <SwipeBack>
        <View style={[styles.root, { paddingTop: insets.top + 12, paddingHorizontal: 16 }]}>
          <CircleIconButton icon="chevron-back" onPress={() => router.back()} accessibilityLabel="뒤로" />
          <View style={styles.center}>
            <Ionicons name="cloud-offline-outline" size={40} color={colors.ink4} />
            <Text style={styles.title}>프로필을 불러오지 못했어요</Text>
            <Text style={styles.sub}>{errorText || '잠시 후 다시 시도해 주세요.'}</Text>
            <GhostButton label="다시 시도" icon="refresh-outline" onPress={() => void load()} style={{ marginTop: 8 }} />
          </View>
        </View>
      </SwipeBack>
    );
  }

  return (
    <SwipeBack>
      <View style={[styles.root, { paddingTop: insets.top + 12, paddingHorizontal: 16 }]}>
        <CircleIconButton icon="chevron-back" onPress={() => router.back()} accessibilityLabel="뒤로" />
        <View style={styles.center}>
          <Text style={styles.sub}>프로필을 불러오는 중…</Text>
        </View>
      </View>
    </SwipeBack>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    center: { alignItems: 'center', gap: 10, paddingTop: 120 },
    title: { ...type.screenTitle, fontSize: 21, lineHeight: 29, color: colors.ink, textAlign: 'center' },
    sub: { ...type.body, color: colors.ink3, textAlign: 'center' },
  }),
);
