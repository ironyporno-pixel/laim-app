import Foundation

// =====================================================================================
//  WalkOnDevice3DCore — 면별 사진 UV 텍스처 베이커의 '순수 계산' 부분 (UIKit·ARKit·simd 비의존)
//
//  빌드 29: 빌드 28 의 '꼭짓점 색 보간(삼각형당 8×8 칸)' 방식을 버리고,
//  **삼각형(면)마다 가장 잘 보이는 카메라 프레임을 골라 그 프레임의 원본 JPEG 에서
//  면 단위 사진 패치를 아틀라스에 직접 복사(어파인 재샘플)** 하는 방식으로 다시 쓴 계산부.
//
//  이 파일은 iOS 모듈(WalkOnDevice3D.swift)이 그대로 쓰고, 같은 파일을 호스트(리눅스)
//  Swift 로 컴파일해 합성 데이터 단위 테스트(tests/native/walk3d)로 수치 검증한다.
//  → 그래서 Foundation + Swift 표준 SIMD 만 쓴다(simd_dot/simd_cross 같은 Apple 전용 함수 금지).
//
//  좌표계 약속 (ARKit 문서 기준 · WalkCaptureView.writeJPEG 저장 방식 기준)
//   · ARCamera.transform: 카메라→월드 (열 우선 4×4). 카메라 공간: +X 오른쪽, +Y 위, −Z 앞.
//   · ARCamera.intrinsics: capturedImage(가로 센서 원본, imageResolution) 픽셀 단위,
//     원점 = 왼쪽 위 픽셀의 중심, +x 오른쪽, +y 아래.  (fx·x/d + cx, −fy·y/d + cy)  [d = −z]
//   · writeJPEG 는 capturedImage 에 `.right`(90° CW) 회전을 적용해 '세로 픽셀' JPEG 로 저장한다:
//       세로 사진의 위 = 센서 왼쪽(x_raw=0), 세로 사진의 오른쪽 = 센서 위(y_raw=0)
//       → u_img = 1 − py_raw / rawH,  v_img = px_raw / rawW   (u: 왼→오, v: 위→아래)
//   · 저장 픽셀이 회전되지 않은 원본 그대로인 경우(.rawLandscape)엔 x_img = px_raw, y_img = py_raw.
// =====================================================================================

@inline(__always) public func w3dot(_ a: SIMD3<Float>, _ b: SIMD3<Float>) -> Float {
  return a.x * b.x + a.y * b.y + a.z * b.z
}

@inline(__always) public func w3cross(_ a: SIMD3<Float>, _ b: SIMD3<Float>) -> SIMD3<Float> {
  return SIMD3<Float>(
    a.y * b.z - a.z * b.y,
    a.z * b.x - a.x * b.z,
    a.x * b.y - a.y * b.x
  )
}

@inline(__always) public func w3len(_ a: SIMD3<Float>) -> Float {
  return (a.x * a.x + a.y * a.y + a.z * a.z).squareRoot()
}

@inline(__always) public func w3dist2(_ a: SIMD3<Float>, _ b: SIMD3<Float>) -> Float {
  let dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z
  return dx * dx + dy * dy + dz * dz
}

/// 저장된 JPEG 픽셀의 배치
public enum Walk3DImageLayout {
  /// capture writeJPEG 가 저장한 그대로 — 세로 픽셀(90° CW 회전이 이미 적용됨, EXIF orientation 1)
  case portraitRotated
  /// 픽셀은 센서 가로 원본 그대로(회전 안 됨; EXIF orientation 6/.right 등)
  case rawLandscape
}

/// 디코드된 저장 JPEG 한 장 (RGBA8, 행 우선 위→아래)
public struct Walk3DImage {
  public var width: Int
  public var height: Int
  public var rgba: [UInt8]

  public init(width: Int, height: Int, rgba: [UInt8]) {
    self.width = width
    self.height = height
    self.rgba = rgba
  }
}

/// 프레임 한 장의 카메라(pose + intrinsics + 저장 JPEG 정보)
public struct Walk3DCamera {
  public var index: Int
  /// ARCamera.imageResolution — 센서 가로 원본 픽셀 크기 (path.json 의 imageWidth/imageHeight)
  public var rawW: Float
  public var rawH: Float
  public var fx: Float
  public var fy: Float
  public var cx: Float
  public var cy: Float
  /// 카메라→월드 회전(열 벡터)과 위치
  public var c0: SIMD3<Float>
  public var c1: SIMD3<Float>
  public var c2: SIMD3<Float>
  public var position: SIMD3<Float>
  /// 저장 JPEG 픽셀 크기
  public var imgW: Int
  public var imgH: Int
  public var layout: Walk3DImageLayout
  /// 밝기 품질 가중 (0..1) — 어두운 프레임 감점
  public var luma: Float

  public init(
    index: Int,
    rawW: Float,
    rawH: Float,
    fx: Float,
    fy: Float,
    cx: Float,
    cy: Float,
    c0: SIMD3<Float>,
    c1: SIMD3<Float>,
    c2: SIMD3<Float>,
    position: SIMD3<Float>,
    imgW: Int,
    imgH: Int,
    layout: Walk3DImageLayout,
    luma: Float = 1
  ) {
    self.index = index
    self.rawW = rawW
    self.rawH = rawH
    self.fx = fx
    self.fy = fy
    self.cx = cx
    self.cy = cy
    self.c0 = c0
    self.c1 = c1
    self.c2 = c2
    self.position = position
    self.imgW = imgW
    self.imgH = imgH
    self.layout = layout
    self.luma = luma
  }

  /// 월드 → 카메라
  @inline(__always) public func toCamera(_ p: SIMD3<Float>) -> SIMD3<Float> {
    let r = p - position
    return SIMD3<Float>(w3dot(c0, r), w3dot(c1, r), w3dot(c2, r))
  }

  /// 카메라 → 월드
  @inline(__always) public func toWorld(_ pc: SIMD3<Float>) -> SIMD3<Float> {
    return c0 * pc.x + c1 * pc.y + c2 * pc.z + position
  }

  /// ARKit 센서(가로) 원본 픽셀 — intrinsics 그대로. 뒤(−z≤0)면 nil.
  public func projectRaw(_ p: SIMD3<Float>) -> (x: Float, y: Float, depth: Float)? {
    let pc = toCamera(p)
    let d = -pc.z
    if !(d > 0.02) || !d.isFinite { return nil }
    let x = fx * (pc.x / d) + cx
    let y = -fy * (pc.y / d) + cy
    if !x.isFinite || !y.isFinite { return nil }
    return (x, y, d)
  }

  /// 저장된 JPEG(sample)의 픽셀 좌표 (원점 왼쪽 위, +x 오른쪽, +y 아래)
  public func projectToImage(_ p: SIMD3<Float>) -> (x: Float, y: Float, depth: Float)? {
    guard let r = projectRaw(p) else { return nil }
    switch layout {
    case .portraitRotated:
      let x = (1 - r.y / rawH) * Float(imgW)
      let y = (r.x / rawW) * Float(imgH)
      return (x, y, r.depth)
    case .rawLandscape:
      let x = (r.x / rawW) * Float(imgW)
      let y = (r.y / rawH) * Float(imgH)
      return (x, y, r.depth)
    }
  }

