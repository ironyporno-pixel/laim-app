import Foundation
import ARKit
import UIKit
import simd

/// AR 커버리지 가이드 — LiDAR 표면(LiDAR 메시) 판정 규칙 (빌드 26)
///
/// JS `src/domain/coverageGuide.ts` 의 `gradeSurface` · `SURFACE_GRADE_RULES` 와 **같은 값**이다.
///  · 표면 삼각형을 0.25m 격자(voxel)에 모아 두고, 조각마다
///    높이 단차(간접등 단차·선반·문틀) · 법선 꺽임(모서리) · 경계 모서리 · 구멍(가구 뒤·틈새) 로 등급을 매긴다.
///      - detail : 높이 단차 ≥ 6cm 또는 법선 꺽임 ≥ 30° 또는 경계 모서리 또는 구멍
///      - skip   : 평평한 천장 (한 번 훑으면 넘어간다)
///      - normal : 그 밖의 평평한 벽·바닥 (한 장이면 된다)
///  · 프레임마다 카메라 화면 안에 들어오고 레이캐스트로 가리지 않은 조각만 "봤다" 로 세어
///    본 횟수 · 가장 잘 본 입사각 · 가장 가까운 거리를 등급 기준과 비교한다.
///    덜 찍힌 detail 조각이 남아 있으면 그중 가장 가까운 곳의 회전각(detailYaw)·올려야 할 기울기(detailPitch)를
///    onGuide 에 실어 보내고, JS 가 "오른쪽으로 N°" · "잠깐 멈추세요" 로 안내한다.
///  · 계단: 카메라 높이가 단차(8~25cm)를 3번 이상 같은 방향으로 지나면 계단 구역으로 본다 (WalkStairDetector).
///
/// ⚠️ 이 파일은 Xcode 가 없어 컴파일 검증을 못 하므로 iOS 17 SDK 의 공개 API 만 보수적으로 쓴다.
enum WalkCoverageRules {
  static let voxelSize: Float = 0.25
  static let heightStepDetailM: Float = 0.06
  static let normalBendDetailDeg: Float = 30
  /// 법선 y 가 이 값 이하(아래를 향함)면 천장
  static let ceilingNormalY: Float = -0.85

  static let detailFrames = 2
  static let detailMaxAngleDeg: Float = 35
  static let detailMaxDistM: Float = 1.8
  static let normalFrames = 1
  static let normalMaxAngleDeg: Float = 60
  static let normalMaxDistM: Float = 3.5
  static let skipFrames = 1
  static let skipMaxAngleDeg: Float = 80
  static let skipMaxDistM: Float = 6.0

  static let stairStepMinM: Float = 0.08
  static let stairStepMaxM: Float = 0.25
  static let stairMinSteps = 3
}

enum WalkCoverageGrade: String {
  case detail
  case normal
  case skip

  var frames: Int {
    switch self {
    case .detail: return WalkCoverageRules.detailFrames
    case .normal: return WalkCoverageRules.normalFrames
    case .skip: return WalkCoverageRules.skipFrames
    }
  }

  var maxAngleDeg: Float {
    switch self {
    case .detail: return WalkCoverageRules.detailMaxAngleDeg
    case .normal: return WalkCoverageRules.normalMaxAngleDeg
    case .skip: return WalkCoverageRules.skipMaxAngleDeg
    }
  }

  var maxDistM: Float {
    switch self {
    case .detail: return WalkCoverageRules.detailMaxDistM
    case .normal: return WalkCoverageRules.normalMaxDistM
    case .skip: return WalkCoverageRules.skipMaxDistM
    }
  }
}

struct WalkSurfaceVoxel {
  var center: SIMD3<Float> = .zero
  var normal: SIMD3<Float> = SIMD3<Float>(0, 0, 1)
  var area: Float = 0
  var heightStepM: Float = 0
  var bendDeg: Float = 0
  var edge: Bool = false
  var hole: Bool = false
  var frames: Int = 0
  var bestAngleDeg: Float = 90
  var minDistM: Float = Float.greatestFiniteMagnitude
  var lastSeen: TimeInterval = 0

  var isCeiling: Bool { normal.y <= WalkCoverageRules.ceilingNormalY }

  var grade: WalkCoverageGrade {
    if heightStepM >= WalkCoverageRules.heightStepDetailM || bendDeg >= WalkCoverageRules.normalBendDetailDeg || edge || hole {
      return .detail
    }
    if isCeiling { return .skip }
    return .normal
  }

