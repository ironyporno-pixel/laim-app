import Foundation
import ARKit
import UIKit
import simd

/// AR 커버리지 — 방 표면(벽·천장·바닥·계단) 기준 판정 (빌드 33 · 대표님 2026-12-31 18:2x 지시로 재설계)
///
/// 대표님 말:
///  · "360도로 찍는 기준이 … 사각형이야, 각 모서리에서 찍어야 돼, 가운데서 찍어야 돼? 가운데서 찍었을 때
///    화각 안에 안 들어오는 경우도 있고. 어떤 계산을 다시 해야 될 것 같아."
///  · "그게 천장이랑 바닥이랑 계단까지 다 해서 그렇게 짜자."
///  · "안 좋았던 거는 구간 스캔을 너무 늦게 한다 … 그게 문제였어."
/// → 카메라 위치·방향(2m 칸 × 12방향)을 세지 않는다. **LiDAR 메시 표면 조각 하나하나**가
///   카메라 화각 안에 · 충분히 곧은 입사각(표면 법선과 시선의 각)으로 · 가깝게 · 가림 없이 들어왔을 때만
///   "찍힘"으로 센다. 화각 밖·비스듬한 모서리·구석·가구 뒤·계단 단·천장 한쪽·발밑 바닥은 빈 칸으로 남는다.
///
/// 표면 등급 (JS `src/domain/coverageGuide.ts` 의 `gradeSurface` · `SURFACE_GRADE_RULES` 와 같은 값):
///  · detail : 높이 단차 ≥ 6cm(계단 단·간접등 단차·선반) · 법선 꺾임 ≥ 30°(벽 모서리·벽-바닥 경계) · 경계 조각
///             → 52° · 2.4m · 1프레임
///  · normal : 평평한 벽 · 바닥 · 천장 (빌드 33 부터 천장도 skip 없이 찍을 대상) → 70° · 4.5m · 1프레임
///  · 계단   : 계단 단(높이 단차 8~30cm, stairLike)이거나 계단 구역(WalkStairDetector)에 있는 동안
///             detail 조각은 65° · 3.2m (stairRelax 로 한 번 찍히면 계단 구역을 벗어나도 남는다)
///
/// 빌드 33 · 빠른 갱신 (전에는 0.12초마다 640개 라운드로빈 — 8,000조각이면 한 바퀴 1.5초 + 표시 0.3초 = ~1.8초):
///  · 보임 검사: 0.06초마다 **전수 스윕**(라운드로빈·배치 없음). 싼 검사(거리² → 화각 → 입사각)로 먼저 걸러
///    통과한 조각만 투영·가림 검사를 한다 → 8,000조각 한 바퀴 ~1ms 수준.
///  · 메시 → 조각: 0.1초마다, 한 번에 삼각형 12,000개까지(예산). 같은 앵커를 다시 읽지 않는다(스탬프 비교).
///  · 특징(단차·꺾임·경계): 바뀐 조각과 그 이웃만(증분).
///  · 표시 재생성: revision 이 바뀐 뒤 0.12초 간격(전 0.3초).
///  · 안내 타깃 계산: 0.2초마다(전에는 매 프레임 60Hz).
///
/// ⚠️ 이 파일은 Xcode 가 없어 컴파일 검증을 못 하므로 iOS 17 SDK 의 공개 API 만 보수적으로 쓴다.
enum WalkCoverageRules {
  static let voxelSize: Float = 0.25
  static let heightStepDetailM: Float = 0.06
  static let normalBendDetailDeg: Float = 30

  static let detailFrames = 1
  static let detailMaxAngleDeg: Float = 52
  static let detailMaxDistM: Float = 2.4
  static let normalFrames = 1
  static let normalMaxAngleDeg: Float = 70
  static let normalMaxDistM: Float = 4.5

