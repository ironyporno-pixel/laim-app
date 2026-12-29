// 실행: node --experimental-strip-types --test tests/levels.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  GAUGE_MAX,
  GAUGE_MIN,
  TEMP_START,
  TEMP_TICKS,
  gaugePercent,
  levelOf,
  nextLevelInfo,
} from '../src/domain/levels.ts';
import { defaultApplyMessage } from '../src/domain/applyMessage.ts';

const NBSP = '\u00A0';

test('신뢰도 게이지 눈금은 등급 문턱 38·55·68·80 이다', () => {
  assert.deepEqual(TEMP_TICKS, [38, 55, 68, 80]);
});

test('gaugePercent: 35~85 구간을 0~100% 로 펼치고, 36.5 는 38 눈금 왼쪽에 온다', () => {
  assert.equal(gaugePercent(GAUGE_MIN), 0);
  assert.equal(gaugePercent(GAUGE_MAX), 100);
  assert.equal(gaugePercent(36.5), 3);
  assert.equal(gaugePercent(38), 6);
  assert.equal(gaugePercent(55), 40);
  assert.equal(gaugePercent(68), 66);
  assert.equal(gaugePercent(80), 90);
  // 36.5(3%) 와 38 눈금(6%) 이 떨어져 있어 기포가 눈금 위에 걸치지 않는다
  assert.ok(gaugePercent(38) - gaugePercent(36.5) >= 3);
  // 눈금이 막대 왼쪽에 몰리지 않는다 — 55·68·80 이 40%·66%·90% 로 퍼진다
  assert.ok(gaugePercent(55) > 30 && gaugePercent(68) > 60 && gaugePercent(80) > 85);
  // 범위 밖은 양끝으로 고정된다
  assert.equal(gaugePercent(0), 0);
  assert.equal(gaugePercent(99.9), 100);
});

test('nextLevelInfo: 베이직(36.5) 의 진행률은 0% 다 (예전처럼 36.5/38=96% 로 부풀리지 않는다)', () => {
  const info = nextLevelInfo({ temp: 36.5, completedJobs: 0, rehires: 0, tagsCount: 0 });
  assert.equal(info.current.key, 'rookie');
  assert.equal(info.next.key, 'standard');
  assert.equal(info.progress, 0);
  assert.equal(info.remaining.temp, 1.5);
  assert.equal(info.remaining.jobs, 2);
});

test('nextLevelInfo: 요약 문구는 한글만 쓰고, 항목 안쪽 공백은 줄바꿈 없는 공백(NBSP)이다', () => {
  const info = nextLevelInfo({ temp: 36.5, completedJobs: 0, rehires: 0, tagsCount: 0 });
  assert.equal(
    info.summary,
    `스탠다드까지 작업${NBSP}2건${NBSP}· 신뢰도${NBSP}1.5${NBSP}남았어요`,
  );
  assert.ok(!info.summary.includes('(Standard)'));
  assert.ok(!/[A-Za-z]/.test(info.summary), '영문 병기가 남아 있으면 안 된다');
  // 항목 안쪽('신뢰도 1.5')에는 일반 공백이 없어야 그 자리에서 줄이 바뀌지 않는다
  assert.ok(!info.summary.includes('신뢰도 '));
  assert.ok(!info.summary.includes('작업 '));
});

test('nextLevelInfo: 스탠다드 → 프로 진행률은 작업 2/8 과 신뢰도(38→55) 비율의 평균이다', () => {
  const info = nextLevelInfo({ temp: 38, completedJobs: 2, rehires: 0, tagsCount: 0 });
  assert.equal(info.current.key, 'standard');
  assert.equal(info.next.key, 'pro');
  assert.equal(info.progress, 0.125);
  assert.equal(info.summary, `프로까지 작업${NBSP}6건${NBSP}· 신뢰도${NBSP}17.0${NBSP}남았어요`);
});

test('nextLevelInfo: 최고 등급 문구에도 괄호 영문이 없다', () => {
  const info = nextLevelInfo({ temp: 85, completedJobs: 40, rehires: 5, tagsCount: 5 });
  assert.equal(info.current.key, 'grandmaster');
  assert.equal(info.next, null);
  assert.equal(info.summary, '최고 등급 그랜드마스터예요. 라임의 시그니처 배지가 붙어요.');
});

test('defaultApplyMessage: 경력 0년이면 0년차를 빼고, 경력이 있으면 년차를 넣는다', () => {
  const zero = defaultApplyMessage({
    processes: ['목공'],
    role: '건축가·설계자',
    careerYears: 0,
    name: '대표관리자',
  });
  assert.equal(zero, '안녕하세요! 목공 건축가·설계자 대표관리자입니다. 바로 출근 가능합니다.');
  assert.ok(!zero.includes('0년차'));

  const senior = defaultApplyMessage({
    processes: ['목공', '도배'],
    role: '반장/팀',
    careerYears: 12,
    name: '수공간 경민',
  });
  assert.equal(senior, '안녕하세요! 목공·도배 반장/팀 12년차 수공간 경민입니다. 바로 출근 가능합니다.');
});

test('levelOf: 시작 신뢰도 36.5 는 베이직, 38 + 작업 2건이면 스탠다드', () => {
  assert.equal(levelOf({ temp: 36.5, completedJobs: 0, rehires: 0, tagsCount: 0 }), 'rookie');
  assert.equal(levelOf({ temp: 38, completedJobs: 2, rehires: 0, tagsCount: 0 }), 'standard');
  assert.equal(TEMP_START, 36.5);
});
