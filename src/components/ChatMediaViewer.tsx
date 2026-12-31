import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useVideoPlayer, VideoView } from 'expo-video';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { absoluteMediaUrl } from '@/api/client';
import { AppImage } from '@/components/AppImage';
import { formatVideoDuration } from '@/domain/chatMedia';
import type { ChatVideo } from '@/domain/types';
import { colors } from '@/theme/tokens';

/**
 * 채팅 사진·영상 전체 화면 보기 — 새 네이티브 모듈 없이 expo-image · expo-video(둘 다 이미 앱에 포함)로만 만든다.
 *  · 사진: 좌우로 넘겨 보기(여러 장) · 불러오는 동안 로딩 표시
 *  · 영상: 서버 주소(/api/chat-media/<id>)를 절대 주소로 바꿔 재생 · 실패하면 안내 문구
 */

export type ChatMediaViewerState =
  | { kind: 'photos'; images: string[]; index: number }
  | { kind: 'video'; video: ChatVideo }
  | null;

export function ChatMediaViewer({
  state,
  onClose,
}: {
  state: ChatMediaViewerState;
  onClose: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (state?.kind === 'photos') setIndex(Math.min(Math.max(0, state.index), state.images.length - 1));
  }, [state]);

  if (!state) return null;

  const photoState = state.kind === 'photos' ? state : null;
  const photoCount = photoState ? photoState.images.length : 0;

  return (
    <Modal visible animationType="fade" onRequestClose={onClose} presentationStyle="overFullScreen" statusBarTranslucent>
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        <View style={styles.head}>
          <Text style={styles.headText}>
            {state.kind === 'photos'
              ? `사진 ${Math.min(index + 1, photoCount)} / ${photoCount}`
              : `영상 ${formatVideoDuration(state.video.durationMs ?? 0)}`}
          </Text>
          <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={12} accessibilityRole="button" accessibilityLabel="닫기">
            <Ionicons name="close" size={28} color="#FFFFFF" />
          </Pressable>
        </View>

        {state.kind === 'photos' ? (
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            contentOffset={{ x: Math.min(Math.max(0, state.index), photoCount - 1) * width, y: 0 }}
            onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width)))}>
            {state.images.map((uri, i) => (
              <PhotoSlide key={`${i}-${uri.slice(-16)}`} uri={uri} width={width} height={Math.max(200, height - 120)} />
            ))}
          </ScrollView>
        ) : (
          <VideoSlide key={state.video.id} video={state.video} />
        )}

        {photoCount > 1 && photoState ? (
          <View style={styles.dots} pointerEvents="none">
            {photoState.images.map((_, i) => (
              <View key={i} style={[styles.dot, i === index && styles.dotOn]} />
            ))}
          </View>
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

function PhotoSlide({ uri, width, height }: { uri: string; width: number; height: number }) {
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  return (
    <View style={{ width, height, alignItems: 'center', justifyContent: 'center' }}>
      <AppImage
        source={uri}
        tier="full"
        style={{ width, height }}
        contentFit="contain"
        transition={120}
        onLoadStart={() => {
          setLoading(true);
          setFailed(false);
        }}
        onLoad={() => setLoading(false)}
        onError={() => {
          setLoading(false);
          setFailed(true);
        }}
      />
      {loading ? <ActivityIndicator size="large" color={colors.lime} style={StyleSheet.absoluteFill} /> : null}
      {failed ? <Text style={styles.errorText}>사진을 불러오지 못했어요.</Text> : null}
    </View>
  );
}

function VideoSlide({ video }: { video: ChatVideo }) {
  const source = { uri: absoluteMediaUrl(video.url) };
  const player = useVideoPlayer(source, (p) => {
    p.loop = false;
    p.play();
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const sub = player.addListener('statusChange', (payload) => {
      if (payload.status === 'error') setError('영상을 재생하지 못했어요. 보관 기간이 지났거나 연결이 불안정할 수 있어요.');
    });
    return () => sub.remove();
  }, [player]);

  return (
    <View style={styles.videoWrap}>
      <VideoView player={player} style={styles.videoView} nativeControls contentFit="contain" />
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  head: {
    height: 52,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headText: {
    color: '#FFFFFF',
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
  },
  closeBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoView: {
    width: '100%',
    height: '100%',
    backgroundColor: '#000000',
  },
  errorText: {
    position: 'absolute',
    color: '#FFFFFF',
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
    textAlign: 'center',
    paddingHorizontal: 24,
  },
  dots: {
    position: 'absolute',
    bottom: 24,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: 'rgba(255,255,255,0.35)',
  },
  dotOn: {
    backgroundColor: colors.lime,
  },
});
