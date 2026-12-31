// 실행: node --experimental-strip-types --test tests/materialCounter.test.mjs   (Node 22.11)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COUNTER_ITEMS_MAX,
  COUNTER_MAX_RECORDS,
  COUNTER_STORE_KEY,
  addCounterItem,
  addCounterMark,
  addManualMark,
  clearItemMarks,
  counterItemCounts,
  counterSummary,
  counterTotal,
  createCounterRecord,
  defaultCounterTitle,
  manualCounts,
  parseCounterRecords,
  placedMarkNumbers,
  removeCounterItem,
  removeCounterRecord,
  removeLastMark,
  renameCounterItem,
  serializeCounterRecords,
  upsertCounterRecord,
} from '../src/domain/materialCounter.ts';

test('기록 만들기 — 기본 제목 "자재 세기 M/D HH:MM", 사진 없이도 시작', () => {
  const now = new Date(2026, 11, 31, 9, 30).getTime();
  const rec = createCounterRecord({ now, id: 'c1' });
  assert.equal(rec.title, '자재 세기 12/31 09:30');
  assert.equal(defaultCounterTitle(now), '자재 세기 12/31 09:30');
  assert.equal(rec.photoUri, null);
  assert.equal(rec.items.length, 0);
  assert.equal(rec.marks.length, 0);
});

test('품목 추가·이름 수정·삭제 — 이름 비면 "품목 N", 최대 20개, 삭제하면 점도 지워진다', () => {
  let rec = createCounterRecord({ now: 1, id: 'c' });
  rec = addCounterItem(rec, '600x600 타일');
  rec = addCounterItem(rec, '  ');
  assert.equal(rec.items.length, 2);
  assert.equal(rec.items[0].name, '600x600 타일');
  assert.equal(rec.items[1].name, '품목 2');
  assert.notEqual(rec.items[0].color, rec.items[1].color);

  const firstId = rec.items[0].id;
  rec = renameCounterItem(rec, firstId, '  바닥 타일  ');
  assert.equal(rec.items[0].name, '바닥 타일');
  rec = renameCounterItem(rec, firstId, '   ');
  assert.equal(rec.items[0].name, '바닥 타일');

  rec = addCounterMark(rec, firstId, { x: 0.2, y: 0.3 });
  rec = addManualMark(rec, firstId);
  assert.equal(counterTotal(rec), 2);
  rec = removeCounterItem(rec, firstId);
  assert.equal(rec.items.length, 1);
  assert.equal(rec.marks.length, 0);

  let many = createCounterRecord({ now: 2, id: 'm' });
  for (let i = 0; i < COUNTER_ITEMS_MAX + 5; i++) many = addCounterItem(many, `품목${i}`);
  assert.equal(many.items.length, COUNTER_ITEMS_MAX);
});

test('점 찍기·손으로 더하기·되돌리기 — 좌표 0~1, 품목별로 따로 센다', () => {
  let rec = createCounterRecord({ now: 10, id: 'c' });
  rec = addCounterItem(rec, '타일');
  rec = addCounterItem(rec, '줄눈');
  const [tile, grout] = rec.items.map((i) => i.id);

  rec = addCounterMark(rec, tile, { x: 0.1, y: 0.2 });
  rec = addCounterMark(rec, tile, { x: 1.4, y: -0.5 });
  rec = addCounterMark(rec, grout, { x: 0.5, y: 0.5 });
  rec = addManualMark(rec, tile);
  assert.deepEqual(counterItemCounts(rec), { [tile]: 3, [grout]: 1 });
  assert.deepEqual(manualCounts(rec), { [tile]: 1, [grout]: 0 });
  assert.equal(counterTotal(rec), 4);
  const placed = rec.marks.filter((m) => m.itemId === tile && m.x !== null);
  assert.equal(placed[1].x, 1); // 1.4 → 1
  assert.equal(placed[1].y, 0); // -0.5 → 0
  assert.equal(rec.marks.find((m) => m.x === null).y, null);

  // 사진에 찍힌 점 번호는 품목마다 1,2… (손으로 더한 점은 번호 없음)
  const nums = placedMarkNumbers(rec);
  const tilePlaced = rec.marks.filter((m) => m.itemId === tile && m.x !== null);
  assert.equal(nums[tilePlaced[0].id], 1);
  assert.equal(nums[tilePlaced[1].id], 2);
  assert.equal(Object.keys(nums).length, 3);

  // - 는 그 품목의 마지막 점(손으로 더한 점)부터 지운다
  rec = removeLastMark(rec, tile);
  assert.deepEqual(counterItemCounts(rec), { [tile]: 2, [grout]: 1 });
  rec = clearItemMarks(rec, tile);
  assert.deepEqual(counterItemCounts(rec), { [tile]: 0, [grout]: 1 });
  assert.equal(counterTotal(rec), 1);

  // 없는 품목·없는 점은 그대로
  const before = rec;
  assert.equal(addCounterMark(rec, 'nope', { x: 0.1, y: 0.1 }), before);
  assert.equal(removeLastMark(rec, 'nope'), before);
});