  var covered: Bool {
    let g = grade
    if frames < g.frames { return false }
    if bestAngleDeg > g.maxAngleDeg { return false }
    if minDistM > g.maxDistM { return false }
    return true
  }
}

/// LiDAR 메시(ARMeshAnchor) → 0.25m 격자 표면 조각 + 보임 판정
final class WalkSurfaceCoverage {
  private var voxels: [SIMD3<Int32>: WalkSurfaceVoxel] = [:]
  private var dirtyAnchors: [UUID: ARMeshAnchor] = [:]
  private var lastIngest: TimeInterval = 0
  private var lastFeaturePass: TimeInterval = 0
  private var lastVisibility: TimeInterval = 0
  private var cursor: Int = 0

  func reset() {
    voxels.removeAll()
    dirtyAnchors.removeAll()
    lastIngest = 0
    lastFeaturePass = 0
    lastVisibility = 0
    cursor = 0
  }

  func markDirty(_ anchors: [ARMeshAnchor]) {
    for a in anchors {
      dirtyAnchors[a.identifier] = a
    }
  }

  private static func voxelKey(_ p: SIMD3<Float>) -> SIMD3<Int32> {
    let s = WalkCoverageRules.voxelSize
    return SIMD3<Int32>(Int32((p.x / s).rounded(.down)), Int32((p.y / s).rounded(.down)), Int32((p.z / s).rounded(.down)))
  }

  /// 메시 삼각형을 격자에 모은다 — 바뀐 앵커만, 0.5초에 한 번
  private func ingest(now: TimeInterval) {
    guard now - lastIngest >= 0.5, !dirtyAnchors.isEmpty else { return }
    lastIngest = now
    for (_, anchor) in dirtyAnchors {
      let geo = anchor.geometry
      let vertices = geo.vertices
      let vCount = vertices.count
      let vBase = vertices.buffer.contents()
      let transform = anchor.transform
      let fCount = geo.faces.count
      for f in 0..<fCount {
        let tri = geo.faces[f]
        var idx: [Int] = []
        for i in tri { idx.append(Int(i)) }
        if idx.count != 3 { continue }
        var pts: [SIMD3<Float>] = []
        for i in idx {
          if i < 0 || i >= vCount { continue }
          let v = vBase.advanced(by: vertices.offset + vertices.stride * i).assumingMemoryBound(to: Float.self)
          let local = SIMD4<Float>(v[0], v[1], v[2], 1)
          let world = transform * local
          pts.append(SIMD3<Float>(world.x, world.y, world.z))
        }
        if pts.count != 3 { continue }
        let e1 = pts[1] - pts[0]
        let e2 = pts[2] - pts[0]
        let cr = simd_cross(e1, e2)
        let len = simd_length(cr)
        if len < 1e-5 { continue }
        let area = len * 0.5
        let normal = cr / len
        let center = (pts[0] + pts[1] + pts[2]) / 3
        let key = WalkSurfaceCoverage.voxelKey(center)
        var vox = voxels[key] ?? WalkSurfaceVoxel(center: center)
        let total = vox.area + area
        if total > 0 {
          vox.center = (vox.center * vox.area + center * area) / total
          let n = vox.normal * vox.area + normal * area
          let nl = simd_length(n)
          if nl > 1e-5 { vox.normal = n / nl }
        }
        vox.area = total
        voxels[key] = vox
      }
    }
    dirtyAnchors.removeAll()
  }

