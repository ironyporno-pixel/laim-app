import Foundation

// =====================================================================================
//  Walk3DWalkCore — 「3D로 보기」 1인칭 로드뷰 모드의 '순수 계산' 부분 (빌드 31)
//
//  이 파일은 iOS 뷰어(WalkOnDevice3DViewer.swift)가 그대로 쓰고, 같은 파일을 호스트(리눅스)
//  Swift 로 컴파일해 단위 테스트(tests/native/walk3d/walkViewTests.swift)로 수치 검증한다.
//  → 그래서 Foundation + Swift 표준 SIMD 만 쓴다(simd 모듈·simd_quatf 금지).
//
//  좌표계 (USDZ 와 같은 ARKit 월드 · Y 위 · 미터)
//   · 카메라는 눈높이(바닥 + 1.5m)에 서서 XZ 로만 걷는다 — Y 는 걷는 동안 변하지 않는다.
//   · yaw 0 = −Z 를 바라봄(SceneKit 카메라 기본 시선). yaw 가 커지면 왼쪽을 본다.
//   · pitch + = 위를 본다. pitch 는 ±60° 로 제한한다.
//   · 보는 방향  forward(yaw, pitch) = (−sin yaw·cos pitch, sin pitch, −cos yaw·cos pitch)
//   · 걸어가는 방향 = forward 의 수평 성분 = (−sin yaw, 0, −cos yaw)
//   · 카메라 회전(SceneKit orientation): R = R_y(yaw) · R_x(pitch)
//       q = (x: cy·sp, y: sy·cp, z: −sy·sp, w: cy·cp)   [cy=cos(yaw/2) …]
//     ※ SceneKit 의 eulerAngles 는 'roll → yaw → pitch' 순서라 R_x(pitch)·R_y(yaw) 가 되어
//       위아래로 고개를 들면 옆으로도 기울어진다 — 그래서 쿼터니언으로 직접 만든다.
// =====================================================================================

enum Walk3DWalkCore {
  /// 위아래 둘러보기 한계 — ±60°
  static let pitchLimitDeg: Double = 60
  /// 바닥에서 눈높이까지 (m)
  static let eyeHeightM: Double = 1.5
  /// 「앞으로·뒤로」를 누르고 있을 때 걷는 속도 (m/s · 사람 걷는 속도)
  static let walkSpeedMps: Double = 1.2
  /// 두 손가락으로 위/아래 미는 거리(포인트) → 걸어가는 거리(m)
  static let twoFingerMetersPerPt: Double = 0.012
  /// 한 손가락 드래그 1포인트 → 고개 회전(rad) — 화면 너비(약 390pt)를 다 끌면 약 78°
  static let lookRadPerPt: Double = 0.0035
  /// 1인칭(안에서 보기) 화각 — 세로 기준(도)
  static let walkFovDeg: Double = 70
  /// 궤도 보기(밖에서 보기) 화각 — 빌드 30 검산(8/8 꼭지점이 화면 안) 그대로
  static let orbitFovDeg: Double = 50
  /// 시작 위치를 모델 바운딩 박스 안으로 당기는 여백 (m) — 벽 바로 밖에서 시작하지 않게
  static let insetM: Double = 0.12
  /// 천장으로 볼 꼭짓점 법선의 world Y 상한 — 방 안쪽을 향한 천장 법선은 아래(−Y)다
  static let ceilingNormalYMax: Float = -0.3
  static let ceilingThicknessMinM: Double = 0.25
  static let ceilingThicknessMaxM: Double = 0.60
  static let ceilingThicknessFraction: Double = 0.08

  struct StartState: Equatable {
    var x: Double
    var z: Double
    var eyeY: Double
    var yaw: Double
    var pitch: Double
  }

  /* ───────────────────────── 각도 ───────────────────────── */

  static var pitchLimitRad: Double { pitchLimitDeg * Double.pi / 180 }

  static func clampPitch(_ pitch: Double) -> Double {
    if !pitch.isFinite { return 0 }
    let lim = pitchLimitRad
    return max(-lim, min(lim, pitch))
  }

  static func wrapYaw(_ yaw: Double) -> Double {
    if !yaw.isFinite { return 0 }
    return atan2(sin(yaw), cos(yaw))
  }

  /* ───────────────────────── 시선 ───────────────────────── */

  static func forward(yaw: Double, pitch: Double) -> SIMD3<Float> {
    let cp = cos(pitch)
    return SIMD3<Float>(Float(-sin(yaw) * cp), Float(sin(pitch)), Float(-cos(yaw) * cp))
  }

