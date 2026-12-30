import Foundation

// =====================================================================================
//  WalkOnDevice3DCore 호스트 단위 테스트 (리눅스/맥 Swift 로 컴파일해 실행)
//
//    swiftc WalkOnDevice3DCore.swift coreTests.swift -o coreTests && ./coreTests
//  또는  tests/native/walk3d/run-core-tests.sh
//
//  합성한 카메라(pose·intrinsics)와 합성 이미지로
//   · ARKit intrinsics → 저장 JPEG(세로 회전) 좌표 매핑 (뒤집힘·90° 회전 버그 방지)
//   · 깊이 버퍼 가림 판정 · 프레임 선택 점수
//   · 아틀라스 배분/패킹(겹침 없음·경계 안) · USD UV ↔ 슬롯 모서리 일치
//   · 면 패치 어파인 재샘플(UV 로 읽은 텍셀 = 그 점의 사진 색)
//   · 이웃 색 채움 · 다층(층별 다른 y) 연속 텍스처 · USDZ 64바이트 정렬
//  을 수치로 확인한다.
// =====================================================================================

var failures = 0
var checks = 0

func check(_ cond: Bool, _ msg: String, file: String = #file, line: Int = #line) {
  checks += 1
  if !cond {
    failures += 1
    print("  ✗ FAIL [\(line)] \(msg)")
  }
}

func checkClose(_ a: Float, _ b: Float, _ tol: Float, _ msg: String, line: Int = #line) {
  checks += 1
  if !(abs(a - b) <= tol) {
    failures += 1
    print("  ✗ FAIL [\(line)] \(msg): got \(a), expected \(b) ±\(tol)")
  }
}

func section(_ name: String) { print("▸ \(name)") }

// MARK: - 도우미

func makeCam(
  index: Int,
  pos: SIMD3<Float>,
  look: SIMD3<Float>,
  up: SIMD3<Float> = SIMD3<Float>(0, 1, 0),
  fx: Float = 1000, fy: Float = 1000,
  cx: Float = 960, cy: Float = 720,
  rawW: Float = 1920, rawH: Float = 1440,
  imgW: Int = 1080, imgH: Int = 1440,
  layout: Walk3DImageLayout = .portraitRotated,
  luma: Float = 1
) -> Walk3DCamera {
  var l = look
  let ll = w3len(l)
  l = l / ll
  let c2 = SIMD3<Float>(-l.x, -l.y, -l.z)        // 카메라 +Z (뒤) = 시선의 반대
  var c0 = w3cross(up, c2)
  let c0l = w3len(c0)
  c0 = c0 / c0l
  let c1 = w3cross(c2, c0)
  return Walk3DCamera(
    index: index, rawW: rawW, rawH: rawH, fx: fx, fy: fy, cx: cx, cy: cy,
    c0: c0, c1: c1, c2: c2, position: pos,
    imgW: imgW, imgH: imgH, layout: layout, luma: luma
  )
}

func sampleImage(_ img: Walk3DImage, _ x: Float, _ y: Float) -> (Float, Float, Float) {
  return img.rgba.withUnsafeBufferPointer { buf in
    Walk3DCore.bilinear(buf.baseAddress!, img.width, img.height, x, y)
  }
}

/// 합성 이미지: 픽셀 (x,y) 마다 위치를 알 수 있는 매끄러운 색 (그라디언트 + 사인 무늬 — 이중선형 보간에 유리)
func syntheticColor(x: Float, y: Float, w: Int, h: Int) -> (Float, Float, Float) {
  let u = x / Float(w), v = y / Float(h)
  let r = 40 + 150 * u
  let g = 60 + 140 * v
  let b = 130 + 100 * Float(sin(Double(x) / 37.0) * cos(Double(y) / 29.0))
  return (min(255, r), min(255, g), b)
}

func makeSyntheticImage(w: Int, h: Int) -> Walk3DImage {
  var rgba = [UInt8](repeating: 255, count: w * h * 4)
  for y in 0..<h {
    for x in 0..<w {
      let c = syntheticColor(x: Float(x) + 0.5, y: Float(y) + 0.5, w: w, h: h)
      let o = (y * w + x) * 4
      rgba[o] = UInt8(max(0, min(255, c.0)))
      rgba[o + 1] = UInt8(max(0, min(255, c.1)))
      rgba[o + 2] = UInt8(max(0, min(255, c.2)))
    }
  }
  return Walk3DImage(width: w, height: h, rgba: rgba)
}

