// 실행: node --test tests/lidar3dTexture.test.mjs
// 빌드 29 「3D 라이다」 면별 사진 UV 재작성 — 소스 계약 검사(회귀 방지).
//  · 투영·회전 매핑 상수가 코드에 그대로 있는지 (세로 저장 JPEG: u=1−py/rawH, v=px/rawW)
//  · 빌드 28 의 꼭짓점 색 보간 아틀라스(삼각형당 8px 칸 · 256px 다운샘플)가 되살아나지 않았는지
//  · Swift 가 돌려주는 실패 사유가 JS 안내 문구(walkOnDevice3dErrorText)와 짝이 맞는지
// 수치 검증(합성 pose·intrinsics·이미지로 투영 좌표·패치·USD 확인)은 tests/native/walk3d 의
// Swift 호스트 테스트(coreTests.swift)가 한다 — 이 파일은 Swift 툴체인이 없는 곳에서도 도는 계약 검사다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const core = read('../modules/laim-walk/ios/WalkOnDevice3DCore.swift');
const ios = read('../modules/laim-walk/ios/WalkOnDevice3D.swift');
const walkScan = read('../src/domain/walkScan.ts');

test('빌드 29: ARKit intrinsics → 세로 저장 JPEG 회전 매핑이 코드에 그대로 있다', () => {
  // ARKit 카메라: +X 오른쪽 · +Y 위 · −Z 앞, intrinsics 는 가로 센서 픽셀(원점 왼쪽 위)
  assert.ok(core.includes('let x = fx * (pc.x / d) + cx'));
  assert.ok(core.includes('let y = -fy * (pc.y / d) + cy'));
  // writeJPEG(.right 90° CW) 세로 사진: u = 1 − py/rawH, v = px/rawW
  assert.ok(core.includes('let x = (1 - r.y / rawH) * Float(imgW)'));
  assert.ok(core.includes('let y = (r.x / rawW) * Float(imgH)'));
  // 회전 안 한 원본 픽셀(EXIF .right 등)은 raw 픽셀 그대로
  assert.ok(core.includes('let x = (r.x / rawW) * Float(imgW)'));
  // writeJPEG 은 .oriented(.right) 로 세로 픽셀 저장 — 캡처 코드가 바뀌면 이 매핑도 같이 바꿔야 한다
  const capture = read('../modules/laim-walk/ios/WalkCaptureView.swift');
  assert.ok(capture.includes('CIImage(cvPixelBuffer: pixelBuffer).oriented(.right)'));
});

test('빌드 29: 꼭짓점 색 보간(빌드 28 · 삼각형당 8×8 칸 · 256px 다운샘플) 방식이 남아 있지 않다', () => {
  assert.ok(!core.includes('cellSize'));
  assert.ok(!core.includes('sampleMaxSide'));
  assert.ok(!ios.includes('buildAtlasPNG'));
  assert.ok(!ios.includes('loadDownsampled'));
  // 면별 사진 패치 파이프라인
  assert.ok(core.includes('renderPatch'));
  assert.ok(core.includes('allocateSlots'));
  assert.ok(core.includes('finishFill'));
  assert.ok(ios.includes('Walk3DBaker('));
  assert.ok(ios.includes('texture.jpg'));
  assert.ok(core.includes('textureName'));
  assert.ok(core.includes('interpolation = \\"faceVarying\\"'));
  assert.ok(core.includes('zipUSDZ'));
});

test('Swift 실패 사유(fail) ↔ JS 안내 문구(walkOnDevice3dErrorText) 짝이 맞다', () => {
  const reasons = new Set();
  for (const m of ios.matchAll(/fail\("([a-z_]+)"/g)) reasons.add(m[1]);
  assert.ok(reasons.size >= 8, `fail 사유가 너무 적다: ${[...reasons].join(',')}`);
  for (const r of reasons) {
    if (r === 'failed') continue; // JS 쪽 기본값
    assert.ok(walkScan.includes(`case '${r}':`), `walkOnDevice3dErrorText 에 '${r}' 안내가 없다`);
  }
  // JS 만 아는 'unsupported' 도 있다
  assert.ok(walkScan.includes("case 'unsupported':"));
});

test('결과 요약에 치수(sizeM)를 넣는다 — 값이 없으면 기존 요약 그대로', () => {
  // walkScan.test.mjs 의 onDevice3dSummary 케이스가 실제 값 검증을 한다(여기선 함수 존재 계약만)
  assert.ok(walkScan.includes('export function formatOnDevice3dSize'));
});
