// 실행: node --test tests/roomplan.test.mjs   (Node 23+ 는 TypeScript 를 바로 읽는다)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PYEONG,
  parseRoomPlanJson,
  parseRoomPlanExport,
  buildSummaryText,
  layoutFloorPlan,
  buildCalcSeed,
  buildQuoteStudioQuery,
  buildQuoteStudioUrl,
  polygonAreaLocal,
  mergeCollinearWalls,
  heightSpread,
  heightSpreadNote,
  medianOf,
  HEIGHT_SPREAD_WARN_M,
  WALL_LABEL_MIN_LENGTH_M,
} from '../src/domain/roomplan.ts';

/** Y 축 기준 회전 θ(라디안) + 이동을 적용한 rigid transform (열 우선 4x4, 16 floats) */
function rigid(x, z, dirAngle, y = 1.2) {
  const c = Math.cos(dirAngle);
  const s = Math.sin(dirAngle);
  // local X 축 = (c, 0, s), local Y = (0,1,0), local Z = local X × local Y = (-s, 0, c)
  return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, x, y, z, 1];
}

function surface(id, dims, centerX, centerZ, dirAngle, extra = {}) {
  return {
    identifier: id,
    category: {},
    confidence: { high: {} },
    dimensions: dims,
    transform: rigid(centerX, centerZ, dirAngle),
    polygonCorners: [],
    ...extra,
  };
}

/**
 * 4.2m × 3.6m × 2.4m 직사각형 방 (RoomPlan CapturedStructure 형식)
 *  벽: 북(z=0) 4.2 / 남(z=3.6) 4.2 / 동(x=4.2) 3.6 / 서(x=0) 3.6
 *  문: 북쪽 벽 x=1.2 자리, 폭 0.9 높이 2.1
 *  창문: 동쪽 벽 z=1.8 자리, 폭 1.8 높이 1.2
 */
function rectStructure({ rotate = 0, withRooms = true } = {}) {
  const W = 4.2;
  const D = 3.6;
  const H = 2.4;
  const c = Math.cos(rotate);
  const s = Math.sin(rotate);
  // (x,z) 를 원점 기준 rotate 회전
  const R = (x, z) => ({ x: x * c - z * s, z: x * s + z * c });

  const n = R(W / 2, 0);
  const south = R(W / 2, D);
  const east = R(W, D / 2);
  const west = R(0, D / 2);

  const walls = [
    surface('w-n', [W, H, 0], n.x, n.z, rotate),
    surface('w-s', [W, H, 0], south.x, south.z, rotate),
    surface('w-e', [D, H, 0], east.x, east.z, rotate + Math.PI / 2),
    surface('w-w', [D, H, 0], west.x, west.z, rotate + Math.PI / 2),
  ];
  const doorC = R(1.2, 0);
  const doors = [surface('d-1', [0.9, 2.1, 0], doorC.x, doorC.z, rotate, { parentIdentifier: 'w-n' })];
  const winC = R(W, 1.8);
  const windows = [surface('win-1', [1.8, 1.2, 0], winC.x, winC.z, rotate + Math.PI / 2, { parentIdentifier: 'w-e' })];
  const floorC = R(W / 2, D / 2);
  const floors = [
    {
      identifier: 'f-1',
      dimensions: [W, D, 0],
      transform: rigid(floorC.x, floorC.z, rotate, 0),
      polygonCorners: [
        [-W / 2, 0, -D / 2],
        [W / 2, 0, -D / 2],
        [W / 2, 0, D / 2],
        [-W / 2, 0, D / 2],
      ],
    },
  ];
  const structure = {
    version: 1,
    identifier: 'struct-1',
    walls,
    doors,
    windows,
    openings: [],
    objects: [{ category: { sofa: {} } }, { category: { table: {} } }],
    floors,
    sections: [],
  };
  if (withRooms) {
    const room = { identifier: 'room-1', walls, doors, windows, openings: [], objects: structure.objects, floors };
    structure.rooms = [room];
  }
  return { structure, W, D, H, R, rotate };
}

const NEAR = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