  /// 깊이 버퍼(가림 검사)용 — 세로 사진 정규화 좌표 (u: 왼→오, v: 위→아래). 저장 배치와 무관하게 항상 같은 화면.
  public func projectPortraitNormalized(_ p: SIMD3<Float>) -> (u: Float, v: Float, depth: Float)? {
    guard let r = projectRaw(p) else { return nil }
    return (1 - r.y / rawH, r.x / rawW, r.depth)
  }
}

/// 베이커 설정
public struct Walk3DParams {
  public var atlasSize: Int = 4096
  public var depthW: Int = 300
  public var depthH: Int = 400
  public var minFacing: Float = 0.14
  public var minVisible: Float = 0.86
  public var maxSlotSide: Int = 768
  public var fillSlotSide: Int = 4
  public var maxFillRings: Int = 10

  public init() {}
}

/// 면 하나가 고른 프레임과 그 프레임 저장 JPEG 픽셀 좌표계의 투영 삼각형
public struct Walk3DFaceProj {
  /// 카메라 배열 인덱스 (-1 = 아직/못 고름)
  public var frame: Int32 = -1
  public var score: Float = 0
  /// 회전 순서로 정렬한 꼭짓점 A·B·C 의 저장 JPEG 픽셀 좌표 (A→(0,0), B→(w,0), C→(0,h) 로 어파인 사상)
  public var ax: Float = 0
  public var ay: Float = 0
  public var bx: Float = 0
  public var by: Float = 0
  public var cx: Float = 0
  public var cy: Float = 0
  /// 꼭짓점 순환 회전 k — 면의 꼭짓점 순서 (k, k+1, k+2 mod 3) 가 A·B·C (권선 보존)
  public var rot: Int8 = 0
  public var baseLen: Float = 0
  public var altLen: Float = 0
  /// 이 프레임에서의 사진 해상도 (저장 JPEG 픽셀 / m)
  public var density: Float = 0

  public init() {}
}

/// 아틀라스 슬롯 하나 (면 하나가 차지하는 직각삼각형 패치 상자)
public struct Walk3DAtlasSlot {
  public var textured: Bool = false
  public var frame: Int32 = -1
  public var x: Int32 = 0
  public var y: Int32 = 0
  public var w: Int32 = 0
  public var h: Int32 = 0
  public var rot: Int8 = 0
  public var ax: Float = 0
  public var ay: Float = 0
  public var bx: Float = 0
  public var by: Float = 0
  public var cx: Float = 0
  public var cy: Float = 0

  public init() {}
}

// =====================================================================================
//  순수 기하/래스터 유틸
// =====================================================================================

public enum Walk3DCore {

  // MARK: 면 기하 (중심·바깥 법선·면적)

  /// 면 중심·단위 법선(권선 × orientation)·면적. orientation 은 바깥(카메라 쪽)을 향하게 하는 부호(+1/−1).
  public static func faceGeometry(
    verts: [SIMD3<Float>],
    faces: [Int32],
    orientation: Float
  ) -> (centroid: [SIMD3<Float>], normal: [SIMD3<Float>], area: [Float]) {
    let triCount = faces.count / 3
    var centroids = [SIMD3<Float>](repeating: SIMD3<Float>(0, 0, 0), count: triCount)
    var normals = [SIMD3<Float>](repeating: SIMD3<Float>(0, 1, 0), count: triCount)
    var areas = [Float](repeating: 0, count: triCount)
    for t in 0..<triCount {
      let a = verts[Int(faces[t * 3])]
      let b = verts[Int(faces[t * 3 + 1])]
      let c = verts[Int(faces[t * 3 + 2])]
      centroids[t] = (a + b + c) / 3
      let n = w3cross(b - a, c - a)
      let l = w3len(n)
      areas[t] = l * 0.5
      if l > 1e-12 {
        normals[t] = (n / l) * orientation
      }
    }
    return (centroids, normals, areas)
  }

  /// 메시 권선 법선이 카메라(스캔한 사람이 선 쪽)를 향하는지 표를 세어 전체 부호를 정한다.
  public static func orientationVote(
    verts: [SIMD3<Float>],
    faces: [Int32],
    cameras: [Walk3DCamera],
    maxSamples: Int = 4000
  ) -> Float {
    let triCount = faces.count / 3
    if triCount == 0 || cameras.isEmpty { return 1 }
    let camStep = max(1, cameras.count / 24)
    var camPos: [SIMD3<Float>] = []
    var k = 0
    while k < cameras.count {
      camPos.append(cameras[k].position)
      k += camStep
    }
    let triStep = max(1, triCount / max(1, maxSamples))
    var vote = 0
    var t = 0
    while t < triCount {
      let a = verts[Int(faces[t * 3])]
      let b = verts[Int(faces[t * 3 + 1])]
      let c = verts[Int(faces[t * 3 + 2])]
      let n = w3cross(b - a, c - a)
      if w3len(n) > 1e-9 {
        let cen = (a + b + c) / 3
        var bestD = Float.greatestFiniteMagnitude
        var bestP = SIMD3<Float>(0, 0, 0)
        for p in camPos {
          let d = w3dist2(p, cen)
          if d < bestD {
            bestD = d
            bestP = p
          }
        }
        vote += w3dot(n, bestP - cen) > 0 ? 1 : -1
      }
      t += triStep
    }
    return vote < 0 ? -1 : 1
  }

  // MARK: 가림 검사용 깊이 버퍼 (1/깊이 최솟값 = 가장 가까운 표면)

  /// 화면(세로 정규화 u,v)에 모든 삼각형을 래스터해 1/깊이 버퍼를 만든다. buffer 는 0으로 시작(0 = 표면 없음).
  /// su/sv: 꼭짓점의 세로 정규화 좌표, invD: 꼭짓점의 1/깊이 (0 이면 잘못된 꼭짓점 → 그 삼각형 건너뜀).
  public static func rasterizeDepth(
    faces: [Int32],
    su: [Float],
    sv: [Float],
    invD: [Float],
    zbW: Int,
    zbH: Int,
    buffer: inout [Float]
  ) {
    let W = Float(zbW)
    let H = Float(zbH)
    let n = faces.count - (faces.count % 3)
    var t = 0
    while t < n {
      let ia = Int(faces[t])
      let ib = Int(faces[t + 1])
      let ic = Int(faces[t + 2])
      let za = invD[ia]
      let zb = invD[ib]
      let zc = invD[ic]
      if za > 0 && zb > 0 && zc > 0 {
        let x0 = su[ia] * W, y0 = sv[ia] * H
        let x1 = su[ib] * W, y1 = sv[ib] * H
        let x2 = su[ic] * W, y2 = sv[ic] * H
        let minXf = min(x0, min(x1, x2))
        let maxXf = max(x0, max(x1, x2))
        let minYf = min(y0, min(y1, y2))
        let maxYf = max(y0, max(y1, y2))
        // NaN 은 모든 비교가 false → 여기서 걸러진다
        if minXf < W && maxXf > 0 && minYf < H && maxYf > 0 {
          let cxMin = minXf < 0 ? 0 : minXf
          let cxMax = maxXf > W ? W : maxXf
          let cyMin = minYf < 0 ? 0 : minYf
          let cyMax = maxYf > H ? H : maxYf
          var minX = Int(cxMin.rounded(.down))
          var maxX = Int(cxMax.rounded(.up)) - 1
          var minY = Int(cyMin.rounded(.down))
          var maxY = Int(cyMax.rounded(.up)) - 1
          if minX < 0 { minX = 0 }
          if minY < 0 { minY = 0 }
          if maxX > zbW - 1 { maxX = zbW - 1 }
          if maxY > zbH - 1 { maxY = zbH - 1 }
          let denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
          if abs(denom) > 1e-9 && minX <= maxX && minY <= maxY {
            let invDenom = 1 / denom
            var py = minY
            while py <= maxY {
              let cy = Float(py) + 0.5
              let rowBase = py * zbW
              var px = minX
              while px <= maxX {
                let cx = Float(px) + 0.5
                let w0 = ((y1 - y2) * (cx - x2) + (x2 - x1) * (cy - y2)) * invDenom
                let w1 = ((y2 - y0) * (cx - x2) + (x0 - x2) * (cy - y2)) * invDenom
                let w2 = 1 - w0 - w1
                if w0 >= -1e-4 && w1 >= -1e-4 && w2 >= -1e-4 {
                  let z = w0 * za + w1 * zb + w2 * zc
                  let idx = rowBase + px
                  if z > buffer[idx] { buffer[idx] = z }
                }
                px += 1
              }
              py += 1
            }
          }
        }
      }
      t += 3
    }
  }

