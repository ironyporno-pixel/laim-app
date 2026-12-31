// 실행: node --experimental-strip-types --test tests/coverageOverlay.test.mjs
//
// 빌드 31 · AR 커버리지 표시(찍은 표면 조각만 라임색) — Swift 소스 정적 검증 + 상수·색 대비 계산.
// Xcode(swiftc)가 없는 곳이라 컴파일 대신, Swift 파일에 실제로 들어 있는 상수를 읽어
// 성능 예산 · 투명도 · 색 대비 · 계단 완화 값(JS 미러와 일치) · 연결 고리를 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { STAIR_DETAIL_RELAX, SURFACE_GRADE_RULES } from '../src/domain/coverageGuide.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const IOS = path.resolve(HERE, '../modules/laim-walk/ios');
const read = (name) => fs.readFileSync(path.join(IOS, name), 'utf8');

const overlay = read('WalkCoverageOverlay.swift');
const surface = read('WalkSurfaceCoverage.swift');
const capture = read('WalkCaptureView.swift');

function numConst(src, name) {
  const m = new RegExp(`static\\s+let\\s+${name}(?:\\s*:[^=\\n]+)?\\s*=\\s*([0-9.]+)`).exec(src);
  assert.ok(m, `Swift 상수 ${name} 를 찾지 못함`);
  const v = Number(m[1]);
  assert.ok(Number.isFinite(v), `${name} 값이 숫자가 아님: ${m[1]}`);
  return v;
}

/* ───────────── 색 대비 (WCAG 2.x) ───────────── */

