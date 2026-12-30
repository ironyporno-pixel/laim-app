// 실행: node --experimental-strip-types --test tests/scanStore.test.mjs   (Node 22+ TypeScript 스트리핑)
// 3D 스캔 저장 목록 순수 함수(src/domain/scanStore.ts) 단위 테스트
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { parseRoomPlanExport } from '../src/domain/roomplan.ts';
import {
  FLOOR_TAGS,
  SCAN_MAX_ITEMS,
  SCAN_MAX_PHOTOS,
  SCAN_SETTINGS_KEY,
  SCAN_STORE_KEY,
  SCAN_STORE_VERSION,
  addScan,
  addScanPhoto,
  createScanRecord,
  deserializeScanSettings,
  deserializeScans,
  exportModeLabel,
  findScanDuplicate,
  formatScanDate,
  formatScanName,
  makePhotoId,
  makeScanId,
  removeScan,
  removeScanPhoto,
  sanitizeExportMode,
  sanitizeFloorTag,
  sanitizePhotoKind,
  sanitizeScanShareLink,
  scanSpecLine,
  scanSpecPieces,
  scanPhotoSpec,
  serializeScanSettings,
  serializeScans,
  setScanShare,
  sortScans,
  updateScan,
} from '../src/domain/scanStore.ts';

const sampleRaw = fs.readFileSync(new URL('./sample-room-scan.json', import.meta.url), 'utf8');
const sample = parseRoomPlanExport(sampleRaw);
assert.ok(sample, '샘플 스캔 JSON 파싱');

function makeRecord(overrides = {}) {
  return createScanRecord({
    summary: sample.summary,
    plan: sample.plan,
    scanUrl: 'file:///tmp/Export/a.usdz',
    jsonUrl: 'file:///tmp/Export/a.json',
    createdAt: new Date(2026, 11, 26, 11, 40),
    id: 'scan-a',
    ...overrides,
  });
}

test('키·버전·층수 칩 상수', () => {
  assert.equal(SCAN_STORE_KEY, 'laim:scans:v1');
  assert.equal(SCAN_STORE_VERSION, 1);
  assert.equal(SCAN_MAX_ITEMS, 40);
  assert.deepEqual([...FLOOR_TAGS], ['지하', '1층', '2층', '3층', '옥상', '계단실']);
});

test('formatScanName: 기본 이름 "스캔 12/26 11:40" (두 자리 채움)', () => {
  assert.equal(formatScanName(new Date(2026, 11, 26, 11, 40)), '스캔 12/26 11:40');
  assert.equal(formatScanName(new Date(2026, 0, 5, 9, 7)), '스캔 1/5 09:07');
});

test('formatScanDate: 같은 해는 "12/26 (토) 11:40", 다른 해는 연도 포함', () => {
  const iso = new Date(2026, 11, 26, 11, 40).toISOString();
  assert.equal(formatScanDate(iso, new Date(2026, 11, 26, 12, 0)), '12/26 (토) 11:40');
  assert.equal(formatScanDate(iso, new Date(2027, 1, 1)), '2026.12/26 (토) 11:40');
  assert.equal(formatScanDate('not-a-date'), '');
});

test('makeScanId: 시간 + 무작위 꼬리, rand 를 주면 결정적', () => {
  const d = new Date(2026, 11, 26, 11, 40);
  const id = makeScanId(d, 'abc12');
  assert.equal(id, `scan-${d.getTime().toString(36)}-abc12`);
  assert.match(makeScanId(d), /^scan-[0-9a-z]+-[0-9a-z]{1,5}$/);
});

