import Foundation

// =====================================================================================
//  Walk3DWalkCore 호스트 단위 테스트 (빌드 31 · 1인칭 로드뷰 모드)
//
//    sh tests/native/walk3d/run-walkview-tests.sh
//  또는
//    swiftc Walk3DWalkCore.swift walkViewTests.swift -o walkViewTests && ./walkViewTests
//
//  시작 카메라 자세(path.json 첫 pose) → 시선·걷기 방향, 피치 ±60° 제한,
//  눈높이 1.5m 고정·Y 불변, 바운딩 박스 안으로 자르기, 카메라 쿼터니언(R_y·R_x),
//  천장 꼭짓점/삼각형 판별을 수치로 확인한다.
// =====================================================================================

var failures = 0
var checks = 0

func check(_ cond: Bool, _ msg: String, line: Int = #line) {
  checks += 1
  if !cond {
    failures += 1
    print("  ✗ FAIL [\(line)] \(msg)")
  }
}

func checkClose(_ a: Double, _ b: Double, _ tol: Double, _ msg: String, line: Int = #line) {
  checks += 1
  if !(abs(a - b) <= tol) {
    failures += 1
    print("  ✗ FAIL [\(line)] \(msg): got \(a), expected \(b) ±\(tol)")
  }
}

func checkCloseV(_ v: SIMD3<Float>, _ e: SIMD3<Float>, _ tol: Float, _ msg: String, line: Int = #line) {
  checks += 1
  if !(abs(v.x - e.x) <= tol && abs(v.y - e.y) <= tol && abs(v.z - e.z) <= tol) {
    failures += 1
    print("  ✗ FAIL [\(line)] \(msg): got (\(v.x), \(v.y), \(v.z)), expected (\(e.x), \(e.y), \(e.z)) ±\(tol)")
  }
}

func section(_ name: String) { print("▸ \(name)") }

/// 쿼터니언 q 로 벡터 v 회전 — q v q⁻¹
func rotateByQuat(_ v: SIMD3<Float>, _ q: (x: Double, y: Double, z: Double, w: Double)) -> SIMD3<Float> {
  let u = SIMD3<Double>(q.x, q.y, q.z)
  let s = q.w
  let vd = SIMD3<Double>(Double(v.x), Double(v.y), Double(v.z))
  // v' = v + 2·s·(u×v) + 2·(u×(u×v))
  let c1 = SIMD3<Double>(u.y * vd.z - u.z * vd.y, u.z * vd.x - u.x * vd.z, u.x * vd.y - u.y * vd.x)
  let c2 = SIMD3<Double>(u.y * c1.z - u.z * c1.y, u.z * c1.x - u.x * c1.z, u.x * c1.y - u.y * c1.x)
  let out = vd + 2.0 * s * c1 + 2.0 * c2
  return SIMD3<Float>(Float(out.x), Float(out.y), Float(out.z))
}

let deg = Double.pi / 180

// MARK: - 1. 시선 · yaw

