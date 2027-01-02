// 실행: node --experimental-strip-types --test tests/plusMenuLayout.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DOCK_GAP_ABOVE,
  DOCK_HEIGHT,
  DOCK_METRICS,
  DOCK_PAD_BOTTOM_MIN,
  DOCK_SIDE,
  DOCK_TAB_LABELS,
  DOCK_TAB_NAMES,
  DOCK_WRAP_PAD_TOP,
  PLUS_MENU_METRICS,
  PLUS_MENU_SHORTCUTS,
  PLUS_MENU_TOOL_IDS,
  TAB_FAB_GAP,
  TAB_FAB_SIZE,
  WRITE_MENU_METRICS,
  dockBottomSpace,
  dockTabSlotWidth,
  dockTapZoneHeight,
  floatingSheetBottomMargin,
  isCompactPlusMenu,
  plusMenuFits,
  plusMenuPanelHeight,
  tabFabBottom,
  tabFabScrollPaddingBottom,
  tabHasWriteFab,
  tabScrollPaddingBottom,
  toolCardWidth,
  writeMenuColumnHeight,
} from '../src/domain/plusMenuLayout.ts';
import { TOOL_CATALOG, getTool, isToolId, toolRoutePath } from '../src/domain/toolsCatalog.ts';

test('+ 메뉴 현장 도구 6칸은 모두 기존 toolsCatalog 도구다 (3×2 그리드)', () => {
  assert.equal(PLUS_MENU_TOOL_IDS.length, 6);
  assert.equal(new Set(PLUS_MENU_TOOL_IDS).size, 6);
  for (const id of PLUS_MENU_TOOL_IDS) {
    assert.equal(isToolId(id), true, `${id} must be a catalog tool id`);
    const item = getTool(id);
    assert.equal(item.open, 'sheet');
    assert.equal(toolRoutePath(id), `/tool/${id}`);
  }
  // 시안 순서: 3D 스캔 · 물량 계산 · 레이저 레벨 · AR 줄자 · 일당·정산 · 문서 스캔
  assert.deepEqual(
    [...PLUS_MENU_TOOL_IDS].map((id) => getTool(id).label),
    ['3D 스캔', '물량 계산', '카메라 레벨', 'AR 줄자', '일당·정산', '문서 스캔'],
  );
  assert.ok(TOOL_CATALOG.length >= 6);
});

test('하단 도크는 5칸(홈 · 구인구직 · [오브] · 채팅 · 마이) — 도크에 그리는 탭은 4개 (2026-12-31 IMG_5392)', () => {
  assert.deepEqual([...DOCK_TAB_NAMES], ['home', 'jobs', 'chats', 'my']);
  // 라벨은 6개 탭 라우트 모두 있다 (커뮤니티·도구는 오브 메뉴로 들어간다)
  assert.deepEqual(DOCK_TAB_LABELS, {
    home: '홈',
    jobs: '구인구직',
    community: '커뮤니티',
    tools: '도구',
    chats: '채팅',
    my: '마이',
  });
  // 도크 크기 토큰 — 2027-01-01 대표님 정확 수치: 아이콘 18 · 라벨 10(lineHeight 13) · 아이콘–라벨 간격 2
  assert.deepEqual({ ...DOCK_METRICS }, {
    labelSize: 10,
    labelLineHeight: 13,
    iconSize: 18,
    iconGap: 2,
  });
});

test('+ 시트 바로 가기 — 도크에서 빠진 커뮤니티 탭 한 줄', () => {
  assert.equal(PLUS_MENU_SHORTCUTS.length, 1);
  assert.equal(PLUS_MENU_SHORTCUTS[0].tab, 'community');
  assert.equal(PLUS_MENU_SHORTCUTS[0].label, '커뮤니티');
  assert.ok(typeof PLUS_MENU_SHORTCUTS[0].icon === 'string' && PLUS_MENU_SHORTCUTS[0].icon.length > 0);
});

test('도크와 + 메뉴 시트 판은 같은 좌우 여백(DOCK_SIDE)을 쓴다', () => {
  assert.equal(DOCK_SIDE, 16);
  assert.ok(DOCK_HEIGHT >= 56 && DOCK_HEIGHT <= 68);
  assert.equal(dockBottomSpace(0), DOCK_PAD_BOTTOM_MIN);
  assert.equal(dockBottomSpace(34), 34);
  assert.equal(floatingSheetBottomMargin(0), DOCK_PAD_BOTTOM_MIN + DOCK_HEIGHT + DOCK_GAP_ABOVE);
  assert.equal(floatingSheetBottomMargin(34), 34 + DOCK_HEIGHT + DOCK_GAP_ABOVE);
  // 시트 판이 도크(높이 + 여백) 바로 위에 떠서 도크를 덮지 않는다
  assert.ok(floatingSheetBottomMargin(34) > DOCK_HEIGHT);
});

