// 실행: node --experimental-strip-types --test tests/videoCompress.test.mjs
// 영상 업로드 자동 압축(공통 헬퍼 · 2027-01-02) — 최대 60초 · 30MB · iOS 720p(H.264) 프리셋
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  VIDEO_COMPRESS_LIMITS,
  VIDEO_LIMIT_TEXT,
  VIDEO_TOO_LARGE_MESSAGE,
  VIDEO_TOO_LONG_MESSAGE,
  checkPickedVideo,
  pickedVideoProblem,
  videoDurationText,
  videoInfoLine,
  videoSizeText,
} from '../src/domain/videoCompress.ts';
import { CHAT_VIDEO_MAX_BYTES, CHAT_VIDEO_MAX_MS } from '../src/domain/chatMedia.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('영상 한도 — 60초 · 30MB · 720p(H.264) (서버 채팅 한도와 같은 값)', () => {
  assert.equal(VIDEO_COMPRESS_LIMITS.maxDurationMs, 60_000);
  assert.equal(VIDEO_COMPRESS_LIMITS.maxBytes, 30_000_000);
  assert.equal(VIDEO_COMPRESS_LIMITS.presetName, 'H264_1280x720');
  assert.equal(VIDEO_COMPRESS_LIMITS.presetLabel, '720p (H.264)');
  assert.equal(VIDEO_COMPRESS_LIMITS.maxDurationMs, CHAT_VIDEO_MAX_MS);
  assert.equal(VIDEO_COMPRESS_LIMITS.maxBytes, CHAT_VIDEO_MAX_BYTES);
  assert.equal(VIDEO_LIMIT_TEXT, '최대 60초 · 30MB');
});

test('checkPickedVideo — 한도 안 · 길이 초과 · 용량 초과 · 모르는 값은 통과', () => {
  assert.deepEqual(checkPickedVideo({ durationMs: 12_000, fileSize: 8_000_000 }), { ok: true, error: '', tooLong: false, tooLarge: false });
  assert.equal(checkPickedVideo({ durationMs: 60_000, fileSize: 30_000_000 }).ok, true, '정확히 한도는 통과');
  assert.equal(checkPickedVideo({ durationMs: 61_500 }).ok, true, '1.5초 여유(서버 chatVideoProblem 과 같은 규칙)');
  const long = checkPickedVideo({ durationMs: 61_501, fileSize: 1_000_000 });
  assert.equal(long.ok, false);
  assert.equal(long.tooLong, true);
  assert.equal(long.error, VIDEO_TOO_LONG_MESSAGE);
  assert.ok(long.error.includes('60초'));
  const big = checkPickedVideo({ durationMs: 10_000, fileSize: 30_000_001 });
  assert.equal(big.ok, false);
  assert.equal(big.tooLarge, true);
  assert.equal(big.error, VIDEO_TOO_LARGE_MESSAGE);
  assert.ok(big.error.includes('30MB'));
  // 둘 다 넘으면 길이 안내 먼저
  assert.equal(checkPickedVideo({ durationMs: 90_000, fileSize: 50_000_000 }).error, VIDEO_TOO_LONG_MESSAGE);
  // 기기가 길이·용량을 안 알려 주면 막지 않는다
  assert.equal(checkPickedVideo(null).ok, true);
  assert.equal(checkPickedVideo({}).ok, true);
  assert.equal(checkPickedVideo({ durationMs: 0, fileSize: null }).ok, true);
  // pickedVideoProblem — 문제 있으면 안내, 없으면 ''
  assert.equal(pickedVideoProblem({ durationMs: 5_000, fileSize: 100 }), '');
  assert.equal(pickedVideoProblem({ durationMs: 80_000 }), VIDEO_TOO_LONG_MESSAGE);
});

test('표기 도우미 — 크기 · 길이 · 한 줄 요약', () => {
  assert.equal(videoSizeText(12_400_000), '12.4MB');
  assert.equal(videoSizeText(820_000), '820KB');
  assert.equal(videoSizeText(500), '1KB');
  assert.equal(videoSizeText(0), '');
  assert.equal(videoSizeText(null), '');
  assert.equal(videoDurationText(42_000), '0:42');
  assert.equal(videoDurationText(60_000), '1:00');
  assert.equal(videoDurationText(75_400), '1:15');
  assert.equal(videoInfoLine({ durationMs: 42_000, fileSize: 12_400_000 }), '0:42 · 12.4MB · 720p (H.264)');
  assert.equal(videoInfoLine({}), '720p (H.264)');
});

test('소스 — 공통 영상 헬퍼가 iOS 720p 프리셋 · 자르기 · 60초 · 한도 검사를 걸고, 채팅이 그 헬퍼를 쓴다', () => {
  const helper = read('src/utils/videoPicker.ts');
  for (const s of [
    'VideoExportPreset.H264_1280x720',
    'allowsEditing: true',
    'videoMaxDuration: maxSeconds',
    'videoExportPreset: iosVideoExportPreset()',
    'mediaTypes: [\'videos\']',
    'videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium',
    'checkPickedVideo(video)',
    'error: check.error',
    'requestCameraPermissionsAsync',
    'requestMediaLibraryPermissionsAsync',
    'accept = \'video/*\'',
    'VIDEO_LIMIT_TEXT',
  ]) {
    assert.ok(helper.includes(s), `videoPicker: ${s}`);
  }
  // 채팅 영상 고르기(photoPicker.pickChatVideo)는 공통 헬퍼에 맡긴다
  const picker = read('src/utils/photoPicker.ts');
  assert.ok(picker.includes('pickCompressedVideo(source)'));
  assert.ok(picker.includes("import { pickCompressedVideo } from '@/utils/videoPicker'"));
  assert.ok(!picker.includes('ImagePicker.VideoExportPreset'), '예전 540p 직접 지정 제거');
  assert.ok(picker.includes('error?: string'));
  // 채팅 화면 — 한도 안내를 그대로 보여 준다 · 메뉴 문구에 720p 압축 표시
  const room = read('src/app/room/[roomId].tsx');
  assert.ok(room.includes('if (res.error)') && room.includes("showNotice('영상을 보낼 수 없어요', res.error)"));
  assert.ok(room.includes('720p 압축'));
  // 영상 첨부가 있는 곳은 채팅뿐 — 구인(register)·구직(seeker)·커뮤니티(community)는 사진만 (mediaTypes images)
  for (const f of ['src/app/register.tsx', 'src/app/seeker.tsx', 'src/app/(tabs)/community.tsx']) {
    const src = read(f);
    assert.ok(!src.includes("'videos'") && !src.includes('launchImageLibraryAsync'), `${f} 영상 선택 없음`);
  }
  const reg = read('src/app/register.tsx');
  assert.ok(reg.includes('pickImages(10 - photos.length)'), '구인 등록 — 사진만 (pickImages post 프리셋 1080px 압축)');
  const comm = read('src/app/(tabs)/community.tsx');
  assert.ok(comm.includes('pickImages(10 - photos.length)'), '커뮤니티 글쓰기 — 사진만 (post 프리셋 1080px 압축)');
  // 사진 압축은 그대로 — pickImages 의 post 프리셋(shrinkAssets 단계 압축)이 살아 있다
  assert.ok(picker.includes("preset: UploadPresetName = 'post'") && picker.includes('manipulateAsync(a.uri, action ? [action] : []'));
});
