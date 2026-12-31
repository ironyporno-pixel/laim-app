import Foundation
import ARKit
import UIKit
import simd

/// AR 커버리지 가이드 — LiDAR 표면(LiDAR 메시) 판정 규칙 (빌드 26 · 빌드 32 완화)
///
/// JS `src/domain/coverageGuide.ts` 의 `gradeSurface` · `SURFACE_GRADE_RULES` 와 **같은 값**이다.
///  · 표면 삼각형을 0.25m 격자(voxel)에 모아 두고, 조각마다
///    높이 단차(간접등 단차·선반·문틀) · 법선 꺽임(모서리) · 경계 모서리 · 구멍(가구 뒤·틈새) 로 등급을 매긴다.
///      - detail : 높이 단차 ≥ 6cm 또는 법선 꺽임 ≥ 30° 또는 경계 모서리 또는 구멍
///      - skip   : 평평한 천장 (한 번 훑으면 넘어간다)
///      - normal : 그 밖의 평평한 벽·바닥 (한 장이면 된다)
///  · 프레임마다 카메라 화면 안에 들어오고 앞을 가리는 표면이 없는 조각만 "봤다" 로 세어
///    본 횟수 · 가장 잘 본 입사각 · 가장 가까운 거리를 등급 기준과 비교한다.
///    덜 찍힌 detail 조각이 남아 있으면 그중 가장 가까운 곳의 회전각(detailYaw)·올려야 할 기울기(detailPitch)를
///    onGuide 에 실어 보내고, JS 가 "오른쪽으로 N°" · "잠깐 멈추세요" 로 안내한다.
///  · 계단: 카메라 높이가 단차(8~25cm)를 3번 이상 같은 방향으로 지나면 계단 구역으로 본다 (WalkStairDetector).
///
/// 빌드 32 (대표님 2026-12-31 17:0x "카메라가 잘 안 잡히고 안 잡히는 부분이 많아"):
///  · 평평한 벽이 detail 로 잘못 분류되던 버그를 고쳤다 — 높이 단차는 가로 이웃(±x·±z)끼리만 잰다.
///    (전에는 위/아래 칸과 0.25m 차이를 단차로 세어 벽 조각 대부분이 detail 이 됐다.)
///  · detail 52°·2.4m·1프레임, normal 70°·4.5m, skip 80°·6m 로 완화. 계단 완화는 65°·3.2m.
///  · 입사각은 법선 부호와 무관하게(abs) 재고, 가림 검사는 세션 레이캐스트 대신 복셀 격자 검사로 바꿨다.
///  · 보임 검사는 0.12초마다 640개(전의 0.15초·320개).
///
/// ⚠️ 이 파일은 Xcode 가 없어 컴파일 검증을 못 하므로 iOS 17 SDK 의 공개 API 만 보수적으로 쓴다.
enum WalkCoverageRules {
  static let voxelSize: Float = 0.25
  static let heightStepDetailM: Float = 0.06
  static let normalBendDetailDeg: Float = 30
  /// 법선 y 가 이 값 이하(아래를 향함)면 천장
  static let ceilingNormalY: Float = -0.85

  static let detailFrames = 1
  static let detailMaxAngleDeg: Float = 52
  static let detailMaxDistM: Float = 2.4
  static let normalFrames = 1
  static let normalMaxAngleDeg: Float = 70
  static let normalMaxDistM: Float = 4.5
  static let skipFrames = 1
  static let skipMaxAngleDeg: Float = 80
  static let skipMaxDistM: Float = 6.0

  /// 빌드 31 · 계단 구역 완화 기준 — 계단 단·디딤판은 단차·꺾임 때문에 detail 등급이 되는데,
  /// 계단을 오르며 위에서 내려다보면 입사각이 크고 거리도 멀어진다.
  /// 계단 구역에 있는 동안(단차를 연달아 지나는 중 + 1.5초)은 detail 조각을 이 기준까지 인정한다.
  /// (JS `src/domain/coverageGuide.ts` 의 `STAIR_DETAIL_RELAX` 와 같은 값 · 빌드 32 에서 65°·3.2m 로 완화)
  static let stairDetailMaxAngleDeg: Float = 65
  static let stairDetailMaxDistM: Float = 3.2

