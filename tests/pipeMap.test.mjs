// 실행: node --experimental-strip-types --test tests/pipeMap.test.mjs   (Node 22.11)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PIPE_KINDS,
  PIPE_LINE_MAX_POINTS,
  PIPE_MAP_MAX_RECORDS,
  PIPE_MAP_STORE_KEY,
  appendPoint,
  cleanLines,
  createPipeMap,
  defaultPipeMapTitle,
  isPipeKind,
  makeLine,
  normalizePoint,
  parsePipeMaps,
  pipeKindCounts,
  pipeKindInfo,
  pipeMapSummary,
  removeLine,
  removePipeMapRecord,
  replaceLine,
  serializePipeMaps,
  setLineMemo,
  undoPoint,
  upsertPipeMap,
} from '../src/domain/pipeMap.ts';

test('종류 5가지 — 급수·배수·전선·통신·가스, 모르는 값은 급수로', () => {
  assert.deepEqual(
    PIPE_KINDS.map((k) => k.id),
    ['water', 'drain', 'elec', 'comm', 'gas'],
  );
  assert.equal(isPipeKind('elec'), true);
  assert.equal(isPipeKind('teleport'), false);
  assert.equal(pipeKindInfo('elec').label, '전선');
  assert.equal(pipeKindInfo('???').id, 'water');
});

test('점 정규화 — 0~1 로 자르고 소수 넷째 자리, 이상한 값은 0', () => {
  assert.deepEqual(normalizePoint({ x: 0.5, y: 0.25 }), { x: 0.5, y: 0.25 });
  assert.deepEqual(normalizePoint({ x: -2, y: 3 }), { x: 0, y: 1 });
  assert.deepEqual(normalizePoint({ x: Number.NaN, y: 0.333333 }), { x: 0, y: 0.3333 });
});

test('선 긋기 — 점 추가·같은 자리 무시·최대 점 수·되돌리기', () => {
  let line = makeLine('water', 'ln-1');
  assert.equal(line.points.length, 0);
  line = appendPoint(line, { x: 0.1, y: 0.2 });
  line = appendPoint(line, { x: 0.1, y: 0.2 }); // 같은 자리 — 무시
  assert.equal(line.points.length, 1);
  line = appendPoint(line, { x: 0.4, y: 0.5 });
  assert.equal(line.points.length, 2);
  line = undoPoint(line);
  assert.equal(line.points.length, 1);
  assert.deepEqual(undoPoint(makeLine('water')).points, []);

  let many = makeLine('elec');
  for (let i = 0; i < PIPE_LINE_MAX_POINTS + 20; i++) many = appendPoint(many, { x: (i % 10) / 10, y: (i % 7) / 7 });
  assert.ok(many.points.length <= PIPE_LINE_MAX_POINTS);
});

test('지도 만들기 — 기본 제목 "벽 지도 M/D HH:MM", 메모는 200자로 자른다', () => {
  const now = new Date(2026, 11, 31, 9, 5, 0).getTime();
  const map = createPipeMap({ now, photoUri: 'data:image/jpeg;base64,AAA', photoWidth: 1000, photoHeight: 750 });
  assert.equal(map.title, '벽 지도 12/31 09:05');
  assert.equal(defaultPipeMapTitle(now), '벽 지도 12/31 09:05');
  assert.equal(map.lines.length, 0);
  assert.equal(map.note, '');
  const long = setLineMemo(makeLine('water', 'a'), '가'.repeat(300));
  assert.equal(long.memo.length, 200);
});

test('선 바꾸기·지우기 — replaceLine 은 없으면 더하고 있으면 바꾼다', () => {
  const map = createPipeMap({ now: 1000, photoUri: 'data:x' });
  const l1 = appendPoint(makeLine('water', 'l1'), { x: 0.1, y: 0.1 });
  let next = replaceLine(map, l1);
  assert.equal(next.lines.length, 1);
  next = replaceLine(next, appendPoint(l1, { x: 0.2, y: 0.2 }));
  assert.equal(next.lines.length, 1);
  assert.equal(next.lines[0].points.length, 2);
  next = removeLine(next, 'l1');
  assert.equal(next.lines.length, 0);
});