  // MARK: 면 하나의 프레임 점수

  /// 면 f 를 카메라 cam 으로 볼 때의 점수(0 = 쓸 수 없음).
  /// 정면성·가림(7점 표본)·해상도·거리·밝기 가중.
  /// - Parameters:
  ///   - px: 꼭짓점 3개의 저장 JPEG 픽셀 좌표 (x)
  ///   - py: 같은 y
  ///   - dep: 꼭짓점의 거리 m (유효하지 않으면 0)
  ///   - su/sv: 세로 정규화 좌표 (깊이 버퍼 인덱스용)
  ///   - zbuf: 이 프레임의 1/깊이 버퍼
  public static func scoreFaceInFrame(
    f: Int,
    faces: [Int32],
    centroid: SIMD3<Float>,
    normal: SIMD3<Float>,
    area: Float,
    cam: Walk3DCamera,
    px: [Float],
    py: [Float],
    dep: [Float],
    su: [Float],
    sv: [Float],
    zbuf: [Float],
    zbW: Int,
    zbH: Int,
    minFacing: Float,
    minVisible: Float
  ) -> Float {
    let ia = Int(faces[f * 3])
    let ib = Int(faces[f * 3 + 1])
    let ic = Int(faces[f * 3 + 2])
    let da = dep[ia], db = dep[ib], dc = dep[ic]
    if !(da > 0) || !(db > 0) || !(dc > 0) { return 0 }
    if !(area > 1e-9) { return 0 }

    let iw = Float(cam.imgW), ih = Float(cam.imgH)
    let xa = px[ia], ya = py[ia], xb = px[ib], yb = py[ib], xc = px[ic], yc = py[ic]
    let m: Float = 0.006
    let ua = xa / iw, va = ya / ih, ub = xb / iw, vb = yb / ih, uc = xc / iw, vc = yc / ih
    if ua < m || ua > 1 - m || va < m || va > 1 - m { return 0 }
    if ub < m || ub > 1 - m || vb < m || vb > 1 - m { return 0 }
    if uc < m || uc > 1 - m || vc < m || vc > 1 - m { return 0 }
    if da > 12 || db > 12 || dc > 12 || da < 0.12 || db < 0.12 || dc < 0.12 { return 0 }

    let toCam = cam.position - centroid
    let dist = w3len(toCam)
    if dist < 0.2 || dist > 10.5 { return 0 }
    let facing = w3dot(normal, toCam) / dist
    if facing < minFacing { return 0 }

    let areaPx = abs((xb - xa) * (yc - ya) - (xc - xa) * (yb - ya)) * 0.5
    if areaPx < 0.5 { return 0 }

    // 가림 검사 — 면 안 7점(중심·안쪽 3점·모서리 중점 3점)
    let ba: [Float] = [0.3333, 0.6, 0.2, 0.2, 0.5, 0.0, 0.5]
    let bb: [Float] = [0.3334, 0.2, 0.6, 0.2, 0.5, 0.5, 0.0]
    let bc: [Float] = [0.3333, 0.2, 0.2, 0.6, 0.0, 0.5, 0.5]
    var visible = 0
    let wA = su[ia], vA = sv[ia]
    let wB = su[ib], vB = sv[ib]
    let wC = su[ic], vC = sv[ic]
    let invDa = 1 / da, invDb = 1 / db, invDc = 1 / dc
    for s in 0..<7 {
      let wa = ba[s], wb = bb[s], wc = bc[s]
      let suu = wa * wA + wb * wB + wc * wC
      let svv = wa * vA + wb * vB + wc * vC
      let invD = wa * invDa + wb * invDb + wc * invDc
      if suu < 0 || suu > 1 || svv < 0 || svv > 1 {
        // 화면 밖 표본은 세지 않는다 (꼭짓점이 안이므로 보통은 안 들어옴)
        continue
      }
      var ix = Int(suu * Float(zbW))
      var iy = Int(svv * Float(zbH))
      if ix < 0 { ix = 0 }
      if iy < 0 { iy = 0 }
      if ix > zbW - 1 { ix = zbW - 1 }
      if iy > zbH - 1 { iy = zbH - 1 }
      let zb = zbuf[iy * zbW + ix]
      if zb <= 0 {
        visible += 1
      } else if invD >= zb * 0.965 {
        // 표본이 가장 가까운 표면보다 10% 이상 뒤가 아니면 보인다 (메시 양자화 오차 허용)
        visible += 1
      }
    }
    let vis = Float(visible) / 7
    if vis < minVisible { return 0 }

    let density = (areaPx / area).squareRoot()
    let densFactor = min(1, density / 800)
    let score = facing * facing * vis * vis * (0.2 + 0.8 * densFactor) * cam.luma / (1 + 0.04 * dist)
    if !score.isFinite { return 0 }
    return score
  }

  // MARK: 아틀라스 배분(면적 비례) · 선반(shelf) 패킹

