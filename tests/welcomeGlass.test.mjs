// 실행: node --experimental-strip-types --test tests/welcomeGlass.test.mjs
// 로그인 첫 화면 — 뒤 배경은 그대로, 앞 카드만 정돈된 짙은 스모크 유리 판으로 (2027-01-02 대표님 지시 · 시안 A·B)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('첫 화면 — 뒤 배경(블루프린트 히어로 · 안내선 · 딤)은 그대로 두고 카드만 유리 판으로 정리', () => {
  const idx = read('src/app/index.tsx');
  // 배경은 손대지 않았다 — 히어로 이미지(HERO_IMAGE) · 딤 그라데이션 · 안내선 4개 그대로
  assert.ok(idx.includes('source={HERO_IMAGE}'));
  assert.ok(idx.includes("'rgba(5,6,8,0.62)'"));
  assert.ok(idx.includes('styles.guideV') && idx.includes('styles.guideH'));
  // 카드 — 화면 아래에 붙는 라운드 32 스모크 유리 판 · 위 1px 하이라이트
  assert.ok(idx.includes('borderTopLeftRadius: 32') && idx.includes('borderTopRightRadius: 32'));
  assert.ok(idx.includes("'rgba(17,23,18,0.60)'") && idx.includes("'rgba(8,12,9,0.82)'") && idx.includes("'rgba(6,9,7,0.90)'"));
  assert.ok(idx.includes('styles.cardTopLine') && idx.includes("'rgba(255,255,255,0.50)'"));
  // 형광 라임 밑줄 제거 · 카드 안 라임 글로우 막/라임 림 제거
  assert.ok(!idx.includes('styles.underline') && !idx.includes('headlineUnder'), '형광 라임 밑줄 제거');
  assert.ok(!idx.includes('rgba(200,255,62,0.16)'), '카드 위 라임 글로우 막 제거');
  assert.ok(!idx.includes('borderColor: \'rgba(200,255,62,0.24)\''), '카드 라임 테두리 완화');
  // 「둘러보기 →」 — 깔끔한 라임 그라데이션, 과한 외곽 발광(라임 그림자) 제거
  assert.ok(idx.includes("colors={['#D9FF62', '#C8FB3F', '#BFF23A']}"));
  assert.ok(!/cta:\s*\{[^}]*shadowColor/.test(idx), '둘러보기 외곽 발광 제거');
  // 「간편 로그인 · 가입」 — 점 대신 얇은 구분선
  assert.ok(idx.includes('styles.captionLine') && idx.includes('간편 로그인 · 가입'));
  assert.ok(!idx.includes('loginDot'), '점(발광) 제거');
  // 문구 그대로
  assert.ok(idx.includes("'현장에 필요한 모든 것,\\n라임으로 시작하세요'"));
  assert.ok(idx.includes('휴대폰 번호로 로그인 · 가입'));
  for (const t of ['이용약관', '개인정보처리방침', '위치기반서비스 약관', '에 동의하게 됩니다']) assert.ok(idx.includes(t), t);
  // 브랜드 — 카드 위 왼쪽(배경 위) 시안 자리
  assert.ok(idx.includes('<Text style={styles.logo}>라임</Text>') && idx.includes('>LAIM</Text>'));
  assert.ok(idx.includes('건축 인테리어 필수 앱'));
  // 기존 동작 그대로 — 둘러보기 · 로그인 시트 · 소셜 로그인 · 약관 이동
  assert.ok(idx.includes('onPress={enter}') && idx.includes('router.replace(\'/home\')'));
  assert.ok(idx.includes('<LoginSheet') && idx.includes('<SocialLoginButtons'));
  assert.ok(idx.includes("router.push('/terms/terms')") && idx.includes("router.push('/terms/privacy')") && idx.includes("router.push('/terms/location')"));
});

test('소셜 로그인 4종 — 2×2 다크 유리 타일로 통일 · 아이콘만 공식 브랜드 색', () => {
  const soc = read('src/components/SocialLoginButtons.tsx');
  // 타일 공통: 짙은 유리 바탕 #141B16 · 얇은 흰 림 · 높이 48 · 라운드 14 · 밝은 글씨 하나
  assert.ok(soc.includes("backgroundColor: '#141B16'"));
  assert.ok(soc.includes("borderColor: 'rgba(255,255,255,0.13)'"));
  assert.ok(/tile: \{[\s\S]*?height: 48,[\s\S]*?borderRadius: 14,/.test(soc));
  assert.ok(soc.includes("const TILE_INK = '#F3F6F3'"));
  assert.ok(soc.includes('styles.tileHighlight'));
  // 원색 버튼(카카오 노랑 · 네이버 초록 · 구글 흰색 타일) 제거 — 아이콘 색으로만 남는다
  assert.ok(!soc.includes('colors.kakao') && !soc.includes('colors.naver'));
  assert.ok(!soc.includes("bg: '#FFFFFF'"), '구글 흰색 타일 제거');
  assert.ok(soc.includes("kakao: '#FEE500'") && soc.includes("naver: '#03C75A'") && soc.includes("google: '#4285F4'") && soc.includes("apple: '#FFFFFF'"));
  // 네이버는 초록 사각형 + 흰 N (공식 마크 느낌)
  assert.ok(soc.includes('styles.naverBadge') && soc.includes('styles.naverN'));
  // 2×2 — rowGap·columnGap 8 · 두 칸(flexBasis 46%)
  assert.ok(/grid: \{[\s\S]*?rowGap: 8,[\s\S]*?columnGap: 8,/.test(soc));
  assert.ok(soc.includes("flexBasis: '46%'"));
  // 동작 그대로 — 4종 · Apple 첫 자리 · 웹에는 없음 · 준비 중 배지
  assert.ok(soc.includes("if (Platform.OS === 'web') return null;"));
  assert.ok(soc.includes('준비 중'));
});
