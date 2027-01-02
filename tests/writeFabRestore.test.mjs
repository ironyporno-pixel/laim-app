// 실행: node --experimental-strip-types --test tests/writeFabRestore.test.mjs
// 오른쪽 아래 글쓰기 FAB(WriteFab) 복원 (2027-01-02 대표님 "구인구직 커뮤니티 글쓰기 어디있지!??" → "오른쪽아래")
//
//  · 2026-12-31 오브 퀵 액션으로 통일하며 꺼 두었던 `tabHasWriteFab` 을 구인구직(jobs)·커뮤니티(community)에서만 다시 켠다.
//  · TabBar 가 두 탭에서 WriteFab 을 도크 바로 위 오른쪽(tabFabBottom)에 그리고,
//    오브 퀵 메뉴가 열려 있을 때는 그리지 않는다(겹침 방지).
//  · 구인구직 탭 → 구인 보드면 /register, 구직 보드면 /seeker (JobsBoardStore). 커뮤니티 탭 → /community?w=nonce → WriteSheet.
//  · 체험 모드(mode !== 'live')면 오브 메뉴와 같은 규칙으로 로그인부터(pendingActionRef → LoginSheet onDone).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  ALL_TAB_NAMES,
  DOCK_TAB_NAMES,
} from '../src/domain/orbDock.ts';
import {
  tabFabBottom,
  tabFabScrollPaddingBottom,
  tabHasWriteFab,
  TAB_FAB_SIZE,
  TAB_FAB_GAP,
  DOCK_HEIGHT,
  dockBottomSpace,
} from '../src/domain/plusMenuLayout.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

function block(src, decl) {
  const i = src.indexOf(decl);
  assert.ok(i >= 0, `선언을 찾지 못했어요: ${decl}`);
  const open = src.indexOf('{', i + decl.length - 1);
  assert.ok(open >= 0, `본문을 찾지 못했어요: ${decl}`);
  let depth = 0;
  for (let k = open; k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}') {
      depth--;
      if (depth === 0) return src.slice(open + 1, k);
    }
  }
  throw new Error(`닫히지 않은 블록: ${decl}`);
}

test('tabHasWriteFab — 구인구직(jobs) · 커뮤니티(community) 탭에서만 켜진다', () => {
  assert.deepEqual(ALL_TAB_NAMES, ['home', 'jobs', 'community', 'tools', 'chats', 'my']);
  assert.deepEqual(ALL_TAB_NAMES.filter((n) => tabHasWriteFab(n)), ['jobs', 'community']);
  assert.deepEqual(DOCK_TAB_NAMES.filter((n) => tabHasWriteFab(n)), ['jobs']);
  for (const name of ['home', 'tools', 'chats', 'my']) {
    assert.equal(tabHasWriteFab(name), false, `${name} 탭에는 글쓰기 FAB 이 없어야 한다`);
  }
});

test('FAB 자리 — 도크 바로 위 오른쪽, 스크롤 끝 여백이 버튼 위까지 덮는다', () => {
  for (const safeBottom of [0, 20, 34]) {
    assert.equal(tabFabBottom(safeBottom), dockBottomSpace(safeBottom) + DOCK_HEIGHT + TAB_FAB_GAP);
    assert.ok(tabFabScrollPaddingBottom(safeBottom) >= tabFabBottom(safeBottom) + TAB_FAB_SIZE + 18);
  }
  assert.equal(TAB_FAB_SIZE, 60);
  const fab = read('src/components/WriteFab.tsx');
  // 안에 연필(create-outline) 위 · 한글 「글쓰기」 아래 세로 배치 (2027-01-02 대표님 지시)
  assert.ok(fab.includes("name=\"create-outline\""), '연필 아이콘 create-outline');
  assert.ok(fab.includes('fabText') && fab.includes('글쓰기'), '아래 글쓰기 글자');
  // 오른쪽 아래 고정 — 오른쪽 여백 DOCK_SIDE, 아래 bottom 은 TabBar 가 tabFabBottom 으로 넘긴다
  assert.ok(fab.includes('right: DOCK_SIDE'));
  assert.ok(fab.includes('position: \'absolute\''));
  assert.ok(fab.includes('testID="write-fab"'));
  // 구인구직 보드는 JobsBoardStore 를 구독 — 보드가 바뀌면 primary 가 jobs ↔ seekers 로 바뀐다
  assert.ok(fab.includes('const board = useJobsBoard();'));
  assert.ok(fab.includes("const primary = tabName === 'community' ? 'community' : tabName === 'jobs' ? board : 'menu';"));
  assert.ok(fab.includes('onCommunityWrite();'));
  assert.ok(fab.includes('onRegister();'));
  assert.ok(fab.includes('onSeeker();'));
});

