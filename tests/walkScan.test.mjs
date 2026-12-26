// 실행: node --experimental-strip-types --test tests/walkScan.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SPLAT_JOBS_URL,
  SPLAT_VIEWER_URL,
  TORCH_BLINK_INTERVAL_MS,
  WALK_HINTS,
  WALK_MAX_FRAMES,
  WALK_MIN_FRAMES,
  WALK_PRESETS,
  WALK_QUALITY_KEYS,
  buildViewerDims,
  clampWalkZoom,
  distanceBetween,
  effectiveZoomForRelative,
  formatEffectiveZoom,
  formatElapsed,
  formatMeasureMeters,
  formatWalkDistance,
  isValidSplatJobId,
  measureSegments,
  nextTorchMode,
  parseSplatJobStatus,
  planeClassLabel,
  planeClassesSummary,
  splatErrorText,
  splatJobStatusUrl,
  splatResultUrl,
  splatStageLabel,
  splatStatusText,
  splatViewerUrl,
  torchModeLabel,
  viewerErrorText,
  walkCaptureSummary,
  walkHintText,
  walkLensName,
  walkScanTitle,
  zoomForSliderFraction,
  zoomSliderFraction,
} from '../src/domain/walkScan.ts';

const JOB = '0123456789abcdef01234567';

test('프리셋: 빠르게 50장 · 표준 90장 · 고품질 120장, 서버 max_frames(60/90/120) 이내', () => {
  assert.deepEqual(WALK_QUALITY_KEYS, ['fast', 'standard', 'quality']);
  assert.equal(WALK_PRESETS.fast.maxFrames, 50);
  assert.equal(WALK_PRESETS.standard.maxFrames, 90);
  assert.equal(WALK_PRESETS.quality.maxFrames, 120);
  for (const k of WALK_QUALITY_KEYS) {
    const p = WALK_PRESETS[k];
    assert.ok(p.maxFrames <= WALK_MAX_FRAMES, `${k} maxFrames`);
    assert.ok(p.maxFrames >= WALK_MIN_FRAMES);
    assert.ok(p.intervalMs >= 300);
    assert.ok(p.maxEdge <= 2000);
    assert.ok(p.jpegQuality > 0.4 && p.jpegQuality <= 0.95);
  }
});

test('안내 문구: 모든 hint 코드에 한국어 안내가 있고, 모르는 코드는 기본 문구', () => {
  for (const code of Object.keys(WALK_HINTS)) {
    assert.ok(walkHintText(code).length > 4, code);
  }
  assert.match(walkHintText('slow_down'), /천천히/);
  assert.match(walkHintText('keep_moving'), /멈춰/);
  assert.match(walkHintText('limited'), /프레임은 계속/);
  assert.ok(walkHintText('unknown_code').includes('천천히'));
  assert.ok(walkHintText(undefined).includes('천천히'));
});

test('표기: 경과 시간 · 걷은 거리 · 스캔 이름', () => {
  assert.equal(formatElapsed(0), '0:00');
  assert.equal(formatElapsed(65), '1:05');
  assert.equal(formatElapsed(-3), '0:00');
  assert.equal(formatElapsed(NaN), '0:00');
  assert.equal(formatWalkDistance(0), '0m');
  assert.equal(formatWalkDistance(0.42), '42cm');
  assert.equal(formatWalkDistance(12.34), '12.3m');
  assert.equal(walkScanTitle(new Date(2026, 11, 26, 16, 5)), '걸으며 스캔 12-26 16:05');
  assert.equal(walkScanTitle(new Date(2027, 0, 3, 9, 7)), '걸으며 스캔 01-03 09:07');
});

test('주소: 잡 상태 · 결과 · 뷰어 주소와 잡 ID 검증(24자리 hex)', () => {
  assert.equal(SPLAT_JOBS_URL, 'https://laim.co.kr/api/splat/jobs');
  assert.equal(SPLAT_VIEWER_URL, 'https://laim.co.kr/splat/viewer');
  assert.equal(splatJobStatusUrl(JOB), `https://laim.co.kr/api/splat/jobs/${JOB}`);
  assert.equal(splatResultUrl(JOB), `https://laim.co.kr/api/splat/jobs/${JOB}/result?format=splat`);
  assert.equal(splatResultUrl(JOB, 'ply'), `https://laim.co.kr/api/splat/jobs/${JOB}/result?format=ply`);
  assert.equal(splatViewerUrl(JOB), `https://laim.co.kr/splat/viewer?job=${JOB}&v=1`);
  assert.ok(isValidSplatJobId(JOB));
  assert.ok(!isValidSplatJobId('abc'));
  assert.ok(!isValidSplatJobId('0123456789ABCDEF01234567'));
  assert.ok(!isValidSplatJobId(null));
});

