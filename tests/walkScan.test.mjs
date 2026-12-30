// 실행: node --experimental-strip-types --test tests/walkScan.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SPLAT_JOBS_URL,
  SPLAT_VIEWER_URL,
  TORCH_BLINK_INTERVAL_MS,
  WALK_COVERAGE_CELL_M,
  WALK_COVERAGE_MIN_FRAMES,
  WALK_COVERAGE_SECTORS,
  WALK_COVERAGE_SECTOR_DEG,
  WALK_FRAME_CAP_WARN_RATIO,
  WALK_HINTS,
  WALK_GUIDE_HFOV_DEG,
  WALK_MAX_FRAMES,
  WALK_MIN_FRAMES,
  WALK_PRESETS,
  WALK_QUALITY_KEYS,
  buildViewerDims,
  clampWalkZoom,
  coverageFilledCount,
  coverageSectorCenter,
  coverageSectorIndex,
  distanceBetween,
  effectiveZoomForRelative,
  formatEffectiveZoom,
  formatElapsed,
  formatMeasureMeters,
  formatWalkDistance,
  guideSectorSpan,
  guideVisibleSectorSpans,
  isValidSplatJobId,
  measureSegments,
  nextCoverageSector,
  nextTorchMode,
  normalizeAngle,
  parseSplatJobStatus,
  planeClassLabel,
  planeClassesSummary,
  roundTurnDeg,
  signedAngleDelta,
  splatErrorText,
  splatJobStatusUrl,
  splatResultUrl,
  splatStageLabel,
  splatStatusText,
  splatViewerUrl,
  SPLAT_UPLOAD_CHUNK_MAX_FRAMES,
  SPLAT_UPLOAD_CHUNK_TARGET_BYTES,
  WALK_SPLAT_CHUNK_RETRIES,
  WALK_SPLAT_CHUNK_RETRY_DELAYS_MS,
  planSplatUploadChunks,
  splatChunkRetryDelayMs,
  splatUploadChunkUrl,
  splatUploadCommitUrl,
  SPLAT_UPLOADS_URL,
  SPLAT_MULTIPART_FRAME_FIELD,
  SPLAT_MULTIPART_FRAME_TYPE,
  buildSplatMultipartBody,
  createSplatMultipartBoundary,
  splatFramePartName,
  splatMultipartContentType,
  torchModeLabel,
  viewerErrorText,
  WALK_CALM_HINT,
  WALK_MOTION_HINT,
  WALK_SPLAT_DONE_BANNER_TEXT,
  WALK_SPLAT_JOB_MAX_AGE_MS,
  WALK_SPLAT_NOTICE_BODY,
  WALK_SPLAT_NOTICE_TITLE,
  WALK_SPLAT_RESULTS_MAX,
  WALK_SPLAT_RESULTS_VERSION,
  WALK_SPLAT_POLL_MAX_MS,
  WALK_SPLAT_RESULT_FAILED_TEXT,
  WALK_SPLAT_NO_FRAMES_TEXT,
  WALK_SPLAT_STAGED_RESUME_MAX_MS,
  WALK_RESUME_MAX_AGE_MS,
  WALK_SPLAT_UPLOAD_MAX_IMAGES,
  WALK_SPLAT_UPLOAD_MAX_BYTES,
  WALK_SPLAT_UPLOAD_RETRIES,
  WALK_SPLAT_UPLOAD_RETRY_DELAYS_MS,
  WALK_SPLAT_WAKE_SLEEP_GAP_MS,
  createWalkSplatJob,
  excludeWalkSplatWakeSleep,
  deserializeWalkSplatJob,
  deserializeWalkSplatResults,
  findWalkSplatResult,
  formatFileSizeKb,
  frameFileName,
  inspectWalkFrameList,
  planWalkSplatRetry,
  planWalkUploadFrames,
  removeWalkSplatResult,
  serializeWalkSplatJob,
  serializeWalkSplatResults,
  summarizeWalkFrameFiles,
  upsertWalkSplatResult,
  walkCaptureBannerText,
  walkCaptureSummary,
  walkCaptureWarning,
  walkCoverageSummary,
  walkFrameCapVisible,
  walkGuideText,
  walkHintText,
  walkLensName,
  walkSavedScanIsResumable,
  walkScanTitle,
  walkSplatCardLines,
  walkSplatElapsedSec,
  walkSplatErrorCta,
  walkSplatErrorRetryable,
  walkSplatFailedText,
  walkSplatIsActive,
  walkSplatPollOutcome,
  walkSplatResultFromJob,
  walkSplatRetryKind,
  walkSplatResultTitle,
  walkSplatStepLabel,
  walkSplatStagedResumable,
  walkSplatTimeAgo,
  walkSplatWakeOutcome,
  zoomForSliderFraction,
  zoomSliderFraction,
} from '../src/domain/walkScan.ts';

const JOB = '0123456789abcdef01234567';

test('프리셋(빌드 23): 화질 3단계 — 장수 상한 대신 간격·해상도가 촘촘해지고, 하드 안전 상한은 1000장', () => {
  assert.deepEqual(WALK_QUALITY_KEYS, ['fast', 'standard', 'quality']);
  // 120장 상한 해제 — 프리셋마다 장수 상한이 없고, 하드 안전 상한은 현장에서 사실상 안 막히는 큰 값
  assert.equal(WALK_MAX_FRAMES, 1000);
  assert.ok(WALK_MAX_FRAMES > 120, '예전 120장 상한보다 충분히 크다');
  assert.ok(WALK_MIN_FRAMES >= 2 && WALK_MIN_FRAMES < WALK_MAX_FRAMES);
  for (const k of WALK_QUALITY_KEYS) {
    const p = WALK_PRESETS[k];
    assert.equal('maxFrames' in p, false, `${k} 프리셋에는 장수 상한이 없다`);
    assert.ok(p.intervalMs >= 300);
    assert.ok(p.maxEdge >= 1280 && p.maxEdge <= 2000);
    assert.ok(p.jpegQuality > 0.4 && p.jpegQuality <= 0.95);
    assert.ok(p.desc.length > 0 && !/장/.test(p.desc), 'desc 에 장수 상한 문구가 없다');
  }
  // 빠르게 → 표준 → 고품질 갈수록 촘촘하게(더 짧은 이동 간격) · 더 높은 해상도
  assert.ok(WALK_PRESETS.fast.minMoveMeters > WALK_PRESETS.standard.minMoveMeters);
  assert.ok(WALK_PRESETS.standard.minMoveMeters > WALK_PRESETS.quality.minMoveMeters);
  assert.ok(WALK_PRESETS.fast.maxEdge < WALK_PRESETS.standard.maxEdge);
  assert.ok(WALK_PRESETS.standard.maxEdge < WALK_PRESETS.quality.maxEdge);
});

test('빌드 23 상한 해제: 120장을 넘겨도 계속 모으고, 1000장 근처에서만 남은 한도를 보여 준다', () => {
  assert.ok(WALK_FRAME_CAP_WARN_RATIO > 0 && WALK_FRAME_CAP_WARN_RATIO < 1);
  // 예전에는 120장에서 자동 종료(full)였다 — 이제 120장은 평소 진행 중일 뿐이다
  assert.equal(walkFrameCapVisible(120, WALK_MAX_FRAMES), false);
  assert.equal(walkFrameCapVisible(0), false);
  assert.equal(walkFrameCapVisible(500), false);
  assert.equal(walkFrameCapVisible(899, WALK_MAX_FRAMES), false);
  // 안전 상한의 90% 부터 " / 1000" 표시
  assert.equal(walkFrameCapVisible(900, WALK_MAX_FRAMES), true);
  assert.equal(walkFrameCapVisible(999), true);
  assert.equal(walkFrameCapVisible(1000), true);
  assert.equal(walkFrameCapVisible(1200), true);
  // 이상한 값은 안전하게
  assert.equal(walkFrameCapVisible(NaN), false);
  assert.equal(walkFrameCapVisible(-5), false);
  assert.equal(walkFrameCapVisible(50, 0), false);
  assert.equal(walkFrameCapVisible(50, NaN), false);
  assert.equal(walkFrameCapVisible(50, 50), true);
  assert.equal(walkFrameCapVisible(44, 50), false);
  assert.equal(walkFrameCapVisible(45, 50), true);

  // 'full' 은 하드 안전 상한에서만 — 안내도 마무리 문구
  assert.match(WALK_HINTS.full, /한도/);
  assert.match(WALK_HINTS.full, /마무리/);
  assert.equal(walkHintText('full'), WALK_HINTS.full);
});