test('createScanRecord: 기본 이름·층수 선택 안 함·원본 jsonUrl 기록', () => {
  const rec = makeRecord({ id: undefined });
  assert.equal(rec.name, '스캔 12/26 11:40');
  assert.equal(rec.floorTag, '');
  assert.equal(rec.createdAt, new Date(2026, 11, 26, 11, 40).toISOString());
  assert.match(rec.id, /^scan-/);
  assert.equal(rec.scanUrl, 'file:///tmp/Export/a.usdz');
  assert.equal(rec.jsonUrl, 'file:///tmp/Export/a.json');
  assert.equal(rec.sourceJsonUrl, 'file:///tmp/Export/a.json');
  assert.equal(rec.filesPersisted, false);
  assert.equal(rec.rawJson, undefined);
  // 요약·평면도는 그대로 들어 있다
  assert.equal(rec.summary.floorSqm, sample.summary.floorSqm);
  assert.equal(rec.plan.walls.length, 4);
});

test('createScanRecord: 이름 공백 정리·빈 이름은 기본 이름·층수 정리', () => {
  const named = makeRecord({ name: '  잠실 17평 거실  ', floorTag: '2층' });
  assert.equal(named.name, '잠실 17평 거실');
  assert.equal(named.floorTag, '2층');
  const blank = makeRecord({ name: '   ', floorTag: '4층' });
  assert.equal(blank.name, '스캔 12/26 11:40');
  assert.equal(blank.floorTag, '');
  assert.equal(sanitizeFloorTag('옥상'), '옥상');
  assert.equal(sanitizeFloorTag(undefined), '');
  assert.equal(sanitizeFloorTag(null), '');
  assert.equal(sanitizeFloorTag('계단실'), '계단실');
});

test('addScan: 맨 위(최신)에 추가하고 입력 배열을 바꾸지 않는다', () => {
  const a = makeRecord({ id: 'a', jsonUrl: 'file:///a.json', createdAt: new Date(2026, 11, 26, 9, 0) });
  const b = makeRecord({ id: 'b', jsonUrl: 'file:///b.json', createdAt: new Date(2026, 11, 26, 11, 0) });
  const list = [a];
  const res = addScan(list, b);
  assert.equal(res.added, true);
  assert.equal(res.record.id, 'b');
  assert.deepEqual(res.list.map((s) => s.id), ['b', 'a']);
  assert.deepEqual(res.evicted, []);
  assert.equal(list.length, 1, '입력 배열은 그대로');
  // 더 오래된 스캔을 넣으면 뒤로 간다
  const old = makeRecord({ id: 'old', jsonUrl: 'file:///old.json', createdAt: new Date(2026, 11, 25, 8, 0) });
  const res2 = addScan(res.list, old);
  assert.deepEqual(res2.list.map((s) => s.id), ['b', 'a', 'old']);
});

test('addScan: 같은 jsonUrl·원본 jsonUrl·id 는 중복 저장하지 않고 기존 항목을 돌려준다', () => {
  const list = [makeRecord({ id: 'a', jsonUrl: 'file:///persisted/a.json', sourceJsonUrl: 'file:///tmp/a.json' })];

  const dupUrl = makeRecord({ id: 'new-1', jsonUrl: 'file:///tmp/a.json', createdAt: new Date(2026, 11, 26, 12, 0) });
  const r1 = addScan(list, dupUrl);
  assert.equal(r1.added, false);
  assert.equal(r1.record.id, 'a');
  assert.equal(r1.list, list);

  // 복사된(jsonUrl) 주소로 다시 대조해도 같은 스캔
  const dupPersisted = { ...dupUrl, id: 'new-2', jsonUrl: 'file:///persisted/a.json', sourceJsonUrl: null };
  assert.equal(addScan(list, dupPersisted).added, false);

  // 같은 id
  assert.equal(addScan(list, makeRecord({ id: 'a', jsonUrl: 'file:///other.json' })).added, false);

  // jsonUrl 이 둘 다 없는 스캔은 서로 다른 항목으로 저장된다
  const l2 = [makeRecord({ id: 'x', jsonUrl: null })];
  const noUrl = makeRecord({ id: 'y', jsonUrl: null });
  assert.equal(addScan(l2, noUrl).added, true);
  assert.equal(findScanDuplicate(l2, { jsonUrl: null }), null);
});

