// 실행: node --experimental-strip-types --test tests/imageUrl.test.mjs
// 2026-12-31 대표님 지시 — "목록 압축필수지 · 프로필 썸네일도 · 작게보이는 사진은 자동으로"
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  TIER_SIZE_LIMIT,
  TIER_TARGET_PX,
  recyclingKeyFor,
  resolveImageUri,
  resolveTier,
  tierForBox,
  tierForSize,
  tierTargetPx,
} from '../src/utils/imageUrl.ts';
import {
  DATA_URL_PREFIX_CHARS,
  UPLOAD_PRESETS,
  fitsUploadStep,
  presetFor,
  resizeActionFor,
  shouldTryNextStep,
} from '../src/domain/imageUpload.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('자동 티어 — ≤96px avatar(200px) · ≤220px thumb(400px) · 그 이상 full(1280px)', () => {
  assert.deepEqual(TIER_SIZE_LIMIT, { avatar: 96, thumb: 220 });
  assert.deepEqual(TIER_TARGET_PX, { avatar: 200, thumb: 400, full: 1280 });
  assert.equal(tierTargetPx('avatar'), 200);
  assert.equal(tierTargetPx('thumb'), 400);
  assert.equal(tierTargetPx('full'), 1280);

  // 경계값 그대로
  assert.equal(tierForSize(96), 'avatar');
  assert.equal(tierForSize(96.1), 'thumb');
  assert.equal(tierForSize(220), 'thumb');
  assert.equal(tierForSize(220.1), 'full');

  // 실제 화면 크기 — 아바타 34~68 · 목록 썸네일 64~160 · 상세·커버
  assert.equal(tierForSize(34), 'avatar');
  assert.equal(tierForSize(44), 'avatar');
  assert.equal(tierForSize(64), 'avatar');
  assert.equal(tierForSize(128), 'thumb');
  assert.equal(tierForSize(180), 'thumb');
  assert.equal(tierForSize(390), 'full');

  // 크기를 모르면 가장 큰 쪽(full) — 깨지지 않는 기본값
  assert.equal(tierForSize(0), 'full');
  assert.equal(tierForSize(-10), 'full');
  assert.equal(tierForSize(NaN), 'full');
  assert.equal(tierForSize(null), 'full');
  assert.equal(tierForSize(undefined), 'full');
});

test('가로·세로 상자 — 큰 쪽 기준 · 퍼센트/미지정은 full', () => {
  assert.equal(tierForBox(64, 64), 'avatar');
  assert.equal(tierForBox(96, 40), 'avatar');
  assert.equal(tierForBox(60, 200), 'thumb');
  assert.equal(tierForBox(220, 220), 'thumb');
  assert.equal(tierForBox(390, 844), 'full');
  assert.equal(tierForBox(undefined, undefined), 'full');
  assert.equal(tierForBox('100%', '100%'), 'full');
});

test('티어 결정 — 직접 지정 tier > sizeHint > style 의 숫자 width·height > full', () => {
  assert.equal(resolveTier({ tier: 'thumb', sizeHint: 44 }), 'thumb');
  assert.equal(resolveTier({ tier: 'avatar', style: { width: 390, height: 300 } }), 'avatar');
  assert.equal(resolveTier({ sizeHint: 64 }), 'avatar');
  assert.equal(resolveTier({ sizeHint: 160, style: { width: 390 } }), 'thumb');
  assert.equal(resolveTier({ style: { width: 64, height: 64 } }), 'avatar');
  assert.equal(resolveTier({ style: [{ width: 160 }, { borderRadius: 12 }] }), 'thumb');
  assert.equal(resolveTier({ style: { width: '100%', height: '100%' } }), 'full');
  assert.equal(resolveTier({ style: [{ width: '100%' }, { aspectRatio: 1.6 }] }), 'full');
  assert.equal(resolveTier({}), 'full');
});