test('parseRoomPlanJson: 직사각형 방 요약 (바닥·벽·둘레·천장고·문·창문)', () => {
  const { structure } = rectStructure();
  const sum = parseRoomPlanJson(JSON.stringify(structure));
  assert.ok(sum, '요약이 나와야 한다');
  assert.ok(NEAR(sum.floorSqm, 4.2 * 3.6, 1e-4), `floorSqm=${sum.floorSqm}`);
  assert.equal(sum.floorEstimated, false);
  assert.ok(NEAR(sum.wallTotalSqm, (4.2 + 3.6) * 2 * 2.4, 1e-4));
  assert.ok(NEAR(sum.perimeterM, 15.6, 1e-4));
  assert.ok(NEAR(sum.avgHeightM, 2.4, 1e-6));
  assert.equal(sum.walls.length, 4);
  assert.deepEqual(sum.doors, [{ widthM: 0.9, heightM: 2.1 }]);
  assert.deepEqual(sum.windows, [{ widthM: 1.8, heightM: 1.2 }]);
  assert.equal(sum.openings.length, 0);
  assert.equal(sum.objectCount, 2);
  assert.equal(sum.roomCount, 1);
  // 문·창문 면적은 벽 면적에서 빼지 않는다(겉면적) — openingAreaSqm 으로 따로 참고
  assert.ok(NEAR(sum.openingAreaSqm, 0.9 * 2.1 + 1.8 * 1.2, 1e-6));
  // 요약 문구
  const text = buildSummaryText(sum);
  assert.match(text, /바닥 면적: 15\.1㎡ \(4\.6평\)/);
  assert.match(text, /총 벽 면적: 37\.4㎡/);
  assert.match(text, /평균 천장고: 2\.40m \(2,400mm\)/);
  assert.match(text, /문 1개 · 창문 1개/);
});

test('parseRoomPlanJson: rooms 만 있는 CapturedStructure(CapturedRoom 배열) 도 읽는다', () => {
  const { structure, W, D } = rectStructure();
  const onlyRooms = { version: 1, identifier: 'struct-2', rooms: structure.rooms };
  const sum = parseRoomPlanJson(JSON.stringify(onlyRooms));
  assert.ok(sum);
  assert.equal(sum.walls.length, 4);
  assert.ok(NEAR(sum.floorSqm, W * D, 1e-4));
  assert.equal(sum.roomCount, 1);
});

test('parseRoomPlanJson: iOS16 CapturedRoom(floors 없음)은 벽 중심 bounding box 로 바닥을 추정', () => {
  const { structure, W, D } = rectStructure({ withRooms: false });
  delete structure.floors;
  delete structure.rooms;
  const sum = parseRoomPlanJson(JSON.stringify(structure));
  assert.ok(sum);
  assert.equal(sum.floorEstimated, true);
  // 벽 중심(4모서리)→bbox 는 방 크기 그대로: 2.1×2=4.2, 1.8×2=3.6
  assert.ok(NEAR(sum.floorSqm, W * D, 1e-4), `floorSqm=${sum.floorSqm}`);
});

test('parseRoomPlanJson: 깨진 JSON·방 데이터 없음 → null', () => {
  assert.equal(parseRoomPlanJson('{not json'), null);
  assert.equal(parseRoomPlanJson('{}'), null);
  assert.equal(parseRoomPlanJson(JSON.stringify({ walls: [{ dimensions: [0, 0, 0] }] })), null);
});

test('polygonCorners: [x,y,0] 평면과 [x,0,z] 평면 모두 면적이 같다', () => {
  const xz = [[0, 0, 0], [2, 0, 0], [2, 0, 1], [0, 0, 1]];
  const xy = [[0, 0, 0], [2, 0, 0], [2, 1, 0], [0, 1, 0]];
  assert.ok(NEAR(polygonAreaLocal(xz), 2, 1e-9));
  assert.ok(NEAR(polygonAreaLocal(xy), 2, 1e-9));
});

test('buildFloorPlan: 벽 4면 → 바닥 평면 세그먼트(끝점·방향·길이)', () => {
  const { structure } = rectStructure();
  const res = parseRoomPlanExport(JSON.stringify(structure));
  assert.ok(res);
  const plan = res.plan;
  assert.equal(plan.walls.length, 4);
  assert.ok(NEAR(plan.minX, 0, 1e-5) && NEAR(plan.maxX, 4.2, 1e-5));
  assert.ok(NEAR(plan.minZ, 0, 1e-5) && NEAR(plan.maxZ, 3.6, 1e-5));
  const lens = plan.walls.map((w) => Math.round(w.lengthM * 10) / 10).sort();
  assert.deepEqual(lens, [3.6, 3.6, 4.2, 4.2]);
  // 벽 1(북쪽): z=0 가로 선분
  const north = plan.walls[0];
  assert.ok(NEAR(north.z1, 0, 1e-5) && NEAR(north.z2, 0, 1e-5));
  assert.ok(NEAR(Math.abs(north.x2 - north.x1), 4.2, 1e-5));
  // 문: 북쪽 벽 x=1.2 중심, 가로 0.9
  assert.equal(plan.openings.length, 2);
  const door = plan.openings.find((o) => o.kind === 'door');
  assert.ok(door);
  assert.ok(NEAR((door.x1 + door.x2) / 2, 1.2, 1e-5));
  assert.ok(NEAR((door.z1 + door.z2) / 2, 0, 1e-5));
  assert.ok(NEAR(door.lengthM, 0.9, 1e-9));
  const win = plan.openings.find((o) => o.kind === 'window');
  assert.ok(win);
  assert.ok(NEAR((win.x1 + win.x2) / 2, 4.2, 1e-5));
  assert.ok(NEAR((win.z1 + win.z2) / 2, 1.8, 1e-5));
  // 바닥 폴리곤(월드 XZ) — 4.2×3.6 사각형
  assert.equal(plan.floorPolygons.length, 1);
  assert.equal(plan.floorPolygons[0].length, 4);
  const poly = plan.floorPolygons[0];
  assert.ok(NEAR(Math.min(...poly.map((p) => p.x)), 0, 1e-5));
  assert.ok(NEAR(Math.max(...poly.map((p) => p.x)), 4.2, 1e-5));
  assert.ok(NEAR(Math.min(...poly.map((p) => p.z)), 0, 1e-5));
  assert.ok(NEAR(Math.max(...poly.map((p) => p.z)), 3.6, 1e-5));
});

