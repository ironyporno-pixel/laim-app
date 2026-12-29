// 실행: node --test tests/calcMaterials.test.mjs   (Node 23+ 는 TypeScript 를 바로 읽는다)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CALC_MATERIALS_STORAGE_KEY,
  DEFAULT_CALC_MATERIALS,
  MATERIAL_TARGETS,
  MATERIAL_UNITS,
  cloneDefaultMaterials,
  computeMaterial,
  computeMaterialRows,
  coverageSqmOf,
  createCustomMaterialId,
  deleteMaterial,
  describeSpec,
  describeTarget,
  formatSqm,
  materialNote,
  parseMaterials,
  sanitizeMaterial,
  serializeMaterials,
  setMaterialEnabled,
  targetAreaSqm,
  toggleMaterial,
  upsertMaterial,
} from '../src/domain/calcMaterials.ts';

/** 기본 입력(가로 4.5m × 세로 3.6m × 천장고 2.35m)에서 나오는 면적 */
const AREAS = {
  floorSqm: 4.5 * 3.6, // 16.2
  wallSqm: 2 * (4.5 + 3.6) * 2.35, // 38.07
};

function byId(list, id) {
  const found = list.find((m) => m.id === id);
  assert.ok(found, `품목 ${id} 가 있어야 한다`);
  return found;
}

test('기본 품목 — 8가지, 모두 켜짐·기본 품목, id 중복 없음', () => {
  assert.equal(DEFAULT_CALC_MATERIALS.length, 8);
  const ids = new Set(DEFAULT_CALC_MATERIALS.map((m) => m.id));
  assert.equal(ids.size, 8);
  for (const m of DEFAULT_CALC_MATERIALS) {
    assert.equal(m.enabled, true, m.id);
    assert.equal(m.builtin, true, m.id);
    assert.ok(m.name.length > 0, m.id);
    assert.ok(MATERIAL_UNITS.includes(m.unit), m.id);
    assert.ok(MATERIAL_TARGETS.some((t) => t.id === m.target), m.id);
    assert.ok(coverageSqmOf(m.spec) > 0, m.id);
  }
  // 현장 단골 실리콘·몰탈·퍼티가 기본에 들어 있다
  const names = DEFAULT_CALC_MATERIALS.map((m) => m.name).join(' ');
  for (const word of ['도배지', '타일', '강마루', '페인트', '석고보드', '실리콘', '몰탈', '퍼티']) {
    assert.ok(names.includes(word), word);
  }
});

test('기본 품목의 기본 규격과 규격 요약 문구', () => {
  const d = DEFAULT_CALC_MATERIALS;
  assert.equal(materialNote(byId(d, 'default-wallpaper')), '1롤 ≈ 15㎡ · 벽+천장');
  assert.equal(materialNote(byId(d, 'default-tile')), '600×600 · 1박스 4장 · 1.44㎡ · 바닥');
  assert.equal(materialNote(byId(d, 'default-flooring')), '1박스 ≈ 3.2㎡ · 바닥');
  assert.equal(materialNote(byId(d, 'default-paint')), '1통 ≈ 18㎡ · 벽');
  assert.equal(materialNote(byId(d, 'default-gypsum')), '900×1800 · 1.62㎡ · 벽');
  assert.equal(materialNote(byId(d, 'default-silicone')), '1본 ≈ 3.5㎡ · 바닥');
  assert.equal(materialNote(byId(d, 'default-mortar')), '1포 ≈ 0.8㎡ · 바닥');
  assert.equal(materialNote(byId(d, 'default-putty')), '1통 ≈ 16㎡ · 벽');

  // 타일 600×600 4장 → 1.44㎡, 석고보드 900×1800 1장 → 1.62㎡
  assert.equal(coverageSqmOf(byId(d, 'default-tile').spec), 1.44);
  assert.equal(coverageSqmOf(byId(d, 'default-gypsum').spec), 1.62);
  assert.equal(coverageSqmOf({ kind: 'size', widthMm: 300, heightMm: 600, perUnit: 4 }), 0.72);
  assert.equal(coverageSqmOf({ kind: 'area', coverageSqm: 15 }), 15);
  assert.equal(coverageSqmOf({ kind: 'area', coverageSqm: 0 }), 0);
  assert.equal(coverageSqmOf({ kind: 'size', widthMm: 0, heightMm: 600, perUnit: 4 }), 0);
  assert.equal(coverageSqmOf({ kind: 'size', widthMm: 600, heightMm: 600, perUnit: 0.5 }), 0);
});

