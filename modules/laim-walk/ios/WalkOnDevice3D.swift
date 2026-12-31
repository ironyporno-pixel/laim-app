import Foundation
import UIKit
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers
import ARKit
import simd

/**
 * WalkOnDevice3D — 걷기 스캔(LiDAR)을 폰 안에서 텍스처 3D(USDZ)로 만든다
 *   빌드 28: 꼭짓점 색 보간(삼각형당 8×8 칸) 1차 뼈대
 *   빌드 29: **면별 사진 UV 재작성** — 삼각형마다 가장 잘 보이는 프레임의 원본 해상도 JPEG 에서
 *           면 단위 사진 패치를 아틀라스(2048/4096²)에 직접 복사한다(색 보간 없음).
 *
 *  입력: laim-walk/<scanId>/ 의  mesh.json(LiDAR ARMeshAnchor — ARKit 월드 좌표)
 *        + path.json(프레임별 카메라 pose `m`·`intrinsics`·`imageWidth/Height`)
 *        + frames/frame_####.jpg (writeJPEG 가 세로 픽셀로 저장한 원본 JPEG)
 *  처리 (전부 Apple 시스템 프레임워크 — 추가 라이선스·외부 패키지 없음):
 *    1) 앵커들을 ARKit 월드로 합친다(층이 달라도 같은 월드 좌표라 그대로 이어진다) · 과다 삼각형만 클러스터 감축
 *    2) 프레임마다 240×320 깊이 버퍼(1/깊이)를 래스터 → 면마다 정면성·가림(7점)·해상도·거리 점수로 최고 프레임 선택
 *    3) 면적 비례 아틀라스 배분(텍셀/m 밀도 D 를 예산에 맞춰 이분 탐색, 원본보다 확대는 안 함) + 선반 패킹
 *    4) 프레임을 한 장씩 원본 해상도로 디코드 → 면 패치를 어파인 재샘플(축소 시 초표본)로 아틀라스에 직접 복사
 *    5) 못 본 면은 메시 이웃 색(면적 가중 BFS)으로 채움 — 중성 회색 대신 주변 색 존중
 *    6) USD(usda) + texture.jpg 를 64바이트 정렬 ZIP(USDZ 규격)으로 묶어 lidar3d.usdz 로 저장
 *  출력: { ok, usdz(file://…), durationMs, frames, triangles, vertices, texture, coverage, bytes,
 *          texturedFaces, atlasFill, sizeM:[x,y,z], startPose:[px,py,pz, fx,fy,fz] }
 *
 *  · 서버·네트워크 통신 0 — 과금 없음. GPU(SaladCloud) 업로드 없음.
 *  · 시간 상한(maxSeconds, 기본 90초) 안에서만 동작(초과 시 timeout) · 프레임은 한 장씩만 디코드.
 *  · 실패는 크래시 없이 { ok:false, reason } 으로 돌려준다:
 *      bad_dir · no_mesh · mesh_parse_failed · no_frames · no_poses · path_parse_failed
 *      · timeout · texture_failed · usdz_failed
 *
 *  순수 계산부(투영·회전 매핑·깊이 버퍼·점수·배분/패킹·패치 래스터·USD/USDZ)는
 *  WalkOnDevice3DCore.swift 에 있고, 호스트 Swift 테스트(tests/native/walk3d)로 수치 검증한다.
 */
enum WalkOnDevice3D {
  /// 삼각형이 이보다 많으면 꼭짓점 클러스터링으로 줄인다 (다층 건물도 들어오게 넉넉히 — 빌드 28의 6.5만 제한 해제)
  static let maxFaces = 300000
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

    // 2) 카메라 경로 (pose + intrinsics)
    var poses: [PoseEntry] = []
    let pathURL = dirURL.appendingPathComponent("path.json")
    if let pathData = try? Data(contentsOf: pathURL) {
      poses = parsePoses(pathData)
    }
    if poses.isEmpty {
      return fail("no_poses", started)
    }
    // 빌드 31: 스캔을 시작한 자리(첫 카메라 프레임)의 자세 — 1인칭 로드뷰 시작점.
    //  path.json 의 첫 pose(위치 + 카메라→월드 회전 셋째 열 c2)에서 보는 방향(−c2)을 뽑아
    //  [px, py, pz, fx, fy, fz] 로 돌려준다. USDZ 안 기하·질감은 건드리지 않는다.
    let startPose = Walk3DWalkCore.startPoseArray(position: poses[0].position, c2: poses[0].c2)

