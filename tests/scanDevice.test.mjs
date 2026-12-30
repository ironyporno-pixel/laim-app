// 실행: node --experimental-strip-types --test tests/scanDevice.test.mjs
// 3D 스캔 기기 판단 순수 함수(src/domain/scanDevice.ts) 단위 테스트
//  · LiDAR 있음 → 3D 스캔 화면 · 없음 → 로드뷰 안내 화면 · 판단 실패 → 로드뷰 안내(안전 폴백)
//  · 안드로이드·웹은 LiDAR 없음과 같은 값(false) · 미지원 화면 문구 점검
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SCAN_ROADVIEW_COPY,
  detectScanDevice,
  formatRecentWalkTag,
  supportsLidarScan,
} from '../src/domain/scanDevice.ts';

test('아이폰 + LiDAR 있음 → 3D 실측 스캔 화면 (mode scan3d)', () => {
  const d = detectScanDevice({ platform: 'ios', nativeAvailable: true, lidarMeshSupported: true });
  assert.equal(d.mode, 'scan3d');
  assert.equal(d.reason, 'lidar');
  assert.equal(d.lidar, true);
  assert.equal(supportsLidarScan({ platform: 'ios', nativeAvailable: true, lidarMeshSupported: true }), true);
});

test('아이폰 + LiDAR 없음(일반 모델) → 로드뷰 안내 화면', () => {
  const d = detectScanDevice({ platform: 'ios', nativeAvailable: true, lidarMeshSupported: false });
  assert.equal(d.mode, 'roadview');
  assert.equal(d.reason, 'no_lidar');
  assert.equal(d.lidar, false);
  assert.equal(supportsLidarScan({ platform: 'ios', nativeAvailable: true, lidarMeshSupported: false }), false);
});

test('판단 실패(null·undefined·네이티브 없음) → 로드뷰 안내로 안전 폴백', () => {
  for (const input of [
    { platform: 'ios', nativeAvailable: true, lidarMeshSupported: null },
    { platform: 'ios', nativeAvailable: true, lidarMeshSupported: undefined },
    { platform: 'ios', nativeAvailable: true },
    { platform: 'ios', nativeAvailable: true, lidarMeshSupported: 'yes' },
    { platform: 'ios', nativeAvailable: true, lidarMeshSupported: 1 },
    { platform: 'ios', nativeAvailable: false, lidarMeshSupported: true },
    { platform: 'ios', nativeAvailable: null, lidarMeshSupported: null },
  ]) {
    const d = detectScanDevice(input);
    assert.equal(d.mode, 'roadview', `폴백: ${JSON.stringify(input)}`);
    assert.equal(d.reason, 'unknown', `사유 unknown: ${JSON.stringify(input)}`);
    assert.equal(d.lidar, null, `알 수 없음: ${JSON.stringify(input)}`);
    assert.equal(supportsLidarScan(input), false);
  }
  // 입력 자체가 없어도 죽지 않고 로드뷰 안내
  assert.equal(detectScanDevice(null).mode, 'roadview');
  assert.equal(detectScanDevice(undefined).mode, 'roadview');
  assert.equal(detectScanDevice({}).mode, 'roadview');
});

test('안드로이드·웹 → LiDAR 없음과 같은 값(false) · 로드뷰 안내 화면', () => {
  // 네이티브 값이 뭐라 하든 아이폰이 아니면 3D 스캔 화면을 보여 주지 않는다
  for (const platform of ['android', 'web', 'windows', 'macos', '']) {
    const d = detectScanDevice({ platform, nativeAvailable: true, lidarMeshSupported: true });
    assert.equal(d.mode, 'roadview', platform);
    assert.equal(d.reason, 'not_ios', platform);
    assert.equal(d.lidar, false, platform);
    assert.equal(supportsLidarScan({ platform, nativeAvailable: true, lidarMeshSupported: true }), false);
  }
});

