import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AlertSheet } from '@/components/AlertSheet';
import { NotificationsPanel } from '@/components/NotificationsPanel';
import { SwipeBack } from '@/components/SwipeBack';
import { colors, themedStyles } from '@/theme/tokens';

/**
 * 알림 라우트 (/notifications) — 푸시 알림 탭·딥링크 진입용으로 그대로 유지한다 (2026-12-28).
 * 헤더의 알림 종은 이 화면으로 이동하지 않고 오버레이 시트(HeaderOverlayHost)로 같은 내용을 연다.
 */
export default function NotificationsScreen() {
  const router = useRouter();
  const [alertOpen, setAlertOpen] = useState(false);

  return (
    <SwipeBack>
      <View style={styles.root}>
        <SafeAreaView edges={['top']} style={styles.safe}>
          <NotificationsPanel
            variant="screen"
            onBack={() => router.back()}
            onOpenAlert={() => setAlertOpen(true)}
          />
        </SafeAreaView>
        <AlertSheet visible={alertOpen} onClose={() => setAlertOpen(false)} />
      </View>
    </SwipeBack>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  safe: { flex: 1 },
}));