test('점 없는 선은 저장에서 빼고, 종류별 개수를 센다', () => {
  const lines = [
    appendPoint(makeLine('water', 'a'), { x: 0.1, y: 0.1 }),
    makeLine('elec', 'b'), // 점 없음 — 빠짐
    appendPoint(makeLine('elec', 'c'), { x: 0.2, y: 0.2 }),
    appendPoint(makeLine('elec', 'd'), { x: 0.3, y: 0.3 }),
  ];
  const clean = cleanLines(lines);
  assert.equal(clean.length, 3);
  assert.deepEqual(pipeKindCounts(clean), { water: 1, drain: 0, elec: 2, comm: 0, gas: 0 });
});

test('요약 글 — 제목·메모·종류별 개수·경로 목록·주의 문구', () => {
  let map = createPipeMap({ now: new Date(2026, 11, 31, 9, 30).getTime(), photoUri: 'data:x', title: '잠실 17평 거실 벽' });
  map = { ...map, note: '덮기 전 촬영' };
  map = replaceLine(map, setLineMemo(appendPoint(appendPoint(makeLine('water', 'a'), { x: 0.1, y: 0.1 }), { x: 0.2, y: 0.1 }), '싱크대 급수'));
  map = replaceLine(map, appendPoint(makeLine('elec', 'b'), { x: 0.5, y: 0.5 }));
  const text = pipeMapSummary(map);
  assert.ok(text.includes('[라임 배관·전선 지도] 잠실 17평 거실 벽'));
  assert.ok(text.includes('벽 메모: 덮기 전 촬영'));
  assert.ok(text.includes('경로 2개 (급수 1 · 전선 1)'));
  assert.ok(text.includes('1. [급수] 점 2개 — 싱크대 급수'));
  assert.ok(text.includes('2. [전선] 점 1개'));
  assert.ok(text.includes('탐지기'));
  assert.ok(pipeMapSummary(createPipeMap({ now: 1, photoUri: 'data:x' })).includes('그은 경로 없음'));
});

test('저장 문자열 — 왕복, 깨진 항목 버림, 최신순, 최대 개수', () => {
  assert.equal(PIPE_MAP_STORE_KEY, 'laim:pipe-maps:v1');
  assert.deepEqual(parsePipeMaps(null), []);
  assert.deepEqual(parsePipeMaps('not json'), []);
  assert.deepEqual(parsePipeMaps('{}'), []);

  const list = [];
  for (let i = 0; i < PIPE_MAP_MAX_RECORDS + 5; i++) {
    const m = createPipeMap({ now: 1000 + i, photoUri: 'data:x', id: `m${i}` });
    list.push({ ...m, lines: cleanLines([appendPoint(makeLine('water', `l${i}`), { x: 0.1, y: 0.1 })]) });
  }
  const raw = serializePipeMaps(list);
  const back = parsePipeMaps(raw);
  assert.equal(back.length, PIPE_MAP_MAX_RECORDS);
  assert.equal(back[0].id, `m${PIPE_MAP_MAX_RECORDS + 4}`); // 가장 최신이 맨 앞

  // 깨진 항목·잘못된 점은 버린다
  const mixed = JSON.stringify([
    { id: 'ok', createdAt: 5, photoUri: 'data:x', photoWidth: 800, photoHeight: 600, lines: [{ id: 'ln', kind: 'nope', points: [{ x: 0.2, y: 0.3 }, { x: 'x', y: 0 }] }], note: 7 },
    { id: 'nophoto', createdAt: 6, photoUri: '' },
    { createdAt: 7, photoUri: 'data:x' },
    'garbage',
  ]);
  const parsed = parsePipeMaps(mixed);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].id, 'ok');
  assert.equal(parsed[0].lines.length, 1);
  assert.equal(parsed[0].lines[0].kind, 'water');
  assert.equal(parsed[0].lines[0].points.length, 1);
  assert.equal(parsed[0].note, '');
});

test('목록 더하기·빼기 — 같은 id 는 교체, 최신순 유지', () => {
  let list = [];
  const a = createPipeMap({ now: 100, photoUri: 'data:a', id: 'a' });
  const b = createPipeMap({ now: 200, photoUri: 'data:b', id: 'b' });
  list = upsertPipeMap(list, a);
  list = upsertPipeMap(list, b);
  assert.deepEqual(list.map((m) => m.id), ['b', 'a']);
  list = upsertPipeMap(list, { ...a, title: '바뀐 제목' });
  assert.equal(list.length, 2);
  assert.equal(list.find((m) => m.id === 'a').title, '바뀐 제목');
  list = removePipeMapRecord(list, 'b');
  assert.deepEqual(list.map((m) => m.id), ['a']);
});