section("forward / horizontalForward / yawFromForward")
do {
  // yaw 0 = −Z
  checkCloseV(Walk3DWalkCore.horizontalForward(yaw: 0), SIMD3<Float>(0, 0, -1), 1e-6, "yaw 0 수평 시선 = −Z")
  // yaw +90° = 왼쪽(−X)
  checkCloseV(Walk3DWalkCore.horizontalForward(yaw: Double.pi / 2), SIMD3<Float>(-1, 0, 0), 1e-6, "yaw +90° = −X(왼쪽)")
  // yaw 180° = +Z
  checkCloseV(Walk3DWalkCore.horizontalForward(yaw: Double.pi), SIMD3<Float>(0, 0, 1), 1e-6, "yaw 180° = +Z")
  // yaw −90° = +X(오른쪽)
  checkCloseV(Walk3DWalkCore.horizontalForward(yaw: -Double.pi / 2), SIMD3<Float>(1, 0, 0), 1e-6, "yaw −90° = +X(오른쪽)")

  // pitch: 위로 30°
  let fUp = Walk3DWalkCore.forward(yaw: 0, pitch: 30 * deg)
  checkCloseV(fUp, SIMD3<Float>(0, 0.5, -0.8660254), 1e-5, "pitch +30° = 위를 본다")
  checkClose(sqrt(Double(fUp.x * fUp.x + fUp.y * fUp.y + fUp.z * fUp.z)), 1.0, 1e-5, "시선 벡터 길이 1")
  // 수평 시선 = forward(pitch 0)
  checkCloseV(Walk3DWalkCore.forward(yaw: 1.234, pitch: 0), Walk3DWalkCore.horizontalForward(yaw: 1.234), 1e-6, "pitch 0 이면 수평 시선과 같다")

  // yaw 복원 — 시작 카메라 앞벡터에서
  checkClose(Walk3DWalkCore.yawFromForward(SIMD3<Float>(0, 0, -1)) ?? 99, 0, 1e-6, "앞벡터 −Z → yaw 0")
  checkClose(abs(Walk3DWalkCore.yawFromForward(SIMD3<Float>(0, 0, 1)) ?? 0), Double.pi, 1e-6, "앞벡터 +Z → yaw ±π")
  checkClose(Walk3DWalkCore.yawFromForward(SIMD3<Float>(-1, 0, 0)) ?? 0, Double.pi / 2, 1e-6, "앞벡터 −X → yaw +90°")
  checkClose(Walk3DWalkCore.yawFromForward(SIMD3<Float>(1, 0, 0)) ?? 0, -Double.pi / 2, 1e-6, "앞벡터 +X → yaw −90°")
  // 기울어진 앞벡터(아래 30° 로 내려다봄)도 수평 방향만 쓴다
  let tilted = SIMD3<Float>(0.5 * Float(cos(30 * deg)), Float(-sin(30 * deg)), -0.5 * Float(cos(30 * deg)) * 1.7320508)
  let yTilt = Walk3DWalkCore.yawFromForward(tilted) ?? 99
  let back = Walk3DWalkCore.horizontalForward(yaw: yTilt)
  let expH = SIMD3<Float>(tilted.x, 0, tilted.z)
  let expL = (expH.x * expH.x + expH.z * expH.z).squareRoot()
  checkCloseV(back, SIMD3<Float>(expH.x / expL, 0, expH.z / expL), 1e-5, "기울어진 앞벡터 → 수평 yaw 로 복원")
  // 수직으로 내려다보는 벡터는 yaw 없음
  check(Walk3DWalkCore.yawFromForward(SIMD3<Float>(0, -1, 0)) == nil, "수직 아래 벡터 → yaw nil")
}

// MARK: - 2. 피치 제한 · 둘러보기

section("pitch ±60° 제한 · 드래그 둘러보기")
do {
  checkClose(Walk3DWalkCore.clampPitch(70 * deg), 60 * deg, 1e-9, "+70° → +60°")
  checkClose(Walk3DWalkCore.clampPitch(-100 * deg), -60 * deg, 1e-9, "−100° → −60°")
  checkClose(Walk3DWalkCore.clampPitch(15 * deg), 15 * deg, 1e-9, "범위 안 각도는 그대로")
  checkClose(Walk3DWalkCore.clampPitch(.nan), 0, 1e-9, "NaN → 0")

  // 한 손가락 드래그: 오른쪽(dx +) → 방이 따라와 시야가 왼쪽(yaw +)
  let r1 = Walk3DWalkCore.lookAfterDrag(yaw: 0, pitch: 0, dx: 100, dy: 0)
  checkClose(r1.yaw, 100 * 0.0035, 1e-9, "dx 100pt → yaw +0.35rad")
  checkClose(r1.pitch, 0, 1e-9, "dy 0 → pitch 그대로")
  // 아래로 끌기(dy +) → 위를 본다(pitch +)
  let r2 = Walk3DWalkCore.lookAfterDrag(yaw: 0, pitch: 0, dx: 0, dy: 50)
  checkClose(r2.pitch, 50 * 0.0035, 1e-9, "dy 50pt → pitch +0.175rad(위)")
  // 화면을 한참 끌어도 pitch 는 60° 를 넘지 않는다
  let r3 = Walk3DWalkCore.lookAfterDrag(yaw: 0, pitch: 0, dx: 0, dy: 100000)
  checkClose(r3.pitch, 60 * deg, 1e-9, "dy 100000pt → pitch +60° 에서 멈춤")
  let r4 = Walk3DWalkCore.lookAfterDrag(yaw: 0, pitch: 0, dx: 0, dy: -100000)
  checkClose(r4.pitch, -60 * deg, 1e-9, "dy −100000pt → pitch −60° 에서 멈춤")
  // yaw 는 한 바퀴 돌아도 π 안으로 접힌다
  var y = 0.0
  for _ in 0..<40 { y = Walk3DWalkCore.lookAfterDrag(yaw: y, pitch: 0, dx: 400, dy: 0).yaw }
  check(y >= -Double.pi - 1e-9 && y <= Double.pi + 1e-9, "yaw 는 −π~π 안")
}