test('잡 상태 파싱: queued · running · done · failed · 잘못된 응답', () => {
  assert.equal(parseSplatJobStatus(null), null);
  assert.equal(parseSplatJobStatus({ status: 'weird' }), null);
  assert.equal(parseSplatJobStatus('nope'), null);

  const queued = parseSplatJobStatus({ job_id: JOB, status: 'queued', progress: 0 });
  assert.equal(queued.status, 'queued');
  assert.equal(queued.progress, 0);
  assert.equal(queued.resultUrl, null);

  const running = parseSplatJobStatus({
    job_id: JOB, status: 'running', stage: 'training', progress: 0.61, error: null,
  });
  assert.equal(running.stage, 'training');
  assert.ok(Math.abs(running.progress - 0.61) < 1e-9);
  assert.equal(splatStageLabel('training'), '3D 공간 학습');
  assert.equal(splatStatusText(running), '3D 공간 학습 중… 61%');
  assert.equal(splatStageLabel(null), '준비');
  assert.equal(splatStageLabel('extracting'), '사진 정리');
  assert.equal(splatStageLabel('colmap'), '카메라 위치 계산');
  assert.equal(splatStageLabel('exporting'), '3D 파일 만들기');

  const done = parseSplatJobStatus({
    job_id: JOB, status: 'done', progress: 1, gaussians: 120000, result_url: '/api/splat/jobs/x/result?format=splat',
  });
  assert.equal(done.status, 'done');
  assert.equal(done.gaussians, 120000);
  assert.equal(done.resultUrl, '/api/splat/jobs/x/result?format=splat');
  assert.equal(splatStatusText(done), '3D 공간이 완성됐어요.');

  const failed = parseSplatJobStatus({ status: 'failed', error: 'RuntimeError: boom', progress: 0.4 }, JOB);
  assert.equal(failed.jobId, JOB);
  assert.equal(failed.error, 'RuntimeError: boom');
  assert.equal(splatStatusText(failed), '3D 공간을 만들지 못했어요.');

  // 진행률은 0~1 로 자른다
  const clamped = parseSplatJobStatus({ status: 'running', progress: 4.2 });
  assert.equal(clamped.progress, 1);
  const nan = parseSplatJobStatus({ status: 'running', progress: 'x' });
  assert.equal(nan.progress, 0);
});

test('오류 문구: 서버 코드별 한국어 안내', () => {
  assert.match(splatErrorText(503, 'splat_not_configured'), /아직 준비 중/);
  assert.match(splatErrorText(503, 'splat_not_configured'), /기기에 저장/);
  assert.match(splatErrorText(429, 'splat_busy'), /작업이 많아요/);
  assert.match(splatErrorText(413, 'payload_too_large'), /너무 많거나 커요/);
  assert.match(splatErrorText(502, 'splat_unreachable'), /네트워크/);
  assert.match(splatErrorText(400, 'splat_bad_request', '사진 형식 오류'), /사진 형식 오류/);
  assert.match(splatErrorText(400, 'splat_bad_request'), /받지 못했어요/);
  assert.match(splatErrorText(413, 'whatever'), /너무 많거나 커요/);
  assert.match(splatErrorText(500, 'unknown_code', '서버가 잠깐 문제'), /서버가 잠깐 문제/);
  assert.match(splatErrorText(500, 'unknown_code'), /다시 시도/);

  assert.match(viewerErrorText('webgl2_unavailable'), /WebGL2/);
  assert.match(viewerErrorText('fetch_failed: HTTP 409'), /아직 3D 변환/);
  assert.match(viewerErrorText('fetch_failed: HTTP 404'), /찾을 수 없어요/);
  assert.match(viewerErrorText('fetch_failed: TypeError'), /내려받지 못했어요/);
  assert.match(viewerErrorText('.splat 파일 크기(33B)가 32의 배수가 아닙니다'), /손상/);
  assert.match(viewerErrorText('other'), /열지 못했어요/);
});