  /// 면마다 슬롯 크기를 정하고(atlasSize² 의 80% 예산, 해상도 D 텍셀/m) 선반 패킹한다.
  /// 텍스처를 못 얻은 면은 fillSlot×fillSlot 고정 슬롯(나중에 이웃 색으로 채움).
  /// 실패하면 nil.
  public static func allocateSlots(
    proj: [Walk3DFaceProj],
    atlasSize: Int,
    params: Walk3DParams
  ) -> (slots: [Walk3DAtlasSlot], density: Float)? {
    let n = proj.count
    let S = atlasSize
    let usable = Double(S) * Double(S) * 0.80
    let fill = max(2, params.fillSlotSide)
    var fixedCost: Double = 0
    var texturedCount = 0
    var areaSum: Double = 0
    for i in 0..<n {
      if proj[i].frame >= 0 && proj[i].baseLen > 0 && proj[i].altLen > 0 && proj[i].density > 0 {
        texturedCount += 1
        areaSum += Double(proj[i].baseLen) * Double(proj[i].altLen)
      } else {
        fixedCost += Double(fill + 1) * Double(fill + 1)
      }
    }
    if fixedCost > usable * 0.9 { return nil }

    let budget = usable - fixedCost
    let maxSide = Float(max(2, min(params.maxSlotSide, atlasSize - 4)))
    let sqrt2: Float = 1.41421356

    // 비용 함수: D (텍셀/m) 에 대해 슬롯 상자 비용 합
    func cost(_ D: Float) -> Double {
      var total: Double = 0
      for i in 0..<n {
        let p = proj[i]
        if p.frame < 0 || p.baseLen <= 0 || p.altLen <= 0 || p.density <= 0 { continue }
        var tau = D / (p.density * sqrt2)
        if tau > 1 { tau = 1 }
        var w = Int((p.baseLen * tau).rounded(.up))
        var h = Int((p.altLen * tau).rounded(.up))
        if w < 2 { w = 2 }
        if h < 2 { h = 2 }
        if w > Int(maxSide) { w = Int(maxSide) }
        if h > Int(maxSide) { h = Int(maxSide) }
        total += Double(w + 1) * Double(h + 1)
      }
      return total
    }

    // D 이분 탐색 (로그 스케일)
    var lo: Float = 4
    var hi: Float = 1600
    if cost(hi) <= budget {
      lo = hi
    } else {
      var it = 0
      while it < 26 {
        let mid = (lo * hi).squareRoot()
        if cost(mid) <= budget { lo = mid } else { hi = mid }
        it += 1
      }
    }

    var D = lo
    var attempt = 0
    while attempt < 8 {
      var slots = [Walk3DAtlasSlot](repeating: Walk3DAtlasSlot(), count: n)
      var order: [(w: Int, h: Int, i: Int)] = []
      order.reserveCapacity(n)
      for i in 0..<n {
        let p = proj[i]
        var s = Walk3DAtlasSlot()
        if p.frame >= 0 && p.baseLen > 0 && p.altLen > 0 && p.density > 0 {
          var tau = D / (p.density * sqrt2)
          if tau > 1 { tau = 1 }
          var w = Int((p.baseLen * tau).rounded(.up))
          var h = Int((p.altLen * tau).rounded(.up))
          if w < 2 { w = 2 }
          if h < 2 { h = 2 }
          if w > Int(maxSide) { w = Int(maxSide) }
          if h > Int(maxSide) { h = Int(maxSide) }
          if w > S || h > S { attempt = 99; break }
          s.textured = true
          s.frame = p.frame
          s.w = Int32(w)
          s.h = Int32(h)
          s.rot = p.rot
          s.ax = p.ax; s.ay = p.ay
          s.bx = p.bx; s.by = p.by
          s.cx = p.cx; s.cy = p.cy
          order.append((w, h, i))
        } else {
          s.textured = false
          s.frame = -1
          s.w = Int32(fill)
          s.h = Int32(fill)
          s.rot = 0
          order.append((fill, fill, i))
        }
        slots[i] = s
      }
      if attempt == 99 { return nil }
      // 높이 내림차순, 같으면 너비 내림차순
      order.sort { a, b in
        if a.h != b.h { return a.h > b.h }
        if a.w != b.w { return a.w > b.w }
        return a.i < b.i
      }
      var curX = 0
      var curY = 0
      var shelfH = 0
      var ok = true
      for o in order {
        if curX + o.w + 1 > S {
          curX = 0
          curY += shelfH + 1
          shelfH = 0
        }
        if curY + o.h + 1 > S || o.w > S {
          ok = false
          break
        }
        slots[o.i].x = Int32(curX)
        slots[o.i].y = Int32(curY)
        curX += o.w + 1
        if o.h > shelfH { shelfH = o.h }
      }
      if ok {
        return (slots, D)
      }
      D *= 0.85
      attempt += 1
    }
    return nil
  }

  // MARK: 소스 이미지 표본 · 면 패치 래스터

  /// 이중선형 표본 (x,y: 픽셀 중심 = 정수+0.5 좌표). 반환 0..255.
  @inline(__always)
  public static func bilinear(
    _ px: UnsafePointer<UInt8>,
    _ w: Int,
    _ h: Int,
    _ x: Float,
    _ y: Float
  ) -> (Float, Float, Float) {
    var fx = x - 0.5
    var fy = y - 0.5
    let maxFx = Float(w - 1)
    let maxFy = Float(h - 1)
    if fx < 0 { fx = 0 }
    if fx > maxFx { fx = maxFx }
    if fy < 0 { fy = 0 }
    if fy > maxFy { fy = maxFy }
    let x0 = Int(fx)
    let y0 = Int(fy)
    let x1 = x0 + 1 < w ? x0 + 1 : x0
    let y1 = y0 + 1 < h ? y0 + 1 : y0
    let tx = fx - Float(x0)
    let ty = fy - Float(y0)
    let i00 = (y0 * w + x0) * 4
    let i10 = (y0 * w + x1) * 4
    let i01 = (y1 * w + x0) * 4
    let i11 = (y1 * w + x1) * 4
    let w00 = (1 - tx) * (1 - ty)
    let w10 = tx * (1 - ty)
    let w01 = (1 - tx) * ty
    let w11 = tx * ty
    let r = Float(px[i00]) * w00 + Float(px[i10]) * w10 + Float(px[i01]) * w01 + Float(px[i11]) * w11
    let g = Float(px[i00 + 1]) * w00 + Float(px[i10 + 1]) * w10 + Float(px[i01 + 1]) * w01 + Float(px[i11 + 1]) * w11
    let b = Float(px[i00 + 2]) * w00 + Float(px[i10 + 2]) * w10 + Float(px[i01 + 2]) * w01 + Float(px[i11 + 2]) * w11
    return (r, g, b)
  }

