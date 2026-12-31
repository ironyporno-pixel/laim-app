// 실행: node --experimental-strip-types --test tests/toolsCatalog.test.mjs   (Node 22.11)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TOOL_CATALOG,
  TOOL_GRID_COLUMNS,
  TOOL_GROUPS,
  TOOL_GUIDE_STORAGE_KEY,
  TOOL_IDS,
  chunkRows,
  decodeCalcSeed,
  encodeCalcSeed,
  getTool,
  gridItemWidthPercent,
  groupedToolRows,
  guideLines,
  isGuideSeen,
  isSensorTool,
  isToolId,
  markGuideSeen,
  parseGuideSeen,
  serializeGuideSeen,
  shouldShowFirstGuide,
  toolFallbackNotice,
  toolRoutePath,
} from '../src/domain/toolsCatalog.ts';

const SEED = {
  source: 'scan',
  floorSqm: 56.2,
  wallSqm: 74.1,
  openingAreaSqm: 5.4,
  heightM: 2.35,
  perimeterM: 30.1,
  rectW: 8.4,
  rectD: 6.69,
  wallCount: 6,
  doors: 2,
  windows: 3,
  openings: 5,
  floorEstimated: false,
};

test('도구 카탈로그 — 24개 도구(New 3D·3D 라이다·360° 로드뷰·소음 측정기·채광·방위·높이·새 현장 도구 7종·출퇴근 알림 포함), id 중복 없음, 라벨·제목이 있다', () => {
  assert.equal(TOOL_CATALOG.length, 24);
  assert.equal(new Set(TOOL_IDS).size, 24);
  // 2026-12-31 대표님 「New 3D」 — 찍기·로드뷰·목록을 한 화면에 모은 새 도구
  assert.equal(getTool('new-3d').label, 'New 3D');
  assert.equal(getTool('new-3d').title, 'New 3D');
  assert.equal(getTool('new-3d').open, 'sheet');
  assert.equal(isToolId('new-3d'), true);
  assert.equal(toolRoutePath('new-3d'), '/tool/new-3d');
  assert.equal(isSensorTool('new-3d'), true);
  assert.equal(getTool('lidar3d').label, '3D 라이다');
  assert.equal(getTool('lidar3d').title, '3D 라이다');
  assert.equal(getTool('lidar3d').open, 'sheet');
  assert.equal(isToolId('lidar3d'), true);
  assert.equal(toolRoutePath('lidar3d'), '/tool/lidar3d');
  assert.equal(getTool('tour').label, '360° 로드뷰');
  assert.equal(getTool('tour').title, '360° 로드뷰');
  assert.equal(getTool('tour').open, 'sheet');
  assert.equal(getTool('noise').label, '소음 측정기');
  assert.equal(getTool('noise').title, '소음 측정기');
  assert.equal(getTool('noise').open, 'sheet');
  assert.equal(isToolId('noise'), true);
  assert.equal(toolRoutePath('noise'), '/tool/noise');
  assert.equal(getTool('sun').label, '채광·방위·높이');
  assert.equal(getTool('sun').title, '채광·방위·높이');
  assert.equal(getTool('sun').open, 'sheet');
  assert.equal(isToolId('sun'), true);
  assert.equal(toolRoutePath('sun'), '/tool/sun');
  // 2026-12-31 대표님 선택 새 현장 도구 7종
  const NEW_TOOLS = [
    ['pipemap', '배관·전선 지도'],
    ['defect', '하자 검수'],
    ['receipt', '영수증 지출'],
    ['bolt', '볼트 규격 체커'],
    ['counter', '자재 카운터'],
    ['bubble', '물방울 수평계'],
    ['magnet', '금속 탐지기'],
    ['geofence', '출퇴근 알림'],
  ];
  // 32번 현장 출퇴근 지오펜스 자동 알림 — 그리드 이름 규칙(8자 이하)에 맞춰 「출퇴근 알림」으로 짧게
  assert.equal(getTool('geofence').open, 'sheet');
  assert.equal(toolRoutePath('geofence'), '/tool/geofence');
  assert.equal(getTool('geofence').guide.first.length, 2);
  assert.ok(getTool('geofence').guide.manual.some((l) => l.includes('지오펜스')));
  for (const [id, label] of NEW_TOOLS) {
    assert.equal(getTool(id).label, label);
    assert.equal(getTool(id).title, label);
    assert.equal(getTool(id).open, 'sheet');
    assert.equal(isToolId(id), true);
    assert.equal(toolRoutePath(id), `/tool/${id}`);
  }
  for (const t of TOOL_CATALOG) {
    assert.ok(t.label.length > 0 && t.label.length <= 8, `짧은 이름: ${t.label}`);
    assert.ok(t.title.length > 0);
    assert.ok(t.open === 'sheet' || t.open === 'route');
    // 그리드 이름과 화면 제목은 한 가지 이름으로 통일한다 (이중 표기 금지)
    assert.equal(t.title, t.label, `${t.id} title/label 불일치`);
  }
});

