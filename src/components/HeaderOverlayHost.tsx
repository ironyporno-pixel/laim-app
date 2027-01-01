import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'expo-router';

import { AlertSheet } from './AlertSheet';
import { BottomSheet } from './BottomSheet';
import { LoginSheet } from './LoginSheet';
import { MyPanel } from './MyPanel';
import { NotificationsPanel } from './NotificationsPanel';
import { SettingsSheet } from './SettingsSheet';
import { ShopOrdersSheet } from './ShopOrdersSheet';
import { TAB_HEADER_BAR } from './TabTopHeader';
import { WithdrawSheet } from './WithdrawSheet';
import { setHeaderOverlay, useHeaderOverlay } from '@/store/HeaderOverlayStore';
import { setSettingsSheetOpen, useSettingsSheetOpen } from '@/store/SettingsSheetStore';
import { consumeShopOrdersPendingOpen, setShopOrdersOpen, useShopOrdersOpen } from '@/store/ShopOrdersStore';
import { getThemeSkin, useThemeVersion } from '@/theme/tokens';

/** 시트가 닫히는 애니메이션(220ms) 뒤에 다음 모달·화면을 연다 */
const AFTER_CLOSE_MS = 280;

/**
 * 헤더 알림 · 마이 오버레이 시트 호스트 — (tabs)/_layout 에 하나만 둔다 (2026-12-28 대표님 지시).
 *
 *  · 헤더의 종/마이 아이콘(NotificationBell · ProfileIconButton)을 누르면 HeaderOverlayStore 가 바뀌고,
 *    여기서 + 메뉴 시트와 같은 떠 있는 BottomSheet(배경 딤드 + 아래에서 올라옴)로 내용을 띄운다.
 *  · 닫으면 원래 보던 탭 화면 그대로 — 라우트 이동 없음 (/notifications · /(tabs)/my 라우트는 딥링크·푸시용으로 유지).
 *  · 시트 안에서 다른 모달(알림 기준·로그인·회원 탈퇴)이나 화면 이동이 필요하면,
 *    먼저 오버레이를 닫고 220ms 뒤에 이어서 연다 (iOS 에서 Modal 두 개가 겹치지 않게 — + 시트와 같은 규칙).
 */
