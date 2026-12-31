// 실행: node --experimental-strip-types --test tests/lidar3dSaved.test.mjs
// 2026-12-31 빌드 30 — 「3D 라이다」 저장 목록(기기 로컬) + 현장 연결 순수 도메인 검증
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SAVED_3D_MAX_ITEMS,
  defaultSaved3dName,
  formatSaved3dBytes,
  formatSaved3dSizeLine,
  formatSaved3dTriangles,
  formatSaved3dWhen,
  formatStartPoseProp,
  makeSaved3dId,
  normalizeStartPose,
  parseSaved3dList,
  pruneSaved3dScans,
  removeSaved3dScan,
  sanitizeNewSiteName,
  saved3dFileSafeId,
  saved3dListHeading,
  saved3dMetaLine,
  saved3dScansForSite,
  saved3dSitesLine,
  saved3dTotalBytes,
  serializeSaved3dList,
  setSaved3dSites,
  sortSaved3dScans,
  upsertSaved3dScan,
  viewer3dErrorText,
} from '../src/domain/lidar3dSaved.ts';

const T = Date.UTC(2026, 11, 30, 17, 10); // 2026-12-31 02:10 KST

function item(over = {}) {
  return {
    id: 's3d-1-aaaa',
    name: '3D 라이다 스캔 · 12.31 02:10',
    createdAt: T,
    usdzUri: 'file:///documents/laim-3d-saved/s3d-1.usdz',
    thumbnailUri: null,
    bytes: 1258291,
    sizeM: [4.02, 5.4, 3.01],
    triangles: 32000,
    vertices: 16000,
    frames: 60,
    durationMs: 12300,
    summary: '3.2만 삼각형 · 질감 86%',
    siteIds: [],
    siteTitles: [],
    ...over,
  };
}

test('KST 시각 표기 · 기본 이름', () => {
  assert.equal(formatSaved3dWhen(T), '12.31 02:10');
  assert.equal(defaultSaved3dName(T), '3D 라이다 스캔 · 12.31 02:10');
  assert.equal(defaultSaved3dName(0), '3D 라이다 스캔'); // 시각이 없으면 기본 이름만
  assert.equal(formatSaved3dWhen(-1), '');
});

test('용량 · 치수 · 삼각형 수 표기', () => {
  assert.equal(formatSaved3dBytes(1258291), '1.2MB');
  assert.equal(formatSaved3dBytes(860 * 1024), '860KB');
  assert.equal(formatSaved3dBytes(0), '0KB');
  assert.equal(formatSaved3dBytes(null), '0KB');
  assert.equal(formatSaved3dSizeLine([4.02, 5.4, 3.01]), '4.0 × 5.4 × 3.0m');
  assert.equal(formatSaved3dSizeLine([0.42, 2.1, 0.08]), '42cm × 2.1 × 8cm');
  assert.equal(formatSaved3dSizeLine(null), '');
  assert.equal(formatSaved3dSizeLine([0, 0, 0]), '');
  assert.equal(formatSaved3dTriangles(32000), '3.2만');
  assert.equal(formatSaved3dTriangles(860), '860');
  assert.equal(formatSaved3dTriangles(null), '');
  assert.equal(formatSaved3dTriangles(0), '');
});

test('목록 둘째 줄 · 현장 줄 · 머리말', () => {
  assert.equal(saved3dMetaLine(item()), '12.31 02:10 · 4.0 × 5.4 × 3.0m · 3.2만 삼각형 · 1.2MB');
  assert.equal(saved3dMetaLine({ createdAt: T, sizeM: null, triangles: null, bytes: 0 }), '12.31 02:10');
  assert.equal(saved3dSitesLine({ siteTitles: ['잠실주택', ' 충인동 ', ''] }), '잠실주택 · 충인동');
  assert.equal(saved3dSitesLine({ siteTitles: [] }), '');
  assert.equal(saved3dTotalBytes([item(), item({ bytes: 100 })]), 1258291 + 100);
  assert.equal(saved3dListHeading([item(), item({ bytes: 100 })]), '저장된 3D 2개 · 1.2MB');
});

