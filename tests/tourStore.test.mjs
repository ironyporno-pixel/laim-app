// 실행: node --experimental-strip-types --test tests/tourStore.test.mjs
// 360° 로드뷰 투어 순수 함수(src/domain/tourStore.ts) 단위 테스트
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TOUR_DEFAULT_STOPS,
  TOUR_FLOORS,
  TOUR_MAX_TOURS,
  TOUR_SHOOT_TIP,
  TOUR_STORE_KEY,
  TOUR_STORE_VERSION,
  addLink,
  addSpot,
  checklistItems,
  classifyPhotoAspect,
  countLinks,
  createTour,
  deserializeTours,
  formatTourDate,
  formatTourName,
  isLoopPhotoType,
  nextSuggestedStop,
  normalizeYaw,
  removeLink,
  removeSpot,
  removeTour,
  serializeTours,
  sortedSpots,
  suggestSpotName,
  suggestionLine,
  uniqueSpotName,
  updateSpot,
  updateTour,
  yawDelta,
  yawFraction,
} from '../src/domain/tourStore.ts';

const NOW = new Date(2026, 11, 28, 16, 40);

function withTours() {
  const { list, tour } = createTour([], { name: '잠실 17평', now: NOW, id: 'tour-1' });
  return { list, tour };
}

function withSpot(list, tourId, name, extra = {}) {
  return addSpot(list, tourId, {
    name,
    photoUri: `file:///doc/laim-tours/${name}.jpg`,
    width: 4000,
    height: 2000,
    now: NOW,
    ...extra,
  });
}

test('상수 — 저장 키·버전·층 칩·기본 촬영 순서', () => {
  assert.equal(TOUR_STORE_KEY, 'laim:tours:v1');
  assert.equal(TOUR_STORE_VERSION, 1);
  assert.equal(TOUR_MAX_TOURS, 20);
  assert.deepEqual([...TOUR_FLOORS], ['지하', '1층', '2층', '3층', '옥상', '계단실']);
  assert.deepEqual([...TOUR_DEFAULT_STOPS], ['현관', '거실', '주방', '방 1', '방 2', '욕실', '베란다', '계단']);
  assert.ok(TOUR_SHOOT_TIP.includes('한 바퀴'));
  assert.equal(formatTourName(NOW), '현장 투어 12/28 16:40');
  assert.equal(formatTourDate(NOW.toISOString()), '12/28 16:40');
  assert.equal(formatTourDate('nope'), '');
});

test('각도 — 0~360 정리와 가장 짧은 차이', () => {
  assert.equal(normalizeYaw(0), 0);
  assert.equal(normalizeYaw(360), 0);
  assert.equal(normalizeYaw(-90), 270);
  assert.equal(normalizeYaw(725), 5);
  assert.equal(normalizeYaw(Number.NaN), 0);
  assert.equal(yawDelta(350, 10), 20);
  assert.equal(yawDelta(10, 350), -20);
  assert.equal(yawDelta(0, 180), 180);
  assert.equal(yawDelta(90, 90), 0);
  assert.equal(yawFraction(90), 0.25);
  assert.equal(yawFraction(360), 0);
});

test('사진 종류 판별 — 2:1 은 360°, 가로로 아주 긴 사진은 파노라마, 나머지는 일반', () => {
  assert.equal(classifyPhotoAspect(4000, 2000), 'equirect');
  assert.equal(classifyPhotoAspect(5760, 2880), 'equirect');
  assert.equal(classifyPhotoAspect(9000, 2400), 'pano');
  assert.equal(classifyPhotoAspect(4032, 3024), 'photo');
  assert.equal(classifyPhotoAspect(4032, 2268), 'photo'); // 16:9
  assert.equal(classifyPhotoAspect(undefined, 2000), 'photo');
  assert.equal(classifyPhotoAspect(4000, 0), 'photo');
  assert.equal(isLoopPhotoType('equirect'), true);
  assert.equal(isLoopPhotoType('pano'), true);
  assert.equal(isLoopPhotoType('photo'), false);
});