// MARK: - 3. 카메라 쿼터니언

section("카메라 쿼터니언 R_y(yaw)·R_x(pitch)")
do {
  let cases: [(Double, Double)] = [(0, 0), (Double.pi / 2, 0), (Double.pi, 0), (-0.7, 0.4), (1.9, -0.9), (-2.5, 50 * deg)]
  for (yy, pp) in cases {
    let q = Walk3DWalkCore.cameraQuaternion(yaw: yy, pitch: pp)
    let len = sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w)
    checkClose(len, 1.0, 1e-9, "쿼터니언 길이 1 (yaw \(yy), pitch \(pp))")
    // SceneKit 카메라의 기본 시선 (0,0,-1) 을 회전하면 forward(yaw,pitch)
    let f = rotateByQuat(SIMD3<Float>(0, 0, -1), q)
    checkCloseV(f, Walk3DWalkCore.forward(yaw: yy, pitch: pp), 1e-5, "쿼터니언이 −Z 를 forward 로 (yaw \(yy), pitch \(pp))")
    // 카메라의 오른쪽(+X) 은 수평을 유지한다 — pitch 로 기울어도 옆으로 기울지 않음
    let r = rotateByQuat(SIMD3<Float>(1, 0, 0), q)
    checkCloseV(r, SIMD3<Float>(Float(cos(yy)), 0, Float(-sin(yy))), 1e-5, "오른쪽 축은 수평(yaw 만) — pitch 로 기울지 않음")
  }
}

// MARK: - 4. 눈높이 · 시작 자리