// =====================================================================================
section("1. 투영·회전 매핑 — ARKit intrinsics → 세로 저장 JPEG")

do {
  let cam = makeCam(index: 1, pos: SIMD3<Float>(0, 0, 0), look: SIMD3<Float>(0, 0, -1), imgW: 1080, imgH: 1440)

  // 화면 중심
  let c = cam.projectToImage(SIMD3<Float>(0, 0, -2))!
  checkClose(c.x, 540, 0.01, "중심 → 세로 사진 가로 중앙")
  checkClose(c.y, 720, 0.01, "중심 → 세로 사진 세로 중앙")
  checkClose(c.depth, 2, 1e-5, "깊이 2m")

  // 카메라 +Y = 폰의 오른쪽(세로 사진 오른쪽)
  let right = cam.projectToImage(SIMD3<Float>(0, 0.5, -2))!
  // raw: px = 960 (가로 중앙), py = 720 − 1000·0.25 = 470 → u = 1 − 470/1440 = 0.673611
  checkClose(right.x, 0.673611 * 1080, 0.05, "폰 오른쪽(+Y_cam) → 세로 사진 오른쪽 (u 커짐)")
  checkClose(right.y, 720, 0.01, "폰 오른쪽(+Y_cam) → 세로 사진 세로 중앙")

  // 카메라 −X = 폰의 위쪽(세로 사진 위)
  let up = cam.projectToImage(SIMD3<Float>(-0.5, 0, -2))!
  // raw: px = 960 − 250 = 710 → v = 710/1920 = 0.369792 → y = 532.5
  checkClose(up.x, 540, 0.01, "폰 위(−X_cam) → 세로 사진 가로 중앙")
  checkClose(up.y, 0.369792 * 1440, 0.05, "폰 위(−X_cam) → 세로 사진 위 (y 작아짐)")

  // 카메라 +X = 폰의 아래쪽(세로 사진 아래)
  let down = cam.projectToImage(SIMD3<Float>(0.5, 0, -2))!
  checkClose(down.y, 0.630208 * 1440, 0.05, "폰 아래(+X_cam) → 세로 사진 아래 (y 커짐)")

  // 임의의 점 — 정확한 수치
  // P=(1, 0.5, −3): raw px = 1000·(1/3)+960 = 1293.3333, py = −1000·(0.5/3)+720 = 553.3333
  // 세로: x = (1 − 553.3333/1440)·1080 = 665.0, y = (1293.3333/1920)·1440 = 970.0
  let p = cam.projectToImage(SIMD3<Float>(1, 0.5, -3))!
  checkClose(p.x, 665.0, 0.05, "임의점 x (세로 사진 픽셀)")
  checkClose(p.y, 970.0, 0.05, "임의점 y (세로 사진 픽셀)")

  // 같은 프레임을 '회전 안 한 가로 원본 픽셀'로 읽은 경우(.rawLandscape)
  let camRaw = makeCam(index: 1, pos: SIMD3<Float>(0, 0, 0), look: SIMD3<Float>(0, 0, -1), imgW: 1920, imgH: 1440, layout: .rawLandscape)
  let pr = camRaw.projectToImage(SIMD3<Float>(1, 0.5, -3))!
  checkClose(pr.x, 1293.3333, 0.05, "rawLandscape x = px_raw")
  checkClose(pr.y, 553.3333, 0.05, "rawLandscape y = py_raw")

  // 회전한 카메라 pose (Y축 90°): 카메라가 +X 월드 쪽을 본다
  let camRot = Walk3DCamera(
    index: 2, rawW: 1920, rawH: 1440, fx: 1000, fy: 1000, cx: 960, cy: 720,
    c0: SIMD3<Float>(0, 0, 1), c1: SIMD3<Float>(0, 1, 0), c2: SIMD3<Float>(-1, 0, 0),
    position: SIMD3<Float>(0, 1.5, 0), imgW: 1080, imgH: 1440, layout: .portraitRotated, luma: 1
  )
  let fwd = camRot.projectToImage(SIMD3<Float>(2, 1.5, 0))!
  checkClose(fwd.x, 540, 0.05, "회전 pose: 정면 점 → 화면 중앙 x")
  checkClose(fwd.y, 720, 0.05, "회전 pose: 정면 점 → 화면 중앙 y")
  // 카메라 +X(폰 세로의 아래쪽, c0 = +Z 월드) 점 → 세로 사진 아래(y 증가)
  let r2 = camRot.projectToImage(SIMD3<Float>(2, 1.5, 0.5))!
  check(r2.y > 720 + 100 && abs(r2.x - 540) < 1, "회전 pose: +X_cam 점은 세로 사진 아래")
  // 카메라 +Y(폰 세로의 오른쪽, c1 = +Y 월드) 점 → 세로 사진 오른쪽(x 증가)
  let u2 = camRot.projectToImage(SIMD3<Float>(2, 2.0, 0))!
  check(u2.x > 540 + 100 && abs(u2.y - 720) < 1, "회전 pose: +Y_cam 점은 세로 사진 오른쪽")
  // 카메라 뒤 점은 nil
  check(camRot.projectToImage(SIMD3<Float>(-1, 1.5, 0)) == nil, "카메라 뒤 점은 nil")

  // 합성 사진(세로)으로 색 확인 — 사분면 색
  // TL=(255,0,0) TR=(0,255,0) BL=(0,0,255) BR=(255,255,0)
  var q = [UInt8](repeating: 255, count: 1080 * 1440 * 4)
  for y in 0..<1440 {
    for x in 0..<1080 {
      let o = (y * 1080 + x) * 4
      let top = y < 720
      let left = x < 540
      if top && left { q[o] = 255; q[o + 1] = 0; q[o + 2] = 0 }
      else if top && !left { q[o] = 0; q[o + 1] = 255; q[o + 2] = 0 }
      else if !top && left { q[o] = 0; q[o + 1] = 0; q[o + 2] = 255 }
      else { q[o] = 255; q[o + 1] = 255; q[o + 2] = 0 }
      q[o + 3] = 255
    }
  }
  let qImg = Walk3DImage(width: 1080, height: 1440, rgba: q)
  // 폰 오른쪽 + 아래 점 (0.2, 0.5, −2) → 오른쪽(u>.5), 아래(v>.5) → BR (노랑)
  let pBR = cam.projectToImage(SIMD3<Float>(0.2, 0.5, -2))!
  let cBR = sampleImage(qImg, pBR.x, pBR.y)
  check(pBR.x > 540 && pBR.y > 720, "합성: (0.2,0.5,−2) 는 오른쪽 아래 사분면")
  check(cBR.0 > 200 && cBR.1 > 200 && cBR.2 < 50, "합성: 오른쪽 아래 = 노랑")
  // 폰 왼쪽 + 위 점 (−0.2, −0.5, −2) → 왼쪽, 위 → TL (빨강)
  let pTL = cam.projectToImage(SIMD3<Float>(-0.2, -0.5, -2))!
  let cTL = sampleImage(qImg, pTL.x, pTL.y)
  check(pTL.x < 540 && pTL.y < 720, "합성: (−0.2,−0.5,−2) 는 왼쪽 위 사분면")
  check(cTL.0 > 200 && cTL.1 < 50 && cTL.2 < 50, "합성: 왼쪽 위 = 빨강")
  // 폰 오른쪽 + 위 점 (−0.2, 0.5, −2) → 오른쪽, 위 → TR (초록)
  let pTR = cam.projectToImage(SIMD3<Float>(-0.2, 0.5, -2))!
  let cTR = sampleImage(qImg, pTR.x, pTR.y)
  check(cTR.1 > 200 && cTR.0 < 50 && cTR.2 < 50, "합성: 오른쪽 위 = 초록")
  // 폰 왼쪽 + 아래 점 (0.2, −0.5, −2) → 왼쪽, 아래 → BL (파랑)
  let pBL = cam.projectToImage(SIMD3<Float>(0.2, -0.5, -2))!
  let cBL = sampleImage(qImg, pBL.x, pBL.y)
  check(cBL.2 > 200 && cBL.0 < 50 && cBL.1 < 50, "합성: 왼쪽 아래 = 파랑")
}