    let framesDir = dirURL.appendingPathComponent("frames", isDirectory: true)
    let frameItemNames = (try? fm.contentsOfDirectory(atPath: framesDir.path)) ?? []
    if frameItemNames.isEmpty {
      return fail("no_frames", started)
    }

    // 3) 삼각형 수 줄이기 (과다할 때만) + 법선
    var vertices = mesh.vertices
    var faces = mesh.faces
    if faces.count / 3 > maxFaces {
      decimate(vertices: &vertices, faces: &faces, targetFaces: maxFaces)
    }
    let triCount = faces.count / 3
    if triCount == 0 {
      return fail("mesh_parse_failed", started)
    }
    var normals = computeNormals(vertices: vertices, faces: faces)

    // 4) 저장 JPEG 헤더(크기·배치)와 밝기 읽기 → 카메라 목록
    //    (전체 디코드는 나중에 프레임별로 한 장씩 — 여기서는 헤더 + 48px 썸네일만)
    var cameras: [Walk3DCamera] = []
    for pose in poses {
      if Date() > deadline { return fail("timeout", started) }
      let frameURL = framesDir.appendingPathComponent(String(format: "frame_%04d.jpg", pose.index))
      guard let info = readFrameInfo(frameURL) else { continue }
      guard let luma = frameLuma(frameURL) else { continue }
      if luma < 10 { continue }   // 아주 어두운 프레임은 버린다
      let lumaWeight: Float = max(0.15, min(1.0, (luma - 10) / 45))
      let cam = Walk3DCamera(
        index: pose.index,
        rawW: pose.rawW,
        rawH: pose.rawH,
        fx: pose.fx,
        fy: pose.fy,
        cx: pose.cx,
        cy: pose.cy,
        c0: pose.c0,
        c1: pose.c1,
        c2: pose.c2,
        position: pose.position,
        imgW: info.width,
        imgH: info.height,
        layout: info.layout,
        luma: lumaWeight
      )
      cameras.append(cam)
    }
    if cameras.isEmpty {
      return fail("no_frames", started)
    }

    // 5) 법선 방향(바깥) — 메시 권선이 카메라 쪽을 보는지 투표
    let orientation = Walk3DCore.orientationVote(verts: vertices, faces: faces, cameras: cameras)
    if orientation < 0 {
      for i in 0..<normals.count { normals[i] = -normals[i] }
    }

    // 6) 베이커: 기하 → 프레임별 점수/최고 프레임
    var params = Walk3DParams()
    params.atlasSize = triCount >= 4000 ? 4096 : 2048
    let baker = Walk3DBaker(verts: vertices, faces: faces, normals: normals, cameras: cameras, params: params)
    baker.prepareGeometry(orientation: orientation)
    for ci in 0..<cameras.count {
      if Date() > deadline { return fail("timeout", started) }
      baker.scoreFrame(cameraIndex: ci)
    }

    // 7) 슬롯 배분 + 패킹
    if !baker.allocateSlots() {
      return fail("texture_failed", started)
    }
    if Date() > deadline { return fail("timeout", started) }

    // 8) 프레임별 패치 렌더 — 한 장씩 원본 해상도 디코드 → 복사 → 해제
    for ci in 0..<cameras.count {
      if baker.frameBuckets[ci].isEmpty { continue }
      if Date() > deadline { return fail("timeout", started) }
      let frameURL = framesDir.appendingPathComponent(String(format: "frame_%04d.jpg", cameras[ci].index))
      guard let image = loadImageFull(frameURL, width: cameras[ci].imgW, height: cameras[ci].imgH) else { continue }
      _ = baker.renderFrame(cameraIndex: ci, image: image)
    }
    if Date() > deadline { return fail("timeout", started) }

    // 9) 못 본 면 이웃 색 채움 + 통계
    baker.finishFill()

    // 10) 아틀라스 → JPEG 텍스처
    guard let textureData = encodeJPEG(baker.atlas, size: baker.atlasSize, quality: 0.86) else {
      return fail("texture_failed", started)
    }
    if Date() > deadline { return fail("timeout", started) }