test('기본 규격·기본 입력(4.5×3.6×2.35m, 로스율 10%) — 예전 5품목과 결과가 같다', () => {
  const rows = computeMaterialRows(DEFAULT_CALC_MATERIALS, AREAS, 10);
  const qty = {};
  for (const r of rows) qty[r.material.id] = r.qty;
  assert.equal(qty['default-wallpaper'], 4); // (38.07+16.2)×1.1 ÷ 15
  assert.equal(qty['default-tile'], 13); // 16.2×1.1 ÷ 1.44
  assert.equal(qty['default-flooring'], 6); // 16.2×1.1 ÷ 3.2
  assert.equal(qty['default-paint'], 3); // 38.07×1.1 ÷ 18
  assert.equal(qty['default-gypsum'], 26); // 38.07×1.1 ÷ 1.62
  // 새로 더한 기본 품목
  assert.equal(qty['default-silicone'], 6); // 16.2×1.1 ÷ 3.5
  assert.equal(qty['default-mortar'], 23); // 16.2×1.1 ÷ 0.8
  assert.equal(qty['default-putty'], 3); // 38.07×1.1 ÷ 16
  assert.equal(rows.length, 8);
});

test('로스율 — 0%와 15%가 결과에 반영된다', () => {
  const tile = byId(DEFAULT_CALC_MATERIALS, 'default-tile');
  assert.equal(computeMaterial(tile, AREAS, 0).qty, 12); // 16.2 ÷ 1.44 = 11.25 → 12
  assert.equal(computeMaterial(tile, AREAS, 15).qty, 13); // 16.2×1.15 ÷ 1.44 = 12.9375 → 13
  const wallpaper = byId(DEFAULT_CALC_MATERIALS, 'default-wallpaper');
  assert.equal(computeMaterial(wallpaper, AREAS, 0).qty, 4);
  assert.equal(computeMaterial(wallpaper, AREAS, 15).qty, 5); // 54.27×1.15 ÷ 15 = 4.16 → 5
});

test('계산 대상 — 바닥 / 벽 / 벽+천장 / 전체 / 수량 직접', () => {
  assert.equal(targetAreaSqm('floor', AREAS), AREAS.floorSqm);
  assert.equal(targetAreaSqm('wall', AREAS), AREAS.wallSqm);
  assert.ok(Math.abs(targetAreaSqm('wallCeil', AREAS) - (AREAS.wallSqm + AREAS.floorSqm)) < 1e-9);
  assert.ok(Math.abs(targetAreaSqm('all', AREAS) - (AREAS.wallSqm + AREAS.floorSqm * 2)) < 1e-9);
  assert.equal(targetAreaSqm('direct', AREAS), 0);

  const base = byId(DEFAULT_CALC_MATERIALS, 'default-paint'); // 1통 18㎡
  const onAll = { ...base, target: 'all' };
  // (38.07 + 16.2×2) × 1.1 ÷ 18 = 77.517 ÷ 18 = 4.3065 → 5
  assert.equal(computeMaterial(onAll, AREAS, 10).qty, 5);
  assert.equal(describeTarget('wallCeil'), '벽+천장');
  assert.equal(describeTarget('direct'), '수량 직접');
});