test('회전된 스캔(30°)도 길이·면적·바닥 폴리곤이 보존된다', () => {
  const theta = (30 * Math.PI) / 180;
  const { structure, W, D } = rectStructure({ rotate: theta });
  const res = parseRoomPlanExport(JSON.stringify(structure));
  assert.ok(res);
  const { summary, plan } = res;
  assert.ok(NEAR(summary.floorSqm, W * D, 1e-4));
  assert.ok(NEAR(summary.perimeterM, 2 * (W + D), 1e-5));
  assert.ok(NEAR(summary.wallTotalSqm, 2 * (W + D) * 2.4, 1e-4));
  const lens = plan.walls.map((w) => Math.round(w.lengthM * 10) / 10).sort();
  assert.deepEqual(lens, [3.6, 3.6, 4.2, 4.2]);
  // 경계 상자 = 회전된 사각형의 월드 bbox: spanX = W·cosθ + D·sinθ
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  assert.ok(NEAR(plan.maxX - plan.minX, W * c + D * s, 1e-4), `spanX=${plan.maxX - plan.minX}`);
  assert.ok(NEAR(plan.maxZ - plan.minZ, W * s + D * c, 1e-4), `spanZ=${plan.maxZ - plan.minZ}`);
  // 바닥 폴리곤 면적 = 방 면적
  const poly = plan.floorPolygons[0];
  let sum = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += a.x * b.z - b.x * a.z;
  }
  assert.ok(NEAR(Math.abs(sum) / 2, W * D, 1e-4));
  // 벽 1 의 방향은 rotate 와 같다(북쪽 벽은 rotate 만큼 기울어짐)
  const north = plan.walls[0];
  assert.ok(NEAR(Math.atan2(north.z2 - north.z1, north.x2 - north.x1), theta, 1e-5));
});

test('layoutFloorPlan: 300×260 화면에 축척 맞춰 배치, 라벨·면적 표시가 상자 안에 있다', () => {
  const { structure } = rectStructure();
  const res = parseRoomPlanExport(JSON.stringify(structure));
  assert.ok(res);
  const W = 300;
  const H = 260;
  const pad = 34;
  const lay = layoutFloorPlan(res.plan, { width: W, height: H, padding: pad, areaText: '4.6평' });
  assert.ok(lay);
  const expectedScale = Math.min((W - pad * 2) / 4.2, (H - pad * 2) / 3.6);
  assert.ok(NEAR(lay.scale, expectedScale, 1e-9));
  assert.equal(lay.walls.length, 4);
  assert.equal(lay.openings.length, 2);
  for (const w of lay.walls) {
    // 화면 길이 = 실제 길이 × 축척
    assert.ok(NEAR(w.widthPx, w.lengthM * lay.scale, 1e-6));
    assert.ok(NEAR(w.heightPx, lay.wallStroke, 1e-9));
    // 회전 전 사각형의 가운데 = 화면 중점
    assert.ok(NEAR(w.left + w.widthPx / 2, w.cx, 1e-6));
    assert.ok(NEAR(w.top + w.heightPx / 2, w.cy, 1e-6));
    assert.ok(w.cx >= 0 && w.cx <= W && w.cy >= 0 && w.cy <= H);
    // 치수 라벨(mm) 과 자리
    assert.ok(/^\d,\d{3}$/.test(w.dimText));
    assert.ok(w.labelLeft >= 0 && w.labelLeft <= W - 44 && w.labelTop >= 0 && w.labelTop <= H - 14);
  }
  // 회전 각도: 북쪽·남쪽 벽은 0°, 동쪽·서쪽 벽은 ±90°
  const angles = lay.walls.map((w) => Math.round(Math.abs(w.angleDeg)));
  assert.deepEqual(angles.sort((a, b) => a - b), [0, 0, 90, 90]);
  // 라벨 문자열: 4,200 과 3,600
  const labels = lay.walls.map((w) => w.dimText).sort();
  assert.deepEqual(labels, ['3,600', '3,600', '4,200', '4,200']);
  // 바닥 폴리곤 면적 = 실제 면적 × 축척²
  const fl = lay.floors[0];
  let a = 0;
  for (let i = 0; i < fl.length; i += 1) {
    const p = fl[i];
    const q = fl[(i + 1) % fl.length];
    a += p.x * q.y - q.x * p.y;
  }
  assert.ok(NEAR(Math.abs(a) / 2, 4.2 * 3.6 * lay.scale * lay.scale, 1e-3));
  // 면적 라벨은 방 가운데 근처
  assert.ok(lay.areaLabel && lay.areaLabel.text === '4.6평');
  assert.ok(Math.abs(lay.areaLabel.left + 34 - lay.centroid.x) < 1e-6);
  assert.ok(lay.centroid.x > 100 && lay.centroid.x < 200 && lay.centroid.y > 100 && lay.centroid.y < 160);
});