test('+ 메뉴 시트 — 큰 화면(390×844)은 스크롤 없이 피트, 작은 화면은 시트가 스크롤된다', () => {
  // iPhone SE (2·3세대) 375×667 — 바로 가기 한 줄이 늘어나 패널이 조금 길어졌다 → 시트 ScrollView 로 스크롤된다
  assert.equal(isCompactPlusMenu(667), false);
  assert.equal(plusMenuFits(667, 0, 20), false);
  const regular = plusMenuPanelHeight(false);
  assert.ok(regular + floatingSheetBottomMargin(0) + 20 > 667, 'regular panel now scrolls on SE 667');
  assert.ok(regular <= 844 * 0.9, 'panel must stay inside BottomSheet maxHeight 90%');

  // 아이폰 14/15 계열 390×844 (세이프 에어리어 34, 상태바 47) — 스크롤 없이 다 들어온다
  assert.equal(plusMenuFits(844, 34, 47), true);
  assert.ok(plusMenuPanelHeight(false) + floatingSheetBottomMargin(34) + 47 <= 844);

  // 아주 작은 화면 320×568 — compact 수치로도 스크롤 (BottomSheet ScrollView)
  assert.equal(isCompactPlusMenu(568), true);
  assert.equal(plusMenuFits(568, 0, 20), false);
  assert.ok(plusMenuPanelHeight(true) < plusMenuPanelHeight(false));

  // compact 경계: 640 미만이면 compact
  assert.equal(isCompactPlusMenu(639), true);
  assert.equal(isCompactPlusMenu(640), false);
});

test('도크 한 칸 · 도구 카드 너비가 라벨을 담을 만큼 나온다', () => {
  for (const w of [320, 360, 375, 390, 430]) {
    // 도크 5칸(탭 4 + 오브 자리): '구인구직' 4글자(10.5pt ≈ 42pt) 가 들어갈 한 칸 폭
    assert.ok(dockTabSlotWidth(w) >= 44, `tab slot on ${w}pt: ${dockTabSlotWidth(w)}`);
    // 3열 도구 카드: 패딩 20 을 빼고도 '레이저 레벨' 이 들어갈 폭
    assert.ok(toolCardWidth(w) >= 72, `tool card on ${w}pt: ${toolCardWidth(w)}`);
    // 3장이 한 줄에 반드시 들어간다 (테두리·패딩·간격 포함) — 안 들어가면 2열로 접혀 시트가 넘친다
    const inner = w - DOCK_SIDE * 2 - 2 - 16 * 2;
    assert.ok(toolCardWidth(w) * 3 + 8 * 2 <= inner, `3 cards must fit one row on ${w}pt`);
  }
  assert.ok(PLUS_MENU_METRICS.regular.toolCard >= 60);
  assert.ok(PLUS_MENU_METRICS.compact.toolCard < PLUS_MENU_METRICS.regular.toolCard);
});

test('+ 메뉴 시트 — X 버튼 없는 슬림 손잡이 행과 섹션 머리글이 글자를 자르지 않을 높이', () => {
  // X 버튼 제거로 손잡이만 남긴 상단 행(BottomSheet floatTopSlim 28 과 같은 값)
  assert.equal(PLUS_MENU_METRICS.regular.topRow, 28);
  assert.equal(PLUS_MENU_METRICS.compact.topRow, 28);
  // 섹션 제목(17/24) + 전체 보기(13/19)가 들어가고도 남는 최소 높이 (고정 height 로 넘치지 않는다)
  assert.ok(PLUS_MENU_METRICS.regular.sectionHead >= 28);
  assert.ok(PLUS_MENU_METRICS.compact.sectionHead >= 28);
  // 줄 높이만큼은 확보 — 전체 보기(19) + 섹션 제목(24)
  assert.ok(PLUS_MENU_METRICS.regular.sectionHead >= 24);
});

test('떠 있는 도크 — 탭 화면 스크롤 끝 여백이 도크 높이 + 아래 여백보다 넉넉하다', () => {
  for (const safeBottom of [0, 20, 34]) {
    assert.equal(tabScrollPaddingBottom(safeBottom), DOCK_HEIGHT + dockBottomSpace(safeBottom) + 18);
    assert.ok(tabScrollPaddingBottom(safeBottom) >= DOCK_HEIGHT + dockBottomSpace(safeBottom) + 18);
  }
  // 세이프 에어리어 34 인 기기에서도 100pt 이상 — 마지막 카드가 도크 위로 완전히 올라온다
  assert.ok(tabScrollPaddingBottom(34) >= 100);
});