test('규격 바꾸기 — 강마루 1박스 3.2㎡ → 2.5㎡, 타일 600×600 4장 → 300×600 4장', () => {
  const flooring = byId(DEFAULT_CALC_MATERIALS, 'default-flooring');
  const smaller = { ...flooring, spec: { kind: 'area', coverageSqm: 2.5 } };
  // 16.2×1.1 ÷ 2.5 = 7.128 → 8박스
  assert.equal(computeMaterial(flooring, AREAS, 10).qty, 6);
  assert.equal(computeMaterial(smaller, AREAS, 10).qty, 8);
  assert.equal(describeSpec(smaller), '1박스 ≈ 2.5㎡');
  assert.equal(materialNote(smaller), '1박스 ≈ 2.5㎡ · 바닥');

  const tile = byId(DEFAULT_CALC_MATERIALS, 'default-tile');
  const narrow = { ...tile, spec: { kind: 'size', widthMm: 300, heightMm: 600, perUnit: 4 } };
  // 1박스 = 0.3×0.6×4 = 0.72㎡ → 16.2×1.1 ÷ 0.72 = 24.75 → 25박스
  assert.equal(computeMaterial(tile, AREAS, 10).qty, 13);
  assert.equal(computeMaterial(narrow, AREAS, 10).qty, 25);
  assert.equal(materialNote(narrow), '300×600 · 1박스 4장 · 0.72㎡ · 바닥');

  // 한 박스에 2장만 들면 면적이 절반 → 수량 2배
  const halfBox = { ...tile, spec: { kind: 'size', widthMm: 600, heightMm: 600, perUnit: 2 } };
  assert.equal(computeMaterial(halfBox, AREAS, 10).qty, 25);

  // 면적 기준으로 바꿀 수도 있다 (규격 크기 자체를 몰라도 1박스 면적만 알면 됨)
  const areaTile = { ...tile, spec: { kind: 'area', coverageSqm: 1.44 } };
  assert.equal(computeMaterial(areaTile, AREAS, 10).qty, 13);
});

test('소수 계산 꼬리로 한 단위가 더 붙지 않는다 (1.2㎡ ÷ 1.2㎡ = 1박스)', () => {
  // 자바스크립트에서 1.2 / 1.2 는 1.0000000000000002 라 Math.ceil 만 쓰면 2가 된다
  const m = { ...byId(DEFAULT_CALC_MATERIALS, 'default-tile'), spec: { kind: 'area', coverageSqm: 1.2 } };
  const r = computeMaterial(m, { floorSqm: 1.2, wallSqm: 0 }, 0);
  assert.equal(r.qty, 1);
  // 2.4㎡ 바닥 ÷ 0.8㎡(몰탈 1포) = 3포
  const mortar = byId(DEFAULT_CALC_MATERIALS, 'default-mortar');
  assert.equal(computeMaterial(mortar, { floorSqm: 2.4, wallSqm: 0 }, 0).qty, 3);
});

test('규격이 0이거나 비어 있으면 0으로 두고 멈추지 않는다', () => {
  const m = { ...byId(DEFAULT_CALC_MATERIALS, 'default-flooring'), spec: { kind: 'area', coverageSqm: 0 } };
  assert.equal(computeMaterial(m, AREAS, 10).qty, 0);
  assert.equal(computeMaterial(m, AREAS, 10).coverageSqm, 0);
});

test('수량 직접 — 입력한 수량 그대로, 로스율을 더하지 않는다', () => {
  const m = {
    id: 'custom-9',
    name: '문 손잡이',
    unit: '개',
    target: 'direct',
    spec: { kind: 'area', coverageSqm: 1 },
    directQty: 2.4,
    enabled: true,
    builtin: false,
  };
  assert.equal(computeMaterial(m, AREAS, 10).qty, 3);
  assert.equal(computeMaterial(m, AREAS, 15).qty, 3);
  assert.equal(computeMaterial({ ...m, directQty: 0 }, AREAS, 10).qty, 0);
  assert.equal(materialNote(m), '수량 직접 입력');
  assert.equal(describeSpec(m), '수량 직접 입력');
});