test('layoutFloorPlan: 벽이 없으면 null', () => {
  const empty = { walls: [], openings: [], floorPolygons: [], minX: 0, maxX: 0, minZ: 0, maxZ: 0, roomCount: 0 };
  assert.equal(layoutFloorPlan(empty, { width: 300, height: 260 }), null);
});

test('buildCalcSeed: 등가 직사각형이 스캔의 바닥 면적·둘레·벽면과 일치한다', () => {
  const { structure } = rectStructure();
  const sum = parseRoomPlanJson(JSON.stringify(structure));
  const seed = buildCalcSeed(sum);
  assert.ok(seed);
  assert.ok(NEAR(seed.rectW, 4.2, 1e-2));
  assert.ok(NEAR(seed.rectD, 3.6, 1e-2));
  // 가로×세로 = 바닥 면적
  assert.ok(NEAR(seed.rectW * seed.rectD, sum.floorSqm, 0.05));
  // 계산기의 벽면 공식 2(w+d)×h = 스캔 벽면(평균 천장고)
  assert.ok(NEAR(2 * (seed.rectW + seed.rectD) * seed.heightM, sum.wallTotalSqm, 0.05));
  // 스캔 값 그대로도 들어 있다
  assert.ok(NEAR(seed.floorSqm, sum.floorSqm, 1e-9));
  assert.ok(NEAR(seed.wallSqm, sum.wallTotalSqm, 1e-9));
  assert.equal(seed.wallCount, 4);
  assert.equal(seed.doors, 1);
  assert.equal(seed.windows, 1);
});

test('buildCalcSeed: ㄱ자 방(P² > 16A)도 면적·둘레가 같은 직사각형 근이 나온다', () => {
  // 6m×4m 에서 2m×2m 모서리를 뺀 ㄱ자: A=20, P=20
  const A = 20;
  const P = 20;
  const sum = {
    floorSqm: A,
    floorEstimated: false,
    wallTotalSqm: P * 2.5,
    openingAreaSqm: 0,
    perimeterM: P,
    avgHeightM: 2.5,
    walls: [1, 2, 3, 4, 5, 6].map((i) => ({ id: `벽 ${i}`, widthM: 1, heightM: 2.5, areaSqm: 2.5 })),
    doors: [],
    windows: [],
    openings: [],
    objectCount: 0,
    roomCount: 1,
  };
  const seed = buildCalcSeed(sum);
  assert.ok(seed);
  assert.ok(NEAR(seed.rectW + seed.rectD, P / 2, 0.01));
  assert.ok(NEAR(seed.rectW * seed.rectD, A, 0.05));
  assert.ok(NEAR(2 * (seed.rectW + seed.rectD) * seed.heightM, sum.wallTotalSqm, 0.1));
  assert.ok(seed.rectW > seed.rectD);
});

test('buildCalcSeed: 바닥 면적이 없으면 null', () => {
  const sum = {
    floorSqm: null,
    floorEstimated: false,
    wallTotalSqm: 10,
    openingAreaSqm: 0,
    perimeterM: 8,
    avgHeightM: 2.4,
    walls: [],
    doors: [],
    windows: [],
    openings: [],
    objectCount: 0,
    roomCount: 1,
  };
  assert.equal(buildCalcSeed(sum), null);
});