    // 11) USDZ (scene.usda + texture.jpg)
    let usda = baker.buildUSDA(textureName: "texture.jpg")
    guard let zip = Walk3DCore.zipUSDZ(entries: [
      (name: "scene.usda", data: Data(usda.utf8)),
      (name: "texture.jpg", data: textureData),
    ]) else {
      return fail("usdz_failed", started)
    }
    let outURL = dirURL.appendingPathComponent("lidar3d.usdz")
    do {
      try zip.write(to: outURL, options: .atomic)
    } catch {
      return fail("usdz_failed", started)
    }
    let bytes = zip.count

    // 11b) 치수(바운딩 박스 m) — 결과 카드가 나중에 쓸 수 있게 함께 돌려준다
    var minP = SIMD3<Float>(Float.greatestFiniteMagnitude, Float.greatestFiniteMagnitude, Float.greatestFiniteMagnitude)
    var maxP = SIMD3<Float>(-Float.greatestFiniteMagnitude, -Float.greatestFiniteMagnitude, -Float.greatestFiniteMagnitude)
    for p in vertices {
      minP = SIMD3<Float>(min(minP.x, p.x), min(minP.y, p.y), min(minP.z, p.z))
      maxP = SIMD3<Float>(max(maxP.x, p.x), max(maxP.y, p.y), max(maxP.z, p.z))
    }
    let sizeM: [Double] = [
      Double(max(0, maxP.x - minP.x)),
      Double(max(0, maxP.y - minP.y)),
      Double(max(0, maxP.z - minP.z)),
    ]

