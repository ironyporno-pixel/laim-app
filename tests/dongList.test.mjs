// 실행: node --experimental-strip-types --test tests/dongList.test.mjs
//
// 2027-01-01 동 목록 점검 — 앱 DONG_LIST(동 이름표)가 라이브 구인 공고(32곳)·laim-web DONG_LIST와 같은지 검사한다.
//  · seed.ts 는 '@/…' 별칭 import 가 있어 node 로 바로 못 읽으므로, DONG_LIST 배열 글자만 읽어 파싱한다.
//  · 기준표 EXPECTED 는 laim-web functions/_lib/domain.ts DONG_LIST(32곳)와 같은 순서·값이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { DONG_DISTRICTS, resolveDongNames } from '../src/domain/homeCommand.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const seedSrc = read('src/data/seed.ts');

/** 기준표 — laim-web functions/_lib/domain.ts DONG_LIST(32곳) · 2026-12-31 라이브 구인 공고 32개 동네 */
const EXPECTED = [
  ['jamsil', '잠실동', '송파구 잠실동', 37.5133, 127.1],
  ['garak', '가락동', '송파구 가락동', 37.4954, 127.1189],
  ['cheonho', '천호동', '강동구 천호동', 37.5385, 127.1235],
  ['seongnae', '성내동', '강동구 성내동', 37.53, 127.125],
  ['samsung', '삼성동', '강남구 삼성동', 37.5088, 127.0631],
  ['daechi', '대치동', '강남구 대치동', 37.4945, 127.0627],
  ['apgujeong', '압구정동', '강남구 압구정동', 37.5273, 127.029],
  ['yeoksam', '역삼동', '강남구 역삼동', 37.5006, 127.0366],
  ['banpo', '반포동', '서초구 반포동', 37.504, 127.004],
  ['sadang', '사당동', '동작구 사당동', 37.4766, 126.9816],
  ['hannam', '한남동', '용산구 한남동', 37.5345, 127.0037],
  ['hangangno', '한강로동', '용산구 한강로동', 37.5295, 126.9648],
  ['gongdeok', '공덕동', '마포구 공덕동', 37.5445, 126.9514],
  ['seogyo', '서교동', '마포구 서교동', 37.5559, 126.9237],
  ['yeouido', '여의도동', '영등포구 여의도동', 37.5216, 126.9241],
  ['gwancheol', '관철동', '종로구 관철동', 37.571, 126.985],
  ['seongsu', '성수동', '성동구 성수동', 37.5445, 127.056],
  ['gireum', '길음동', '성북구 길음동', 37.603, 127.025],
  ['sanggye', '상계동', '노원구 상계동', 37.66, 127.073],
  ['magok', '마곡동', '강서구 마곡동', 37.5601, 126.8294],
  ['bongcheon', '봉천동', '관악구 봉천동', 37.4822, 126.9418],
  ['jeongja', '정자동', '성남시 분당구 정자동', 37.366, 127.108],
  ['jayang', '자양동', '광진구 자양동', 37.5345, 127.0825],
  ['bangbae', '방배동', '서초구 방배동', 37.484, 126.992],
  ['dangsan', '당산동', '영등포구 당산동', 37.535, 126.902],
  ['hwagok', '화곡동', '강서구 화곡동', 37.541, 126.84],
  ['janghang', '장항동', '고양시 일산동구 장항동', 37.66, 126.775],
  ['yeongtong', '영통동', '수원시 영통구 영통동', 37.252, 127.055],
  ['jungdong', '중동', '부천시 원미구 중동', 37.503, 126.766],
  ['songdo', '송도동', '인천 연수구 송도동', 37.382, 126.656],
  ['pangyo', '판교동', '성남시 분당구 판교동', 37.394, 127.111],
  ['bupyeong', '부평동', '인천 부평구 부평동', 37.49, 126.723],
];