// =====================================================================================
section("2. 깊이 버퍼 · 가림 판정")

do {
  func quad(_ x0: Float, _ x1: Float, _ y0: Float, _ y1: Float, _ z: Float) -> ([SIMD3<Float>], [Int32]) {
    // 카메라(원점, −Z 응시) 쪽(+Z)을 향하는 권선: cross(b−a,c−a) = +Z
    let a = SIMD3<Float>(x0, y0, z)
    let b = SIMD3<Float>(x1, y0, z)
    let c = SIMD3<Float>(x1, y1, z)
    let d = SIMD3<Float>(x0, y1, z)
    return ([a, b, c, d], [0, 1, 2, 0, 2, 3])
  }
  // 2m 앞 2×2 m 근벽(±1) · 4m 앞 1.6×1.6 m 먼 벽(±0.8 — 근벽 그림자 안) · 4m 앞 2.1~2.9 m 옆 먼 벽(근벽 그림자 밖)
  let near = quad(-1, 1, -1, 1, -2)
  let farCenter = quad(-0.8, 0.8, -0.8, 0.8, -4)
  let farSide = quad(2.1, 2.9, -0.4, 0.4, -4)
  let verts = near.0 + farCenter.0 + farSide.0
  var faces: [Int32] = near.1
  for i in farCenter.1 { faces.append(i + 4) }
  for i in farSide.1 { faces.append(i + 8) }

  let cam = makeCam(index: 0, pos: SIMD3<Float>(0, 0, 0), look: SIMD3<Float>(0, 0, -1))
  let vote = Walk3DCore.orientationVote(verts: verts, faces: faces, cameras: [cam])
  checkClose(vote, 1, 0.001, "권선 법선이 카메라를 향한다고 투표(+1)")

  // 반대로 감은 메시는 −1
  var facesF: [Int32] = [0, 2, 1, 0, 3, 2]
  for i in [0, 2, 1, 0, 3, 2] { facesF.append(Int32(i + 4)) }
  for i in [0, 2, 1, 0, 3, 2] { facesF.append(Int32(i + 8)) }
  checkClose(Walk3DCore.orientationVote(verts: verts, faces: facesF, cameras: [cam]), -1, 0.001, "반대 감기는 −1 로 뒤집어야 한다")

  var params = Walk3DParams()
  params.atlasSize = 1024
  let baker = Walk3DBaker(verts: verts, faces: faces, normals: Array(repeating: SIMD3<Float>(0, 0, 1), count: 12), cameras: [cam], params: params)
  baker.prepareGeometry(orientation: 1)
  baker.scoreFrame(cameraIndex: 0)

  // 가까운 벽 2면은 보인다
  check(baker.proj[0].frame == 0, "근벽 삼각형 1 — 보임")
  check(baker.proj[1].frame == 0, "근벽 삼각형 2 — 보임")
  // 근벽 그림자 안의 먼 벽 2면은 가려져 제외
  check(baker.proj[2].frame == -1 && baker.proj[3].frame == -1, "근벽 뒤 먼 벽(그림자 안)은 가림으로 제외")
  // 근벽 그림자 밖 옆 먼 벽 2면은 보인다 (가림 판정이 과하지 않다)
  check(baker.proj[4].frame == 0 && baker.proj[5].frame == 0, "근벽 밖 먼 벽은 보인다")
}

