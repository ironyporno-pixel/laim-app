// 실행: node --experimental-strip-types --test tests/tourShare.test.mjs
// 자동 로드뷰 공유 manifest(src/domain/tourShare.ts) 단위 테스트
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildTourShareManifest,
  parseTourShareSession,
  tourSharePhotoChunks,
  tourShareViewerUrl,
} from '../src/domain/tourShare.ts';

const spot = (id, order, links = []) => ({
  id,
  name: `지점 ${order + 1}`,
  floor: '',
  photoUri: `file:///x/${id}.jpg`,
  photoType: 'equirect',
  links,
  createdAt: '2026-12-30T00:00:00.000Z',
  order,
});

const tour = {
  id: 'tour-1',
  name: '걷기 로드뷰 12/30 15:00',
  createdAt: '2026-12-30T00:00:00.000Z',
  updatedAt: '2026-12-30T00:00:00.000Z',
  spots: [
    spot('b', 1, [{ id: 'l1', toSpotId: 'a', label: '지점 1', yawDeg: 179.6 }]),
    spot('a', 0, [
      { id: 'l2', toSpotId: 'b', label: '지점 2', yawDeg: 0 },
      { id: 'l3', toSpotId: 'zzz', label: '없는 곳', yawDeg: 10 },
    ]),
  ],
};

test('공유 manifest — 찍은 순서대로 지점, 화살표는 index 로, 없는 지점 링크는 뺀다', () => {
  const m = buildTourShareManifest(tour, [12000, 34000]);
  assert.ok(m);
  assert.equal(m.v, 1);
  assert.equal(m.title, '걷기 로드뷰 12/30 15:00');
  assert.equal(m.spots.length, 2);
  assert.equal(m.spots[0].name, '지점 1');
  assert.equal(m.spots[0].bytes, 12000);
  assert.deepEqual(m.spots[0].links, [{ to: 1, yaw: 0, label: '지점 2' }]);
  assert.deepEqual(m.spots[1].links, [{ to: 0, yaw: 180, label: '지점 1' }]);
  assert.equal(buildTourShareManifest(tour, [0, 10]), null);
  assert.equal(buildTourShareManifest({ ...tour, spots: [] }, []), null);
});

test('공유 세션 응답 · 사진 조각 수 · 주소', () => {
  const token = 'a'.repeat(32);
  const s = parseTourShareSession({ token, chunk_bytes: 786432, url: tourShareViewerUrl(token) });
  assert.equal(s.token, token);
  assert.equal(s.chunkBytes, 786432);
  assert.equal(parseTourShareSession({ token: 'bad' }), null);
  assert.equal(tourSharePhotoChunks(786432), 1);
  assert.equal(tourSharePhotoChunks(786433), 2);
  assert.equal(tourShareViewerUrl(token), `https://laim.co.kr/s/${token}`);
});
