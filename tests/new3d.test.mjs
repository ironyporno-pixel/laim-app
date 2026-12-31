// 실행: node --experimental-strip-types --test tests/new3d.test.mjs
// 「New 3D」 도구(src/domain/new3d.ts) 순수 함수 단위 테스트
//  · 새 진입 흐름: 이 기기에서 찍기·로드뷰 만들기를 누를 수 있는지
//  · 최근 걷기 스캔 한 줄(장수·언제) · 만든 것 목록(투어+3D 스캔 최신순·머리말)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  NEW_3D_EMPTY_TEXT,
  NEW_3D_RECENT_LIMIT,
  NEW_3D_TOOL_ID,
  new3dEntry,
  new3dListHeading,
  new3dRecentItems,
  new3dTimeAgo,
  new3dWalkLine,
} from '../src/domain/new3d.ts';
import { WALK_MIN_FRAMES } from '../src/domain/walkScan.ts';

const NOW = Date.parse('2026-12-31T18:30:00+09:00');

function spot(id, links = []) {
  return {
    id,
    name: id,
    photoUri: `file:///tours/${id}.jpg`,
    photoType: 'equirect',
    order: 1,
    createdAt: '2026-12-31T09:00:00.000Z',
    links,
    floor: '',
  };
}

function tour(over = {}) {
  return {
    id: 'tour-a',
    name: '걷기 로드뷰 12.31 18:10',
    createdAt: '2026-12-31T09:10:00.000Z',
    updatedAt: '2026-12-31T09:12:00.000Z',
    spots: [spot('s1', [{ id: 'l1', toSpotId: 's2', yawDeg: 0 }]), spot('s2')],
    ...over,
  };
}

function savedScan(over = {}) {
  return {
    id: 's3d-1-abcd',
    name: '3D 라이다 스캔 · 12.31 17:40',
    createdAt: Date.parse('2026-12-31T17:40:00+09:00'),
    usdzUri: 'file:///laim-3d-saved/s3d-1-abcd.usdz',
    thumbnailUri: null,
    bytes: 12 * 1024 * 1024,
    sizeM: [4, 5.4, 3],
    startPose: null,
    triangles: 32000,
    vertices: 16000,
    frames: 120,
    durationMs: 24000,
    summary: '',
    siteIds: [],
    siteTitles: [],
    ...over,
  };
}

function walkScan(savedAt, frames) {
  return {
    v: 1,
    savedAt,
    quality: 'standard',
    jobId: null,
    scan: {
      dir: 'file:///walk-1',
      count: frames,
      frames: Array.from({ length: frames }, (_, i) => `file:///walk-1/frames/f${i}.jpg`),
      elapsed: 95,
      distance: 12.4,
      mode: 'ar',
      arFrames: frames,
    },
  };
}

test('도구 id — toolsCatalog 의 /tool/new-3d 라우트와 같은 값', () => {
  assert.equal(NEW_3D_TOOL_ID, 'new-3d');
});

test('새 진입 흐름 — 걷기 스캔이 되는 아이폰에서만 찍기·로드뷰가 열리고, 웹·구형 빌드는 한 줄 안내', () => {
  const iosFull = new3dEntry({ platform: 'ios', walkNative: true, arSupported: true });
  assert.equal(iosFull.canScan, true);
  assert.equal(iosFull.canRoadview, true);
  assert.equal(iosFull.notice, null);

  // AR 지원 여부를 모르면(false 아님) 그대로 연다
  assert.equal(new3dEntry({ platform: 'ios', walkNative: true }).canScan, true);

  const iosOld = new3dEntry({ platform: 'ios', walkNative: false, arSupported: true });
  assert.equal(iosOld.canScan, false);
  assert.equal(iosOld.canRoadview, false);
  assert.ok(iosOld.notice.includes('새 빌드'));

  const noAr = new3dEntry({ platform: 'ios', walkNative: true, arSupported: false });
  assert.equal(noAr.canScan, false);
  assert.ok(noAr.notice.includes('AR'));

  const web = new3dEntry({ platform: 'web', walkNative: false, arSupported: false });
  assert.equal(web.canScan, false);
  assert.equal(web.canRoadview, false);
  assert.ok(web.notice.includes('라임 앱'));
});