test('두 묶음 — 위: 카메라·센서 계기 19개(New 3D·새 도구 7종·출퇴근 알림 포함), 아래: 계산·기록 5개', () => {
  assert.deepEqual(
    TOOL_GROUPS.map((g) => g.id),
    ['sensor', 'calc'],
  );
  const sensor = TOOL_GROUPS.find((g) => g.id === 'sensor');
  const calc = TOOL_GROUPS.find((g) => g.id === 'calc');
  assert.deepEqual(
    [...sensor.items],
    ['new-3d', 'scan', 'lidar3d', 'ruler', 'level', 'stud', 'mapping', 'docscan', 'tour', 'noise', 'sun', 'pipemap', 'defect', 'receipt', 'bolt', 'counter', 'bubble', 'magnet', 'geofence'],
  );
  assert.deepEqual([...calc.items], ['pay', 'unit', 'stair', 'tile', 'calc']);
  // 모든 도구가 정확히 한 묶음에만 들어간다
  const all = [...sensor.items, ...calc.items].sort();
  assert.deepEqual(all, [...TOOL_IDS].sort());
  for (const id of sensor.items) assert.equal(isSensorTool(id), true);
  for (const id of calc.items) assert.equal(isSensorTool(id), false);
});

test('그리드 줄 나누기 — 2열 기본, 카메라·센서 19개는 2×9+1, 계산·기록 5개는 2·2·1', () => {
  assert.equal(TOOL_GRID_COLUMNS, 2);
  assert.deepEqual(chunkRows([1, 2, 3, 4, 5]), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunkRows([1, 2, 3, 4], 3), [[1, 2, 3], [4]]);
  assert.deepEqual(chunkRows([], 2), []);
  assert.deepEqual(chunkRows([1, 2], 0), [[1], [2]]);

  const groups = groupedToolRows();
  assert.equal(groups.length, 2);
  assert.deepEqual(
    groups.map((g) => g.rows.map((r) => r.length)),
    [
      [2, 2, 2, 2, 2, 2, 2, 2, 2, 1],
      [2, 2, 1],
    ],
  );
  // New 3D 가 맨 앞(첫 칸) — 대표님이 새 도구를 바로 찾아 보실 수 있게
  assert.equal(groups[0].rows[0][0].id, 'new-3d');
  assert.equal(groups[0].rows[0][1].id, 'scan');
  assert.equal(groups[0].rows[1][0].id, 'lidar3d');
  assert.equal(groups[0].rows[1][1].id, 'ruler');
  assert.equal(groups[0].rows[2][1].id, 'stud');
  assert.equal(groups[0].rows[3][0].id, 'mapping');
  assert.equal(groups[0].rows[3][1].id, 'docscan');
  assert.equal(groups[0].rows[4][0].id, 'tour');
  assert.equal(groups[0].rows[4][1].id, 'noise');
  assert.equal(groups[0].rows[5][0].id, 'sun');
  assert.equal(groups[0].rows[5][1].id, 'pipemap');
  assert.equal(groups[0].rows[6][0].id, 'defect');
  assert.equal(groups[0].rows[6][1].id, 'receipt');
  assert.equal(groups[0].rows[7][0].id, 'bolt');
  assert.equal(groups[0].rows[7][1].id, 'counter');
  assert.equal(groups[0].rows[8][0].id, 'bubble');
  assert.equal(groups[0].rows[8][1].id, 'magnet');
  assert.equal(groups[0].rows[9].length, 1);
  assert.equal(groups[0].rows[9][0].id, 'geofence');
  assert.equal(groups[1].rows[0][0].id, 'pay');
  assert.equal(gridItemWidthPercent(2), '50%');
  assert.equal(gridItemWidthPercent(4), '25%');
});