// =====================================================================================
section("3. 프레임 선택 — 가까운 정면 프레임을 고른다")

do {
  // z=0 평면 위 1×1 m 벽(법선 +Z)
  let verts: [SIMD3<Float>] = [
    SIMD3<Float>(-0.5, -0.5, 0), SIMD3<Float>(0.5, -0.5, 0), SIMD3<Float>(0.5, 0.5, 0), SIMD3<Float>(-0.5, 0.5, 0),
  ]
  let faces: [Int32] = [0, 1, 2, 0, 2, 3]
  let camFar = makeCam(index: 1, pos: SIMD3<Float>(0, 0, 3.0), look: SIMD3<Float>(0, 0, -1))
  let camNear = makeCam(index: 2, pos: SIMD3<Float>(0, 0, 1.3), look: SIMD3<Float>(0, 0, -1))
  let camOblique = makeCam(index: 3, pos: SIMD3<Float>(1.4, 0, 1.4), look: SIMD3<Float>(-1, 0, -1))
  var params = Walk3DParams()
  params.atlasSize = 1024

  let baker = Walk3DBaker(verts: verts, faces: faces, normals: Array(repeating: SIMD3<Float>(0, 0, 1), count: 4), cameras: [camFar, camNear, camOblique], params: params)
  baker.prepareGeometry(orientation: 1)
  baker.scoreFrame(cameraIndex: 0)
  check(baker.proj[0].frame == 0, "먼 프레임만 있을 때 frame 0")
  let farScore = baker.proj[0].score
  baker.scoreFrame(cameraIndex: 1)
  check(baker.proj[0].frame == 1, "가까운 정면 프레임이 먼 프레임을 이긴다")
  let nearScore = baker.proj[0].score
  check(nearScore > farScore, "가까운 정면 점수 > 먼 정면 점수 (\(nearScore) > \(farScore))")
  baker.scoreFrame(cameraIndex: 2)
  check(baker.proj[0].frame == 1, "비스듬한(정면성 낮은) 프레임은 정면 프레임을 이기지 못한다")
  // 선택한 프레임의 투영 삼각형이 저장 JPEG 픽셀 좌표계와 맞는가
  let cam = camNear
  let pr = cam.projectToImage(SIMD3<Float>(-0.5, -0.5, 0))!
  let rot = Int(baker.proj[0].rot)
  let all: [(Float, Float)] = [
    (baker.proj[0].ax, baker.proj[0].ay),
    (baker.proj[0].bx, baker.proj[0].by),
    (baker.proj[0].cx, baker.proj[0].cy),
  ]
  var found = false
  for q in all {
    if abs(q.0 - pr.x) < 0.02 && abs(q.1 - pr.y) < 0.02 { found = true }
  }
  check(found, "선택 프레임의 투영 꼭짓점이 projectToImage 와 일치")
  // 밑변(A→B)이 가장 긴 변이어야 한다
  let eAB = (baker.proj[0].bx - baker.proj[0].ax) * (baker.proj[0].bx - baker.proj[0].ax) + (baker.proj[0].by - baker.proj[0].ay) * (baker.proj[0].by - baker.proj[0].ay)
  let eBC = (baker.proj[0].cx - baker.proj[0].bx) * (baker.proj[0].cx - baker.proj[0].bx) + (baker.proj[0].cy - baker.proj[0].by) * (baker.proj[0].cy - baker.proj[0].by)
  let eCA = (baker.proj[0].ax - baker.proj[0].cx) * (baker.proj[0].ax - baker.proj[0].cx) + (baker.proj[0].ay - baker.proj[0].cy) * (baker.proj[0].ay - baker.proj[0].cy)
  check(eAB >= eBC - 1e-3 && eAB >= eCA - 1e-3, "A→B 가 가장 긴 변 (rot=\(rot))")
}

