import Foundation
import UIKit
import CoreGraphics
import ARKit
import simd

/**
 * WalkOnDevice3D — 걷기 스캔(LiDAR)을 폰 안에서 텍스처 3D(USDZ)로 만든다 (빌드 28 · 온디바이스 3D M3)
 *
 *  입력: laim-walk/<scanId>/ 의  mesh.json(LiDAR ARMeshAnchor) + path.json(프레임별 카메라 pose·intrinsics)
 *        + frames/frame_####.jpg
 *  처리(전부 Apple 시스템 프레임워크 — 추가 라이선스·외부 패키지 없음):
 *    1) mesh.json 의 anchor 들을 ARKit 월드 좌표로 합치고(삼각형이 많으면 꼭짓점 클러스터링으로 6.5만 개 이하로 줄임)
 *    2) 꼭짓점마다 보기 좋은 프레임(정면성·거리·시야 안·가림 검사 — 프레임별 저해상도 깊이 버퍼)을 골라 사진 색을 표본
 *    3) 삼각형마다 아틀라스(2048²)의 작은 칸을 주고 꼭짓점 색을 칠한다 — 입력 텍스처 1장(faceVarying st)
 *    4) USD(usda) + PNG 를 64바이트 정렬 ZIP(USDZ 규격)으로 묶어  lidar3d.usdz  로 저장
 *  출력: { ok, usdz(file://…), reason?, durationMs, frames, triangles, vertices, texture, coverage, bytes }
 *
 *  · 서버·네트워크 통신 0 — 과금 없음.
 *  · 시간 상한(maxSeconds, 기본 90초)·픽셀 수 상한으로 메모리(1GB 이하 목표)를 지킨다.
 *  · 실패는 크래시 없이 { ok:false, reason } 으로 돌려준다:
 *      bad_dir · no_mesh · mesh_parse_failed · no_frames · no_poses · path_parse_failed
 *      · timeout · texture_failed · usdz_failed
 */
enum WalkOnDevice3D {
  static let atlasSize = 2048
  static let cellSize = 8
  static let grid = 256            // atlasSize / cellSize
  static let maxFaces = 65536      // grid * grid — 삼각형 하나에 칸 하나
  static let depthW = 160
  static let depthH = 120
  static let sampleMaxSide: CGFloat = 256
  static let defaultSeconds: Double = 90