  /// 면 패치 하나를 아틀라스에 직접 복사한다.
  /// 슬롯 안 픽셀 (i,j) 중심의 로컬 좌표 X=i+0.5, Y=j+0.5 → b1=X/w, b2=Y/h →
  /// 소스 픽셀 = A + b1·(B−A) + b2·(C−A). 삼각형 밖(상자 나머지)은 삼각형 안으로 클램프해
  /// 가장자리 색을 늘린다(밉맵·이중선형 경계 번짐 방지 = bleed).
  /// 축소율이 크면 텍셀 발자국만큼 n×n 초표본 평균.
  @discardableResult
  public static func renderPatch(
    atlas: inout [UInt8],
    atlasSize S: Int,
    slotX: Int,
    slotY: Int,
    w: Int,
    h: Int,
    ax: Float,
    ay: Float,
    bx: Float,
    by: Float,
    cx: Float,
    cy: Float,
    image: Walk3DImage,
    avgSum: inout SIMD3<Float>,
    avgCount: inout Int
  ) -> Bool {
    if w <= 0 || h <= 0 || w > S || h > S { return false }
    if slotX < 0 || slotY < 0 || slotX + w > S || slotY + h > S { return false }
    let e1x = bx - ax, e1y = by - ay
    let e2x = cx - ax, e2y = cy - ay
    let invW = 1 / Float(w)
    let invH = 1 / Float(h)
    // 텍셀 하나가 덮는 소스 픽셀 발자국 크기
    let fp = max(abs(e1x) * invW + abs(e2x) * invH, abs(e1y) * invW + abs(e2y) * invH)
    var n = Int((fp - 0.35).rounded(.up))
    if n < 1 { n = 1 }
    if n > 3 { n = 3 }
    let invN = 1 / Float(n)
    let imgW = image.width
    let imgH = image.height
    var rsum: Float = 0, gsum: Float = 0, bsum: Float = 0
    var ok = false

    atlas.withUnsafeMutableBufferPointer { ab in
      image.rgba.withUnsafeBufferPointer { ib in
        guard let ap = ab.baseAddress, let ip = ib.baseAddress else { return }
        var j = 0
        while j < h {
          let b2c = (Float(j) + 0.5) * invH
          var i = 0
          while i < w {
            var b1c = (Float(i) + 0.5) * invW
            var b2 = b2c
            // 중심을 삼각형 안으로 클램프 (bleed)
            if b1c < 0 { b1c = 0 }
            if b2 < 0 { b2 = 0 }
            let s0 = b1c + b2
            if s0 > 1 { b1c /= s0; b2 /= s0 }
            var tr: Float = 0, tg: Float = 0, tb: Float = 0
            var sj = 0
            while sj < n {
              let off2 = ((Float(sj) + 0.5) * invN - 0.5) * invH
              var si = 0
              while si < n {
                let off1 = ((Float(si) + 0.5) * invN - 0.5) * invW
                var q1 = b1c + off1
                var q2 = b2 + off2
                if q1 < 0 { q1 = 0 }
                if q2 < 0 { q2 = 0 }
                let sq = q1 + q2
                if sq > 1 { q1 /= sq; q2 /= sq }
                let sx = ax + q1 * e1x + q2 * e2x
                let sy = ay + q1 * e1y + q2 * e2y
                let c = bilinear(ip, imgW, imgH, sx, sy)
                tr += c.0; tg += c.1; tb += c.2
                si += 1
              }
              sj += 1
            }
            let invS = 1 / Float(n * n)
            let r = tr * invS, g = tg * invS, b = tb * invS
            let o = ((slotY + j) * S + (slotX + i)) * 4
            ap[o] = UInt8(max(0, min(255, r + 0.5)))
            ap[o + 1] = UInt8(max(0, min(255, g + 0.5)))
            ap[o + 2] = UInt8(max(0, min(255, b + 0.5)))
            ap[o + 3] = 255
            rsum += r; gsum += g; bsum += b
            i += 1
          }
          j += 1
        }
        ok = true
      }
    }
    if ok {
      // avgSum 에는 '합'을 누적한다 — 호출자(Walk3DBaker.renderFrame)가 avgCount 로 나눠 평균을 낸다.
      avgSum += SIMD3<Float>(rsum, gsum, bsum)
      avgCount += w * h
    }
    return ok
  }

  /// 슬롯을 단색으로 채운다 (텍스처 없는 면 — 이웃 색 존중).
  public static func fillSlotSolid(
    atlas: inout [UInt8],
    atlasSize S: Int,
    slotX: Int,
    slotY: Int,
    w: Int,
    h: Int,
    color: SIMD3<Float>   // 0..255
  ) {
    if w <= 0 || h <= 0 || slotX < 0 || slotY < 0 || slotX + w > S || slotY + h > S { return }
    let r = UInt8(max(0, min(255, color.x + 0.5)))
    let g = UInt8(max(0, min(255, color.y + 0.5)))
    let b = UInt8(max(0, min(255, color.z + 0.5)))
    var j = 0
    while j < h {
      var i = 0
      while i < w {
        let o = ((slotY + j) * S + (slotX + i)) * 4
        atlas[o] = r
        atlas[o + 1] = g
        atlas[o + 2] = b
        atlas[o + 3] = 255
        i += 1
      }
      j += 1
    }
  }

  // MARK: USD 텍스트 (UsdPreviewSurface + UsdUVTexture · faceVarying st)

  /// 면의 회전 순서 꼭짓점 인덱스 3개. (rot: 0→(a,b,c), 1→(b,c,a), 2→(c,a,b))
  @inline(__always)
  public static func rotatedCorner(_ faces: [Int32], _ f: Int, _ k: Int) -> Int {
    let base = f * 3
    let kk = ((k % 3) + 3) % 3
    return Int(faces[base + kk])
  }

  public static func buildUSDA(
    verts: [SIMD3<Float>],
    normals: [SIMD3<Float>],
    faces: [Int32],
    slots: [Walk3DAtlasSlot],
    atlasSize S: Int,
    textureName: String
  ) -> String {
    let triCount = slots.count
    let sizeF = Float(S)
    var s = ""
    s.reserveCapacity(triCount * 150 + verts.count * 70 + 2048)
    s += "#usda 1.0\n(\n    defaultPrim = \"Root\"\n    metersPerUnit = 1\n    upAxis = \"Y\"\n)\n\n"
    s += "def Xform \"Root\"\n{\n    def Mesh \"mesh\"\n    {\n"
    s += "        uniform bool doubleSided = 1\n"

    s += "        int[] faceVertexCounts = ["
    for i in 0..<triCount {
      if i > 0 { s += ", " }
      s += "3"
    }
    s += "]\n"

    s += "        int[] faceVertexIndices = ["
    for f in 0..<triCount {
      let k = Int(slots[f].rot)
      if f > 0 { s += ", " }
      s += String(rotatedCorner(faces, f, k)) + ", " + String(rotatedCorner(faces, f, k + 1)) + ", " + String(rotatedCorner(faces, f, k + 2))
    }
    s += "]\n"

    s += "        point3f[] points = ["
    for i in 0..<verts.count {
      if i > 0 { s += ", " }
      let p = verts[i]
      s += "(" + fx4(p.x) + ", " + fx4(p.y) + ", " + fx4(p.z) + ")"
    }
    s += "]\n"

    s += "        normal3f[] normals = ["
    for i in 0..<normals.count {
      if i > 0 { s += ", " }
      let n = normals[i]
      s += "(" + fx4(n.x) + ", " + fx4(n.y) + ", " + fx4(n.z) + ")"
    }
    s += "] (\n            interpolation = \"vertex\"\n        )\n"

    // st — 면마다 A(슬롯 왼쪽 위) · B(오른쪽 위) · C(왼쪽 아래) 모서리. USD UV 는 v 가 위로 증가.
    s += "        texCoord2f[] primvars:st = ["
    for f in 0..<triCount {
      let sl = slots[f]
      let x0 = Float(sl.x)
      let y0 = Float(sl.y)
      let x1 = x0 + Float(sl.w)
      let y1 = y0 + Float(sl.h)
      let au = x0 / sizeF
      let av = 1 - y0 / sizeF
      let bu = x1 / sizeF
      let bv = 1 - y0 / sizeF
      let cu = x0 / sizeF
      let cv = 1 - y1 / sizeF
      if f > 0 { s += ", " }
      s += "(" + fx5(au) + ", " + fx5(av) + "), (" + fx5(bu) + ", " + fx5(bv) + "), (" + fx5(cu) + ", " + fx5(cv) + ")"
    }
    s += "] (\n            interpolation = \"faceVarying\"\n        )\n"

    s += "        uniform token subdivisionScheme = \"none\"\n"
    s += "        rel material:binding = </Root/mesh/mat>\n"
    s += "        def Material \"mat\"\n        {\n"
    s += "            token outputs:surface.connect = </Root/mesh/mat/PreviewSurface.outputs:surface>\n"
    s += "            def Shader \"PreviewSurface\"\n            {\n"
    s += "                uniform token info:id = \"UsdPreviewSurface\"\n"
    s += "                color3f inputs:diffuseColor.connect = </Root/mesh/mat/Diffuse.outputs:rgb>\n"
    s += "                float inputs:roughness = 1\n"
    s += "                float inputs:metallic = 0\n"
    s += "                token outputs:surface\n"
    s += "            }\n"
    s += "            def Shader \"Diffuse\"\n            {\n"
    s += "                uniform token info:id = \"UsdUVTexture\"\n"
    s += "                asset inputs:file = @" + textureName + "@\n"
    s += "                float2 inputs:st.connect = </Root/mesh/mat/StReader.outputs:result>\n"
    s += "                token inputs:sourceColorSpace = \"sRGB\"\n"
    s += "                token inputs:wrapS = \"clamp\"\n"
    s += "                token inputs:wrapT = \"clamp\"\n"
    s += "                float3 inputs:fallback = (0.5, 0.5, 0.5)\n"
    s += "                token outputs:rgb\n"
    s += "            }\n"
    s += "            def Shader \"StReader\"\n            {\n"
    s += "                uniform token info:id = \"UsdPrimvarReader_float2\"\n"
    s += "                string inputs:varname = \"st\"\n"
    s += "                float2 outputs:result\n"
    s += "            }\n"
    s += "        }\n"
    s += "    }\n}\n"
    return s
  }

