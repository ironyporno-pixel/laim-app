import Foundation
import SceneKit
import UIKit
import simd

/// AR 커버리지 표시 — LiDAR 표면 조각 위에 라임색 덮임을 그린다 (빌드 32 · 부드럽게 · 빌드 33: 갱신 0.12초 · 천장 포함)
///
///  · 대표님 지시(2026-12-31): "찍힌 데는 표시가 되면 좋을 것 같아 … 찍은 데만 라임색으로 바뀌고"
///    → 기준을 채운 조각(covered)은 진한 라임으로, 조금 못 미친 조각은 흐린 라임에서 진하게 이어지게 그린다.
///    아직 한 번도 못 본 곳·새로 들어간 공간은 아무것도 그리지 않는다(카메라 화면 그대로).
///    완료 배지·완료 판정은 없다 — [스캔 끝내기] 흐름은 기존 그대로.
///  · 빌드 32 (블록처럼 보이던 것 수정): 0.225m 낱개 사각형과 테두리 선을 없앴다.
///    이웃 조각과 같은 격자 칸 중심(접선 방향)에 한 변 0.25m 정사각형을 정확히 맞붙여 그려
///    같은 면의 조각들이 틈 없이 한 장으로 이어진다. 표면 깊이(법선 축)만 복셀 중심을 쓴다.
///    진하기는 4단계(흐림 → 보통 → 진함 → 기준 채움)로 나눠 단계마다 다른 반투명 재질로 그린다.
///  · 색은 앱 LIME #C8FF3E 하나 — 단계마다 투명도만 다르다.
///  · 성능 예산: 한 번에 채움 ≤ maxFillQuads 10000조각 (삼각형 20000 · 꼭짓점 40000)
///    카메라에서 가까운 조각부터 고른다. 상한을 넘으면 먼 것을 지우지 않고 전체에서 고르게 솎아 낸다.
///  · 갱신: WalkSurfaceCoverage.revision 이 바뀐 때만, 최소 rebuildInterval(0.12초) 간격으로 geometry 를 새로 만든다.
///    (빌드 33 · 전 0.3초 → 0.12초: 보임 검사 0.06초와 합쳐 화면 반응 0.18초 안) 바뀐 게 없으면 노드를 그대로 둔다.
///
/// ⚠️ 이 파일은 Xcode 가 없어 컴파일 검증을 못 하므로 iOS 17 SDK 의 공개 API 만 보수적으로 쓴다.
final class WalkCoverageOverlay {
  // 성능 예산 (한 번에 그리는 최대치) — 8000조각 = 16000삼각형
  static let maxFillQuads = 10000
  // 진하기 단계 수
  static let tierCount = 4
  // 조각 정사각형 한 변의 절반 (m) — 격자 칸(0.25m)에 정확히 맞붙인다
  static let quadHalfSize: Float = 0.125
  // 표면에서 살짝 띄워 z-파이팅 방지 (m)
  static let liftOffset: Float = 0.006
  // 라임색 — 앱 LIME #C8FF3E (0.784, 1.0, 0.243) 와 같은 값
  static let limeR: CGFloat = 0.784
  static let limeG: CGFloat = 1.0
  static let limeB: CGFloat = 0.243
  // 진하기 4단계 투명도 — 덜 찍힌 조각은 흐리게, 기준을 채운 조각은 진하게 (0.5 이하)
  static let faintAlpha: CGFloat = 0.07
  static let lowAlpha: CGFloat = 0.12
  static let midAlpha: CGFloat = 0.18
  static let fillAlpha: CGFloat = 0.26
  // 갱신 최소 간격 (초)
  static let rebuildInterval: TimeInterval = 0.12

  let root = SCNNode()
  private var tierNodes: [SCNNode] = []

  /// 지금까지 geometry 를 만든 횟수 · 마지막으로 그린 조각 수 (성능 확인용)
  private(set) var buildCount = 0
  private(set) var lastQuadCount = 0
  private var lastRevision = -1
  private var lastBuildTime: TimeInterval = -1

  init() {
    root.name = "coverageOverlay"
    root.renderingOrder = 10
    for t in 0..<WalkCoverageOverlay.tierCount {
      let node = SCNNode()
      node.name = "coverageTier\(t)"
      node.renderingOrder = 10
      root.addChildNode(node)
      tierNodes.append(node)
    }
  }

  /// 스캔 시작·리셋 — 그린 것을 모두 지운다
  func reset() {
    for node in tierNodes { node.geometry = nil }
    lastRevision = -1
    lastBuildTime = -1
    lastQuadCount = 0
    buildCount = 0
  }

