import Foundation
import SceneKit
import UIKit
import simd

/// AR 커버리지 표시 — 이미 충분히 찍은 LiDAR 표면 조각 위에 라임색 덮임을 그린다 (빌드 31)
///
///  · 대표님 지시(2026-12-31): "찍힌 데는 표시가 되면 좋을 것 같아 … 찍은 데만 라임색으로 바뀌고"
///    → 기준을 채운 조각(covered)만 라임색으로 그린다. 아직 안 찍은 곳·새로 들어간 공간(계단 등)은
///    아무것도 그리지 않는다(카메라 화면 그대로). 완료 배지·완료 판정은 없다 — [스캔 끝내기] 흐름도 기존 그대로.
///  · 조각 하나(0.25m 복셀)는 표면 법선의 가장 큰 축(x/y/z)에 수직인 정사각형(한 변 0.225m · 0.25m 칸 안쪽)으로 그린다.
///      - 채움: 라임(#C8FF3E · 앱 LIME 과 같은 색) 반투명 α 0.20
///      - 테두리: 라임 선 α 0.72 — 가까운 조각부터 maxOutlineQuads 개 (조각마다 선분 4개)
///  · 성능 예산: 채움 ≤ maxFillQuads 2000조각 (삼각형 4000개 · 꼭짓점 8000개)
///                테두리 ≤ maxOutlineQuads 500조각 (선분 2000개)
///    카메라에서 가까운 조각부터 고른다. 채움 상한을 넘는 먼 조각은 그리지 않는다.
///  · 갱신: WalkSurfaceCoverage.revision 이 바뀐 때만, 최소 rebuildInterval(0.4초) 간격으로 geometry 를 새로 만든다.
///    매 프레임 만들지 않는다. 바뀐 게 없으면 노드를 그대로 둔다.
///
/// ⚠️ 이 파일은 Xcode 가 없어 컴파일 검증을 못 하므로 iOS 17 SDK 의 공개 API 만 보수적으로 쓴다.
final class WalkCoverageOverlay {
  // 성능 예산 (한 번에 그리는 최대치)
  static let maxFillQuads = 2000
  static let maxOutlineQuads = 500
  // 조각 정사각형 한 변의 절반 (m) — 0.25m 복셀 칸 안쪽으로 조금 작게(칸 사이 틈으로 격자 결이 보인다)
  static let quadHalfSize: Float = 0.1125
  // 표면에서 살짝 띄워 z-파이팅 방지 (m) — 테두리 선은 채움보다 조금 더 띄운다
  static let liftOffset: Float = 0.006
  static let lineLiftOffset: Float = 0.010
  // 라임색 — 앱 LIME #C8FF3E (0.784, 1.0, 0.243) 와 같은 값
  static let limeR: CGFloat = 0.784
  static let limeG: CGFloat = 1.0
  static let limeB: CGFloat = 0.243
  // 덮임·테두리 투명도 — 카메라 화면을 가리지 않을 만큼 (0.5 이하)
  static let fillAlpha: CGFloat = 0.20
  static let lineAlpha: CGFloat = 0.72
  // 갱신 최소 간격 (초)
  static let rebuildInterval: TimeInterval = 0.4

  let root = SCNNode()

  /// 지금까지 geometry 를 만든 횟수 · 마지막으로 그린 조각/선분 수 (성능 확인용)
  private(set) var buildCount = 0
  private(set) var lastQuadCount = 0
  private(set) var lastSegmentCount = 0
  private var lastRevision = -1
  private var lastBuildTime: TimeInterval = -1

  init() {
    root.name = "coverageOverlay"
    root.renderingOrder = 10
  }

  /// 스캔 시작·리셋 — 그린 것을 모두 지운다
  func reset() {
    root.geometry = nil
    lastRevision = -1
    lastBuildTime = -1
    lastQuadCount = 0
    lastSegmentCount = 0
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
      root.geometry = nil
      lastQuadCount = 0
      lastSegmentCount = 0
      return
    }
    buildCount += 1
    let h = WalkCoverageOverlay.quadHalfSize
    let lift = WalkCoverageOverlay.liftOffset
    let lineLift = WalkCoverageOverlay.lineLiftOffset
    let n = min(cells.count, WalkCoverageOverlay.maxFillQuads)
    let nOutline = min(n, WalkCoverageOverlay.maxOutlineQuads)