test('id 판별과 경로 — 각재 찾기는 전용 라우트, 나머지는 /tool/[id]', () => {
  assert.equal(isToolId('scan'), true);
  assert.equal(isToolId('stud'), true);
  assert.equal(isToolId('nope'), false);
  assert.equal(isToolId(null), false);
  assert.equal(isToolId(3), false);
  assert.equal(getTool('scan').title, '3D 스캔');
  assert.equal(toolRoutePath('stud'), '/stud-finder');
  assert.equal(toolRoutePath('calc'), '/tool/calc');
  assert.equal(toolRoutePath('level'), '/tool/level');
  assert.equal(toolRoutePath('docscan'), '/tool/docscan');
  assert.equal(getTool('docscan').label, '문서 스캔');
  assert.equal(getTool('docscan').open, 'sheet');
});

test('설명서 문구 — 처음 안내는 2줄(무엇 + 시작 한 줄), 설명서는 4~8줄 + 주의 한 줄', () => {
  for (const t of TOOL_CATALOG) {
    const first = t.guide.first;
    const manual = t.guide.manual;
    assert.equal(first.length, 2, `${t.id} first ${first.length}줄`);
    assert.ok(manual.length >= 4 && manual.length <= 8, `${t.id} manual ${manual.length}줄`);
    assert.ok(t.guide.caution.trim().length > 0, `${t.id} caution`);
    for (const line of [...first, ...manual]) assert.ok(line.trim().length > 0);
    // 개발 용어·중복 안내 문구가 남아 있지 않다
    for (const line of [...first, ...manual, t.guide.caution]) {
      assert.ok(!/빌드\s*\d+/.test(line), `${t.id} 빌드 표기: ${line}`);
      assert.ok(!line.includes('사용법 탭에'), `${t.id} 중복 안내: ${line}`);
    }
    // 처음 안내와 설명서가 완전히 같은 문구는 아니다 (처음은 짧게, 설명서는 자세히)
    assert.notDeepEqual(first, manual);
  }
  // 모든 도구의 처음 안내 첫 줄은 서로 다르다
  const heads = TOOL_CATALOG.map((t) => t.guide.first[0]);
  assert.equal(new Set(heads).size, heads.length);

  const g = guideLines('level', 'manual');
  assert.equal(g.title, '카메라 레벨');
  assert.equal(g.lines.length, getTool('level').guide.manual.length);
  // 원본 배열을 바꿔도 카탈로그는 그대로
  g.lines.push('x');
  assert.equal(getTool('level').guide.manual.length, 5);
});

test("'본 도구' 저장 — 깨진 값은 빈 맵, 아는 도구의 true 만 남긴다", () => {
  assert.equal(TOOL_GUIDE_STORAGE_KEY, 'laim:tool-guides:v1');
  assert.deepEqual(parseGuideSeen(null), {});
  assert.deepEqual(parseGuideSeen(''), {});
  assert.deepEqual(parseGuideSeen('not json'), {});
  assert.deepEqual(parseGuideSeen('[]'), {});
  assert.deepEqual(parseGuideSeen('"scan"'), {});
  assert.deepEqual(parseGuideSeen('{"scan":true,"pay":false,"zzz":true,"unit":"yes"}'), { scan: true });

  assert.equal(serializeGuideSeen({ scan: true, zzz: true }), '{"scan":true}');
  assert.equal(serializeGuideSeen({}), '{}');
  // 저장 → 다시 읽기 왕복
  const round = parseGuideSeen(serializeGuideSeen({ level: true, calc: true }));
  assert.deepEqual(round, { level: true, calc: true });
});

test('처음 안내 판정 — 읽기 전(null)엔 안 띄우고, 도구별로 한 번만', () => {
  assert.equal(shouldShowFirstGuide(null, 'scan'), false);
  assert.equal(shouldShowFirstGuide({}, 'scan'), true);
  assert.equal(isGuideSeen({}, 'scan'), false);

  const before = {};
  const after = markGuideSeen(before, 'scan');
  assert.deepEqual(before, {}); // 원본 유지
  assert.deepEqual(after, { scan: true });
  assert.equal(shouldShowFirstGuide(after, 'scan'), false);
  assert.equal(shouldShowFirstGuide(after, 'calc'), true);

  const after2 = markGuideSeen(after, 'calc');
  assert.deepEqual(after2, { scan: true, calc: true });
  assert.equal(isGuideSeen(after2, 'calc'), true);
  assert.equal(isGuideSeen(null, 'scan'), false);
  assert.deepEqual(markGuideSeen(null, 'tile'), { tile: true });
});