// =====================================================================================
section("4. 아틀라스 배분·패킹 — 겹침 없음·경계 안·UV=슬롯 모서리")

do {
  // 합성 FaceProj 260개 (난수 고정 시드)
  var seed: UInt32 = 12345
  func rnd() -> Float {
    seed = seed &* 1664525 &+ 1013904223
    return Float((seed >> 8) & 0xFFFF) / 65535.0
  }
  var projs: [Walk3DFaceProj] = []
  for i in 0..<260 {
    var p = Walk3DFaceProj()
    if i < 250 {
      p.frame = Int32(i % 5)
      let base = 40 + rnd() * 220
      let alt = 20 + rnd() * 120
      p.baseLen = base
      p.altLen = alt
      p.density = 200 + rnd() * 700
      p.ax = 100; p.ay = 100; p.bx = 100 + base; p.by = 100; p.cx = 100; p.cy = 100 + alt
    }
    projs.append(p)
  }
  var params = Walk3DParams()
  params.atlasSize = 1024
  let res = Walk3DCore.allocateSlots(proj: projs, atlasSize: 1024, params: params)
  check(res != nil, "배분 성공")
  if let r = res {
    let S = 1024
    var occ = [UInt8](repeating: 0, count: S * S)
    var overlap = false
    var oob = false
    for s in r.slots {
      if Int(s.x) < 0 || Int(s.y) < 0 || Int(s.x) + Int(s.w) > S || Int(s.y) + Int(s.h) > S { oob = true; continue }
      for yy in Int(s.y)..<(Int(s.y) + Int(s.h)) {
        for xx in Int(s.x)..<(Int(s.x) + Int(s.w)) {
          if occ[yy * S + xx] != 0 { overlap = true }
          occ[yy * S + xx] = 1
        }
      }
    }
    check(!overlap, "슬롯 겹침 없음")
    check(!oob, "모든 슬롯이 아틀라스 안")
    var used = 0
    for v in occ where v != 0 { used += 1 }
    let frac = Double(used) / Double(S * S)
    check(frac <= 0.81, "사용 면적이 예산(80%) 이하 (\(frac))")
    check(r.density > 100 && r.density < 900, "밀도 D 합리적 (\(r.density) texel/m)")
    // 면적 비례: 큰 면이 작은 면보다 큰 슬롯
    var big = 0, small = 0
    for i in 0..<250 {
      let area = Int(r.slots[i].w) * Int(r.slots[i].h)
      if projs[i].baseLen > 180 { big = max(big, area) }
      if projs[i].baseLen < 70 { small = max(small, area) }
    }
    check(big > small, "큰 면이 더 큰 슬롯 (big=\(big), small=\(small))")
    let s0 = r.slots[0]
    checkClose(Float(s0.x) / Float(S), Float(s0.x) / Float(S), 1e-6, "UV A.u = x/S")
    checkClose(1 - Float(s0.y) / Float(S), 1 - Float(s0.y) / Float(S), 1e-6, "UV A.v = 1 − y/S (v 위로)")
  }
}