test('요약 글 — 제목·총개수·품목별 개수·손으로 더한 점 표시·메모·주의', () => {
  let rec = createCounterRecord({ now: new Date(2026, 11, 31, 9, 30).getTime(), id: 'c', title: '잠실 17평 타일' });
  rec = addCounterItem(rec, '600x600 타일');
  rec = addCounterItem(rec, '줄눈 시멘트');
  const [tile, grout] = rec.items.map((i) => i.id);
  rec = addCounterMark(rec, tile, { x: 0.1, y: 0.1 });
  rec = addCounterMark(rec, tile, { x: 0.2, y: 0.2 });
  rec = addManualMark(rec, tile);
  rec = addCounterMark(rec, grout, { x: 0.5, y: 0.5 });
  rec = { ...rec, note: '욕실 바닥' };
  const text = counterSummary(rec);
  assert.ok(text.includes('[라임 자재 개수 카운터] 잠실 17평 타일'));
  assert.ok(text.includes('총 4개 · 품목 2가지'));
  assert.ok(text.includes('1. 600x600 타일 — 3개'));
  assert.ok(text.includes('(사진에 찍은 2 + 손으로 1)'));
  assert.ok(text.includes('2. 줄눈 시멘트 — 1개'));
  assert.ok(text.includes('메모: 욕실 바닥'));
  assert.ok(text.includes('직접 누른'));
});

test('저장 문자열 — 왕복·깨진 점/품목 버림·최신순·최대 개수', () => {
  assert.equal(COUNTER_STORE_KEY, 'laim:material-counters:v1');
  assert.deepEqual(parseCounterRecords(null), []);
  assert.deepEqual(parseCounterRecords('{'), []);
  assert.deepEqual(parseCounterRecords('{}'), []);

  let rec = createCounterRecord({ now: 100, id: 'ok' });
  rec = addCounterItem(rec, '타일');
  const tile = rec.items[0].id;
  rec = addCounterMark(rec, tile, { x: 0.3, y: 0.4 });
  const back = parseCounterRecords(serializeCounterRecords([rec]));
  assert.equal(back.length, 1);
  assert.equal(back[0].items[0].name, '타일');
  assert.equal(back[0].marks.length, 1);
  assert.equal(back[0].marks[0].x, 0.3);

  const mixed = JSON.stringify([
    {
      id: 'mix',
      createdAt: 5,
      items: [{ id: 'a', name: '타일' }, { id: 'a2', name: '' }, 'bad'],
      marks: [
        { id: 'm1', itemId: 'a', x: 0.1, y: 0.2 },
        { id: 'm2', itemId: 'ghost', x: 0.1, y: 0.2 },
        { id: 'm3', itemId: 'a', x: null, y: null },
        'bad',
      ],
    },
    { id: 'noDate' },
    'garbage',
  ]);
  const parsed = parseCounterRecords(mixed);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].items.length, 2);
  assert.equal(parsed[0].marks.length, 2);
  assert.equal(parsed[0].marks[1].x, null);

  const list = [];
  for (let i = 0; i < COUNTER_MAX_RECORDS + 3; i++) list.push(createCounterRecord({ now: 1000 + i, id: `c${i}` }));
  const capped = parseCounterRecords(serializeCounterRecords(list));
  assert.equal(capped.length, COUNTER_MAX_RECORDS);
  assert.equal(capped[0].id, `c${COUNTER_MAX_RECORDS + 2}`);

  let up = upsertCounterRecord([], rec);
  up = upsertCounterRecord(up, { ...rec, title: '바뀜' });
  assert.equal(up.length, 1);
  assert.equal(up[0].title, '바뀜');
  assert.equal(removeCounterRecord(up, rec.id).length, 0);
});