section("눈높이 1.5m · 시작 자리(path.json 첫 pose)")
do {
  // 바닥 −1.4m · 천장 1.6m (높이 3.0m, 빌드 30 실측과 같은 3.0m 높이)
  checkClose(Walk3DWalkCore.eyeHeight(floorY: -1.4, ceilY: 1.6), 0.1, 1e-9, "눈높이 = 바닥 + 1.5m")
  // 천장이 낮은 모델(높이 1.0m) — 천장 아래 0.2m 안으로 줄인다
  checkClose(Walk3DWalkCore.eyeHeight(floorY: 0, ceilY: 1.0), 0.8, 1e-9, "낮은 천장 — 천장 −0.2m")
  // 아주 납작한 모델(높이 0.3m) — 가운데
  checkClose(Walk3DWalkCore.eyeHeight(floorY: 0, ceilY: 0.3), 0.15, 1e-9, "높이 0.3m — 중간 높이")

  // 빌드 30 실측 크기와 같은 상자: 8.0(가로 x) × 3.0(높이 y) × 11.9(깊이 z) m
  let minB = SIMD3<Float>(-4.2, -1.4, -6.1)
  let maxB = SIMD3<Float>(3.8, 1.6, 5.8)

  // ARKit 세션 첫 프레임은 보통 원점(0,0,0) 에서 −Z 를 본다
  let st0 = Walk3DWalkCore.startState(min: minB, max: maxB, startPose: [0, 0, 0, 0, 0, -1])
  checkClose(st0.x, 0, 1e-6, "시작 x = 첫 카메라 x")
  checkClose(st0.z, 0, 1e-6, "시작 z = 첫 카메라 z")
  checkClose(st0.eyeY, 0.1, 1e-6, "시작 높이 = 바닥 + 1.5m (첫 카메라 y 가 아니라 눈높이)")
  checkClose(st0.yaw, 0, 1e-6, "시작 방향 = 첫 카메라 수평 방향(−Z)")
  checkClose(st0.pitch, 0, 1e-9, "시작 pitch = 0(수평)")

  // 첫 카메라가 +X 쪽을 보고 아래로 35° 기울어 있었어도 수평 yaw 만 쓴다
  let fx = Float(cos(35 * deg)), fy = Float(-sin(35 * deg))
  let st1 = Walk3DWalkCore.startState(min: minB, max: maxB, startPose: [1.5, 0.1, -2.0, fx, fy, 0])
  checkClose(st1.yaw, -Double.pi / 2, 1e-6, "첫 카메라가 +X 를 봄 → yaw −90°")
  checkClose(st1.x, 1.5, 1e-6, "시작 x = 1.5")
  checkClose(st1.z, -2.0, 1e-6, "시작 z = −2.0")
  checkClose(st1.eyeY, 0.1, 1e-6, "시작 높이는 늘 눈높이")

  // 시작 위치가 상자 밖(벽 바깥)이면 상자 안(여백 0.12m)으로 당긴다
  let st2 = Walk3DWalkCore.startState(min: minB, max: maxB, startPose: [12, 0, -20, 0, 0, -1])
  checkClose(st2.x, 3.8 - 0.12, 1e-6, "상자 밖 x → 오른쪽 벽 −0.12m")
  checkClose(st2.z, -6.1 + 0.12, 1e-6, "상자 밖 z → 앞쪽 벽 +0.12m")

  // 시작 자세가 없으면(빌드 30 이전 저장분) 상자 가운데 · 긴 축(깊이 z)을 따라 +Z
  let st3 = Walk3DWalkCore.startState(min: minB, max: maxB, startPose: nil)
  checkClose(st3.x, -0.2, 1e-5, "자세 없음 → 상자 가운데 x")
  checkClose(st3.z, -0.15, 1e-5, "자세 없음 → 상자 가운데 z")
  checkClose(st3.yaw, Double.pi, 1e-9, "자세 없음 → 긴 축(z) 방향 +Z")
  checkCloseV(Walk3DWalkCore.horizontalForward(yaw: st3.yaw), SIMD3<Float>(0, 0, 1), 1e-6, "긴 축 +Z 를 본다")

  // 가로가 더 긴 모델이면 +X 를 본다
  let wide = Walk3DWalkCore.startState(min: SIMD3<Float>(-5, 0, -1), max: SIMD3<Float>(5, 2.4, 1), startPose: nil)
  checkClose(wide.yaw, -Double.pi / 2, 1e-9, "가로가 긴 모델 → +X(yaw −90°)")
  // 망가진 자세(0,0,0 방향)는 없는 것으로 본다
  let bad = Walk3DWalkCore.startState(min: minB, max: maxB, startPose: [0, 0, 0, 0, 0, 0])
  checkClose(bad.x, -0.2, 1e-5, "방향이 0 인 자세 → 가운데로")
}

// MARK: - 5. 걷기 — Y 고정 · 수평 이동 · 경계

