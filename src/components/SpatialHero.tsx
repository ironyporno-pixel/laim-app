import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, AppState, Easing, Platform, StyleSheet, View, type AppStateStatus } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from 'expo-router';
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';

import { SPATIAL } from '@/theme/spatial';

/** 브랜드 필름 — 깊은 옵시디언 공간에 떠서 천천히 도는 반투명 유리 건축 볼륨 (무음 · 720×1280 · 20초 핑퐁 루프) */
const LOOP_VIDEO = require('@/assets/home/brand-loop.mp4');
/** 0ms 즉시 표시용 첫 프레임 포스터 (영상과 같은 첫 프레임) */
const POSTER_IMAGE = require('@/assets/home/brand-loop-poster.jpg');

/** 페이드인은 네이티브 드라이버로 — 웹에서는 JS 드라이버 */
const NATIVE_DRIVER = Platform.OS !== 'web';

/**
 * SpatialHero — 라임 홈 첫 화면의 브랜드 이미지 배경
 * · 영상 위에 아무것도 얹지 않는 순수 배경 필름(글자·숫자·치수 태그 없음)
 * · 포스터를 바로 아래에 깔아 0ms 즉시 표시하고, 영상이 준비(readyToPlay / 첫 프레임)되면 부드럽게 페이드인
 * · 홈 탭 포커스가 빠지거나(useFocusEffect) 앱이 백그라운드로 가면(AppState) 일시정지 → 복귀 시 자동 재생
 * · motionEnabled === false 또는 동작 줄이기(reduceMotion)면 포스터만 보여 준다
 * · 상·하단 어두운 비네팅 그라데이션으로 헤더 · 헤드라인 · 서브 요약 줄 가독성을 확보하고
 *   아래쪽은 덱 배경(#050608)과 끊김 없이 이어지게 한다
 */
export function SpatialHero({ motion, active = true }: { motion: boolean; active?: boolean }) {
  const [focused, setFocused] = useState(true);
  const [appActive, setAppActive] = useState(() => AppState.currentState === 'active');
  const [firstFrame, setFirstFrame] = useState(false);

  const player = useVideoPlayer(LOOP_VIDEO, (p) => {
    p.loop = true;
    p.muted = true;
    p.volume = 0;
  });

  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const ready = status === 'readyToPlay' || isPlaying || firstFrame;

  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fade, {
      toValue: motion && ready ? 1 : 0,
      duration: motion && ready ? 420 : 0,
      easing: Easing.out(Easing.quad),
      useNativeDriver: NATIVE_DRIVER,
    }).start();
  }, [motion, ready, fade]);

  // 홈 탭에 포커스가 있을 때만 재생 — 다른 탭/화면으로 빠지면 일시정지
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );

  // 앱이 백그라운드·비활성으로 가면 일시정지, 다시 활성화되면 자동 재생
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next: AppStateStatus) => {
      setAppActive(next === 'active');
    });
    return () => sub.remove();
  }, []);

  const shouldPlay = motion && active && focused && appActive;

  useEffect(() => {
    if (shouldPlay) {
      player.play();
    } else {
      player.pause();
    }
  }, [shouldPlay, player]);

  return (
    <View style={styles.wrap} pointerEvents="none">
      {/* 포스터 — 영상이 준비되기 전 0ms부터 즉시 보이는 첫 프레임 */}
      <Image source={POSTER_IMAGE} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} />

      {/* 브랜드 필름 — 준비되면 부드럽게 페이드인 */}
      {motion ? (
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: fade }]}>
          <VideoView
            style={StyleSheet.absoluteFill}
            player={player}
            nativeControls={false}
            contentFit="cover"
            fullscreenOptions={{ enable: false }}
            allowsPictureInPicture={false}
            allowsVideoFrameAnalysis={false}
            playsInline
            pointerEvents="none"
            onFirstFrameRender={() => setFirstFrame(true)}
          />
        </Animated.View>
      ) : null}

      {/* 상단 어두운 비네팅 — 상태 표시줄 · LAIM 헤더 가독성 */}
      <LinearGradient
        colors={['rgba(5,6,8,0.94)', 'rgba(5,6,8,0.60)', 'rgba(5,6,8,0)']}
        locations={[0, 0.42, 1]}
        style={styles.topScrim}
        pointerEvents="none"
      />

      {/* 좌우 은은한 비네팅 — 화면 가장자리로 시선을 모은다 */}
      <LinearGradient
        colors={['rgba(5,6,8,0.50)', 'rgba(5,6,8,0)', 'rgba(5,6,8,0.50)']}
        locations={[0, 0.5, 1]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      {/* 하단 어두운 비네팅 — 헤드라인 · 서브 요약 줄 가독성 + 아래 덱 배경(#050608)으로 자연스럽게 연결 */}
      <LinearGradient
        colors={['rgba(5,6,8,0)', 'rgba(5,6,8,0.55)', 'rgba(5,6,8,0.92)', SPATIAL.bg]}
        locations={[0, 0.42, 0.8, 1]}
        style={styles.bottomScrim}
        pointerEvents="none"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  topScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: '34%',
  },
  bottomScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '52%',
  },
});

export default SpatialHero;