export function HeaderOverlayHost() {
  // 스킨이 바뀌면 시트 내용 컴포넌트를 스킨별로 새로 마운트한다 — 이전 스킨 색이 남는 '부분만 갱신' 방지
  useThemeVersion();
  const skin = getThemeSkin();
  const router = useRouter();
  const pathname = usePathname();
  const overlay = useHeaderOverlay();
  const settingsOpen = useSettingsSheetOpen();
  /** 「내 주문」 시트(자재 편집샵 주문/견적 요청 내역) — 마이 탭 「내 주문」 타일에서 열린다 */
  const shopOrdersOpen = useShopOrdersOpen();
  const [loginOpen, setLoginOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [alertOpen, setAlertOpen] = useState(false);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  // 화면(탭)이 바뀌면 「내 프로필 · 설정」 카드를 닫는다 — 카드가 다른 화면 위에 얹혀 남지 않게
  // 2027-01-02: 자재 편집샵(/shop)의 「내 주문 보기」는 requestShopOrdersOpen() 으로 신호를 남긴다 —
  //   이 화면으로 돌아온 순간(경로 변경) 그 신호를 한 번 받아「내 주문」 시트를 연다.
  const prevPath = useRef(pathname);
  useEffect(() => {
    const changed = prevPath.current !== pathname;
    prevPath.current = pathname;
    if (consumeShopOrdersPendingOpen()) {
      if (overlay) setHeaderOverlay(null);
      if (settingsOpen) setSettingsSheetOpen(false);
      setShopOrdersOpen(true);
      return;
    }
    if (!changed) return;
    setSettingsSheetOpen(false);
    setShopOrdersOpen(false);
  }, [pathname, overlay, settingsOpen]);

  const afterClose = useCallback((fn: () => void) => {
    const t = setTimeout(() => {
      timersRef.current = timersRef.current.filter((x) => x !== t);
      fn();
    }, AFTER_CLOSE_MS);
    timersRef.current.push(t);
  }, []);

  useEffect(() => {
    return () => {
      timersRef.current.forEach(clearTimeout);
      timersRef.current = [];
    };
  }, []);

  const close = useCallback(() => setHeaderOverlay(null), []);
  /** 시트 안에서의 모달·화면 이동 — 오버레이를 먼저 닫고 시트가 내려간 뒤에 이어서 연다 */
  const fromSheet = useCallback(
    (fn: () => void) => {
      setHeaderOverlay(null);
      afterClose(fn);
    },
    [afterClose],
  );

  const showNotifications = overlay === 'notifications';
  const showMe = overlay === 'me';
  /** 탭 상단 고정 헤더 자리는 가리지 않게 — 시트가 올라와도 헤더의 X 가 계속 보인다 */
  const headerReserve = TAB_HEADER_BAR + 8;

  return (
    <>
      {/* 알림 오버레이 — 헤더 종이 360° 돌며 X 가 되는 시트 */}
      <BottomSheet visible={showNotifications} onClose={close} floating topReserve={headerReserve}>
        <NotificationsPanel
          key={`notifications-${skin}`}
          variant="sheet"
          onOpenAlert={() => fromSheet(() => setAlertOpen(true))}
          onNavigate={(action) => fromSheet(action)}
        />
      </BottomSheet>

      {/* 마이 오버레이 — 헤더 마이 아이콘이 살짝 돌며 X 가 되는 시트 */}
      <BottomSheet visible={showMe} onClose={close} floating topReserve={headerReserve}>
        <MyPanel
          key={`me-${skin}`}
          variant="sheet"
          onNavigate={(action) => fromSheet(action)}
          onOpenLogin={() => fromSheet(() => setLoginOpen(true))}
          onOpenSettings={() => fromSheet(() => setSettingsSheetOpen(true))}
          onOpenOrders={() => fromSheet(() => setShopOrdersOpen(true))}
        />
      </BottomSheet>

      {/* 「내 프로필 · 설정」 카드 — 마이 탭 프로필 카드에서 열린다 (2026-12-30 개편).
          도크 탭은 BottomSheet 의 도크 탭 층이 이 카드를 먼저 닫고 그 탭으로 옮긴다 */}
      <SettingsSheet
        key={`settings-${skin}`}
        visible={settingsOpen}
        onClose={() => setSettingsSheetOpen(false)}
        onOpenWithdraw={() => {
          setSettingsSheetOpen(false);
          afterClose(() => setWithdrawOpen(true));
        }}
      />

      {/* 시트 안에서 이어 여는 모달들 */}
      {/* 「내 주문」 — 자재 편집샵 주문/견적 요청 내역 (2027-01-02). 자재 편집샵 열기는 시트를 내린 뒤 네이티브 `/shop` 으로 이어서 연다 */}
      <ShopOrdersSheet
        key={`shop-orders-${skin}`}
        onOpenShop={() => router.push('/shop' as never)}
      />

      <AlertSheet key={`alert-${skin}`} visible={alertOpen} onClose={() => setAlertOpen(false)} />
      <LoginSheet
        key={`login-${skin}`}
        visible={loginOpen}
        aboveDock
        onClose={() => setLoginOpen(false)}
        onDone={(isNew) => {
          setLoginOpen(false);
          router.replace((isNew ? '/profile?from=signup' : '/home') as never);
        }}
      />
      <WithdrawSheet
        key={`withdraw-${skin}`}
        visible={withdrawOpen}
        onClose={() => {
          setWithdrawOpen(false);
        }}
      />
    </>
  );
}