  public static func fx4(_ v: Float) -> String {
    return String(format: "%.4f", v)
  }

  public static func fx5(_ v: Float) -> String {
    return String(format: "%.5f", v)
  }

  // MARK: USDZ — 64바이트 정렬 · 무압축(stored) ZIP 직접 쓰기

  private static let crcTable: [UInt32] = {
    var table = [UInt32](repeating: 0, count: 256)
    for i in 0..<256 {
      var c = UInt32(i)
      for _ in 0..<8 {
        if c & 1 != 0 {
          c = 0xEDB88320 ^ (c >> 1)
        } else {
          c = c >> 1
        }
      }
      table[i] = c
    }
    return table
  }()

  public static func crc32(_ data: Data) -> UInt32 {
    var c: UInt32 = 0xFFFFFFFF
    let table = crcTable
    data.withUnsafeBytes { raw in
      let buf = raw.bindMemory(to: UInt8.self)
      for i in 0..<buf.count {
        c = table[Int((c ^ UInt32(buf[i])) & 0xFF)] ^ (c >> 8)
      }
    }
    return c ^ 0xFFFFFFFF
  }

  private static func appendU16(_ d: inout Data, _ v: UInt16) {
    d.append(UInt8(v & 0xFF))
    d.append(UInt8((v >> 8) & 0xFF))
  }

  private static func appendU32(_ d: inout Data, _ v: UInt32) {
    d.append(UInt8(v & 0xFF))
    d.append(UInt8((v >> 8) & 0xFF))
    d.append(UInt8((v >> 16) & 0xFF))
    d.append(UInt8((v >> 24) & 0xFF))
  }

  /// USDZ 규격: 모든 파일 데이터가 64바이트 경계에서 시작하고, 압축하지 않은(stored) ZIP.
  public static func zipUSDZ(entries: [(name: String, data: Data)]) -> Data? {
    if entries.isEmpty { return nil }
    var out = Data()
    var central = Data()
    var offsets: [UInt32] = []
    var namesData: [Data] = []

    let now = Date()
    let cal = Calendar(identifier: .gregorian)
    let comps = cal.dateComponents([.year, .month, .day, .hour, .minute, .second], from: now)
    let hh: Int = comps.hour ?? 0
    let mm: Int = comps.minute ?? 0
    let ss: Int = comps.second ?? 0
    let mo: Int = comps.month ?? 1
    let dd: Int = comps.day ?? 1
    let year: Int = comps.year ?? 2026
    let yOff: Int = max(1980, year) - 1980
    let dosTime: UInt16 = UInt16((hh << 11) | (mm << 5) | (ss / 2))
    let dosDate: UInt16 = UInt16((yOff << 9) | (mo << 5) | dd)

    for (name, data) in entries {
      let nameBytes = Data(name.utf8)
      if nameBytes.count > 60000 || data.count > Int(UInt32.max) - 128 { return nil }
      let crc = crc32(data)
      let size = UInt32(data.count)
      let localOffset = UInt32(out.count)
      offsets.append(localOffset)
      namesData.append(nameBytes)

      let headerFixed = 30 + nameBytes.count
      let rem = (Int(localOffset) + headerFixed) % 64
      let extraLen = rem == 0 ? 0 : (64 - rem)
      appendU32(&out, 0x04034b50)
      appendU16(&out, 20)
      appendU16(&out, 0)
      appendU16(&out, 0)
      appendU16(&out, dosTime)
      appendU16(&out, dosDate)
      appendU32(&out, crc)
      appendU32(&out, size)
      appendU32(&out, size)
      appendU16(&out, UInt16(nameBytes.count))
      appendU16(&out, UInt16(extraLen))
      out.append(nameBytes)
      if extraLen > 0 {
        out.append(Data(count: extraLen))
      }
      out.append(data)
    }

    let cdOffset = UInt32(out.count)
    for i in 0..<entries.count {
      let nameBytes = namesData[i]
      let data = entries[i].data
      let crc = crc32(data)
      let size = UInt32(data.count)
      appendU32(&central, 0x02014b50)
      appendU16(&central, 20)
      appendU16(&central, 20)
      appendU16(&central, 0)
      appendU16(&central, 0)
      appendU16(&central, dosTime)
      appendU16(&central, dosDate)
      appendU32(&central, crc)
      appendU32(&central, size)
      appendU32(&central, size)
      appendU16(&central, UInt16(nameBytes.count))
      appendU16(&central, 0)
      appendU16(&central, 0)
      appendU16(&central, 0)
      appendU16(&central, 0)
      appendU32(&central, 0)
      appendU32(&central, offsets[i])
      central.append(nameBytes)
    }
    out.append(central)
    appendU32(&out, 0x06054b50)
    appendU16(&out, 0)
    appendU16(&out, 0)
    appendU16(&out, UInt16(entries.count))
    appendU16(&out, UInt16(entries.count))
    appendU32(&out, UInt32(central.count))
    appendU32(&out, cdOffset)
    appendU16(&out, 0)
    return out
  }
}

// =====================================================================================
//  Walk3DBaker — 한 스캔(메시 + 프레임들)을 실제로 베이크하는 상태 기계
//   1) prepareGeometry          면 중심·바깥 법선·면적
//   2) scoreFrame(모든 카메라)   프레임별 깊이 버퍼 + 면별 최고 프레임 선택
//   3) allocateSlots            면적 비례 아틀라스 배분 + 선반 패킹
//   4) renderFrame(프레임별)     원본 해상도 픽셀에서 면 패치를 아틀라스에 직접 복사
//   5) finishFill               못 본 면은 이웃 면 색(면적 가중 BFS)으로 채움 + 통계
//   6) buildUSDA                USD 텍스트
// =====================================================================================

public final class Walk3DBaker {
  public let verts: [SIMD3<Float>]
  public let faces: [Int32]
  public let normals: [SIMD3<Float>]
  public let cameras: [Walk3DCamera]
  public let params: Walk3DParams