test('addScan: 최대 건수를 넘으면 오래된 항목이 밀려나고 evicted 로 돌려준다', () => {
  let list = [];
  for (let i = 0; i < 5; i += 1) {
    list = addScan(
      list,
      makeRecord({ id: `s${i}`, jsonUrl: `file:///${i}.json`, createdAt: new Date(2026, 11, 26, 10, i) }),
      3,
    ).list;
  }
  assert.deepEqual(list.map((s) => s.id), ['s4', 's3', 's2']);
  const res = addScan(
    list,
    makeRecord({ id: 's5', jsonUrl: 'file:///5.json', createdAt: new Date(2026, 11, 26, 10, 5) }),
    3,
  );
  assert.deepEqual(res.list.map((s) => s.id), ['s5', 's4', 's3']);
  assert.deepEqual(res.evicted.map((s) => s.id), ['s2']);
});

test('updateScan: 이름·층수 수정, 빈 이름은 기존 이름 유지, 없는 id 는 null', () => {
  const list = [makeRecord({ id: 'a' }), makeRecord({ id: 'b', jsonUrl: 'file:///b.json' })];
  const r = updateScan(list, 'a', { name: ' 잠실 17평 거실 ', floorTag: '2층' });
  assert.equal(r.record.name, '잠실 17평 거실');
  assert.equal(r.record.floorTag, '2층');
  assert.equal(r.list[0].name, '잠실 17평 거실');
  assert.equal(r.list[1].name, list[1].name, '다른 항목은 그대로');
  assert.equal(list[0].name, '스캔 12/26 11:40', '입력 배열은 그대로');

  const cleared = updateScan(r.list, 'a', { name: '   ', floorTag: '' });
  assert.equal(cleared.record.name, '잠실 17평 거실');
  assert.equal(cleared.record.floorTag, '');

  const invalidFloor = updateScan(r.list, 'a', { floorTag: '99층' });
  assert.equal(invalidFloor.record.floorTag, '');

  const missing = updateScan(r.list, 'zzz', { name: 'x' });
  assert.equal(missing.record, null);
  assert.equal(missing.list, r.list);
});

test('removeScan: 삭제한 항목과 남은 목록을 돌려준다', () => {
  const list = [makeRecord({ id: 'a' }), makeRecord({ id: 'b', jsonUrl: 'file:///b.json' })];
  const r = removeScan(list, 'a');
  assert.equal(r.removed.id, 'a');
  assert.deepEqual(r.list.map((s) => s.id), ['b']);
  const missing = removeScan(list, 'zzz');
  assert.equal(missing.removed, null);
  assert.equal(missing.list, list);
});

test('sortScans: createdAt 내림차순', () => {
  const list = [
    makeRecord({ id: 'old', jsonUrl: 'file:///1.json', createdAt: new Date(2026, 11, 25) }),
    makeRecord({ id: 'new', jsonUrl: 'file:///2.json', createdAt: new Date(2026, 11, 26) }),
    makeRecord({ id: 'mid', jsonUrl: 'file:///3.json', createdAt: new Date(2026, 11, 25, 12) }),
  ];
  assert.deepEqual(sortScans(list).map((s) => s.id), ['new', 'mid', 'old']);
  assert.equal(list[0].id, 'old', '입력 배열은 그대로');
});

test('scanSpecLine: "6.2평 · 20.5㎡ · 벽 4면 · 천장 2.45m" / 추정·면적 없음 처리', () => {
  assert.deepEqual(scanSpecPieces(sample.summary), ['6.2평', '20.5㎡', '벽 4면', '천장 2.45m']);
  assert.equal(scanSpecLine(sample.summary), '6.2평 · 20.5㎡ · 벽 4면 · 천장 2.45m');
  const est = { ...sample.summary, floorEstimated: true };
  assert.equal(scanSpecLine(est), '6.2평 · ≈20.5㎡ · 벽 4면 · 천장 2.45m');
  const noFloor = { ...sample.summary, floorSqm: null, avgHeightM: 0 };
  assert.equal(scanSpecLine(noFloor), '벽 4면');
});