  static func supported() -> Bool {
    return ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh)
  }

  // MARK: - 진입점

  static func bake(dirPath: String, maxSeconds: Double?) -> [String: Any] {
    let started = Date()
    let budget = (maxSeconds ?? defaultSeconds) > 1 ? min(600, maxSeconds ?? defaultSeconds) : defaultSeconds
    let deadline = started.addingTimeInterval(budget)

    let trimmed = dirPath.hasPrefix("file://") ? (URL(string: dirPath)?.path ?? dirPath) : dirPath
    let dirURL = URL(fileURLWithPath: trimmed, isDirectory: true)
    let fm = FileManager.default
    var isDir: ObjCBool = false
    guard fm.fileExists(atPath: dirURL.path, isDirectory: &isDir), isDir.boolValue else {
      return fail("bad_dir", started)
    }

    // 1) 메시
    let meshURL = dirURL.appendingPathComponent("mesh.json")
    guard let meshData = try? Data(contentsOf: meshURL), !meshData.isEmpty else {
      return fail("no_mesh", started)
    }
    let mesh = parseMesh(meshData)
    if mesh.faces.isEmpty {
      return fail("mesh_parse_failed", started)
    }

    // 2) 카메라 경로
    var frames: [FramePose] = []
    let pathURL = dirURL.appendingPathComponent("path.json")
    if let pathData = try? Data(contentsOf: pathURL) {
      frames = parsePoses(pathData)
    }
    if frames.isEmpty {
      return fail("no_poses", started)
    }

    let framesDir = dirURL.appendingPathComponent("frames", isDirectory: true)
    let frameItemNames = (try? fm.contentsOfDirectory(atPath: framesDir.path)) ?? []
    if frameItemNames.isEmpty {
      return fail("no_frames", started)
    }

    // 3) 삼각형 수 줄이기 (6.5만 개 이하 → 아틀라스 칸 8px 유지)
    var vertices = mesh.vertices
    var faces = mesh.faces
    decimate(vertices: &vertices, faces: &faces, targetFaces: maxFaces)
    let triCount = faces.count / 3
    if triCount == 0 {
      return fail("mesh_parse_failed", started)
    }
    var normals = computeNormals(vertices: vertices, faces: faces)
    // 법선 방향(바깥/안쪽)은 메시 감기 순서에 따라 다르다 — 카메라 쪽을 바깥으로 보는 표가 많으면 뒤집는다
    if normalVote(vertices: vertices, faces: faces, frames: frames) < 0 {
      for i in 0..<normals.count { normals[i] = -normals[i] }
    }

    // 4) 프레임별 색 표본 + 가림 검사
    var bestScore = [Float](repeating: -1, count: vertices.count)
    var bestColor = [SIMD3<Float>](repeating: SIMD3<Float>(0.55, 0.55, 0.55), count: vertices.count)
    var colored = [Bool](repeating: false, count: vertices.count)
    var usedFrames = 0

    for pose in frames {
      if Date() > deadline {
        return fail("timeout", started)
      }
      let frameURL = framesDir.appendingPathComponent(String(format: "frame_%04d.jpg", pose.index))
      guard let small = loadDownsampled(frameURL) else { continue }
      // 아주 어두운 프레임은 건너뛴다 (평균 밝기 < 16/255)
      if small.meanLuma < 16 { continue }

      // 프레임별 꼭짓점 투영
      let n = vertices.count
      var pu = [Float](repeating: 0, count: n)
      var pv = [Float](repeating: 0, count: n)
      var pz = [Float](repeating: -1, count: n)
      let inv = pose.inverse()
      for i in 0..<n {
        let c = inv.apply(vertices[i])
        if c.z >= -0.05 {
          pz[i] = -1
          continue
        }
        let d = -c.z
        let xn = c.x / d
        let yn = c.y / d
        let px = pose.fx * xn + pose.cx
        let py = -pose.fy * yn + pose.cy
        let ux = px / pose.width
        let uy = py / pose.height
        // 저장 JPEG 은 세로(.right) — 가로 센서 좌표(ux, uy) → 세로 좌표(u = 1-uy, v = ux)
        pu[i] = 1 - uy
        pv[i] = ux
        pz[i] = d
      }

      // 저해상도 깊이 버퍼 (가림 검사)
      var depthBuf = [Float](repeating: Float.greatestFiniteMagnitude, count: depthW * depthH)
      buildDepthBuffer(faces: faces, pu: pu, pv: pv, pz: pz, depth: &depthBuf)

      usedFrames += 1
      let img = small
      for i in 0..<n {
        let d = pz[i]
        if d < 0.25 || d > 8.5 { continue }
        let u = pu[i]
        let v = pv[i]
        if u < 0.04 || u > 0.96 || v < 0.03 || v > 0.97 { continue }
        // 가림: 깊이 버퍼보다 뒤에 있으면 가려진 것
        let ix = min(depthW - 1, max(0, Int(u * Float(depthW))))
        let iy = min(depthH - 1, max(0, Int(v * Float(depthH))))
        let db = depthBuf[iy * depthW + ix]
        if d > db + max(0.10, 0.06 * d) { continue }

        let p = vertices[i]
        let nn = normals[i]
        let toCam = pose.position - p
        let len = simd_length(toCam)
        if len < 0.05 { continue }
        let dirV = toCam / len
        let facing = abs(simd_dot(nn, dirV))
        if facing < 0.08 { continue }
        let score = (facing * facing * facing) / (0.40 + d)
        if score > bestScore[i] {
          bestScore[i] = score
          bestColor[i] = img.sample(u: u, v: v)
          colored[i] = true
        }
      }
    }

    if usedFrames == 0 {
      return fail("no_frames", started)
    }

    // 색을 못 얻은 꼭짓점은 이웃 꼭짓점 색으로 채운다 (두 번)
    relaxColors(vertices: &bestColor, colored: &colored, faces: faces)
    relaxColors(vertices: &bestColor, colored: &colored, faces: faces)
    relaxColors(vertices: &bestColor, colored: &colored, faces: faces)

    var coloredCount = 0
    for c in colored where c { coloredCount += 1 }
    let coverage = Double(coloredCount) / Double(max(1, vertices.count))

    // 5) 아틀라스 텍스처 (삼각형 하나에 칸 하나)
    guard let pngData = buildAtlasPNG(vertices: vertices, colors: bestColor, faces: faces) else {
      return fail("texture_failed", started)
    }
    if Date() > deadline {
      return fail("timeout", started)
    }

    // 6) USDZ (usda + texture.png)
    let usda = buildUSDA(vertices: vertices, normals: normals, faces: faces)
    let outURL = dirURL.appendingPathComponent("lidar3d.usdz")
    let ok = writeUSDZ(
      to: outURL,
      usdaName: "scene.usda",
      usda: Data(usda.utf8),
      textureName: "texture.png",
      texture: pngData
    )
    if !ok {
      return fail("usdz_failed", started)
    }
    let bytes = ((try? fm.attributesOfItem(atPath: outURL.path))?[.size] as? NSNumber)?.intValue ?? 0

    let ms = Int(Date().timeIntervalSince(started) * 1000)
    return [
      "ok": true,
      "usdz": outURL.absoluteString,
      "durationMs": ms,
      "frames": usedFrames,
      "triangles": triCount,
      "vertices": vertices.count,
      "texture": atlasSize,
      "coverage": coverage,
      "bytes": bytes,
    ]
  }

  private static func fail(_ reason: String, _ started: Date) -> [String: Any] {
    return [
      "ok": false,
      "reason": reason,
      "durationMs": Int(Date().timeIntervalSince(started) * 1000),
    ]
  }

  // MARK: - 저해상도 프레임 이미지

  struct SmallImage {
    let w: Int
    let h: Int
    let pixels: [UInt8]   // RGBA8, 행 우선 (위→아래)
    let meanLuma: Float

    func sample(u: Float, v: Float) -> SIMD3<Float> {
      let fx = max(0, min(Float(w - 1), u * Float(w) - 0.5))
      let fy = max(0, min(Float(h - 1), v * Float(h) - 0.5))
      let x0 = Int(fx)
      let y0 = Int(fy)
      let x1 = min(w - 1, x0 + 1)
      let y1 = min(h - 1, y0 + 1)
      let tx = fx - Float(x0)
      let ty = fy - Float(y0)
      let i00 = (y0 * w + x0) * 4
      let i10 = (y0 * w + x1) * 4
      let i01 = (y1 * w + x0) * 4
      let i11 = (y1 * w + x1) * 4
      var c = SIMD3<Float>(0, 0, 0)
      for ch in 0..<3 {
        let a = Float(pixels[i00 + ch]) * (1 - tx) + Float(pixels[i10 + ch]) * tx
        let b = Float(pixels[i01 + ch]) * (1 - tx) + Float(pixels[i11 + ch]) * tx
        c[ch] = (a * (1 - ty) + b * ty) / 255
      }
      return c
    }
  }

  private static func loadDownsampled(_ url: URL) -> SmallImage? {
    guard let src = UIImage(contentsOfFile: url.path), let cg = src.cgImage else { return nil }
    let sw = CGFloat(cg.width)
    let sh = CGFloat(cg.height)
    if sw < 8 || sh < 8 { return nil }
    let scale = min(1, sampleMaxSide / max(sw, sh))
    let w = max(8, Int((sw * scale).rounded()))
    let h = max(8, Int((sh * scale).rounded()))
    let bytesPerRow = w * 4
    var buf = [UInt8](repeating: 0, count: bytesPerRow * h)
    let cs = CGColorSpaceCreateDeviceRGB()
    let info = CGImageAlphaInfo.premultipliedLast.rawValue
    let ok: Bool = buf.withUnsafeMutableBytes { raw -> Bool in
      guard let ctx = CGContext(
        data: raw.baseAddress,
        width: w,
        height: h,
        bitsPerComponent: 8,
        bytesPerRow: bytesPerRow,
        space: cs,
        bitmapInfo: info
      ) else { return false }
      ctx.interpolationQuality = .medium
      ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
      return true
    }
    if !ok { return nil }
    // 평균 밝기
    var sum: Int = 0
    let step = max(1, (w * h) / 4096)
    var count = 0
    var i = 0
    while i < w * h {
      let o = i * 4
      sum += Int(buf[o]) + Int(buf[o + 1]) + Int(buf[o + 2])
      count += 3
      i += step
    }
    let luma = count > 0 ? Float(sum) / Float(count) : 0
    return SmallImage(w: w, h: h, pixels: buf, meanLuma: luma)
  }

  // MARK: - mesh.json / path.json 파서 (숫자 배열만 읽는 가벼운 스캐너)

  struct MeshData {
    var vertices: [SIMD3<Float>]
    var faces: [Int32]
  }

  private struct Scan {
    let b: [UInt8]
    init(_ data: Data) { b = [UInt8](data) }

    func find(_ token: String, from: Int, end: Int) -> Int {
      let t = Array(token.utf8)
      let n = t.count
      if n == 0 || end - from < n { return -1 }
      var i = from
      let limit = end - n
      while i <= limit {
        var k = 0
        while k < n && b[i + k] == t[k] { k += 1 }
        if k == n { return i }
        i += 1
      }
      return -1
    }

    func skipWs(_ i: inout Int, _ end: Int) {
      while i < end {
        let c = b[i]
        if c == 32 || c == 9 || c == 10 || c == 13 { i += 1 } else { break }
      }
    }

    /// '[' 위치에서 시작해 ']' 까지의 Double 배열
    func numbers(fromOpenBracket start: Int, end: Int) -> [Double] {
      var out: [Double] = []
      var i = start + 1
      let e = end
      while i < e {
        let c = b[i]
        if c == 93 { break } // ]
        if c == 44 || c == 32 || c == 10 || c == 13 || c == 9 {
          i += 1
          continue
        }
        var sign: Double = 1
        if c == 45 { sign = -1; i += 1 }
        var val: Double = 0
        var frac: Double = 0
        var fracDiv: Double = 1
        var inFrac = false
        while i < e {
          let d = b[i]
          if d >= 48 && d <= 57 {
            if inFrac {
              fracDiv *= 10
              frac = frac * 10 + Double(d - 48)
            } else {
              val = val * 10 + Double(d - 48)
            }
            i += 1
          } else if d == 46 {
            inFrac = true
            i += 1
          } else if d == 101 || d == 69 { // e / E
            // 지수 표기는 드물다 — 지수 부분을 건너뛰고 근사치로 읽는다
            i += 1
            var eSign: Double = 1
            if i < e && (b[i] == 45 || b[i] == 43) {
              if b[i] == 45 { eSign = -1 }
              i += 1
            }
            var exp: Double = 0
            while i < e && b[i] >= 48 && b[i] <= 57 {
              exp = exp * 10 + Double(b[i] - 48)
              i += 1
            }
            let v = (val + frac / fracDiv) * pow(10.0, eSign * exp)
            out.append(sign * v)
            val = -99999999 // 이미 추가함 표시
            break
          } else {
            break
          }
        }
        if val > -99999999 {
          out.append(sign * (val + frac / fracDiv))
        }
        skipWs(&i, e)
        if i < e && b[i] == 44 { i += 1 }
      }
      return out
    }

    /// '{' 위치에서 짝이 맞는 '}' 위치 (바깥 포함)
    func objectEnd(fromOpenBrace start: Int, end: Int) -> Int {
      var depth = 0
      var i = start
      while i < end {
        let c = b[i]
        if c == 123 { depth += 1 }
        else if c == 125 {
          depth -= 1
          if depth == 0 { return i }
        }
        i += 1
      }
      return end - 1
    }

    /// 스칼라 숫자 값 (문자열·배열 아님) — 예: \"i\": 12, \"imageWidth\": 1920
    func scalarNumber(afterKey key: String, from: Int, end: Int) -> Double? {
      let pos = find("\"\(key)\"", from: from, end: end)
      if pos < 0 { return nil }
      var i = pos + key.utf8.count + 2
      skipWs(&i, end)
      if i < end && b[i] == 58 { i += 1 }
      skipWs(&i, end)
      var j = i
      while j < end {
        let d = b[j]
        let isNum = (d >= 48 && d <= 57) || d == 45 || d == 46 || d == 101 || d == 69 || d == 43
        if isNum { j += 1 } else { break }
      }
      if j <= i { return nil }
      return Double(String(decoding: b[i..<j], as: UTF8.self))
    }

    func intArray(afterKey key: String, from: Int, end: Int) -> [Int32]? {
      let pos = find("\"\(key)\"", from: from, end: end)
      if pos < 0 { return nil }
      var i = pos + key.utf8.count + 2
      skipWs(&i, end)
      if i < end && b[i] == 58 { i += 1 }
      skipWs(&i, end)
      if i >= end || b[i] != 91 { return nil }
      let arr = numbers(fromOpenBracket: i, end: end)
      return arr.map { Int32($0) }
    }

    func doubleArray(afterKey key: String, from: Int, end: Int) -> [Double]? {
      let pos = find("\"\(key)\"", from: from, end: end)
      if pos < 0 { return nil }
      var i = pos + key.utf8.count + 2
      skipWs(&i, end)
      if i < end && b[i] == 58 { i += 1 }
      skipWs(&i, end)
      if i >= end || b[i] != 91 { return nil }
      return numbers(fromOpenBracket: i, end: end)
    }
  }

  private static func parseMesh(_ data: Data) -> MeshData {
    let sc = Scan(data)
    let total = sc.b.count
    let anchorsPos = sc.find("\"anchors\"", from: 0, end: total)
    if anchorsPos < 0 {
      return MeshData(vertices: [], faces: [])
    }
    var i = anchorsPos + 9
    sc.skipWs(&i, total)
    if i < total && sc.b[i] == 58 { i += 1 }
    sc.skipWs(&i, total)
    if i >= total || sc.b[i] != 91 {
      return MeshData(vertices: [], faces: [])
    }
    i += 1

    var verts: [SIMD3<Float>] = []
    var faces: [Int32] = []
    while i < total {
      sc.skipWs(&i, total)
      if i >= total { break }
      if sc.b[i] == 93 { break } // anchors 끝
      if sc.b[i] != 123 {
        i += 1
        continue
      }
      let objEnd = sc.objectEnd(fromOpenBrace: i, end: total)
      // 꼭짓점
      let vArr = sc.doubleArray(afterKey: "vertices", from: i, end: objEnd) ?? []
      let fArr = sc.intArray(afterKey: "faces", from: i, end: objEnd) ?? []
      let tArr = sc.doubleArray(afterKey: "transform", from: i, end: objEnd) ?? []
      let vCount = vArr.count / 3
      if vCount > 0 && fArr.count >= 3 {
        let base = verts.count
        let m: simd_float4x4
        if tArr.count == 16 {
          m = simd_float4x4(columns: (
            SIMD4<Float>(Float(tArr[0]), Float(tArr[1]), Float(tArr[2]), Float(tArr[3])),
            SIMD4<Float>(Float(tArr[4]), Float(tArr[5]), Float(tArr[6]), Float(tArr[7])),
            SIMD4<Float>(Float(tArr[8]), Float(tArr[9]), Float(tArr[10]), Float(tArr[11])),
            SIMD4<Float>(Float(tArr[12]), Float(tArr[13]), Float(tArr[14]), Float(tArr[15]))
          ))
        } else {
          m = matrix_identity_float4x4
        }
        verts.reserveCapacity(base + vCount)
        for k in 0..<vCount {
          let p = SIMD4<Float>(Float(vArr[k * 3]), Float(vArr[k * 3 + 1]), Float(vArr[k * 3 + 2]), 1)
          let w = m * p
          verts.append(SIMD3<Float>(w.x, w.y, w.z))
        }
        let ftri = fArr.count - (fArr.count % 3)
        faces.reserveCapacity(faces.count + ftri)
        var k = 0
        while k < ftri {
          let a = Int(fArr[k])
          let b = Int(fArr[k + 1])
          let c = Int(fArr[k + 2])
          if a >= 0 && b >= 0 && c >= 0 && a < vCount && b < vCount && c < vCount {
            faces.append(Int32(base + a))
            faces.append(Int32(base + b))
            faces.append(Int32(base + c))
          }
          k += 3
        }
      }
      i = objEnd + 1
    }
    return MeshData(vertices: verts, faces: faces)
  }

  struct FramePose {
    let index: Int
    let fx: Float
    let fy: Float
    let cx: Float
    let cy: Float
    let width: Float
    let height: Float
    // 카메라 → 월드 (열 우선: col0..col3)
    let c0: SIMD3<Float>
    let c1: SIMD3<Float>
    let c2: SIMD3<Float>
    let position: SIMD3<Float>

    /// 월드 → 카메라. ARKit 카메라는 −Z 를 본다. c.z 가 음수면 앞.
    func inverse() -> Inverse {
      return Inverse(c0: c0, c1: c1, c2: c2, position: position)
    }

    struct Inverse {
      let c0: SIMD3<Float>
      let c1: SIMD3<Float>
      let c2: SIMD3<Float>
      let position: SIMD3<Float>
      func apply(_ p: SIMD3<Float>) -> SIMD3<Float> {
        let rel = p - position
        return SIMD3<Float>(simd_dot(c0, rel), simd_dot(c1, rel), simd_dot(c2, rel))
      }
    }
  }

  private static func parsePoses(_ data: Data) -> [FramePose] {
    let sc = Scan(data)
    let total = sc.b.count
    let posesPos = sc.find("\"poses\"", from: 0, end: total)
    if posesPos < 0 { return [] }
    var i = posesPos + 7
    sc.skipWs(&i, total)
    if i < total && sc.b[i] == 58 { i += 1 }
    sc.skipWs(&i, total)
    if i >= total || sc.b[i] != 91 { return [] }
    i += 1

    var out: [FramePose] = []
    while i < total {
      sc.skipWs(&i, total)
      if i >= total { break }
      if sc.b[i] == 93 { break }
      if sc.b[i] != 123 {
        i += 1
        continue
      }
      let objEnd = sc.objectEnd(fromOpenBrace: i, end: total)
      // 카메라 단독 프레임(초광각·줌)은 pose·intrinsics 가 없다 — 건너뛴다
      let mArr = sc.doubleArray(afterKey: "m", from: i, end: objEnd) ?? []
      let kArr = sc.doubleArray(afterKey: "intrinsics", from: i, end: objEnd) ?? []
      if mArr.count == 16 && kArr.count == 9 {
        let w = sc.scalarNumber(afterKey: "imageWidth", from: i, end: objEnd) ?? 0
        let h = sc.scalarNumber(afterKey: "imageHeight", from: i, end: objEnd) ?? 0
        let idx = Int(sc.scalarNumber(afterKey: "i", from: i, end: objEnd) ?? Double(out.count + 1))
        if w > 0 && h > 0 {
          let c0 = SIMD3<Float>(Float(mArr[0]), Float(mArr[1]), Float(mArr[2]))
          let c1 = SIMD3<Float>(Float(mArr[4]), Float(mArr[5]), Float(mArr[6]))
          let c2 = SIMD3<Float>(Float(mArr[8]), Float(mArr[9]), Float(mArr[10]))
          let pos = SIMD3<Float>(Float(mArr[12]), Float(mArr[13]), Float(mArr[14]))
          let pose = FramePose(
            index: idx,
            fx: Float(kArr[0]),
            fy: Float(kArr[4]),
            cx: Float(kArr[6]),
            cy: Float(kArr[7]),
            width: Float(w),
            height: Float(h),
            c0: c0,
            c1: c1,
            c2: c2,
            position: pos
          )
          out.append(pose)
        }
      }
      i = objEnd + 1
    }
    return out
  }

  // MARK: - 메시 정리

  /// 꼭짓점 클러스터링으로 삼각형 수를 targetFaces 이하로 줄인다 (LiDAR 격자 간격이면 원래 모양을 거의 유지)
  private static func decimate(vertices: inout [SIMD3<Float>], faces: inout [Int32], targetFaces: Int) {
    if faces.count / 3 <= targetFaces { return }
    var cell: Float = 0.02
    var tries = 0
    while faces.count / 3 > targetFaces && tries < 12 {
      let res = cluster(vertices: vertices, faces: faces, cell: cell)
      vertices = res.0
      faces = res.1
      cell *= 1.6
      tries += 1
    }
    if faces.count / 3 <= targetFaces { return }
    // 그래도 많으면 면적이 큰 삼각형부터 targetFaces 개만 남긴다
    let triCount = faces.count / 3
    var areas = [Float](repeating: 0, count: triCount)
    for t in 0..<triCount {
      let a = vertices[Int(faces[t * 3])]
      let b = vertices[Int(faces[t * 3 + 1])]
      let c = vertices[Int(faces[t * 3 + 2])]
      areas[t] = simd_length(simd_cross(b - a, c - a))
    }
    let order = (0..<triCount).sorted { areas[$0] > areas[$1] }
    var kept: [Int32] = []
    kept.reserveCapacity(targetFaces * 3)
    for k in 0..<min(targetFaces, triCount) {
      let t = order[k]
      kept.append(faces[t * 3])
      kept.append(faces[t * 3 + 1])
      kept.append(faces[t * 3 + 2])
    }
    faces = kept
  }

  private struct GridKey: Hashable {
    let x: Int32
    let y: Int32
    let z: Int32
  }

  private static func cluster(vertices: [SIMD3<Float>], faces: [Int32], cell: Float) -> ([SIMD3<Float>], [Int32]) {
    let inv = 1.0 / max(cell, 0.001)
    var map: [GridKey: Int32] = [:]
    map.reserveCapacity(vertices.count)
    var newVerts: [SIMD3<Float>] = []
    var remap = [Int32](repeating: 0, count: vertices.count)
    var counts = [Int32]()
    for i in 0..<vertices.count {
      let p = vertices[i]
      let key = GridKey(
        x: Int32((p.x * inv).rounded()),
        y: Int32((p.y * inv).rounded()),
        z: Int32((p.z * inv).rounded())
      )
      if let existing = map[key] {
        remap[i] = existing
        newVerts[Int(existing)] += p
        counts[Int(existing)] += 1
      } else {
        let idx = Int32(newVerts.count)
        map[key] = idx
        remap[i] = idx
        newVerts.append(p)
        counts.append(1)
      }
    }
    for i in 0..<newVerts.count {
      let c = max(1, counts[i])
      newVerts[i] = newVerts[i] / Float(c)
    }
    var newFaces: [Int32] = []
    newFaces.reserveCapacity(faces.count)
    var t = 0
    let n = faces.count - (faces.count % 3)
    while t < n {
      let a = remap[Int(faces[t])]
      let b = remap[Int(faces[t + 1])]
      let c = remap[Int(faces[t + 2])]
      if a != b && b != c && a != c {
        newFaces.append(a)
        newFaces.append(b)
        newFaces.append(c)
      }
      t += 3
    }
    return (newVerts, newFaces)
  }

  private static func computeNormals(vertices: [SIMD3<Float>], faces: [Int32]) -> [SIMD3<Float>] {
    var normals = [SIMD3<Float>](repeating: SIMD3<Float>(0, 1, 0), count: vertices.count)
    var t = 0
    let n = faces.count - (faces.count % 3)
    while t < n {
      let ia = Int(faces[t])
      let ib = Int(faces[t + 1])
      let ic = Int(faces[t + 2])
      let fn = simd_cross(vertices[ib] - vertices[ia], vertices[ic] - vertices[ia])
      normals[ia] += fn
      normals[ib] += fn
      normals[ic] += fn
      t += 3
    }
    for i in 0..<normals.count {
      let l = simd_length(normals[i])
      if l > 1e-9 {
        normals[i] = normals[i] / l
      } else {
        normals[i] = SIMD3<Float>(0, 1, 0)
      }
    }
    return normals
  }

  /// 메시 법선이 카메라 쪽(안쪽 스캔에서는 방 안쪽이 보이는 쪽)을 향하는지 표를 센다
  private static func normalVote(vertices: [SIMD3<Float>], faces: [Int32], frames: [FramePose]) -> Int {
    let triCount = faces.count / 3
    if triCount == 0 || frames.isEmpty { return 1 }
    // 프레임이 많으면 고르게 솎아 최대 24개만 쓴다
    let step = max(1, frames.count / 24)
    var sample: [SIMD3<Float>] = []
    var k = 0
    while k < frames.count {
      sample.append(frames[k].position)
      k += step
    }
    let triStep = max(1, triCount / 4000)
    var vote = 0
    var t = 0
    while t < triCount {
      let a = vertices[Int(faces[t * 3])]
      let b = vertices[Int(faces[t * 3 + 1])]
      let c = vertices[Int(faces[t * 3 + 2])]
      let fn = simd_cross(b - a, c - a)
      if simd_length(fn) > 1e-9 {
        let centroid = (a + b + c) / 3
        var best = SIMD3<Float>(0, 0, 0)
        var bestD = Float.greatestFiniteMagnitude
        for p in sample {
          let d = simd_distance_squared(p, centroid)
          if d < bestD {
            bestD = d
            best = p
          }
        }
        if simd_dot(fn, best - centroid) > 0 { vote += 1 } else { vote -= 1 }
      }
      t += triStep
    }
    return vote
  }

  private static func relaxColors(vertices: inout [SIMD3<Float>], colored: inout [Bool], faces: [Int32]) {
    let n = vertices.count
    if n == 0 { return }
    var sum = [SIMD3<Float>](repeating: SIMD3<Float>(0, 0, 0), count: n)
    var cnt = [Int32](repeating: 0, count: n)
    var t = 0
    let fn = faces.count - (faces.count % 3)
    while t < fn {
      let a = Int(faces[t])
      let b = Int(faces[t + 1])
      let c = Int(faces[t + 2])
      for (i, j) in [(a, b), (a, c), (b, a), (b, c), (c, a), (c, b)] {
        if !colored[i] && colored[j] {
          sum[i] += vertices[j]
          cnt[i] += 1
        }
      }
      t += 3
    }
    for i in 0..<n where !colored[i] && cnt[i] > 0 {
      vertices[i] = sum[i] / Float(cnt[i])
      colored[i] = true
    }
  }

  // MARK: - 가림 검사용 깊이 버퍼

  private static func buildDepthBuffer(faces: [Int32], pu: [Float], pv: [Float], pz: [Float], depth: inout [Float]) {
    let dw = Float(depthW)
    let dh = Float(depthH)
    var t = 0
    let n = faces.count - (faces.count % 3)
    while t < n {
      let ia = Int(faces[t])
      let ib = Int(faces[t + 1])
      let ic = Int(faces[t + 2])
      let za = pz[ia]
      let zb = pz[ib]
      let zc = pz[ic]
      if za > 0 && zb > 0 && zc > 0 {
        let x0 = pu[ia] * dw
        let y0 = pv[ia] * dh
        let x1 = pu[ib] * dw
        let y1 = pv[ib] * dh
        let x2 = pu[ic] * dw
        let y2 = pv[ic] * dh
        let minX = max(0, Int(min(x0, min(x1, x2)) - 0.5))
        let maxX = min(depthW - 1, Int(max(x0, max(x1, x2)) + 0.5))
        let minY = max(0, Int(min(y0, min(y1, y2)) - 0.5))
        let maxY = min(depthH - 1, Int(max(y0, max(y1, y2)) + 0.5))
        if minX <= maxX && minY <= maxY {
          var denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
          if abs(denom) > 1e-6 {
            var flip: Float = 1
            if denom < 0 { flip = -1 }
            denom = abs(denom)
            var py = minY
            while py <= maxY {
              var px = minX
              let cx = Float(px) + 0.5
              let cy = Float(py) + 0.5
              while px <= maxX {
                let w0 = ((y1 - y2) * (cx - x2) + (x2 - x1) * (cy - y2)) * flip
                let w1 = ((y2 - y0) * (cx - x2) + (x0 - x2) * (cy - y2)) * flip
                let w2 = denom - w0 - w1
                if w0 >= -0.05 * denom && w1 >= -0.05 * denom && w2 >= -0.05 * denom {
                  let inv = 1.0 / denom
                  let z = (w0 * za + w1 * zb + w2 * zc) * inv
                  let idx = py * depthW + px
                  if z < depth[idx] { depth[idx] = z }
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

  // MARK: - 아틀라스 텍스처

  private static func buildAtlasPNG(vertices: [SIMD3<Float>], colors: [SIMD3<Float>], faces: [Int32]) -> Data? {
    let size = atlasSize
    var rgba = [UInt8](repeating: 0, count: size * size * 4)
    // 배경은 중간 회색 (빈 칸이 보여도 튀지 않게)
    for i in 0..<(size * size) {
      let o = i * 4
      rgba[o] = 128
      rgba[o + 1] = 128
      rgba[o + 2] = 128
      rgba[o + 3] = 255
    }
    let triCount = min(faces.count / 3, grid * grid)
    let cs = cellSize
    let inset: Float = 1.0
    let bx = Float(cs) - inset
    let invB = 1.0 / (bx - inset)
    for t in 0..<triCount {
      let ia = Int(faces[t * 3])
      let ib = Int(faces[t * 3 + 1])
      let ic = Int(faces[t * 3 + 2])
      let ca = colors[ia]
      let cb = colors[ib]
      let cc = colors[ic]
      let ox = (t % grid) * cs
      let oy = (t / grid) * cs
      var py = 0
      while py < cs {
        var px = 0
        let qy = Float(py) + 0.5
        while px < cs {
          let qx = Float(px) + 0.5
          // 삼각형 A(inset,inset) B(bx,inset) C(inset,bx) 기준 무게중심
          var b1 = (qx - inset) * invB
          var b2 = (qy - inset) * invB
          if b1 < 0 { b1 = 0 }
          if b2 < 0 { b2 = 0 }
          if b1 + b2 > 1 {
            let s = b1 + b2
            b1 /= s
            b2 /= s
          }
          let b0 = 1 - b1 - b2
          let col = ca * b0 + cb * b1 + cc * b2
          let o = ((oy + py) * size + (ox + px)) * 4
          rgba[o] = UInt8(max(0, min(255, col.x * 255)))
          rgba[o + 1] = UInt8(max(0, min(255, col.y * 255)))
          rgba[o + 2] = UInt8(max(0, min(255, col.z * 255)))
          rgba[o + 3] = 255
          px += 1
        }
        py += 1
      }
    }
    let cs2 = CGColorSpaceCreateDeviceRGB()
    let info = CGImageAlphaInfo.premultipliedLast.rawValue
    var image: UIImage?
    rgba.withUnsafeMutableBytes { raw in
      guard let ctx = CGContext(
        data: raw.baseAddress,
        width: size,
        height: size,
        bitsPerComponent: 8,
        bytesPerRow: size * 4,
        space: cs2,
        bitmapInfo: info
      ), let cg = ctx.makeImage() else { return }
      image = UIImage(cgImage: cg)
    }
    return image?.pngData()
  }

  private static func fx4(_ v: Float) -> String {
    return String(format: "%.4f", v)
  }

  // MARK: - USD 텍스트

  private static func buildUSDA(vertices: [SIMD3<Float>], normals: [SIMD3<Float>], faces: [Int32]) -> String {
    let triCount = min(faces.count / 3, grid * grid)
    let cs = cellSize
    let size = Float(atlasSize)
    let inset: Float = 1.0
    let bx = Float(cs) - inset

    var s = ""
    s.reserveCapacity(triCount * 120)
    s += "#usda 1.0\n(\n    defaultPrim = \"Root\"\n    metersPerUnit = 1\n    upAxis = \"Y\"\n)\n\n"
    s += "def Xform \"Root\"\n{\n    def Mesh \"mesh\"\n    {\n"

    // faceVertexCounts
    s += "        int[] faceVertexCounts = ["
    for i in 0..<triCount {
      if i > 0 { s += ", " }
      s += "3"
    }
    s += "]\n"

    // faceVertexIndices
    s += "        int[] faceVertexIndices = ["
    for i in 0..<(triCount * 3) {
      if i > 0 { s += ", " }
      s += String(Int(faces[i]))
    }
    s += "]\n"

    // points
    s += "        point3f[] points = ["
    for i in 0..<vertices.count {
      if i > 0 { s += ", " }
      let p = vertices[i]
      s += "(" + fx4(p.x) + ", " + fx4(p.y) + ", " + fx4(p.z) + ")"
    }
    s += "]\n"

    // normals (vertex)
    s += "        normal3f[] normals = ["
    for i in 0..<normals.count {
      if i > 0 { s += ", " }
      let n = normals[i]
      s += "(" + fx4(n.x) + ", " + fx4(n.y) + ", " + fx4(n.z) + ")"
    }
    s += "] (\n            interpolation = \"vertex\"\n        )\n"

    // st (faceVarying — 삼각형 칸마다 A·B·C 모서리)
    s += "        texCoord2f[] primvars:st = ["
    for t in 0..<triCount {
      let ox = Float((t % grid) * cs)
      let oy = Float((t / grid) * cs)
      let au = (ox + inset) / size
      let av = 1 - (oy + inset) / size
      let bu = (ox + bx) / size
      let bv = 1 - (oy + inset) / size
      let cu = (ox + inset) / size
      let cv = 1 - (oy + bx) / size
      if t > 0 { s += ", " }
      s += "(" + fx4(au) + ", " + fx4(av) + "), (" + fx4(bu) + ", " + fx4(bv) + "), (" + fx4(cu) + ", " + fx4(cv) + ")"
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
    s += "                asset inputs:file = @texture.png@\n"
    s += "                float2 inputs:st.connect = </Root/mesh/mat/StReader.outputs:result>\n"
    s += "                float3 inputs:fallback = (0.55, 0.55, 0.55)\n"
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

  // MARK: - USDZ (64바이트 정렬 ZIP · 무압축 저장)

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

  private static func crc32(_ data: Data) -> UInt32 {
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

  private static func writeUSDZ(
    to url: URL,
    usdaName: String,
    usda: Data,
    textureName: String,
    texture: Data
  ) -> Bool {
    let entries: [(String, Data)] = [(usdaName, usda), (textureName, texture)]
    var out = Data()
    var central = Data()
    var offsets: [UInt32] = []
    var namesData: [Data] = []

    // ZIP 시각 (1980-01-01 이어도 되지만 현재 시각의 DOS 형식으로)
    let now = Date()
    let cal = Calendar(identifier: .gregorian)
    let comps = cal.dateComponents([.year, .month, .day, .hour, .minute, .second], from: now)
    let year = max(1980, comps.year ?? 2026)
    let dosTime: UInt16 = UInt16(((comps.hour ?? 0) << 11) | ((comps.minute ?? 0) << 5) | ((comps.second ?? 0) / 2))
    let dosDate: UInt16 = UInt16(((year - 1980) << 9) | ((comps.month ?? 1) << 5) | (comps.day ?? 1))

    for (name, data) in entries {
      let nameBytes = Data(name.utf8)
      let crc = crc32(data)
      let size = UInt32(data.count)
      let localOffset = UInt32(out.count)
      offsets.append(localOffset)
      namesData.append(nameBytes)

      // 로컬 헤더: data 의 시작이 64바이트 경계가 되도록 extra 를 0 으로 채운다
      let headerFixed = 30 + nameBytes.count
      let rem = (Int(localOffset) + headerFixed) % 64
      let extraLen = rem == 0 ? 0 : (64 - rem)
      appendU32(&out, 0x04034b50)
      appendU16(&out, 20)            // version needed
      appendU16(&out, 0)             // flags
      appendU16(&out, 0)             // method = stored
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
      let data = entries[i].1
      let crc = crc32(data)
      let size = UInt32(data.count)
      appendU32(&central, 0x02014b50)
      appendU16(&central, 20)        // version made by
      appendU16(&central, 20)        // version needed
      appendU16(&central, 0)         // flags
      appendU16(&central, 0)         // method
      appendU16(&central, dosTime)
      appendU16(&central, dosDate)
      appendU32(&central, crc)
      appendU32(&central, size)
      appendU32(&central, size)
      appendU16(&central, UInt16(nameBytes.count))
      appendU16(&central, 0)         // extra len
      appendU16(&central, 0)         // comment len
      appendU16(&central, 0)         // disk start
      appendU16(&central, 0)         // internal attrs
      appendU32(&central, 0)         // external attrs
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

    do {
      try out.write(to: url, options: .atomic)
      return true
    } catch {
      return false
    }
  }
}
