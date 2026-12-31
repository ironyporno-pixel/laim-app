// 실행: node --experimental-strip-types --test tests/coverageOverlay.test.mjs
//
// 빌드 32 · AR 커버리지 표시(부드럽게·기준 완화) — Swift 소스 정적 검증 + 상수·색 대비 계산.
// Xcode(swiftc)가 없는 곳이라 컴파일 대신, Swift 파일에 실제로 들어 있는 상수를 읽어
// 진하기 단계 · 투명도 · 색 대비 · 맞붙는 조각 크기 · 성능 예산 · 완화 기준(JS 미러와 일치) · 연결 고리를 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { COVERAGE_TIMING, STAIR_DETAIL_RELAX, STAIR_TREAD_STEP, SURFACE_GRADE_RULES } from '../src/domain/coverageGuide.ts';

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

test('라임색은 앱 LIME(#C8FF3E)과 같고, 진하기 4단계가 어두운 카메라 화면 위에서 단계적으로 보인다', () => {
  const r = numConst(overlay, 'limeR');
  const g = numConst(overlay, 'limeG');
  const b = numConst(overlay, 'limeB');
  const appLime = hexToRgb('#C8FF3E');
  assert.ok(Math.abs(r - appLime[0]) < 0.001, `limeR ${r} vs ${appLime[0]}`);
  assert.ok(Math.abs(g - appLime[1]) < 0.001, `limeG ${g} vs ${appLime[1]}`);
  assert.ok(Math.abs(b - appLime[2]) < 0.001, `limeB ${b} vs ${appLime[2]}`);

  const lime = [r, g, b];
  const faint = numConst(overlay, 'faintAlpha');
  const low = numConst(overlay, 'lowAlpha');
  const mid = numConst(overlay, 'midAlpha');
  const fill = numConst(overlay, 'fillAlpha');
  // 흐림 → 진함 순서로 커지고, 모두 0.5 이하(카메라 화면을 가리지 않을 만큼 옅다)
  assert.ok(faint > 0 && faint < low && low < mid && mid < fill, `단계 ${faint} ${low} ${mid} ${fill}`);
  assert.ok(fill <= 0.5, `fillAlpha ${fill} ≤ 0.5`);
  assert.ok(faint >= 0.05, `faintAlpha ${faint} ≥ 0.05 (아주 옅어도 보이게)`);

  for (const hex of ['#000000', '#050608', '#1C1C1E', '#303030']) {
    const bg = hexToRgb(hex);
    const cFill = contrast(composite(lime, fill, bg), bg);
    const cMid = contrast(composite(lime, mid, bg), bg);
    const cFaint = contrast(composite(lime, faint, bg), bg);
    // 기준을 채운 조각(가장 진함)은 옅은 덮임 기준 1.5:1 이상, 중간 단계는 1.3:1 이상, 가장 흐린 단계도 1.05:1 이상
    assert.ok(cFill >= 1.5, `채움 대비 ${cFill.toFixed(2)} < 1.5 (${hex})`);
    assert.ok(cMid >= 1.3, `중간 대비 ${cMid.toFixed(2)} < 1.3 (${hex})`);
    assert.ok(cFaint >= 1.05, `흐림 대비 ${cFaint.toFixed(2)} < 1.05 (${hex})`);
  }
  assert.ok(contrast(lime, [0, 0, 0]) > 15, '라임 원색이 검정 위에서 선명해야');
});

