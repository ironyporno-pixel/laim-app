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
  torchModeLabel,
  viewerErrorText,
  walkCaptureSummary,
  walkCoverageSummary,
  walkFrameCapVisible,
  walkGuideText,
  walkHintText,
  walkLensName,
  walkScanTitle,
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
  assert.equal(SPLAT_WAKE_MAX_WAIT_SEC, 720);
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

test('기동 대기 진행 막대(0~1) — 단조 증가 · 7분에 0.9 · 12분에 0.97', () => {
  const p0 = splatWakeProgress(0);
  const p420 = splatWakeProgress(420);
  const p500 = splatWakeProgress(500);
  const p720 = splatWakeProgress(720);
  assert.ok(p0 >= 0.05 && p0 < 0.2, `p0=${p0}`);
  assert.ok(p0 < p420 && p420 < p500 && p500 < p720);
  assert.ok(Math.abs(p420 - 0.9) < 1e-9);
  assert.ok(Math.abs(p720 - 0.97) < 1e-9);
  assert.ok(splatWakeProgress(9999) <= 0.97 + 1e-9);
});

test('기동 대기 타임아웃 — 12분 이상이면 멈춘다', () => {
  assert.equal(splatWakeTimedOut(719), false);
  assert.equal(splatWakeTimedOut(720), true);
  assert.match(splatWakeTimeoutText(), /12분 안에 켜지지 않았어요/);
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