  static func horizontalForward(yaw: Double) -> SIMD3<Float> {
    return SIMD3<Float>(Float(-sin(yaw)), 0, Float(-cos(yaw)))
  }

  /// 월드 앞벡터 → 수평 yaw(rad). 수평 성분이 너무 작으면(거의 수직으로 내려다봄) nil
  static func yawFromForward(_ f: SIMD3<Float>) -> Double? {
    let hx = Double(f.x)
    let hz = Double(f.z)
    let hl = (hx * hx + hz * hz).squareRoot()
    if !hl.isFinite || hl < 0.05 { return nil }
    return atan2(-hx, -hz)
  }

  /// 카메라 회전 쿼터니언 — R = R_y(yaw) · R_x(pitch). SceneKit `SCNQuaternion(x:y:z:w)` 에 그대로 넣는다
  static func cameraQuaternion(yaw: Double, pitch: Double) -> (x: Double, y: Double, z: Double, w: Double) {
    let sy = sin(yaw / 2), cy = cos(yaw / 2)
    let sp = sin(pitch / 2), cp = cos(pitch / 2)
    return (x: cy * sp, y: sy * cp, z: -sy * sp, w: cy * cp)
  }

  /* ───────────────────────── 시작 자리 · 걷기 ───────────────────────── */

  /// 눈높이 — 바닥(bbox 최저 y) + 1.5m. 천장이 낮은 모델에서는 천장 아래 0.2m 안으로 줄인다
  static func eyeHeight(floorY: Double, ceilY: Double) -> Double {
    let h = ceilY - floorY
    if !(h > 0) { return floorY }
    if h < 0.6 { return floorY + h * 0.5 }
    return floorY + min(eyeHeightM, h - 0.2)
  }

  /// 값을 [lo + inset, hi − inset] 안으로 자른다 — 상자가 여백보다 좁으면 가운데
  static func clampToBounds(_ v: Double, lo: Double, hi: Double, inset: Double) -> Double {
    if !v.isFinite { return (lo + hi) / 2 }
    let a = lo + inset
    let b = hi - inset
    if a >= b { return (lo + hi) / 2 }
    return max(a, min(b, v))
  }

  /// 시작 자세 state — startPose([px,py,pz, fx,fy,fz])가 있으면 그 자리의 수평 방향(yaw)에서,
  /// 없으면(빌드 30 이전 저장분) 모델 가운데에서 긴 축을 따라 바라본다. pitch 는 늘 0(수평)으로 시작.
  static func startState(min minB: SIMD3<Float>, max maxB: SIMD3<Float>, startPose: [Float]?) -> StartState {
    let floorY = Double(minB.y)
    let ceilY = Double(maxB.y)
    let eyeY = eyeHeight(floorY: floorY, ceilY: ceilY)
    let dx = Double(maxB.x - minB.x)
    let dz = Double(maxB.z - minB.z)
    // 긴 축을 따라 바라본다 — +X(yaw −90°) 또는 +Z(yaw 180°)
    let fallbackYaw: Double = dx >= dz ? -Double.pi / 2 : Double.pi
    let cx = (Double(minB.x) + Double(maxB.x)) / 2
    let cz = (Double(minB.z) + Double(maxB.z)) / 2
    guard let p = startPose, p.count == 6, p.allSatisfy({ $0.isFinite }), (p[3] != 0 || p[4] != 0 || p[5] != 0) else {
      return StartState(x: cx, z: cz, eyeY: eyeY, yaw: fallbackYaw, pitch: 0)
    }
    let x = clampToBounds(Double(p[0]), lo: Double(minB.x), hi: Double(maxB.x), inset: insetM)
    let z = clampToBounds(Double(p[2]), lo: Double(minB.z), hi: Double(maxB.z), inset: insetM)
    let yaw = yawFromForward(SIMD3<Float>(p[3], p[4], p[5])) ?? fallbackYaw
    return StartState(x: x, z: z, eyeY: eyeY, yaw: yaw, pitch: 0)
  }

  /// yaw 방향으로 meters 만큼 걷는다(음수면 뒤로). XZ 만 바뀌고 Y 는 그대로 — 바운딩 박스 안으로 자른다
  static func move(
    x: Double,
    z: Double,
    yaw: Double,
    meters: Double,
    min minB: SIMD3<Float>,
    max maxB: SIMD3<Float>
  ) -> (x: Double, z: Double) {
    let f = horizontalForward(yaw: yaw)
    let nx = x + Double(f.x) * meters
    let nz = z + Double(f.z) * meters
    return (
      clampToBounds(nx, lo: Double(minB.x), hi: Double(maxB.x), inset: insetM),
      clampToBounds(nz, lo: Double(minB.z), hi: Double(maxB.z), inset: insetM)
    )
  }