test('견적 스튜디오 URL: 요약 수치만 짧은 쿼리로 (벽별 치수는 넣지 않음)', () => {
  const { structure } = rectStructure();
  const sum = parseRoomPlanJson(JSON.stringify(structure));
  const q = buildQuoteStudioQuery(sum);
  const url = buildQuoteStudioUrl(sum);
  assert.equal(url, `https://laim.co.kr/quote/${q}`);
  const sp = new URL(url).searchParams;
  assert.equal(sp.get('scan'), '1');
  assert.equal(sp.get('fa'), '15.1');
  assert.equal(sp.get('wa'), '37.4');
  assert.equal(sp.get('ch'), '2.4');
  assert.equal(sp.get('pm'), '15.6');
  assert.equal(sp.get('dn'), '1');
  assert.equal(sp.get('wn'), '1');
  assert.equal(sp.get('on'), '0');
  assert.equal(sp.get('wl'), '4');
  assert.equal(sp.get('rm'), '1');
  assert.equal(sp.get('fe'), null);
  assert.ok(url.length < 120, `URL 이 너무 길다: ${url.length}`);
  // 추정 바닥이면 fe=1
  const est = { ...sum, floorEstimated: true };
  assert.match(buildQuoteStudioQuery(est), /fe=1/);
  // 평수 확인용: 15.12㎡ → 4.57평
  assert.ok(NEAR(sum.floorSqm / PYEONG, 4.573, 1e-3));
});

test('샘플 스캔 JSON 파일(tests/sample-room-scan.json) — CapturedStructure 전체 경로', async () => {
  const fs = await import('node:fs');
  const path = new URL('./sample-room-scan.json', import.meta.url);
  const raw = fs.readFileSync(path, 'utf8');
  const res = parseRoomPlanExport(raw);
  assert.ok(res);
  const { summary, plan } = res;
  // 5.4m × 3.8m × 2.45m 거실
  assert.ok(NEAR(summary.floorSqm, 20.52, 1e-4));
  assert.equal(summary.floorEstimated, false);
  assert.ok(NEAR(summary.perimeterM, 18.4, 1e-4));
  assert.ok(NEAR(summary.wallTotalSqm, 2 * (5.4 + 3.8) * 2.45, 1e-3));
  assert.ok(NEAR(summary.avgHeightM, 2.45, 1e-6));
  assert.ok(NEAR(summary.openingAreaSqm, 0.95 * 2.1 + 2.4 * 1.5 + 1.6 * 2.2, 1e-4));
  assert.equal(summary.doors.length, 1);
  assert.equal(summary.windows.length, 1);
  assert.equal(summary.openings.length, 1);
  assert.equal(summary.walls.length, 4);
  assert.equal(summary.objectCount, 2);
  assert.equal(summary.roomCount, 1);
  // 2D 모델: 벽 4, 문·창문·개구부 3
  assert.equal(plan.walls.length, 4);
  assert.deepEqual(plan.openings.map((o) => o.kind).sort(), ['door', 'opening', 'window']);
  // layout: 340×272 에서 모든 벽·라벨이 상자 안
  const lay = layoutFloorPlan(plan, { width: 340, height: 272, padding: 36, areaText: '6.2평' });
  assert.ok(lay);
  assert.equal(lay.walls.length, 4);
  assert.equal(lay.openings.length, 3);
  for (const w of lay.walls) {
    // 회전(가운데 기준) 뒤 양 끝점이 화면 상자 안에 있어야 한다
    const rad = (w.angleDeg * Math.PI) / 180;
    const dx = (Math.cos(rad) * w.widthPx) / 2;
    const dy = (Math.sin(rad) * w.widthPx) / 2;
    assert.ok(NEAR(w.left + w.widthPx / 2, w.cx, 1e-6) && NEAR(w.top + w.heightPx / 2, w.cy, 1e-6));
    for (const [x, y] of [[w.cx - dx, w.cy - dy], [w.cx + dx, w.cy + dy]]) {
      assert.ok(x >= -0.001 && x <= 340.001 && y >= -0.001 && y <= 272.001, `endpoint out: ${x},${y}`);
    }
    assert.ok(w.labelLeft >= 0 && w.labelLeft + 44 <= 340 && w.labelTop >= 0 && w.labelTop + 14 <= 272);
  }
  assert.deepEqual(lay.walls.map((w) => w.dimText).sort(), ['3,800', '3,800', '5,400', '5,400']);
  // 견적 스튜디오 URL: 20.52㎡ → fa=20.5, 6.2평
  const sp = new URL(buildQuoteStudioUrl(summary)).searchParams;
  assert.equal(sp.get('fa'), '20.5');
  assert.equal(sp.get('wa'), '45.1');
  assert.equal(sp.get('ch'), '2.45');
  assert.equal(sp.get('pm'), '18.4');
  assert.equal(sp.get('dn'), '1');
  assert.equal(sp.get('wn'), '1');
  assert.equal(sp.get('on'), '1');
  assert.equal(sp.get('wl'), '4');
  assert.equal(sp.get('rm'), '1');
  assert.ok(NEAR(summary.floorSqm / PYEONG, 6.207, 1e-3));
  // 계산기 seed: 등가 직사각형 = 5.4 × 3.8
  const seed = buildCalcSeed(summary);
  assert.ok(seed);
  assert.ok(NEAR(seed.rectW, 5.4, 0.01));
  assert.ok(NEAR(seed.rectD, 3.8, 0.01));
  assert.ok(NEAR(seed.heightM, 2.45, 1e-9));
});