  /// 높이 단차(±0.45m 가로 이웃) · 법선 꺽임(±0.35m 이웃) · 경계 모서리 · 구멍(빈 칸이 3면 이상 둘러싸임)
  private func computeFeatures(now: TimeInterval) {
    guard now - lastFeaturePass >= 1.0, !voxels.isEmpty else { return }
    lastFeaturePass = now
    let s = WalkCoverageRules.voxelSize
    let offsets: [SIMD3<Int32>] = [
      SIMD3<Int32>(1, 0, 0), SIMD3<Int32>(-1, 0, 0), SIMD3<Int32>(0, 0, 1),
      SIMD3<Int32>(0, 0, -1), SIMD3<Int32>(0, 1, 0), SIMD3<Int32>(0, -1, 0),
    ]
    var holes: [SIMD3<Int32>: WalkSurfaceVoxel] = [:]
    for (key, var vox) in voxels {
      var step: Float = 0
      var bend: Float = 0
      var neighbors = 0
      for off in offsets {
        guard let other = voxels[key &+ off] else { continue }
        neighbors += 1
        let d = other.center - vox.center
        let horiz = (d.x * d.x + d.z * d.z).squareRoot()
        // 가로로 0.45m 안쪽의 위아래 높이 차 = 단차 (계단·간접등 단차·선반)
        if horiz <= 0.45 {
          let dy = abs(d.y)
          if dy > step { step = dy }
        }
        let dotN = max(-1, min(1, simd_dot(vox.normal, other.normal)))
        let deg = acos(dotN) * 180 / Float.pi
        if deg > bend { bend = deg }
      }
      vox.heightStepM = step
      vox.bendDeg = bend
      vox.edge = neighbors <= 1
      voxels[key] = vox

      // 구멍 — 가로 4방향 중 빈 칸이 있으면서 그 빈 칸이 3면 이상(위·아래·양옆)으로 둘러싸였으면 메시가 비어 있는 틈새
      if !vox.hole && !vox.isCeiling && neighbors < 6 {
        let horizOffsets: [SIMD3<Int32>] = [
          SIMD3<Int32>(1, 0, 0), SIMD3<Int32>(-1, 0, 0), SIMD3<Int32>(0, 0, 1), SIMD3<Int32>(0, 0, -1),
        ]
        for off in horizOffsets {
          let slot = key &+ off
          if voxels[slot] != nil || holes[slot] != nil { continue }
          var around = 0
          for h in horizOffsets where voxels[slot &+ h] != nil { around += 1 }
          if voxels[slot &+ SIMD3<Int32>(0, 1, 0)] != nil { around += 1 }
          if voxels[slot &+ SIMD3<Int32>(0, -1, 0)] != nil { around += 1 }
          if around >= 4 {
            var hv = vox
            hv.center = vox.center + SIMD3<Float>(Float(off.x), Float(off.y), Float(off.z)) * s
            hv.hole = true
            hv.frames = 0
            hv.bestAngleDeg = 90
            hv.minDistM = Float.greatestFiniteMagnitude
            holes[slot] = hv
          }
        }
      }
    }
    for (k, v) in holes where voxels[k] == nil {
      voxels[k] = v
    }
  }

  /// 카메라 화면 안 + 레이캐스트로 가려지지 않은 조각만 "봤다" 로 센다 — 0.15초에 한 번, 한 번에 320개까지 (라운드로빈)
  private func updateVisibility(frame: ARFrame, session: ARSession, now: TimeInterval) {
    guard now - lastVisibility >= 0.15, voxels.count > 0 else { return }
    lastVisibility = now
    let keys = Array(voxels.keys)
    let count = min(320, keys.count)
    if count <= 0 { return }
    let camPos = SIMD3<Float>(frame.camera.transform.columns.3.x, frame.camera.transform.columns.3.y, frame.camera.transform.columns.3.z)
    let viewport = CGSize(width: UIScreen.main.bounds.width, height: UIScreen.main.bounds.height)
    for _ in 0..<count {
      cursor = (cursor + 1) % keys.count
      let key = keys[cursor]
      guard var vox = voxels[key], !vox.covered else { continue }
      let g = vox.grade
      let dist = simd_distance(camPos, vox.center)
      if dist > g.maxDistM + 0.5 || dist < 0.05 { continue }
      let toCam = (camPos - vox.center) / dist
      let cosA = max(-1, min(1, simd_dot(vox.normal, toCam)))
      let angle = acos(cosA) * 180 / Float.pi
      if angle > g.maxAngleDeg + 10 { continue }
      // 카메라 앞쪽 + 화면 안인지
      let forward = -SIMD3<Float>(frame.camera.transform.columns.2.x, frame.camera.transform.columns.2.y, frame.camera.transform.columns.2.z)
      let dirToVox = (vox.center - camPos) / dist
      if simd_dot(forward, dirToVox) <= 0.1 { continue }
      let pt = frame.camera.projectPoint(vox.center, orientation: .portrait, viewportSize: viewport)
      if pt.x < 0 || pt.y < 0 || pt.x > viewport.width || pt.y > viewport.height { continue }
      // 가구 뒤 가림 — 화면의 그 점으로 레이캐스트해서 거의 같은 거리면 보이는 것
      let q = frame.raycastQuery(from: CGPoint(x: CGFloat(pt.x), y: CGFloat(pt.y)), allowing: .estimatedPlane, alignment: .any)
      if let hit = session.raycast(q).first {
        let hp = hit.worldTransform.columns.3
        let hitDist = simd_distance(camPos, SIMD3<Float>(hp.x, hp.y, hp.z))
        if hitDist + 0.35 + 0.12 * dist < dist { continue }
      }
      vox.frames += 1
      if angle < vox.bestAngleDeg { vox.bestAngleDeg = angle }
      if dist < vox.minDistM { vox.minDistM = dist }
      vox.lastSeen = now
      voxels[key] = vox
    }
  }