  /// 한 손가락 드래그(포인트) → 새 (yaw, pitch). 오른쪽으로 끌면 방이 따라와 시야가 왼쪽으로 돈다(yaw +).
  /// 아래로 끌면 위를 본다(pitch +). pitch 는 ±60° 로 자른다.
  static func lookAfterDrag(yaw: Double, pitch: Double, dx: Double, dy: Double) -> (yaw: Double, pitch: Double) {
    let nyaw = wrapYaw(yaw + dx * lookRadPerPt)
    let npitch = clampPitch(pitch + dy * lookRadPerPt)
    return (nyaw, npitch)
  }

  /* ───────────────────────── path.json 첫 카메라 → 시작 자세 ───────────────────────── */

  /// 첫 카메라의 자세(위치 + 카메라→월드 회전의 셋째 열 c2 = 카메라 뒤쪽) →
  /// 시작 자세 배열 [px, py, pz, fx, fy, fz]. 보는 방향 f = −c2 (ARKit 카메라는 −Z 를 본다)
  static func startPoseArray(position: SIMD3<Float>, c2: SIMD3<Float>) -> [Double] {
    var f = SIMD3<Float>(-c2.x, -c2.y, -c2.z)
    let l = (f.x * f.x + f.y * f.y + f.z * f.z).squareRoot()
    if l > 1e-6 && l.isFinite {
      f = SIMD3<Float>(f.x / l, f.y / l, f.z / l)
    } else {
      f = SIMD3<Float>(0, 0, -1)
    }
    return [Double(position.x), Double(position.y), Double(position.z), Double(f.x), Double(f.y), Double(f.z)]
  }

  /// JS 가 넘긴 "px,py,pz,fx,fy,fz" 문자열 → 6개 Float. 모양이 어긋나면 nil
  static func parsePoseString(_ s: String?) -> [Float]? {
    guard let raw = s else { return nil }
    let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty { return nil }
    let parts = trimmed.split(separator: ",")
    if parts.count != 6 { return nil }
    var out: [Float] = []
    out.reserveCapacity(6)
    for p in parts {
      let t = p.trimmingCharacters(in: .whitespaces)
      guard let v = Float(t), v.isFinite else { return nil }
      out.append(v)
    }
    return out
  }

  /* ───────────────────────── 천장 판별 (「천장 숨기기」) ───────────────────────── */

  /// 천장으로 볼 두께 — 모델 높이의 8%, 0.25~0.60m
  static func ceilingDepth(height: Double) -> Double {
    if !(height > 0) { return ceilingThicknessMinM }
    return max(ceilingThicknessMinM, min(ceilingThicknessMaxM, height * ceilingThicknessFraction))
  }

  /// 꼭짓점이 천장에 속하는지 — 천장 높이 근처이고 법선이 아래(방 안쪽)를 향한다
  static func isCeilingVertex(position: SIMD3<Float>, normal: SIMD3<Float>, ceilY: Float, height: Float) -> Bool {
    let depth = Float(ceilingDepth(height: Double(height)))
    if !(height > 0) { return false }
    return position.y >= ceilY - depth && normal.y <= ceilingNormalYMax
  }

  /// 꼭짓점마다 천장 여부 — 천장 삼각형(세 꼭짓점 모두 천장)을 지우는 데 쓴다
  static func ceilingVertexMask(positions: [SIMD3<Float>], normals: [SIMD3<Float>], ceilY: Float, height: Float) -> [Bool] {
    let n = min(positions.count, normals.count)
    var out = [Bool](repeating: false, count: max(n, positions.count))
    if n == 0 { return out }
    for i in 0..<n {
      out[i] = isCeilingVertex(position: positions[i], normal: normals[i], ceilY: ceilY, height: height)
    }
    return out
  }

  /// 삼각형 하나가 천장인지 — 세 꼭짓점이 모두 천장 꼭짓점일 때만
  static func isCeilingTriangle(_ mask: [Bool], _ a: Int, _ b: Int, _ c: Int) -> Bool {
    let n = mask.count
    guard a >= 0, b >= 0, c >= 0, a < n, b < n, c < n else { return false }
    return mask[a] && mask[b] && mask[c]
  }
}
