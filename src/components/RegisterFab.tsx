import React, { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { LoginSheet } from './LoginSheet';
import { PressableScale } from './PressableScale';
import { useApp } from '@/store/AppStore';
import { colors, radius, shadow, type, themedStyles } from '@/theme/tokens';
import type { IoniconName } from './Buttons';

/** 우하단 ＋ 등록 플로팅 버튼 — 누르면 구인 등록 / 구직글 쓰기를 고른다 */
export function RegisterFab() {
  const router = useRouter();
  const { mode } = useApp();
  const [open, setOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);

  // 체험 모드에서는 등록 대신 회원가입부터 이어지게 한다
  const go = (path: '/register' | '/seeker') => {
    setOpen(false);
    if (mode !== 'live') {
      setLoginOpen(true);
      return;
    }
    router.push(path as never);
  };

  return (
    <>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel="등록"
        onPress={() => (mode === 'live' ? setOpen(true) : setLoginOpen(true))}
        haptic="medium"
        style={styles.fab}>
        <Ionicons name="add" size={22} color={colors.onLime} />
        <Text style={styles.fabText}>등록</Text>
      </PressableScale>

      <BottomSheet
        visible={open}
        onClose={() => setOpen(false)}
        title="무엇을 등록할까요?"
        subtitle="구인하는 분은 구인을, 일을 찾는 분은 구직글을 올려요.">
        <View style={{ gap: 10 }}>
          <Option
            icon="briefcase-outline"
            title="구인 등록"
            sub="현장 일손을 구해요 · 공고를 올리면 작업자가 지원해요"
            onPress={() => go('/register')}
          />
          <Option
            icon="create-outline"
            title="구직글 쓰기"
            sub="내 소개와 희망 급여를 올리면 구인하는 분이 봐요"
            onPress={() => go('/seeker')}
          />
        </View>
      </BottomSheet>

      <LoginSheet
        visible={loginOpen}
        onClose={() => setLoginOpen(false)}
        onDone={() => {
          setLoginOpen(false);
          router.replace('/home');
        }}
      />
    </>
  );
}

function Option({
  icon,
  title,
  sub,
  onPress,
}: {
  icon: IoniconName;
  title: string;
  sub: string;
  onPress: () => void;
}) {
  return (
    <PressableScale
      onPress={onPress}
      style={styles.option}
      accessibilityRole="button"
      accessibilityLabel={title}>
      <View style={styles.optionIcon}>
        <Ionicons name={icon} size={22} color={colors.limeInk} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.optionTitle}>{title}</Text>
        <Text style={styles.optionSub}>{sub}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.ink4} />
    </PressableScale>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 18,
    height: 52,
    paddingLeft: 12,
    paddingRight: 18,
    borderRadius: radius.pill,
    backgroundColor: colors.lime,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
    ...shadow,
    shadowOpacity: 0.32,
    shadowRadius: 16,
  },
  fabText: {
    fontSize: 16.5,
    lineHeight: 22,
    fontWeight: '700',
    color: colors.onLime,
    letterSpacing: -0.2,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  optionIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.cardAccent,
  },
  optionTitle: { ...type.cardTitle },
  optionSub: { ...type.small, color: colors.ink3, marginTop: 2, lineHeight: 18 },
}));