test('scanSpecPieces: 벽 높이 편차가 크면(>=0.6m) 천장은 중앙값 — 12면 조각 벽 스캔(평균 3.87m → 중앙값 3.44m)', () => {
  const heights = [4.545, 4.545, 4.545, 4.545, 3.44, 3.44, 3.44, 3.016, 4.545, 3.44, 3.44, 3.44];
  const widths = [2.11, 0.723, 0.576, 0.516, 0.676, 0.485, 0.396, 0.289, 2.072, 1.275, 1.27, 2.072];
  const walls = heights.map((h, i) => ({ id: `벽 ${i + 1}`, widthM: widths[i], heightM: h, areaSqm: widths[i] * h }));
  const avg = walls.reduce((a, w) => a + w.heightM, 0) / 12;
  const sum = {
    floorSqm: 11.219,
    floorEstimated: false,
    wallTotalSqm: walls.reduce((a, w) => a + w.areaSqm, 0),
    openingAreaSqm: 0,
    perimeterM: 12.46,
    avgHeightM: avg,
    medianHeightM: 3.44,
    walls,
    doors: [],
    windows: [],
    openings: [],
    objectCount: 0,
    roomCount: 1,
  };
  assert.deepEqual(scanSpecPieces(sum), ['3.4평', '11.2㎡', '벽 12면', '천장 3.44m']);
  // medianHeightM 이 없는 예전 저장 스캔도 walls 높이로 중앙값을 구한다
  const legacy = { ...sum, medianHeightM: undefined };
  assert.deepEqual(scanSpecPieces(legacy), ['3.4평', '11.2㎡', '벽 12면', '천장 3.44m']);
  // 높이가 고른 스캔은 그대로 평균 = 중앙값
  assert.deepEqual(scanSpecPieces(sample.summary), ['6.2평', '20.5㎡', '벽 4면', '천장 2.45m']);
});

test('scanPhotoSpec: 사진 수 문구는 NBSP 로 묶여 "사진"과 숫자가 다른 줄로 쪼개지지 않는다', () => {
  assert.equal(scanPhotoSpec(undefined), null);
  assert.equal(scanPhotoSpec([]), null);
  assert.equal(scanPhotoSpec([{ kind: 'photo' }]), '사진\u00a01');
  const two = scanPhotoSpec([{ kind: 'photo' }, { kind: 'pano' }]);
  assert.equal(two, '사진\u00a02\u00a0(360°)');
  // '사진' 과 숫자 사이에 일반 공백(줄바꿈 가능)이 없어야 한다
  assert.equal(/사진 /.test(two), false);
  assert.equal(two.replace(/\u00a0/g, '').includes(' '), false);
});

test('serializeScans → deserializeScans: 그대로 복원 (요약·평면도·이름·층수·주소)', () => {
  const list = [
    makeRecord({ id: 'a', name: '잠실 거실', floorTag: '2층', filesPersisted: true }),
    makeRecord({ id: 'b', jsonUrl: 'file:///b.json', createdAt: new Date(2026, 11, 26, 12, 0) }),
  ];
  const raw = serializeScans(list);
  const parsed = JSON.parse(raw);
  assert.equal(parsed.version, SCAN_STORE_VERSION);
  assert.equal(parsed.scans.length, 2);
  const back = deserializeScans(raw);
  assert.deepEqual(back.map((s) => s.id), ['b', 'a'], '최신순');
  const a = back.find((s) => s.id === 'a');
  assert.equal(a.name, '잠실 거실');
  assert.equal(a.floorTag, '2층');
  assert.equal(a.filesPersisted, true);
  assert.equal(a.scanUrl, 'file:///tmp/Export/a.usdz');
  assert.deepEqual(a.summary, sample.summary);
  assert.deepEqual(a.plan, sample.plan);
});