/* ============================================================
   실사용 회귀: 12면 조각 벽 · 천장고 이상치(3.0~4.54m) · 3.4평 라벨 겹침
   (2026-12-26 아이폰 화면 녹화: 3.4평 · 11.2㎡ · 벽 12면 · 둘레 12.46m · 평균 천장고 4.01m)
   ============================================================ */

/** 끝점 두 개로 벽 하나(가로 len × 높이 h)를 만든다 */
function wallBetween(id, len, h, x1, z1, x2, z2) {
  const angle = Math.atan2(z2 - z1, x2 - x1);
  return surface(id, [len, h, 0], (x1 + x2) / 2, (z1 + z2) / 2, angle);
}

/**
 * 영상 속 실제 스캔과 유사한 12면 조각 벽 방 — 4.617m × 2.43m = 11.22㎡(3.4평), 둘레 12.46m
 *  북: 2,110 + 723 + 576 + 516 (일직선 4조각 → 3,925)
 *  동: 676 + 485 + 396 + 289 (일직선 4조각 → 1,846)
 *  남: 2,072 + 1,275 + 1,270 (일직선 3조각 → 4,617)
 *  서: 2,072 (1면)
 *  높이: 4,545mm(벽 5면) / 3,440mm(6면) / 3,016mm(1면) → 평균 3.87m · 중앙값 3.44m · 편차 1.53m
 */
function fragmentedRoom() {
  const X = 4.617;
  const Z = 2.43;
  const H_HIGH = 4.545;
  const H_MID = 3.44;
  const H_LOW = 3.016;
  const walls = [
    wallBetween('w1', 2.11, H_HIGH, 0.346, 0, 2.456, 0),
    wallBetween('w2', 0.723, H_HIGH, 2.456, 0, 3.179, 0),
    wallBetween('w3', 0.576, H_HIGH, 3.179, 0, 3.755, 0),
    wallBetween('w4', 0.516, H_HIGH, 3.755, 0, 4.271, 0),
    wallBetween('w5', 0.676, H_MID, X, 0.292, X, 0.968),
    wallBetween('w6', 0.485, H_MID, X, 0.968, X, 1.453),
    wallBetween('w7', 0.396, H_MID, X, 1.453, X, 1.849),
    wallBetween('w8', 0.289, H_LOW, X, 1.849, X, 2.138),
    wallBetween('w9', 2.072, H_HIGH, X, Z, 2.545, Z),
    wallBetween('w10', 1.275, H_MID, 2.545, Z, 1.27, Z),
    wallBetween('w11', 1.27, H_MID, 1.27, Z, 0, Z),
    wallBetween('w12', 2.072, H_MID, 0, 2.251, 0, 0.179),
  ];
  const floors = [
    {
      identifier: 'f-1',
      dimensions: [X, Z, 0],
      transform: rigid(X / 2, Z / 2, 0, 0),
      polygonCorners: [
        [-X / 2, 0, -Z / 2],
        [X / 2, 0, -Z / 2],
        [X / 2, 0, Z / 2],
        [-X / 2, 0, Z / 2],
      ],
    },
  ];
  return {
    version: 1,
    identifier: 'struct-frag',
    walls,
    doors: [],
    windows: [],
    openings: [],
    objects: [{ category: { sofa: {} } }, { category: { chair: {} } }],
    floors,
    rooms: [{ identifier: 'room-1', walls, doors: [], windows: [], openings: [], objects: [], floors }],
  };
}

test('12면 조각 벽 회귀: 원본 summary.walls 12면 보존 + 중앙값·편차 안내(평균 3.87m · 중앙값 3.44m)', () => {
  const res = parseRoomPlanExport(JSON.stringify(fragmentedRoom()));
  assert.ok(res);
  const { summary, plan } = res;
  assert.equal(summary.walls.length, 12, '원본 벽 목록은 12면 그대로 보존');
  assert.ok(NEAR(summary.perimeterM, 12.46, 1e-3), `perimeterM=${summary.perimeterM}`);
  assert.ok(NEAR(summary.floorSqm, 4.617 * 2.43, 1e-4));
  assert.equal((summary.floorSqm / PYEONG).toFixed(1), '3.4');
  assert.ok(NEAR(summary.avgHeightM, 3.865, 1e-3), `avgHeightM=${summary.avgHeightM}`);
  assert.equal(medianOf([3.016, 3.44, 4.545, 3.44]), 3.44);
  assert.ok(NEAR(summary.medianHeightM, 3.44, 1e-9), `medianHeightM=${summary.medianHeightM}`);
  const sp = heightSpread(summary);
  assert.ok(sp);
  assert.ok(NEAR(sp.minM, 3.016, 1e-9) && NEAR(sp.maxM, 4.545, 1e-9) && NEAR(sp.spreadM, 1.529, 1e-9));
  const note = heightSpreadNote(summary);
  assert.equal(note, '높이가 벽마다 크게 달라요(최저 3.02m~최고 4.54m · 중앙값 3.44m)');
  // 치수 요약 문구에도 편차 안내가 들어간다
  assert.match(buildSummaryText(summary), /천장고 편차 큼: 최저 3\.02m ~ 최고 4\.54m · 중앙값 3\.44m/);
  // 2D 평면 세그먼트도 원본 12면 그대로
  assert.equal(plan.walls.length, 12);
});