test('투어 만들기·이름 바꾸기·지우기 — 최신순, 최대 개수 유지', () => {
  const a = createTour([], { name: '  ', now: NOW });
  assert.equal(a.tour.name, '현장 투어 12/28 16:40');
  assert.equal(a.list.length, 1);

  const b = createTour(a.list, { name: '  송파  19평 ', now: NOW });
  assert.equal(b.tour.name, '송파  19평');
  assert.equal(b.list[0].id, b.tour.id); // 새 투어가 맨 앞
  assert.equal(b.list.length, 2);

  const renamed = updateTour(b.list, b.tour.id, { name: '송파 19평 3층' });
  assert.equal(renamed.tour.name, '송파 19평 3층');
  assert.equal(renamed.list.find((t) => t.id === b.tour.id).name, '송파 19평 3층');

  const removed = removeTour(renamed.list, b.tour.id);
  assert.equal(removed.list.length, 1);
  assert.equal(removeTour(removed.list, 'nope').removed, null);

  let many = [];
  for (let i = 0; i < TOUR_MAX_TOURS + 3; i += 1) many = createTour(many, { name: `투어 ${i}`, now: NOW }).list;
  assert.equal(many.length, TOUR_MAX_TOURS);
  assert.equal(many[0].name, `투어 ${TOUR_MAX_TOURS + 2}`);
});

test('지점 추가 — 다음 순서 이름을 제안하고, 직접 이름·층·사진 종류를 받는다', () => {
  const { list: l0 } = withTours();
  const s1 = withSpot(l0, 'tour-1', '');
  assert.equal(s1.spot.name, '현관');
  assert.equal(s1.spot.floor, '');
  assert.equal(s1.spot.photoType, 'equirect');
  assert.equal(s1.spot.order, 0);

  const s2 = withSpot(s1.list, 'tour-1', '', { floor: '1층' });
  assert.equal(s2.spot.name, '거실');
  assert.equal(s2.spot.floor, '1층');

  const s3 = withSpot(s2.list, 'tour-1', '거실');
  assert.equal(s3.spot.name, '거실 2'); // 겹치면 번호

  const s4 = withSpot(s3.list, 'tour-1', '', { width: 4032, height: 3024 });
  assert.equal(s4.spot.name, '주방'); // 제안 순서는 거실 다음
  assert.equal(s4.spot.photoType, 'photo');

  assert.equal(s4.tour.spots.length, 4);
  assert.equal(sortedSpots(s4.tour).map((s) => s.name).join(','), '현관,거실,거실 2,주방');
  assert.equal(uniqueSpotName(s4.tour, '현관'), '현관 2');
  assert.equal(addSpot(s4.list, 'no-tour', { photoUri: 'x' }).spot, null);
  assert.equal(addSpot(s4.list, 'tour-1', { photoUri: '' }).spot?.name, '방 1');
});

test('촬영 지점 코치 — 다음에 찍을 곳, 체크리스트, 다 찍으면 직접 이름 안내', () => {
  const { list: l0, tour } = withTours();
  assert.equal(nextSuggestedStop(tour), '현관');
  assert.equal(suggestSpotName(tour), '현관');
  assert.ok(suggestionLine(tour).includes('이제 현관 자리에'));
  assert.deepEqual(
    checklistItems(tour).map((it) => it.done),
    [false, false, false, false, false, false, false, false],
  );

  // '주방'을 먼저 찍어도 다음 제안은 순서상 '현관'
  const a = withSpot(l0, 'tour-1', '주방');
  assert.equal(nextSuggestedStop(a.tour), '현관');
  assert.ok(suggestionLine(a.tour).includes('현관'));

  const b = withSpot(a.list, 'tour-1', '');
  assert.equal(b.spot.name, '현관');
  assert.equal(nextSuggestedStop(b.tour), '거실');

  const items = checklistItems(b.tour);
  assert.equal(items.find((it) => it.name === '주방').done, true);
  assert.equal(items.find((it) => it.name === '거실').done, false);
  assert.equal(items.find((it) => it.name === '주방').spotId, a.spot.id);

  // 직접 이름 붙인 지점은 체크리스트 끝에 붙는다
  const c = withSpot(b.list, 'tour-1', '드레스룸');
  const items2 = checklistItems(c.tour);
  assert.equal(items2[items2.length - 1].name, '드레스룸');
  assert.equal(items2[items2.length - 1].done, true);

  // 기본 지점을 다 찍으면 완료 안내
  let list = c.list;
  for (const name of TOUR_DEFAULT_STOPS) {
    if (!checklistItems(list.find((t) => t.id === 'tour-1')).find((it) => it.name === name).done) {
      list = withSpot(list, 'tour-1', name).list;
    }
  }
  const done = list.find((t) => t.id === 'tour-1');
  assert.equal(nextSuggestedStop(done), null);
  assert.ok(suggestionLine(done).includes('기본 지점은 다 찍었어요'));
  assert.ok(suggestSpotName(done).startsWith('지점 '));
});