test('deserializeScans: 깨진 값·잘못된 항목은 버리고 나머지는 살린다', () => {
  assert.deepEqual(deserializeScans(null), []);
  assert.deepEqual(deserializeScans(''), []);
  assert.deepEqual(deserializeScans('{not json'), []);
  assert.deepEqual(deserializeScans('{"version":1,"scans":"nope"}'), []);
  const good = makeRecord({ id: 'good' });
  const raw = JSON.stringify({
    version: 1,
    scans: [
      null,
      { id: 'no-plan', createdAt: good.createdAt, summary: sample.summary },
      { id: 'bad-date', createdAt: 'nope', summary: sample.summary, plan: sample.plan },
      { id: 'bad-summary', createdAt: good.createdAt, summary: { foo: 1 }, plan: sample.plan },
      { ...good, floorTag: '9층', name: '   ' },
    ],
  });
  const back = deserializeScans(raw);
  assert.equal(back.length, 1);
  assert.equal(back[0].id, 'good');
  assert.equal(back[0].floorTag, '');
  assert.equal(back[0].name, '스캔 12/26 11:40');
});

test('deserializeScans: 같은 스캔(jsonUrl) 중복은 최신 것만 남기고 최대 건수를 지킨다', () => {
  const older = makeRecord({ id: 'old', jsonUrl: 'file:///same.json', createdAt: new Date(2026, 11, 26, 9, 0) });
  const newer = makeRecord({ id: 'new', jsonUrl: 'file:///same.json', createdAt: new Date(2026, 11, 26, 11, 0) });
  const back = deserializeScans(JSON.stringify([older, newer]));
  assert.equal(back.length, 1);
  assert.equal(back[0].id, 'new');

  const many = Array.from({ length: 6 }, (_, i) =>
    makeRecord({ id: `m${i}`, jsonUrl: `file:///${i}.json`, createdAt: new Date(2026, 11, 26, 10, i) }),
  );
  assert.equal(deserializeScans(JSON.stringify(many), 3).length, 3);
  assert.equal(deserializeScans(JSON.stringify(many), 3)[0].id, 'm5');
  // 배열만 있는 예전 형태도 읽는다
  assert.equal(deserializeScans(JSON.stringify([makeRecord({ id: 'legacy' })])).length, 1);
});

test('스캔 내보내기 방식: 기본 parametric(도면), model 은 실제 질감 · 설정 저장/복원', () => {
  assert.equal(SCAN_SETTINGS_KEY, 'laim:scans:settings:v1');
  assert.equal(sanitizeExportMode(undefined), 'parametric');
  assert.equal(sanitizeExportMode('model'), 'model');
  assert.equal(sanitizeExportMode('MESH'), 'parametric');
  assert.equal(exportModeLabel('parametric'), '도면');
  assert.equal(exportModeLabel('model'), '실제 질감');
  assert.equal(exportModeLabel(undefined), '도면');

  assert.equal(makeRecord().mode, 'parametric');
  assert.equal(makeRecord({ mode: 'model' }).mode, 'model');
  assert.equal(makeRecord({ mode: 'bogus' }).mode, 'parametric');

  assert.equal(deserializeScanSettings(null).exportMode, 'parametric');
  assert.equal(deserializeScanSettings('{oops').exportMode, 'parametric');
  assert.equal(deserializeScanSettings('{"exportMode":"model"}').exportMode, 'model');
  assert.equal(deserializeScanSettings(serializeScanSettings({ exportMode: 'model' })).exportMode, 'model');
  assert.equal(deserializeScanSettings(serializeScanSettings({ exportMode: 'parametric' })).exportMode, 'parametric');
});