function parseDongList(src) {
  const m = /export const DONG_LIST: Dong\[\] = \[([\s\S]*?)\n\];/.exec(src);
  assert.ok(m, 'seed.ts 에서 DONG_LIST 배열을 찾지 못했습니다');
  const out = [];
  const re = /\{ id: '([^']+)', name: '([^']+)', fullName: '([^']+)', lat: (-?[\d.]+), lng: (-?[\d.]+) \}/g;
  for (const r of m[1].matchAll(re)) out.push([r[1], r[2], r[3], Number(r[4]), Number(r[5])]);
  return out;
}

test('DONG_LIST — 라이브 동네 32곳(laim-web DONG_LIST)과 id·이름·전체이름·좌표가 같다', () => {
  const got = parseDongList(seedSrc);
  assert.equal(got.length, 32);
  assert.deepEqual(got, EXPECTED);
});

test('DONG_LIST — id·이름 중복 없음 · fullName 은 동 이름으로 끝남 · 좌표는 한반도 범위', () => {
  const got = parseDongList(seedSrc);
  assert.equal(new Set(got.map((d) => d[0])).size, got.length, 'id 중복');
  assert.equal(new Set(got.map((d) => d[1])).size, got.length, '이름 중복');
  for (const [id, name, fullName, lat, lng] of got) {
    assert.ok(fullName.endsWith(name), `${id}: fullName('${fullName}')이 '${name}'로 끝나지 않음`);
    assert.ok(lat > 33 && lat < 39 && lng > 124 && lng < 132, `${id}: 좌표(${lat}, ${lng})가 한반도 밖`);
  }
  // 기존 22곳 뒤에 12-31 새 동네 10곳이 붙어 있다(순서 = laim-web 과 같음)
  assert.deepEqual(
    got.slice(22).map((d) => d[1]),
    ['자양동', '방배동', '당산동', '화곡동', '장항동', '영통동', '중동', '송도동', '판교동', '부평동'],
  );
});

test('DONG_DISTRICTS — 값은 모두 DONG_LIST 의 동 이름이고, DONG_LIST 32곳이 모두 어딘가에 들어 있다', () => {
  const names = parseDongList(seedSrc).map((d) => d[1]);
  const listed = new Set(names);
  const mapped = new Set();
  for (const [k, v] of Object.entries(DONG_DISTRICTS)) {
    for (const d of v) {
      assert.ok(listed.has(d), `DONG_DISTRICTS['${k}'] 의 '${d}' 가 DONG_LIST 에 없음`);
      mapped.add(d);
    }
  }
  const missing = names.filter((n) => !mapped.has(n));
  assert.deepEqual(missing, []);
});

test('resolveDongNames — 새 동네 10곳의 구·별칭 → 동 이름', () => {
  assert.deepEqual(resolveDongNames('서초'), ['반포동', '방배동']);
  assert.deepEqual(resolveDongNames('영등포'), ['여의도동', '당산동']);
  assert.deepEqual(resolveDongNames('강서'), ['마곡동', '화곡동']);
  assert.deepEqual(resolveDongNames('광진'), ['자양동']);
  assert.deepEqual(resolveDongNames('수원'), ['영통동']);
  assert.deepEqual(resolveDongNames('인천'), ['송도동', '부평동']);
  assert.deepEqual(resolveDongNames('부천'), ['중동']);
  assert.deepEqual(resolveDongNames('고양'), ['장항동']);
  assert.deepEqual(resolveDongNames('성남'), ['정자동', '판교동']);
  assert.deepEqual(resolveDongNames('분당'), ['정자동', '판교동']);

  for (const [raw, want] of [
    ['자양', '자양동'], ['방배', '방배동'], ['당산', '당산동'], ['화곡', '화곡동'], ['장항', '장항동'],
    ['영통', '영통동'], ['판교', '판교동'], ['부평', '부평동'], ['송도', '송도동'], ['중동', '중동'],
  ]) {
    assert.deepEqual(resolveDongNames(raw), [want], raw);
    assert.deepEqual(resolveDongNames(want), [want], want);
  }
});