test('블록 대신 연속 면 — 조각 한 변이 격자 칸(0.25m)과 정확히 같고, 접선 중심을 격자에 맞춰 틈 없이 맞붙는다', () => {
  const voxel = numConst(surface, 'voxelSize');
  const half = numConst(overlay, 'quadHalfSize');
  assert.ok(Math.abs(half * 2 - voxel) < 1e-6, `정사각형 한 변 ${half * 2}m 가 복셀 ${voxel}m 와 같아야 (틈·겹침 없음)`);
  const lift = numConst(overlay, 'liftOffset');
  assert.ok(lift > 0 && lift < 0.02, `liftOffset ${lift} (z-파이팅 방지용 살짝)`);
  // 격자 결을 강조하던 테두리 선(.line)·낱개 0.225m 사각형은 없앴다
  assert.ok(!overlay.includes('primitiveType: .line'), '테두리 선분 없음');
  assert.ok(!overlay.includes('lineLiftOffset'), '선 띄움 상수 없음');
  assert.ok(!overlay.includes('maxOutlineQuads'), '테두리 상한 없음');
  // 그릴 위치: 접선 방향은 격자 칸 중심((key + 0.5) * s)으로 맞추고, 깊이(법선 축)만 복셀 중심을 쓴다
  assert.match(surface, /c\.y = \(Float\(key\.y\) \+ 0\.5\) \* s/);
  assert.match(surface, /c\.z = \(Float\(key\.z\) \+ 0\.5\) \* s/);
  assert.match(surface, /c\.x = \(Float\(key\.x\) \+ 0\.5\) \* s/);
  // 조각이 표면 바깥 방향(법선 주축 부호)으로 띄워진다 — 법선이 뒤집힌 면도 같은 쪽으로
  assert.match(surface, /var liftSign: Float/);
  assert.match(overlay, /out = SIMD3<Float>\(cell\.liftSign, 0, 0\)/);
});

test('성능 예산 — 한 번에 10000조각(삼각형 20000 · 꼭짓점 40000) 이하 · 4단계 재질 · 0.12초 간격 (빌드 33)', () => {
  const maxFill = numConst(overlay, 'maxFillQuads');
  assert.equal(maxFill, 10000, '상한 8000 → 10000 (빌드 33 · 천장까지 표시 대상에 들어감)');
  assert.ok(maxFill <= 12000, `maxFillQuads ${maxFill} ≤ 12000`);
  const triangles = maxFill * 2;
  const vertices = maxFill * 4;
  assert.equal(triangles, 20000);
  assert.equal(vertices, 40000);
  assert.ok(triangles <= 24000 && vertices <= 48000);
  const tiers = numConst(overlay, 'tierCount');
  assert.equal(tiers, 4, '진하기 4단계(흐림·보통·진함·기준 채움)');
  assert.match(overlay, /tierNodes\[t\]\.geometry = makeGeometry\(for: list, alpha: WalkCoverageOverlay\.alpha\(forTier: t\)\)/);
  // 상한을 넘으면 먼 조각부터 지우지 않고 전체에서 같은 간격으로 솎는다
  assert.ok(!surface.includes('removeLast'), '먼 조각부터 버리지 않음');
  assert.match(surface, /let jump = max\(1, step\)/);
  assert.match(surface, /i \+= jump/);
  // 갱신 간격 — 매 프레임 재생성하지 않고, 보임 검사(0.06초)와 합쳐 0.2초 안에 반응한다
  const interval = numConst(overlay, 'rebuildInterval');
  assert.equal(interval, 0.12);
  assert.equal(interval, COVERAGE_TIMING.overlayRebuildIntervalS);
  const visInterval = numConst(surface, 'visibilityInterval');
  assert.equal(visInterval, COVERAGE_TIMING.visibilityIntervalS);
  assert.ok(visInterval + interval <= 0.2, `반응 예산 ${visInterval} + ${interval} ≤ 0.2초`);
});

