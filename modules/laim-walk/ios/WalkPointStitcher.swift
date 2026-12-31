import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

/**
 * WalkPointStitcher — 지점 촬영 폴더(laim-walk/roadview-<ts>/)의 프레임 JPEG + path.json 으로
 * equirect 파노라마(4096×2048)와 공유용 축소본(2048×1024)을 만든다 (빌드 35).
 *
 *  · 계산은 전부 WalkPointCaptureCore.PanoStitchCore (호스트 Swift 로 검증한 순수 함수) —
 *    이 파일은 JPEG 읽기/쓰기(CoreGraphics·ImageIO)만 맡는다.
 *  · JS 가 부르는 함수: stitchRoadviewPanorama(dir, jobJson)
 *      jobJson = { width, height, shareWidth, shareHeight, quality, hx, hz, spots: [{ seq, frames: [i,…] }] }
 *      결과    = { ok, spots: [{ seq, ok, pano: "file://…/pano_0001.jpg", share: "file://…/pano_0001_s.jpg",
 *                                 width, height, framesUsed, covered, ms }], durationMs }
 *  · 실패는 크래시 없이 { ok:false, reason } — bad_job · no_path · no_frames · io_failed
 *  · 메모리: 한 지점씩 처리하고 누적 버퍼(4096×2048 · Float32 4장 = 134MB)는 지점이 끝나면 즉시 반환.
 */
enum WalkPointStitcher {
  private struct JobSpot: Decodable {
    let seq: Int
    let frames: [Int]
  }

  private struct Job: Decodable {
    let width: Int?
    let height: Int?
    let shareWidth: Int?
    let shareHeight: Int?
    let quality: Double?
    let hx: Double?
    let hz: Double?
    let spots: [JobSpot]
  }

  private struct Pose {
    let rot: [Double]
    let ax: Double
    let ay: Double
  }

  /// path.json 의 poses → [프레임 번호: 자세] (roadview.ts parseWalkPath 와 같은 규칙)
  private static func parsePoses(_ root: [String: Any]) -> [Int: Pose] {
    var out: [Int: Pose] = [:]
    guard let poses = root["poses"] as? [[String: Any]] else { return out }
    for p in poses {
      if (p["cameraOnly"] as? Bool) == true { continue }
      guard let i = (p["i"] as? NSNumber)?.intValue, i >= 1, out[i] == nil else { continue }
      guard let m = p["m"] as? [Any], m.count >= 12, let intr = p["intrinsics"] as? [Any], intr.count >= 8 else { continue }
      let mv = m.map { ($0 as? NSNumber)?.doubleValue ?? Double.nan }
      let iv = intr.map { ($0 as? NSNumber)?.doubleValue ?? Double.nan }
      guard mv.allSatisfy({ $0.isFinite }), iv.allSatisfy({ $0.isFinite }) else { continue }
      let rawW = (p["imageWidth"] as? NSNumber)?.doubleValue ?? 0
      let rawH = (p["imageHeight"] as? NSNumber)?.doubleValue ?? 0
      guard rawW > 0, rawH > 0 else { continue }
      let fx = iv[0], fy = iv[4]
      guard fx > 0, fy > 0 else { continue }
      let rot = [mv[0], mv[1], mv[2], mv[4], mv[5], mv[6], mv[8], mv[9], mv[10]]
      let rawLong = max(rawW, rawH), rawShort = min(rawW, rawH)
      // 저장된 세로 프레임 정규 좌표의 탄젠트 값 — roadview.ts planRoadview 와 같은 식
      out[i] = Pose(rot: rot, ax: fy / rawShort, ay: fx / rawLong)
    }
    return out
  }

  private static func loadRGBA(_ url: URL) -> (width: Int, height: Int, rgba: [UInt8])? {
    guard let src = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
    guard let image = CGImageSourceCreateImageAtIndex(src, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary) else { return nil }
    let w = image.width, h = image.height
    if w < 8 || h < 8 { return nil }
    var buf = [UInt8](repeating: 0, count: w * h * 4)
    let cs = CGColorSpaceCreateDeviceRGB()
    let info = CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue
    let ok: Bool = buf.withUnsafeMutableBytes { raw in
      guard let ctx = CGContext(data: raw.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: cs, bitmapInfo: info) else { return false }
      ctx.interpolationQuality = .none
      ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
      return true
    }
    return ok ? (w, h, buf) : nil
  }