test('모드·사진은 저장/복원(직렬화)에서도 유지되고, 모르는 값은 안전하게 정리된다', () => {
  const rec = makeRecord({
    id: 'with-photos',
    mode: 'model',
    photos: [
      { id: 'p1', uri: 'file:///doc/laim-scans/s-photo-p1.jpg', kind: 'photo', addedAt: '2026-12-26T02:40:00.000Z', width: 1200, height: 900 },
      { id: 'p2', uri: 'file:///doc/laim-scans/s-pano-p2.jpg', kind: 'pano', addedAt: '2026-12-26T02:41:00.000Z' },
    ],
  });
  assert.equal(rec.mode, 'model');
  assert.equal(rec.photos.length, 2);
  const back = deserializeScans(serializeScans([rec]));
  assert.equal(back.length, 1);
  assert.equal(back[0].mode, 'model');
  assert.deepEqual(back[0].photos, rec.photos);

  // 예전 항목(모드·사진 없음)은 parametric + 사진 없음
  const legacy = deserializeScans(
    JSON.stringify({ version: 1, scans: [{ ...makeRecord({ id: 'legacy' }) }] }),
  );
  assert.equal(legacy[0].mode, 'parametric');
  assert.equal(legacy[0].photos, undefined);

  // 깨진 사진 항목은 버리고, 모르는 kind 는 photo 로
  const raw = JSON.stringify({
    version: 1,
    scans: [
      {
        ...makeRecord({ id: 'dirty' }),
        mode: 'nope',
        photos: [
          null,
          { id: '', uri: 'file:///x.jpg', kind: 'pano' },
          { id: 'ok', uri: '', kind: 'pano' },
          { id: 'good', uri: 'file:///good.jpg', kind: 'round' },
          { id: 'good', uri: 'file:///dup.jpg', kind: 'pano' },
        ],
      },
    ],
  });
  const cleaned = deserializeScans(raw);
  assert.equal(cleaned[0].mode, 'parametric');
  assert.equal(cleaned[0].photos.length, 1);
  assert.equal(cleaned[0].photos[0].id, 'good');
  assert.equal(cleaned[0].photos[0].kind, 'photo');
  assert.equal(cleaned[0].photos[0].addedAt, cleaned[0].createdAt);
  assert.equal(sanitizePhotoKind('pano'), 'pano');
  assert.equal(sanitizePhotoKind('photo'), 'photo');
});

test('addScanPhoto / removeScanPhoto: 사진 추가·중복 방지·최대 장수·삭제', () => {
  const base = [makeRecord({ id: 'a' }), makeRecord({ id: 'b', jsonUrl: 'file:///b.json' })];
  const pano = { id: 'pano-1', uri: 'file:///doc/laim-scans/a-pano-1.jpg', kind: 'pano', addedAt: '2026-12-26T02:50:00.000Z' };
  const r1 = addScanPhoto(base, 'a', pano);
  assert.equal(r1.added, true);
  assert.equal(r1.record.photos.length, 1);
  assert.equal(r1.list[0].photos.length, 1);
  assert.equal(r1.list[1].photos, undefined, '다른 스캔은 그대로');
  assert.equal(base[0].photos, undefined, '입력 배열은 그대로');

  // 같은 id·uri 는 중복 저장하지 않는다
  assert.equal(addScanPhoto(r1.list, 'a', pano).added, false);
  assert.equal(addScanPhoto(r1.list, 'a', { ...pano, id: 'pano-2' }).added, false);
  assert.equal(addScanPhoto(r1.list, 'zzz', pano).record, null);

  // 최대 장수
  let list = r1.list;
  for (let i = 0; i < 3; i += 1) {
    list = addScanPhoto(list, 'a', { id: `ph-${i}`, uri: `file:///ph-${i}.jpg`, kind: 'photo', addedAt: pano.addedAt }, 2).list;
  }
  assert.equal(list[0].photos.length, 2);
  assert.deepEqual(list[0].photos.map((p) => p.id), ['pano-1', 'ph-0']);
  assert.equal(SCAN_MAX_PHOTOS, 12);

  const removed = removeScanPhoto(list, 'a', 'ph-0');
  assert.equal(removed.removed.id, 'ph-0');
  assert.equal(removed.record.photos.length, 1);
  assert.equal(removed.record.photos[0].id, 'pano-1');
  assert.equal(removeScanPhoto(list, 'a', 'nope').removed, null);
  assert.equal(removeScanPhoto(list, 'zzz', 'ph-0').removed, null);
});