    let ms = Int(Date().timeIntervalSince(started) * 1000)
    return [
      "ok": true,
      "usdz": outURL.absoluteString,
      "durationMs": ms,
      "frames": baker.framesUsed,
      "triangles": triCount,
      "vertices": vertices.count,
      "texture": baker.atlasSize,
      "coverage": Double(baker.coverage),
      "bytes": bytes,
      "texturedFaces": baker.texturedFaces,
      "atlasFill": Double(baker.atlasFill),
      "sizeM": sizeM,
      "startPose": startPose,
    ]
  }

  private static func fail(_ reason: String, _ started: Date) -> [String: Any] {
    return [
      "ok": false,
      "reason": reason,
      "durationMs": Int(Date().timeIntervalSince(started) * 1000),
    ]
  }

  // MARK: - 저장 JPEG 읽기 (ImageIO)

  struct FrameFileInfo {
    let width: Int
    let height: Int
    let layout: Walk3DImageLayout
  }

  /// JPEG 헤더만 읽어 픽셀 크기와 저장 배치를 정한다 (전체 디코드 없음).
  ///  · orientation 1(또는 없음): 픽셀이 곧 표시 방향 — 세로면 capture writeJPEG 가 회전해 저장한 portraitRotated,
  ///    가로면 센서 원본 그대로(rawLandscape)
  ///  · orientation 6(.right): 픽셀은 센서 가로 원본, 회전은 EXIF 로만 — rawLandscape
  ///  · 그 밖(180°, 좌우반전 등)은 이 앱이 쓰지 않는다 → 건너뜀
  static func readFrameInfo(_ url: URL) -> FrameFileInfo? {
    guard let src = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
    guard let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any] else { return nil }
    let pw = (props[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue ?? 0
    let ph = (props[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue ?? 0
    let orient = (props[kCGImagePropertyOrientation] as? NSNumber)?.intValue ?? 1
    if pw < 16 || ph < 16 { return nil }
    switch orient {
    case 1:
      return FrameFileInfo(width: pw, height: ph, layout: pw < ph ? .portraitRotated : .rawLandscape)
    case 6:
      return FrameFileInfo(width: pw, height: ph, layout: .rawLandscape)
    default:
      return nil
    }
  }

  /// 48px 썸네일로 평균 밝기(0..255)만 본다.
  static func frameLuma(_ url: URL) -> Float? {
    guard let src = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
    let opts: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceThumbnailMaxPixelSize: 48,
      kCGImageSourceCreateThumbnailWithTransform: false,
    ]
    guard let cg = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary) else { return nil }
    let w = 24
    let h = 24
    var buf = [UInt8](repeating: 0, count: w * h * 4)
    let cs = CGColorSpaceCreateDeviceRGB()
    let info = CGImageAlphaInfo.premultipliedLast.rawValue
    var ok = false
    buf.withUnsafeMutableBytes { raw -> Void in
      guard let ctx = CGContext(
        data: raw.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
        space: cs, bitmapInfo: info
      ) else { return }
      ctx.interpolationQuality = .low
      ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
      ok = true
    }
    if !ok { return nil }
    var sum: Int = 0
    for i in 0..<(w * h) {
      let o = i * 4
      sum += Int(buf[o]) + Int(buf[o + 1]) + Int(buf[o + 2])
    }
    return Float(sum) / Float(w * h * 3)
  }

  /// 원본 해상도로 한 장 디코드 (RGBA8, 버퍼 행 0 = 위).
  static func loadImageFull(_ url: URL, width: Int, height: Int) -> Walk3DImage? {
    guard let src = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
    guard let cg = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return nil }
    if cg.width != width || cg.height != height {
      // 헤더와 실제 픽셀이 다르면(비정상 파일) 그 프레임은 쓰지 않는다
      return nil
    }
    let bpr = width * 4
    var buf = [UInt8](repeating: 0, count: bpr * height)
    let cs = CGColorSpaceCreateDeviceRGB()
    let info = CGImageAlphaInfo.premultipliedLast.rawValue
    var ok = false
    buf.withUnsafeMutableBytes { raw -> Void in
      guard let ctx = CGContext(
        data: raw.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: bpr,
        space: cs, bitmapInfo: info
      ) else { return }
      ctx.interpolationQuality = .none
      ctx.setBlendMode(.copy)
      ctx.draw(cg, in: CGRect(x: 0, y: 0, width: width, height: height))
      ok = true
    }
    if !ok { return nil }
    return Walk3DImage(width: width, height: height, rgba: buf)
  }

  /// 아틀라스 RGBA → JPEG 텍스처 (USDZ 안 texture.jpg · sRGB)
  static func encodeJPEG(_ rgba: [UInt8], size: Int, quality: CGFloat) -> Data? {
    let cs = CGColorSpaceCreateDeviceRGB()
    let info = CGImageAlphaInfo.noneSkipLast.rawValue
    var image: CGImage?
    var buf = rgba   // withUnsafeMutableBytes 는 var 버퍼에만 쓸 수 있다 (CGContext 가 그 메모리에 직접 그린다)
    buf.withUnsafeMutableBytes { raw -> Void in
      guard let ctx = CGContext(
        data: raw.baseAddress, width: size, height: size, bitsPerComponent: 8, bytesPerRow: size * 4,
        space: cs, bitmapInfo: info
      ) else { return }
      image = ctx.makeImage()
    }
    guard let cg = image else { return nil }
    let out = NSMutableData()
    guard let dest = CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
    CGImageDestinationAddImage(dest, cg, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
    if !CGImageDestinationFinalize(dest) { return nil }
    return out as Data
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
            val = -99999999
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

    /// 스칼라 숫자 값 (문자열·배열 아님) — 예: "i": 12, "imageWidth": 1920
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

  struct PoseEntry {
    let index: Int
    let fx: Float
    let fy: Float
    let cx: Float
    let cy: Float
    let rawW: Float
    let rawH: Float
    let c0: SIMD3<Float>
    let c1: SIMD3<Float>
    let c2: SIMD3<Float>
    let position: SIMD3<Float>
  }

  private static func parsePoses(_ data: Data) -> [PoseEntry] {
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

    var out: [PoseEntry] = []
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
          // ARCamera.intrinsics (열 우선 3×3): [fx,0,0, 0,fy,0, cx,cy,1] → kArr[0]=fx, [4]=fy, [6]=cx, [7]=cy
          out.append(PoseEntry(
            index: idx,
            fx: Float(kArr[0]),
            fy: Float(kArr[4]),
            cx: Float(kArr[6]),
            cy: Float(kArr[7]),
            rawW: Float(w),
            rawH: Float(h),
            c0: c0,
            c1: c1,
            c2: c2,
            position: pos
          ))
        }
      }
      i = objEnd + 1
    }
    return out
  }

  // MARK: - 메시 정리 (과다 삼각형일 때만)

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
}