test('품목 추가 — 새 id 는 custom-1, custom-2 …, 목록 뒤에 붙고 바로 계산된다', () => {
  let list = cloneDefaultMaterials();
  assert.equal(createCustomMaterialId(list), 'custom-1');

  const bond = {
    id: createCustomMaterialId(list),
    name: '타일 본드',
    unit: '포',
    target: 'floor',
    spec: { kind: 'area', coverageSqm: 5 },
    directQty: 0,
    enabled: true,
    builtin: false,
  };
  list = upsertMaterial(list, bond);
  assert.equal(list.length, 9);
  assert.equal(list[8].name, '타일 본드');
  assert.equal(createCustomMaterialId(list), 'custom-2');

  // 16.2×1.1 ÷ 5 = 3.564 → 4포
  const rows = computeMaterialRows(list, AREAS, 10);
  assert.equal(rows.length, 9);
  assert.equal(rows[8].qty, 4);
  assert.equal(rows[8].material.unit, '포');

  // 같은 id 로 다시 저장하면 교체(추가 아님)
  const updated = { ...bond, spec: { kind: 'area', coverageSqm: 10 } };
  list = upsertMaterial(list, updated);
  assert.equal(list.length, 9);
  assert.equal(computeMaterialRows(list, AREAS, 10)[8].qty, 2); // 17.82 ÷ 10 = 1.782 → 2
});

test('품목 삭제 — 사용자 품목은 목록에서 빼고, 기본 품목은 끄기로 남겨 다시 켤 수 있다', () => {
  let list = cloneDefaultMaterials();
  list = upsertMaterial(list, {
    id: createCustomMaterialId(list),
    name: '타일 본드',
    unit: '포',
    target: 'floor',
    spec: { kind: 'area', coverageSqm: 5 },
    directQty: 0,
    enabled: true,
    builtin: false,
  });
  list = deleteMaterial(list, 'custom-1');
  assert.equal(list.some((m) => m.id === 'custom-1'), false);
  assert.equal(list.length, 8);

  // 기본 품목은 목록에 남되 결과에서는 빠진다
  list = deleteMaterial(list, 'default-tile');
  assert.equal(list.length, 8);
  assert.equal(byId(list, 'default-tile').enabled, false);
  const rows = computeMaterialRows(list, AREAS, 10);
  assert.equal(rows.some((r) => r.material.id === 'default-tile'), false);
  assert.equal(rows.length, 7);
  assert.equal(rows.find((r) => r.material.id === 'default-flooring').qty, 6); // 순서 유지

  // 다시 켜기
  list = toggleMaterial(list, 'default-tile');
  assert.equal(byId(list, 'default-tile').enabled, true);
  assert.equal(computeMaterialRows(list, AREAS, 10).find((r) => r.material.id === 'default-tile').qty, 13);

  list = setMaterialEnabled(list, 'default-tile', false);
  assert.equal(byId(list, 'default-tile').enabled, false);
  list = setMaterialEnabled(list, 'default-tile', true);
  assert.equal(byId(list, 'default-tile').enabled, true);

  // 없는 id 는 아무 일도 없다
  assert.deepEqual(deleteMaterial(list, 'no-such-item'), list);
  assert.deepEqual(toggleMaterial(list, 'no-such-item'), list);
});

test('기본값으로 되돌리기 — cloneDefaultMaterials 는 수정해도 원본이 변하지 않는다', () => {
  const a = cloneDefaultMaterials();
  a[0].name = '바꿈';
  a[0].spec.coverageSqm = 99;
  a.pop();
  assert.equal(DEFAULT_CALC_MATERIALS.length, 8);
  assert.equal(DEFAULT_CALC_MATERIALS[0].name, '실크 도배지');
  assert.equal(DEFAULT_CALC_MATERIALS[0].spec.coverageSqm, 15);
  const b = cloneDefaultMaterials();
  assert.equal(b.length, 8);
  assert.notEqual(a[0], b[0]);
  assert.notEqual(a[0].spec, b[0].spec);
});

