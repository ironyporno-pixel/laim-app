// 실행: node --experimental-strip-types --test tests/laserScene.test.mjs   (Node 22.11)
import test from 'node:test';
import assert from 'node:assert/strict';

import { buildLaserScene } from '../src/domain/laserScene.ts';

test('laserScene — 격자·윤곽·핵심·안내선 선분과 노드를 만들고 모든 좌표가 유한하다', () => {
  const scene = buildLaserScene(390, 844);
  assert.equal(scene.width, 390);
  assert.equal(scene.height, 844);
  assert.equal(scene.scanTop, 0);
  assert.equal(scene.scanBottom, 844);
  assert.ok(scene.segs.length > 50, `segs=${scene.segs.length}`);
  assert.ok(scene.nodes.length > 0, 'nodes');

  const kinds = new Set(scene.segs.map((s) => s.kind));
  for (const k of ['grid', 'edge', 'core', 'guide']) assert.ok(kinds.has(k), `kind ${k}`);

  for (const s of scene.segs) {
    for (const v of [s.x1, s.y1, s.x2, s.y2, s.alpha, s.width]) {
      assert.ok(Number.isFinite(v), `non-finite ${v}`);
    }
    assert.ok(s.alpha > 0 && s.alpha <= 1, `alpha=${s.alpha}`);
    assert.ok(s.width > 0, `width=${s.width}`);
    assert.ok(Math.hypot(s.x2 - s.x1, s.y2 - s.y1) >= 0.75, 'too short segment');
    assert.equal(typeof s.glow, 'boolean');
  }
  for (const n of scene.nodes) {
    assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y) && n.alpha > 0 && n.alpha <= 1);
  }
});

test('laserScene — 건축 볼륨과 노드는 어떤 기기 화면에서도 화면 안에 들어온다', () => {
  const sizes = [
    [320, 568],
    [375, 667],
    [390, 844],
    [430, 932],
    [768, 1024],
  ];
  for (const [w, h] of sizes) {
    const scene = buildLaserScene(w, h);
    assert.equal(scene.width, w);
    assert.equal(scene.height, h);
    const model = scene.segs.filter((s) => s.kind !== 'grid');
    assert.ok(model.length > 20, `${w}x${h} model segs`);
    for (const s of model) {
      for (const [x, y] of [
        [s.x1, s.y1],
        [s.x2, s.y2],
      ]) {
        assert.ok(x >= -1 && x <= w + 1, `${w}x${h} x=${x}`);
        assert.ok(y >= -1 && y <= h + 1, `${w}x${h} y=${y}`);
      }
    }
    for (const n of scene.nodes) {
      assert.ok(n.x >= 0 && n.x <= w, `${w}x${h} node x=${n.x}`);
      assert.ok(n.y >= 0 && n.y <= h, `${w}x${h} node y=${n.y}`);
    }
  }
});

test('laserScene — 0 이하 크기여도 터지지 않고 NaN 을 만들지 않는다', () => {
  const scene = buildLaserScene(0, 0);
  assert.equal(scene.width, 1);
  assert.equal(scene.height, 1);
  for (const s of scene.segs) {
    for (const v of [s.x1, s.y1, s.x2, s.y2, s.alpha, s.width]) assert.ok(Number.isFinite(v));
  }
});