section("걷기 — Y 고정 · 앞뒤 이동 · 상자 경계")
do {
  let minB = SIMD3<Float>(-4.2, -1.4, -6.1)
  let maxB = SIMD3<Float>(3.8, 1.6, 5.8)

  // yaw 0(−Z) 으로 1.2m (1초 걷기)
  let a = Walk3DWalkCore.move(x: 0, z: 0, yaw: 0, meters: 1.2, min: minB, max: maxB)
  checkClose(a.x, 0, 1e-6, "−Z 로 걸으면 x 그대로")
  checkClose(a.z, -1.2, 1e-6, "−Z 로 1.2m")

  // 뒤로(−1.2m) → 반대 방향
  let b = Walk3DWalkCore.move(x: 0, z: 0, yaw: 0, meters: -1.2, min: minB, max: maxB)
  checkClose(b.z, 1.2, 1e-6, "뒤로 1.2m → +Z")

  // yaw +90°(왼쪽 −X)
  let c = Walk3DWalkCore.move(x: 0, z: 0, yaw: Double.pi / 2, meters: 2.0, min: minB, max: maxB)
  checkClose(c.x, -2.0, 1e-6, "yaw +90° 로 2m → x −2m")
  checkClose(c.z, 0, 1e-6, "z 그대로")

  // 45° 비스듬히: 수평 거리 = meters (3-4-5)
  let d = Walk3DWalkCore.move(x: 0, z: 0, yaw: Double.pi / 4, meters: 2.0, min: minB, max: maxB)
  checkClose(sqrt(d.x * d.x + d.z * d.z), 2.0, 1e-5, "비스듬히 걸어도 수평 거리 = 2m")
  checkClose(d.x, -1.41421356, 1e-5, "45° 왼쪽 → x −√2")
  checkClose(d.z, -1.41421356, 1e-5, "45° 앞 → z −√2")

  // 위를 올려다본(pitch 60°) 상태여도 걷는 방향은 수평 — y 는 상태에 없다(고정)
  let f = Walk3DWalkCore.forward(yaw: 0, pitch: 60 * deg)
  let hf = Walk3DWalkCore.horizontalForward(yaw: 0)
  checkClose(Double(f.y), 0.866, 0.001, "위를 보는 시선은 y 성분 있음")
  checkClose(Double(hf.y), 0, 1e-9, "걷기 방향의 y = 0 (높이 고정)")
  checkClose(Double(hf.x * f.x + hf.z * f.z), 0.5, 1e-5, "걷기 방향 = 시선의 수평 성분 방향")

  // 상자 밖으로는 못 나간다
  let g = Walk3DWalkCore.move(x: 0, z: 0, yaw: 0, meters: 100, min: minB, max: maxB)
  checkClose(g.z, -6.1 + 0.12, 1e-6, "앞쪽 벽에서 멈춤(−6.1 + 0.12)")
  let h = Walk3DWalkCore.move(x: 0, z: 0, yaw: Double.pi, meters: 100, min: minB, max: maxB)
  checkClose(h.z, 5.8 - 0.12, 1e-6, "뒤쪽 벽에서 멈춤(5.8 − 0.12)")
  let i = Walk3DWalkCore.move(x: 3.7, z: 0, yaw: -Double.pi / 2, meters: 5, min: minB, max: maxB)
  checkClose(i.x, 3.8 - 0.12, 1e-6, "오른쪽 벽에서 멈춤")

  // 두 손가락 위로 100pt → 1.2m 앞으로
  let swipe = 100.0 * Walk3DWalkCore.twoFingerMetersPerPt
  checkClose(swipe, 1.2, 1e-9, "두 손가락 100pt = 1.2m")
  // 한 번 누르고 있던 dt(1/60초) 만큼 = 0.02m
  checkClose(Walk3DWalkCore.walkSpeedMps / 60.0, 0.02, 1e-9, "1프레임(1/60s) 걷기 = 0.02m")
}

// MARK: - 6. path.json 첫 카메라 → 시작 자세 배열