test('TabBar — 구인구직·커뮤니티 탭에서 도크 위 오른쪽에 WriteFab 을 그리고, 오브 메뉴가 열리면 감춘다', () => {
  const tab = read('src/components/TabBar.tsx');
  assert.ok(tab.includes("import { WriteFab } from './WriteFab';"));
  assert.ok(tab.includes('tabFabBottom,'));
  assert.ok(tab.includes('tabHasWriteFab,'));
  assert.ok(tab.includes('const showWriteFab = tabHasWriteFab(focusedName);'));
  const jsx = tab.slice(tab.indexOf('{showWriteFab && !menuOpen ? ('), tab.indexOf('{showWriteFab && !menuOpen ? (') + 420);
  assert.ok(jsx.includes('<WriteFab'), 'WriteFab 렌더');
  assert.ok(jsx.includes('tabName={focusedName}'));
  assert.ok(jsx.includes('bottom={tabFabBottom(insets.bottom)}'));
  assert.ok(jsx.includes('onCommunityWrite={openCommunityWrite}'));
  assert.ok(jsx.includes('onRegister={openRegisterWrite}'));
  assert.ok(jsx.includes('onSeeker={openSeekerWrite}'));
  // WriteFab 은 도크 블록 뒤 · 오브 퀵 메뉴 앞 — 도크(zIndex 10) 위에 뜬다
  assert.ok(tab.indexOf('<WriteFab') > tab.indexOf('testID="laim-dock"'));
  assert.ok(tab.indexOf('<WriteFab') < tab.indexOf('<OrbQuickMenu'));
  // 오브 메뉴 state 를 그대로 조건에 쓴다
  assert.ok(tab.includes('const [menuOpen, setMenuOpen] = useState(false);'));
});

test('TabBar — 글쓰기 FAB 동작: /register · /seeker · 커뮤니티 글쓰기(nonce) · 체험 모드는 로그인부터', () => {
  const tab = read('src/components/TabBar.tsx');
  const gate = block(tab, 'const openAfterLogin = useCallback(');
  assert.ok(gate.includes("if (mode !== 'live') {"));
  assert.ok(gate.includes('pendingActionRef.current = action;'));
  assert.ok(gate.includes('setLoginOpen(true);'));
  assert.ok(gate.includes('action();'));

  const reg = block(tab, 'const openRegisterWrite = useCallback(() => {');
  assert.ok(reg.includes("openAfterLogin(() => router.push('/register' as never));"));
  const seek = block(tab, 'const openSeekerWrite = useCallback(() => {');
  assert.ok(seek.includes("openAfterLogin(() => router.push('/seeker' as never));"));
  const comm = block(tab, 'const openCommunityWrite = useCallback(() => {');
  assert.ok(comm.includes('openAfterLogin(() =>'));
  assert.ok(comm.includes("pathname: '/(tabs)/community'"));
  assert.ok(comm.includes('params: { w: String(Date.now()) }'));
  // LoginSheet onDone 이 대기 동작을 이어서 연다 (오브 메뉴와 같은 규칙)
  assert.ok(tab.includes('if (pending) afterClose(pending, 220);'));
});

test('구인구직·커뮤니티 화면 — FAB 이 각각 /register·/seeker 와 글쓰기 시트로 이어지는 연결이 살아 있다', () => {
  const jobs = read('src/app/(tabs)/jobs.tsx');
  assert.ok(jobs.includes('setJobsBoard(board);'), '보드를 바꾸면 WriteFab 에 알린다');
  assert.ok(jobs.includes('tabFabScrollPaddingBottom(insets.bottom)'));

  const community = read('src/app/(tabs)/community.tsx');
  assert.ok(community.includes('tabFabScrollPaddingBottom(insets.bottom)'));
  // /community?w=nonce → 글쓰기 시트(WriteSheet) 바로 열기
  assert.ok(community.includes('const w = params.w;'));
  assert.ok(community.includes('if (mode === \'live\') setWriteOpen(true);'));
  assert.ok(community.includes('<WriteSheet'));
});