test('저장 id — 시각 + 난수 4자리, 파일 이름에 안전한 글자만', () => {
  assert.equal(makeSaved3dId(1700000000000, 0), 's3d-1700000000000-0000');
  assert.match(makeSaved3dId(1700000000000, 0.5), /^s3d-1700000000000-[0-9a-z]{4}$/);
  assert.equal(saved3dFileSafeId('s3d-123-abc/../x'), 's3d-123-abcx');
  assert.equal(saved3dFileSafeId(''), 'scan');
});

test('직렬화 → 파싱 왕복 · 깨진 항목은 버린다 · 중복 id 는 하나만', () => {
  const list = [item(), item({ id: 's3d-2-bbbb', createdAt: T + 1000, name: '두 번째' })];
  const raw = serializeSaved3dList(list);
  const back = parseSaved3dList(raw);
  assert.equal(back.length, 2);
  assert.equal(back[0].id, 's3d-2-bbbb'); // 최신순
  assert.deepEqual(back[1].sizeM, [4.02, 5.4, 3.01]);

  const messy = JSON.stringify({
    v: 1,
    items: [
      { id: 'ok', usdzUri: 'file:///a.usdz', createdAt: 5 },
      { id: 'no-uri' },
      null,
      'x',
      { id: 'ok', usdzUri: 'file:///dup.usdz', createdAt: 6 }, // 중복 id
    ],
  });
  const parsed = parseSaved3dList(messy);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].id, 'ok');
  assert.equal(parsed[0].name.startsWith('3D 라이다 스캔'), true); // 이름이 없으면 기본 이름
  assert.deepEqual(parsed[0].siteIds, []);
  assert.equal(parseSaved3dList(null).length, 0);
  assert.equal(parseSaved3dList('{not json').length, 0);
});

test('upsert · remove · 최신순 정렬 · 30개 상한 정리(오래된 것부터)', () => {
  let list = [];
  for (let i = 0; i < 35; i += 1) {
    list = upsertSaved3dScan(list, item({ id: `s3d-${i}`, createdAt: 1000 + i }));
  }
  assert.equal(list.length, 35);
  assert.equal(list[0].id, 's3d-34'); // 최신이 맨 앞
  const { list: kept, dropped } = pruneSaved3dScans(list, SAVED_3D_MAX_ITEMS);
  assert.equal(SAVED_3D_MAX_ITEMS, 30);
  assert.equal(kept.length, 30);
  assert.equal(dropped.length, 5);
  assert.deepEqual(dropped.map((x) => x.id).sort(), ['s3d-0', 's3d-1', 's3d-2', 's3d-3', 's3d-4']);
  assert.equal(kept[kept.length - 1].id, 's3d-5');

  const sameIdUpdated = upsertSaved3dScan(list, item({ id: 's3d-10', createdAt: 1000 + 10, name: '이름 바뀜' }));
  assert.equal(sameIdUpdated.length, 35);
  assert.equal(sameIdUpdated.find((x) => x.id === 's3d-10').name, '이름 바뀜');

  const removed = removeSaved3dScan(list, 's3d-10');
  assert.equal(removed.list.length, 34);
  assert.equal(removed.removed.id, 's3d-10');
  assert.equal(removeSaved3dScan(list, 'nope').removed, null);
  assert.equal(sortSaved3dScans(list)[0].id, 's3d-34');
});