  public private(set) var faceCount: Int = 0
  public private(set) var centroid: [SIMD3<Float>] = []
  public private(set) var fnormal: [SIMD3<Float>] = []
  public private(set) var farea: [Float] = []
  public private(set) var proj: [Walk3DFaceProj] = []
  public private(set) var slots: [Walk3DAtlasSlot] = []
  public private(set) var atlas: [UInt8] = []
  public private(set) var atlasSize: Int = 0
  public private(set) var density: Float = 0
  public private(set) var frameBuckets: [[Int32]] = []
  public private(set) var texturedFlag: [Bool] = []
  public private(set) var avgColor: [SIMD3<Float>] = []

  // 통계
  public private(set) var framesUsed: Int = 0
  public private(set) var texturedFaces: Int = 0
  public private(set) var coverage: Float = 0
  public private(set) var atlasFill: Float = 0

  // 프레임별 임시 버퍼 (재사용)
  private var pxBuf: [Float] = []
  private var pyBuf: [Float] = []
  private var depBuf: [Float] = []
  private var suBuf: [Float] = []
  private var svBuf: [Float] = []
  private var invBuf: [Float] = []
  private var zbuf: [Float] = []

  public init(verts: [SIMD3<Float>], faces: [Int32], normals: [SIMD3<Float>], cameras: [Walk3DCamera], params: Walk3DParams) {
    self.verts = verts
    self.faces = faces
    self.normals = normals
    self.cameras = cameras
    self.params = params
    self.faceCount = faces.count / 3
  }

  /// 1) 면 기하
  public func prepareGeometry(orientation: Float) {
    let g = Walk3DCore.faceGeometry(verts: verts, faces: faces, orientation: orientation)
    centroid = g.centroid
    fnormal = g.normal
    farea = g.area
    proj = [Walk3DFaceProj](repeating: Walk3DFaceProj(), count: faceCount)
  }

  /// 2) 프레임 하나로 모든 면을 점수 매겨 최고 프레임을 갱신한다.
  @discardableResult
  public func scoreFrame(cameraIndex ci: Int) -> Bool {
    let cam = cameras[ci]
    let vCount = verts.count
    if pxBuf.count != vCount {
      pxBuf = [Float](repeating: 0, count: vCount)
      pyBuf = [Float](repeating: 0, count: vCount)
      depBuf = [Float](repeating: 0, count: vCount)
      suBuf = [Float](repeating: 0, count: vCount)
      svBuf = [Float](repeating: 0, count: vCount)
      invBuf = [Float](repeating: 0, count: vCount)
    }
    let zbN = params.depthW * params.depthH
    if zbuf.count != zbN {
      zbuf = [Float](repeating: 0, count: zbN)
    }
    for i in 0..<zbN { zbuf[i] = 0 }

    let rawW = cam.rawW, rawH = cam.rawH
    let imgW = Float(cam.imgW), imgH = Float(cam.imgH)
    let invRawW = 1 / rawW, invRawH = 1 / rawH
    let fx = cam.fx, fy = cam.fy, cx = cam.cx, cy = cam.cy
    let c0 = cam.c0, c1 = cam.c1, c2 = cam.c2, pos = cam.position
    let portrait: Bool = {
      if case .portraitRotated = cam.layout { return true }
      return false
    }()

    for i in 0..<vCount {
      let p = verts[i]
      let rx = p.x - pos.x, ry = p.y - pos.y, rz = p.z - pos.z
      let xc = c0.x * rx + c0.y * ry + c0.z * rz
      let yc = c1.x * rx + c1.y * ry + c1.z * rz
      let zc = c2.x * rx + c2.y * ry + c2.z * rz
      let d = -zc
      if d > 0.05 && d < 20 && d.isFinite {
        let rxp = fx * (xc / d) + cx
        let ryp = -fy * (yc / d) + cy
        let u = 1 - ryp * invRawH
        let v = rxp * invRawW
        suBuf[i] = u
        svBuf[i] = v
        depBuf[i] = d
        invBuf[i] = 1 / d
        if portrait {
          pxBuf[i] = u * imgW
          pyBuf[i] = v * imgH
        } else {
          pxBuf[i] = rxp * (imgW / rawW)
          pyBuf[i] = ryp * (imgH / rawH)
        }
      } else {
        suBuf[i] = 0
        svBuf[i] = 0
        depBuf[i] = 0
        invBuf[i] = 0
        pxBuf[i] = 0
        pyBuf[i] = 0
      }
    }

    Walk3DCore.rasterizeDepth(
      faces: faces, su: suBuf, sv: svBuf, invD: invBuf,
      zbW: params.depthW, zbH: params.depthH, buffer: &zbuf
    )

    var best = proj
    let fN = faceCount
    let zbW = params.depthW
    let zbH = params.depthH
    let minFacing = params.minFacing
    let minVisible = params.minVisible
    for f in 0..<fN {
      let sc = Walk3DCore.scoreFaceInFrame(
        f: f, faces: faces,
        centroid: centroid[f], normal: fnormal[f], area: farea[f],
        cam: cam, px: pxBuf, py: pyBuf, dep: depBuf, su: suBuf, sv: svBuf, zbuf: zbuf,
        zbW: zbW, zbH: zbH, minFacing: minFacing, minVisible: minVisible
      )
      if sc <= 0 { continue }
      if sc > best[f].score {
        // 꼭짓점 순환 회전: 가장 긴 변을 밑변(A→B)으로
        let ia = Int(faces[f * 3])
        let ib = Int(faces[f * 3 + 1])
        let ic = Int(faces[f * 3 + 2])
        let ax = pxBuf[ia], ay = pyBuf[ia]
        let bx = pxBuf[ib], by = pyBuf[ib]
        let cx = pxBuf[ic], cy = pyBuf[ic]
        let l0 = (bx - ax) * (bx - ax) + (by - ay) * (by - ay)   // a→b
        let l1 = (cx - bx) * (cx - bx) + (cy - by) * (cy - by)   // b→c
        let l2 = (ax - cx) * (ax - cx) + (ay - cy) * (ay - cy)   // c→a
        var rot: Int8 = 0
        if l1 >= l0 && l1 >= l2 { rot = 1 } else if l2 >= l0 && l2 >= l1 { rot = 2 }
        var p = Walk3DFaceProj()
        p.frame = Int32(ci)
        p.score = sc
        p.rot = rot
        switch rot {
        case 0:
          p.ax = ax; p.ay = ay; p.bx = bx; p.by = by; p.cx = cx; p.cy = cy
        case 1:
          p.ax = bx; p.ay = by; p.bx = cx; p.by = cy; p.cx = ax; p.cy = ay
        default:
          p.ax = cx; p.ay = cy; p.bx = ax; p.by = ay; p.cx = bx; p.cy = by
        }
        let base = (p.bx - p.ax) * (p.bx - p.ax) + (p.by - p.ay) * (p.by - p.ay)
        let areaPx = abs((p.bx - p.ax) * (p.cy - p.ay) - (p.cx - p.ax) * (p.by - p.ay)) * 0.5
        let bl = base.squareRoot()
        if bl > 1e-3 && areaPx > 1e-3 {
          p.baseLen = bl
          p.altLen = 2 * areaPx / bl
          p.density = (areaPx / farea[f]).squareRoot()
          best[f] = p
        }
      }
    }
    proj = best
    return true
  }