  /// 매 프레임 불러도 된다 — revision 이 그대로거나 간격이 안 됐으면 아무 일도 하지 않는다
  func update(
    revision: Int,
    now: TimeInterval,
    camPos: SIMD3<Float>?,
    cells: (Int, SIMD3<Float>?) -> [WalkCoverageDisplayCell]
  ) {
    guard revision != lastRevision else { return }
    guard now - lastBuildTime >= WalkCoverageOverlay.rebuildInterval else { return }
    lastRevision = revision
    lastBuildTime = now
    let list = cells(WalkCoverageOverlay.maxFillQuads, camPos)
    rebuild(list)
  }

  private func rebuild(_ cells: [WalkCoverageDisplayCell]) {
    guard !cells.isEmpty else {
      for node in tierNodes { node.geometry = nil }
      lastQuadCount = 0
      return
    }
    buildCount += 1
    var buckets: [[WalkCoverageDisplayCell]] = []
    for _ in 0..<WalkCoverageOverlay.tierCount { buckets.append([]) }
    for cell in cells {
      let t = max(0, min(WalkCoverageOverlay.tierCount - 1, cell.tier))
      buckets[t].append(cell)
    }
    var total = 0
    for t in 0..<WalkCoverageOverlay.tierCount {
      let list = buckets[t]
      if list.isEmpty {
        tierNodes[t].geometry = nil
        continue
      }
      tierNodes[t].geometry = makeGeometry(for: list, alpha: WalkCoverageOverlay.alpha(forTier: t))
      total += list.count
    }
    lastQuadCount = total
  }

  /// 진하기 단계 → 투명도
  private static func alpha(forTier tier: Int) -> CGFloat {
    switch tier {
    case 0: return faintAlpha
    case 1: return lowAlpha
    case 2: return midAlpha
    default: return fillAlpha
    }
  }

  /// 조각 목록 하나(같은 진하기) → 삼각형 geometry 하나
  private func makeGeometry(for cells: [WalkCoverageDisplayCell], alpha: CGFloat) -> SCNGeometry {
    let h = WalkCoverageOverlay.quadHalfSize
    let lift = WalkCoverageOverlay.liftOffset
    let n = cells.count
    var verts: [SCNVector3] = []
    verts.reserveCapacity(n * 4)
    var idx: [UInt32] = []
    idx.reserveCapacity(n * 6)
    for cell in cells {
      let c = cell.center
      // 표면 법선의 가장 큰 축 → 그 축에 수직인 평면의 두 접선(u, v)과 바깥 방향(out)
      let u: SIMD3<Float>
      let v: SIMD3<Float>
      let out: SIMD3<Float>
      switch cell.axis {
      case 0:
        u = SIMD3<Float>(0, 1, 0)
        v = SIMD3<Float>(0, 0, 1)
        out = SIMD3<Float>(cell.liftSign, 0, 0)
      case 1:
        u = SIMD3<Float>(1, 0, 0)
        v = SIMD3<Float>(0, 0, 1)
        out = SIMD3<Float>(0, cell.liftSign, 0)
      default:
        u = SIMD3<Float>(1, 0, 0)
        v = SIMD3<Float>(0, 1, 0)
        out = SIMD3<Float>(0, 0, cell.liftSign)
      }
      let p0 = c - u * h - v * h + out * lift
      let p1 = c + u * h - v * h + out * lift
      let p2 = c + u * h + v * h + out * lift
      let p3 = c - u * h + v * h + out * lift
      let base = UInt32(verts.count)
      verts.append(SCNVector3(x: p0.x, y: p0.y, z: p0.z))
      verts.append(SCNVector3(x: p1.x, y: p1.y, z: p1.z))
      verts.append(SCNVector3(x: p2.x, y: p2.y, z: p2.z))
      verts.append(SCNVector3(x: p3.x, y: p3.y, z: p3.z))
      idx.append(contentsOf: [base, base + 1, base + 2, base, base + 2, base + 3])
    }

    let source = SCNGeometrySource(vertices: verts)
    let triData = idx.withUnsafeBufferPointer { Data(buffer: $0) }
    let element = SCNGeometryElement(
      data: triData,
      primitiveType: .triangles,
      primitiveCount: n * 2,
      bytesPerIndex: MemoryLayout<UInt32>.size
    )
    let geometry = SCNGeometry(sources: [source], elements: [element])
    geometry.materials = [WalkCoverageOverlay.makeMaterial(alpha: alpha)]
    return geometry
  }

  private static func makeMaterial(alpha: CGFloat) -> SCNMaterial {
    let material = SCNMaterial()
    material.lightingModel = .constant
    material.diffuse.contents = UIColor(red: limeR, green: limeG, blue: limeB, alpha: 1.0)
    material.transparency = alpha
    material.isDoubleSided = true
    material.blendMode = .alpha
    material.writesToDepthBuffer = false
    material.readsFromDepthBuffer = true
    return material
  }
}
