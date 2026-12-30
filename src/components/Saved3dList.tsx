import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';

import { PressableScale } from '@/components/PressableScale';
import {
  saved3dListHeading,
  saved3dMetaLine,
  saved3dSitesLine,
  type Saved3dScan,
} from '@/domain/lidar3dSaved';
import { colors, radius } from '@/theme/tokens';

/**
 * Saved3dList — 「3D 라이다」 저장 목록 (기기 로컬 · 2026-12-31 빌드 30)
 *
 *  · 「3D 라이다」 도구 화면 아래쪽에 쌓이는 저장된 3D들 — 항목을 누르면 「3D로 보기」 뷰어로 다시 연다.
 *  · 한 줄에: 썸네일(있으면 그림 · 없으면 큐브 아이콘) · 이름 · 날짜/크기/삼각형/용량 · 연결한 현장 · [지우기].
 *  · 머리말: '저장된 3D N개 · 총 14.2MB' — 여러 개가 쌓여도 용량을 볼 수 있게.
 *  · 색: Lidar3DTool 처럼 늘 어두운 바탕(리터럴 흰색 계열) 위라 스킨과 무관하게 읽힌다.
 */
export function Saved3dList({
  items,
  onOpen,
  onDelete,
  showEmpty = false,
  emptyText,
  heading,
  maxRows,
}: {
  items: Saved3dScan[];
  onOpen: (item: Saved3dScan) => void;
  onDelete?: (item: Saved3dScan) => void;
  /** 목록이 비었을 때 안내 줄까지 보여 줄지 */
  showEmpty?: boolean;
  emptyText?: string;
  /** 머리말 바꿔 쓰기 — 기본 '저장된 3D N개 · 14.2MB' */
  heading?: string;
  /** 앞에서부터 몇 개만 보여 줄지 (생략하면 전부) */
  maxRows?: number;
}) {
  if (items.length === 0 && !showEmpty) return null;
  const shown = typeof maxRows === 'number' && maxRows > 0 ? items.slice(0, maxRows) : items;

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Ionicons name="albums-outline" size={15} color={colors.lime} />
        <Text style={styles.headText} numberOfLines={1}>
          {heading ?? saved3dListHeading(items)}
        </Text>
      </View>

      {items.length === 0 ? (
        <Text style={styles.empty}>
          {emptyText ?? '저장한 3D가 없어요. 「3D로 보기」에서 [저장]을 누르면 여기에 쌓여요.'}
        </Text>
      ) : (
        shown.map((item) => {
          const meta = saved3dMetaLine(item);
          const sites = saved3dSitesLine(item);
          return (
            <View key={item.id} style={styles.rowWrap}>
              <PressableScale
                onPress={() => onOpen(item)}
                style={styles.row}
                haptic="light"
                pressedScale={0.985}
                accessibilityRole="button"
                accessibilityLabel={`${item.name} 3D로 보기`}>
                <View style={styles.thumb}>
                  {item.thumbnailUri ? (
                    <Image
                      source={{ uri: item.thumbnailUri }}
                      style={StyleSheet.absoluteFill}
                      contentFit="cover"
                      transition={120}
                    />
                  ) : (
                    <Ionicons name="cube-outline" size={22} color={colors.lime} />
                  )}
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.name} numberOfLines={1}>
                    {item.name}
                  </Text>
                  {meta ? (
                    <Text style={styles.meta} numberOfLines={2}>
                      {meta}
                    </Text>
                  ) : null}
                  {sites ? (
                    <View style={styles.siteRow}>
                      <Ionicons name="business-outline" size={11} color={colors.lime} />
                      <Text style={styles.siteText} numberOfLines={1}>
                        {sites}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.45)" />
              </PressableScale>
              {onDelete ? (
                <PressableScale
                  onPress={() => onDelete(item)}
                  style={styles.trash}
                  haptic="light"
                  accessibilityRole="button"
                  accessibilityLabel={`${item.name} 지우기`}>
                  <Ionicons name="trash-outline" size={17} color="#FF9E9E" />
                </PressableScale>
              ) : null}
            </View>
          );
        })
      )}
      {typeof maxRows === 'number' && items.length > shown.length ? (
        <Text style={styles.more}>… 외 {items.length - shown.length}개</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 2 },
  headText: { fontSize: 13, fontWeight: '800', color: 'rgba(255,255,255,0.86)', flexShrink: 1 },
  empty: { fontSize: 12.5, lineHeight: 17, fontWeight: '600', color: 'rgba(255,255,255,0.6)', paddingHorizontal: 2 },
  rowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    paddingRight: 6,
  },
  row: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 8,
    paddingVertical: 8,
    minHeight: 64,
  },
  thumb: {
    width: 48,
    height: 48,
    borderRadius: 12,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(200,255,62,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.22)',
  },
  name: { fontSize: 14.5, fontWeight: '800', color: '#FFFFFF' },
  meta: { marginTop: 2, fontSize: 11.5, lineHeight: 15, fontWeight: '600', color: 'rgba(255,255,255,0.68)' },
  siteRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 },
  siteText: { fontSize: 11.5, fontWeight: '700', color: colors.lime, flexShrink: 1 },
  trash: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  more: { fontSize: 12, fontWeight: '600', color: 'rgba(255,255,255,0.6)', paddingHorizontal: 2 },
});