test('heightSpread/heightSpreadNote: 높이가 고르면(편차 < 0.6m) 안내 없음 · medianHeightM 없는 예전 스캔도 walls 로 계산', () => {
  const { structure } = rectStructure();
  const sum = parseRoomPlanJson(JSON.stringify(structure));
  assert.ok(NEAR(sum.medianHeightM, 2.4, 1e-9));
  assert.equal(heightSpreadNote(sum), null);
  // 예전 저장 스캔처럼 medianHeightM 이 없어도 walls 의 높이로 계산한다
  const legacy = { ...sum, medianHeightM: undefined };
  assert.equal(heightSpreadNote(legacy), null);
  const frag = parseRoomPlanJson(JSON.stringify(fragmentedRoom()));
  const legacyFrag = { ...frag, medianHeightM: undefined };
  assert.equal(heightSpreadNote(legacyFrag), '높이가 벽마다 크게 달라요(최저 3.02m~최고 4.54m · 중앙값 3.44m)');
  assert.equal(HEIGHT_SPREAD_WARN_M, 0.6);
  assert.equal(heightSpreadNote({ ...sum, walls: [] }), null);
});

test('mergeCollinearWalls: 12면 조각 벽 → 일직선 4면(3,925 / 1,846 / 4,617 / 2,072)으로 합쳐진다', () => {
  const res = parseRoomPlanExport(JSON.stringify(fragmentedRoom()));
  assert.ok(res);
  const merged = mergeCollinearWalls(res.plan.walls);
  assert.equal(merged.length, 4);
  const lens = merged.map((w) => Math.round(w.lengthM * 1000)).sort((a, b) => a - b);
  assert.deepEqual(lens, [1846, 2072, 3925, 4617]);
  // 원본 배열은 건드리지 않는다
  assert.equal(res.plan.walls.length, 12);
  // 높이는 길이 가중 평균(북쪽 4면은 모두 4.545)
  const north = merged.find((w) => Math.abs(w.lengthM - 3.925) < 1e-6);
  assert.ok(north);
  assert.ok(NEAR(north.heightM, 4.545, 1e-6));
  // 인덱스는 조각 중 가장 앞 번호
  assert.equal(north.index, 1);
});

test('mergeCollinearWalls: 각도 10° 초과 · 간격 0.25m 초과 · 겹치는 직선은 합치지 않는다', () => {
  const mk = (idx, x1, z1, x2, z2, h = 2.4) => ({
    kind: 'wall',
    index: idx,
    x1,
    z1,
    x2,
    z2,
    lengthM: Math.hypot(x2 - x1, z2 - z1),
    heightM: h,
  });
  // 맞닿은 일직선 두 조각 → 합침 (높이는 길이 가중 평균)
  const joined = mergeCollinearWalls([mk(1, 0, 0, 1, 0, 4.5), mk(2, 1, 0, 1.5, 0, 3.4)]);
  assert.equal(joined.length, 1);
  assert.ok(NEAR(joined[0].lengthM, 1.5, 1e-9));
  assert.ok(NEAR(joined[0].heightM, (4.5 * 1 + 3.4 * 0.5) / 1.5, 1e-9));
  assert.equal(joined[0].index, 1);
  // 15° 꺾이면 합치지 않는다
  const deg15 = (15 * Math.PI) / 180;
  const bent = mergeCollinearWalls([mk(1, 0, 0, 1, 0), mk(2, 1, 0, 1 + Math.cos(deg15), Math.sin(deg15))]);
  assert.equal(bent.length, 2);
  // 끝점 간격 0.4m → 합치지 않는다
  const gapped = mergeCollinearWalls([mk(1, 0, 0, 1, 0), mk(2, 1.4, 0, 2, 0)]);
  assert.equal(gapped.length, 2);
  // 같은 직선 위에서 겹치면(중복·교차) 합치지 않는다
  const overlapping = mergeCollinearWalls([mk(1, 0, 0, 2, 0), mk(2, 1, 0, 2.5, 0)]);
  assert.equal(overlapping.length, 2);
  // 직각으로 만나면 합치지 않는다
  const corner = mergeCollinearWalls([mk(1, 0, 0, 1, 0), mk(2, 1, 0, 1, 1)]);
  assert.equal(corner.length, 2);
});

