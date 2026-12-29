import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { PressableScale } from '@/components/PressableScale';
import type { ToolFallback } from '@/domain/toolsCatalog';
import { colors, radius, sp, themedStyles, useThemeVersion } from '@/theme/tokens';

/**
 * 카메라·센서를 쓸 수 없는 기기(웹 · 구형 · 빌드 미지원)에서 도구를 열었을 때 보여 주는 짧은 안내.
 *
 *  · 기능이 그냥 죽지 않고 "이 기기에서는 카메라·센서를 쓸 수 없어요" 를 한눈에 보여 준다.
 *  · 3D 스캔 · AR 줄자는 '사진 찍고 치수 직접 넣기' → 물량 계산(치수 직접 입력) 도구로 이어 준다.
 *  · 버튼은 현재 도구 화면을 치수 직접 입력 도구로 바꿔 연다(끄면 도구 메뉴 그리드로 돌아감).
 */
export function SensorFallback({ info }: { info: ToolFallback }) {
  useThemeVersion();
  const router = useRouter();

  return (
    <View style={styles.card}>
      <View style={styles.headRow}>
        <View style={styles.iconWrap}>
          <Ionicons name="phone-portrait-outline" size={22} color={colors.limeInk} />
        </View>
        <Text style={styles.title}>{info.title}</Text>
      </View>
      <Text style={styles.body}>{info.body}</Text>

      {info.manualTool && info.manualLabel ? (
        <PressableScale
          onPress={() => {
            router.replace({ pathname: '/tool/[id]', params: { id: info.manualTool! } } as never);
          }}
          style={styles.manualBtn}
          haptic="medium"
        >
          <Ionicons name="camera-outline" size={18} color={colors.onLime} />
          <Text style={styles.manualBtnText}>{info.manualLabel}</Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: colors.limeLine,
      padding: sp.lg,
      gap: sp.sm,
    },
    headRow: { flexDirection: 'row', alignItems: 'center', gap: sp.sm },
    iconWrap: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.limeDim,
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: { flex: 1, fontSize: 17.5, lineHeight: 24, fontWeight: '800', color: colors.ink },
    body: { fontSize: 15, lineHeight: 22, fontWeight: '500', color: colors.ink2 },
    manualBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      minHeight: 52,
      marginTop: 4,
      borderRadius: radius.pill,
      backgroundColor: colors.lime,
    },
    manualBtnText: { fontSize: 16.5, fontWeight: '800', color: colors.onLime },
  }),
);