  /// 빌드 32 · 부분 찍힘 점수 기울기 — 기준보다 이만큼 모자라면 0, 딱 맞으면 1 이 되는 선형 감쇠
  static let scoreAngleRampDeg: Float = 25
  static let scoreDistRampM: Float = 1.5

  /// 빌드 32 · 보임 검사 한 번에 훑는 조각 수와 간격 (초) — 체감을 빠르게
  static let visibilityBatch = 640
  static let visibilityInterval: TimeInterval = 0.12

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
  /// 빌드 31 · 계단 구역 완화 기준으로 찍힘을 인정받은 조각 — 계단 구역을 벗어나도 계속 찍힌 것으로 남는다
  var stairRelax: Bool = false

  var isCeiling: Bool { normal.y <= WalkCoverageRules.ceilingNormalY }

  var grade: WalkCoverageGrade {
    if heightStepM >= WalkCoverageRules.heightStepDetailM || bendDeg >= WalkCoverageRules.normalBendDetailDeg || edge || hole {
      return .detail
    }
    if isCeiling { return .skip }
    return .normal
  }

  /// 이 조각을 "찍었다" 고 볼 수 있는지 — relaxStairs 면 detail 조각에 계단 완화 기준(65° · 3.2m)을 쓴다
  func isCovered(relaxStairs: Bool) -> Bool {
    let g = grade
    if frames < g.frames { return false }
    let relax = relaxStairs && g == .detail
    let maxAngle = relax ? WalkCoverageRules.stairDetailMaxAngleDeg : g.maxAngleDeg
    let maxDist = relax ? WalkCoverageRules.stairDetailMaxDistM : g.maxDistM
    if bestAngleDeg > maxAngle { return false }
    if minDistM > maxDist { return false }
    return true
  }

  var covered: Bool {
    if stairRelax { return isCovered(relaxStairs: true) }
    return isCovered(relaxStairs: false)
  }

  /// 빌드 32 · 0(안 보임)~1(기준 충족) — AR 표시의 진하기 단계에 쓴다.
  /// 본 적이 없으면 0. 기준을 채웠으면 1. 기준에 조금 못 미치는 관측은 0~0.95 로 이어지게 매긴다
  /// (각도·거리·프레임 중 가장 부족한 것의 여유 비율 — 기준보다 scoreAngleRampDeg·scoreDistRampM 모자라면 0).
  func coverScore() -> Float {
    let g = grade
    if g == .skip || frames <= 0 { return 0 }
    if isCovered(relaxStairs: stairRelax) { return 1 }
    let relax = stairRelax && g == .detail
    let maxAngle = relax ? WalkCoverageRules.stairDetailMaxAngleDeg : g.maxAngleDeg
    let maxDist = relax ? WalkCoverageRules.stairDetailMaxDistM : g.maxDistM
    let frameScore = min(1, Float(frames) / Float(max(1, g.frames)))
    let angleOver = bestAngleDeg - maxAngle
    let distOver = minDistM - maxDist
    let angleScore: Float = angleOver <= 0 ? 1 : max(0, 1 - angleOver / WalkCoverageRules.scoreAngleRampDeg)
    let distScore: Float = distOver <= 0 ? 1 : max(0, 1 - distOver / WalkCoverageRules.scoreDistRampM)
    return min(0.95, min(frameScore, min(angleScore, distScore)))
  }

  /// 빌드 32 · 표시 진하기 단계 — 0 흐림 · 1 보통 · 2 진함 · 3 기준 채움(가장 진함) · -1 표시 안 함(천장·안 본 곳)
  var displayTier: Int {
    if grade == .skip || frames <= 0 { return -1 }
    if covered { return 3 }
    let s = coverScore()
    if s <= 0 { return -1 }
    return min(2, Int(s * 3))
  }
}