test('LiDAR 이 true 인 경우는 아이폰 + 네이티브 있음 + 값 true 뿐이다', () => {
  let allowed = 0;
  for (const platform of ['ios', 'android', 'web']) {
    for (const nativeAvailable of [true, false]) {
      for (const lidarMeshSupported of [true, false, null, undefined]) {
        const d = detectScanDevice({ platform, nativeAvailable, lidarMeshSupported });
        if (d.mode === 'scan3d') {
          allowed += 1;
          assert.equal(platform, 'ios');
          assert.equal(nativeAvailable, true);
          assert.equal(lidarMeshSupported, true);
          assert.equal(d.reason, 'lidar');
        }
        // mode 는 언제나 둘 중 하나 — 화면이 비는 일은 없다
        assert.ok(d.mode === 'scan3d' || d.mode === 'roadview');
      }
    }
  }
  assert.equal(allowed, 1);
  // 네이티브 유무를 안 알려 줘도 LiDAR 값이 true 면 그 값을 따른다 (ScanTool 은 항상 boolean 을 넘긴다)
  assert.equal(detectScanDevice({ platform: 'ios', lidarMeshSupported: true }).mode, 'scan3d');
});

test('미지원 화면 문구 — 대표님 예시 문구 그대로 · 개발 용어 없음 · 큰 글씨용 짧은 문장', () => {
  assert.equal(SCAN_ROADVIEW_COPY.title, '이 휴대폰은 3D 실측 스캔은 안 돼요');
  assert.equal(SCAN_ROADVIEW_COPY.lead, '대신 걸으며 찍는 360° 로드뷰로 현장을 담아 보세요.');
  assert.equal(SCAN_ROADVIEW_COPY.cta, '걷기 스캔으로 로드뷰 만들기');
  assert.equal(SCAN_ROADVIEW_COPY.lidarNote, 'LiDAR 있는 아이폰 프로에서 3D 스캔이 돼요.');
  assert.ok(SCAN_ROADVIEW_COPY.ctaRecent.includes('로드뷰 만들기'));
  assert.ok(SCAN_ROADVIEW_COPY.steps.length >= 2 && SCAN_ROADVIEW_COPY.steps.length <= 4);

  // 개발 용어 금지 — LiDAR 는 「아이폰 프로에서 3D 스캔이 돼요」 한 줄에만
  const userText = [
    SCAN_ROADVIEW_COPY.eyebrow,
    SCAN_ROADVIEW_COPY.title,
    SCAN_ROADVIEW_COPY.lead,
    SCAN_ROADVIEW_COPY.cta,
    SCAN_ROADVIEW_COPY.ctaRecent,
    SCAN_ROADVIEW_COPY.ctaTours,
    SCAN_ROADVIEW_COPY.walkAgain,
    SCAN_ROADVIEW_COPY.stepsTitle,
    ...SCAN_ROADVIEW_COPY.steps,
    SCAN_ROADVIEW_COPY.tourLink,
  ].join(' ');
  for (const word of ['ARKit', 'RoomPlan', 'USDZ', 'mesh', 'USD', 'API', 'Node', '커밋', 'OTA', 'LiDAR']) {
    assert.equal(userText.includes(word), false, `개발 용어 «${word}» 가 화면 문구에 있으면 안 된다`);
  }
  // 짧은 한 줄 — 문장이 너무 길지 않다
  for (const line of [SCAN_ROADVIEW_COPY.title, SCAN_ROADVIEW_COPY.lead, ...SCAN_ROADVIEW_COPY.steps]) {
    assert.ok(line.length <= 34, `한 줄 ${line.length}자: ${line}`);
  }
});

test('최근 걷기 스캔 알약 문구 — 오늘은 「오늘 HH:MM」, 다른 날은 「M/D HH:MM」, 잘못된 시각은 null', () => {
  const now = new Date(2026, 11, 30, 15, 20).getTime();
  const today = new Date(2026, 11, 30, 9, 5).getTime();
  assert.equal(formatRecentWalkTag(today, 48, now), '최근 걷기 스캔 · 오늘 09:05 · 48장');
  const yesterday = new Date(2026, 11, 29, 21, 7).getTime();
  assert.equal(formatRecentWalkTag(yesterday, 30, now), '최근 걷기 스캔 · 12/29 21:07 · 30장');
  // 프레임 수가 없으면 시각만
  assert.equal(formatRecentWalkTag(today, 0, now), '최근 걷기 스캔 · 오늘 09:05');
  // 잘못된 시각 → 표시하지 않는다
  assert.equal(formatRecentWalkTag(0, 48, now), null);
  assert.equal(formatRecentWalkTag(Number.NaN, 48, now), null);
});