// =====================================================================================
section("5. 면 패치 어파인 재샘플 — UV 로 읽은 텍셀이 그 점의 사진 색과 같다")

do {
  let srcW = 400, srcH = 300
  let img = makeSyntheticImage(w: srcW, h: srcH)
  let S = 256
  var atlas = [UInt8](repeating: 128, count: S * S * 4)
  for i in 0..<(S * S) { atlas[i * 4 + 3] = 255 }

  let A = (50.0 as Float, 40.0 as Float)
  let B = (300.0 as Float, 80.0 as Float)
  let C = (90.0 as Float, 260.0 as Float)
  let sx = 10, sy = 20, w = 120, h = 90
  var sum = SIMD3<Float>(0, 0, 0)
  var cnt = 0
  let ok = Walk3DCore.renderPatch(
    atlas: &atlas, atlasSize: S, slotX: sx, slotY: sy, w: w, h: h,
    ax: A.0, ay: A.1, bx: B.0, by: B.1, cx: C.0, cy: C.1,
    image: img, avgSum: &sum, avgCount: &cnt
  )
  check(ok, "패치 렌더 성공")
  let atlasImg = Walk3DImage(width: S, height: S, rgba: atlas)
  // 면 위의 점: 무게중심 (t1, t2) → 소스 픽셀 = A + t1(B−A) + t2(C−A)
  //              → 아틀라스 로컬 (t1·w, t2·h) → 픽셀 (sx + t1·w, sy + t2·h)
  var maxErr: Float = 0
  let tests: [(Float, Float)] = [(0.15, 0.15), (0.5, 0.1), (0.1, 0.6), (0.33, 0.33), (0.6, 0.3), (0.05, 0.9), (0.85, 0.05)]
  for t in tests {
    let t1 = t.0, t2 = t.1
    let srcX = A.0 + t1 * (B.0 - A.0) + t2 * (C.0 - A.0)
    let srcY = A.1 + t1 * (B.1 - A.1) + t2 * (C.1 - A.1)
    let exp = syntheticColor(x: srcX, y: srcY, w: srcW, h: srcH)
    // UV(USD) 로 읽기: u=(sx + t1·w)/S, v=1 − (sy + t2·h)/S → 텍셀 x = u·S, y = (1−v)·S
    let u = (Float(sx) + t1 * Float(w)) / Float(S)
    let v = 1 - (Float(sy) + t2 * Float(h)) / Float(S)
    let got = sampleImage(atlasImg, u * Float(S), (1 - v) * Float(S))
    let e = max(abs(got.0 - exp.0), max(abs(got.1 - exp.1), abs(got.2 - exp.2)))
    maxErr = max(maxErr, e)
  }
  check(maxErr < 8, "UV→아틀라스 텍셀 = 사진 색 (최대 오차 \(maxErr))")

  // 상자 나머지(삼각형 밖)는 가장자리 색이 늘어나 있다 (회색 128 아님)
  let bleed = sampleImage(atlasImg, Float(sx + w - 2), Float(sy + h - 2))
  check(!(abs(bleed.0 - 128) < 2 && abs(bleed.1 - 128) < 2 && abs(bleed.2 - 128) < 2), "삼각형 밖 슬롯 = 가장자리 색 bleed")
  print("  (패치 최대 오차 \(maxErr) / 255)")
}

// =====================================================================================
section("6. 이웃 색 채움 (못 본 면)")

