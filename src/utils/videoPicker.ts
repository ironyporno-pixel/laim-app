/**
 * 영상 고르기 공통 헬퍼 — iOS 내장 압축(720p H.264) + 최대 길이·용량 체크 (2027-01-02 · 무료 OTA)
 *
 *  · 새 네이티브 패키지 없음 — 이미 빌드(58.0.10)에 있는 expo-image-picker 의 VideoExportPreset 만 쓴다.
 *  · 앨범: allowsEditing(자르기 화면) + videoExportPreset H264_1280x720 + videoMaxDuration 60초
 *          → 고르는 순간 720p H.264 로 다시 압축하고 60초로 자른다.
 *  · 카메라: videoMaxDuration 60초 + Medium 화질(내장 제한)
 *  · 고른 뒤에도 길이(60초)·용량(30MB)을 한 번 더 확인한다(checkPickedVideo) — 넘으면 error 문구를 돌려준다.
 *  · 웹: <input type=file accept="video/*"> — 브라우저에서는 압축 없이 고른 파일 그대로(같은 한도 검사).
 */
import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

import type { PendingChatVideo } from '@/domain/types';
import { VIDEO_COMPRESS_LIMITS, VIDEO_LIMIT_TEXT, checkPickedVideo } from '@/domain/videoCompress';

/** iOS 내장 익스포트 프리셋 — 720p H.264 (enum 이 없는 빌드면 540p 로 대신) */
export function iosVideoExportPreset(): ImagePicker.VideoExportPreset {
  return (
    ImagePicker.VideoExportPreset.H264_1280x720 ??
    ImagePicker.VideoExportPreset.H264_960x540 ??
    ImagePicker.VideoExportPreset.MediumQuality
  );
}

/** 앨범에서 영상 고르기 옵션 — 자르기 · 60초 · 720p H.264 익스포트 */
export function videoLibraryOptions(maxSeconds: number = Math.round(VIDEO_COMPRESS_LIMITS.maxDurationMs / 1000)): ImagePicker.ImagePickerOptions {
  return {
    mediaTypes: ['videos'],
    allowsEditing: true,
    videoMaxDuration: maxSeconds,
    videoExportPreset: iosVideoExportPreset(),
    quality: 1,
  };
}

/** 카메라로 영상 찍기 옵션 — 60초 제한 · Medium 화질 */
export function videoCameraOptions(maxSeconds: number = Math.round(VIDEO_COMPRESS_LIMITS.maxDurationMs / 1000)): ImagePicker.ImagePickerOptions {
  return {
    mediaTypes: ['videos'],
    videoMaxDuration: maxSeconds,
    videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
    quality: 1,
  };
}

export interface VideoPickResult {
  video: PendingChatVideo | null;
  denied?: boolean;
  /** 길이·용량 한도를 넘었을 때의 안내 (화면이 그대로 보여 준다) */
  error?: string;
}

function assetToVideo(a: ImagePicker.ImagePickerAsset): PendingChatVideo {
  const mime = a.mimeType === 'video/quicktime' || a.uri.toLowerCase().endsWith('.mov') ? 'video/quicktime' : 'video/mp4';
  return {
    uri: a.uri,
    mime,
    durationMs: Math.round(a.duration ?? 0),
    width: a.width ?? 0,
    height: a.height ?? 0,
    fileSize: a.fileSize,
  };
}

/**
 * 영상 고르기/찍기 — 권한 확인 → iOS 내장 압축(720p H.264 · 60초) → 길이·용량 검사.
 *  · 취소하면 { video: null }
 *  · 권한 거부 { video: null, denied: true } → 화면이 설정 안내
 *  · 한도 초과 { video: null, error: '영상은 60초까지…' } → 화면이 안내
 */
export async function pickCompressedVideo(source: 'camera' | 'library'): Promise<VideoPickResult> {
  if (Platform.OS !== 'web') {
    const perm =
      source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return { video: null, denied: true };

    const res =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(videoCameraOptions())
        : await ImagePicker.launchImageLibraryAsync(videoLibraryOptions());
    if (res.canceled || !res.assets?.length) return { video: null };
    const video = assetToVideo(res.assets[0]);
    const check = checkPickedVideo(video);
    if (!check.ok) return { video: null, error: check.error };
    return { video };
  }

  if (typeof document === 'undefined') return { video: null };
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'video/*';
    if (source === 'camera') input.setAttribute('capture', 'environment');
    input.style.display = 'none';
    const cleanup = () => {
      if (input.parentNode) input.parentNode.removeChild(input);
    };
    input.onchange = () => {
      const file = input.files?.[0];
      cleanup();
      if (!file) {
        resolve({ video: null });
        return;
      }
      const uri = URL.createObjectURL(file);
      const mime = file.type || 'video/mp4';
      const finish = (durationMs: number, width: number, height: number) => {
        const video: PendingChatVideo = { uri, mime, durationMs, width, height, fileSize: file.size };
        const check = checkPickedVideo(video);
        if (!check.ok) resolve({ video: null, error: check.error });
        else resolve({ video });
      };
      const probe = document.createElement('video');
      probe.preload = 'metadata';
      probe.onloadedmetadata = () =>
        finish(Math.round((probe.duration || 0) * 1000), probe.videoWidth || 0, probe.videoHeight || 0);
      probe.onerror = () => finish(0, 0, 0);
      probe.src = uri;
    };
    input.oncancel = () => {
      cleanup();
      resolve({ video: null });
    };
    document.body.appendChild(input);
    input.click();
  });
}

/** 한도 문구 한 줄 — '최대 60초 · 30MB · 고르면 720p (H.264)로 자동 압축' (메뉴 안내용) */
export const VIDEO_PICK_HINT = `${VIDEO_LIMIT_TEXT} · 고르면 ${VIDEO_COMPRESS_LIMITS.presetLabel}로 자동 압축`;