    var fillVerts: [SCNVector3] = []
    fillVerts.reserveCapacity(n * 4)
    var triIdx: [UInt32] = []
    triIdx.reserveCapacity(n * 6)
    var lineVerts: [SCNVector3] = []
    lineVerts.reserveCapacity(nOutline * 4)
    var lineIdx: [UInt32] = []
    lineIdx.reserveCapacity(nOutline * 8)

    for i in 0..<n {
      let cell = cells[i]
      let c = cell.center
      // 표면 법선의 가장 큰 축 → 그 축에 수직인 평면의 두 접선(u, v)과 바깥 방향(out)
      let u: SIMD3<Float>
      let v: SIMD3<Float>
      let out: SIMD3<Float>
      switch cell.axis {
      case 0:
        u = SIMD3<Float>(0, 1, 0)
        v = SIMD3<Float>(0, 0, 1)
        out = SIMD3<Float>(1, 0, 0)
      case 1:
        u = SIMD3<Float>(1, 0, 0)
        v = SIMD3<Float>(0, 0, 1)
        out = SIMD3<Float>(0, 1, 0)
      default:
        u = SIMD3<Float>(1, 0, 0)
        v = SIMD3<Float>(0, 1, 0)
        out = SIMD3<Float>(0, 0, 1)
      }
      let p0 = c - u * h - v * h + out * lift
      let p1 = c + u * h - v * h + out * lift
      let p2 = c + u * h + v * h + out * lift
      let p3 = c - u * h + v * h + out * lift
      let base = UInt32(fillVerts.count)
      fillVerts.append(SCNVector3(x: p0.x, y: p0.y, z: p0.z))
      fillVerts.append(SCNVector3(x: p1.x, y: p1.y, z: p1.z))
      fillVerts.append(SCNVector3(x: p2.x, y: p2.y, z: p2.z))
      fillVerts.append(SCNVector3(x: p3.x, y: p3.y, z: p3.z))
      triIdx.append(contentsOf: [base, base + 1, base + 2, base, base + 2, base + 3])

      if i < nOutline {
        // 테두리 선 — 채움보다 살짝 더 띄워 겹칠 때 선이 위에 보이게
        let q0 = p0 + out * (lineLift - lift)
        let q1 = p1 + out * (lineLift - lift)
        let q2 = p2 + out * (lineLift - lift)
        let q3 = p3 + out * (lineLift - lift)
        let lBase = UInt32(lineVerts.count)
        lineVerts.append(SCNVector3(x: q0.x, y: q0.y, z: q0.z))
        lineVerts.append(SCNVector3(x: q1.x, y: q1.y, z: q1.z))
        lineVerts.append(SCNVector3(x: q2.x, y: q2.y, z: q2.z))
        lineVerts.append(SCNVector3(x: q3.x, y: q3.y, z: q3.z))
        lineIdx.append(contentsOf: [lBase, lBase + 1, lBase + 1, lBase + 2, lBase + 2, lBase + 3, lBase + 3, lBase])
      }
    }

    var sources: [SCNGeometrySource] = [SCNGeometrySource(vertices: fillVerts)]
    let triData = triIdx.withUnsafeBufferPointer { Data(buffer: $0) }
    let triElement = SCNGeometryElement(
      data: triData,
      primitiveType: .triangles,
      primitiveCount: n * 2,
      bytesPerIndex: MemoryLayout<UInt32>.size
    )
    var elements: [SCNGeometryElement] = [triElement]
    var materials: [SCNMaterial] = [WalkCoverageOverlay.makeMaterial(alpha: WalkCoverageOverlay.fillAlpha)]

    if nOutline > 0 {
      sources.append(SCNGeometrySource(vertices: lineVerts))
      let lineData = lineIdx.withUnsafeBufferPointer { Data(buffer: $0) }
      let lineElement = SCNGeometryElement(
        data: lineData,
        primitiveType: .line,
        primitiveCount: nOutline * 4,
        bytesPerIndex: MemoryLayout<UInt32>.size
      )
      elements.append(lineElement)
      materials.append(WalkCoverageOverlay.makeMaterial(alpha: WalkCoverageOverlay.lineAlpha))
    }

    let geometry = SCNGeometry(sources: sources, elements: elements)
    geometry.materials = materials
    root.geometry = geometry
    lastQuadCount = n
    lastSegmentCount = nOutline * 4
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