test('현장 연결 — 이 현장에 붙은 저장 3D 만 골라 낸다 · 선택 바꾸기는 중복을 버리고 순서를 맞춘다', () => {
  const list = [
    item({ id: 'a', createdAt: 10, siteIds: ['site1'], siteTitles: ['잠실주택'] }),
    item({ id: 'b', createdAt: 20, siteIds: ['site1', 'site2'], siteTitles: ['잠실주택', '충인동'] }),
    item({ id: 'c', createdAt: 30, siteIds: ['site2'], siteTitles: ['충인동'] }),
    item({ id: 'd', createdAt: 40, siteIds: [], siteTitles: [] }),
  ];
  assert.deepEqual(saved3dScansForSite(list, 'site1').map((x) => x.id), ['b', 'a']); // 최신순
  assert.deepEqual(saved3dScansForSite(list, 'site2').map((x) => x.id), ['c', 'b']);
  assert.deepEqual(saved3dScansForSite(list, 'site3'), []);
  assert.deepEqual(saved3dScansForSite(list, ''), []);

  const next = setSaved3dSites(item({ siteIds: ['old'], siteTitles: ['예전'] }), [
    { id: 'site2', title: '충인동' },
    { id: 'site1', title: '잠실주택' },
    { id: 'site2', title: '충인동(중복)' },
    { id: '  ', title: '빈 id' },
  ]);
  assert.deepEqual(next.siteIds, ['site2', 'site1']);
  assert.deepEqual(next.siteTitles, ['충인동', '잠실주택']);
  const cleared = setSaved3dSites(next, []);
  assert.deepEqual(cleared.siteIds, []);
  assert.deepEqual(cleared.siteTitles, []);
});

test('새 현장 이름 다듬기 · 뷰어 오류 문구', () => {
  assert.equal(sanitizeNewSiteName('  잠실   주택  '), '잠실 주택');
  assert.equal(sanitizeNewSiteName('a'.repeat(80)).length, 60);
  assert.equal(sanitizeNewSiteName('   '), '');
  assert.match(viewer3dErrorText('file_missing'), /찾지 못했어요/);
  assert.match(viewer3dErrorText('unsupported'), /빌드\(30\)/);
  assert.match(viewer3dErrorText(null), /열지 못했어요/);
});

test('빌드 31: 시작 자세(startPose) — 정리·prop 문자열·저장 목록 왕복', () => {
  // 6개 숫자 · 방향이 0 벡터가 아니면 그대로
  assert.deepEqual(normalizeStartPose([0.1, 0.2, -3.5, 0, 0, -1]), [0.1, 0.2, -3.5, 0, 0, -1]);
  // 모양이 어긋나면 null
  assert.equal(normalizeStartPose(null), null);
  assert.equal(normalizeStartPose(undefined), null);
  assert.equal(normalizeStartPose([1, 2, 3]), null);
  assert.equal(normalizeStartPose([1, 2, 3, 0, 0, -1, 9]), null);
  assert.equal(normalizeStartPose([1, 2, 3, 0, 0, 'abc']), null);
  assert.equal(normalizeStartPose([0, 0, 0, 0, 0, 0]), null); // 방향이 0 벡터
  assert.equal(normalizeStartPose([Infinity, 0, 0, 0, 0, -1]), null);

  // 네이티브 뷰어 startPose prop 문자열 — 소수 넷째 자리까지, 뒤의 0 은 떼고
  assert.equal(formatStartPoseProp([0, 0, 0, 0, 0, -1]), '0,0,0,0,0,-1');
  assert.equal(formatStartPoseProp([1.23456, 0.2, -3.00001, 0.70710678, 0, -0.70710678]), '1.2346,0.2,-3,0.7071,0,-0.7071');
  assert.equal(formatStartPoseProp(null), undefined);
  assert.equal(formatStartPoseProp([1, 2, 3]), undefined);

  // 저장 목록 왕복 — startPose 가 있는 항목은 그대로, 빌드 30 항목(없음)은 null 로 채워진다
  const withPose = item({ id: 's3d-new', startPose: [0, 0, 0, 0, 0, -1] });
  const legacy = item({ id: 's3d-old', createdAt: T - 1000 });
  const parsed = parseSaved3dList(serializeSaved3dList([withPose, legacy]));
  const byId = Object.fromEntries(parsed.map((x) => [x.id, x]));
  assert.deepEqual(byId['s3d-new'].startPose, [0, 0, 0, 0, 0, -1]);
  assert.equal(byId['s3d-old'].startPose, null);
  // 망가진 startPose 는 null 로 — 목록에서 버리지는 않는다
  const broken = parseSaved3dList(JSON.stringify({ v: 1, items: [{ ...legacy, startPose: [1, 2] }] }));
  assert.equal(broken.length, 1);
  assert.equal(broken[0].startPose, null);
});