test('지점 수정·삭제 — 이름·층 바꾸기, 지우면 그 지점으로 가던 화살표도 정리', () => {
  const { list: l0 } = withTours();
  const a = withSpot(l0, 'tour-1', '현관');
  const b = withSpot(a.list, 'tour-1', '거실');
  const c = withSpot(b.list, 'tour-1', '주방');

  const up = updateSpot(c.list, 'tour-1', b.spot.id, { name: '거실', floor: '2층' });
  assert.equal(up.spot.floor, '2층');
  assert.equal(up.spot.name, '거실');

  const linked1 = addLink(c.list, 'tour-1', a.spot.id, { toSpotId: b.spot.id, yawDeg: 30, bidirectional: true });
  const linked2 = addLink(linked1.list, 'tour-1', a.spot.id, { toSpotId: c.spot.id, yawDeg: 120 });
  assert.equal(countLinks(linked2.tour), 3);

  const del = removeSpot(linked2.list, 'tour-1', b.spot.id);
  assert.equal(del.tour.spots.length, 2);
  assert.equal(countLinks(del.tour), 1); // 현관 → 주방만 남는다
  assert.equal(del.tour.spots.find((s) => s.id === a.spot.id).links[0].toSpotId, c.spot.id);
  assert.equal(removeSpot(del.list, 'tour-1', 'nope').removed, null);
});

test('화살표 연결 — 같은 방향·양방향·같은 지점 덮어쓰기·잘못된 대상 거부', () => {
  const { list: l0 } = withTours();
  const a = withSpot(l0, 'tour-1', '현관');
  const b = withSpot(a.list, 'tour-1', '거실');

  const one = addLink(b.list, 'tour-1', a.spot.id, { toSpotId: b.spot.id, yawDeg: 400 });
  assert.equal(one.added, true);
  const link = one.tour.spots.find((s) => s.id === a.spot.id).links[0];
  assert.equal(link.yawDeg, 40);
  assert.equal(link.label, '거실');
  assert.equal(one.tour.spots.find((s) => s.id === b.spot.id).links.length, 0);

  // 같은 지점으로 다시 놓으면 새 화살표를 더하지 않고 방향만 바꾼다
  const moved = addLink(one.list, 'tour-1', a.spot.id, { toSpotId: b.spot.id, yawDeg: 75, label: '거실 쪽' });
  const links = moved.tour.spots.find((s) => s.id === a.spot.id).links;
  assert.equal(links.length, 1);
  assert.equal(links[0].yawDeg, 75);
  assert.equal(links[0].label, '거실 쪽');

  // 양방향 — 반대쪽 지점에 180° 뒤 화살표가 생긴다
  const both = addLink(moved.list, 'tour-1', a.spot.id, { toSpotId: b.spot.id, yawDeg: 300, bidirectional: true });
  const backLinks = both.tour.spots.find((s) => s.id === b.spot.id).links;
  assert.equal(backLinks.length, 1);
  assert.equal(backLinks[0].toSpotId, a.spot.id);
  assert.equal(backLinks[0].yawDeg, 120);
  assert.equal(backLinks[0].label, '현관');

  // 자기 자신·없는 지점
  assert.equal(addLink(both.list, 'tour-1', a.spot.id, { toSpotId: a.spot.id, yawDeg: 0 }).added, false);
  assert.equal(addLink(both.list, 'tour-1', a.spot.id, { toSpotId: 'nope', yawDeg: 0 }).added, false);
  assert.equal(addLink(both.list, 'nope', a.spot.id, { toSpotId: b.spot.id, yawDeg: 0 }).added, false);

  // 화살표 빼기
  const rm = removeLink(both.list, 'tour-1', a.spot.id, links[0].id);
  assert.equal(rm.removed, true);
  assert.equal(rm.tour.spots.find((s) => s.id === a.spot.id).links.length, 0);
  assert.equal(removeLink(rm.list, 'tour-1', a.spot.id, links[0].id).removed, false);
});