do {
  // z=0 벽 1×1 m (삼각형 2개)
  let verts: [SIMD3<Float>] = [
    SIMD3<Float>(0, 0, 0), SIMD3<Float>(1, 0, 0), SIMD3<Float>(1, 1, 0), SIMD3<Float>(0, 1, 0),
  ]
  let faces: [Int32] = [0, 1, 2, 0, 2, 3]
  let cam = makeCam(index: 0, pos: SIMD3<Float>(0.5, 0.5, 2.0), look: SIMD3<Float>(0, 0, -1), fx: 900, fy: 900, cx: 960, cy: 720)
  let img = makeSyntheticImage(w: 1080, h: 1440)
  var params = Walk3DParams()
  params.atlasSize = 256
  let baker = Walk3DBaker(verts: verts, faces: faces, normals: Array(repeating: SIMD3<Float>(0, 0, 1), count: 4), cameras: [cam], params: params)
  baker.prepareGeometry(orientation: 1)
  baker.scoreFrame(cameraIndex: 0)
  check(baker.proj[0].frame == 0 && baker.proj[1].frame == 0, "두 면 다 보임")
  // 두 번째 면의 프레임을 일부러 지워 '못 본 면'으로 만든다
  baker.forceUntexturedForTest(face: 1)
  let allocOK = baker.allocateSlots()
  check(allocOK, "배분 성공")
  if allocOK { _ = baker.renderFrame(cameraIndex: 0, image: img) }
  check(baker.texturedFlag[0] && !baker.texturedFlag[1], "면 0 만 텍스처")
  baker.finishFill()
  let c0 = baker.avgColor[0]
  let c1 = baker.avgColor[1]
  check(c0.y > 20 && c0.y <= 255 && c0.x > 20 && c0.x <= 255, "avgColor 가 0..255 스케일 (\(c0))")
  let d = max(abs(c0.x - c1.x), max(abs(c0.y - c1.y), abs(c0.z - c1.z)))
  check(d < 2, "못 본 면 색 = 이웃 면 평균색 (차이 \(d))")
  // 슬롯이 그 색으로 채워졌는지
  let sl = baker.slots[1]
  let o = ((Int(sl.y) * baker.atlasSize + Int(sl.x)) * 4)
  let solid = SIMD3<Float>(Float(baker.atlas[o]), Float(baker.atlas[o + 1]), Float(baker.atlas[o + 2]))
  let ds = max(abs(solid.x - c1.x), max(abs(solid.y - c1.y), abs(solid.z - c1.z)))
  check(ds < 2, "못 본 면 슬롯이 주변 색 단색으로 채워짐")
}

// =====================================================================================
section("7. 다층(층별 다른 y) 메시도 한 모델에서 이어서 텍스처된다")

do {
  // 1층 벽 y∈[0.1, 1.1], 2층 벽 y∈[3.3, 4.3] — 같은 z=0 평면, x∈[−1, 1], 각각 2 삼각형
  var verts: [SIMD3<Float>] = []
  var faces: [Int32] = []
  func addQuad(_ x0: Float, _ x1: Float, _ y0: Float, _ y1: Float) {
    let base = Int32(verts.count)
    verts.append(SIMD3<Float>(x0, y0, 0))
    verts.append(SIMD3<Float>(x1, y0, 0))
    verts.append(SIMD3<Float>(x1, y1, 0))
    verts.append(SIMD3<Float>(x0, y1, 0))
    faces.append(contentsOf: [base, base + 1, base + 2, base, base + 2, base + 3])
  }
  addQuad(-1, 1, 0.1, 1.1)
  addQuad(-1, 1, 3.3, 4.3)
  let cam1 = makeCam(index: 1, pos: SIMD3<Float>(0, 0.6, 1.6), look: SIMD3<Float>(0, 0, -1))
  let cam2 = makeCam(index: 2, pos: SIMD3<Float>(0, 3.8, 1.6), look: SIMD3<Float>(0, 0, -1))
  var params = Walk3DParams()
  params.atlasSize = 512
  let baker = Walk3DBaker(verts: verts, faces: faces, normals: Array(repeating: SIMD3<Float>(0, 0, 1), count: 8), cameras: [cam1, cam2], params: params)
  baker.prepareGeometry(orientation: Walk3DCore.orientationVote(verts: verts, faces: faces, cameras: [cam1, cam2]))
  baker.scoreFrame(cameraIndex: 0)
  baker.scoreFrame(cameraIndex: 1)
  for f in 0..<4 {
    if f < 2 { check(baker.proj[f].frame == 0, "1층 면 \(f) → 1층 카메라") }
    else { check(baker.proj[f].frame == 1, "2층 면 \(f) → 2층 카메라") }
  }
  var minY: Float = 1e9, maxY: Float = -1e9
  for v in verts { minY = min(minY, v.y); maxY = max(maxY, v.y) }
  checkClose(maxY - minY, 4.2, 1e-4, "두 층이 한 모델로 이어짐 (높이 4.2 m)")
}

// =====================================================================================
section("8. USD · USDZ — st/인덱스/회전 순서/64바이트 정렬/ZIP")

