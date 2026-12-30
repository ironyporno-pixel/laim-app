// 실행: node --experimental-strip-types --test tests/keyboardLayout.test.mjs
// 2026-12-31 「새 현장」 시트 제목 칸 잘림 버그 — 키보드가 올라왔을 때 시트 높이 제한 계산을 수치로 검증한다.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  sheetFitsAboveKeyboard,
  sheetMaxHeightWithKeyboard,
  sheetTopY,
} from '../src/domain/keyboardLayout.ts';

const IPHONE_16_PRO = { winH: 852, kbHeight: 336, topInset: 59 };

test('버그 재현: 키보드 높이를 빼지 않은 예전 글래스 판 상한은 시트 꼭대기를 화면 밖으로 밀어낸다', () => {
  // glassBottom = max(insets.bottom 34, 12) = 34 일 때 예전 glassMaxHeight
  const oldGlassMax = Math.max(300, IPHONE_16_PRO.winH - 34 - IPHONE_16_PRO.topInset - 12); // 747
  const naturalContentH = 700; // 새 현장 시트(이름·주소·평수·상태·기간) 내용 높이
  const oldPanelH = Math.min(naturalContentH, oldGlassMax);
  const oldTop = sheetTopY({ winH: IPHONE_16_PRO.winH, kbHeight: IPHONE_16_PRO.kbHeight, panelHeight: oldPanelH });
  assert.equal(oldTop, -184); // 화면 위로 184pt 밀려 제목 칸이 잘린다
  assert.ok(oldTop < IPHONE_16_PRO.topInset);
  assert.equal(
    sheetFitsAboveKeyboard({ ...IPHONE_16_PRO, panelHeight: oldPanelH }),
    false,
  );
});

test('고침: 키보드가 뜨면 시트 높이를 (화면 − 키보드 − 세이프 에어리어 − 12) 안으로 제한하면 꼭대기가 화면 안에 남는다', () => {
  const maxH = sheetMaxHeightWithKeyboard(IPHONE_16_PRO);
  assert.equal(maxH, 852 - 336 - 59 - 12); // 445
  const panelH = Math.min(700, maxH);
  const top = sheetTopY({ winH: IPHONE_16_PRO.winH, kbHeight: IPHONE_16_PRO.kbHeight, panelHeight: panelH });
  assert.equal(top, 71); // 852 − 336 − 445 = 71 ≥ topInset 59 (+12)
  assert.equal(sheetFitsAboveKeyboard({ ...IPHONE_16_PRO, panelHeight: panelH }), true);
});

test('글래스 판(아래 여백 8 + 간격 12)도 키보드 위에서 화면 안에 들어온다', () => {
  const maxH = sheetMaxHeightWithKeyboard({ ...IPHONE_16_PRO, gap: 8 + 12 });
  assert.equal(maxH, 852 - 336 - 59 - 20); // 437
  const top = sheetTopY({
    winH: IPHONE_16_PRO.winH,
    kbHeight: IPHONE_16_PRO.kbHeight,
    panelHeight: Math.min(820, maxH),
    bottomGap: 8,
  });
  assert.equal(top, 71); // 852 − 336 − 8 − 437
  assert.ok(top >= IPHONE_16_PRO.topInset);
});

test('3D 뷰어 현장 고르기 판(높이 제한 같은 함수)도 같은 조건에서 화면 안에 남는다', () => {
  const maxH = sheetMaxHeightWithKeyboard({ winH: 852, kbHeight: 336, topInset: 59, gap: 12 });
  const top = sheetTopY({ winH: 852, kbHeight: 336, panelHeight: maxH });
  assert.equal(top, 71);
  assert.ok(top >= 59);
});

test('키보드가 없으면 화면 높이 − 위 여백만큼 쓸 수 있고, 아주 낮은 화면에서도 최소 220 은 남긴다', () => {
  assert.equal(sheetMaxHeightWithKeyboard({ winH: 852, kbHeight: 0, topInset: 59 }), 852 - 59 - 12);
  // 작은 화면 + 큰 키보드: 계산값(129)이 최소값 220 보다 작으면 220 을 지킨다 (내용이 읽힐 최소 높이)
  assert.equal(sheetMaxHeightWithKeyboard({ winH: 600, kbHeight: 400, topInset: 59 }), 220);
  assert.equal(sheetMaxHeightWithKeyboard({ winH: 852, kbHeight: -10, topInset: 59 }), 852 - 0 - 59 - 12);
});

test('시트 아랫변이 키보드 위에 정확히 붙어 있을 때 위치 계산', () => {
  assert.equal(sheetTopY({ winH: 852, kbHeight: 336, panelHeight: 445 }), 71);
  assert.equal(sheetTopY({ winH: 852, kbHeight: 0, panelHeight: 400 }), 452);
  assert.equal(sheetFitsAboveKeyboard({ winH: 852, kbHeight: 336, topInset: 59, panelHeight: 447 }), true); // 69 ≥ 58.5
  assert.equal(sheetFitsAboveKeyboard({ winH: 852, kbHeight: 336, topInset: 59, panelHeight: 460 }), false); // 56 < 58.5
});
