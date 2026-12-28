import React, { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Modal, ScrollView, type ScrollViewInstance, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ScanPhoto } from '@/domain/scanStore';
import { PressableScale } from '@/components/PressableScale';
import { colors, themedStyles } from '@/theme/tokens';

/**
 * 3D 스캔 현장 사진 뷰어 (전체화면 모달) — 새 네이티브 모듈 없이 순수 RN + expo-image 로만 구현
 *
 *  · 일반 사진(photo): 화면에 꽉 차게 미리 보기 + − / + 배율
 *  · 파노라마·360° 사진(pano): 가로 ScrollView 를 손가락으로 좌우로 밀어 둘러본다.
 *    '360° 이어 보기(루프)' 를 켜면 사진을 가로로 3장 이어 붙여 가운데를 보여 주고, 양 끝에 닿기 전에
 *    몰래 가운데로 되돌려 끝없이 도는 것처럼 보이게 한다.
 *  · 구면 자동 스티칭·3D 공간 재구성(가우시안 스플래팅 등)은 네이티브 엔진이 필요해 이번 범위가 아니다 —
 *    아이폰 파노라마·360° 카메라 사진을 올려 좌우로 돌려 보는 것까지만 한다.
 */

const ZOOM_STEPS = [1, 1.5, 2, 3];
const PHOTO_ZOOM_STEPS = [1, 1.5, 2];
const PANO_HEIGHT_RATIO = 0.56;

type Props = {
  visible: boolean;
  photo: ScanPhoto | null;
  /** 사진이 붙은 스캔 이름 (헤더 표시용) */
  scanName?: string;
  onClose: () => void;
  onDelete?: (photo: ScanPhoto) => void;
};