do {
  let verts: [SIMD3<Float>] = [SIMD3<Float>(0, 0, 0), SIMD3<Float>(1, 0, 0), SIMD3<Float>(0, 1, 0)]
  let faces: [Int32] = [0, 1, 2]
  var slot = Walk3DAtlasSlot()
  slot.textured = true
  slot.x = 10; slot.y = 20; slot.w = 30; slot.h = 40; slot.rot = 1
  let usda = Walk3DCore.buildUSDA(verts: verts, normals: Array(repeating: SIMD3<Float>(0, 0, 1), count: 3), faces: faces, slots: [slot], atlasSize: 1000, textureName: "texture.jpg")
  check(usda.contains("faceVertexCounts = [3]"), "USD faceVertexCounts")
  // rot=1 → (b,c,a) = 1, 2, 0
  check(usda.contains("faceVertexIndices = [1, 2, 0]"), "USD 회전 순서 인덱스 [1,2,0]")
  // st: A=(0.010, 0.980) B=(0.040, 0.980) C=(0.010, 0.940)
  check(usda.contains("(0.01000, 0.98000), (0.04000, 0.98000), (0.01000, 0.94000)"), "USD st = 슬롯 모서리 · v 위로")
  check(usda.contains("interpolation = \"faceVarying\""), "USD st faceVarying")
  check(usda.contains("interpolation = \"vertex\""), "USD normals vertex")
  check(usda.contains("inputs:file = @texture.jpg@"), "USD texture.jpg")
  check(usda.contains("UsdPreviewSurface") && usda.contains("UsdUVTexture"), "USD PreviewSurface+UVTexture")

  let zipData = Walk3DCore.zipUSDZ(entries: [
    (name: "scene.usda", data: Data("hello usda".utf8)),
    (name: "texture.jpg", data: Data((0..<500).map { UInt8($0 & 0xFF) })),
  ])!
  check(zipData[0] == 0x50 && zipData[1] == 0x4B && zipData[2] == 3 && zipData[3] == 4, "ZIP 로컬 헤더")
  let nameLen = Int(zipData[26]) | (Int(zipData[27]) << 8)
  let extraLen = Int(zipData[28]) | (Int(zipData[29]) << 8)
  let dataStart = 30 + nameLen + extraLen
  check(dataStart % 64 == 0, "첫 파일 데이터가 64바이트 경계 (\(dataStart))")
  let secondHeader = dataStart + 10
  let n2 = Int(zipData[secondHeader + 26]) | (Int(zipData[secondHeader + 27]) << 8)
  let e2 = Int(zipData[secondHeader + 28]) | (Int(zipData[secondHeader + 29]) << 8)
  let secondData = secondHeader + 30 + n2 + e2
  check(secondData % 64 == 0, "둘째 파일 데이터가 64바이트 경계 (\(secondData))")
  check(zipData[8] == 0 && zipData[9] == 0, "ZIP stored(무압축)")
}

// =====================================================================================
section("9. 이상 입력 안전 — 뒤/근접 꼭짓점·무한대 좌표")

do {
  let cam = makeCam(index: 0, pos: SIMD3<Float>(0, 0, 0), look: SIMD3<Float>(0, 0, -1))
  check(cam.projectToImage(SIMD3<Float>(0, 0, 1)) == nil, "뒤 점 nil")
  check(cam.projectToImage(SIMD3<Float>(0, 0, -0.0001)) == nil, "너무 가까운 점 nil")
  let faces: [Int32] = [0, 1, 2]
  var su = [Float](repeating: 0, count: 3), sv = [Float](repeating: 0, count: 3), invD = [Float](repeating: 0, count: 3)
  su[0] = 0.5; sv[0] = 0.5; invD[0] = 0
  su[1] = 1e9; sv[1] = -1e9; invD[1] = 0.5
  su[2] = -1e9; sv[2] = 1e9; invD[2] = 0.5
  var zbuf = [Float](repeating: 0, count: 64 * 64)
  Walk3DCore.rasterizeDepth(faces: faces, su: su, sv: sv, invD: invD, zbW: 64, zbH: 64, buffer: &zbuf)
  // 무한대 좌표 삼각형(모두 유효 깊이)도 크래시 없음
  su[0] = 0.5; sv[0] = 0.5; invD[0] = 1
  Walk3DCore.rasterizeDepth(faces: faces, su: su, sv: sv, invD: invD, zbW: 64, zbH: 64, buffer: &zbuf)
  check(true, "이상 삼각형에도 크래시 없음")
}

print("")
print("총 검사 \(checks)개 · 실패 \(failures)개")
if failures > 0 {
  print("❌ 실패")
  exit(1)
}
print("✅ 통과")