  /// 계단 구역·계단 단 완화 — 계단은 위에서 내려다보게 되어 입사각이 크고 거리도 멀어진다
  static let stairDetailMaxAngleDeg: Float = 65
  static let stairDetailMaxDistM: Float = 3.2
  /// 계단 단(디딤판·단차)으로 보는 높이 차 — 이 조각은 계단 완화 기준을 쓴다
  static let stairTreadMinM: Float = 0.08
  static let stairTreadMaxM: Float = 0.30

  /// 부분 찍힘 점수 기울기 — 기준보다 이만큼 모자라면 0, 딱 맞으면 1
  static let scoreAngleRampDeg: Float = 25
  static let scoreDistRampM: Float = 1.5

  /// 빌드 33 · 갱신 간격 (초)
  static let visibilityInterval: TimeInterval = 0.06
  static let ingestInterval: TimeInterval = 0.1
  static let ingestFaceBudget = 12000
  static let featureInterval: TimeInterval = 0.05
  static let featureBudget = 3000
  static let targetInterval: TimeInterval = 0.2

  /// 계단 감지 — 카메라 높이가 단차(8~25cm)를 3번 이상 같은 방향으로 지나면 계단 구역
  static let stairStepMinM: Float = 0.08
  static let stairStepMaxM: Float = 0.25
  static let stairMinSteps = 3
}

enum WalkCoverageGrade: String {
  case detail
  case normal

  var frames: Int {
    switch self {
    case .detail: return WalkCoverageRules.detailFrames
    case .normal: return WalkCoverageRules.normalFrames
    }
  }

  var maxAngleDeg: Float {
    switch self {
    case .detail: return WalkCoverageRules.detailMaxAngleDeg
    case .normal: return WalkCoverageRules.normalMaxAngleDeg
    }
  }

  var maxDistM: Float {
    switch self {
    case .detail: return WalkCoverageRules.detailMaxDistM
    case .normal: return WalkCoverageRules.normalMaxDistM
    }
  }
}

struct WalkSurfaceVoxel {
  var key: SIMD3<Int32> = .zero
  var center: SIMD3<Float> = .zero
  var normal: SIMD3<Float> = SIMD3<Float>(0, 0, 1)
  var area: Float = 0
  var heightStepM: Float = 0
  var bendDeg: Float = 0
  var edge: Bool = false
  var frames: Int = 0
  var bestAngleDeg: Float = 90
  var minDistM: Float = Float.greatestFiniteMagnitude
  var lastSeen: TimeInterval = 0
  /// 계단 완화 기준으로 찍힘을 인정받은 조각 — 계단 구역을 벗어나도 계속 찍힌 것으로 남는다
  var stairRelax: Bool = false
  /// 빌드 33 · 특징 계산 뒤 고정해 둔 등급·계단 단 여부·찍힘/진하기 (매 프레임 다시 계산하지 않는다)
  var grade: WalkCoverageGrade = .normal
  var stairLike: Bool = false
  var covered: Bool = false
  var tier: Int = -1

  var isCeiling: Bool { normal.y <= -0.85 }

  /// 이 조각에 쓸 입사각·거리 기준 — 계단 완화 대상이면 계단 기준
  func limits(relax: Bool) -> (angle: Float, dist: Float) {
    if relax { return (WalkCoverageRules.stairDetailMaxAngleDeg, WalkCoverageRules.stairDetailMaxDistM) }
    return (grade.maxAngleDeg, grade.maxDistM)
  }

  /// 이 조각을 "찍었다" 고 볼 수 있는지 — relax 면 계단 완화 기준(65° · 3.2m)
  func isCovered(relax: Bool) -> Bool {
    if frames < grade.frames { return false }
    let l = limits(relax: relax)
    if bestAngleDeg > l.angle { return false }
    if minDistM > l.dist { return false }
    return true
  }