test('언제 찍었는지 — 방금·분·시간·일', () => {
  assert.equal(new3dTimeAgo(NOW - 20 * 1000, NOW), '방금');
  assert.equal(new3dTimeAgo(NOW - 12 * 60 * 1000, NOW), '12분 전');
  assert.equal(new3dTimeAgo(NOW - 3 * 60 * 60 * 1000, NOW), '3시간 전');
  assert.equal(new3dTimeAgo(NOW - 2 * 24 * 60 * 60 * 1000, NOW), '2일 전');
  assert.equal(new3dTimeAgo(0, NOW), '');
  assert.equal(new3dTimeAgo(Number.NaN, NOW), '');
});

test('최근 걷기 스캔 한 줄 — 프레임이 모자라면 「먼저 위에서 찍어 주세요」', () => {
  const none = new3dWalkLine(null, NOW);
  assert.equal(none.ready, false);
  assert.equal(none.title, '최근 걷기 스캔 없음');
  assert.ok(none.meta.includes('먼저'));

  const few = new3dWalkLine(walkScan(NOW - 60000, WALK_MIN_FRAMES - 1), NOW);
  assert.equal(few.ready, false);

  const ok = new3dWalkLine(walkScan(NOW - 3 * 60 * 1000, WALK_MIN_FRAMES + 40), NOW);
  assert.equal(ok.ready, true);
  assert.equal(ok.title, `최근 걷기 스캔 ${WALK_MIN_FRAMES + 40}장`);
  assert.equal(ok.meta, '3분 전');
});

test('만든 것 목록 — 로드뷰(투어)와 3D 스캔을 최신순으로 한 목록에 모은다', () => {
  const items = new3dRecentItems({
    tours: [tour(), tour({ id: 'tour-b', name: '지하 로드뷰', updatedAt: '2026-12-31T08:00:00.000Z' })],
    scans: [savedScan()],
  });
  assert.equal(items.length, 3);
  // 3D 스캔 17:40 KST > 투어 18:12 KST? — 실제 시각으로 비교한다
  assert.equal(items[0].key, 'tour:tour-a');
  assert.equal(items[0].kind, 'tour');
  assert.equal(items[0].title, '걷기 로드뷰 12.31 18:10');
  assert.ok(items[0].meta.startsWith('지점 2곳 · 화살표 1개'));
  assert.equal(items[1].key, 'scan:s3d-1-abcd');
  assert.equal(items[1].kind, 'scan');
  assert.ok(items[1].meta.includes('4.0 × 5.4 × 3.0m'));
  assert.ok(items[1].meta.includes('12.31 17:40'));
  // 한 줄에 들어가야 해서 용량(MB)·삼각형 수는 넣지 않는다
  assert.ok(!items[1].meta.includes('MB'));
  assert.ok(!items[1].meta.includes('삼각형'));
  assert.equal(items[2].key, 'tour:tour-b');

  // limit 으로 접기 · 0 이하면 전부
  assert.equal(new3dRecentItems({ tours: [tour()], scans: [savedScan()], limit: 1 }).length, 1);
  assert.equal(new3dRecentItems({ tours: [tour(), tour({ id: 'tour-c' })], scans: [savedScan()], limit: 0 }).length, 3);
  assert.equal(NEW_3D_RECENT_LIMIT >= 5, true);

  // 빈 값·깨진 값은 건너뛴다 (저장소에서 온 값이 비어도 화면이 깨지지 않게)
  const empty = new3dRecentItems({ tours: null, scans: undefined });
  assert.deepEqual(empty, []);
  const broken = new3dRecentItems({
    tours: [tour({ id: '', name: '이름 없음' }), tour({ id: 'tour-ok', spots: null, name: '  ' })],
    scans: [{ id: '' }],
  });
  assert.equal(broken.length, 1);
  assert.equal(broken[0].id, 'tour-ok');
  assert.equal(broken[0].title, '360° 로드뷰');
  assert.ok(broken[0].meta.startsWith('지점 0곳'));
});

test('목록 머리말 · 빈 목록 문구', () => {
  assert.equal(new3dListHeading(0), '만든 것이 없어요');
  assert.equal(new3dListHeading(3), '만든 것 3개');
  assert.equal(new3dListHeading(Number.NaN), '만든 것이 없어요');
  assert.ok(NEW_3D_EMPTY_TEXT.includes('여기에'));
});