test('저장 — 직렬화 왕복, 저장 키', () => {
  assert.equal(CALC_MATERIALS_STORAGE_KEY, 'laim:calc-materials:v1');
  let list = cloneDefaultMaterials();
  list = deleteMaterial(list, 'default-mortar'); // 꺼 둔 기본 품목
  list = upsertMaterial(list, {
    id: createCustomMaterialId(list),
    name: '타일 본드',
    unit: '포',
    target: 'floor',
    spec: { kind: 'area', coverageSqm: 5 },
    directQty: 0,
    enabled: true,
    builtin: false,
  });
  const back = parseMaterials(serializeMaterials(list));
  assert.deepEqual(back, list);
  // 끈 기본 품목과 사용자 품목이 그대로 남는다
  assert.equal(back.find((m) => m.id === 'default-mortar').enabled, false);
  assert.equal(back.find((m) => m.id === 'custom-1').name, '타일 본드');
});

test('저장 해석 — 없음·깨짐은 기본값, 빈 목록은 빈 목록 그대로', () => {
  assert.deepEqual(parseMaterials(null), cloneDefaultMaterials());
  assert.deepEqual(parseMaterials(''), cloneDefaultMaterials());
  assert.deepEqual(parseMaterials('{not json'), cloneDefaultMaterials());
  assert.deepEqual(parseMaterials('{"version":1}'), cloneDefaultMaterials());
  assert.deepEqual(parseMaterials('{"version":1,"items":"nope"}'), cloneDefaultMaterials());
  assert.deepEqual(parseMaterials('42'), cloneDefaultMaterials());
  // 사용자가 모든 품목을 뺀 경우
  assert.deepEqual(parseMaterials('[]'), []);
  assert.deepEqual(parseMaterials('{"version":1,"items":[]}'), []);
  // 항목이 있었는데 전부 깨졌으면 기본값으로 연다
  assert.deepEqual(parseMaterials('[{"id":"x"}]'), cloneDefaultMaterials());
  // 배열 형식(예전·외부 형식)도 받는다
  const one = { ...cloneDefaultMaterials()[0] };
  assert.deepEqual(parseMaterials(JSON.stringify([one])), [one]);
});

test('저장 해석 — 깨진 항목은 버리고, 단위·대상은 아는 값으로 되돌린다', () => {
  const good = {
    id: 'custom-3',
    name: '목공 본드',
    unit: '통',
    target: 'direct',
    spec: { kind: 'area', coverageSqm: 1 },
    directQty: 2,
    enabled: false,
    builtin: false,
  };
  const badSpec = { ...good, id: 'bad-spec', spec: { kind: 'area', coverageSqm: -3 } };
  const badName = { ...good, id: 'bad-name', name: '   ' };
  const noId = { ...good, id: '' };
  const odd = { ...good, id: 'odd', unit: '톤', target: 'ceiling', enabled: undefined, builtin: undefined };
  const parsed = parseMaterials(JSON.stringify([good, badSpec, badName, noId, odd, good]));
  assert.deepEqual(
    parsed.map((m) => m.id),
    ['custom-3', 'odd'],
  );
  assert.equal(parsed[0].enabled, false);
  assert.equal(parsed[0].directQty, 2);
  assert.equal(parsed[1].unit, '개'); // 모르는 단위 → 개
  assert.equal(parsed[1].target, 'floor'); // 모르는 대상 → 바닥
  assert.equal(parsed[1].enabled, true); // 없으면 켜짐

  // perUnit 이 없으면 1장으로 본다
  const sizeNoPer = sanitizeMaterial({
    id: 's1',
    name: '석고보드',
    unit: '장',
    target: 'wall',
    spec: { kind: 'size', widthMm: 900, heightMm: 1800 },
  });
  assert.deepEqual(sizeNoPer.spec, { kind: 'size', widthMm: 900, heightMm: 1800, perUnit: 1 });
  // 모르는 spec kind 는 항목 자체를 버린다
  assert.equal(sanitizeMaterial({ ...good, spec: { kind: 'volume', liters: 4 } }), null);
});

test('표시 문구 — formatSqm 은 소수 둘째 자리까지, 규격 없는 문구', () => {
  assert.equal(formatSqm(15), '15');
  assert.equal(formatSqm(3.2), '3.2');
  assert.equal(formatSqm(1.44), '1.44');
  assert.equal(formatSqm(0.8000000001), '0.8');
});
