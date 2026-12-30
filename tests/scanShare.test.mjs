// 실행: node --experimental-strip-types --test tests/scanShare.test.mjs
// 3D 스캔 USDZ 원격 공유 링크 순수 함수(src/domain/scanShare.ts) 단위 테스트 (빌드 25)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SCAN_SHARE_CHUNK_BYTES,
  SCAN_SHARE_CHUNK_RETRIES,
  SCAN_SHARE_LABEL_MAX,
  SCAN_SHARE_MAX_BYTES,
  formatScanShareBytes,
  formatScanShareProgress,
  isValidScanShareToken,
  isValidScanShareUrl,
  parseScanShareComplete,
  parseScanShareSession,
  scanShareChunkCount,
  scanShareChunkRange,
  scanShareErrorText,
  scanShareLabelFor,
  scanShareViewerUrl,
} from '../src/domain/scanShare.ts';

const TOKEN = '0123456789abcdef0123456789abcdef';

test('상수: 조각 768KB · 최대 60MB · 토큰 32자리 · 링크 주소', () => {
  assert.equal(SCAN_SHARE_CHUNK_BYTES, 786432);
  assert.equal(SCAN_SHARE_MAX_BYTES, 60 * 1024 * 1024);
  assert.equal(SCAN_SHARE_LABEL_MAX, 60);
  assert.equal(SCAN_SHARE_CHUNK_RETRIES, 2);
  assert.equal(scanShareViewerUrl(TOKEN), `https://laim.co.kr/s/${TOKEN}`);
  assert.equal(isValidScanShareToken(TOKEN), true);
  assert.equal(isValidScanShareToken(TOKEN.toUpperCase()), false, '소문자 hex 만');
  assert.equal(isValidScanShareToken('abc'), false);
  assert.equal(isValidScanShareToken(null), false);
  assert.equal(isValidScanShareUrl(`https://laim.co.kr/s/${TOKEN}`), true);
  assert.equal(isValidScanShareUrl(`https://laim.co.kr/s/${TOKEN}/x`), false);
  assert.equal(isValidScanShareUrl('http://laim.co.kr/s/' + TOKEN), false);
});

test('scanShareChunkCount: 0·음수는 0, 조각 경계 정확히', () => {
  assert.equal(scanShareChunkCount(0), 0);
  assert.equal(scanShareChunkCount(-5), 0);
  assert.equal(scanShareChunkCount(NaN), 0);
  assert.equal(scanShareChunkCount(1), 1);
  assert.equal(scanShareChunkCount(SCAN_SHARE_CHUNK_BYTES), 1);
  assert.equal(scanShareChunkCount(SCAN_SHARE_CHUNK_BYTES + 1), 2);
  assert.equal(scanShareChunkCount(SCAN_SHARE_CHUNK_BYTES * 3), 3);
  assert.equal(scanShareChunkCount(SCAN_SHARE_CHUNK_BYTES * 3 + 1), 4);
  // 서버가 작은 chunk_bytes 를 알려 준 경우
  assert.equal(scanShareChunkCount(2500, 1000), 3);
});

test('scanShareChunkRange: offset/length — 마지막 조각만 짧다', () => {
  const total = SCAN_SHARE_CHUNK_BYTES * 2 + 12345;
  assert.deepEqual(scanShareChunkRange(0, total), { offset: 0, length: SCAN_SHARE_CHUNK_BYTES });
  assert.deepEqual(scanShareChunkRange(1, total), { offset: SCAN_SHARE_CHUNK_BYTES, length: SCAN_SHARE_CHUNK_BYTES });
  assert.deepEqual(scanShareChunkRange(2, total), { offset: SCAN_SHARE_CHUNK_BYTES * 2, length: 12345 });
  assert.deepEqual(scanShareChunkRange(3, total), { offset: SCAN_SHARE_CHUNK_BYTES * 3, length: 0 });
  // 1000바이트씩 나눌 때
  assert.deepEqual(scanShareChunkRange(2, 2500, 1000), { offset: 2000, length: 500 });
  // 딱 나누어떨어지는 파일
  assert.deepEqual(scanShareChunkRange(1, 2000, 1000), { offset: 1000, length: 1000 });
});

test('scanShareLabelFor: 공백 정리·제어문자 제거·60자 제한', () => {
  assert.equal(scanShareLabelFor('  잠실 17평   거실  '), '잠실 17평 거실');
  assert.equal(scanShareLabelFor('줄\n바꿈\t탭'), '줄 바꿈 탭');
  assert.equal(scanShareLabelFor(''), '');
  assert.equal(scanShareLabelFor(null), '');
  assert.equal(scanShareLabelFor(undefined), '');
  const long = '가'.repeat(80);
  assert.equal(scanShareLabelFor(long).length, SCAN_SHARE_LABEL_MAX);
  assert.equal(scanShareLabelFor('  '), '');
});