test('안내 문구: 모든 hint 코드에 한국어 안내가 있고, 모르는 코드는 기본 문구', () => {
  for (const code of Object.keys(WALK_HINTS)) {
    assert.ok(walkHintText(code).length > 4, code);
  }
  assert.match(walkHintText('slow_down'), /천천히/);
  assert.match(walkHintText('keep_moving'), /멈춰/);
  assert.match(walkHintText('limited'), /프레임은 계속/);
  assert.equal(walkHintText('limited'), WALK_HINTS.limited);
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

/* ───────────────────────── 3D 서버 자동 켜기 · 이어하기 (빌드 22 OTA) ───────────────────────── */
import {
  SPLAT_SERVER_URL,
  SPLAT_SERVER_WAKE_URL,
  SPLAT_WAKE_ETA_MAX_SEC,
  SPLAT_WAKE_MAX_WAIT_SEC,
  WALK_LAST_SCAN_KEY,
  WALK_LAST_SCAN_VERSION,
  deserializeWalkSavedScan,
  parseSplatJobsInfo,
  parseSplatServerStatus,
  serializeWalkSavedScan,
  splatWakeProgress,
  splatWakeTimedOut,
  splatWakeTimeoutText,
  splatWakingText,
  splatWakingTitle,
  wakeElapsedSec,
  walkSnapshotFromStop,
} from '../src/domain/walkScan.ts';

test('3D 서버 주소 상수 — /api/splat/server 와 /wake', () => {
  assert.equal(SPLAT_SERVER_URL, 'https://laim.co.kr/api/splat/server');
  assert.equal(SPLAT_SERVER_WAKE_URL, 'https://laim.co.kr/api/splat/server/wake');
  assert.equal(SPLAT_WAKE_ETA_MAX_SEC, 420);
  assert.equal(SPLAT_WAKE_MAX_WAIT_SEC, 900);
  assert.equal(WALK_LAST_SCAN_KEY, 'laim:walk:last:v1');
  assert.equal(WALK_LAST_SCAN_VERSION, 1);
});

test('parseSplatServerStatus — starting/ready/stopped 및 configured:false', () => {
  const starting = parseSplatServerStatus({
    ok: true,
    configured: true,
    state: 'starting',
    autoPower: true,
    elapsedSec: 125,
    etaMinSec: 240,
    etaMaxSec: 420,
    leaseLeftSec: 500,
    activeJobId: null,
    storage: 'd1',
  });
  assert.equal(starting.state, 'starting');
  assert.equal(starting.elapsedSec, 125);
  assert.equal(starting.autoPower, true);
  assert.equal(starting.storage, 'd1');

  const notConfigured = parseSplatServerStatus({ ok: true, configured: false });
  assert.equal(notConfigured.state, 'unavailable');
  assert.equal(notConfigured.autoPower, false);

  const minimal = parseSplatServerStatus({ state: 'ready' });
  assert.equal(minimal.state, 'ready');
  assert.equal(minimal.elapsedSec, null);
  assert.equal(minimal.etaMinSec, 240);
  assert.equal(minimal.etaMaxSec, 420);
  assert.equal(minimal.autoPower, false);

  assert.equal(parseSplatServerStatus({ state: 'weird' }), null);
  assert.equal(parseSplatServerStatus(null), null);
});

test('parseSplatJobsInfo — configured · autoPower · serverReady · storage', () => {
  const info = parseSplatJobsInfo({ ok: true, configured: true, autoPower: true, serverReady: false, storage: 'r2' });
  assert.deepEqual(info, { configured: true, autoPower: true, serverReady: false, storage: 'r2' });
  assert.deepEqual(parseSplatJobsInfo({ configured: false }), {
    configured: false,
    autoPower: false,
    serverReady: false,
    storage: null,
  });
  assert.equal(parseSplatJobsInfo(null), null);
});

test('기동 대기 문구 — 4~7분 예상 · 남은 시간 · 오래 걸릴 때', () => {
  assert.equal(splatWakingTitle(30, 420), '3D 서버를 켜고 있어요');
  assert.equal(splatWakingTitle(500, 420), '3D 서버가 거의 다 켜졌어요');
  assert.match(splatWakingText(0), /보통 4~7분 걸려요/);
  assert.match(splatWakingText(60), /지금 1:00 지났어요/);
  assert.match(splatWakingText(300), /약 2분 남았어요/);
  assert.match(splatWakingText(500), /예상보다 조금 오래 걸리고 있어요/);
});

test('기동 대기 진행 막대(0~1) — 단조 증가 · 7분에 0.9 · 15분에 0.97', () => {
  const p0 = splatWakeProgress(0);
  const p420 = splatWakeProgress(420);
  const p500 = splatWakeProgress(500);
  const p900 = splatWakeProgress(900);
  assert.ok(p0 >= 0.05 && p0 < 0.2, `p0=${p0}`);
  assert.ok(p0 < p420 && p420 < p500 && p500 < p900);
  assert.ok(Math.abs(p420 - 0.9) < 1e-9);
  assert.ok(Math.abs(p900 - 0.97) < 1e-9);
  assert.ok(splatWakeProgress(9999) <= 0.97 + 1e-9);
});

test('기동 대기 타임아웃 — 15분 이상이면 멈춘다', () => {
  assert.equal(splatWakeTimedOut(899), false);
  assert.equal(splatWakeTimedOut(900), true);
  assert.match(splatWakeTimeoutText(), /15분 안에 켜지지 않았어요/);
});

test('wakeElapsedSec — 기기 시간과 서버 elapsedSec 중 큰 값', () => {
  assert.equal(wakeElapsedSec(1000, null, 61000), 60);
  assert.equal(wakeElapsedSec(1000, 200, 61000), 200);
  assert.equal(wakeElapsedSec(null, null, 61000), 0);
  assert.ok(wakeElapsedSec(null, 33, 0) === 33);
});

test('splatErrorText — splat_waking · splat_power_unavailable · splat_wake_failed 문구', () => {
  assert.match(splatErrorText(503, 'splat_waking'), /3D 서버를 켜고 있어요/);
  assert.match(splatErrorText(503, 'splat_power_unavailable'), /자동으로 켤 수 없어요/);
  assert.match(splatErrorText(502, 'splat_wake_failed'), /3D 서버를 켜지 못했어요/);
});

test('parseSplatJobStatus — stored · storage · stopped 필드', () => {
  const s = parseSplatJobStatus(
    { job_id: JOB, status: 'done', stored: true, storage: 'r2', stopped: true, gaussians: 100 },
    JOB,
  );
  assert.equal(s.stored, true);
  assert.equal(s.storage, 'r2');
  assert.equal(s.stopped, true);
  const old = parseSplatJobStatus({ job_id: JOB, status: 'running' }, JOB);
  assert.equal(old.stored, false);
  assert.equal(old.storage, null);
  assert.equal(old.stopped, false);
});

test('마지막 스캔 저장 — 직렬화/복원 왕복 · 잘못된 값 거부 · 2주 지나면 버림', () => {
  const stop = {
    dir: '/cache/laim-walk/walk-1',
    frames: ['file:///a.jpg', 'file:///b.jpg', 'file:///c.jpg'],
    count: 3,
    elapsed: 42.5,
    distance: 7.2,
    mode: 'ar',
    lens: 'wide',
    zoom: 1,
    arFrames: 3,
    cameraFrames: 0,
    worldMap: true,
    mesh: false,
    planes: true,
    planeCount: 2,
    planeClasses: { wall: 2 },
  };
  const snap = walkSnapshotFromStop(stop);
  assert.equal(snap.count, 3);
  assert.deepEqual(snap.frames, stop.frames);

  const raw = serializeWalkSavedScan({
    v: 1,
    savedAt: 1_700_000_000_000,
    quality: 'quality',
    jobId: JOB,
    scan: snap,
  });
  const back = deserializeWalkSavedScan(raw, 1_700_000_000_000 + 1000);
  assert.equal(back.quality, 'quality');
  assert.equal(back.jobId, JOB);
  assert.equal(back.scan.count, 3);
  assert.equal(back.scan.distance, 7.2);
  assert.equal(back.scan.planeClasses.wall, 2);
  assert.equal(back.scan.lens, 'wide');

  // 2주가 지난 저장은 버린다
  assert.equal(deserializeWalkSavedScan(raw, 1_700_000_000_000 + 15 * 24 * 60 * 60 * 1000), null);
  // 잘못된 버전 · 프레임 없음 · 깨진 JSON
  assert.equal(deserializeWalkSavedScan(JSON.stringify({ v: 2, savedAt: Date.now(), scan: snap })), null);
  assert.equal(deserializeWalkSavedScan(JSON.stringify({ v: 1, savedAt: Date.now(), scan: { frames: [] } })), null);
  assert.equal(deserializeWalkSavedScan('{not json'), null);
  assert.equal(deserializeWalkSavedScan(null), null);
  // 잘못된 잡 ID · 알 수 없는 품질은 기본값으로
  const fixed = deserializeWalkSavedScan(
    JSON.stringify({ v: 1, savedAt: Date.now(), quality: 'nope', jobId: 'bad', scan: snap }),
  );
  assert.equal(fixed.jobId, null);
  assert.equal(fixed.quality, 'standard');
});

/* ───────────────────────── 360° 가이드 커버리지 (빌드 23) ───────────────────────── */

test('360° 가이드: 각도 정규화 · 최단 회전각(오른쪽 +)', () => {
  assert.equal(normalizeAngle(0), 0);
  assert.equal(normalizeAngle(360), 0);
  assert.equal(normalizeAngle(-30), 330);
  assert.equal(normalizeAngle(750), 30);
  assert.equal(normalizeAngle(NaN), 0);

  assert.equal(signedAngleDelta(0, 30), 30);
  assert.equal(signedAngleDelta(0, 330), -30);
  assert.equal(signedAngleDelta(350, 10), 20);
  assert.equal(signedAngleDelta(10, 350), -20);
  assert.equal(signedAngleDelta(0, 180), 180);
  assert.equal(signedAngleDelta(0, 181), -179);
  assert.equal(signedAngleDelta(90, 90), 0);
});

test('360° 가이드: 12방향 섹터(30°) — 제자리에서 15° 씩 한 바퀴 돌면 모든 섹터가 2장씩', () => {
  assert.equal(WALK_COVERAGE_SECTORS, 12);
  assert.equal(WALK_COVERAGE_SECTOR_DEG, 30);
  assert.equal(WALK_COVERAGE_MIN_FRAMES, 2);
  assert.equal(WALK_COVERAGE_CELL_M, 2);

  assert.equal(coverageSectorIndex(0), 0);
  assert.equal(coverageSectorIndex(15), 1);
  assert.equal(coverageSectorIndex(29), 1);
  assert.equal(coverageSectorIndex(30), 1);
  assert.equal(coverageSectorIndex(345), 0);
  assert.equal(coverageSectorIndex(359), 0);
  assert.equal(coverageSectorCenter(3), 90);
  assert.equal(coverageSectorCenter(11), 330);
  assert.equal(coverageSectorCenter(12), 0);

  // 0° 부터 15° 씩 24장(345° 까지) — 섹터마다 정확히 2장
  const sectors = Array(WALK_COVERAGE_SECTORS).fill(0);
  for (let i = 0; i < 24; i += 1) {
    sectors[coverageSectorIndex(i * 15)] += 1;
  }
  assert.deepEqual(sectors, Array(12).fill(2));
  assert.equal(coverageFilledCount(sectors), 12);
  assert.equal(nextCoverageSector(sectors, 0), null);

  // 한 장만 있는 섹터는 아직 덜 찬 것
  const partial = Array(12).fill(2);
  partial[4] = 1;
  assert.equal(coverageFilledCount(partial), 11);
  assert.equal(coverageFilledCount(partial, 1), 12);
  assert.equal(coverageFilledCount(null), 0);
});

test('360° 가이드: 다음에 채울 섹터는 가장 가까운 빈 섹터 (같은 거리면 오른쪽)', () => {
  const empty = Array(12).fill(0);

  // 0° 를 보고 있으면 지금 보는 섹터(0) 가 목표 — delta 0
  const here = nextCoverageSector(empty, 0);
  assert.equal(here.sector, 0);
  assert.equal(here.delta, 0);

  // 0번은 채움 — 5° 를 보고 있으면 다음 빈 섹터는 1번(30°, 오른쪽 25°)
  const filled0 = Array(12).fill(0);
  filled0[0] = 2;
  const right = nextCoverageSector(filled0, 5);
  assert.equal(right.sector, 1);
  assert.equal(right.delta, 25);
  assert.equal(right.targetYaw, 30);

  // 11번만 남았고 355° 를 보면 11번 중심(330°) 까지는 왼쪽 25°
  const onlyLast = Array(12).fill(2);
  onlyLast[11] = 0;
  const left = nextCoverageSector(onlyLast, 355);
  assert.equal(left.sector, 11);
  assert.equal(left.delta, -25);

  // 15° 를 보고 있고 0번·1번 둘 다 반쯤 찼다 — 0번(-15°) 과 1번(+15°) 이 같은 거리 → 오른쪽(1번)
  const half = Array(12).fill(2);
  half[0] = 1;
  half[1] = 1;
  const tie = nextCoverageSector(half, 15);
  assert.equal(tie.sector, 1);
  assert.equal(tie.delta, 15);

  // 90° 보고 있을 때 가장 가까운 빈 섹터는 3번(90°) — 정확히 그 방향
  const only3 = Array(12).fill(2);
  only3[3] = 0;
  const exact = nextCoverageSector(only3, 90);
  assert.equal(exact.sector, 3);
  assert.equal(exact.delta, 0);
});

test('360° 가이드 문구: 각도는 5° 단위 · 머무름 · 문·계단·옆 칸 이동', () => {
  assert.equal(roundTurnDeg(42), 40);
  assert.equal(roundTurnDeg(43), 45);
  assert.equal(roundTurnDeg(2), 5);
  assert.equal(roundTurnDeg(NaN), 0);

  // 회전 안내
  assert.equal(walkGuideText('turn_right', { turnDeg: 42 }), '여기서 머무르세요 — 오른쪽으로 40°만 더 돌아 주세요.');
  assert.equal(walkGuideText('turn_left', { turnDeg: 88 }), '여기서 머무르세요 — 왼쪽으로 90°만 더 돌아 주세요.');
  assert.match(walkGuideText('hold_still'), /여기서 머무르세요/);
  assert.match(walkGuideText('hold_still'), /잠깐/);

  // 다 찍은 칸 — 문·계단·옆 칸 이동
  assert.match(walkGuideText('move_door'), /문 밖으로 나가/);
  assert.match(walkGuideText('move_stairs'), /계단으로 올라가/);
  assert.equal(walkGuideText('move_next', { moveDeg: 8 }), '이 구역은 360° 다 찍었어요 — 앞으로 1~2m 이동해 보세요.');
  assert.equal(
    walkGuideText('move_next', { moveDeg: 47 }),
    '이 구역은 360° 다 찍었어요 — 오른쪽으로 45° 틀어 1~2m 이동해 보세요.',
  );
  assert.equal(
    walkGuideText('move_next', { moveDeg: -70 }),
    '이 구역은 360° 다 찍었어요 — 왼쪽으로 70° 틀어 1~2m 이동해 보세요.',
  );
  assert.match(walkGuideText('move_next'), /문 밖이나 계단/);

  // walkHintText 도 가이드 정보를 받으면 각도를 붙여 준다
  assert.equal(walkHintText('turn_right', { turnDeg: 30 }), '여기서 머무르세요 — 오른쪽으로 30°만 더 돌아 주세요.');
  assert.equal(walkHintText('turn_right'), WALK_HINTS.turn_right);
  assert.equal(walkHintText('limited', { turnDeg: 30 }), WALK_HINTS.limited);
  assert.equal(walkGuideText('no_such_hint'), '천천히 걸으며 공간을 비춰 주세요.');

  // 새 hint 코드 모두 한국어 안내가 있다
  for (const code of ['turn_right', 'turn_left', 'hold_still', 'move_door', 'move_stairs', 'move_next']) {
    assert.ok(WALK_HINTS[code] && WALK_HINTS[code].length > 8, code);
  }
});

test('360° 가이드 결과 요약: 다 찍은 구역 · 방향 수', () => {
  assert.equal(
    walkCoverageSummary({ cellsVisited: 3, cellsComplete: 2, sectorsFilled: 28, sectorsTotal: 36 }),
    '360° 다 찍은 구역 2/3 · 방향 28/36',
  );
  assert.equal(walkCoverageSummary({ cellsVisited: 1, cellsComplete: 1, sectorsFilled: 12, sectorsTotal: 12 }), '360° 다 찍은 구역 1/1 · 방향 12/12');
  assert.equal(walkCoverageSummary({ cellsVisited: 0, cellsComplete: 0, sectorsFilled: 0, sectorsTotal: 0 }), '');
  assert.equal(walkCoverageSummary(null), '');
  assert.equal(walkCoverageSummary(undefined), '');
});

test('360° 가이드 전체화면 노란 막: 12방향 섹터를 가로 시야각(64°) 안의 세로 띠로 매핑한다', () => {
  assert.equal(WALK_GUIDE_HFOV_DEG, 64);

  // 정면(yaw 0°) — 0번 섹터(0°)가 화면 한가운데, 좌우 ±15° 만큼 폭을 가진다
  const s0 = guideSectorSpan(0, 0);
  assert.equal(s0.sector, 0);
  assert.equal(s0.centerDelta, 0);
  assert.ok(Math.abs(s0.left - (0.5 - 15 / 64)) < 1e-9);
  assert.ok(Math.abs(s0.right - (0.5 + 15 / 64)) < 1e-9);
  assert.equal(s0.visible, true);

  // 오른쪽 1번 섹터(30°)는 화면 오른쪽으로, 왼쪽 11번 섹터(-30°)는 왼쪽으로 — 경계가 맞닿는다
  const s1 = guideSectorSpan(1, 0);
  const s11 = guideSectorSpan(11, 0);
  assert.ok(Math.abs(s1.left - s0.right) < 1e-9);
  assert.ok(Math.abs(s11.right - s0.left) < 1e-9);
  assert.equal(s1.centerDelta, 30);
  assert.equal(s11.centerDelta, -30);
  assert.ok(s1.right > 1 && s1.visible); // 오른쪽 끝엔 일부만 걸침
  assert.ok(s11.left < 0 && s11.visible);

  // 지금 화면(64°)에 걸치는 건 11 · 0 · 1 세 방향 (왼쪽부터 순서대로)
  const vis0 = guideVisibleSectorSpans(0);
  assert.deepEqual(
    vis0.map((v) => v.sector),
    [11, 0, 1],
  );
  // 화면에 걸치는 띠들은 빈틈·겹침 없이 이어져 화면 전체(0~1)를 덮는다
  for (let k = 0; k + 1 < vis0.length; k += 1) {
    assert.ok(Math.abs(vis0[k + 1].left - vis0[k].right) < 1e-9, `visible boundary ${k}`);
  }
  assert.ok(vis0[0].left <= 0 && vis0[vis0.length - 1].right >= 1);

  // yaw 15° — 화면 가운데가 0번과 1번의 경계라 두 섹터가 반반씩
  const mid0 = guideSectorSpan(0, 15);
  const mid1 = guideSectorSpan(1, 15);
  assert.ok(Math.abs(mid0.right - 0.5) < 1e-9);
  assert.ok(Math.abs(mid1.left - 0.5) < 1e-9);

  // 오른쪽으로 돌면(yaw 증가) 세상은 화면 왼쪽으로 흐른다 — 0번 섹터가 왼쪽으로 이동
  assert.ok(guideSectorSpan(0, 30).centerDelta === -30);
  assert.ok(guideSectorSpan(0, 30).right < guideSectorSpan(0, 0).right);

  // 350°→0° 처럼 360° 를 넘나들어도 최단 회전각으로 계산 (0번 섹터는 중심에서 +10° 오른쪽)
  const wrap = guideSectorSpan(0, 350);
  assert.equal(wrap.centerDelta, 10);

  // 뒤를 보고 있으면(yaw 180°) 화면에 6번 섹터가 보인다
  assert.deepEqual(
    guideVisibleSectorSpans(180).map((v) => v.sector),
    [5, 6, 7],
  );
  assert.equal(guideSectorSpan(6, 180).centerDelta, 0);

  // 시야각을 바꾸면 띠 폭이 바뀐다 — 30° 시야면 한 섹터가 정확히 화면 전체
  const full = guideSectorSpan(0, 0, 30);
  assert.ok(Math.abs(full.left - 0) < 1e-9 && Math.abs(full.right - 1) < 1e-9);
  assert.deepEqual(
    guideVisibleSectorSpans(0, 30).map((v) => v.sector),
    [0],
  );

  // 잘못된 값도 안전하게 처리
  assert.equal(guideSectorSpan(0, NaN).centerDelta, 0);
  assert.equal(guideSectorSpan(12, 0).sector, 0);
});

/* ───────────── 3D 생성 백그라운드 잡 · 완성 저장 목록 · 자유 걷기 모드 (빌드 23 OTA · 2026-12-27) ───────────── */

const scanOf = (n) => ({
  dir: '/tmp/walk',
  count: n,
  frames: Array.from({ length: n }, (_, i) => `file:///tmp/walk/frame_${i}.jpg`),
  elapsed: 75,
  distance: 12.5,
  mode: 'ar',
});

test('백그라운드 3D 잡: 모은 프레임으로 바로 waking 잡을 만들고, 안내 문구는 대표님 요청 원문 그대로다', () => {
  const now = Date.UTC(2026, 11, 27, 7, 45);
  const job = createWalkSplatJob({ scan: scanOf(12), quality: 'standard', dims: [{ name: '바닥 면적', value: 33.1, unit: 'm2' }], now });
  assert.equal(job.phase, 'waking');
  assert.equal(job.frameCount, 12);
  assert.equal(job.frames.length, 12);
  assert.equal(job.jobId, null);
  assert.equal(job.createdAt, now);
  assert.equal(job.wakeStartedAt, now);
  assert.ok(job.etaMinSec > 0 && job.etaMaxSec > job.etaMinSec);
  assert.equal(job.dims.length, 1);
  assert.match(job.title, /^걸으며 3D \d\d-\d\d \d\d:\d\d$/);

  // 잘못된 품질·빈 값도 안전하게 기본값으로
  const fallback = createWalkSplatJob({ scan: { frames: ['a', '', 'b'] }, quality: 'nope', now });
  assert.equal(fallback.quality, 'standard');
  assert.equal(fallback.frameCount, 2);
  assert.equal(fallback.dims.length, 0);

  // 안내 카드 문구 — 대표님이 요청한 그대로
  assert.equal(WALK_SPLAT_NOTICE_TITLE, '3D 모델을 만들고 있어요');
  assert.equal(
    WALK_SPLAT_NOTICE_BODY,
    '보통 4~7분 정도 걸릴 예정이에요. 완성되면 3D 스캔 아래쪽에 자동으로 저장돼요. 그동안 라임을 계속 이용하셔도 됩니다.',
  );
  assert.equal(WALK_SPLAT_DONE_BANNER_TEXT, '3D 스캔이 완성돼 아래쪽에 저장됐어요');
});

test('백그라운드 3D 잡: 단계 이름 · 진행 카드 문구 · 경과 시간', () => {
  const now = 1_000_000;
  const job = createWalkSplatJob({ scan: scanOf(30), quality: 'quality', now });
  assert.equal(walkSplatIsActive('waking'), true);
  assert.equal(walkSplatIsActive('uploading'), true);
  assert.equal(walkSplatIsActive('processing'), true);
  assert.equal(walkSplatIsActive('error'), false);
  assert.equal(walkSplatIsActive('done'), false);
  assert.equal(walkSplatIsActive(null), false);

  assert.equal(walkSplatStepLabel('waking'), '3D 서버 켜는 중…');
  assert.equal(walkSplatStepLabel('uploading'), '프레임 올리는 중…');
  assert.equal(walkSplatStepLabel('processing'), '3D 만드는 중…');
  assert.equal(walkSplatStepLabel('error'), '3D 만들기를 멈췄어요');

  // waking: 경과 0:30 → 보통 4~7분 안내 + 진행률 0~1
  const waking = walkSplatCardLines(job, now + 30_000);
  assert.equal(waking.label, '3D 서버 켜는 중…');
  assert.match(waking.detail, /0:30/);
  assert.match(waking.detail, /보통 4~7분/);
  assert.ok(typeof waking.progress === 'number' && waking.progress > 0 && waking.progress <= 1);

  // 7분이 지났으면 예상보다 조금 오래 걸리는 문구 + 서버 경과가 더 크면 그 값을 쓴다
  const late = walkSplatCardLines({ ...job, serverElapsedSec: 500 }, now + 10_000);
  assert.match(late.detail, /8:20/);
  assert.match(late.detail, /조금만 더/);

  // uploading: 프레임 장수 안내 (진행 막대는 없음)
  const uploading = walkSplatCardLines({ ...job, phase: 'uploading', uploadStartedAt: now + 1000, frames: [] }, now + 5000);
  assert.equal(uploading.label, '프레임 올리는 중…');
  assert.match(uploading.detail, /30장/);
  assert.equal(uploading.progress, null);

  // processing: 진행률 % + 단계 라벨 + 경과 시간
  const processing = walkSplatCardLines(
    { ...job, phase: 'processing', jobId: JOB, processingStartedAt: now + 1000, frames: [], progress: 0.42, stage: 'training' },
    now + 6000,
  );
  assert.equal(processing.label, '3D 만드는 중… 42%');
  assert.match(processing.detail, /3D 공간 학습/);
  assert.match(processing.detail, /0:05/);
  assert.equal(processing.progress, 0.42);

  // error: 오류 문구를 그대로 보여 준다
  const failed = walkSplatCardLines({ ...job, phase: 'error', errorText: '네트워크를 확인해 주세요.' }, now);
  assert.equal(failed.label, '3D 만들기를 멈췄어요');
  assert.equal(failed.detail, '네트워크를 확인해 주세요.');
  assert.equal(walkSplatElapsedSec({ ...job, processingStartedAt: now + 2000 }, now + 5000), 3);
});

test('백그라운드 3D 잡: 서버 상태 → 다음 동작 (ready·starting→업로드 · 사진 올린 뒤 starting→대기 · 실패/미지원/15분 초과→오류)', () => {
  const now = 5_000_000;
  const job = createWalkSplatJob({ scan: scanOf(20), quality: 'standard', now });
  const server = (over) => ({
    state: 'starting',
    autoPower: true,
    elapsedSec: 10,
    etaMinSec: 240,
    etaMaxSec: 420,
    leaseLeftSec: 0,
    activeJobId: null,
    storage: null,
    ...over,
  });

  const ready = walkSplatWakeOutcome(job, server({ state: 'ready' }), now + 1000);
  assert.equal(ready.action, 'upload');
  assert.equal(ready.etaMaxSec, 420);

  // 2026-12-29: GPU 가 기동 중(starting)이어도 사진은 먼저 올려 둔다 — 바로 업로드로 넘어간다
  const starting = walkSplatWakeOutcome(job, server({ elapsedSec: 55, etaMinSec: 300, etaMaxSec: 600 }), now + 1000);
  assert.equal(starting.action, 'upload');
  assert.equal(starting.serverElapsedSec, 55);
  assert.equal(starting.etaMinSec, 300);
  assert.equal(starting.etaMaxSec, 600);
  // 서버 상태를 못 받았으면 기다린다
  assert.equal(walkSplatWakeOutcome(job, null, now + 1000).action, 'wait');

  // 사진을 다 올려 둔 세션(stagedUploadId)이 있으면 starting 동안은 기다리고, ready 가 되면 그 세션으로 commit(업로드)한다
  const staged = { ...job, stagedUploadId: JOB, stagedAt: now + 1000 };
  assert.equal(walkSplatWakeOutcome(staged, server({ state: 'starting' }), now + 2000).action, 'wait');
  assert.equal(walkSplatWakeOutcome(staged, server({ state: 'ready' }), now + 2000).action, 'upload');

  assert.equal(walkSplatWakeOutcome(job, server({ state: 'failed' }), now).action, 'error');
  const unavailable = walkSplatWakeOutcome(job, server({ state: 'unavailable' }), now);
  assert.equal(unavailable.action, 'error');
  assert.ok(unavailable.errorText.length > 0);

  // 15분(900초)이 넘으면 오류 — 서버 경과가 아니라 기기에서 잰 시간으로도 판정
  const timeout = walkSplatWakeOutcome(job, server({ state: 'starting' }), now + 15 * 60 * 1000 + 1000);
  assert.equal(timeout.action, 'error');
  assert.match(timeout.errorText, /15분/);
  // 사진을 올려 두고 기다리는 중에도 15분이 넘으면 오류
  const stagedTimeout = walkSplatWakeOutcome(staged, server({ state: 'starting' }), now + 15 * 60 * 1000 + 1000);
  assert.equal(stagedTimeout.action, 'error');

  // 그 사이 서버가 ready 가 됐으면 15분이 지났어도 업로드로 넘어간다
  assert.equal(walkSplatWakeOutcome(job, server({ state: 'ready' }), now + 20 * 60 * 1000).action, 'upload');
});

test('백그라운드 3D 잡: 앱이 백그라운드에 있던 시간은 기동 대기 15분 경과에서 뺀다 (2026-12-28 16:28 실패)', () => {
  const t0 = 1_798_440_000_000; // 2026-12-28 16:20:00 KST 쯤
  const wakeAt = t0 + 8 * 60 * 1000 + 35_000; // 16:28:35 [3D로 만들기]
  const job = createWalkSplatJob({ scan: scanOf(20), quality: 'standard', now: wakeAt });
  assert.equal(job.wakeStartedAt, wakeAt);
  const server = (over) => ({
    state: 'starting',
    autoPower: true,
    elapsedSec: 0,
    etaMinSec: 240,
    etaMaxSec: 420,
    leaseLeftSec: 700,
    activeJobId: null,
    storage: 'd1',
    ...over,
  });

  // 백그라운드에 20분 있다가 돌아온 첫 tick (16:49:07) — 서버를 다시 깨서 starting, 서버 경과는 0초
  const resumeAt = wakeAt + 20 * 60 * 1000 + 31_000;
  const sleepGap = resumeAt - wakeAt;
  assert.ok(sleepGap > WALK_SPLAT_WAKE_SLEEP_GAP_MS);

  // 고치기 전: 멈추기 전 wakeStartedAt 으로 20분31초를 세어 곧바로 타임아웃 오류가 났다
  const before = walkSplatWakeOutcome(job, server(), resumeAt);
  assert.equal(before.action, 'error');
  assert.match(before.errorText, /15분/);

  // 고친 뒤: 잠시 멈춰 있던 시간만큼 wakeStartedAt 을 뒤로 밀어 경과가 새로 시작된다
  const shifted = excludeWalkSplatWakeSleep(job, sleepGap);
  assert.notEqual(shifted, job);
  assert.equal(shifted.wakeStartedAt, wakeAt + Math.floor(sleepGap));
  assert.equal(shifted.serverElapsedSec, null);
  assert.equal(shifted.phase, job.phase);
  assert.equal(shifted.id, job.id);
  assert.equal(shifted.frames.length, job.frames.length);
  assert.ok(wakeElapsedAfter(shifted, resumeAt) < 60);

  // 사진을 올려 두고 기다리는 중(stagedUploadId)이면 — 깨어난 뒤에도 시간이 새로 시작돼 계속 기다린다
  const stagedJob = { ...job, stagedUploadId: JOB, stagedAt: wakeAt };
  const shiftedStaged = excludeWalkSplatWakeSleep(stagedJob, sleepGap);
  const stagedAfter = walkSplatWakeOutcome(shiftedStaged, server(), resumeAt);
  assert.equal(stagedAfter.action, 'wait');
  // 사진을 아직 안 올린 잡은 starting 이어도 바로 업로드로 넘어간다
  assert.equal(walkSplatWakeOutcome(shifted, server(), resumeAt).action, 'upload');

  // 정상 폴링 간격(4초)처럼 짧은 간격은 그대로 — 잡을 건드리지 않는다
  assert.equal(excludeWalkSplatWakeSleep(job, 4000), job);
  assert.equal(excludeWalkSplatWakeSleep(job, WALK_SPLAT_WAKE_SLEEP_GAP_MS), job);
  // wakeStartedAt 이 없는 잡도 그대로
  assert.equal(excludeWalkSplatWakeSleep({ ...job, wakeStartedAt: null }, sleepGap).wakeStartedAt, null);
  // 엄청 오래 멈춰 있다 돌아와 서버가 이미 ready 면 그대로 업로드
  assert.equal(walkSplatWakeOutcome(shifted, server({ state: 'ready' }), resumeAt).action, 'upload');
  // 깨어난 뒤 실제로 다시 15분이 지나면 여전히 타임아웃된다
  const late = wakeElapsedAfter(shifted, shifted.wakeStartedAt + 15 * 60 * 1000 + 1000);
  assert.ok(splatWakeTimedOut(late));
  assert.equal(walkSplatWakeOutcome(shifted, server({ elapsedSec: 0 }), shifted.wakeStartedAt + 15 * 60 * 1000 + 1000).action, 'error');
});

/** 시험용 — 보정된 wakeStartedAt 으로 잰 기기 경과(초) */
function wakeElapsedAfter(job, now) {
    return Math.max(0, Math.floor((now - job.wakeStartedAt) / 1000));
}

test('백그라운드 3D 잡: 복원 상태 → done/failed/wait/25분 초과 오류', () => {
  const now = 8_000_000;
  const job = createWalkSplatJob({ scan: scanOf(20), quality: 'fast', now });
  const processing = { ...job, phase: 'processing', jobId: JOB, processingStartedAt: now + 1000, frames: [] };
  const st = (over) => ({
    jobId: JOB,
    status: 'running',
    stage: 'colmap',
    progress: 0.3,
    error: null,
    gaussians: null,
    resultUrl: null,
    ...over,
  });

  const done = walkSplatPollOutcome(processing, st({ status: 'done', progress: 1, stage: 'done', gaussians: 123456 }), now + 5000);
  assert.equal(done.action, 'done');
  assert.equal(done.progress, 1);

  const failed = walkSplatPollOutcome(processing, st({ status: 'failed' }), now + 5000);
  assert.equal(failed.action, 'error');
  assert.equal(failed.errorText, WALK_SPLAT_RESULT_FAILED_TEXT);
  assert.equal(failed.errorCode, 'splat_failed');

  // 2026-12-29: 서버 error 요약이 있으면 원인을 그대로 보여 준다 (COLMAP 초기 쌍 실패)
  const colmapErr =
    'RuntimeError: COLMAP 카메라 포즈 추정 실패: 등록된 이미지 0/49장 · 시도: mapper_1=0장, mapper_2=0장, mapper_3=0장\n매칭 통계(1차): …';
  const failedCause = walkSplatPollOutcome(processing, st({ status: 'failed', error: colmapErr }), now + 5000);
  assert.equal(failedCause.action, 'error');
  assert.match(failedCause.errorText, /겹쳐 보이는 부분이 너무 적어/);
  assert.match(failedCause.errorText, /돌기보다 천천히 걸으며/);
  assert.notEqual(failedCause.errorText, WALK_SPLAT_RESULT_FAILED_TEXT);
  // 서버 요약이 '등록된 이미지 N/M장' 이어도 같은 안내 (3장 미만일 때만 서버가 실패로 올린다)
  const partial = walkSplatFailedText('COLMAP 카메라 포즈 추정 실패: 등록된 이미지 2/49장 · 시도: mapper_1=2장');
  assert.match(partial, /겹쳐 보이는 부분이 너무 적어/);
  // 못 알아보는 오류는 기존 문구 그대로
  assert.equal(walkSplatFailedText(null), WALK_SPLAT_RESULT_FAILED_TEXT);
  assert.equal(walkSplatFailedText('RuntimeError: 학습 실패 (exit 1)'), WALK_SPLAT_RESULT_FAILED_TEXT);
  assert.match(walkSplatFailedText('ERROR: failed to create sparse model'), /겹쳐 보이는 부분이 너무 적어/);

  const wait = walkSplatPollOutcome(processing, st({ progress: 1.7 }), now + 5000);
  assert.equal(wait.action, 'wait');
  assert.equal(wait.progress, 1);
  assert.equal(wait.stage, 'colmap');

  const late = walkSplatPollOutcome(processing, st({}), now + 1000 + WALK_SPLAT_POLL_MAX_MS + 1);
  assert.equal(late.action, 'error');
  assert.match(late.errorText, /너무 길어/);
  assert.equal(late.errorCode, 'poll_timeout');

  // 완료는 시간이 조금 넘겼어도 완료로 본다
  assert.equal(walkSplatPollOutcome(processing, st({ status: 'done' }), now + WALK_SPLAT_POLL_MAX_MS + 99999).action, 'done');
});

test('백그라운드 3D 잡: 저장 → 복원 왕복 · 업로드 뒤에는 프레임을 빼고 저장 · 오래된 잡은 버린다', () => {
  const now = 9_000_000;
  const job = createWalkSplatJob({ scan: scanOf(15), quality: 'standard', dims: [{ name: '바닥 면적', value: 21.5, unit: 'm2', note: '6.5평' }], now });
  const raw = serializeWalkSplatJob(job);
  const back = deserializeWalkSplatJob(raw, now + 5000);
  assert.deepEqual(back, job);

  // processing 으로 넘어가면 프레임 목록은 저장하지 않는다 (저장 크기 절약)
  const processing = { ...job, phase: 'processing', jobId: JOB, frames: [], processingStartedAt: now + 1000, progress: 0.25, stage: 'training' };
  const raw2 = serializeWalkSplatJob(processing);
  assert.equal(JSON.parse(raw2).frames.length, 0);
  const back2 = deserializeWalkSplatJob(raw2, now + 60_000);
  assert.equal(back2.jobId, JOB);
  assert.equal(back2.phase, 'processing');
  assert.equal(back2.progress, 0.25);
  assert.equal(back2.dims[0].note, '6.5평');

  // 깨진 값 · 다른 버전 · 24시간 지난 잡은 이어서 폴링하지 않는다
  assert.equal(deserializeWalkSplatJob(null), null);
  assert.equal(deserializeWalkSplatJob('not json'), null);
  assert.equal(deserializeWalkSplatJob(JSON.stringify({ v: 99, id: 'ws-1', phase: 'waking', createdAt: now }), now), null);
  assert.equal(deserializeWalkSplatJob(JSON.stringify({ v: 1, id: 'ws-1', phase: 'nope', createdAt: now }), now), null);
  assert.equal(deserializeWalkSplatJob(raw, now + WALK_SPLAT_JOB_MAX_AGE_MS + 1), null);

  // 잘못된 jobId 는 null, 잘못된 dims 는 버린다
  const messy = deserializeWalkSplatJob(
    JSON.stringify({ v: 1, id: 'ws-2', phase: 'processing', createdAt: now, jobId: 'bad', dims: [{ name: 'x', value: 'no', unit: 'm' }, { name: 'ok', value: 1, unit: 'm' }], frames: 'x' }),
    now,
  );
  assert.equal(messy.jobId, null);
  assert.equal(messy.frames.length, 0);
  assert.deepEqual(messy.dims, [{ name: 'ok', value: 1, unit: 'm' }]);
  assert.equal(messy.quality, 'standard');
  assert.ok(messy.title.length > 0);
});

test('완성 저장 목록: 결과 변환 · 같은 jobId 는 하나만(최신순) · 최대 개수 · 삭제 · 왕복', () => {
  const now = 12_000_000;
  const job = createWalkSplatJob({ scan: scanOf(40), quality: 'quality', dims: [{ name: '총 벽 면적', value: 88.2, unit: 'm2' }], now });
  const processing = { ...job, phase: 'processing', jobId: JOB, frames: [] };
  const status = { jobId: JOB, status: 'done', stage: 'done', progress: 1, error: null, gaussians: 512000, resultUrl: null };
  const result = walkSplatResultFromJob(processing, status, now + 300_000);
  assert.equal(result.jobId, JOB);
  assert.equal(result.title, job.title);
  assert.equal(result.frameCount, 40);
  assert.equal(result.quality, 'quality');
  assert.equal(result.gaussians, 512000);
  assert.equal(result.completedAt, now + 300_000);
  assert.equal(result.dims.length, 1);

  // jobId 가 없으면 저장하지 않는다
  assert.deepEqual(upsertWalkSplatResult([], { ...result, jobId: '' }), []);

  // 같은 jobId 두 번 → 하나만
  const r1 = upsertWalkSplatResult([], result);
  const r2 = upsertWalkSplatResult(r1, { ...result, completedAt: now + 400_000 });
  assert.equal(r2.length, 1);
  assert.equal(r2[0].completedAt, now + 400_000);

  // 최신이 맨 앞, 최대 WALK_SPLAT_RESULTS_MAX 개
  let list = [];
  for (let i = 0; i < WALK_SPLAT_RESULTS_MAX + 5; i += 1) {
    const id = i.toString(16).padStart(24, '0');
    list = upsertWalkSplatResult(list, { ...result, jobId: id, completedAt: now + i });
  }
  assert.equal(list.length, WALK_SPLAT_RESULTS_MAX);
  assert.equal(list[0].completedAt, now + WALK_SPLAT_RESULTS_MAX + 4);

  const trimmed = removeWalkSplatResult(list, list[0].jobId);
  assert.equal(trimmed.length, WALK_SPLAT_RESULTS_MAX - 1);
  assert.equal(findWalkSplatResult(trimmed, list[0].jobId), null);
  assert.ok(findWalkSplatResult(trimmed, trimmed[3].jobId));
  assert.equal(findWalkSplatResult(trimmed, null), null);

  // 직렬화 왕복 + 깨진 항목은 버리고 최신순 정렬
  const raw = serializeWalkSplatResults([{ ...result, jobId: '000000000000000000000001', completedAt: now + 10 }, { ...result, jobId: '000000000000000000000002', completedAt: now + 20 }]);
  assert.equal(JSON.parse(raw).v, WALK_SPLAT_RESULTS_VERSION);
  const back = deserializeWalkSplatResults(raw);
  assert.equal(back.length, 2);
  assert.equal(back[0].jobId, '000000000000000000000002');
  assert.equal(deserializeWalkSplatResults(null).length, 0);
  assert.equal(deserializeWalkSplatResults('broken').length, 0);
  const withBad = deserializeWalkSplatResults(JSON.stringify({ v: 1, results: [{ jobId: 'bad' }, result] }));
  assert.equal(withBad.length, 1);
  assert.equal(withBad[0].jobId, JOB);
  assert.equal(withBad[0].gaussians, 512000);
});

test('완성 시각 표기 · 3D 제목', () => {
  const now = 100 * 3600 * 1000;
  assert.equal(walkSplatTimeAgo(now - 10_000, now), '방금 전');
  assert.equal(walkSplatTimeAgo(now - 5 * 60_000, now), '5분 전');
  assert.equal(walkSplatTimeAgo(now - 3 * 3600_000, now), '3시간 전');
  assert.equal(walkSplatTimeAgo(0, now), '');
  const d = new Date(2026, 11, 27, 16, 45);
  assert.equal(walkSplatResultTitle(d), '걸으며 3D 12-27 16:45');
});

test('자유 걷기 모드: 회전·머무름 지시는 띄우지 않고 평온한 한 줄만 — limited·ar_paused 만 주의 문구', () => {
  assert.equal(WALK_CALM_HINT, '천천히 걸으며 공간을 훑어 주세요');
  for (const hint of ['turn_right', 'turn_left', 'hold_still', 'move_door', 'move_stairs', 'move_next', 'ok', 'slow_down', 'keep_moving', null, undefined, '']) {
    assert.equal(walkCaptureBannerText(hint), WALK_CALM_HINT, `${hint} → 평온한 한 줄`);
    assert.equal(walkCaptureWarning(hint), false);
  }
  assert.equal(walkCaptureBannerText('limited'), WALK_HINTS.limited);
  assert.equal(walkCaptureBannerText('ar_paused'), WALK_HINTS.ar_paused);
  assert.equal(walkCaptureWarning('limited'), true);
  assert.equal(walkCaptureWarning('ar_paused'), true);
  assert.ok(!/도세요|머무르세요/.test(WALK_CALM_HINT));
});

test('빌드 27 초광각·줌 방향 모드 — 한 줄 안내·motion_limited 경고·넓은 화각 매핑', () => {
  // 초광각 방향 가이드 중 한 줄 — 위치·거리 안내가 아니라는 걸 알려 준다
  assert.equal(WALK_MOTION_HINT, '초광각·줌 모드예요 — 방향만 안내해요');
  assert.equal(walkCaptureBannerText('turn_right', true), WALK_MOTION_HINT);
  assert.equal(walkCaptureBannerText('hold_still', true), WALK_MOTION_HINT);
  assert.equal(walkCaptureWarning('hold_still'), false);
  // 센서 샘플이 끊겼을 때만 경고
  assert.match(WALK_HINTS.motion_limited, /방향 센서/);
  assert.equal(walkCaptureBannerText('motion_limited'), WALK_HINTS.motion_limited);
  assert.equal(walkCaptureBannerText('motion_limited', true), WALK_HINTS.motion_limited);
  assert.equal(walkCaptureWarning('motion_limited'), true);
  // 기존 ar_paused 안내 — 초광각에서도 가이드가 돈다는 문구, AR 추적·1× 복귀 안내는 그대로
  assert.match(WALK_HINTS.ar_paused, /초광각/);
  assert.match(WALK_HINTS.ar_paused, /1×/);
  // 초광각(motion) 가로 시야각 ≈ 103° 로 매핑하면 30° 섹터 띠가 1× 64° 보다 좁다
  const wide = guideSectorSpan(1, 0, WALK_GUIDE_HFOV_DEG);
  const ultra = guideSectorSpan(1, 0, 102.7);
  assert.ok(ultra.right - ultra.left < wide.right - wide.left);
  assert.ok(Math.abs(ultra.right - ultra.left - 30 / 102.7) < 1e-6);
});

/* ───────────── 업로드 안정화 · 파일 목록 · 오류 행동 (IMG_5142 수정 · 빌드 23 OTA · 2026-12-27) ───────────── */

test('오류 문구 구분: 연결 끊김 · 타임아웃 · 파일 없음 · 서버 오류를 서로 다른 문장으로 안내한다', () => {
  const network = splatErrorText(0, 'upload_network');
  const timeout = splatErrorText(408, 'upload_timeout');
  const missing = splatErrorText(400, 'files_missing');
  const upstream = splatErrorText(502, 'splat_upstream_error');
  const invalid = splatErrorText(502, 'splat_invalid_response');
  const server = splatErrorText(500, 'server_error');
  // 서로 뭉개지 않는다
  const all = new Set([network, timeout, missing, upstream, invalid, server]);
  assert.equal(all.size, 6);
  assert.match(network, /올리는 중에 연결이 끊겼/);
  assert.match(timeout, /시간이 너무 오래 걸려/);
  assert.equal(missing, WALK_SPLAT_NO_FRAMES_TEXT);
  assert.match(missing, /지워졌어요/);
  assert.match(missing, /새로 찍어 주세요/);
  assert.match(upstream, /잠시 문제/);
  assert.match(invalid, /해석하지 못했어요/);
  assert.match(server, /잠시 문제/);
  // 예전 코드도 그대로 유지
  assert.match(splatErrorText(502, 'splat_unreachable'), /연결하지 못했어요/);
  assert.match(splatErrorText(413, 'payload_too_large'), /너무 많거나 커요/);
  // 413 은 상태 코드만으로도 용량 문구
  assert.match(splatErrorText(413, 'anything_unknown'), /너무 많거나 커요/);
});

test('자동 재시도 판정: 일시적 실패(연결 끊김 · 타임아웃 · 5xx)만 재시도, 413 · 파일 없음 · 인증은 바로 중단', () => {
  assert.equal(WALK_SPLAT_UPLOAD_RETRIES, 2);
  assert.equal(WALK_SPLAT_UPLOAD_RETRY_DELAYS_MS.length >= WALK_SPLAT_UPLOAD_RETRIES, true);
  assert.equal(walkSplatErrorRetryable(0, 'upload_network'), true);
  assert.equal(walkSplatErrorRetryable(408, 'upload_timeout'), true);
  assert.equal(walkSplatErrorRetryable(502, 'splat_unreachable'), true);
  assert.equal(walkSplatErrorRetryable(502, 'splat_upstream_error'), true);
  assert.equal(walkSplatErrorRetryable(502, 'splat_invalid_response'), true);
  assert.equal(walkSplatErrorRetryable(404, 'upload_not_found'), true);
  assert.equal(walkSplatErrorRetryable(500, 'server_error'), true);
  assert.equal(walkSplatErrorRetryable(504, 'unknown'), true);
  assert.equal(walkSplatErrorRetryable(413, 'payload_too_large'), false);
  assert.equal(walkSplatErrorRetryable(400, 'files_missing'), false);
  assert.equal(walkSplatErrorRetryable(400, 'splat_bad_request'), false);
  assert.equal(walkSplatErrorRetryable(502, 'splat_auth'), false);
  assert.equal(walkSplatErrorRetryable(429, 'splat_busy'), false);
  assert.equal(walkSplatErrorRetryable(503, 'splat_not_configured'), false);
  assert.equal(walkSplatErrorRetryable(503, 'splat_power_unavailable'), false);
  assert.equal(walkSplatErrorRetryable(503, 'splat_waking'), false);
  assert.equal(walkSplatErrorRetryable(404, 'not_found'), false);
});

test('실패한 잡의 하단 버튼: 파일이 사라졌으면 [다시 찍기], 그 밖의 실패는 [다시 시도]', () => {
  const now = 3_000_000;
  const job = createWalkSplatJob({ scan: scanOf(49), quality: 'standard', now });
  // 진행 중 · 성공 · 빈 잡에서도 안전하게
  assert.equal(walkSplatErrorCta(job), 'none');
  assert.equal(walkSplatErrorCta(null), 'none');
  assert.equal(walkSplatErrorCta({ ...job, phase: 'processing', jobId: JOB }), 'none');
  // 연결 끊김 → 다시 시도
  assert.equal(walkSplatErrorCta({ ...job, phase: 'error', errorText: 'x', errorCode: 'upload_network' }), 'retry');
  // 예전 저장 잡(errorCode 없음)도 다시 시도로
  assert.equal(walkSplatErrorCta({ ...job, phase: 'error', errorText: 'x' }), 'retry');
  // 사라진 파일 → 다시 찍기
  assert.equal(walkSplatErrorCta({ ...job, phase: 'error', errorText: 'x', errorCode: 'files_missing' }), 'retake');
  assert.equal(walkSplatErrorCta({ ...job, phase: 'error', errorCode: null }), 'retry');
});

test('실패한 잡 [다시 시도]: 서버가 실패로 끝낸 잡(jobId)은 새 업로드 세션으로 · 시간 초과만 같은 잡을 이어 폴링', () => {
  const now = 6_000_000;
  const frames = scanOf(49).frames;
  const base = createWalkSplatJob({ scan: scanOf(49), quality: 'standard', now });
  // 서버 복원이 실패한 잡 — 업로드가 끝나며 frames 는 비었고 jobId 는 남아 있다
  const failedServer = {
    ...base,
    phase: 'error',
    jobId: JOB,
    frames: [],
    processingStartedAt: now + 1000,
    progress: 0.3,
    stage: 'colmap',
    errorText: '사진에서 같은 곳이 겹쳐 보이는 부분이 너무 적어 3D 위치를 잡지 못했어요.',
    errorCode: 'splat_failed',
  };
  assert.equal(walkSplatRetryKind(failedServer), 'reupload');
  // 예전 버전이 저장한 실패 잡(errorCode 없음 · jobId 있음)도 같은 실패 잡으로 보고 새 업로드
  assert.equal(walkSplatRetryKind({ ...failedServer, errorCode: null }), 'reupload');
  // 진행 중 · 성공한 잡 · 없는 잡은 다시 시도하지 않는다
  assert.equal(walkSplatRetryKind({ ...base, phase: 'processing', jobId: JOB }), 'none');
  assert.equal(walkSplatRetryKind(null), 'none');
  assert.deepEqual(planWalkSplatRetry({ ...base, phase: 'processing', jobId: JOB }, frames, now), { kind: 'none', job: null });

  const retryAt = now + 60_000;
  const plan = planWalkSplatRetry(failedServer, frames, retryAt);
  assert.equal(plan.kind, 'reupload');
  assert.equal(plan.job.phase, 'waking');
  assert.equal(plan.job.jobId, null, '실패한 예전 서버 잡을 비운다 — 새 업로드가 새 job 을 만든다');
  assert.equal(plan.job.frames.length, 49);
  assert.equal(plan.job.frameCount, 49);
  assert.equal(plan.job.wakeStartedAt, retryAt);
  assert.equal(plan.job.errorText, null);
  assert.equal(plan.job.errorCode, null);
  assert.equal(plan.job.progress, 0);
  assert.equal(plan.job.uploadedCount, 0);
  assert.equal(plan.job.uploadTotalCount, 0);
  assert.equal(plan.job.uploadAttempt, 0);
  // 같은 잡 id · 제목 · 화질 · 치수는 유지
  assert.equal(plan.job.id, failedServer.id);
  assert.equal(plan.job.title, failedServer.title);
  assert.equal(plan.job.quality, 'standard');
  // 저장 → 복원을 거쳐도 프레임이 남아 새 업로드가 이어진다
  const back = deserializeWalkSplatJob(serializeWalkSplatJob(plan.job), retryAt + 1000);
  assert.equal(back.phase, 'waking');
  assert.equal(back.jobId, null);
  assert.equal(back.frames.length, 49);
  // 다음 단계(uploading)에서 폴링으로 넘어가 새 job 을 받는 흐름은 그대로
  const uploading = { ...plan.job, phase: 'uploading', uploadStartedAt: retryAt };
  const freshJob = 'abcdefabcdefabcdefabcdef';
  const processing = { ...uploading, phase: 'processing', jobId: freshJob, frames: [], processingStartedAt: retryAt + 5000 };
  const waited = walkSplatPollOutcome(
    processing,
    { jobId: freshJob, status: 'running', stage: 'colmap', progress: 0.1, error: null, gaussians: null, resultUrl: null },
    retryAt + 8000,
  );
  assert.equal(waited.action, 'wait');
  assert.equal(walkSplatPollOutcome(
    processing,
    { jobId: freshJob, status: 'done', stage: 'done', progress: 1, error: null, gaussians: 1000, resultUrl: null },
    retryAt + 9000,
  ).action, 'done');

  // 업로드 실패처럼 jobId 가 애초에 없던 잡도 남은 프레임으로 새 업로드
  const failedUpload = { ...base, phase: 'error', jobId: null, frames, errorText: 'x', errorCode: 'upload_network' };
  assert.equal(walkSplatRetryKind(failedUpload), 'reupload');
  const uploadPlan = planWalkSplatRetry(failedUpload, frames.slice(0, 20), retryAt);
  assert.equal(uploadPlan.kind, 'reupload');
  assert.equal(uploadPlan.job.jobId, null);
  assert.equal(uploadPlan.job.frames.length, 20);
  assert.equal(uploadPlan.job.frameCount, 20);

  // 25분 확인 시간 초과 — 서버 잡이 살아 있을 수 있으니 같은 jobId 를 이어서 폴링한다
  const timedOut = { ...failedServer, errorText: '3D 변환 시간이 너무 길어 확인을 멈췄어요.', errorCode: 'poll_timeout' };
  assert.equal(walkSplatRetryKind(timedOut), 'resume');
  const resumed = planWalkSplatRetry(timedOut, [], retryAt);
  assert.equal(resumed.kind, 'resume');
  assert.equal(resumed.job.phase, 'processing');
  assert.equal(resumed.job.jobId, JOB, '시간 초과는 같은 서버 잡을 그대로 확인한다');
  assert.equal(resumed.job.processingStartedAt, retryAt);
  assert.equal(resumed.job.errorText, null);
  assert.equal(resumed.job.errorCode, null);
  assert.equal(resumed.job.progress, 0);
  assert.equal(resumed.job.stage, null);
  // 이어서 폴링하면 정상 흐름 그대로
  assert.equal(walkSplatPollOutcome(
    resumed.job,
    { jobId: JOB, status: 'running', stage: 'train', progress: 0.7, error: null, gaussians: null, resultUrl: null },
    retryAt + 4000,
  ).action, 'wait');

  // 남은 프레임이 모자라면 다시 찍기 (files_missing) — 실패한 jobId 도 비운다
  const noFrames = planWalkSplatRetry(failedServer, frames.slice(0, WALK_MIN_FRAMES - 1), retryAt);
  assert.equal(noFrames.kind, 'no-frames');
  assert.equal(noFrames.job.phase, 'error');
  assert.equal(noFrames.job.errorCode, 'files_missing');
  assert.equal(noFrames.job.errorText, WALK_SPLAT_NO_FRAMES_TEXT);
  assert.equal(noFrames.job.jobId, null);
  assert.equal(noFrames.job.frames.length, 0);
  assert.equal(walkSplatErrorCta(noFrames.job), 'retake');
});

test('프레임 파일 목록: 파일 이름 · 존재 여부 · 크기 요약', () => {
  assert.equal(frameFileName('file:///var/mobile/…/frames/frame_0001.jpg'), 'frame_0001.jpg');
  assert.equal(frameFileName('file:///a/b/my%20photo.jpg?x=1'), 'my photo.jpg');
  assert.equal(frameFileName(''), 'frame');
  assert.equal(frameFileName(null), 'frame');

  assert.equal(formatFileSizeKb(412 * 1024), '412KB');
  assert.equal(formatFileSizeKb(12_500_000), '11.9MB');
  assert.equal(formatFileSizeKb(0), '');
  assert.equal(formatFileSizeKb(null), '');
  assert.equal(formatFileSizeKb(NaN), '');

  const frames = ['file:///w/frame_0001.jpg', 'file:///w/frame_0002.jpg', 'file:///w/frame_0003.jpg', 'file:///w/frame_0004.jpg'];
  const stats = {
    'file:///w/frame_0001.jpg': { exists: true, bytes: 400 * 1024 },
    'file:///w/frame_0002.jpg': { exists: false, bytes: null },
    'file:///w/frame_0003.jpg': { exists: true, bytes: 600 * 1024 },
    'file:///w/frame_0004.jpg': { exists: true, bytes: null },
  };
  const files = inspectWalkFrameList(frames, (uri) => stats[uri]);
  assert.equal(files.length, 4);
  assert.equal(files[0].name, 'frame_0001.jpg');
  assert.equal(files[0].exists, true);
  assert.equal(files[0].bytes, 400 * 1024);
  assert.equal(files[1].exists, false);
  assert.equal(files[1].bytes, null);
  assert.equal(files[3].bytes, null);

  // 확인 함수가 던져도 죽지 않는다
  const thrown = inspectWalkFrameList(['file:///w/a.jpg'], () => {
    throw new Error('boom');
  });
  assert.equal(thrown[0].exists, false);

  const s = summarizeWalkFrameFiles(files);
  assert.equal(s.total, 4);
  assert.equal(s.present, 3);
  assert.equal(s.missing, 1);
  assert.equal(s.totalBytes, 1000 * 1024);
  assert.equal(s.text, '3장 있음 · 1장 없음');

  assert.equal(summarizeWalkFrameFiles([{ uri: 'a', name: 'a', exists: true, bytes: 1024 * 1024 }]).text, '1장 모두 있음 · 1.0MB');
  assert.match(summarizeWalkFrameFiles([{ uri: 'a', name: 'a', exists: false, bytes: null }]).text, /모두 없음/);
  assert.equal(summarizeWalkFrameFiles([]).text, '파일이 없어요');
});

test('업로드 프레임 추리기: 나눠 올리기 안전 상한(100장 · 34MB) 안이면 그대로 · 넘으면 처음과 끝을 살려 고르게 · 용량 넘으면 더 드문드문', () => {
  assert.equal(WALK_SPLAT_UPLOAD_MAX_IMAGES, 100);
  assert.equal(WALK_SPLAT_UPLOAD_MAX_BYTES, 34 * 1024 * 1024);
  assert.ok(WALK_SPLAT_UPLOAD_MAX_BYTES < 36 * 1024 * 1024);

  const frames49 = Array.from({ length: 49 }, (_, i) => `file:///w/frame_${String(i + 1).padStart(4, '0')}.jpg`);
  assert.deepEqual(planWalkUploadFrames(frames49), frames49);

  // 300장 → 100장 고르게(첫 · 끝 포함, 중복 없음, 순서 유지)
  const frames300 = Array.from({ length: 300 }, (_, i) => `file:///w/frame_${String(i + 1).padStart(4, '0')}.jpg`);
  const picked = planWalkUploadFrames(frames300);
  assert.equal(picked.length, 100);
  assert.equal(picked[0], frames300[0]);
  assert.equal(picked[picked.length - 1], frames300[299]);
  assert.equal(new Set(picked).size, 100);
  let prevIdx = -1;
  for (const uri of picked) {
    const idx = frames300.indexOf(uri);
    assert.ok(idx > prevIdx, '순서 유지');
    prevIdx = idx;
  }
  // 간격이 거의 고르다 (3~4장 간격)
  assert.ok(frames300.indexOf(picked[1]) - frames300.indexOf(picked[0]) <= 4);

  // 용량: 100장 × 1MB = 100MB → 34MB 안으로 들어오게 더 줄인다
  const bigSizes = frames300.map(() => 1024 * 1024);
  const byBytes = planWalkUploadFrames(frames300, { sizes: bigSizes });
  assert.ok(byBytes.length <= 100 && byBytes.length >= 8);
  assert.ok(byBytes.length * 1024 * 1024 <= WALK_SPLAT_UPLOAD_MAX_BYTES);
  assert.equal(byBytes[0], frames300[0]);
  assert.equal(byBytes[byBytes.length - 1], frames300[299]);

  // 상한 안 + 용량 안이면 그대로
  assert.equal(planWalkUploadFrames(frames49, { sizes: frames49.map(() => 300 * 1024) }).length, 49);
  assert.deepEqual(planWalkUploadFrames([]), []);
  assert.deepEqual(planWalkUploadFrames(null), []);
});

test('나눠 올리기 묶음: 1~4장 · 약 4MB 목표로 나누고, 큰 한 장은 혼자 보낸다', () => {
  assert.equal(SPLAT_UPLOAD_CHUNK_MAX_FRAMES, 4);
  assert.equal(SPLAT_UPLOAD_CHUNK_TARGET_BYTES, 4 * 1024 * 1024);
  assert.equal(WALK_SPLAT_CHUNK_RETRIES, 3);
  assert.deepEqual(WALK_SPLAT_CHUNK_RETRY_DELAYS_MS, [800, 1600, 3200]);

  // 크기를 모르면 4장씩
  assert.deepEqual(planSplatUploadChunks(0), []);
  assert.deepEqual(planSplatUploadChunks(1), [[0]]);
  assert.deepEqual(planSplatUploadChunks(10), [[0, 1, 2, 3], [4, 5, 6, 7], [8, 9]]);

  // 48장 × 300KB → 12묶음 · 모두 4장 · 빠짐없이 순서대로
  const chunks = planSplatUploadChunks(48, Array.from({ length: 48 }, () => 300 * 1024));
  assert.equal(chunks.length, 12);
  assert.ok(chunks.every((c) => c.length === 4));
  assert.deepEqual(chunks.flat(), Array.from({ length: 48 }, (_, i) => i));
  for (const c of chunks) {
    const bytes = c.reduce((s, i) => s + 300 * 1024, 0);
    assert.ok(bytes <= SPLAT_UPLOAD_CHUNK_TARGET_BYTES);
  }

  // 1.5MB × 6장 → 2장(3MB)씩 → [0,1] [2,3] [4,5]
  const medium = planSplatUploadChunks(6, Array.from({ length: 6 }, () => 1.5 * 1024 * 1024));
  assert.deepEqual(medium, [[0, 1], [2, 3], [4, 5]]);

  // 한 장이 6MB 로 목표보다 커도 혼자 한 묶음으로 빠지지 않고 다음 장과 섞지 않는다
  const huge = planSplatUploadChunks(3, [200 * 1024, 6 * 1024 * 1024, 200 * 1024]);
  assert.deepEqual(huge, [[0], [1], [2]]);

  // 크기 정보가 비어 있는 장은 0바이트로 보고 장수 상한만 지킨다
  assert.deepEqual(planSplatUploadChunks(5, [null, undefined, NaN, -1, 0]), [[0, 1, 2, 3], [4]]);

  // 지수 백오프 0.8s · 1.6s · 3.2s · 그 뒤엔 마지막 값 유지
  assert.equal(splatChunkRetryDelayMs(0), 800);
  assert.equal(splatChunkRetryDelayMs(1), 1600);
  assert.equal(splatChunkRetryDelayMs(2), 3200);
  assert.equal(splatChunkRetryDelayMs(9), 3200);

  // 나눠 올리기 주소
  assert.equal(SPLAT_UPLOADS_URL, 'https://laim.co.kr/api/splat/uploads');
  assert.equal(splatUploadChunkUrl('0123456789abcdef01234567'), 'https://laim.co.kr/api/splat/uploads/0123456789abcdef01234567/chunk');
  assert.equal(splatUploadCommitUrl('0123456789abcdef01234567'), 'https://laim.co.kr/api/splat/uploads/0123456789abcdef01234567/commit');
});

test('나눠 올리기 진행률: 사진 올리는 중 12 / 48장 · 막대 진행률 · 저장/복원 왕복', () => {
  const now = 5_000_000;
  const job = createWalkSplatJob({ scan: scanOf(48), quality: 'standard', now });
  assert.equal(job.uploadedCount, 0);
  assert.equal(job.uploadTotalCount, 0);

  const mid = walkSplatCardLines({ ...job, phase: 'uploading', uploadStartedAt: now, uploadedCount: 12, uploadTotalCount: 48 }, now + 3000);
  assert.equal(mid.label, '사진 올리는 중 12 / 48장');
  assert.equal(mid.progress, 0.25);
  assert.match(mid.detail, /48장 보내는 중/);

  // 재시도 중에도 진행률이 있으면 진행률을 먼저 보여 준다
  const retryMid = walkSplatCardLines({ ...job, phase: 'uploading', uploadStartedAt: now, uploadAttempt: 1, uploadedCount: 12, uploadTotalCount: 48 }, now + 9000);
  assert.equal(retryMid.label, '사진 올리는 중 12 / 48장');
  assert.match(retryMid.detail, /2번째 시도/);

  // 다 올렸으면 48 / 48 · 막대 100%
  const doneUp = walkSplatCardLines({ ...job, phase: 'uploading', uploadStartedAt: now, uploadedCount: 48, uploadTotalCount: 48 }, now + 12000);
  assert.equal(doneUp.label, '사진 올리는 중 48 / 48장');
  assert.equal(doneUp.progress, 1);

  // 0장이면 옛 문구 그대로 (진행 막대 없음)
  const zero = walkSplatCardLines({ ...job, phase: 'uploading', uploadStartedAt: now, uploadedCount: 0, uploadTotalCount: 48 }, now + 1000);
  assert.equal(zero.label, '프레임 올리는 중…');
  assert.equal(zero.progress, null);

  // 저장 → 복원 왕복, 깨진 값은 0 으로
  const saved = deserializeWalkSplatJob(serializeWalkSplatJob({ ...job, phase: 'uploading', uploadedCount: 12, uploadTotalCount: 48 }), now + 1000);
  assert.equal(saved.uploadedCount, 12);
  assert.equal(saved.uploadTotalCount, 48);
  const messy = deserializeWalkSplatJob(JSON.stringify({ v: 1, id: 'ws-x', phase: 'uploading', createdAt: now, uploadedCount: -5, uploadTotalCount: 'lots' }), now + 1000);
  assert.equal(messy.uploadedCount, 0);
  assert.equal(messy.uploadTotalCount, 0);
});

test('업로드 재시도 카드 문구 · 잡에 오류 코드·시도 횟수 저장(왕복)', () => {
  const now = 4_000_000;
  const job = createWalkSplatJob({ scan: scanOf(20), quality: 'standard', now });
  assert.equal(job.errorCode, null);
  assert.equal(job.uploadAttempt, 0);

  const first = walkSplatCardLines({ ...job, phase: 'uploading', uploadStartedAt: now }, now + 2000);
  assert.equal(first.label, '프레임 올리는 중…');
  assert.match(first.detail, /20장/);
  assert.ok(!/다시 연결/.test(first.detail));

  const retry = walkSplatCardLines({ ...job, phase: 'uploading', uploadStartedAt: now, uploadAttempt: 1 }, now + 5000);
  assert.equal(retry.label, '프레임 다시 올리는 중…');
  assert.match(retry.detail, /2번째 시도/);

  const failed = { ...job, phase: 'error', errorText: splatErrorText(0, 'upload_network'), errorCode: 'upload_network', uploadAttempt: 2 };
  const back = deserializeWalkSplatJob(serializeWalkSplatJob(failed), now + 1000);
  assert.equal(back.errorCode, 'upload_network');
  assert.equal(back.uploadAttempt, 2);
  assert.equal(back.errorText, failed.errorText);
  assert.equal(walkSplatErrorCta(back), 'retry');

  // 깨진 값은 기본값으로
  const messy = deserializeWalkSplatJob(JSON.stringify({ v: 1, id: 'ws-x', phase: 'error', createdAt: now, errorCode: 123, uploadAttempt: -4 }), now);
  assert.equal(messy.errorCode, null);
  assert.equal(messy.uploadAttempt, 0);
});

test('지난번 스캔본 유효 기간: 24시간이 지나면 이어서 만들지 않고 정리한다', () => {
  const now = 10_000_000_000;
  assert.equal(WALK_RESUME_MAX_AGE_MS, 24 * 60 * 60 * 1000);
  assert.equal(walkSavedScanIsResumable(now - 1000, now), true);
  assert.equal(walkSavedScanIsResumable(now - WALK_RESUME_MAX_AGE_MS, now), true);
  assert.equal(walkSavedScanIsResumable(now - WALK_RESUME_MAX_AGE_MS - 1, now), false);
  assert.equal(walkSavedScanIsResumable(0, now), false);
  assert.equal(walkSavedScanIsResumable(NaN, now), false);
});

test('multipart 본문 직접 조립: frame_0001.jpg 파트 헤더·바이너리·경계선 (expo/fetch 는 RN FormData {uri} 파트를 거부)', () => {
  // 경계선 — 매 요청 새로 만들고, 예측 가능한 난수로 길이·문자 집합을 고정해 검사한다
  const boundary = createSplatMultipartBoundary(() => 0);
  assert.equal(boundary.startsWith('----LaimSplatFormBoundary'), true);
  assert.equal(boundary.length, '----LaimSplatFormBoundary'.length + 16);
  assert.match(boundary, /^[A-Za-z0-9-]+$/);
  assert.notEqual(createSplatMultipartBoundary(() => 0.999999), boundary);
  assert.equal(splatMultipartContentType('BOUNDARY123'), 'multipart/form-data; boundary=BOUNDARY123');

  // 서버가 기대하는 이름: 순번(0-based) → frame_0001.jpg … frame_0100.jpg
  assert.equal(SPLAT_MULTIPART_FRAME_FIELD, 'images');
  assert.equal(SPLAT_MULTIPART_FRAME_TYPE, 'image/jpeg');
  assert.equal(splatFramePartName(0), 'frame_0001.jpg');
  assert.equal(splatFramePartName(41), 'frame_0042.jpg');
  assert.equal(splatFramePartName(99), 'frame_0100.jpg');
  assert.equal(splatFramePartName(-3), 'frame_0001.jpg');
  assert.equal(splatFramePartName(NaN), 'frame_0001.jpg');

  const bytes = new Uint8Array([0xff, 0xd8, 0x00, 0x01, 0x0d, 0x0a, 0xff, 0xd9]);
  const body = buildSplatMultipartBody(
    [
      { field: 'images', filename: 'frame_0001.jpg', contentType: 'image/jpeg', bytes },
      { field: 'quality', value: 'standard' },
    ],
    'BOUNDARY123',
  );
  const text = new TextDecoder().decode(body);
  const firstHeader =
    '--BOUNDARY123\r\nContent-Disposition: form-data; name="images"; filename="frame_0001.jpg"\r\nContent-Type: image/jpeg\r\n\r\n';
  assert.ok(text.startsWith(firstHeader));
  // 바이너리는 변형 없이 그대로 들어간다 (CRLF·0x00 포함)
  const headerLen = new TextEncoder().encode(firstHeader).length;
  assert.deepEqual(Array.from(body.slice(headerLen, headerLen + bytes.length)), Array.from(bytes));
  // 텍스트 파트 + 끝 경계
  assert.ok(text.includes('\r\n--BOUNDARY123\r\nContent-Disposition: form-data; name="quality"\r\n\r\nstandard\r\n'));
  assert.ok(text.endsWith('\r\n--BOUNDARY123--\r\n'));
  // 전체 길이 = 헤더 + 바이트 + 나머지 구분자 합
  const restLen = new TextEncoder().encode(
    '\r\n--BOUNDARY123\r\nContent-Disposition: form-data; name="quality"\r\n\r\nstandard\r\n--BOUNDARY123--\r\n',
  ).length;
  assert.equal(body.length, headerLen + bytes.length + restLen);
  // 기본 content-type 은 image/jpeg · 필드 이름의 따옴표·줄바꿈은 헤더를 깨지 않게 지운다
  const plain = new TextDecoder().decode(buildSplatMultipartBody([{ field: 'images', filename: 'frame_0002.jpg', bytes }], 'B'));
  assert.ok(plain.includes('Content-Type: image/jpeg'));
  const unsafe = new TextDecoder().decode(
    buildSplatMultipartBody([{ field: 'im"ages\r\nX: y', filename: 'frame_0003.jpg', bytes }], 'B'),
  );
  assert.ok(unsafe.startsWith('--B\r\nContent-Disposition: form-data; name="imagesX: y"; filename="frame_0003.jpg"'));
  // 빈 파트 목록도 끝 경계만 남긴다
  assert.equal(new TextDecoder().decode(buildSplatMultipartBody([], 'B')), '--B--\r\n');
});

test('사진 먼저 올리기(2026-12-29): commit 503 splat_waking 뒤 stagedUploadId 로 기동 대기 → 같은 세션으로 commit · 카드 문구 · 스테이징 만료', () => {
  const now = 20_000_000;
  const job = createWalkSplatJob({ scan: scanOf(49), quality: 'standard', now });
  assert.equal(job.stagedUploadId, null);
  assert.equal(job.stagedAt, null);

  // 사진을 다 올리고 commit 이 503 splat_waking 으로 끝난 상태 — upload_id 를 기억하고 기동 대기를 돌아간다
  const staged = {
    ...job,
    phase: 'waking',
    wakeStartedAt: now + 60_000,
    uploadStartedAt: now + 1000,
    uploadedCount: 0,
    uploadTotalCount: 0,
    stagedUploadId: JOB,
    stagedAt: now + 60_000,
  };

  // 카드: 사진 올리기 완료 · 3D 서버 켜는 중…
  const lines = walkSplatCardLines(staged, now + 90_000);
  assert.equal(lines.label, '사진 올리기 완료 · 3D 서버 켜는 중…');
  assert.match(lines.detail, /49장 올려 둠/);
  assert.match(lines.detail, /0:30/);
  assert.ok(typeof lines.progress === 'number' && lines.progress > 0 && lines.progress <= 1);

  // 서버가 ready 가 되면 그 세션으로 commit 만 다시 부른다 (uploading + stagedUploadId → '3D로 보내는 중…')
  const committing = { ...staged, phase: 'uploading' };
  const commitLines = walkSplatCardLines(committing, now + 120_000);
  assert.equal(commitLines.label, '3D로 보내는 중…');
  assert.match(commitLines.detail, /49장을 3D 서버로 보내는 중/);
  assert.equal(commitLines.progress, null);

  // 저장 → 복원 왕복에서 stagedUploadId · stagedAt 이 그대로 살아남는다 (앱을 껐다 열어도 이어 commit)
  const raw = serializeWalkSplatJob(staged);
  const back = deserializeWalkSplatJob(raw, now + 120_000);
  assert.equal(back.stagedUploadId, JOB);
  assert.equal(back.stagedAt, now + 60_000);
  assert.equal(back.phase, 'waking');
  assert.equal(walkSplatStagedResumable(back, now + 120_000), true);

  // 잘못된 uploadId 는 버린다 · processing 단계에서는 stagedUploadId 를 들고 있지 않는다
  const bad = deserializeWalkSplatJob(JSON.stringify({ v: 1, id: 'ws-s', phase: 'waking', createdAt: now, stagedUploadId: 'nope' }), now);
  assert.equal(bad.stagedUploadId, null);
  const proc = deserializeWalkSplatJob(JSON.stringify({ v: 1, id: 'ws-s', phase: 'processing', createdAt: now, stagedUploadId: JOB, stagedAt: now }), now);
  assert.equal(proc.stagedUploadId, null);

  // 2026-12-29(서버 자동 commit): 앱을 다시 열었을 때 세션은 이미 서버가 commit 했을 수 있어 90분까지 이어 쓴다
  //  (서버가 404 upload_not_found 를 주면 그때 세션을 버리고 기기 프레임으로 다시 올린다)
  assert.equal(WALK_SPLAT_STAGED_RESUME_MAX_MS, 90 * 60 * 1000);
  assert.equal(walkSplatStagedResumable(staged, now + 60_000 + WALK_SPLAT_STAGED_RESUME_MAX_MS), true);
  assert.equal(walkSplatStagedResumable(staged, now + 60_000 + WALK_SPLAT_STAGED_RESUME_MAX_MS + 1), false);
  assert.equal(walkSplatStagedResumable(job, now), false);
  assert.equal(walkSplatStagedResumable({ ...staged, phase: 'processing' }, now + 60_000), false);

  // [다시 시도] 로 새 업로드 세션을 시작하면 stagedUploadId 는 비운다
  const failed = { ...staged, phase: 'error', errorCode: 'splat_failed' };
  const plan = planWalkSplatRetry(failed, scanOf(49).frames, now + 200_000);
  assert.equal(plan.kind, 'reupload');
  assert.equal(plan.job.stagedUploadId, null);
  assert.equal(plan.job.stagedAt, null);
  assert.equal(plan.job.phase, 'waking');
});

test('온디바이스 3D(빌드 28) — GPU 업로드 기본 끄기 · 실패 안내 · 결과 요약 · 60MB 상한', async () => {
  const m = await import('../src/domain/walkScan.ts');
  // GPU(SaladCloud · 과금) 업로드 스위치는 꺼져 있다 — 걷기 스캔 3D 는 폰 안에서 만든다
  assert.equal(m.WALK_GPU_3D_ENABLED, false);
  assert.equal(m.WALK_ONDEVICE_3D_MAX_SECONDS, 90);
  assert.equal(m.WALK_ONDEVICE_3D_MAX_BYTES, 60 * 1024 * 1024);
  assert.equal(m.WALK_ONDEVICE_LAST_KEY, 'laim:lidar3d:last:v1');

  // 실패 사유별 안내 문구 — 서로 다르고 비어 있지 않다
  for (const r of ['unsupported', 'no_mesh', 'no_poses', 'no_frames', 'timeout', 'usdz_failed', 'weird']) {
    const t = m.walkOnDevice3dErrorText(r);
    assert.ok(typeof t === 'string' && t.length > 8, r);
  }
  assert.ok(m.walkOnDevice3dErrorText('no_mesh').includes('LiDAR 메시'));
  assert.ok(m.walkOnDevice3dErrorText('timeout').includes('시간'));
  assert.ok(m.walkOnDevice3dErrorText('unsupported').includes('28'));

  // 걸린 시간 표기
  assert.equal(m.formatOnDevice3dSeconds(1230), '1.2초');
  assert.equal(m.formatOnDevice3dSeconds(65000), '1분 5초');
  assert.equal(m.formatOnDevice3dSeconds(undefined), '');

  // 결과 요약 한 줄
  assert.equal(
    m.onDevice3dSummary({ triangles: 32000, coverage: 0.86, bytes: 12.4 * 1024 * 1024, durationMs: 12300 }),
    '3.2만 삼각형 · 질감 86% · 12.4MB · 12.3초',
  );
  assert.equal(m.onDevice3dSummary({}), '');
  // 빌드 29: 메시 치수(sizeM: [가로x, 높이y, 깊이z] m) — 1m 미만은 cm, 다층이면 높이가 합
  assert.equal(
    m.onDevice3dSummary({ triangles: 32000, coverage: 0.86, bytes: 12.4 * 1024 * 1024, sizeM: [4.02, 5.4, 3.01], durationMs: 12300 }),
    '3.2만 삼각형 · 질감 86% · 12.4MB · 크기 4.0×5.4×3.0m · 12.3초',
  );
  assert.equal(m.formatOnDevice3dSize(0.42), '42cm');
  assert.equal(m.formatOnDevice3dSize(4.02), '4.0');
  assert.equal(m.formatOnDevice3dSize(0), '0');
  assert.equal(m.onDevice3dSummary({ triangles: 1600, sizeM: [0, 0, 0] }), '1600개 삼각형');

  // 공유 링크 상한(60MB)
  assert.equal(m.walkOnDevice3dWithinShareLimit(1024), true);
  assert.equal(m.walkOnDevice3dWithinShareLimit(60 * 1024 * 1024), true);
  assert.equal(m.walkOnDevice3dWithinShareLimit(60 * 1024 * 1024 + 1), false);
  assert.equal(m.walkOnDevice3dWithinShareLimit(0), false);
});
