import test from 'node:test';
import assert from 'node:assert/strict';

import { buildWorkReminders, parseConfirmStart } from '../src/domain/workReminders.ts';

const card = { dateLabel: '12/31(목)', timeLabel: '09:00', address: '잠실', payLabel: '25만원', payNote: '당일' };

test('확정 카드 날짜·시간을 약속 시작 시각으로 읽는다', () => {
  const now = new Date(2026, 11, 30, 14, 0, 0).getTime();
  const start = parseConfirmStart(card, now);
  assert.equal(new Date(start).getMonth(), 11);
  assert.equal(new Date(start).getDate(), 31);
  assert.equal(new Date(start).getHours(), 9);
  assert.equal(new Date(start).getMinutes(), 0);
});

test('약속이 한 달 넘게 지난 날짜면 내년으로 본다', () => {
  const now = new Date(2026, 11, 30, 14, 0, 0).getTime();
  const start = parseConfirmStart({ dateLabel: '1/2(토)', timeLabel: '08:00' }, now);
  assert.equal(new Date(start).getFullYear(), 2027);
});

test('확정하면 하루 전·1시간 전·완료 확인 알림 세 개를 만든다', () => {
  const now = new Date(2026, 11, 30, 14, 0, 0).getTime();
  const list = buildWorkReminders({ ...card, dateLabel: '1/2(토)' }, { jobTitle: '거실 도배', peerName: '김목수' }, now);
  assert.deepEqual(list.map((r) => r.key), ['day-before', 'hour-before', 'done-check']);
  assert.equal(list[0].at, new Date(2027, 0, 1, 9, 0, 0).getTime());
  assert.equal(list[1].at, new Date(2027, 0, 2, 8, 0, 0).getTime());
  assert.match(list[1].body, /도착/);
  assert.match(list[2].body, /완료/);
  assert.equal(list[2].at, new Date(2027, 0, 2, 18, 0, 0).getTime());
});

test('내일 작업이면 하루 전 알림은 빠지고 1시간 전·완료 확인만 남는다', () => {
  const now = new Date(2026, 11, 30, 14, 0, 0).getTime();
  const list = buildWorkReminders(card, { jobTitle: '거실 도배', peerName: '김목수' }, now);
  assert.deepEqual(list.map((r) => r.key), ['hour-before', 'done-check']);
  assert.equal(list[0].at, new Date(2026, 11, 31, 8, 0, 0).getTime());
});

test('이미 지난 약속 시각이면 완료 확인 알림만 남는다', () => {
  const now = new Date(2026, 11, 31, 10, 0, 0).getTime();
  const list = buildWorkReminders(card, { jobTitle: '거실 도배', peerName: '김목수' }, now);
  assert.deepEqual(list.map((r) => r.key), ['done-check']);
});

test('읽을 수 없는 라벨이면 알림을 만들지 않는다', () => {
  const now = Date.now();
  assert.deepEqual(buildWorkReminders({ ...card, dateLabel: '언제' }, { jobTitle: 'x', peerName: 'y' }, now), []);
});