test('makePhotoId: 시간+무작위 꼬리', () => {
  const d = new Date(2026, 11, 26, 11, 40);
  assert.equal(makePhotoId(d, 'x1y2z'), `photo-${d.getTime().toString(36)}-x1y2z`);
  assert.match(makePhotoId(), /^photo-[0-9a-z]+-[0-9a-z]{1,5}$/);
});

/* ── 원격 공유 링크(빌드 25 — 「링크 공유」) ── */

test('sanitizeScanShareLink: 32자리 hex 토큰·url 보정·잘못된 값은 null', () => {
  const token = '0123456789abcdef0123456789abcdef';
  const ok = sanitizeScanShareLink({ token, url: `https://laim.co.kr/s/${token}`, createdAt: '2026-12-30T03:00:00.000Z', bytes: 12345 });
  assert.deepEqual(ok, { token, url: `https://laim.co.kr/s/${token}`, createdAt: '2026-12-30T03:00:00.000Z', bytes: 12345 });
  // url 이 이상하면 토큰으로 다시 만든다
  assert.equal(sanitizeScanShareLink({ token, url: 'https://evil.example/s/x', createdAt: '2026-12-30T03:00:00.000Z', bytes: 1 }).url, `https://laim.co.kr/s/${token}`);
  // 잘못된 토큰·날짜·객체 아님
  assert.equal(sanitizeScanShareLink({ token: 'zz', url: '', createdAt: '2026-12-30T03:00:00.000Z', bytes: 1 }), null);
  assert.equal(sanitizeScanShareLink({ token, url: '', createdAt: 'nope', bytes: 1 }), null);
  assert.equal(sanitizeScanShareLink(null), null);
  assert.equal(sanitizeScanShareLink('x'), null);
});

test('setScanShare: 링크 붙이기·바꾸기·끊기(null) — 다른 스캔은 그대로', () => {
  const token = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const link = { token, url: `https://laim.co.kr/s/${token}`, createdAt: '2026-12-30T03:10:00.000Z', bytes: 2048 };
  const base = [makeRecord({ id: 'a' }), makeRecord({ id: 'b', jsonUrl: 'file:///b.json' })];
  const r1 = setScanShare(base, 'a', link);
  assert.equal(r1.record.share.url, link.url);
  assert.equal(r1.list[0].share.token, token);
  assert.equal(r1.list[1].share, undefined);
  assert.equal(base[0].share, undefined, '입력 배열은 그대로');
  assert.equal(setScanShare(base, 'zzz', link).record, null);

  const r2 = setScanShare(r1.list, 'a', null);
  assert.equal(r2.record.share, undefined);
  assert.equal('share' in r2.list[0], false);
});

test('serializeScans/deserializeScans: 공유 링크가 저장·복원되고 깨진 share 는 버린다', () => {
  const token = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  const link = { token, url: `https://laim.co.kr/s/${token}`, createdAt: '2026-12-30T03:20:00.000Z', bytes: 4096 };
  const list = setScanShare([makeRecord({ id: 'a' })], 'a', link).list;
  const restored = deserializeScans(serializeScans(list));
  assert.equal(restored.length, 1);
  assert.deepEqual(restored[0].share, link);

  // 깨진 share 는 무시하고 스캔은 살려 둔다
  const broken = JSON.parse(serializeScans(list));
  broken.scans[0].share = { token: 'nope', url: 'https://evil.example', createdAt: 'x' };
  const restored2 = deserializeScans(JSON.stringify(broken));
  assert.equal(restored2.length, 1);
  assert.equal(restored2[0].share, undefined);
});