test('resolveImageUri — 썸네일 변형이 있으면 티어에 맞춰 고르고, 없으면 원본으로 안전하게 폴백', () => {
  const dataUrl = 'data:image/jpeg;base64,AAAA';
  const full = 'https://laim.co.kr/img/sub-mok-kitchen.jpg';
  const variants = { uri: full, thumb: 'https://cdn.laim.co.kr/t/400.jpg', avatar: 'https://cdn.laim.co.kr/t/200.jpg' };

  // 변형이 다 있을 때
  assert.equal(resolveImageUri(variants, 'avatar'), variants.avatar);
  assert.equal(resolveImageUri(variants, 'thumb'), variants.thumb);
  assert.equal(resolveImageUri(variants, 'full'), variants.uri);

  // thumb 만 있을 때 — avatar 는 thumb → 원본 순으로 폴백
  assert.equal(resolveImageUri({ uri: full, thumb: variants.thumb }, 'avatar'), variants.thumb);
  assert.equal(resolveImageUri({ uri: full, thumb: variants.thumb }, 'thumb'), variants.thumb);

  // 변형이 없을 때(지금 data URL · 기존 서버 주소) — 어떤 티어든 원본 그대로
  assert.equal(resolveImageUri(dataUrl, 'avatar'), dataUrl);
  assert.equal(resolveImageUri(dataUrl, 'thumb'), dataUrl);
  assert.equal(resolveImageUri(dataUrl, 'full'), dataUrl);
  assert.equal(resolveImageUri({ uri: dataUrl }, 'avatar'), dataUrl);
  assert.equal(resolveImageUri({ uri: full, thumb: null, avatar: '  ' }, 'thumb'), full);

  // 번들 에셋(require 번호)은 그대로 — 썸네일 변형 없음
  assert.equal(resolveImageUri(7, 'thumb'), 7);
  assert.equal(resolveImageUri(7, 'avatar'), 7);

  // 빈 값은 null (그리지 않는다)
  assert.equal(resolveImageUri(null, 'full'), null);
  assert.equal(resolveImageUri(undefined, 'full'), null);
  assert.equal(resolveImageUri('', 'full'), null);
  assert.equal(resolveImageUri('   ', 'full'), null);
  assert.equal(resolveImageUri({}, 'thumb'), null);
});

test('recyclingKeyFor — data URL 은 통째로 쓰지 않고 짧고 안정적인 키로', () => {
  const a = 'data:image/jpeg;base64,' + 'A'.repeat(120_000) + 'tailAAAA';
  const b = 'data:image/jpeg;base64,' + 'A'.repeat(120_000) + 'tailBBBB';
  const ka = recyclingKeyFor(a);
  assert.ok(ka && ka.startsWith('data-'));
  assert.ok(ka.length <= 40, `key too long: ${ka.length}`);
  assert.equal(ka, recyclingKeyFor(a)); // 같은 사진 = 같은 키
  assert.notEqual(ka, recyclingKeyFor(b)); // 다른 사진 = 다른 키
  assert.ok(!ka.includes('AAAA'.repeat(10))); // 원본 문자열을 품지 않는다

  assert.equal(recyclingKeyFor(12), 'asset-12');
  assert.equal(recyclingKeyFor(undefined), undefined);
  assert.equal(recyclingKeyFor(null), undefined);
  assert.equal(recyclingKeyFor(''), undefined);

  const short = 'https://laim.co.kr/img/a.jpg';
  assert.equal(recyclingKeyFor(short), short);
  const long = 'https://laim.co.kr/' + 'x'.repeat(120) + '.jpg';
  assert.ok(recyclingKeyFor(long).length <= 72);
  assert.equal(recyclingKeyFor(long), recyclingKeyFor(long));
  assert.notEqual(recyclingKeyFor(long), recyclingKeyFor(long.replace('.jpg', '.png')));
});

test('업로드 프리셋 — 프로필 400px·0.78 · 구인·커뮤니티 1080px·0.68 · 서류 1280px·0.65', () => {
  assert.equal(UPLOAD_PRESETS.avatar.maxSide, 400);
  assert.equal(UPLOAD_PRESETS.avatar.quality, 0.78);
  assert.equal(UPLOAD_PRESETS.post.maxSide, 1080);
  assert.equal(UPLOAD_PRESETS.post.quality, 0.68);
  assert.equal(UPLOAD_PRESETS.doc.maxSide, 1280);
  assert.equal(UPLOAD_PRESETS.doc.quality, 0.65);
  assert.equal(DATA_URL_PREFIX_CHARS, 'data:image/jpeg;base64,'.length);

  // 예전(1280px·0.65)보다 작아진다 — 단계마다 해상도·품질이 올라가지 않고, 한도도 좁아진다
  for (const name of ['avatar', 'post', 'doc']) {
    const p = UPLOAD_PRESETS[name];
    assert.ok(p.steps.length >= 2, name);
    assert.equal(p.steps[0].maxSide, p.maxSide, name);
    assert.equal(p.steps[0].quality, p.quality, name);
    for (let i = 1; i < p.steps.length; i += 1) {
      assert.ok(p.steps[i].maxSide <= p.steps[i - 1].maxSide, `${name} step ${i} side`);
      assert.ok(p.steps[i].quality < p.steps[i - 1].quality, `${name} step ${i} quality`);
    }
  }
  assert.ok(UPLOAD_PRESETS.avatar.steps[0].maxChars <= 120_000);
  assert.ok(UPLOAD_PRESETS.post.steps[0].maxChars <= 420_000);
  assert.equal(presetFor('avatar').name, 'avatar');
  assert.equal(presetFor('doc').name, 'doc');
  assert.equal(presetFor('nope').name, 'post');
  assert.equal(presetFor(undefined).name, 'post');
});