/// AR 커버리지 표시에 쓰는 조각 한 칸 — 그릴 중심 · 표면 법선의 가장 큰 축(0:x 1:y 2:z) · 바깥 방향 부호 · 진하기 단계(0~3)
struct WalkCoverageDisplayCell {
  var center: SIMD3<Float>
  var axis: Int
  var liftSign: Float
  var tier: Int
}

/// LiDAR 메시(ARMeshAnchor) → 0.25m 격자 표면 조각 + 보임 판정
final class WalkSurfaceCoverage {
  private var voxels: [SIMD3<Int32>: WalkSurfaceVoxel] = [:]
  private var dirtyAnchors: [UUID: ARMeshAnchor] = [:]
  private var lastIngest: TimeInterval = 0
  private var lastFeaturePass: TimeInterval = 0
  private var lastVisibility: TimeInterval = 0
  private var cursor: Int = 0
  /// 빌드 31 · 표시가 달라지는 변화(새 조각 · 등급 변화 · 찍힘 전환)마다 1씩 는다.
  /// AR 표시(WalkCoverageOverlay)는 이 값이 바뀌었을 때만 geometry 를 다시 만든다.
  private(set) var revision: Int = 0

  func reset() {
    voxels.removeAll()
    dirtyAnchors.removeAll()
    lastIngest = 0
    lastFeaturePass = 0
    lastVisibility = 0
    cursor = 0
    revision = 0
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
    var touched = false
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
        touched = true
      }
    }
    dirtyAnchors.removeAll()
    if touched { revision &+= 1 }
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
    var gradeChanged = false
    for (key, var vox) in voxels {
      let prevGrade = vox.grade
      var step: Float = 0
      var bend: Float = 0
      var neighbors = 0
      for off in offsets {
        guard let other = voxels[key &+ off] else { continue }
        neighbors += 1
        let d = other.center - vox.center
        // 빌드 32 · 높이 단차는 가로 이웃(±x·±z)끼리만 잰다 — 위/아래 칸(off.y ≠ 0)은 벽의 세로 이웃이라
        // 0.25m 차이가 나는 게 당연하다. 이걸 단차로 세던 탓에 평평한 벽이 전부 detail 이 됐다.
        if off.y == 0 {
          let horiz = (d.x * d.x + d.z * d.z).squareRoot()
          // 가로로 0.45m 안쪽의 위아래 높이 차 = 단차 (계단·간접등 단차·선반)
          if horiz <= 0.45 {
            let dy = abs(d.y)
            if dy > step { step = dy }
          }
        }
        let dotN = max(-1, min(1, simd_dot(vox.normal, other.normal)))
        let deg = acos(dotN) * 180 / Float.pi
        if deg > bend { bend = deg }
      }
      vox.heightStepM = step
      vox.bendDeg = bend
      vox.edge = neighbors <= 1
      voxels[key] = vox
      if vox.grade != prevGrade { gradeChanged = true }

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
    if gradeChanged || !holes.isEmpty { revision &+= 1 }
  }

  /// 카메라와 조각 사이에 다른 표면 복셀이 먼저 있으면 가려진 것으로 본다 (빌드 32 — 세션 레이캐스트 대신 복셀 격자를 반 걸음씩 따라간다)
  private func isOccluded(camPos: SIMD3<Float>, target: SIMD3<Float>, targetKey: SIMD3<Int32>, dist: Float) -> Bool {
    let s = WalkCoverageRules.voxelSize
    let dir = (target - camPos) / dist
    let step = s * 0.5
    let margin: Float = 0.35
    var t = step
    while t < dist - margin {
      let p = camPos + dir * t
      let key = SIMD3<Int32>(
        Int32((p.x / s).rounded(.down)),
        Int32((p.y / s).rounded(.down)),
        Int32((p.z / s).rounded(.down))
      )
      if key != targetKey, let other = voxels[key] {
        // 그 복셀의 표면이 조각보다 margin 이상 가까우면 앞을 막은 것 — 같은 평면의 이웃 조각은 거리가 비슷해 통과한다
        if simd_distance(camPos, other.center) < dist - margin { return true }
      }
      t += step
    }
    return false
  }

  /// 카메라 화면 안 + 앞을 가리는 표면이 없는 조각만 "봤다" 로 센다 — 0.12초에 한 번, 한 번에 640개까지 (라운드로빈)
  /// stairActive(계단 구역)면 detail 조각에 완화 기준(65° · 3.2m)을 쓴다 — 계단을 위에서 내려다보며 찍힘
  private func updateVisibility(frame: ARFrame, session: ARSession, now: TimeInterval, stairActive: Bool) {
    guard now - lastVisibility >= WalkCoverageRules.visibilityInterval, voxels.count > 0 else { return }
    lastVisibility = now
    let keys = Array(voxels.keys)
    let count = min(WalkCoverageRules.visibilityBatch, keys.count)
    if count <= 0 { return }
    let camPos = SIMD3<Float>(frame.camera.transform.columns.3.x, frame.camera.transform.columns.3.y, frame.camera.transform.columns.3.z)
    let viewport = CGSize(width: UIScreen.main.bounds.width, height: UIScreen.main.bounds.height)
    let forward = -SIMD3<Float>(frame.camera.transform.columns.2.x, frame.camera.transform.columns.2.y, frame.camera.transform.columns.2.z)
    for _ in 0..<count {
      cursor = (cursor + 1) % keys.count
      let key = keys[cursor]
      guard var vox = voxels[key], !vox.covered else { continue }
      let g = vox.grade
      let relax = stairActive && g == .detail
      let maxAngle = relax ? WalkCoverageRules.stairDetailMaxAngleDeg : g.maxAngleDeg
      let maxDist = relax ? WalkCoverageRules.stairDetailMaxDistM : g.maxDistM
      let dist = simd_distance(camPos, vox.center)
      // 기준보다 scoreDistRampM(1.5m) 넘게 멀면 점수도 0 이라 세지 않는다
      if dist > maxDist + WalkCoverageRules.scoreDistRampM || dist < 0.05 { continue }
      let toCam = (camPos - vox.center) / dist
      // 빌드 32 · 법선이 뒤집힌 조각도 놓치지 않게 부호와 무관하게(abs) 입사각을 잰다
      let cosA = max(-1, min(1, abs(simd_dot(vox.normal, toCam))))
      let angle = acos(cosA) * 180 / Float.pi
      if angle > maxAngle + WalkCoverageRules.scoreAngleRampDeg { continue }
      // 카메라 앞쪽 + 화면 안인지
      let dirToVox = (vox.center - camPos) / dist
      if simd_dot(forward, dirToVox) <= 0.1 { continue }
      let pt = frame.camera.projectPoint(vox.center, orientation: .portrait, viewportSize: viewport)
      if pt.x < 0 || pt.y < 0 || pt.x > viewport.width || pt.y > viewport.height { continue }
      // 가구 뒤 가림 — 카메라와 조각 사이에 다른 표면 복셀이 있으면 넘어간다
      if isOccluded(camPos: camPos, target: vox.center, targetKey: key, dist: dist) { continue }
      let wasTier = vox.displayTier
      vox.frames += 1
      if angle < vox.bestAngleDeg { vox.bestAngleDeg = angle }
      if dist < vox.minDistM { vox.minDistM = dist }
      vox.lastSeen = now
      // 계단 완화 기준으로만 기준을 채웠으면 이 조각은 계단 찍힘으로 고정한다 (계단 구역을 벗어나도 라임으로 남음)
      if relax && !vox.isCovered(relaxStairs: false) && vox.isCovered(relaxStairs: true) {
        vox.stairRelax = true
      }
      voxels[key] = vox
      // 빌드 32 · 찍힘뿐 아니라 진하기 단계(흐림↔진함)가 바뀌어도 표시를 다시 그린다
      if vox.displayTier != wasTier { revision &+= 1 }
    }
  }

  /// 매 프레임 불러 준다 — 안에서 0.5초/1초/0.12초 간격으로 알아서 나눠 돌린다
  func tick(frame: ARFrame, session: ARSession, now: TimeInterval, stairActive: Bool = false) {
    ingest(now: now)
    computeFeatures(now: now)
    updateVisibility(frame: frame, session: session, now: now, stairActive: stairActive)
  }

  /// AR 커버리지 표시용 — 한 번이라도 본 조각(천장 skip 제외)을 카메라에 가까운 순서로 limit 개까지 (빌드 32).
  ///  · 진하기(tier 0~3)는 coverScore 로 매긴다 — 덜 찍힌 곳은 흐리게, 기준을 채운 곳은 진하게.
  ///  · 그릴 위치는 접선 방향을 격자 칸 중심에 맞춰 이웃 조각과 정확히 맞붙인다 — 틈 없이 한 장으로 이어진다.
  ///    표면 깊이(법선 축)만 복셀 중심을 쓴다.
  ///  · 천장(skip)은 한 번 훑으면 넘어가는 곳이라 표시하지 않는다.
  ///  · 상한을 넘으면 먼 것을 버리지 않고 전체에서 같은 간격으로 솎아 전체가 고루 보이게 한다.
  func coveredDisplayCells(limit: Int, camPos: SIMD3<Float>?) -> [WalkCoverageDisplayCell] {
    guard limit > 0 else { return [] }
    var out: [WalkCoverageDisplayCell] = []
    out.reserveCapacity(min(limit, voxels.count))
    let s = WalkCoverageRules.voxelSize
    for (key, vox) in voxels where vox.displayTier >= 0 {
      let n = vox.normal
      let ax = abs(n.x)
      let ay = abs(n.y)
      let az = abs(n.z)
      let axis: Int
      let sign: Float
      if ax >= ay && ax >= az {
        axis = 0
        sign = n.x >= 0 ? 1 : -1
      } else if ay >= az {
        axis = 1
        sign = n.y >= 0 ? 1 : -1
      } else {
        axis = 2
        sign = n.z >= 0 ? 1 : -1
      }
      var c = vox.center
      // 접선 방향은 격자 칸 중심에 맞춘다 — 이웃 조각끼리 정확히 맞붙어 틈 없이 이어지도록
      if axis == 0 {
        c.y = (Float(key.y) + 0.5) * s
        c.z = (Float(key.z) + 0.5) * s
      } else if axis == 1 {
        c.x = (Float(key.x) + 0.5) * s
        c.z = (Float(key.z) + 0.5) * s
      } else {
        c.x = (Float(key.x) + 0.5) * s
        c.y = (Float(key.y) + 0.5) * s
      }
      out.append(WalkCoverageDisplayCell(center: c, axis: axis, liftSign: sign, tier: vox.displayTier))
    }
    // 카메라에 가까운 순서로 — 표시 상한을 넘을 때 솎아 낼 기준
    if out.count > 1, let cam = camPos {
      out.sort { a, b in
        let da = a.center - cam
        let db = b.center - cam
        return simd_dot(da, da) < simd_dot(db, db)
      }
    }
    if out.count > limit {
      // 상한을 넘으면 먼 것부터 지우지 않고 전체에서 같은 간격으로 솎는다 — 지도 전체가 고루 보인다
      let step = Int((Double(out.count) / Double(limit)).rounded(.up))
      var sampled: [WalkCoverageDisplayCell] = []
      sampled.reserveCapacity(limit)
      var i = 0
      let jump = max(1, step)
      while i < out.count {
        sampled.append(out[i])
        i += jump
      }
      out = sampled
    }
    return out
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

  /// 지금 계단 구역인지 — 연달아 단차를 오르내리는 중이거나, 마지막 단차 뒤 1.5초 안
  /// (빌드 31 · 이 동안은 계단 표면(detail)에 완화 기준을 쓴다)
  func isStairZone(now: TimeInterval) -> Bool {
    if inStairs { return true }
    return lastStairsTime > 0 && now - lastStairsTime <= 1.5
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