function srgbToLinear(c) {
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function luminance([r, g, b]) {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}
function contrast(fg, bg) {
  const a = luminance(fg);
  const b = luminance(bg);
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}
function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
/** 반투명 라임(fg)을 어두운 카메라 배경(bg) 위에 합성한 실제 색 */
function composite(fg, alpha, bg) {
  return [0, 1, 2].map((i) => fg[i] * alpha + bg[i] * (1 - alpha));
}

test('라임색은 앱 LIME(#C8FF3E)과 같고, 어두운 카메라 화면 위에서 충분히 보인다', () => {
  const r = numConst(overlay, 'limeR');
  const g = numConst(overlay, 'limeG');
  const b = numConst(overlay, 'limeB');
  const appLime = hexToRgb('#C8FF3E');
  assert.ok(Math.abs(r - appLime[0]) < 0.001, `limeR ${r} vs ${appLime[0]}`);
  assert.ok(Math.abs(g - appLime[1]) < 0.001, `limeG ${g} vs ${appLime[1]}`);
  assert.ok(Math.abs(b - appLime[2]) < 0.001, `limeB ${b} vs ${appLime[2]}`);

  const lime = [r, g, b];
  const fillAlpha = numConst(overlay, 'fillAlpha');
  const lineAlpha = numConst(overlay, 'lineAlpha');
  const fill = composite(lime, fillAlpha, [0, 0, 0]);
  const line = composite(lime, lineAlpha, [0, 0, 0]);
  const report = [];
  for (const hex of ['#000000', '#050608', '#1C1C1E', '#303030']) {
    const bg = hexToRgb(hex);
    const cFill = contrast(composite(lime, fillAlpha, bg), bg);
    const cLine = contrast(composite(lime, lineAlpha, bg), bg);
    report.push(`${hex}: 채움 ${cFill.toFixed(2)}:1 · 선 ${cLine.toFixed(2)}:1`);
    // 그래픽 요소(WCAG 비텍스트 대비) 기준 3:1 — 선은 넘어야 하고, 반투명 채움은 1.5:1 이상(옅은 덮임)
    assert.ok(cLine >= 3, `테두리 선 대비 ${cLine.toFixed(2)} < 3 (${hex})`);
    assert.ok(cFill >= 1.5, `채움 대비 ${cFill.toFixed(2)} < 1.5 (${hex})`);
  }
  assert.ok(contrast(lime, [0, 0, 0]) > 15, '라임 원색이 검정 위에서 선명해야');
  // fillAlpha · lineAlpha · fill 은 계산용
  assert.ok(fill.every((v) => v >= 0));
  assert.ok(line.every((v) => v >= 0));
  // 보고용 수치를 테스트 이름에 남기지 않고 assert 메시지로만 — node --test 출력에서 확인 가능
  assert.ok(report.length === 4);
});

test('투명도·크기·부피 — 카메라 화면을 가리지 않을 만큼 옅고, 복셀(0.25m) 안쪽 정사각형', () => {
  const fillAlpha = numConst(overlay, 'fillAlpha');
  const lineAlpha = numConst(overlay, 'lineAlpha');
  assert.ok(fillAlpha > 0 && fillAlpha <= 0.5, `fillAlpha ${fillAlpha} 는 0.5 이하`);
  assert.ok(lineAlpha > fillAlpha && lineAlpha <= 0.85, `lineAlpha ${lineAlpha}`);

  const voxel = numConst(surface, 'voxelSize');
  const half = numConst(overlay, 'quadHalfSize');
  assert.ok(half * 2 <= voxel + 1e-6, `정사각형 한 변 ${half * 2}m 가 복셀 ${voxel}m 보다 크면 안 됨`);
  assert.ok(half * 2 >= voxel * 0.6, `정사각형 한 변 ${half * 2}m 가 너무 작음`);
  // 격자 결이 보일 만큼 칸 경계에 틈이 있어야 (한 변 < 0.25)
  assert.ok(half * 2 < voxel, '조각 사이에 틈(격자 결)이 있어야');
  const lift = numConst(overlay, 'liftOffset');
  const lineLift = numConst(overlay, 'lineLiftOffset');
  assert.ok(lift > 0 && lineLift > lift, '테두리 선은 채움보다 조금 더 띄워야');
});

test('성능 예산 — 한 번에 채움 2000조각(삼각형 4000) · 테두리 500조각(선분 2000) 이하', () => {
  const maxFill = numConst(overlay, 'maxFillQuads');
  const maxOutline = numConst(overlay, 'maxOutlineQuads');
  assert.ok(maxFill <= 2500, `maxFillQuads ${maxFill} ≤ 2500`);
  assert.ok(maxOutline <= 800, `maxOutlineQuads ${maxOutline} ≤ 800`);
  assert.ok(maxOutline <= maxFill);
  const triangles = maxFill * 2;
  const segments = maxOutline * 4;
  const vertices = maxFill * 4 + maxOutline * 4;
  assert.ok(triangles <= 6000, `삼각형 ${triangles} ≤ 6000`);
  assert.ok(segments <= 3000, `선분 ${segments} ≤ 3000`);
  assert.ok(vertices <= 12000, `꼭짓점 ${vertices} ≤ 12000`);
  // 예산이 0 이 아니어야 실제로 그린다
  assert.ok(triangles > 0 && segments > 0);
  // 갱신 간격 — 매 프레임 재생성하지 않는다
  const interval = numConst(overlay, 'rebuildInterval');
  assert.ok(interval >= 0.3, `rebuildInterval ${interval}s ≥ 0.3s`);
  // 테스트 출력용 계산값 (숫자 검증)
  assert.deepEqual(
    { maxFillQuads: maxFill, maxOutlineQuads: maxOutline, triangles, segments, vertices },
    { maxFillQuads: 2000, maxOutlineQuads: 500, triangles: 4000, segments: 2000, vertices: 10000 },
  );
});

test('찍은 조각만 라임 — 덜 찍힌 곳·완료 배지·다른 색은 그리지 않는다', () => {
  // 색은 라임 하나뿐 (UIColor 는 makeMaterial 한 곳)
  const colorUses = overlay.match(/UIColor\(/g) ?? [];
  assert.equal(colorUses.length, 1, 'UIColor 는 라임색 한 곳에서만');
  // 미찍힘/완료 관련 그리기·문구가 없어야 (대표님 정정: 덜 찍힌 색 X, "다 찍었어요" X)
  for (const word of ['orange', 'amber', 'yellow', 'pending', 'uncovered', 'SCNText', '다 찍었어요']) {
    assert.ok(!overlay.includes(word), `WalkCoverageOverlay.swift 에 '${word}' 가 없어야`);
  }
  // 그리는 대상은 covered && grade != skip 뿐
  assert.match(surface, /for \(_, vox\) in voxels where vox\.covered && vox\.grade != \.skip/);
  assert.match(surface, /func coveredDisplayCells\(limit: Int, camPos: SIMD3<Float>\?\)/);
  // 갱신은 revision 이 바뀔 때만 — update 안에 early return 두 개
  assert.match(overlay, /guard revision != lastRevision else \{ return \}/);
  assert.match(overlay, /guard now - lastBuildTime >= WalkCoverageOverlay\.rebuildInterval else \{ return \}/);
});

test('계단 완화 — Swift 상수가 JS 미러(STAIR_DETAIL_RELAX)와 같고, detail 조각에만 적용', () => {
  const swiftAngle = numConst(surface, 'stairDetailMaxAngleDeg');
  const swiftDist = numConst(surface, 'stairDetailMaxDistM');
  assert.equal(swiftAngle, STAIR_DETAIL_RELAX.maxAngleDeg);
  assert.equal(swiftDist, STAIR_DETAIL_RELAX.maxDistM);
  // 기본 detail 기준보다 느슨해야 의미가 있다
  assert.ok(swiftAngle > SURFACE_GRADE_RULES.detail.maxAngleDeg);
  assert.ok(swiftDist > SURFACE_GRADE_RULES.detail.maxDistM);
  // 완화는 detail 에만 (JS 미러) · Swift 도 g == .detail 일 때만
  assert.match(surface, /let relax = stairActive && g == \.detail/);
  assert.match(surface, /let relax = relaxStairs && g == \.detail/);
  // 완화 기준으로 찍힌 조각은 계단 구역을 벗어나도 계속 찍힌 것으로 남는다
  assert.match(surface, /vox\.stairRelax = true/);
  assert.match(surface, /var stairRelax: Bool = false/);
  // 프레임 수 기준은 완화하지 않는다 (JS 미러)
  assert.equal(SURFACE_GRADE_RULES.detail.frames, 2);
});

test('연결 고리 — WalkCaptureView 가 표시 노드를 scene 에 넣고, revision 바뀔 때만 갱신하고, 리셋한다', () => {
  assert.match(capture, /scene\.rootNode\.addChildNode\(coverageOverlay\.root\)/);
  assert.match(capture, /private let coverageOverlay = WalkCoverageOverlay\(\)/);
  assert.match(
    capture,
    /coverageOverlay\.update\(revision: surfaceCoverage\.revision, now: now, camPos: pos\)/,
  );
  assert.match(capture, /surfaceCoverage\.tick\(frame: frame, session: session, now: now, stairActive: stairDetector\.isStairZone\(now: now\)\)/);
  const resets = capture.match(/coverageOverlay\.reset\(\)/g) ?? [];
  assert.ok(resets.length >= 3, `coverageOverlay.reset() ${resets.length}곳 (startARSession · stopCapture · resetCoverage)`);
  // 계단 감지 갱신은 한 곳에서만 (tick 전에)
  const stairUpdates = capture.match(/_ = stairDetector\.update\(pos: pos, now: now\)/g) ?? [];
  assert.equal(stairUpdates.length, 1, 'stairDetector.update 는 한 곳');
  const idxStair = capture.indexOf('_ = stairDetector.update(pos: pos, now: now)');
  const idxTick = capture.indexOf('surfaceCoverage.tick(frame: frame');
  assert.ok(idxStair >= 0 && idxTick > idxStair, '계단 판정을 표면 판정보다 먼저 갱신');
  // 줄자 표시(overlayRoot)와 따로 — rebuildMeasureNodes 가 지우지 않는다
  assert.match(surface, /func isStairZone\(now: TimeInterval\) -> Bool/);
  // revision 은 찍힘 전환 · 새 조각 · 등급 변화에서 오른다
  const revBumps = surface.match(/revision &\+=\s*1/g) ?? [];
  assert.ok(revBumps.length >= 3, `revision 증가 지점 ${revBumps.length}곳`);
});

/* ───────────── 정적 문법 안전 점검 (컴파일러가 없으니 중괄호 짝 · 문자열) ───────────── */

function braceBalance(src, label) {
  let depth = 0;
  let i = 0;
  let line = 1;
  let inLine = false;
  let inBlock = false;
  let inStr = false;
  let inMulti = false;
  while (i < src.length) {
    const ch = src[i];
    const nx = src[i + 1];
    if (ch === '\n') {
      line += 1;
      inLine = false;
      i += 1;
      continue;
    }
    if (inLine) {
      i += 1;
      continue;
    }
    if (inBlock) {
      if (ch === '*' && nx === '/') {
        inBlock = false;
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }
    if (inMulti) {
      if (ch === '"' && nx === '"' && src[i + 2] === '"') {
        inMulti = false;
        i += 3;
        continue;
      }
      i += 1;
      continue;
    }
    if (inStr) {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === '"') inStr = false;
      i += 1;
      continue;
    }
    if (ch === '/' && nx === '/') {
      inLine = true;
      i += 2;
      continue;
    }
    if (ch === '/' && nx === '*') {
      inBlock = true;
      i += 2;
      continue;
    }
    if (ch === '"' && nx === '"' && src[i + 2] === '"') {
      inMulti = true;
      i += 3;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      i += 1;
      continue;
    }
    if (ch === '{') depth += 1;
    if (ch === '}') {
      depth -= 1;
      assert.ok(depth >= 0, `${label}:${line} 에서 닫는 중괄호가 먼저 나옴`);
    }
    i += 1;
  }
  assert.equal(depth, 0, `${label}: 중괄호 짝이 안 맞음 (남은 depth ${depth})`);
  assert.ok(!inStr && !inBlock && !inMulti, `${label}: 닫히지 않은 문자열·주석`);
}

test('Swift 정적 안전 점검 — 중괄호 짝 · 새 파일 구조', () => {
  braceBalance(overlay, 'WalkCoverageOverlay.swift');
  braceBalance(surface, 'WalkSurfaceCoverage.swift');
  braceBalance(capture, 'WalkCaptureView.swift');

  // 새 파일 구조: WalkCoverageOverlay 클래스 · reset · update · rebuild · makeMaterial
  assert.match(overlay, /final class WalkCoverageOverlay \{/);
  assert.match(overlay, /func reset\(\)/);
  assert.match(overlay, /func update\(/);
  assert.match(overlay, /private func rebuild\(/);
  assert.match(overlay, /SCNGeometryElement\(/);
  assert.match(overlay, /primitiveType: \.triangles/);
  assert.match(overlay, /primitiveType: \.line/);
  assert.match(overlay, /material\.lightingModel = \.constant/);
  assert.match(overlay, /material\.writesToDepthBuffer = false/);
  // podspec 이 ios 폴더의 모든 swift 를 잡는다
  const podspec = read('LaimWalk.podspec');
  assert.match(podspec, /source_files.*swift/);
});