test('찍은 곳만 라임 — 안 본 곳은 안 그리고 천장도 찍을 대상, 완료 배지·다른 색은 없다', () => {
  const colorUses = overlay.match(/UIColor\(/g) ?? [];
  assert.equal(colorUses.length, 1, 'UIColor 는 라임색 한 곳에서만');
  for (const word of ['orange', 'amber', 'yellow', 'pending', 'uncovered', 'SCNText', '다 찍었어요']) {
    assert.ok(!overlay.includes(word), `WalkCoverageOverlay.swift 에 '${word}' 가 없어야`);
  }
  // 표시 대상: 안 본 조각(frames 0)은 -1, 기준 채움은 3, 부분은 0~2 — 빌드 33 부터 천장(skip 등급) 없음
  assert.match(surface, /for vox in list where vox\.tier >= 0/);
  assert.match(surface, /if frames <= 0 \{ return -1 \}/);
  assert.ok(!surface.includes('case skip'), '천장 skip 등급 없음');
  assert.match(surface, /if isCovered\(relax: relax\) \{ return 3 \}/);
  assert.match(surface, /return min\(2, Int\(s \* 3\)\)/);
  assert.match(surface, /func coveredDisplayCells\(limit: Int, camPos: SIMD3<Float>\?\)/);
  // 갱신은 revision 이 바뀔 때만 — update 안에 early return 두 개
  assert.match(overlay, /guard revision != lastRevision else \{ return \}/);
  assert.match(overlay, /guard now - lastBuildTime >= WalkCoverageOverlay\.rebuildInterval else \{ return \}/);
  // 진하기 단계가 바뀌면 revision 을 올려 표시를 다시 그린다 (덜 찍힘 → 진함)
  assert.match(surface, /if v\.tier != wasTier \{ changed = true \}/);
  assert.match(surface, /if changed \{ revision &\+= 1 \}/);
});

test('기준 — detail 52°·2.4m·1프레임, normal 70°·4.5m (천장 포함, skip 없음) · JS 미러와 같다', () => {
  assert.equal(numConst(surface, 'detailFrames'), SURFACE_GRADE_RULES.detail.frames);
  assert.equal(numConst(surface, 'detailMaxAngleDeg'), SURFACE_GRADE_RULES.detail.maxAngleDeg);
  assert.equal(numConst(surface, 'detailMaxDistM'), SURFACE_GRADE_RULES.detail.maxDistM);
  assert.equal(numConst(surface, 'normalFrames'), SURFACE_GRADE_RULES.normal.frames);
  assert.equal(numConst(surface, 'normalMaxAngleDeg'), SURFACE_GRADE_RULES.normal.maxAngleDeg);
  assert.equal(numConst(surface, 'normalMaxDistM'), SURFACE_GRADE_RULES.normal.maxDistM);
  // 빌드 33 · skip 기준 제거 (천장도 normal 로 찍는다)
  assert.ok(!/static let skipMaxAngleDeg/.test(surface), 'skipMaxAngleDeg 없음');
  assert.ok(!/case skip/.test(surface), 'walkCoverageGrade.skip 없음');
  assert.equal(SURFACE_GRADE_RULES.skip, undefined);
  // 빌드 31(detail 35°·1.8m·2프레임, normal 60°·3.5m)보다 넓다
  assert.ok(SURFACE_GRADE_RULES.detail.maxAngleDeg > 35 && SURFACE_GRADE_RULES.detail.maxDistM > 1.8);
  assert.ok(SURFACE_GRADE_RULES.normal.maxAngleDeg > 60 && SURFACE_GRADE_RULES.normal.maxDistM > 3.5);
  assert.equal(SURFACE_GRADE_RULES.detail.frames, 1);
  // 부분 찍힘 점수 기울기
  assert.ok(numConst(surface, 'scoreAngleRampDeg') >= 15);
  assert.ok(numConst(surface, 'scoreDistRampM') >= 1.0);
  // 빌드 33 · 빠른 갱신 값 미러 — 전수 스윕(배치·라운드로빈 없음), 0.1초 메시, 0.05초 특징, 0.2초 안내
  assert.equal(numConst(surface, 'ingestInterval'), COVERAGE_TIMING.ingestIntervalS);
  assert.equal(numConst(surface, 'ingestFaceBudget'), COVERAGE_TIMING.ingestFaceBudget);
  assert.equal(numConst(surface, 'featureInterval'), COVERAGE_TIMING.featureIntervalS);
  assert.equal(numConst(surface, 'featureBudget'), COVERAGE_TIMING.featureBudget);
  assert.equal(numConst(surface, 'targetInterval'), COVERAGE_TIMING.targetIntervalS);
  assert.ok(!surface.includes('visibilityBatch'), '라운드로빈 배치 없음');
  assert.match(surface, /for idx in 0\.\.<list\.count \{/);
  assert.match(surface, /now - lastVisibility >= WalkCoverageRules\.visibilityInterval/);
  // 법선 부호와 무관한 입사각 · 세션 레이캐스트 대신 복셀 격자 가림 검사
  assert.match(surface, /abs\(\(vox\.normal\.x \* dx \+ vox\.normal\.y \* dy \+ vox\.normal\.z \* dz\) \* inv\)/);
  assert.ok(!surface.includes('session.raycast'), '세션 레이캐스트 제거');
  assert.match(surface, /private func isOccluded\(camPos: SIMD3<Float>, target: SIMD3<Float>, targetKey: SIMD3<Int32>, dist: Float\) -> Bool/);
  assert.match(surface, /if isOccluded\(camPos: camPos, target: vox\.center, targetKey: vox\.key, dist: dist\) \{ continue \}/);
  // projectPoint NaN 은 부등호가 모두 false 로 통과한다 — 통과 조건을 반대로 쓴다
  assert.match(surface, /if !\(px >= 0 && px <= vw && py >= 0 && py <= vh\) \{ continue \}/);
});

test('단차 버그 수정 — 위/아래 칸(off.y ≠ 0)은 단차로 세지 않는다 (평평한 벽이 detail 이 되던 것)', () => {
  assert.match(surface, /if off\.y == 0 \{/);
  assert.match(surface, /if off\.y == 0 \{\s*\n\s*let d = other\.center - vox\.center/);
  // 빌드 33 · 법선 꺾임은 대각 이웃(26 이웃)까지 — 벽 모서리가 detail 이 된다
  assert.match(surface, /for off in WalkSurfaceCoverage\.bendOffsets \{/);
});

test('계단 완화 — Swift 상수가 JS 미러(STAIR_DETAIL_RELAX · STAIR_TREAD_STEP)와 같고, detail·계단 단에만 적용', () => {
  const swiftAngle = numConst(surface, 'stairDetailMaxAngleDeg');
  const swiftDist = numConst(surface, 'stairDetailMaxDistM');
  assert.equal(swiftAngle, STAIR_DETAIL_RELAX.maxAngleDeg);
  assert.equal(swiftDist, STAIR_DETAIL_RELAX.maxDistM);
  assert.equal(numConst(surface, 'stairTreadMinM'), STAIR_TREAD_STEP.minM);
  assert.equal(numConst(surface, 'stairTreadMaxM'), STAIR_TREAD_STEP.maxM);
  // 기본 detail 기준보다 느슨해야 의미가 있다
  assert.ok(swiftAngle > SURFACE_GRADE_RULES.detail.maxAngleDeg);
  assert.ok(swiftDist > SURFACE_GRADE_RULES.detail.maxDistM);
  // 완화는 계단 단(stairLike)·계단 완화로 찍힌 조각·계단 구역 안의 detail 에만
  assert.match(surface, /func usesStairRelax\(stairActive: Bool\) -> Bool \{/);
  assert.match(surface, /return stairActive && grade == \.detail/);
  // 완화 기준으로 찍힌 조각은 계단 구역을 벗어나도 계속 찍힌 것으로 남는다
  assert.match(surface, /vox\.stairRelax = true/);
  assert.match(surface, /var stairRelax: Bool = false/);
  assert.match(surface, /func isStairZone\(now: TimeInterval\) -> Bool/);
  // 빌드 33 · 계단 감지 수정 — 프레임별 dy 가 아니라 기준 높이에서 8cm 넘게 변하면 한 단
  assert.match(surface, /let dy = pos\.y - base/);
  assert.match(surface, /if abs\(dy\) < WalkCoverageRules\.stairStepMinM \{/);
  assert.ok(!surface.includes('let dy = pos.y - prev'), '프레임별 dy 비교 제거');
});

test('연결 고리 — WalkCaptureView 가 표시 노드를 scene 에 넣고, revision 바뀔 때만 갱신하고, 리셋한다', () => {
  assert.match(capture, /scene\.rootNode\.addChildNode\(coverageOverlay\.root\)/);
  assert.match(capture, /private let coverageOverlay = WalkCoverageOverlay\(\)/);
  assert.match(capture, /coverageOverlay\.update\(revision: surfaceCoverage\.revision, now: now, camPos: pos\)/);
  assert.match(capture, /surfaceCoverage\.tick\(frame: frame, now: now, stairActive: stairDetector\.isStairZone\(now: now\), viewSize: viewSize\)/);
  // 빌드 33 · 안내 요약은 0.2초마다(매 프레임 X) · onGuide 에 surfaceMode 필드를 싣는다
  assert.match(capture, /if now - lastSurfaceSummaryTime >= WalkCoverageRules\.targetInterval \{/);
  assert.match(capture, /surfaceCoverage\.guideSummary\(/);
  assert.match(capture, /payload\["surfaceMode"\] = true/);
  assert.match(capture, /payload\["surfacePending"\] = surfaceSummary\.pending/);
  assert.match(capture, /payload\["surfaceYaw"\] = Double\(t\.yawDeltaDeg\)/);
  assert.ok(!capture.includes('pendingCounts()'), '매 프레임 전수 세던 pendingCounts 제거');
  const resets = capture.match(/coverageOverlay\.reset\(\)/g) ?? [];
  assert.ok(resets.length >= 3, `coverageOverlay.reset() ${resets.length}곳 (startARSession · stopCapture · resetCoverage)`);
  const stairUpdates = capture.match(/_ = stairDetector\.update\(pos: pos, now: now\)/g) ?? [];
  assert.equal(stairUpdates.length, 1, 'stairDetector.update 는 한 곳');
  const idxStair = capture.indexOf('_ = stairDetector.update(pos: pos, now: now)');
  const idxTick = capture.indexOf('surfaceCoverage.tick(frame: frame');
  assert.ok(idxStair >= 0 && idxTick > idxStair, '계단 판정을 표면 판정보다 먼저 갱신');
  // revision 은 새 조각(ingest) · 등급 변화(features) · 찍힘/진하기 변화(visibility)에서 오른다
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

test('Swift 정적 안전 점검 — 중괄호 짝 · 파일 구조', () => {
  braceBalance(overlay, 'WalkCoverageOverlay.swift');
  braceBalance(surface, 'WalkSurfaceCoverage.swift');
  braceBalance(capture, 'WalkCaptureView.swift');

  assert.match(overlay, /final class WalkCoverageOverlay \{/);
  assert.match(overlay, /func reset\(\)/);
  assert.match(overlay, /func update\(/);
  assert.match(overlay, /private func rebuild\(/);
  assert.match(overlay, /private func makeGeometry\(for cells: \[WalkCoverageDisplayCell\], alpha: CGFloat\) -> SCNGeometry/);
  assert.match(overlay, /SCNGeometryElement\(/);
  assert.match(overlay, /primitiveType: \.triangles/);
  assert.match(overlay, /material\.lightingModel = \.constant/);
  assert.match(overlay, /material\.writesToDepthBuffer = false/);
  // 빌드 32: 진하기 단계별 노드 4개(tierNodes) · 단계별 투명도 함수
  assert.match(overlay, /private var tierNodes: \[SCNNode\] = \[\]/);
  assert.match(overlay, /private static func alpha\(forTier tier: Int\) -> CGFloat/);
  assert.match(overlay, /case 0: return faintAlpha/);
  assert.match(overlay, /default: return fillAlpha/);
  // 조각 표시 자료구조: tier · liftSign 포함
  assert.match(surface, /struct WalkCoverageDisplayCell \{/);
  assert.match(surface, /var tier: Int/);
  assert.match(surface, /func coverScore\(relax: Bool\) -> Float/);
  assert.match(surface, /func displayTier\(relax: Bool\) -> Int/);
  // podspec 이 ios 폴더의 모든 swift 를 잡는다
  const podspec = read('LaimWalk.podspec');
  assert.match(podspec, /source_files.*swift/);
});