section("path.json 첫 카메라(c2) → 시작 자세 [px,py,pz, fx,fy,fz]")
do {
  // ARKit 첫 프레임: 원점 · −Z 를 본다 → c2(카메라 뒤쪽) = (0,0,1)
  let p0 = Walk3DWalkCore.startPoseArray(position: SIMD3<Float>(0, 0, 0), c2: SIMD3<Float>(0, 0, 1))
  check(p0.count == 6, "6개 값")
  checkClose(p0[0], 0, 1e-9, "px")
  checkClose(p0[1], 0, 1e-9, "py")
  checkClose(p0[2], 0, 1e-9, "pz")
  checkClose(p0[3], 0, 1e-6, "fx = 0")
  checkClose(p0[4], 0, 1e-6, "fy = 0")
  checkClose(p0[5], -1, 1e-6, "fz = −1 (앞)")

  // 카메라가 45° 오른쪽(+X 쪽)을 보고 위로 20° 들었다: forward = (sin45·cos20, sin20, −cos45·cos20)
  let fw = SIMD3<Float>(Float(sin(45 * deg) * cos(20 * deg)), Float(sin(20 * deg)), Float(-cos(45 * deg) * cos(20 * deg)))
  let c2 = SIMD3<Float>(-fw.x, -fw.y, -fw.z)
  let p1 = Walk3DWalkCore.startPoseArray(position: SIMD3<Float>(1.0, 0.2, -3.0), c2: c2)
  checkClose(p1[3], Double(fw.x), 1e-5, "fx")
  checkClose(p1[4], Double(fw.y), 1e-5, "fy")
  checkClose(p1[5], Double(fw.z), 1e-5, "fz")
  // 이 자세로 시작하면 yaw 는 45° 오른쪽 = −45°
  let st = Walk3DWalkCore.startState(
    min: SIMD3<Float>(-4.2, -1.4, -6.1),
    max: SIMD3<Float>(3.8, 1.6, 5.8),
    startPose: p1.map { Float($0) }
  )
  checkClose(st.yaw, -Double.pi / 4, 1e-5, "45° 오른쪽을 보던 카메라 → 시작 yaw −45°")
  checkClose(st.x, 1.0, 1e-5, "시작 x")
  checkClose(st.z, -3.0, 1e-5, "시작 z")
  checkClose(st.eyeY, 0.1, 1e-6, "시작 높이는 눈높이로 고정(카메라 y 0.2 가 아니다)")

  // c2 가 0 벡터(이상 값)면 −Z 로 대신
  let p2 = Walk3DWalkCore.startPoseArray(position: SIMD3<Float>(0, 0, 0), c2: SIMD3<Float>(0, 0, 0))
  checkClose(p2[5], -1, 1e-6, "c2 0 → 기본 −Z")
}

// MARK: - 7. JS 가 넘긴 시작 자세 문자열

section("parsePoseString (\"px,py,pz,fx,fy,fz\")")
do {
  let ok = Walk3DWalkCore.parsePoseString("0.1235,0,-2.5,0.7071,0,-0.7071")
  check(ok != nil && ok?.count == 6, "6개 숫자 파싱")
  checkClose(Double(ok?[0] ?? 99), 0.1235, 1e-6, "px")
  checkClose(Double(ok?[5] ?? 99), -0.7071, 1e-6, "fz")
  check(Walk3DWalkCore.parsePoseString("1,2,3") == nil, "3개면 nil")
  check(Walk3DWalkCore.parsePoseString("1,2,3,4,5,abc") == nil, "숫자 아닌 값 → nil")
  check(Walk3DWalkCore.parsePoseString("") == nil, "빈 문자열 → nil")
  check(Walk3DWalkCore.parsePoseString(nil) == nil, "nil → nil")
  check(Walk3DWalkCore.parsePoseString(" 1 , 2 , 3 , 0 , 0 , -1 ") != nil, "공백 허용")
  check(Walk3DWalkCore.parsePoseString("1,2,3,4,5,nan") == nil, "nan → nil")
}

// MARK: - 8. 천장 판별

