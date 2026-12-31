/**
 * 마이 탭 ↔ 「내 프로필 · 설정」 카드의 메뉴 구성 (2026-12-30 대표님 지시 개편)
 *
 *  · 마이 탭 본문은 내 정보 · 내 활동 · 목록 중심으로 둔다 — 카드 타일 5칸(MY_ACTIVITY_TILES).
 *    (관리자 콘솔은 실서버 관리자에게만 따로 강조 카드로 그린다)
 *  · 계정 일(프로필 편집 · 1:1 문의 · 약관 · 인증 센터 · 체험 데이터 초기화 · 회원 탈퇴 · 로그아웃)은
 *    마이 탭의 프로필 카드를 누르면 아래에서 올라오는 「내 프로필 · 설정」 카드(BottomSheet)로 옮겼다.
 *  · 카드의 첫 줄은 「프로필 편집」 — 프로필 카드를 누르면 설정 카드가 열리고 한 번에 프로필 편집으로 닿는다.
 *  · React Native 를 쓰지 않는 순수 모듈 — 단위 테스트(tests/mySettings.test.mjs)에서 함께 지킨다.
 */

export type MyMode = 'demo' | 'live';

/* ───── 마이 탭 「내 활동 · 목록」 카드 타일 ───── */

export type MyActivityTileKey = 'reviews' | 'activity' | 'regulars' | 'ledger' | 'safety';

export interface MyActivityTileSpec {
  key: MyActivityTileKey;
  icon: string;
  label: string;
  route: string;
}

/** 마이 탭에 그대로 두는 자주 쓰는 줄 — 카드 타일 5칸 (누르면 각 화면으로) */
export const MY_ACTIVITY_TILES: readonly MyActivityTileSpec[] = [
  { key: 'reviews', icon: 'chatbubble-ellipses-outline', label: '받은 후기', route: '/reviews' },
  { key: 'activity', icon: 'clipboard-outline', label: '내 활동', route: '/work' },
  { key: 'regulars', icon: 'people-outline', label: '단골 작업자 · 팀', route: '/regulars' },
  { key: 'ledger', icon: 'wallet-outline', label: '수입 · 미수금', route: '/ledger' },
  { key: 'safety', icon: 'shield-half-outline', label: '안전 · 신고 센터', route: '/safety' },
];

/** 타일 부제 — 숫자가 들어가는 줄은 지금 값으로 만든다 */
export function myActivityTileSub(
  key: MyActivityTileKey,
  ctx: { reviewsCount: number; tagsCount: number; regularsCount: number },
): string {
  switch (key) {
    case 'reviews':
      return `받은 후기 ${ctx.reviewsCount}건 · 평판 ${ctx.tagsCount}개`;
    case 'activity':
      return '지원한 구인 · 올린 구인 · 구직글 · 찜';
    case 'regulars':
      return `저장한 단골 ${ctx.regularsCount}명 · 채팅으로 다시 부르기`;
    case 'ledger':
      return '이번 달 입금 완료와 미수금 합계 메모';
    case 'safety':
      return '신고 접수 · 차단 목록 · 인증 배지 안내';
  }
}

/* ───── 「내 프로필 · 설정」 카드 ───── */

export type MySettingsSectionId = 'profile' | 'guide' | 'account';

export type MySettingsRowKey =
  | 'profile'
  | 'inquiry'
  | 'terms'
  | 'location-terms'
  | 'privacy'
  | 'verify'
  | 'reset-demo'
  | 'withdraw'
  | 'logout';

export interface MySettingsRowSpec {
  key: MySettingsRowKey;
  icon: string;
  label: string;
  /** 있으면 누를 때 그 라우트로 이동한다 (없으면 카드가 직접 처리하는 동작 — 초기화 · 탈퇴 · 로그아웃) */
  route?: string;
  /** 이 모드에서만 보인다 — 없으면 두 모드 모두 */
  onlyIn?: MyMode;
  /** 회원 탈퇴처럼 되돌릴 수 없는 줄 — 붉은 톤 */
  danger?: boolean;
}

export interface MySettingsSectionSpec {
  id: MySettingsSectionId;
  title: string;
  rows: readonly MySettingsRowSpec[];
}

/** 설정 카드의 묶음(섹션)과 줄 — 첫 섹션의 첫 줄이 「프로필 편집」 */
export const MY_SETTINGS_SECTIONS: readonly MySettingsSectionSpec[] = [
  {
    id: 'profile',
    title: '프로필',
    rows: [{ key: 'profile', icon: 'create-outline', label: '프로필 편집', route: '/profile' }],
  },
  {
    id: 'guide',
    title: '이용 안내',
    rows: [
      { key: 'inquiry', icon: 'help-buoy-outline', label: '1:1 문의하기', route: '/inquiry' },
      { key: 'terms', icon: 'document-text-outline', label: '이용약관', route: '/terms/terms' },
      {
        key: 'location-terms',
        icon: 'location-outline',
        label: '위치기반서비스 이용약관',
        route: '/terms/location',
      },
      { key: 'privacy', icon: 'lock-closed-outline', label: '개인정보처리방침', route: '/terms/privacy' },
    ],
  },
  {
    id: 'account',
    title: '계정',
    rows: [
      { key: 'verify', icon: 'shield-checkmark-outline', label: '인증 센터', route: '/verify', onlyIn: 'demo' },
      { key: 'reset-demo', icon: 'refresh-outline', label: '체험 데이터 초기화', onlyIn: 'demo' },
      { key: 'withdraw', icon: 'person-remove-outline', label: '회원 탈퇴', danger: true },
      { key: 'logout', icon: 'log-out-outline', label: '로그아웃' },
    ],
  },
];

/** 지금 모드(live · demo)에서 설정 카드에 실제로 보이는 섹션과 줄 */
export function settingsSectionsForMode(
  mode: MyMode,
): { id: MySettingsSectionId; title: string; rows: MySettingsRowSpec[] }[] {
  return MY_SETTINGS_SECTIONS.map((section) => ({
    id: section.id,
    title: section.title,
    rows: section.rows.filter((row) => !row.onlyIn || row.onlyIn === mode),
  })).filter((section) => section.rows.length > 0);
}

/** 설정 카드 줄의 부제 — 프로필 · 인증 센터 · 탈퇴는 지금 상태에 따라 말이 달라진다 */
export function settingsRowSub(
  key: MySettingsRowKey,
  ctx: { mode: MyMode; verifiedPhone: boolean; verifiedBiz: boolean },
): string | undefined {
  switch (key) {
    case 'profile':
      return '사진 · 주력 공정 · 역할 · 경력 · 자기소개';
    case 'inquiry':
      return '불편한 점 · 오류 · 제안을 라임 운영팀에 문의';
    case 'verify':
      return ctx.verifiedPhone && ctx.verifiedBiz
        ? '휴대폰 · 사업자 인증 완료'
        : ctx.verifiedPhone
          ? '사업자 인증을 마치면 배지가 달려요'
          : ctx.verifiedBiz
            ? '휴대폰 인증을 마치면 배지가 달려요'
            : '휴대폰 · 사업자 인증하고 배지 받기';
    case 'reset-demo':
      return '처음 상태로 되돌리기';
    case 'withdraw':
      return ctx.mode === 'live' ? '30일 안에 같은 번호로 다시 로그인하면 복구할 수 있어요' : '체험 데이터를 처음 상태로';
    default:
      return undefined;
  }
}