test('3D 스캔 → 물량 계산 넘김 값 — 인코딩 왕복, 깨진 값은 null', () => {
  const raw = encodeCalcSeed(SEED);
  assert.deepEqual(decodeCalcSeed(raw), SEED);
  assert.deepEqual(decodeCalcSeed([raw]), SEED);
  assert.equal(decodeCalcSeed(undefined), null);
  assert.equal(decodeCalcSeed(''), null);
  assert.equal(decodeCalcSeed('{'), null);
  assert.equal(decodeCalcSeed('[]'), null);
  assert.equal(decodeCalcSeed(JSON.stringify({ ...SEED, source: 'manual' })), null);
  assert.equal(decodeCalcSeed(JSON.stringify({ ...SEED, floorSqm: 'x' })), null);
  assert.equal(decodeCalcSeed(JSON.stringify({ ...SEED, floorEstimated: 0 })), null);
  const { perimeterM: _drop, ...missing } = SEED;
  assert.equal(decodeCalcSeed(JSON.stringify(missing)), null);
});

test('기기 지원 안내 — 계산 도구는 어디서나, 카메라·센서 도구는 웹·미지원에서 짧은 안내', () => {
  const web = { platform: 'web', walkNative: false, arSupported: false };
  const iosFull = { platform: 'ios', walkNative: true, arSupported: true };
  const iosOld = { platform: 'ios', walkNative: false, arSupported: true };
  const iosNoAr = { platform: 'ios', walkNative: true, arSupported: false };

  // 계산·기록 도구는 웹에서도 그대로 동작 — 안내 없음
  for (const id of ['pay', 'unit', 'stair', 'tile', 'calc']) {
    assert.equal(toolFallbackNotice(id, web), null, id);
    assert.equal(toolFallbackNotice(id, iosFull), null, id);
  }

  // 3D 스캔: 웹·안드로이드 → 안내 + 치수 직접 입력(물량 계산)으로 이어짐 / iOS → 없음
  const scanWeb = toolFallbackNotice('scan', web);
  assert.equal(scanWeb.title, '이 기기에서는 카메라·센서를 쓸 수 없어요');
  assert.equal(scanWeb.manualTool, 'calc');
  assert.ok(scanWeb.manualLabel.includes('치수 직접'));
  assert.equal(toolFallbackNotice('scan', { platform: 'android' }).manualTool, 'calc');
  assert.equal(toolFallbackNotice('scan', iosFull), null);

  // AR 줄자: 네이티브(빌드 21+) 또는 AR 미지원 → 안내, 모두 되면 없음
  for (const env of [web, iosOld, iosNoAr]) {
    const f = toolFallbackNotice('ruler', env);
    assert.ok(f, JSON.stringify(env));
    assert.equal(f.manualTool, 'calc');
  }
  assert.equal(toolFallbackNotice('ruler', iosFull), null);

  // 카메라 레이저 레벨 · 각재 찾기: 웹만 안내(휴대폰 앱에선 각 화면이 직접 처리)
  assert.equal(toolFallbackNotice('level', web).manualTool, null);
  assert.equal(toolFallbackNotice('level', iosFull), null);
  assert.equal(toolFallbackNotice('stud', web).manualTool, null);
  assert.equal(toolFallbackNotice('stud', iosFull), null);

  // 프로젝터 매핑은 웹에서도 사진 업로드·패턴·4점 핀이 돌아가므로 막지 않는다
  assert.equal(toolFallbackNotice('mapping', web), null);

  // 문서 스캔(빌드 23+): 웹·안드로이드 → 안내(수동 입력길 없음) / iOS → 없음(화면이 빌드·권한을 직접 안내)
  const docWeb = toolFallbackNotice('docscan', web);
  assert.ok(docWeb);
  assert.equal(docWeb.title, '이 기기에서는 카메라·센서를 쓸 수 없어요');
  assert.equal(docWeb.manualTool, null);
  assert.ok(toolFallbackNotice('docscan', { platform: 'android' }));
  assert.equal(toolFallbackNotice('docscan', iosFull), null);
  assert.equal(toolFallbackNotice('docscan', iosOld), null);

  // 360° 로드뷰(사진 촬영·앨범): 웹만 안내 / 아이폰 앱은 그대로
  const tourWeb = toolFallbackNotice('tour', web);
  assert.ok(tourWeb);
  assert.equal(tourWeb.manualTool, null);
  assert.equal(toolFallbackNotice('tour', iosFull), null);
  assert.equal(toolFallbackNotice('tour', { platform: 'android' }), null);

  // 소음 측정기(마이크): 웹만 안내 / 아이폰 앱은 그대로
  const noiseWeb = toolFallbackNotice('noise', web);
  assert.ok(noiseWeb);
  assert.equal(noiseWeb.manualTool, null);
  assert.equal(toolFallbackNotice('noise', iosFull), null);
  assert.equal(toolFallbackNotice('noise', { platform: 'android' }), null);

  // 채광·방위·높이: 센서가 없어도 수동 방위 + 서울 기준 계산으로 동작 — 어디서도 막지 않는다
  assert.equal(toolFallbackNotice('sun', web), null);
  assert.equal(toolFallbackNotice('sun', iosFull), null);
  assert.equal(toolFallbackNotice('sun', { platform: 'android' }), null);

  // 2026-12-31 새 도구 7종: 사진 고르기(웹 파일 선택)·직접 입력·센서 없음 안내를 화면이 직접 처리 — 어디서도 막지 않는다
  for (const id of ['pipemap', 'defect', 'receipt', 'bolt', 'counter', 'bubble', 'magnet']) {
    assert.equal(toolFallbackNotice(id, web), null, id);
    assert.equal(toolFallbackNotice(id, iosFull), null, id);
    assert.equal(toolFallbackNotice(id, { platform: 'android' }), null, id);
    assert.equal(isSensorTool(id), true, id);
  }

  // 출퇴근 알림(지오펜스): 화면이 웹·구형 빌드 안내를 직접 하므로 어디서도 막지 않는다
  assert.equal(toolFallbackNotice('geofence', web), null);
  assert.equal(toolFallbackNotice('geofence', iosFull), null);
  assert.equal(toolFallbackNotice('geofence', { platform: 'android' }), null);
  assert.equal(isSensorTool('geofence'), true);

  // New 3D: 찍을 수 없는 기기에서도 화면(목록)은 열어야 하므로 어디서도 막지 않는다 — 화면이 한 줄로 안내
  for (const env of [web, iosFull, iosOld, { platform: 'android' }]) {
    assert.equal(toolFallbackNotice('new-3d', env), null, JSON.stringify(env));
  }
});