test('resizeActionFor — 긴 변만 프리셋 크기로 줄인다 (작거나 모르면 null)', () => {
  assert.deepEqual(resizeActionFor(4032, 3024, 1080), { resize: { width: 1080 } });
  assert.deepEqual(resizeActionFor(3024, 4032, 1080), { resize: { height: 1080 } });
  assert.deepEqual(resizeActionFor(4000, 3000, 400), { resize: { width: 400 } });
  assert.equal(resizeActionFor(1080, 810, 1080), null);
  assert.equal(resizeActionFor(640, 480, 1080), null);
  assert.equal(resizeActionFor(0, 0, 1080), null);
  assert.equal(resizeActionFor(undefined, undefined, 1080), null);
});

test('단계 판정 — 한도 안에 들면 멈추고, 넘으면 마지막 단계 전까지 다음으로', () => {
  const steps = UPLOAD_PRESETS.post.steps;
  assert.equal(fitsUploadStep(300_000, steps[0]), true);
  assert.equal(fitsUploadStep(500_000, steps[0]), false);
  assert.equal(shouldTryNextStep(300_000, 0, steps), false);
  assert.equal(shouldTryNextStep(500_000, 0, steps), true);
  assert.equal(shouldTryNextStep(500_000, steps.length - 1, steps), false);
});

test('AppImage — 기본으로 memory-disk 캐시 · recyclingKey · 자동 티어 · 원본 폴백', () => {
  const src = read('src/components/AppImage.tsx');
  assert.ok(src.includes("cachePolicy = 'memory-disk'"));
  assert.ok(src.includes('recyclingKey={key}'));
  assert.ok(src.includes('recyclingKeyFor(picked)'));
  assert.ok(src.includes("contentFit = 'cover'"));
  assert.ok(src.includes('transition = 120'));
  assert.ok(src.includes('resolveTier({ tier, sizeHint, style })'));
  assert.ok(src.includes('resolveImageUri(source as ImageInput, resolvedTier)'));
});

test('목록·아바타 주요 컴포넌트는 AppImage 로 티어 지정 (avatar / thumb / full)', () => {
  const files = {
    'src/components/Avatar.tsx': 'tier="avatar"',
    'src/components/JobCard.tsx': 'tier="thumb"',
    'src/components/CommunityFeedRow.tsx': 'tier="thumb"',
    'src/components/CommunityCard.tsx': 'tier="thumb"',
    'src/components/JobDetailView.tsx': 'tier="full"',
    'src/components/PostDetailView.tsx': 'tier="full"',
    'src/components/ChatMediaViewer.tsx': 'tier="full"',
  };
  for (const [f, tier] of Object.entries(files)) {
    const src = read(f);
    assert.ok(src.includes("from '@/components/AppImage'") || src.includes("from './AppImage'"), `${f} AppImage import`);
    assert.ok(src.includes(tier), `${f} ${tier}`);
    assert.ok(!/import \{ Image \} from 'expo-image'/.test(src), `${f} 예전 expo-image Image import 제거`);
  }
  // SeekerCard 아바타는 Avatar(자동 avatar 티어)를 그대로 쓴다
  const seeker = read('src/components/SeekerCard.tsx');
  assert.ok(seeker.includes('<Avatar initial={p.initial} size={44} />'));
});

test('업로드 경로 — 프로필은 avatar(400px) · 서류는 doc(1280px) · 글 사진은 기본 post(1080px)', () => {
  const picker = read('src/utils/photoPicker.ts');
  assert.ok(picker.includes("preset: UploadPresetName = 'post'"));
  assert.ok(picker.includes('resizeActionFor(width, height, step.maxSide)'));
  assert.ok(picker.includes('shouldTryNextStep(best.length, i, preset.steps)'));
  assert.ok(picker.includes('const preset = presetFor(presetName);'));
  assert.ok(read('src/app/profile.tsx').includes("pickImages(1, 'avatar')"));
  assert.ok(read('src/app/verify.tsx').includes("pickImages(1, 'doc')"));
});