  private static func writeJPEG(_ rgba: [UInt8], width: Int, height: Int, quality: Double, to url: URL) -> Bool {
    let cs = CGColorSpaceCreateDeviceRGB()
    let info = CGImageAlphaInfo.noneSkipLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue
    let data = Data(rgba)
    guard let provider = CGDataProvider(data: data as CFData) else { return false }
    guard let cg = CGImage(
      width: width,
      height: height,
      bitsPerComponent: 8,
      bitsPerPixel: 32,
      bytesPerRow: width * 4,
      space: cs,
      bitmapInfo: CGBitmapInfo(rawValue: info),
      provider: provider,
      decode: nil,
      shouldInterpolate: false,
      intent: .defaultIntent
    ) else { return false }
    guard let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else { return false }
    let opts: [CFString: Any] = [kCGImageDestinationLossyCompressionQuality: max(0.3, min(0.95, quality))]
    CGImageDestinationAddImage(dest, cg, opts as CFDictionary)
    return CGImageDestinationFinalize(dest)
  }

  static func stitch(dirPath: String, jobJson: String) -> [String: Any] {
    let started = Date()
    guard let jobData = jobJson.data(using: .utf8), let job = try? JSONDecoder().decode(Job.self, from: jobData), !job.spots.isEmpty else {
      return ["ok": false, "reason": "bad_job"]
    }
    let dir = URL(fileURLWithPath: dirPath, isDirectory: true)
    guard let pathData = try? Data(contentsOf: dir.appendingPathComponent("path.json")),
          let root = (try? JSONSerialization.jsonObject(with: pathData)) as? [String: Any] else {
      return ["ok": false, "reason": "no_path"]
    }
    let poses = parsePoses(root)
    if poses.isEmpty { return ["ok": false, "reason": "no_path"] }

    let width = max(512, min(4096, job.width ?? 4096))
    var height = max(256, min(2048, job.height ?? 2048))
    if height > width / 2 { height = width / 2 }
    let quality = job.quality ?? 0.82
    let hx = job.hx ?? 0.0
    let hz = job.hz ?? -1.0
    let shareWanted = max(64, min(width, job.shareWidth ?? width / 2))
    let framesDir = dir.appendingPathComponent("frames", isDirectory: true)

    var outSpots: [[String: Any]] = []
    var anyOk = false
    for spot in job.spots {
      let t0 = Date()
      var frames: [PanoStitchFrame] = []
      for idx in spot.frames {
        guard let pose = poses[idx] else { continue }
        let url = framesDir.appendingPathComponent(String(format: "frame_%04d.jpg", idx))
        guard let img = loadRGBA(url) else { continue }
        frames.append(PanoStitchFrame(index: idx, rot: pose.rot, ax: pose.ax, ay: pose.ay, width: img.width, height: img.height, rgba: img.rgba))
      }
      if frames.isEmpty {
        outSpots.append(["seq": spot.seq, "ok": false, "reason": "no_frames"])
        continue
      }
      let res = PanoStitchCore.stitch(frames: frames, width: width, height: height, hx: hx, hz: hz, adjustExposure: true)
      // 프레임 버퍼는 여기서 놓아 준다 (누적 버퍼와 겹치지 않게)
      frames.removeAll()
      let panoURL = dir.appendingPathComponent(String(format: "pano_%04d.jpg", spot.seq))
      let okFull = writeJPEG(res.rgba, width: res.width, height: res.height, quality: quality, to: panoURL)
      var shareURL = panoURL
      var shareW = res.width
      var shareH = res.height
      if okFull && shareWanted < res.width {
        let half = PanoStitchCore.downscaleHalf(res.rgba, width: res.width, height: res.height)
        let sURL = dir.appendingPathComponent(String(format: "pano_%04d_s.jpg", spot.seq))
        if writeJPEG(half.rgba, width: half.width, height: half.height, quality: 0.8, to: sURL) {
          shareURL = sURL
          shareW = half.width
          shareH = half.height
        }
      }
      if okFull { anyOk = true }
      outSpots.append([
        "seq": spot.seq,
        "ok": okFull,
        "pano": panoURL.absoluteString,
        "share": shareURL.absoluteString,
        "width": res.width,
        "height": res.height,
        "shareWidth": shareW,
        "shareHeight": shareH,
        "framesUsed": res.framesUsed,
        "covered": res.coveredPixels,
        "ms": Int(Date().timeIntervalSince(t0) * 1000),
      ])
    }
    if !anyOk { return ["ok": false, "reason": "io_failed", "spots": outSpots] }
    return ["ok": true, "spots": outSpots, "durationMs": Int(Date().timeIntervalSince(started) * 1000)]
  }
}
