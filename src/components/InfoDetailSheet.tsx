import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { GhostButton, PrimaryButton, CircleIconButton } from './Buttons';
import { CategoryPill } from './CategoryPill';
import type { InfoItem } from '@/api/client';
import { infoSheetModel } from '@/domain/info';
import { openInfoUrlInApp } from '@/utils/info';
import { colors, sp, themedStyles } from '@/theme/tokens';

interface Props {
  /** 읽을 현장 정보 — null 이면 시트가 닫힌다 */
  item: InfoItem | null;
  onClose: () => void;
}

/**
 * 현장 정보 읽기 시트 — 카드를 누르면 앱을 떠나지 않고 아래에서 올라와 요약 전문을 크게 읽는다.
 * · 분류 칩 · 제목(줄 제한 없음) · 요약 전문(줄 제한 없음) · 출처·날짜
 * · 요약이 비어 있으면 그 자리를 숨긴다
 * · 아래 '원문 보기'는 앱 안 브라우저 시트(SFSafariViewController)로 열고, 닫으면 이 시트로 돌아온다
 * · https 원문 주소가 없으면 '원문 보기' 버튼은 숨기고 닫기 버튼만 둔다
 */
export function InfoDetailSheet({ item, onClose }: Props) {
  // 닫힘 애니메이션 동안에도 마지막으로 읽던 내용이 그대로 보이게 마지막 항목을 기억한다
  const [shown, setShown] = useState<InfoItem | null>(item);
  if (item && item !== shown) setShown(item);

  const model = shown ? infoSheetModel(shown) : null;

  return (
    <BottomSheet
      visible={!!item}
      onClose={onClose}
      footer={
        model ? (
          <View style={styles.footer}>
            {model.url ? (
              <PrimaryButton
                label="원문 보기"
                icon="open-outline"
                onPress={() => {
                  void openInfoUrlInApp(model.url);
                }}
              />
            ) : null}
            <GhostButton label="닫기" onPress={onClose} />
          </View>
        ) : null
      }>
      {model ? (
        <View testID="info-detail-sheet" style={styles.body}>
          <View style={styles.topRow}>
            <CategoryPill label={model.category} />
            <CircleIconButton icon="close" onPress={onClose} accessibilityLabel="닫기" size={38} />
          </View>

          <Text style={styles.title} accessibilityRole="header">
            {model.title}
          </Text>

          {model.summary ? <Text style={styles.summary}>{model.summary}</Text> : null}

          {model.meta ? (
            <View style={styles.metaRow}>
              <View style={styles.metaLine} />
              <Text style={styles.meta}>{model.meta}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </BottomSheet>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    body: { gap: 0 },
    topRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: sp.sm,
    },
    title: {
      marginTop: sp.md,
      fontSize: 22,
      lineHeight: 31,
      fontWeight: '800',
      letterSpacing: -0.4,
      color: colors.ink,
    },
    summary: {
      marginTop: sp.md,
      fontSize: 17,
      lineHeight: 28,
      fontWeight: '400',
      letterSpacing: -0.1,
      color: colors.ink2,
    },
    metaRow: { marginTop: sp.lg, gap: sp.sm },
    metaLine: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line2 },
    meta: {
      fontSize: 13.5,
      lineHeight: 19,
      fontWeight: '500',
      color: colors.ink4,
    },
    footer: { gap: sp.sm },
  }),
);
