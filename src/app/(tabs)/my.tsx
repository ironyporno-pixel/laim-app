import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { LoginSheet } from '@/components/LoginSheet';
import { MyPanel } from '@/components/MyPanel';
import { TabTopHeader } from '@/components/TabTopHeader';
import { WithdrawSheet } from '@/components/WithdrawSheet';
import { colors, themedStyles } from '@/theme/tokens';

/**
 * 마이 탭 — 헤더 고정(라임 + 알림 종만, 프로필·동네 칩 없음). 내용은 MyPanel 로 분리돼
 * 헤더 마이 아이콘 오버레이 시트(HeaderOverlayHost)와 함께 쓴다 (2026-12-28).
 */
export default function MyScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [loginOpen, setLoginOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);

  return (
    <View style={styles.root}>
      <SafeAreaView edges={['top']} style={styles.safe}>
        <MyPanel
          variant="screen"
          onOpenLogin={() => setLoginOpen(true)}
          onOpenWithdraw={() => setWithdrawOpen(true)}
        />

        <LoginSheet
          visible={loginOpen}
          aboveDock
          onClose={() => setLoginOpen(false)}
          onDone={(isNew) => {
            setLoginOpen(false);
            router.replace(isNew ? '/profile?from=signup' : '/home');
          }}
        />

        {/* 회원 탈퇴 확인 — 체험 모드는 초기화, 실서버는 안내 + 로그아웃 */}
        <WithdrawSheet visible={withdrawOpen} onClose={() => setWithdrawOpen(false)} />
      </SafeAreaView>

      {/* 마이 탭 — 라임 워드마크·호흡 점 + 알림 종만 (프로필·동네 칩은 넣지 않는다) */}
      <TabTopHeader topInset={insets.top} showProfile={false} showLocation={false} backdrop />
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  safe: { flex: 1 },
}));