test('커뮤니티·구인구직 글쓰기 플로팅 버튼 — 도크 위로 뜨고, 스크롤 끝 여백이 버튼 위까지 덮는다', () => {
  for (const safeBottom of [0, 20, 34]) {
    // 버튼 아래 여백 = 도크 아래 여백 + 도크 높이 + 14pt 여유 → 도크 윗선 위에 뜬다
    assert.equal(tabFabBottom(safeBottom), dockBottomSpace(safeBottom) + DOCK_HEIGHT + TAB_FAB_GAP);
    assert.ok(tabFabBottom(safeBottom) >= dockBottomSpace(safeBottom) + DOCK_HEIGHT + 12);
    // 스크롤 끝 여백은 버튼 윗선(아래 여백 + 버튼 높이)보다도 커야 맨 끝 카드가 버튼에 가리지 않는다
    assert.ok(tabFabScrollPaddingBottom(safeBottom) >= tabFabBottom(safeBottom) + TAB_FAB_SIZE + 18);
    assert.equal(tabFabScrollPaddingBottom(safeBottom), tabScrollPaddingBottom(safeBottom) + TAB_FAB_GAP + TAB_FAB_SIZE);
  }
  // 2027-01-02 대표님 지시 — 「연필 위 · 글쓰기 아래」 세로 배치로 FAB 지름 60 (58~64pt)
  assert.equal(TAB_FAB_SIZE, 60);
  assert.ok(TAB_FAB_SIZE >= 58 && TAB_FAB_SIZE <= 64);
});

test('글쓰기 FAB — 구인구직(jobs)·커뮤니티(community) 탭에만 오른쪽 아래 (2027-01-02 대표님 "오른쪽아래")', () => {
  // 도크 4탭 중에서는 구인구직만
  assert.deepEqual(
    DOCK_TAB_NAMES.filter((name) => tabHasWriteFab(name)),
    ['jobs'],
  );
  // 오브 메뉴로 들어가는 커뮤니티 탭에도 있어야 한다
  assert.equal(tabHasWriteFab('community'), true);
  for (const name of ['home', 'chats', 'my', 'tools']) {
    assert.equal(tabHasWriteFab(name), false, `${name} 탭에는 글쓰기 FAB 이 없어야 한다`);
  }
});

test('글쓰기 3줄 메뉴 — 모션 A안 시안: 폭 244 · 줄 58 · 간격 6 · 모서리 16 · 기둥 186', () => {
  assert.equal(WRITE_MENU_METRICS.width, 244);
  assert.equal(WRITE_MENU_METRICS.gapAboveFab, 12);
  assert.equal(WRITE_MENU_METRICS.radius, 16);
  assert.equal(WRITE_MENU_METRICS.rowHeight, 58);
  assert.equal(WRITE_MENU_METRICS.rowGap, 6);
  assert.equal(WRITE_MENU_METRICS.rowIcon, 36);
  assert.equal(WRITE_MENU_METRICS.rowIconGlyph, 18);
  assert.equal(writeMenuColumnHeight(), 3 * 58 + 2 * 6);
  // 아이폰 세이프 에어리어 34 기준: 메뉴 바닥 = 110 + 60 + 12 = 182 (FAB 60 기준)
  assert.equal(tabFabBottom(34) + TAB_FAB_SIZE + WRITE_MENU_METRICS.gapAboveFab, 182);
});

test('+ 메뉴 등록 섹션은 3줄(구인 글 등록·구직 글 등록·커뮤니티 글쓰기)이고 부제 줄이 없다', () => {
  assert.equal(PLUS_MENU_METRICS.regular.optionRows, 3);
  assert.equal(PLUS_MENU_METRICS.compact.optionRows, 3);
  // 부제 없는 제목 한 줄(19~21pt) + 아이콘(32/38)이 세로 가운데로 들어가는 최소 높이
  assert.ok(PLUS_MENU_METRICS.regular.optionRow >= 38 + 12);
  assert.ok(PLUS_MENU_METRICS.compact.optionRow >= 32 + 12);
  // 바로 가기 1줄 높이도 같은 기준
  assert.ok(PLUS_MENU_METRICS.regular.shortcutRow >= 38 + 12);
  assert.ok(PLUS_MENU_METRICS.compact.shortcutRow >= 32 + 12);
  // 390×844 기준 시트가 화면을 다 덥지 않아 배경이 보인다
  assert.equal(plusMenuFits(844, 34, 47), true);
  assert.ok(plusMenuPanelHeight(false) <= 844 - floatingSheetBottomMargin(34) - 47);
});

test('떠 있는 시트의 도크 탭 층 — 도크 자리(높이·여백)에 맞고 판과 겹치지 않는다', () => {
  assert.equal(DOCK_WRAP_PAD_TOP, 6);
  for (const safeBottom of [0, 20, 34]) {
    // 도크 아래 여백 + 도크 62 + 래퍼 위 6
    assert.equal(dockTapZoneHeight(safeBottom), dockBottomSpace(safeBottom) + DOCK_HEIGHT + 6);
    // 판 바닥(floatingSheetBottomMargin)보다 6pt(DOCK_GAP_ABOVE - DOCK_WRAP_PAD_TOP) 만큼 낮게 끝난다 → 판과 겹치지 않는다
    assert.equal(dockTapZoneHeight(safeBottom), floatingSheetBottomMargin(safeBottom) - (DOCK_GAP_ABOVE - DOCK_WRAP_PAD_TOP));
  }
  assert.equal(dockTapZoneHeight(34), 34 + 62 + 6);
});