  /// 3) 슬롯 배분 + 패킹 + 아틀라스 회색 초기화
  @discardableResult
  public func allocateSlots() -> Bool {
    guard let res = Walk3DCore.allocateSlots(proj: proj, atlasSize: params.atlasSize, params: params) else {
      return false
    }
    slots = res.slots
    density = res.density
    atlasSize = params.atlasSize
    let S = atlasSize
    atlas = [UInt8](repeating: 128, count: S * S * 4)
    let total = S * S
    for i in 0..<total {
      atlas[i * 4 + 3] = 255
    }
    frameBuckets = [[Int32]](repeating: [], count: cameras.count)
    for f in 0..<slots.count {
      let fr = Int(slots[f].frame)
      if slots[f].textured && fr >= 0 && fr < frameBuckets.count {
        frameBuckets[fr].append(Int32(f))
      }
    }
    texturedFlag = [Bool](repeating: false, count: slots.count)
    avgColor = [SIMD3<Float>](repeating: SIMD3<Float>(0, 0, 0), count: slots.count)
    return true
  }

  /// (테스트용) 특정 면을 '못 본 면'으로 되돌린다 — 이웃 색 채움 검증에 쓴다.
  public func forceUntexturedForTest(face: Int) {
    if face >= 0 && face < proj.count {
      proj[face].frame = -1
      proj[face].score = 0
    }
  }

  /// 4) 프레임 하나에 배정된 모든 면 패치를 아틀라스에 복사.
  public func renderFrame(cameraIndex ci: Int, image: Walk3DImage) -> Int {
    if ci < 0 || ci >= frameBuckets.count { return 0 }
    let bucket = frameBuckets[ci]
    if bucket.isEmpty { return 0 }
    let cam = cameras[ci]
    if cam.imgW != image.width || cam.imgH != image.height { return 0 }
    let S = atlasSize
    var done = 0
    for bi in 0..<bucket.count {
      let f = Int(bucket[bi])
      let sl = slots[f]
      var sum = SIMD3<Float>(0, 0, 0)
      var cnt = 0
      let ok = Walk3DCore.renderPatch(
        atlas: &atlas, atlasSize: S,
        slotX: Int(sl.x), slotY: Int(sl.y), w: Int(sl.w), h: Int(sl.h),
        ax: sl.ax, ay: sl.ay, bx: sl.bx, by: sl.by, cx: sl.cx, cy: sl.cy,
        image: image, avgSum: &sum, avgCount: &cnt
      )
      if ok && cnt > 0 {
        avgColor[f] = sum / Float(cnt)
        texturedFlag[f] = true
        done += 1
      } else {
        // 실패한 면은 이후 이웃 색 채움 대상으로 되돌린다
        slots[f].frame = -1
      }
    }
    framesUsed += 1
    return done
  }

  /// 5) 못 본 면(텍스처 없는 면)은 메시 이웃에서 면적 가중 평균 색을 번져 나가는 BFS 로 채운다.
  public func finishFill() {
    let n = slots.count
    let vCount = verts.count
    if n == 0 { return }

    // 꼭짓점 → 면 인접(CSR)
    var counts = [Int32](repeating: 0, count: vCount)
    for f in 0..<n {
      counts[Int(faces[f * 3])] += 1
      counts[Int(faces[f * 3 + 1])] += 1
      counts[Int(faces[f * 3 + 2])] += 1
    }
    var offsets = [Int32](repeating: 0, count: vCount + 1)
    var acc: Int32 = 0
    for v in 0..<vCount {
      offsets[v] = acc
      acc += counts[v]
    }
    offsets[vCount] = acc
    var entries = [Int32](repeating: 0, count: Int(acc))
    var cursor = offsets
    for f in 0..<n {
      for k in 0..<3 {
        let v = Int(faces[f * 3 + k])
        entries[Int(cursor[v])] = Int32(f)
        cursor[v] += 1
      }
    }

    // BFS: 텍스처 면(깊이 0)에서 시작해 링 단위로 색을 번져 나간다.
    // 큐 순서(BFS)상 어떤 면이 꺼내질 때는 깊이−1 이웃들이 모두 처리된 뒤라 carry 가 완성돼 있다.
    var hasColor = texturedFlag
    var depth = [Int32](repeating: -1, count: n)
    var queue = [Int32]()
    queue.reserveCapacity(n)
    for f in 0..<n where hasColor[f] {
      depth[f] = 0
      queue.append(Int32(f))
    }
    var carry = [SIMD3<Float>](repeating: SIMD3<Float>(0, 0, 0), count: n)
    var carryW = [Float](repeating: 0, count: n)
    var head = 0
    let maxRings = Int32(max(1, params.maxFillRings))
    while head < queue.count {
      let f = Int(queue[head])
      head += 1
      if !texturedFlag[f] {
        if carryW[f] > 0 {
          avgColor[f] = carry[f] / carryW[f]
        } else {
          avgColor[f] = SIMD3<Float>(140, 140, 140)
        }
        hasColor[f] = true
      }
      let d = depth[f]
      if d >= maxRings { continue }
      let col = avgColor[f]
      let wf = max(farea[f], 1e-6)
      for k in 0..<3 {
        let v = Int(faces[f * 3 + k])
        let start = Int(offsets[v])
        let end = Int(offsets[v + 1])
        var e = start
        while e < end {
          let g = Int(entries[e])
          if !hasColor[g] {
            carry[g] += col * wf
            carryW[g] += wf
            if depth[g] < 0 {
              depth[g] = d + 1
              queue.append(Int32(g))
            }
          }
          e += 1
        }
      }
    }
    // 고립된 섬(이웃도 텍스처 없음)은 중성 회색
    for f in 0..<n where !texturedFlag[f] && !hasColor[f] {
      avgColor[f] = SIMD3<Float>(140, 140, 140)
    }

    // 빈 면 슬롯을 단색으로 채운다 (주변 색 존중)
    for f in 0..<n where !texturedFlag[f] {
      let sl = slots[f]
      Walk3DCore.fillSlotSolid(
        atlas: &atlas, atlasSize: atlasSize,
        slotX: Int(sl.x), slotY: Int(sl.y), w: Int(sl.w), h: Int(sl.h),
        color: avgColor[f]
      )
    }

    // 통계
    var tArea: Double = 0
    var allArea: Double = 0
    var tf = 0
    var slotTexels: Double = 0
    for f in 0..<n {
      let a = Double(farea[f])
      allArea += a
      if texturedFlag[f] {
        tArea += a
        tf += 1
      }
      slotTexels += Double(slots[f].w) * Double(slots[f].h)
    }
    texturedFaces = tf
    coverage = allArea > 0 ? Float(tArea / allArea) : 0
    atlasFill = atlasSize > 0 ? Float(slotTexels / (Double(atlasSize) * Double(atlasSize))) : 0
  }

  /// 6) USD 텍스트
  public func buildUSDA(textureName: String) -> String {
    return Walk3DCore.buildUSDA(
      verts: verts, normals: normals, faces: faces, slots: slots,
      atlasSize: atlasSize, textureName: textureName
    )
  }

  /// 면 f 의 USD st 3개(모서리 A,B,C 순서). 진단·테스트용.
  public func faceUV(f: Int) -> [(Float, Float)] {
    let sl = slots[f]
    let s = Float(atlasSize)
    let x0 = Float(sl.x), y0 = Float(sl.y)
    let x1 = x0 + Float(sl.w), y1 = y0 + Float(sl.h)
    return [(x0 / s, 1 - y0 / s), (x1 / s, 1 - y0 / s), (x0 / s, 1 - y1 / s)]
  }
}