  /// 빌드 33 · 계단 완화를 쓸지 — 계단 단(stairLike) · 이미 계단 완화로 찍힘(stairRelax) · 계단 구역 안의 detail
  func usesStairRelax(stairActive: Bool) -> Bool {
    if stairRelax || stairLike { return true }
    return stairActive && grade == .detail
  }

  /// 0(안 보임)~1(기준 충족) — AR 표시의 진하기 단계에 쓴다
  func coverScore(relax: Bool) -> Float {
    if frames <= 0 { return 0 }
    if isCovered(relax: relax) { return 1 }
    let l = limits(relax: relax)
    let frameScore = min(1, Float(frames) / Float(max(1, grade.frames)))
    let angleOver = bestAngleDeg - l.angle
    let distOver = minDistM - l.dist
    let angleScore: Float = angleOver <= 0 ? 1 : max(0, 1 - angleOver / WalkCoverageRules.scoreAngleRampDeg)
    let distScore: Float = distOver <= 0 ? 1 : max(0, 1 - distOver / WalkCoverageRules.scoreDistRampM)
    return min(0.95, min(frameScore, min(angleScore, distScore)))
  }

  /// 표시 진하기 단계 — 0 흐림 · 1 보통 · 2 진함 · 3 기준 채움(가장 진함) · -1 표시 안 함(안 본 곳)
  func displayTier(relax: Bool) -> Int {
    if frames <= 0 { return -1 }
    if isCovered(relax: relax) { return 3 }
    let s = coverScore(relax: relax)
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

/// 안내에 싣는 아직 못 찍은 표면 요약 — 전체·찍힘·남음 조각 수와 가장 가까운 "안 본 조각"의 방향·기울기
struct WalkSurfaceTarget {
  var yawDeltaDeg: Float
  var targetPitchDeg: Float
  var distanceM: Float
}

struct WalkSurfaceSummary {
  var total: Int = 0
  var covered: Int = 0
  var pending: Int = 0
  var target: WalkSurfaceTarget?
}

/// 같은 LiDAR 메시 앵커를 또 읽었는지 가리는 스탬프 (꼭짓점·삼각형 수 + 변환)
private struct WalkAnchorStamp: Equatable {
  var vCount: Int
  var fCount: Int
  var c0: SIMD4<Float>
  var c1: SIMD4<Float>
  var c2: SIMD4<Float>
  var c3: SIMD4<Float>
}

/// LiDAR 메시(ARMeshAnchor) → 0.25m 격자 표면 조각 + 보임 판정
final class WalkSurfaceCoverage {
  /// 조각 목록 — 빠른 전수 순회를 위해 배열로 두고 key→index 사전으로 찾는다 (빌드 33)
  private var list: [WalkSurfaceVoxel] = []
  private var indexByKey: [SIMD3<Int32>: Int] = [:]
  private var dirtyAnchors: [UUID: ARMeshAnchor] = [:]
  private var anchorStamps: [UUID: WalkAnchorStamp] = [:]
  /// 특징(단차·꺾임·경계)을 다시 잴 조각들 — 새 조각과 그 26 이웃
  private var dirtyFeatureKeys: Set<SIMD3<Int32>> = []
  private var lastIngest: TimeInterval = 0
  private var lastFeaturePass: TimeInterval = 0
  private var lastVisibility: TimeInterval = 0
  /// 빌드 31 · 표시가 달라지는 변화(새 조각 · 등급 변화 · 찍힘 전환)마다 1씩 는다.
  /// AR 표시(WalkCoverageOverlay)는 이 값이 바뀌었을 때만 geometry 를 다시 만든다.
  private(set) var revision: Int = 0

  /// 26 이웃(면·모서리·꼭짓점) — 법선 꺾임(벽 모서리)·높이 단차(가로 이웃만)·경계 판정에 쓴다
  private static let bendOffsets: [SIMD3<Int32>] = {
    var out: [SIMD3<Int32>] = []
    for x in -1...1 {
      for y in -1...1 {
        for z in -1...1 {
          if x == 0 && y == 0 && z == 0 { continue }
          out.append(SIMD3<Int32>(Int32(x), Int32(y), Int32(z)))
        }
      }
    }
    return out
  }()

  func reset() {
    list.removeAll()
    indexByKey.removeAll()
    dirtyAnchors.removeAll()
    anchorStamps.removeAll()
    dirtyFeatureKeys.removeAll()
    lastIngest = 0
    lastFeaturePass = 0
    lastVisibility = 0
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

  /// 새 조각이 생기면 자기 자신과 26 이웃의 특징을 다시 재게 표시한다
  private func markFeatureDirty(_ key: SIMD3<Int32>) {
    dirtyFeatureKeys.insert(key)
    for off in WalkSurfaceCoverage.bendOffsets {
      let nk = key &+ off
      if indexByKey[nk] != nil { dirtyFeatureKeys.insert(nk) }
    }
  }

  /// 메시 삼각형을 격자에 합친다 — 0.1초마다, 한 번에 삼각형 ingestFaceBudget 개까지 (빌드 33)
  private func ingest(now: TimeInterval) {
    guard now - lastIngest >= WalkCoverageRules.ingestInterval, !dirtyAnchors.isEmpty else { return }
    lastIngest = now
    var budget = WalkCoverageRules.ingestFaceBudget
    var processed = 0
    var touched = false
    let ids = Array(dirtyAnchors.keys)
    for id in ids {
      if budget <= 0 && processed > 0 { break }
      guard let anchor = dirtyAnchors.removeValue(forKey: id) else { continue }
      let geo = anchor.geometry
      let t = anchor.transform
      let stamp = WalkAnchorStamp(
        vCount: geo.vertices.count,
        fCount: geo.faces.count,
        c0: t.columns.0,
        c1: t.columns.1,
        c2: t.columns.2,
        c3: t.columns.3
      )
      // 같은 메시를 다시 읽지 않는다 — ARKit 이 같은 앵커를 반복해 보내도 비용 0
      if anchorStamps[id] == stamp { continue }
      anchorStamps[id] = stamp
      let faces = geo.faces.count
      if faces > 0 {
        ingestAnchor(anchor)
        touched = true
      }
      budget -= faces
      processed += 1
    }
    if touched { revision &+= 1 }
  }

  /// 앵커 하나의 삼각형을 모두 격자에 합친다 — 삼각형마다 배열을 만들지 않는다 (빌드 33)
  private func ingestAnchor(_ anchor: ARMeshAnchor) {
    let geo = anchor.geometry
    let vertices = geo.vertices
    let vCount = vertices.count
    let vBase = vertices.buffer.contents()
    let vStride = vertices.stride
    let vOffset = vertices.offset
    let faces = geo.faces
    let fCount = faces.count
    let fBase = faces.buffer.contents()
    let bpi = faces.bytesPerIndex
    let transform = anchor.transform

    func readVertex(_ i: Int) -> SIMD3<Float>? {
      if i < 0 || i >= vCount { return nil }
      let v = vBase.advanced(by: vOffset + vStride * i).assumingMemoryBound(to: Float.self)
      let local = SIMD4<Float>(v[0], v[1], v[2], 1)
      let world = transform * local
      return SIMD3<Float>(world.x, world.y, world.z)
    }

    for f in 0..<fCount {
      var i0 = 0
      var i1 = 0
      var i2 = 0
      if bpi == 4 {
        let p = fBase.assumingMemoryBound(to: UInt32.self).advanced(by: f * 3)
        i0 = Int(p[0]); i1 = Int(p[1]); i2 = Int(p[2])
      } else if bpi == 2 {
        let p = fBase.assumingMemoryBound(to: UInt16.self).advanced(by: f * 3)
        i0 = Int(p[0]); i1 = Int(p[1]); i2 = Int(p[2])
      } else if bpi == 1 {
        let p = fBase.assumingMemoryBound(to: UInt8.self).advanced(by: f * 3)
        i0 = Int(p[0]); i1 = Int(p[1]); i2 = Int(p[2])
      } else {
        // ARGeometryElement subscript 는 Int32 배열 — Int 로 바꿔 싣는다
        let arr = Array(faces[f])
        if arr.count != 3 { continue }
        i0 = Int(arr[0]); i1 = Int(arr[1]); i2 = Int(arr[2])
      }
      guard let p0 = readVertex(i0), let p1 = readVertex(i1), let p2 = readVertex(i2) else { continue }
      let e1 = p1 - p0
      let e2 = p2 - p0
      let cr = simd_cross(e1, e2)
      let len = simd_length(cr)
      if len < 1e-5 { continue }
      let area = len * 0.5
      let normal = cr / len
      let center = (p0 + p1 + p2) / 3
      let key = WalkSurfaceCoverage.voxelKey(center)
      if let idx = indexByKey[key] {
        var vox = list[idx]
        let total = vox.area + area
        if total > 0 {
          vox.center = (vox.center * vox.area + center * area) / total
          let n = vox.normal * vox.area + normal * area
          let nl = simd_length(n)
          if nl > 1e-5 { vox.normal = n / nl }
        }
        // 빌드 33 · area 를 1.0 에서 묶어 둔다 — 같은 앵커를 반복해 합칠 때 무한히 커져 Float 넘침(→ NaN)이 나던 것 방지
        vox.area = min(total, 1.0)
        list[idx] = vox
      } else {
        var vox = WalkSurfaceVoxel(key: key)
        vox.center = center
        vox.normal = normal
        vox.area = area
        indexByKey[key] = list.count
        list.append(vox)
        markFeatureDirty(key)
      }
    }
  }

  /// 바뀐 조각(새 조각 + 그 이웃)만 특징을 다시 잰다 — 0.05초 이상 간격, 한 번에 featureBudget 개까지 (빌드 33)
  private func updateFeatures(now: TimeInterval, stairActive: Bool) {
    guard now - lastFeaturePass >= WalkCoverageRules.featureInterval, !dirtyFeatureKeys.isEmpty else { return }
    lastFeaturePass = now
    let pending = Array(dirtyFeatureKeys)
    let take = min(pending.count, WalkCoverageRules.featureBudget)
    let keys = Array(pending.prefix(take))
    if take >= pending.count {
      dirtyFeatureKeys.removeAll()
    } else {
      dirtyFeatureKeys.subtract(keys)
    }
    var gradeChanged = false
    for key in keys {
      guard let idx = indexByKey[key] else { continue }
      var vox = list[idx]
      let prevGrade = vox.grade
      let prevStair = vox.stairLike
      var step: Float = 0
      var bend: Float = 0
      var around = 0
      for off in WalkSurfaceCoverage.bendOffsets {
        guard let oi = indexByKey[key &+ off] else { continue }
        let other = list[oi]
        // 높이 단차 — 가로(xz 평면) 이웃과의 높이 차만 센다. 위/아래 칸(off.y ≠ 0)은 벽의 세로 이웃이라 단차가 아니다
        if off.y == 0 {
          let d = other.center - vox.center
          let horiz = (d.x * d.x + d.z * d.z).squareRoot()
          if horiz <= 0.45 {
            let dy = abs(d.y)
            if dy > step { step = dy }
          }
        }
        around += 1
        // 법선 꺾임 — 대각 이웃까지 본다 (벽 모서리에서 옆 벽 조각과 만나는 곳이 detail 이 된다)
        let dotN = max(-1, min(1, simd_dot(vox.normal, other.normal)))
        let deg = acos(dotN) * 180 / Float.pi
        if deg > bend { bend = deg }
      }
      vox.heightStepM = step
      vox.bendDeg = bend
      // 경계 조각 — 26 이웃이 5개 이하이면 메시 가장자리·구멍 옆이라 detail 로 본다 (평평한 면 안쪽은 8개)
      vox.edge = around <= 5
      vox.stairLike = step >= WalkCoverageRules.stairTreadMinM && step <= WalkCoverageRules.stairTreadMaxM
      if step >= WalkCoverageRules.heightStepDetailM || bend >= WalkCoverageRules.normalBendDetailDeg || vox.edge {
        vox.grade = .detail
      } else {
        vox.grade = .normal
      }
      refresh(&vox, stairActive: stairActive)
      list[idx] = vox
      if vox.grade != prevGrade || vox.stairLike != prevStair { gradeChanged = true }
    }
    if gradeChanged { revision &+= 1 }
  }

  /// 저장해 둔 판정(covered · tier)을 갱신한다
  private func refresh(_ vox: inout WalkSurfaceVoxel, stairActive: Bool) {
    let relax = vox.usesStairRelax(stairActive: stairActive)
    if relax && !vox.isCovered(relax: false) && vox.isCovered(relax: true) {
      vox.stairRelax = true
    }
    let r = vox.usesStairRelax(stairActive: stairActive)
    vox.covered = vox.isCovered(relax: r)
    vox.tier = vox.displayTier(relax: r)
  }

  /// 카메라와 조각 사이에 다른 표면 조각이 먼저 있으면 가려진 것으로 본다 — 복셀 격자를 반 걸음(0.125m)씩 따라간다
  private func isOccluded(camPos: SIMD3<Float>, target: SIMD3<Float>, targetKey: SIMD3<Int32>, dist: Float) -> Bool {
    let s = WalkCoverageRules.voxelSize
    let dir = (target - camPos) / dist
    let step = s * 0.5
    let margin: Float = 0.3
    var t = step
    while t < dist - margin {
      let p = camPos + dir * t
      let key = WalkSurfaceCoverage.voxelKey(p)
      if key != targetKey, let oi = indexByKey[key] {
        let other = list[oi]
        let dx = other.center.x - camPos.x
        let dy = other.center.y - camPos.y
        let dz = other.center.z - camPos.z
        let od = (dx * dx + dy * dy + dz * dz).squareRoot()
        if od < dist - margin { return true }
      }
      t += step
    }
    return false
  }

  /// 카메라 화면 안 + 입사각·거리 기준 안 + 가림 없는 조각을 "봤다" 로 센다 — 0.06초마다 전수 스윕 (빌드 33)
  /// stairActive(계단 구역)면 detail 조각에 완화 기준(65° · 3.2m)을 쓴다 — 계단을 위에서 내려다보며 찍힘
  private func updateVisibility(frame: ARFrame, now: TimeInterval, stairActive: Bool, viewSize: CGSize) {
    guard now - lastVisibility >= WalkCoverageRules.visibilityInterval, !list.isEmpty else { return }
    lastVisibility = now
    let vw = Float(viewSize.width)
    let vh = Float(viewSize.height)
    guard vw > 1 && vh > 1 else { return }
    let t = frame.camera.transform
    let camPos = SIMD3<Float>(t.columns.3.x, t.columns.3.y, t.columns.3.z)
    let fw = -SIMD3<Float>(t.columns.2.x, t.columns.2.y, t.columns.2.z)
    let camera = frame.camera
    var changed = false
    for idx in 0..<list.count {
      if list[idx].covered { continue }
      let vox = list[idx]
      let relax = vox.usesStairRelax(stairActive: stairActive)
      let lim = vox.limits(relax: relax)
      let reach = lim.dist + WalkCoverageRules.scoreDistRampM
      let dx = vox.center.x - camPos.x
      let dy = vox.center.y - camPos.y
      let dz = vox.center.z - camPos.z
      let dist2 = dx * dx + dy * dy + dz * dz
      if dist2 < 0.0025 || dist2 > reach * reach { continue }
      let dist = dist2.squareRoot()
      let inv = 1 / dist
      // 카메라 앞쪽 — 뒤쪽 조각은 화면에 못 들어온다
      if (dx * fw.x + dy * fw.y + dz * fw.z) * inv <= 0.05 { continue }
      // 입사각 — 법선 부호와 무관하게(abs) 잰다 (법선이 뒤집힌 조각도 놓치지 않게)
      let cosA = max(-1, min(1, abs((vox.normal.x * dx + vox.normal.y * dy + vox.normal.z * dz) * inv)))
      let angle = acos(cosA) * 180 / Float.pi
      if angle > lim.angle + WalkCoverageRules.scoreAngleRampDeg { continue }
      // 카메라 화면 안 — projectPoint 가 NaN 이면 비교가 모두 false 로 통과하므로 부등호를 반대로 쓴다
      let pt = camera.projectPoint(vox.center, orientation: .portrait, viewportSize: viewSize)
      let px = Float(pt.x)
      let py = Float(pt.y)
      if !(px >= 0 && px <= vw && py >= 0 && py <= vh) { continue }
      // 가구 뒤 가림 — 카메라와 조각 사이에 다른 표면 조각이 있으면 넘어간다
      if isOccluded(camPos: camPos, target: vox.center, targetKey: vox.key, dist: dist) { continue }
      var v = vox
      let wasTier = v.tier
      if v.frames < 1000 { v.frames += 1 }
      if angle < v.bestAngleDeg { v.bestAngleDeg = angle }
      if dist < v.minDistM { v.minDistM = dist }
      v.lastSeen = now
      refresh(&v, stairActive: stairActive)
      list[idx] = v
      // 진하기 단계가 바뀌면 표시를 다시 그린다 (흐림 ↔ 진함 ↔ 기준 채움)
      if v.tier != wasTier { changed = true }
    }
    if changed { revision &+= 1 }
  }

  /// 매 프레임 불러 준다 — 안에서 0.1초/0.05초/0.06초 간격으로 알아서 나눠 돌린다
  func tick(frame: ARFrame, now: TimeInterval, stairActive: Bool = false, viewSize: CGSize) {
    ingest(now: now)
    updateFeatures(now: now, stairActive: stairActive)
    updateVisibility(frame: frame, now: now, stairActive: stairActive, viewSize: viewSize)
  }

  /// AR 커버리지 표시용 — 한 번이라도 본 조각을 카메라에 가까운 순서로 limit 개까지 (빌드 32 · 빌드 33 천장 포함).
  ///  · 진하기(tier 0~3)는 coverScore 로 매긴다 — 덜 찍힌 곳은 흐리게, 기준을 채운 곳은 진하게.
  ///  · 그릴 위치는 접선 방향을 격자 칸 중심에 맞춰 이웃 조각과 정확히 맞붙인다 — 틈 없이 한 장으로 이어진다.
  ///    표면 깊이(법선 축)만 복셀 중심을 쓴다.
  ///  · 상한을 넘으면 먼 것을 버리지 않고 전체에서 같은 간격으로 솎아 전체가 고루 보이게 한다.
  func coveredDisplayCells(limit: Int, camPos: SIMD3<Float>?) -> [WalkCoverageDisplayCell] {
    guard limit > 0 else { return [] }
    var out: [WalkCoverageDisplayCell] = []
    out.reserveCapacity(min(limit, list.count))
    let s = WalkCoverageRules.voxelSize
    for vox in list where vox.tier >= 0 {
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
      let key = vox.key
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
      out.append(WalkCoverageDisplayCell(center: c, axis: axis, liftSign: sign, tier: vox.tier))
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

  /// 표면 조각 수 (전체 · 찍힘) — 스캔 결과 요약에 싣는다
  func surfaceCounts() -> (total: Int, covered: Int) {
    var c = 0
    for vox in list where vox.covered { c += 1 }
    return (list.count, c)
  }

  /// 안내용 요약 — 아직 못 찍은 조각 수와 가장 가까운 "안 본 조각"의 방향·기울기 (0.2초마다 부른다)
  /// 벽 너머 다른 공간의 조각은 가림 검사로 걸러 안내하지 않는다.
  func guideSummary(camPos: SIMD3<Float>, startHeading: Float, currentRelYaw: Float) -> WalkSurfaceSummary {
    var total = 0
    var coveredCount = 0
    var best: WalkSurfaceTarget?
    var bestScore: Float = Float.greatestFiniteMagnitude
    for vox in list {
      total += 1
      if vox.covered { coveredCount += 1; continue }
      let g = vox.grade
      let reach = g.maxDistM + WalkCoverageRules.scoreDistRampM
      let dx = vox.center.x - camPos.x
      let dy = vox.center.y - camPos.y
      let dz = vox.center.z - camPos.z
      let dist = (dx * dx + dy * dy + dz * dz).squareRoot()
      if dist > reach || dist < 0.15 { continue }
      let horiz = (dx * dx + dz * dz).squareRoot()
      if horiz < 0.05 { continue }
      let heading = atan2(dx, dz) * 180 / Float.pi
      let rel = WalkCoverage.relativeYaw(startHeading: startHeading, heading: heading)
      let delta = WalkCoverage.signedDelta(from: currentRelYaw, to: rel)
      let targetPitch = atan2(dy, horiz) * 180 / Float.pi
      // 가까울수록 · 지금 방향에서 가까울수록 먼저, detail 조각을 조금 더 우선
      let score = dist + abs(delta) / 90 + (g == .detail ? 0 : 0.5)
      if score >= bestScore { continue }
      if isOccluded(camPos: camPos, target: vox.center, targetKey: vox.key, dist: dist) { continue }
      bestScore = score
      best = WalkSurfaceTarget(yawDeltaDeg: delta, targetPitchDeg: targetPitch, distanceM: dist)
    }
    let pending = total - coveredCount
    return WalkSurfaceSummary(total: total, covered: coveredCount, pending: pending, target: best)
  }
}

/// 계단 감지 — 카메라 높이가 단차(8~25cm)를 3번 이상 같은 방향으로 지나면 계단 구역으로 센다
/// (빌드 33 수정: 전에는 프레임마다 dy 를 그대로 비교해 60fps 에서는 한 프레임 높이 변화가 1cm 도 안 돼
///  계단을 올라도 한 번도 걸리지 않았다. 이제 기준 높이에서 8cm 넘게 오르내리면 한 단으로 센다)
struct WalkStairDetector {
  private var anchorY: Float?
  private var anchorTime: TimeInterval = 0
  private var lastStepDir: Int = 0
  private var consecutiveSteps: Int = 0
  private(set) var zoneCount: Int = 0
  private var inStairs: Bool = false
  private var lastStairsTime: TimeInterval = 0

  mutating func reset() {
    anchorY = nil
    anchorTime = 0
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
    guard let base = anchorY else {
      anchorY = pos.y
      anchorTime = now
      return false
    }
    let dy = pos.y - base
    if abs(dy) < WalkCoverageRules.stairStepMinM {
      // 한 단(8cm)에 못 미친다 — 오래 쌓이면(1.2초) 여기서 기준 높이를 다시 잡아 천천히 흐르는 높이 변화를 단으로 세지 않는다
      if now - anchorTime > 1.2 {
        anchorY = pos.y
        anchorTime = now
      }
      if inStairs && now - lastStairsTime > 1.2 {
        inStairs = false
      }
      if now - lastStairsTime > 2.0 {
        consecutiveSteps = 0
        lastStepDir = 0
      }
      return false
    }
    anchorY = pos.y
    anchorTime = now
    if abs(dy) > WalkCoverageRules.stairStepMaxM {
      // 한 번에 25cm 넘게 바뀌는 높이는 계단 단이 아니다 (들어 올리기·앉기 등)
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