test('layoutFloorPlan(12면 조각 벽): 4면으로 그려지고 치수 라벨은 3.4평·서로 겹치지 않는다', () => {
  const res = parseRoomPlanExport(JSON.stringify(fragmentedRoom()));
  assert.ok(res);
  const W = 318;
  const H = 272;
  const lay = layoutFloorPlan(res.plan, { width: W, height: H, padding: 36, areaText: '3.4평' });
  assert.ok(lay);
  assert.equal(lay.walls.length, 4, '도면에는 합친 벽 4면만 그린다');
  const shown = lay.walls.filter((w) => !w.labelHidden);
  assert.equal(shown.length, 4, `보이는 치수 라벨: ${shown.map((w) => w.dimText).join(', ')}`);
  assert.deepEqual(shown.map((w) => w.dimText).sort(), ['1,846', '2,072', '3,925', '4,617']);
  // 면적 문구 상자
  assert.ok(lay.areaLabel && lay.areaLabel.text === '3.4평');
  const areaBox = { x0: lay.areaLabel.left, y0: lay.areaLabel.top, x1: lay.areaLabel.left + 68, y1: lay.areaLabel.top + 20 };
  const boxes = shown.map((w) => ({ x0: w.labelLeft, y0: w.labelTop, x1: w.labelLeft + 44, y1: w.labelTop + 14, text: w.dimText }));
  const hit = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  for (const b of boxes) {
    assert.equal(hit(b, areaBox), false, `${b.text} 라벨이 3.4평 문구와 겹침`);
  }
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      assert.equal(hit(boxes[i], boxes[j]), false, `${boxes[i].text} 와 ${boxes[j].text} 라벨이 겹침`);
    }
  }
  // 모든 라벨은 도면 상자 안
  for (const w of lay.walls) {
    assert.ok(w.labelLeft >= 0 && w.labelLeft + 44 <= W + 1e-9);
    assert.ok(w.labelTop >= 0 && w.labelTop + 14 <= H + 1e-9);
  }
});

test('layoutFloorPlan: 700mm 미만 짧은 벽·44px 미만 짧은 벽·면적 문구와 겹치는 라벨은 숨긴다', () => {
  // 4.617×2.43 방 + 북쪽에 붙은 500mm 돌출 벽(합쳐지지 않는 직각)
  const res = parseRoomPlanExport(JSON.stringify(fragmentedRoom()));
  assert.ok(res);
  const plan = {
    ...res.plan,
    walls: [
      ...res.plan.walls,
      { kind: 'wall', index: 13, x1: 0.5, z1: 0, x2: 0.5, z2: 0.5, lengthM: 0.5, heightM: 3.44 },
    ],
    minZ: 0,
    maxX: 4.617,
    maxZ: 2.43,
  };
  const lay = layoutFloorPlan(plan, { width: 318, height: 272, padding: 36, areaText: '3.4평' });
  assert.ok(lay);
  const stub = lay.walls.find((w) => Math.abs(w.lengthM - 0.5) < 1e-6);
  assert.ok(stub, '500mm 벽은 그려지되');
  assert.equal(stub.labelHidden, true, '700mm 미만 벽의 치수 라벨은 숨김');
  assert.equal(WALL_LABEL_MIN_LENGTH_M, 0.7);
  // 아주 작은 상자에서는 44px 미만이 되어 라벨이 숨는다
  const tiny = layoutFloorPlan(res.plan, { width: 120, height: 120, padding: 34, areaText: '3.4평' });
  assert.ok(tiny);
  for (const w of tiny.walls) {
    if (w.lengthM < WALL_LABEL_MIN_LENGTH_M || w.widthPx < 44) assert.equal(w.labelHidden, true);
  }
  // 작은 상자에서 눈에 보이는 라벨끼리도 겹치지 않는다
  const areaBox = { x0: tiny.areaLabel.left, y0: tiny.areaLabel.top, x1: tiny.areaLabel.left + 68, y1: tiny.areaLabel.top + 20 };
  const vis = tiny.walls.filter((w) => !w.labelHidden);
  const boxes = vis.map((w) => ({ x0: w.labelLeft, y0: w.labelTop, x1: w.labelLeft + 44, y1: w.labelTop + 14 }));
  const hit = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  for (const b of boxes) assert.equal(hit(b, areaBox), false, '작은 상자에서도 면적 문구와 겹치는 라벨 없음');
  for (let i = 0; i < boxes.length; i += 1)
    for (let j = i + 1; j < boxes.length; j += 1) assert.equal(hit(boxes[i], boxes[j]), false);
});