test('3D 라이다 — 새 도구: 카메라·센서 묶음, iOS 앱은 안내 없음, 웹·안드로이드는 안내 + 치수 직접 입력 길', () => {
  const web = { platform: 'web', walkNative: false, arSupported: false };
  const iosFull = { platform: 'ios', walkNative: true, arSupported: true };
  assert.equal(toolFallbackNotice('lidar3d', iosFull), null);
  assert.equal(toolFallbackNotice('lidar3d', { platform: 'ios', walkNative: true, arSupported: false }), null);
  const webNotice = toolFallbackNotice('lidar3d', web);
  assert.ok(webNotice);
  assert.equal(webNotice.manualTool, 'calc');
  assert.ok(toolFallbackNotice('lidar3d', { platform: 'android' }));
  assert.equal(isSensorTool('lidar3d'), true);
  // 설명서 — 폰 안에서 만든다 · 서버 요금 없음 · LiDAR 없는 기기 안내가 들어 있다
  const guide = getTool('lidar3d').guide;
  assert.ok(guide.first.some((l) => l.includes('폰 안')));
  assert.ok(guide.manual.some((l) => l.includes('요금이 없어요')));
  assert.ok(guide.manual.some((l) => l.includes('사진 모드로 스캔돼요')));
  assert.ok(guide.manual.some((l) => l.includes('AR로 보기')));
  assert.ok(guide.manual.some((l) => l.includes('링크 공유')));
});