test('저장 → 불러오기 왕복, 깨진 값·없는 지점 화살표는 걸러 낸다', () => {
  const { list: l0 } = withTours();
  const a = withSpot(l0, 'tour-1', '현관', { floor: '1층' });
  const b = withSpot(a.list, 'tour-1', '거실', { width: 9000, height: 2400 });
  assert.equal(b.spot.photoType, 'pano');
  const linked = addLink(b.list, 'tour-1', a.spot.id, { toSpotId: b.spot.id, yawDeg: 90, bidirectional: true });

  const raw = serializeTours(linked.list);
  const back = deserializeTours(raw);
  assert.equal(back.length, 1);
  assert.equal(back[0].name, '잠실 17평');
  assert.equal(back[0].spots.length, 2);
  assert.equal(back[0].spots[0].links[0].yawDeg, 90);
  assert.equal(back[0].spots[1].floor, '');
  assert.equal(back[0].spots[1].photoType, 'pano');

  assert.deepEqual(deserializeTours(null), []);
  assert.deepEqual(deserializeTours(''), []);
  assert.deepEqual(deserializeTours('not json'), []);
  assert.deepEqual(deserializeTours('[]'), []);
  assert.deepEqual(deserializeTours(JSON.stringify({ version: 99, tours: [] })), []);
  assert.deepEqual(deserializeTours(JSON.stringify({ version: 1, tours: 'x' })), []);

  // 깨진 항목·중복 id·떠 있는 화살표 정리
  const messy = JSON.stringify({
    version: 1,
    tours: [
      null,
      { id: 't1', name: '', spots: [
        { id: 's1', name: '현관', photoUri: 'file:///a.jpg', photoType: 'weird', floor: '99층', order: 3,
          links: [{ id: 'l1', toSpotId: 'gone', yawDeg: 10 }, { id: 'l2', toSpotId: 's1', yawDeg: 10 }, { id: 'l3', toSpotId: 's2', yawDeg: -30, label: ' 거실 ' }] },
        { id: 's2', name: '거실', photoUri: 'file:///b.jpg', photoType: 'equirect', links: [] },
        { id: 'bad' },
      ] },
      { id: 't1', name: '중복' },
    ],
  });
  const parsed = deserializeTours(messy);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].name, '현장 투어 1');
  assert.equal(parsed[0].spots.length, 2);
  assert.equal(parsed[0].spots[0].name, '현관');
  assert.equal(parsed[0].spots[0].name, '현관');
  assert.equal(parsed[0].spots[0].photoType, 'photo');
  assert.equal(parsed[0].spots[0].floor, '');
  assert.equal(parsed[0].spots[0].links.length, 1);
  assert.equal(parsed[0].spots[0].links[0].toSpotId, 's2');
  assert.equal(parsed[0].spots[0].links[0].yawDeg, 330);
  assert.equal(parsed[0].spots[0].links[0].label, '거실');
  assert.equal(parsed[0].spots[1].name, '거실');
});