  /// 매 프레임 불러 준다 — 안에서 0.5초/1초/0.15초 간격으로 알아서 나눠 돌린다
  func tick(frame: ARFrame, session: ARSession, now: TimeInterval) {
    ingest(now: now)
    computeFeatures(now: now)
    updateVisibility(frame: frame, session: session, now: now)
  }

  /// 아직 못 찍은 조각 요약 — detail 을 먼저, 없으면 normal
  func pendingCounts() -> (detail: Int, normal: Int) {
    var d = 0
    var n = 0
    for (_, vox) in voxels where !vox.covered {
      if vox.grade == .detail { d += 1 } else if vox.grade == .normal { n += 1 }
    }
    return (d, n)
  }

  /// 가장 가까운 "아직 못 찍은 디테일" 조각 (없으면 보통 조각) — 지금 방향 기준 회전각 · 올려야 할 기울기
  struct DetailTarget {
    var yawDeltaDeg: Float
    var targetPitchDeg: Float
    var distanceM: Float
  }

  func nearestTarget(
    camPos: SIMD3<Float>,
    startHeading: Float,
    currentRelYaw: Float,
    currentPitchDeg: Float,
    preferDetail: Bool,
  ) -> DetailTarget? {
    var best: DetailTarget?
    var bestScore: Float = Float.greatestFiniteMagnitude
    for (_, vox) in voxels where !vox.covered {
      let g = vox.grade
      if g == .skip { continue }
      if preferDetail && g != .detail { continue }
      if !preferDetail && g == .detail { continue }
      let d = vox.center - camPos
      let dist = simd_length(d)
      if dist > g.maxDistM + 1.5 || dist < 0.1 { continue }
      let horiz = (d.x * d.x + d.z * d.z).squareRoot()
      if horiz < 0.05 { continue }
      let heading = atan2(d.x, d.z) * 180 / Float.pi
      let rel = WalkCoverage.relativeYaw(startHeading: startHeading, heading: heading)
      let delta = WalkCoverage.signedDelta(from: currentRelYaw, to: rel)
      let targetPitch = atan2(d.y, horiz) * 180 / Float.pi
      // 가까울수록 · 지금 방향에서 가까울수록 먼저
      let score = dist + abs(delta) / 90
      if score < bestScore {
        bestScore = score
        best = DetailTarget(yawDeltaDeg: delta, targetPitchDeg: targetPitch, distanceM: dist)
      }
    }
    return best
  }
}

/// 계단 감지 — 카메라 높이가 단차(8~25cm)를 3번 이상 같은 방향으로 지나면 계단 구역으로 센다
struct WalkStairDetector {
  private var lastY: Float?
  private var lastStepDir: Int = 0
  private var consecutiveSteps: Int = 0
  private(set) var zoneCount: Int = 0
  private var inStairs: Bool = false
  private var lastStairsTime: TimeInterval = 0

  mutating func reset() {
    lastY = nil
    lastStepDir = 0
    consecutiveSteps = 0
    zoneCount = 0
    inStairs = false
    lastStairsTime = 0
  }

  /// 매 프레임 카메라 위치 — 반환값 true 면 지금 계단 구역에 들어섰다
  mutating func update(pos: SIMD3<Float>, now: TimeInterval) -> Bool {
    guard let prev = lastY else {
      lastY = pos.y
      return false
    }
    let dy = pos.y - prev
    lastY = pos.y
    if abs(dy) < WalkCoverageRules.stairStepMinM {
      // 오래 평평하면 계단 구역에서 벗어난다
      if inStairs && now - lastStairsTime > 1.2 {
        inStairs = false
        consecutiveSteps = 0
        lastStepDir = 0
      }
      return false
    }
    if abs(dy) > WalkCoverageRules.stairStepMaxM {
      consecutiveSteps = 0
      lastStepDir = 0
      return false
    }
    let dir = dy > 0 ? 1 : -1
    if dir == lastStepDir {
      consecutiveSteps += 1
    } else {
      lastStepDir = dir
      consecutiveSteps = 1
    }
    lastStairsTime = now
    if !inStairs && consecutiveSteps >= WalkCoverageRules.stairMinSteps {
      inStairs = true
      zoneCount += 1
      return true
    }
    return false
  }
}