test('formatScanShareBytes: B · KB · MB', () => {
  assert.equal(formatScanShareBytes(0), '0KB');
  assert.equal(formatScanShareBytes(512), '512B');
  assert.equal(formatScanShareBytes(2048), '2KB');
  assert.equal(formatScanShareBytes(1024 * 1024 * 2.5), '2.5MB');
  assert.equal(formatScanShareBytes(Number.NaN), '0KB');
});

test('formatScanShareProgress: 올리는 중 n / N (pct%) · 다 올리면 마무리 중', () => {
  assert.equal(formatScanShareProgress(0, 12), '올리는 중 0 / 12 (0%)');
  assert.equal(formatScanShareProgress(3, 12), '올리는 중 3 / 12 (25%)');
  assert.equal(formatScanShareProgress(12, 12), '공유 링크 마무리 중…');
  assert.equal(formatScanShareProgress(20, 12), '공유 링크 마무리 중…', '넘겨도 total 로 자른다');
  assert.equal(formatScanShareProgress(1, 0), '공유 링크 마무리 중…', 'total 이 0 이어도 1로 보정');
});

test('parseScanShareSession: 정상 응답 해석 · 이상한 응답은 null', () => {
  const bytes = SCAN_SHARE_CHUNK_BYTES * 2 + 100;
  const good = {
    ok: true,
    token: TOKEN,
    url: `https://laim.co.kr/s/${TOKEN}`,
    label: '거실',
    bytes,
    chunk_bytes: SCAN_SHARE_CHUNK_BYTES,
    total_chunks: 3,
    max_bytes: SCAN_SHARE_MAX_BYTES,
  };
  assert.deepEqual(parseScanShareSession(good), {
    token: TOKEN,
    url: `https://laim.co.kr/s/${TOKEN}`,
    bytes,
    chunkBytes: SCAN_SHARE_CHUNK_BYTES,
    totalChunks: 3,
  });
  // url 이 없거나 이상하면 토큰으로 만든 주소
  assert.equal(parseScanShareSession({ ...good, url: 'https://evil.example/s/x' }).url, `https://laim.co.kr/s/${TOKEN}`);
  // 조각 수가 크기와 안 맞으면 거부
  assert.equal(parseScanShareSession({ ...good, total_chunks: 4 }), null);
  // 토큰·크기·조각 크기 검증
  assert.equal(parseScanShareSession({ ...good, token: 'zz' }), null);
  assert.equal(parseScanShareSession({ ...good, bytes: 0 }), null);
  assert.equal(parseScanShareSession({ ...good, chunk_bytes: 0 }), null);
  assert.equal(parseScanShareSession({ ...good, chunk_bytes: SCAN_SHARE_CHUNK_BYTES + 1 }), null);
  assert.equal(parseScanShareSession({ ...good, total_chunks: 0 }), null);
  assert.equal(parseScanShareSession(null), null);
  assert.equal(parseScanShareSession([]), null);
});

test('parseScanShareComplete: 마감 응답 해석', () => {
  const good = { ok: true, token: TOKEN, url: `https://laim.co.kr/s/${TOKEN}`, bytes: 4096, chunks: 1 };
  assert.deepEqual(parseScanShareComplete(good), {
    token: TOKEN,
    url: `https://laim.co.kr/s/${TOKEN}`,
    bytes: 4096,
    chunks: 1,
  });
  assert.equal(parseScanShareComplete({ ...good, token: 'x' }), null);
  assert.equal(parseScanShareComplete({ ...good, bytes: -1 }), null);
  assert.equal(parseScanShareComplete(undefined), null);
  assert.equal(parseScanShareComplete({ ...good, chunks: 'x' }).chunks, 0);
});

test('scanShareErrorText: 상태·코드별 안내 문구 (서버 한국어 오류 우선)', () => {
  assert.match(scanShareErrorText(401), /로그인/);
  assert.match(scanShareErrorText(404), /찾지 못했어요/);
  assert.match(scanShareErrorText(400, 'not_found'), /찾지 못했어요/);
  assert.match(scanShareErrorText(409, 'share_closed'), /이미 공유 링크가 완성/);
  assert.match(scanShareErrorText(409, 'share_incomplete'), /다 올라가지 않았어요/);
  assert.match(scanShareErrorText(413), /60MB/);
  assert.equal(scanShareErrorText(413, 'payload_too_large', '서버가 준 문구'), '서버가 준 문구');
  assert.match(scanShareErrorText(408, 'upload_timeout'), /시간이 오래 걸려/);
  assert.match(scanShareErrorText(0, 'network'), /네트워크/);
  assert.match(scanShareErrorText(500), /서버에 문제/);
  assert.equal(scanShareErrorText(400, '', '직접 준 문구'), '직접 준 문구');
  assert.match(scanShareErrorText(400, ''), /만들지 못했어요/);
});
