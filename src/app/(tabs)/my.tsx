import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AuroraBackground } from '@/components/AuroraBackground';
import { LoginSheet } from '@/components/LoginSheet';
import { MyPanel } from '@/components/MyPanel';
import { TabTopHeader } from '@/components/TabTopHeader';
import { setSettingsSheetOpen } from '@/store/SettingsSheetStore';
import { setShopOrdersOpen } from '@/store/ShopOrdersStore';
import { colors, themedStyles, useThemeVersion } from '@/theme/tokens';
import { useLayout } from '@/hooks/useLayout';

/**
 * 마이 탭 — 헤더 고정(라임 + 알림 종만, 프로필·동네 칩 없음). 내용은 MyPanel 로 분리돼
 * 헤더 마이 아이콘 오버레이 시트(HeaderOverlayHost)와 함께 쓴다 (2026-12-28).
 * 2026-12-30 개편: 프로필 카드를 누르면 「내 프로필 · 설정」 카드(SettingsSheet)가 열린다 —
 * 카드 호스트는 (tabs)/_layout 의 HeaderOverlayHost 에 하나만 있고, 여기서는 스토어로 열기만 한다.
 */
export default function MyScreen() {
  // 화면 루트도 스킨 변경을 구독한다 — 마이 탭에 머문 채 스킨을 바꿔도 배경·헤더가 바로 갱신된다
  useThemeVersion();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const layout = useLayout();
  const [loginOpen, setLoginOpen] = useState(false);

  return (
    <View style={[styles.root, layout.navWidth > 0 && { paddingLeft: layout.navWidth }]}>
      <AuroraBackground />
      <SafeAreaView edges={['top']} style={styles.safe}>
        <MyPanel
          variant="screen"
          onOpenLogin={() => setLoginOpen(true)}
          onOpenSettings={() => setSettingsSheetOpen(true)}
          onOpenOrders={() => setShopOrdersOpen(true)}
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
      </SafeAreaView>

      {/* 마이 탭 — 라임 워드마크·호흡 점 + 알림 종만 (프로필·동네 칩은 넣지 않는다) */}
      <TabTopHeader topInset={insets.top} showProfile={false} showLocation={false} backdrop />
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.screen },
  safe: { flex: 1 },
}));
