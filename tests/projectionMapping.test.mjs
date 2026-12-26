// 실행: node --experimental-strip-types --test tests/projectionMapping.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ALIGNMENT_STEPS,
  ALIGNMENT_SYMPTOMS,
  BLEND_DEFAULT_GAMMA,
  BLEND_DEFAULT_OVERLAP,
  CORNER_KEYS,
  DEFAULT_BLEND_SETTINGS,
  EMPTY_SITUATION,
  applyHomography,
  blendCurveValue,
  buildBlendShareText,
  buildMappingJson,
  buildMappingJsonText,
  buildMaskSvg,
  buildOscScript,
  buildSituationPlan,
  calculateEdgeBlend,
  clampQuad,
  computeHomography,
  createDefaultQuad,
  normalizeQuad,
  photoToProjector,
  projectorToPhoto,
  quadArea,
  quadHealth,
  quadHomography,
  quadToPixels,
  resolutionByKey,
} from '../src/domain/projectionMapping.ts';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≒ ${b} (eps ${eps})`);

test('호모그래피: 단위 정사각형 → 기본 Quad 의 4점을 그대로 옮긴다', () => {
  const quad = createDefaultQuad();
  const h = quadHomography(quad);
  assert.ok(h && h.length === 9);
  const unit = {
    tl: { x: 0, y: 0 },
    tr: { x: 1, y: 0 },
    br: { x: 1, y: 1 },
    bl: { x: 0, y: 1 },
  };
  for (const k of CORNER_KEYS) {
    const out = applyHomography(h, unit[k]);
    close(out.x, quad[k].x, 1e-9);
    close(out.y, quad[k].y, 1e-9);
  }
});

test('호모그래피: 임의의 사다리꼴 Quad 도 네 모서리를 정확히 옮긴다', () => {
  const quad = {
    tl: { x: 0.12, y: 0.05 },
    tr: { x: 0.88, y: 0.11 },
    br: { x: 0.95, y: 0.9 },
    bl: { x: 0.04, y: 0.86 },
  };
  const h = quadHomography(quad);
  assert.ok(h);
  const src = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  const dst = CORNER_KEYS.map((k) => quad[k]);
  for (let i = 0; i < 4; i += 1) {
    const out = applyHomography(h, src[i]);
    close(out.x, dst[i].x, 1e-9);
    close(out.y, dst[i].y, 1e-9);
  }
  // 가운데 점은 두 대각선 교점 부근으로 간다 (단순 평균과 달라야 정상)
  const mid = applyHomography(h, { x: 0.5, y: 0.5 });
  assert.ok(mid.x > 0.45 && mid.x < 0.55);
  // 두 대각선의 실제 교점 — 위가 좁은 사다리꼴이라 평균(0.48)보다 위로 간다
  assert.ok(mid.y > 0.4 && mid.y < 0.48);
});

test('호모그래피: projectorToPhoto 와 photoToProjector 는 서로 역변환', () => {
  const quad = {
    tl: { x: 0.1, y: 0.08 },
    tr: { x: 0.9, y: 0.14 },
    br: { x: 0.94, y: 0.88 },
    bl: { x: 0.06, y: 0.92 },
  };
  const p = { x: 0.37, y: 0.61 };
  const photoPt = projectorToPhoto(quad, p);
  assert.ok(photoPt);
  const back = photoToProjector(quad, photoPt);
  assert.ok(back);
  close(back.x, p.x, 1e-8);
  close(back.y, p.y, 1e-8);
});

test('호모그래피: 일직선으로 뭉친 점은 null', () => {
  const col = [
    { x: 0, y: 0 },
    { x: 0.5, y: 0 },
    { x: 1, y: 0 },
    { x: 0.5, y: 0.02 },
  ];
  const unit = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  // y 차이가 아주 작으면 특이에 가까워 계산은 되지만, 완전히 같은 점이면 null
  const same = [
    { x: 0, y: 0 },
    { x: 0, y: 0 },
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ];
  assert.equal(computeHomography(unit, same), null);
  assert.equal(computeHomography(unit.slice(0, 3), unit.slice(0, 3)), null);
  // 일직선 위 점 4개 → 해가 없거나 거의 퇴화
  const flat = computeHomography(unit, [
    { x: 0, y: 0 },
    { x: 0.3, y: 0 },
    { x: 0.6, y: 0 },
    { x: 1, y: 0 },
  ]);
  assert.equal(flat, null);
  void col;
});

test('좌표 변환: 정규화 · 픽셀(1920×1080 · 1280×720 · 3840×2160) · 범위 제한', () => {
  const photoPx = {
    tl: { x: 400, y: 300 },
    tr: { x: 3600, y: 300 },
    br: { x: 3600, y: 2700 },
    bl: { x: 400, y: 2700 },
  };
  const norm = normalizeQuad(photoPx, 4000, 3000);
  close(norm.tl.x, 0.1, 1e-12);
  close(norm.br.y, 0.9, 1e-12);

  const px1080 = quadToPixels(norm, 1920, 1080);
  assert.deepEqual(px1080.tl, { x: 192, y: 108 });
  assert.deepEqual(px1080.tr, { x: 1728, y: 108 });
  assert.deepEqual(px1080.br, { x: 1728, y: 972 });
  assert.deepEqual(px1080.bl, { x: 192, y: 972 });

  const px720 = quadToPixels(norm, 1280, 720);
  assert.deepEqual(px720.tl, { x: 128, y: 72 });
  const px4k = quadToPixels(norm, 3840, 2160);
  assert.deepEqual(px4k.tr, { x: 3456, y: 216 });

  // 0..1 밖으로 나간 핀은 잘라 낸다
  const wild = clampQuad({ ...norm, tl: { x: -0.4, y: 1.7 } });
  assert.deepEqual(wild.tl, { x: 0, y: 1 });

  // 해상도 목록
  assert.deepEqual(resolutionByKey('1080p'), { key: '1080p', label: '1920×1080', width: 1920, height: 1080 });
  assert.equal(resolutionByKey('4k').width, 3840);
  assert.equal(resolutionByKey('720p').height, 720);
});

test('quadHealth: 기본 Quad 는 정상, 꼬인 순서·좁은 면적은 안내 문구', () => {
  const ok = quadHealth(createDefaultQuad());
  assert.equal(ok.ok, true);
  assert.equal(ok.message, null);
  assert.ok(ok.area > 0.6);

  // 순서가 꼬여 두 변이 서로 가로지르는(나비넥타이) 사각형 — TR 과 BR 을 맞바꿈
  const twisted = {
    tl: { x: 0.1, y: 0.1 },
    tr: { x: 0.1, y: 0.9 },
    br: { x: 0.9, y: 0.1 },
    bl: { x: 0.9, y: 0.9 },
  };
  const bad = quadHealth(twisted);
  assert.equal(bad.ok, false);
  assert.equal(bad.convex, false);
  assert.ok(bad.message && bad.message.includes('TL'));

  const tiny = quadHealth({
    tl: { x: 0.5, y: 0.5 },
    tr: { x: 0.52, y: 0.5 },
    br: { x: 0.52, y: 0.52 },
    bl: { x: 0.5, y: 0.52 },
  });
  assert.equal(tiny.ok, false);
  assert.ok(tiny.message && tiny.message.includes('좁게'));
  assert.ok(quadArea(createDefaultQuad()) > quadArea(tinyQuadFix()));
  function tinyQuadFix() {
    return { tl: { x: 0.5, y: 0.5 }, tr: { x: 0.52, y: 0.5 }, br: { x: 0.52, y: 0.52 }, bl: { x: 0.5, y: 0.52 } };
  }
});

test('SVG 마스크: 흑백 배경 + 흰색 폴리곤, 해상도별 크기', () => {
  const quad = {
    tl: { x: 0.1, y: 0.1 },
    tr: { x: 0.9, y: 0.1 },
    br: { x: 0.9, y: 0.9 },
    bl: { x: 0.1, y: 0.9 },
  };
  const svg = buildMaskSvg(quad, 1920, 1080);
  assert.ok(svg.startsWith('<svg '));
  assert.ok(svg.includes('xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(svg.includes('width="1920" height="1080" viewBox="0 0 1920 1080"'));
  assert.ok(svg.includes('<rect x="0" y="0" width="1920" height="1080" fill="#000000"/>'));
  assert.ok(svg.includes('<polygon points="192,108 1728,108 1728,972 192,972" fill="#ffffff"/>'));
  assert.ok(svg.trim().endsWith('</svg>'));

  const svg720 = buildMaskSvg(quad, 1280, 720);
  assert.ok(svg720.includes('points="128,72 1152,72 1152,648 128,648"'));
  const svg4k = buildMaskSvg(quad, 3840, 2160);
  assert.ok(svg4k.includes('points="384,216 3456,216 3456,1944 384,1944"'));

  // 반전 옵션 — 검정 폴리곤 + 흰 배경
  const inv = buildMaskSvg(quad, 1920, 1080, { invert: true });
  assert.ok(inv.includes('fill="#ffffff"'));
  assert.ok(inv.includes('fill="#000000"/>'));
});

test('Quad JSON: 정규화 · 픽셀 · MadMapper y-up 좌표 · OSC 주소', () => {
  const quad = {
    tl: { x: 0.1, y: 0.1 },
    tr: { x: 0.9, y: 0.1 },
    br: { x: 0.9, y: 0.8 },
    bl: { x: 0.1, y: 0.9 },
  };
  const input = {
    quad,
    output: { width: 1920, height: 1080 },
    photo: { width: 4000, height: 3000 },
    surfaceName: 'Wall Quad',
    createdAt: '2026-12-26T03:00:00.000Z',
  };
  const json = buildMappingJson(input);
  assert.equal(json.format, 'laim-mapping');
  assert.equal(json.version, 1);
  assert.equal(json.createdAt, '2026-12-26T03:00:00.000Z');
  assert.deepEqual(json.output, { width: 1920, height: 1080 });
  assert.deepEqual(json.corners.tl, { norm: [0.1, 0.1], px: [192, 108], photoPx: [400, 300] });
  assert.deepEqual(json.corners.br, { norm: [0.9, 0.8], px: [1728, 864], photoPx: [3600, 2400] });
  assert.equal(json.homography.length, 9);
  assert.equal(json.madmapper.surfaceName, 'Wall Quad');
  assert.equal(json.madmapper.handles.length, 4);

  const tl = json.madmapper.handles[0];
  assert.equal(tl.index, 0);
  assert.equal(tl.corner, 'tl');
  assert.deepEqual(tl.px, [192, 108]);
  // MadMapper 는 y 축이 위로 증가 → y = 1 - norm.y
  close(tl.x, 0.1, 1e-12);
  close(tl.y, 0.9, 1e-12);
  assert.equal(tl.oscX, '/surfaces/Wall Quad/handles/0/x');
  assert.equal(tl.oscY, '/surfaces/Wall Quad/handles/0/y');

  const br = json.madmapper.handles[2];
  assert.equal(br.corner, 'br');
  close(br.y, 0.2, 1e-12);
  assert.equal(br.oscX, '/surfaces/Wall Quad/handles/2/x');

  // 이름을 비우면 기본 서피스 이름
  const dflt = buildMappingJson({ quad, output: { width: 1280, height: 720 }, surfaceName: '  ' });
  assert.equal(dflt.madmapper.surfaceName, 'Quad 1');
  assert.equal(dflt.photo, null);
  assert.equal(dflt.corners.tl.photoPx, null);
  assert.equal(dflt.corners.tl.px[0], 128);

  // 문자열 버전은 그대로 파싱된다
  const text = buildMappingJsonText(input);
  assert.deepEqual(JSON.parse(text), json);
});

test('OSC 스크립트: python-osc 참고 스크립트에 서피스 이름과 4개 핸들 좌표', () => {
  const quad = createDefaultQuad();
  const script = buildOscScript({
    quad,
    output: { width: 1920, height: 1080 },
    surfaceName: 'Quad 1',
    createdAt: '2026-12-26T03:00:00.000Z',
  });
  assert.ok(script.includes('from pythonosc.udp_client import SimpleUDPClient'));
  assert.ok(script.includes('SURFACE = "Quad 1"'));
  assert.ok(script.includes('MM_PORT = 8000'));
  assert.equal((script.match(/\/surfaces\/\{SURFACE\}\/handles\/\{index\}\/x/g) ?? []).length, 1);
  assert.ok(script.includes('(0, 0.0800, 0.9200),  # TL (좌상)'));
  assert.ok(script.includes('(1, 0.9200, 0.9200),  # TR (우상)'));
  assert.ok(script.includes('(2, 0.9200, 0.0800),  # BR (우하)'));
  assert.ok(script.includes('(3, 0.0800, 0.0800),  # BL (좌하)'));
  assert.ok(script.includes('Copy OSC address'));
});

test('엣지 블렌딩(가로): 1920×1080 · 15% → 겹침 288px · 캔버스 3552×1080 · Input Rect', () => {
  const r = calculateEdgeBlend({ ...DEFAULT_BLEND_SETTINGS, arrangement: 'horizontal' });
  assert.equal(BLEND_DEFAULT_OVERLAP, 15);
  assert.equal(BLEND_DEFAULT_GAMMA, 2.2);
  assert.equal(r.overlapPercent, 15);
  assert.equal(r.overlapPx, 288);
  assert.deepEqual(r.canvas, { width: 3552, height: 1080 });
  assert.deepEqual(r.projectorA.inputRect, { x: 0, y: 0, w: 1920, h: 1080 });
  assert.deepEqual(r.projectorB.inputRect, { x: 1632, y: 0, w: 1920, h: 1080 });
  assert.deepEqual(r.projectorA.blendRect, { x: 1632, y: 0, w: 288, h: 1080 });
  assert.deepEqual(r.projectorB.blendRect, { x: 1632, y: 0, w: 288, h: 1080 });
  assert.equal(r.projectorA.blendSide, 'right');
  assert.equal(r.projectorB.blendSide, 'left');
  assert.equal(r.samples.length, 21);
});

test('엣지 블렌딩(세로): 1920×1080 · 15% → 겹침 162px · 캔버스 1920×1998 · A 위 / B 아래', () => {
  const r = calculateEdgeBlend({ ...DEFAULT_BLEND_SETTINGS, arrangement: 'vertical' });
  assert.equal(r.overlapPx, 162);
  assert.deepEqual(r.canvas, { width: 1920, height: 1998 });
  assert.deepEqual(r.projectorA.inputRect, { x: 0, y: 0, w: 1920, h: 1080 });
  assert.deepEqual(r.projectorB.inputRect, { x: 0, y: 918, w: 1920, h: 1080 });
  assert.deepEqual(r.projectorA.blendRect, { x: 0, y: 918, w: 1920, h: 162 });
  assert.equal(r.projectorA.blendSide, 'bottom');
  assert.equal(r.projectorB.blendSide, 'top');
});

test('엣지 블렌딩(세로 · 720p · 20%): 겹침은 세로 길이 기준', () => {
  const r = calculateEdgeBlend({
    arrangement: 'vertical',
    width: 1280,
    height: 720,
    overlapPercent: 20,
    gamma: 2.2,
    curve: 'linear',
    samples: 11,
  });
  assert.equal(r.overlapPx, 144); // 720 × 20%
  assert.deepEqual(r.canvas, { width: 1280, height: 1296 });
  assert.deepEqual(r.projectorB.inputRect, { x: 0, y: 576, w: 1280, h: 720 });
  assert.equal(r.samples.length, 11);
});

test('엣지 블렌딩 곡선: 페이드 커브별 값과 감마 보정 후 합산 밝기 1', () => {
  close(blendCurveValue('linear', 0.25), 0.25, 1e-12);
  close(blendCurveValue('smoothstep', 0.25), 0.25 * 0.25 * (3 - 0.5), 1e-12); // 0.15625
  close(blendCurveValue('smoothstep', 0.5), 0.5, 1e-12);
  close(blendCurveValue('cosine', 0.5), 0.5, 1e-12);
  close(blendCurveValue('cosine', 0.25), (1 - Math.cos(Math.PI * 0.25)) / 2, 1e-12);
  close(blendCurveValue('linear', -1), 0, 1e-12);
  close(blendCurveValue('linear', 4), 1, 1e-12);

  for (const curve of ['linear', 'smoothstep', 'cosine']) {
    for (const gamma of [1.0, 1.8, 2.2, 3.0]) {
      const r = calculateEdgeBlend({
        arrangement: 'horizontal',
        width: 1920,
        height: 1080,
        overlapPercent: 15,
        gamma,
        curve,
        samples: 41,
      });
      // 모든 샘플에서 합산 밝기 = 1 (감마 보정이 맞으면 겹침 구간에 밝은/어두운 띠가 없다)
      for (const s of r.samples) {
        close(s.sum, 1, 1e-9);
        close(s.aBrightness + s.bBrightness, s.sum, 1e-12);
      }
      close(r.uniformity.min, 1, 1e-9);
      close(r.uniformity.max, 1, 1e-9);

      // 양 끝: 겹침 시작은 A 100%, 끝은 B 100%
      const first = r.samples[0];
      const last = r.samples[r.samples.length - 1];
      close(first.t, 0, 1e-12);
      close(last.t, 1, 1e-12);
      close(first.aSignal, 1, 1e-12);
      close(first.bSignal, 0, 1e-12);
      close(last.aSignal, 0, 1e-12);
      close(last.bSignal, 1, 1e-12);
    }
  }
});

test('엣지 블렌딩 감마: Gamma 2.2 보정 신호는 선형 신호보다 밝고, Gamma 1.0 은 선형 그대로', () => {
  const base = {
    arrangement: 'horizontal',
    width: 1920,
    height: 1080,
    overlapPercent: 15,
    curve: 'linear',
    samples: 5, // t = 0, 0.25, 0.5, 0.75, 1
  };
  const g1 = calculateEdgeBlend({ ...base, gamma: 1.0 });
  const g22 = calculateEdgeBlend({ ...base, gamma: 2.2 });
  const g22Half = g22.samples[2];

  close(g1.samples[2].aSignal, 0.5, 1e-12);
  close(g1.samples[2].bSignal, 0.5, 1e-12);
  // 0.5^(1/2.2) ≈ 0.72974 — 감마 보정으로 신호가 올라간다
  close(g22Half.aSignal, Math.pow(0.5, 1 / 2.2), 1e-12);
  assert.ok(g22Half.aSignal > 0.72 && g22Half.aSignal < 0.74);
  close(g22Half.bSignal, g22Half.aSignal, 1e-12);
  // t = 0.25 → A 신호 = 0.75^(1/2.2)
  close(g22.samples[1].aSignal, Math.pow(0.75, 1 / 2.2), 1e-12);
  assert.ok(g22.samples[1].aSignal > g1.samples[1].aSignal);
  // 두 경우 모두 빛의 합은 1
  close(g22Half.sum, 1, 1e-9);
  close(g1.samples[2].sum, 1, 1e-9);
});

test('엣지 블렌딩: 겹침 % · 감마 범위 제한 (5~35% · 1.0~3.0)', () => {
  const hi = calculateEdgeBlend({
    arrangement: 'horizontal',
    width: 1920,
    height: 1080,
    overlapPercent: 80,
    gamma: 7,
    curve: 'linear',
  });
  assert.equal(hi.overlapPercent, 35);
  assert.equal(hi.overlapPx, 672);
  assert.equal(hi.gamma, 3);

  const lo = calculateEdgeBlend({
    arrangement: 'horizontal',
    width: 1920,
    height: 1080,
    overlapPercent: 1,
    gamma: 0.2,
    curve: 'linear',
  });
  assert.equal(lo.overlapPercent, 5);
  assert.equal(lo.overlapPx, 96);
  assert.equal(lo.gamma, 1);
});

test('엣지 블렌딩: 합산 밝기 곡선 샘플은 대칭이고 세 커브 모두 가운데가 0.5 빛', () => {
  for (const curve of ['linear', 'smoothstep', 'cosine']) {
    const r = calculateEdgeBlend({
      arrangement: 'horizontal',
      width: 1920,
      height: 1080,
      overlapPercent: 15,
      gamma: 2.2,
      curve,
      samples: 5,
    });
    const [s0, s1, s2, s3, s4] = r.samples;
    close(s0.aBrightness, 1, 1e-12);
    close(s4.bBrightness, 1, 1e-12);
    close(s1.aBrightness, s3.bBrightness, 1e-12);
    close(s1.bBrightness, s3.aBrightness, 1e-12);
    close(s2.aBrightness, 0.5, 1e-12);
    close(s2.bBrightness, 0.5, 1e-12);
    // 가운데 마스크 신호는 0.5^(1/2.2)
    close(s2.aSignal, Math.pow(0.5, 1 / 2.2), 1e-12);
  }
});

test('엣지 블렌딩 공유 텍스트: 캔버스 · Input Rect · 겹침 px · 감마', () => {
  const text = buildBlendShareText({ ...DEFAULT_BLEND_SETTINGS, arrangement: 'horizontal' });
  assert.ok(text.includes('[라임 매핑 · 2대 엣지 블렌딩]'));
  assert.ok(text.includes('배치: 가로 (좌·우) · 해상도 1920×1080 · 겹침 15% (288px) · Gamma 2.2 · 커브 선형 (linear)'));
  assert.ok(text.includes('전체 캔버스: 3552×1080px'));
  assert.ok(text.includes('프로젝터 A Input Rect: x 0 · y 0 · w 1920 · h 1080  (Soft Edge 오른쪽 288px)'));
  assert.ok(text.includes('프로젝터 B Input Rect: x 1632 · y 0 · w 1920 · h 1080  (Soft Edge 왼쪽 288px)'));
  assert.ok(text.includes('겹침 구간(캔버스 좌표): x 1632 · y 0 · w 288 · h 1080'));
  assert.ok(text.includes('겹침 가운데 마스크 신호: A 0.730 · B 0.730 → 합산 밝기 1.000'));
});

test('가운데 정렬 코치: 증상 6종 · 어느 코너를 미는지 · 감마 방향', () => {
  assert.equal(ALIGNMENT_SYMPTOMS.length, 6);
  const ids = ALIGNMENT_SYMPTOMS.map((s) => s.id);
  assert.deepEqual(ids, ['tilted-seam', 'height-gap', 'double-grid', 'bowed-center', 'hot-center', 'dark-band']);
  for (const s of ALIGNMENT_SYMPTOMS) {
    assert.ok(s.title.length > 4);
    assert.ok(s.looks.length > 5);
    assert.ok(s.cause.length > 5);
    assert.ok(s.where.length > 5);
    assert.ok(s.steps.length >= 3);
    for (const step of s.steps) assert.ok(step.length > 8);
  }
  const tilted = ALIGNMENT_SYMPTOMS.find((s) => s.id === 'tilted-seam');
  assert.deepEqual(tilted.targetCorners, ['tl', 'bl']);
  assert.ok(tilted.where.includes('A는 고정'));
  assert.ok(tilted.steps.join(' ').includes('TL'));
  assert.ok(tilted.steps.join(' ').includes('BL'));

  const gap = ALIGNMENT_SYMPTOMS.find((s) => s.id === 'height-gap');
  assert.deepEqual(gap.targetCorners, ['tl', 'tr', 'bl', 'br']);
  assert.ok(gap.steps.join(' ').includes('렌즈'));
  assert.ok(gap.where.includes('같은 px'));

  const dbl = ALIGNMENT_SYMPTOMS.find((s) => s.id === 'double-grid');
  assert.deepEqual(dbl.targetCorners, ['tr', 'br']);
  assert.ok(dbl.where.includes('Input Crop'));

  const bowed = ALIGNMENT_SYMPTOMS.find((s) => s.id === 'bowed-center');
  assert.equal(bowed.highlight, 'mesh');
  assert.ok(bowed.where.includes('Mesh Warping'));
  assert.ok(bowed.steps.join(' ').includes('2×2'));

  const hot = ALIGNMENT_SYMPTOMS.find((s) => s.id === 'hot-center');
  assert.equal(hot.highlight, 'overlap');
  assert.ok(hot.gammaHint.includes('2.2'));
  assert.ok(hot.where.includes('Gamma를 2.2'));

  const dark = ALIGNMENT_SYMPTOMS.find((s) => s.id === 'dark-band');
  assert.equal(dark.highlight, 'overlap');
  assert.ok(dark.gammaHint.includes('1.8'));
  assert.ok(dark.gammaHint.includes('2.0'));
});

test('가운데 정렬 코치: 5단계 체크리스트 순서', () => {
  assert.equal(ALIGNMENT_STEPS.length, 5);
  assert.deepEqual(ALIGNMENT_STEPS.map((s) => s.no), [1, 2, 3, 4, 5]);
  assert.ok(ALIGNMENT_STEPS[0].title.includes('Soft Edge 끄기'));
  assert.ok(ALIGNMENT_STEPS[1].title.includes('높이') && ALIGNMENT_STEPS[1].title.includes('수평'));
  assert.ok(ALIGNMENT_STEPS[2].title.includes('A 고정'));
  assert.ok(ALIGNMENT_STEPS[3].title.includes('B만'));
  assert.ok(ALIGNMENT_STEPS[4].title.includes('Gamma 2.2'));
  for (const s of ALIGNMENT_STEPS) {
    assert.ok(s.detail.length > 10);
    assert.ok(s.tip.length > 3);
  }
  assert.equal(new Set(ALIGNMENT_STEPS.map((s) => s.id)).size, 5);
});

test('현장 상황 파악: 선택값에 따라 먼저 볼 탭과 추천 순서', () => {
  assert.equal(buildSituationPlan(EMPTY_SITUATION), null);
  assert.equal(buildSituationPlan({ projectors: 'two-h', wall: 'flat', state: null }), null);

  // 처음 세팅 · 2대 가로 · 평면 → 패턴·가이드부터
  const fresh = buildSituationPlan({ projectors: 'two-h', wall: 'flat', state: 'fresh' });
  assert.ok(fresh);
  assert.equal(fresh.tab, 'guide');
  assert.ok(fresh.headline.includes('2대 가로'));
  assert.ok(fresh.steps.length >= 4);
  assert.ok(fresh.steps[0].includes('패턴'));
  assert.equal(fresh.warnings.length, 0);

  // 가운데 안 맞음 → 가운데 정렬 코치부터
  const center = buildSituationPlan({ projectors: 'two-v', wall: 'flat', state: 'center' });
  assert.ok(center);
  assert.equal(center.tab, 'coach');
  assert.ok(center.headline.includes('2대 세로'));
  assert.ok(center.steps[0].includes('증상 카드'));
  assert.ok(center.steps.join(' ').includes('A 고정'));

  // 밝기 이상 → 엣지 블렌딩부터
  const bright = buildSituationPlan({ projectors: 'two-h', wall: 'flat', state: 'brightness' });
  assert.ok(bright);
  assert.equal(bright.tab, 'blend');
  assert.ok(bright.steps.join(' ').includes('Gamma'));
  assert.ok(bright.warnings.some((w) => w.includes('밝기')));

  // 1대 → 보정 · 4점
  const one = buildSituationPlan({ projectors: 'one', wall: 'flat', state: 'fresh' });
  assert.ok(one);
  assert.equal(one.tab, 'fix');
  assert.ok(one.steps.join(' ').includes('SVG 마스크'));
  assert.ok(one.steps.join(' ').includes('4개 핀'));

  // 곡면 벽 경고
  const curved = buildSituationPlan({ projectors: 'two-h', wall: 'curved', state: 'fresh' });
  assert.ok(curved);
  assert.ok(curved.warnings.some((w) => w.includes('Mesh Warping')));

  // 모서리·기둥 경고
  const corner = buildSituationPlan({ projectors: 'two-h', wall: 'corner', state: 'center' });
  assert.ok(corner);
  assert.ok(corner.warnings.some((w) => w.includes('내부 마스크')));
});