export function ScanPhotoViewer({ visible, photo, scanName, onClose, onDelete }: Props) {
  const [zoomIdx, setZoomIdx] = useState(0);
  const [loop, setLoop] = useState(false);
  const [loadedRatio, setLoadedRatio] = useState(0);
  const [win, setWin] = useState({ width: 390, height: 844 });
  const scrollRef = useRef<ScrollViewInstance>(null);

  useEffect(() => {
    if (!visible) return;
    setZoomIdx(0);
    setLoop(false);
    setLoadedRatio(0);
  }, [visible, photo?.id]);

  if (!photo) return null;

  const isPano = photo.kind === 'pano';
  const steps = isPano ? ZOOM_STEPS : PHOTO_ZOOM_STEPS;
  const clampedIdx = Math.min(Math.max(0, zoomIdx), steps.length - 1);
  const zoom = steps[clampedIdx];
  const zoomLabel = `${zoom.toFixed(1)}×`;

  // 사진 비율(w/h) — 불러오기 전에는 저장해 둔 width/height, 그것도 없으면 파노라마 평균(3:1)
  const ratio = loadedRatio || (photo.width && photo.height ? photo.width / photo.height : 0) || (isPano ? 3 : 1.4);

  const panoH = Math.max(200, Math.round(win.height * PANO_HEIGHT_RATIO));
  const panoW = Math.max(1, Math.round(panoH * ratio * zoom));
  const copies = isPano && loop ? 3 : 1;
  const panoKey = `${photo.id}-${clampedIdx}-${loop ? 'loop' : 'single'}`;

  const recenterLoop = (x: number) => {
    if (!isPano || !loop) return;
    if (x < panoW * 0.5) scrollRef.current?.scrollTo({ x: x + panoW, animated: false });
    else if (x > panoW * 1.5) scrollRef.current?.scrollTo({ x: x - panoW, animated: false });
  };

  return (
    <Modal
      visible={visible}
      animationType="fade"
      onRequestClose={onClose}
      presentationStyle="overFullScreen"
      statusBarTranslucent
    >
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        <View style={styles.head}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={styles.headTitleRow}>
              <Text style={styles.headTitle}>{isPano ? '360° · 파노라마' : '현장 사진'}</Text>
              {isPano ? (
                <View style={styles.panoTag}>
                  <Text style={styles.panoTagText}>360°</Text>
                </View>
              ) : null}
            </View>
            {scanName ? (
              <Text style={styles.headSub} numberOfLines={1}>
                {scanName}
              </Text>
            ) : null}
          </View>
          {onDelete ? (
            <PressableScale
              onPress={() => onDelete(photo)}
              style={styles.headBtn}
              haptic="light"
              accessibilityLabel="사진 삭제"
            >
              <Ionicons name="trash-outline" size={18} color="#FF8072" />
            </PressableScale>
          ) : null}
          <PressableScale onPress={onClose} style={styles.headBtn} haptic="light" accessibilityLabel="사진 닫기">
            <Ionicons name="close" size={20} color="#FFFFFF" />
            <Text style={styles.headBtnText}>닫기</Text>
          </PressableScale>
        </View>

        <View style={styles.stage} onLayout={(e) => setWin({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
          {isPano ? (
            <ScrollView
              key={panoKey}
              ref={scrollRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentOffset={{ x: loop ? panoW : 0, y: 0 }}
              onMomentumScrollEnd={(e) => recenterLoop(e.nativeEvent.contentOffset.x)}
              onScrollEndDrag={(e) => recenterLoop(e.nativeEvent.contentOffset.x)}
              scrollEventThrottle={16}
              style={{ height: panoH }}
              contentContainerStyle={{ height: panoH }}
            >
              {Array.from({ length: copies }).map((_, i) => (
                <Image
                  key={`${panoKey}-img-${i}`}
                  source={{ uri: photo.uri }}
                  style={{ width: panoW, height: panoH }}
                  contentFit="fill"
                  transition={120}
                  onLoad={(e) => {
                    const w = e.source?.width ?? 0;
                    const h = e.source?.height ?? 0;
                    if (w > 0 && h > 0) setLoadedRatio(w / h);
                  }}
                />
              ))}
            </ScrollView>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.photoScrollContent}
            >
              <Image
                source={{ uri: photo.uri }}
                style={{ width: Math.round(win.width * zoom), height: Math.round(win.height * 0.64) }}
                contentFit="contain"
                transition={120}
                onLoad={(e) => {
                  const w = e.source?.width ?? 0;
                  const h = e.source?.height ?? 0;
                  if (w > 0 && h > 0) setLoadedRatio(w / h);
                }}
              />
            </ScrollView>
          )}
        </View>

        {isPano ? (
          <Text style={styles.swipeHint}>
            {loop ? '360° 이어 보기 — 좌우 어느 쪽으로 밀어도 끝없이 돌아가요' : '◀ 좌우로 밀어 둘러보세요 ▶'}
          </Text>
        ) : (
          <Text style={styles.swipeHint}>사진을 좌우로 밀어 보고 − / + 로 확대할 수 있어요</Text>
        )}

        <View style={styles.controls}>
          <PressableScale
            onPress={() => setZoomIdx(Math.max(0, clampedIdx - 1))}
            style={[styles.ctrlBtn, clampedIdx === 0 && styles.ctrlBtnOff]}
            haptic="light"
            accessibilityLabel="축소"
          >
            <Ionicons name="remove" size={18} color="#FFFFFF" />
          </PressableScale>
          <Text style={styles.zoomText}>{zoomLabel}</Text>
          <PressableScale
            onPress={() => setZoomIdx(Math.min(steps.length - 1, clampedIdx + 1))}
            style={[styles.ctrlBtn, clampedIdx === steps.length - 1 && styles.ctrlBtnOff]}
            haptic="light"
            accessibilityLabel="확대"
          >
            <Ionicons name="add" size={18} color="#FFFFFF" />
          </PressableScale>

          {isPano ? (
            <PressableScale
              onPress={() => setLoop((v) => !v)}
              style={[styles.loopBtn, loop && styles.loopBtnOn]}
              haptic="light"
            >
              <Ionicons name={loop ? 'sync-circle' : 'sync-circle-outline'} size={16} color={loop ? '#0E0F10' : '#C8FF3E'} />
              <Text style={[styles.loopText, loop && styles.loopTextOn]}>360° 이어 보기</Text>
            </PressableScale>
          ) : null}
        </View>

        {isPano ? (
          <Text style={styles.note}>
            아이폰 파노라마·360° 카메라 사진을 올려 좌우로 돌려 볼 수 있어요. 구면 자동 스티칭·3D 공간 재구성은 지원하지
            않아요.
          </Text>
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  headTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headTitle: { color: colors.ink, fontSize: 17, fontWeight: '800' },
  headSub: { color: colors.ink3, fontSize: 12.5, marginTop: 2 },
  panoTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.limeLine,
  },
  panoTagText: { color: colors.limeInk, fontSize: 11, fontWeight: '800' },
  headBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.cardBorder2,
  },
  headBtnText: { color: colors.ink, fontSize: 13.5, fontWeight: '800' },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  photoScrollContent: { alignItems: 'center' },
  swipeHint: { color: colors.ink3, fontSize: 12.5, textAlign: 'center', paddingHorizontal: 20, paddingTop: 8 },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  ctrlBtn: {
    width: 44,
    height: 44,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface3,
  },
  ctrlBtnOff: { opacity: 0.35 },
  zoomText: { color: colors.ink, fontSize: 15, fontWeight: '800', minWidth: 50, textAlign: 'center' },
  loopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.limeLine,
    backgroundColor: colors.limeDim,
  },
  loopBtnOn: { backgroundColor: colors.lime, borderColor: colors.lime },
  loopText: { color: colors.limeInk, fontSize: 13, fontWeight: '800' },
  loopTextOn: { color: colors.onLime },
  note: { color: colors.ink4, fontSize: 11.5, lineHeight: 16, textAlign: 'center', paddingHorizontal: 24, paddingTop: 8, paddingBottom: 6 },
  }),
);
