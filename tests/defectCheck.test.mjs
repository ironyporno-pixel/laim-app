// 실행: node --experimental-strip-types --test tests/defectCheck.test.mjs   (Node 22.11)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFECT_MAX_INSPECTIONS,
  DEFECT_PROCESSES,
  DEFECT_STORE_KEY,
  addDefect,
  createDefectInspection,
  defaultDefectTitle,
  defectCounts,
  defectSummary,
  groupByProcess,
  nextDefectNo,
  parseDefectInspections,
  removeDefect,
  removeDefectInspection,
  serializeDefectInspections,
  toggleDefectFixed,
  updateDefect,
  upsertDefectInspection,
} from '../src/domain/defectCheck.ts';

function sample() {
  let insp = createDefectInspection({ now: new Date(2026, 11, 31, 9, 30).getTime(), siteName: '잠실 17평', id: 'df-1' });
  insp = addDefect(insp, { process: '목공', location: '거실 왼쪽 벽', description: '걸레받이 들뜸', photoUri: 'data:img', now: 10, id: 'a' });
  insp = addDefect(insp, { process: '타일', location: '욕실 바닥', description: '줄눈 빠짐', now: 11, id: 'b' });
  insp = addDefect(insp, { process: '목공', location: '', description: '문틀 흠집', now: 12, id: 'c' });
  return insp;
}

test('공정 목록 — 라임 공정 21종 + 기타, 모르는 공정은 기타', () => {
  assert.equal(DEFECT_PROCESSES.length, 22);
  assert.ok(DEFECT_PROCESSES.includes('목공'));
  assert.ok(DEFECT_PROCESSES.includes('기타'));
  let insp = createDefectInspection({ now: 1, id: 'x' });
  insp = addDefect(insp, { process: '우주공사', description: '이상한 공정', id: 'i' });
  assert.equal(insp.items[0].process, '기타');
});

test('하자 추가 — 번호 1·2·3, 빈 내용은 무시, 글자 수 자른다', () => {
  let insp = createDefectInspection({ now: 100, id: 'd' });
  assert.equal(defaultDefectTitle(100).startsWith('하자 검수 '), true);
  insp = addDefect(insp, { description: '   ' });
  assert.equal(insp.items.length, 0);
  insp = addDefect(insp, { process: '전기', description: '콘센트 비뚤어짐', location: '주방', id: 'a' });
  insp = addDefect(insp, { process: '전기', description: '스위치 흔들림', id: 'b' });
  assert.deepEqual(insp.items.map((i) => i.no), [1, 2]);
  assert.equal(nextDefectNo(insp.items), 3);
  assert.equal(insp.items[0].fixed, false);
  const long = addDefect(insp, { description: '가'.repeat(400), location: '나'.repeat(120) });
  assert.equal(long.items[2].description.length, 200);
  assert.equal(long.items[2].location.length, 60);
});

test('조치 완료 토글·수정·삭제(번호 다시 매김)', () => {
  let insp = sample();
  assert.deepEqual(defectCounts(insp.items), { total: 3, fixed: 0, open: 3 });
  insp = toggleDefectFixed(insp, 'b');
  assert.equal(insp.items.find((i) => i.id === 'b').fixed, true);
  assert.deepEqual(defectCounts(insp.items), { total: 3, fixed: 1, open: 2 });
  insp = toggleDefectFixed(insp, 'b');
  assert.equal(insp.items.find((i) => i.id === 'b').fixed, false);

  insp = updateDefect(insp, 'a', { description: '걸레받이 들뜸 — 재시공', process: '도배', location: '거실' });
  assert.equal(insp.items.find((i) => i.id === 'a').process, '도배');
  assert.equal(insp.items.find((i) => i.id === 'a').description, '걸레받이 들뜸 — 재시공');

  insp = removeDefect(insp, 'b');
  assert.equal(insp.items.length, 2);
  assert.deepEqual(insp.items.map((i) => i.no), [1, 2]);
});

test('공정별 묶기 — 공사 순서대로(목공 → 타일), 목록 밖 공정은 뒤', () => {
  const insp = sample();
  const groups = groupByProcess(insp.items);
  assert.deepEqual(groups.map((g) => g.process), ['목공', '타일']);
  assert.deepEqual(groups[0].items.map((i) => i.no), [1, 3]);
  assert.deepEqual(groups[1].items.map((i) => i.no), [2]);

  const withElse = addDefect(insp, { process: '기타', description: '기타 하자' });
  assert.deepEqual(groupByProcess(withElse.items).map((g) => g.process), ['목공', '타일', '기타']);
});

test('하자표 요약 글 — 제목·현장·일시·건수·공정별 번호/위치/내용/조치', () => {
  let insp = sample();
  insp = toggleDefectFixed(insp, 'b');
  const text = defectSummary(insp);
  assert.ok(text.includes('[라임 하자 검수표] 하자 검수 12/31 09:30'));
  assert.ok(text.includes('현장: 잠실 17평'));
  assert.ok(text.includes('일시: 2026-12-31 09:30'));
  assert.ok(text.includes('총 3건 · 조치 완료 1 · 남음 2'));
  const woodAt = text.indexOf('■ 목공');
  const tileAt = text.indexOf('■ 타일');
  assert.ok(woodAt >= 0 && tileAt > woodAt);
  assert.ok(text.includes('1. 거실 왼쪽 벽 — 걸레받이 들뜸 [남음]'));
  assert.ok(text.includes('2. 욕실 바닥 — 줄눈 빠짐 [조치 완료]'));
  assert.ok(text.includes('3. 문틀 흠집 [남음]'));
  assert.ok(defectSummary(createDefectInspection({ now: 0 })).includes('하자 없음'));
});

test('저장 문자열 — 왕복·깨진 항목 버림·번호 정리·최신순·최대 개수', () => {
  assert.equal(DEFECT_STORE_KEY, 'laim:defect-inspections:v1');
  assert.deepEqual(parseDefectInspections(null), []);
  assert.deepEqual(parseDefectInspections('['), []);
  const insp = sample();
  const back = parseDefectInspections(serializeDefectInspections([insp]));
  assert.equal(back.length, 1);
  assert.deepEqual(back[0].items.map((i) => i.no), [1, 2, 3]);
  assert.equal(back[0].items[0].photoUri, 'data:img');
  assert.equal(back[0].siteName, '잠실 17평');

  const mixed = JSON.stringify([
    { id: 'ok', createdAt: 5, items: [{ id: 'i1', no: 7, description: '번호 정리', process: '타일' }, { id: 'i2', description: '' }, 'bad'] },
    { id: 'noDate', items: [] },
    { createdAt: 2, items: [] },
  ]);
  const parsed = parseDefectInspections(mixed);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].items.length, 1);
  assert.equal(parsed[0].items[0].no, 1);
  assert.equal(parsed[0].items[0].process, '타일');

  let list = [];
  for (let i = 0; i < DEFECT_MAX_INSPECTIONS + 4; i++) {
    list.push(createDefectInspection({ now: 1000 + i, id: `d${i}` }));
  }
  const capped = parseDefectInspections(serializeDefectInspections(list));
  assert.equal(capped.length, DEFECT_MAX_INSPECTIONS);
  assert.equal(capped[0].id, `d${DEFECT_MAX_INSPECTIONS + 3}`);

  let up = upsertDefectInspection([], insp);
  up = upsertDefectInspection(up, { ...insp, title: '바뀜' });
  assert.equal(up.length, 1);
  assert.equal(up[0].title, '바뀜');
  assert.equal(removeDefectInspection(up, insp.id).length, 0);
});