test('뷰어에 붙이는 실측 치수(RoomPlan 요약) 목록', () => {
  assert.deepEqual(buildViewerDims(null), []);
  assert.deepEqual(buildViewerDims(undefined), []);

  const summary = {
    floorSqm: 18.4,
    floorEstimated: false,
    wallTotalSqm: 52.1,
    openingAreaSqm: 3.2,
    perimeterM: 17.3,
    avgHeightM: 2.45,
    walls: [
      { id: 'w1', widthM: 4.2, heightM: 2.45, areaSqm: 10.29 },
      { id: 'w2', widthM: 3.1, heightM: 2.45, areaSqm: 7.595 },
    ],
    doors: [{ widthM: 0.85, heightM: 2.1 }],
    windows: [{ widthM: 1.2, heightM: 1.4 }],
    openings: [{ widthM: 0.9, heightM: 2.2 }],
    objectCount: 0,
    roomCount: 1,
  };
  const dims = buildViewerDims(summary);
  const byName = Object.fromEntries(dims.map((d) => [d.name, d]));
  assert.equal(byName['바닥 면적'].unit, 'm2');
  assert.equal(byName['바닥 면적'].value, 18.4);
  assert.match(byName['바닥 면적'].note, /5\.6평/);
  assert.equal(byName['평균 천장고'].value, 2.45);
  assert.equal(byName['벽 1'].value, 4.2);
  assert.match(byName['벽 1'].note, /가로 4\.20m × 높이 2\.45m/);
  assert.equal(byName['문 1'].value, 0.85);
  assert.equal(byName['창문 1'].value, 1.2);
  assert.equal(byName['개구부 1'].value, 0.9);
  assert.equal(byName['둘레 합계'].value, 17.3);
  assert.equal(byName['총 벽 면적'].value, 52.1);
  assert.ok(dims.every((d) => typeof d.value === 'number' && d.value > 0));
});

test('AR 줄자 계산: 두 점 거리 · 표기 · 연속 구간 합', () => {
  const a = { x: 0, y: 0, z: 0 };
  const b = { x: 3, y: 4, z: 0 };
  assert.equal(distanceBetween(a, b), 5);
  assert.equal(distanceBetween(a, a), 0);
  assert.equal(formatMeasureMeters(0.845), '84.5 cm');
  assert.equal(formatMeasureMeters(2.345), '2.35 m');
  assert.equal(formatMeasureMeters(0), '0 cm');
  assert.equal(formatMeasureMeters(NaN), '0 cm');
  const seg = measureSegments([a, { x: 1, y: 0, z: 0 }, { x: 1, y: 0, z: 2 }]);
  assert.deepEqual(seg.segments, [1, 2]);
  assert.equal(seg.total, 3);
  assert.deepEqual(measureSegments([a]), { segments: [], total: 0 });
});

test('렌즈 · 수동 줌(빌드 22): 배율 표기 · 클램프 · 슬라이더 변환', () => {
  assert.equal(formatEffectiveZoom(0.5), '0.5×');
  assert.equal(formatEffectiveZoom(1), '1.0×');
  assert.equal(formatEffectiveZoom(1.46), '1.5×');
  assert.equal(formatEffectiveZoom(5), '5.0×');
  assert.equal(formatEffectiveZoom(0), '1.0×');
  assert.equal(formatEffectiveZoom(NaN), '1.0×');

  // 상대 배율 클램프: 기본 1.0~5.0, 이상한 값은 경계로
  assert.equal(clampWalkZoom(1.5, 1, 5), 1.5);
  assert.equal(clampWalkZoom(0.2, 1, 5), 1);
  assert.equal(clampWalkZoom(9, 1, 5), 5);
  assert.equal(clampWalkZoom(NaN, 1, 5), 1);
  assert.equal(clampWalkZoom(2, 1, 1), 1);
  // 광학 × 상대 = 실제 배율 (초광각 0.5× · 2× 망원)
  assert.equal(effectiveZoomForRelative(1, 0.5), 0.5);
  assert.equal(effectiveZoomForRelative(1.5, 1), 1.5);
  assert.equal(effectiveZoomForRelative(2, 2), 4);
  assert.equal(effectiveZoomForRelative(1, 0), 1);

  // 슬라이더 0~1 ↔ 렌즈 상대 배율
  assert.equal(zoomForSliderFraction(0, 1, 5), 1);
  assert.equal(zoomForSliderFraction(1, 1, 5), 5);
  assert.equal(zoomForSliderFraction(0.5, 1, 5), 3);
  assert.equal(zoomForSliderFraction(-1, 1, 5), 1);
  assert.equal(zoomForSliderFraction(9, 1, 5), 5);
  assert.equal(zoomSliderFraction(1, 1, 5), 0);
  assert.equal(zoomSliderFraction(3, 1, 5), 0.5);
  assert.equal(zoomSliderFraction(9, 1, 5), 1);
  assert.equal(zoomSliderFraction(2, 1, 1), 0);

  assert.equal(walkLensName('ultraWide'), '초광각');
  assert.equal(walkLensName('telephoto'), '망원');
  assert.equal(walkLensName('wide'), '표준');
  assert.equal(walkLensName(null), '표준');
});