section("천장 꼭짓점·삼각형 판별 (「천장 숨기기」)")
do {
  // 높이 3.0m → 천장 두께 max(0.25, min(0.60, 0.24)) = 0.25m
  checkClose(Walk3DWalkCore.ceilingDepth(height: 3.0), 0.25, 1e-9, "높이 3.0m → 0.25m")
  checkClose(Walk3DWalkCore.ceilingDepth(height: 5.0), 0.40, 1e-9, "높이 5.0m → 0.40m")
  checkClose(Walk3DWalkCore.ceilingDepth(height: 11.9), 0.60, 1e-9, "높이 11.9m → 0.60m(상한)")
  checkClose(Walk3DWalkCore.ceilingDepth(height: 1.0), 0.25, 1e-9, "낮은 모델 → 0.25m(하한)")

  let ceilY: Float = 1.6
  let h: Float = 3.0
  let pCeil = SIMD3<Float>(0, 1.59, 0)
  let nCeil = SIMD3<Float>(0, -1, 0)        // 방 안쪽(아래)을 향하는 천장 법선
  let pWallHigh = SIMD3<Float>(2, 1.59, 0)
  let nWall = SIMD3<Float>(1, 0, 0)         // 벽 법선은 수평
  let pFloor = SIMD3<Float>(0, -1.39, 0)
  let nFloor = SIMD3<Float>(0, 1, 0)
  let pLow = SIMD3<Float>(0, 1.0, 0)        // 천장 두께보다 아래
  let pCeilUpNormal = SIMD3<Float>(0, 1.59, 0); let nUp = SIMD3<Float>(0, 1, 0)

  check(Walk3DWalkCore.isCeilingVertex(position: pCeil, normal: nCeil, ceilY: ceilY, height: h), "천장 꼭짓점(높고 아래 법선) → 천장")
  check(!Walk3DWalkCore.isCeilingVertex(position: pWallHigh, normal: nWall, ceilY: ceilY, height: h), "높아도 벽 법선(수평) → 벽")
  check(!Walk3DWalkCore.isCeilingVertex(position: pFloor, normal: nFloor, ceilY: ceilY, height: h), "바닥 → 아님")
  check(!Walk3DWalkCore.isCeilingVertex(position: pLow, normal: nCeil, ceilY: ceilY, height: h), "천장 두께보다 아래 → 아님")
  check(!Walk3DWalkCore.isCeilingVertex(position: pCeilUpNormal, normal: nUp, ceilY: ceilY, height: h), "위를 향한 법선(바깥) → 아님")

  let positions = [pCeil, SIMD3<Float>(0.5, 1.595, 0.5), SIMD3<Float>(-0.5, 1.6, 0.2), pWallHigh, pFloor, pLow]
  let normals = [nCeil, nCeil, nCeil, nWall, nFloor, nCeil]
  let mask = Walk3DWalkCore.ceilingVertexMask(positions: positions, normals: normals, ceilY: ceilY, height: h)
  check(mask.count == 6, "마스크 개수 = 꼭짓점 수")
  check(mask[0] && mask[1] && mask[2], "천장 꼭짓점 3개 true")
  check(!mask[3] && !mask[4] && !mask[5], "벽·바닥·낮은 점 false")
  check(Walk3DWalkCore.isCeilingTriangle(mask, 0, 1, 2), "천장 꼭짓점 셋 → 천장 삼각형(지움)")
  check(!Walk3DWalkCore.isCeilingTriangle(mask, 0, 1, 3), "천장 둘 + 벽 하나 → 천장 아님(벽 윗면 유지)")
  check(!Walk3DWalkCore.isCeilingTriangle(mask, 3, 4, 5), "벽·바닥 → 천장 아님")
  check(!Walk3DWalkCore.isCeilingTriangle(mask, 0, 1, 99), "범위 밖 인덱스 → false(크래시 없음)")
  // 높이 0(납작) → 아무것도 천장으로 보지 않는다
  check(!Walk3DWalkCore.isCeilingVertex(position: pCeil, normal: nCeil, ceilY: ceilY, height: 0), "높이 0 → 천장 없음")
}

print("")
print("총 검사 \(checks)개 · 실패 \(failures)개")
if failures > 0 {
  print("❌ 실패")
  exit(1)
}
print("✅ 통과")