test('걸으며 스캔 결과 요약: AR 만 · 초광각 카메라만 · 섞임', () => {
  const arOnly = walkCaptureSummary({ lens: 'wide', zoom: 1, arFrames: 40, cameraFrames: 0, worldMap: true });
  assert.match(arOnly, /AR 카메라\(1×\)/);
  assert.match(arOnly, /ARWorldMap/);
  assert.ok(!walkCaptureSummary({ lens: 'wide', zoom: 1, arFrames: 40, cameraFrames: 0, worldMap: false }).includes('ARWorldMap'));

  const ultra = walkCaptureSummary({ lens: 'ultraWide', zoom: 1, arFrames: 0, cameraFrames: 30 });
  assert.match(ultra, /초광각\(0\.5×\)/);
  assert.match(ultra, /프레임만/);
  const wideZoom = walkCaptureSummary({ lens: 'wide', opticalFactor: 1, zoom: 2, arFrames: 0, cameraFrames: 12 });
  assert.match(wideZoom, /표준\(2\.0×\)/);
  const tele = walkCaptureSummary({ lens: 'telephoto', opticalFactor: 3, zoom: 1, arFrames: 0, cameraFrames: 5 });
  assert.match(tele, /망원\(3\.0×\)/);

  const mixed = walkCaptureSummary({ lens: 'ultraWide', zoom: 1, arFrames: 10, cameraFrames: 20 });
  assert.match(mixed, /함께 모았어요/);
  assert.match(mixed, /프레임만/);

  // 빌드 21 이전 결과(프레임 수 필드 없음) — mode 로만 추정
  assert.match(walkCaptureSummary({ mode: 'ar', worldMap: true }), /AR 카메라/);
  assert.match(walkCaptureSummary({ mode: 'camera' }), /표준\(1\.0×\) 렌즈로 프레임만/);
});

test('안내 문구: 초광각·줌(ar_paused) 힌트가 있고 AR 일시 중지를 알린다', () => {
  assert.ok(WALK_HINTS.ar_paused.length > 4);
  assert.match(walkHintText('ar_paused'), /AR 추적/);
  assert.match(walkHintText('ar_paused'), /1×/);
});

test('손전등(빌드 22): 끔 → 켬 → 깜빡임 → 끔 순환 · 간격 0.2~1초 · 버튼 이름', () => {
  assert.equal(nextTorchMode('off'), 'on');
  assert.equal(nextTorchMode('on'), 'blink');
  assert.equal(nextTorchMode('blink'), 'off');
  assert.ok(TORCH_BLINK_INTERVAL_MS >= 200 && TORCH_BLINK_INTERVAL_MS <= 1000);
  assert.equal(torchModeLabel('off'), '손전등');
  assert.equal(torchModeLabel('on'), '손전등 켬');
  assert.equal(torchModeLabel('blink'), '깜빡임');
});

test('AR 평면(빌드 22): 분류 한국어 이름 · 분류별 개수 요약', () => {
  assert.equal(planeClassLabel('wall'), '벽');
  assert.equal(planeClassLabel('floor'), '바닥');
  assert.equal(planeClassLabel('ceiling'), '천장');
  assert.equal(planeClassLabel('door'), '문');
  assert.equal(planeClassLabel('window'), '창문');
  assert.equal(planeClassLabel('unknown'), '미분류');
  assert.equal(planeClassLabel('mystery'), '기타');
  assert.equal(planeClassLabel(null), '기타');

  assert.equal(planeClassesSummary({ wall: 3, floor: 1, unknown: 2 }), '벽 3 · 미분류 2 · 바닥 1');
  assert.equal(planeClassesSummary({ door: 1 }), '문 1');
  assert.equal(planeClassesSummary({}), '');
  assert.equal(planeClassesSummary(null), '');
  // 0·음수는 빼고, 같은 개수면 키 이름 순 (ceiling < floor)
  assert.equal(planeClassesSummary({ wall: 0, floor: 1, ceiling: 1 }), '천장 1 · 바닥 1');
});
