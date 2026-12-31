import Foundation

/**
 * 지점 3링 합성 샘플 — 30프레임(360×480)을 렌더해 2048×1024 파노라마로 스티칭하고 PPM 으로 저장.
 *   실행: sh tests/native/roadviewPoint/run-sample.sh <출력폴더>
 *   → frames.ppm(10장 가로 시트) · pano.ppm · truth.ppm (정답 장면)
 *   PNG 변환·확대는 tests/native/roadviewPoint/ppm_to_png.py 로.
 */

func rotArkitS(_ headingDeg: Double, _ pitchDeg: Double) -> [Double] {
  let h = headingDeg * Double.pi / 180
  let p = pitchDeg * Double.pi / 180
  let f = [sin(h) * cos(p), sin(p), -cos(h) * cos(p)]
  let c2 = f.map { -$0 }
  let c1 = [cos(h), 0.0, sin(h)]
  let up0 = [-sin(h) * sin(p), cos(p), cos(h) * sin(p)]
  let c0 = up0.map { -$0 }
  return [c0[0], c0[1], c0[2], c1[0], c1[1], c1[2], c2[0], c2[1], c2[2]]
}

func sceneS(_ thetaDeg: Double, _ phiDeg: Double) -> (Double, Double, Double) {
  var th = thetaDeg.truncatingRemainder(dividingBy: 360)
  if th < 0 { th += 360 }
  let sector = Int(floor(th / 30.0)) % 12
  let palette: [(Double, Double, Double)] = [
    (220, 40, 40), (40, 200, 60), (40, 80, 220), (230, 210, 40),
    (200, 60, 210), (40, 210, 210), (240, 130, 40), (120, 60, 30),
    (120, 200, 240), (240, 140, 190), (150, 230, 60), (200, 200, 200),
  ]
  let base = palette[sector]
  let band: Double = phiDeg < -40 ? 0.45 : (phiDeg > 40 ? 1.25 : 1.0)
  let stripe = 18.0 * sin(th * Double.pi / 180 * 24)
  let grad = 20.0 * sin(phiDeg * Double.pi / 180 * 3)
  func c(_ v: Double) -> Double { return max(0, min(255, v * band + stripe + grad)) }
  return (c(base.0), c(base.1), c(base.2))
}

func renderS(rot: [Double], ax: Double, ay: Double, fw: Int, fh: Int) -> [UInt8] {
  var px = [UInt8](repeating: 0, count: fw * fh * 4)
  let c0 = (rot[0], rot[1], rot[2]); let c1 = (rot[3], rot[4], rot[5]); let c2 = (rot[6], rot[7], rot[8])
  for v in 0..<fh {
    let vn = (Double(v) + 0.5) / Double(fh) - 0.5
    for u in 0..<fw {
      let un = (Double(u) + 0.5) / Double(fw) - 0.5
      let vx = vn / ay, vy = un / ax, vz = -1.0
      let dx = c0.0 * vx + c1.0 * vy + c2.0 * vz
      let dy = c0.1 * vx + c1.1 * vy + c2.1 * vz
      let dz = c0.2 * vx + c1.2 * vy + c2.2 * vz
      let len = (dx * dx + dy * dy + dz * dz).squareRoot()
      let col = sceneS(atan2(dx, -dz) * 180 / Double.pi, asin(max(-1, min(1, dy / len))) * 180 / Double.pi)
      let o = (v * fw + u) * 4
      px[o] = UInt8(max(0, min(255, col.0.rounded()))); px[o + 1] = UInt8(max(0, min(255, col.1.rounded()))); px[o + 2] = UInt8(max(0, min(255, col.2.rounded()))); px[o + 3] = 255
    }
  }
  return px
}

func writePPM(_ path: String, _ rgba: [UInt8], _ w: Int, _ h: Int) {
  var data = Data("P6\n\(w) \(h)\n255\n".utf8)
  var rgb = [UInt8](repeating: 0, count: w * h * 3)
  for i in 0..<(w * h) { rgb[i * 3] = rgba[i * 4]; rgb[i * 3 + 1] = rgba[i * 4 + 1]; rgb[i * 3 + 2] = rgba[i * 4 + 2] }
  data.append(contentsOf: rgb)
  try? data.write(to: URL(fileURLWithPath: path))
}

let outDir = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "."
let fw = 240, fh = 320
let ax = 1560.0 / 1440.0, ay = 1560.0 / 1920.0
var frames: [PanoStitchFrame] = []
var sheet = [UInt8](repeating: 0, count: fw * fh * 10 * 4) // 가운데 링 10장 나열
var idx = 0
for (ring, pitch) in [0.0, 47.0, -50.0].enumerated() {
  for k in 0..<10 {
    let heading = Double(k) * 36.0 + Double(ring) * 11.0
    let rot = rotArkitS(heading, pitch)
    idx += 1
    let px = renderS(rot: rot, ax: ax, ay: ay, fw: fw, fh: fh)
    frames.append(PanoStitchFrame(index: idx, rot: rot, ax: ax, ay: ay, width: fw, height: fh, rgba: px))
    if ring == 0 {
      // 시트는 세로 320 · 가로 240 · 10장 → 2400×320
    }
  }
}
let pano = PanoStitchCore.stitch(frames: frames, width: 2048, height: 1024, hx: 0, hz: -1, adjustExposure: false)
writePPM("\(outDir)/pano.ppm", pano.rgba, pano.width, pano.height)
var truth = [UInt8](repeating: 0, count: 2048 * 1024 * 4)
for y in 0..<1024 {
  let phi = (0.5 - (Double(y) + 0.5) / 1024) * 180
  for x in 0..<2048 {
    let col = sceneS((Double(x) + 0.5) / 2048 * 360, phi)
    let o = (y * 2048 + x) * 4
    truth[o] = UInt8(max(0, min(255, col.0.rounded()))); truth[o + 1] = UInt8(max(0, min(255, col.1.rounded()))); truth[o + 2] = UInt8(max(0, min(255, col.2.rounded()))); truth[o + 3] = 255
  }
}
writePPM("\(outDir)/truth.ppm", truth, 2048, 1024)
// 프레임 시트 (모든 30장을 10칸씩 늘어선 2400×960)
let sw = fw * 10, sh = fh * 3
var sheet2 = [UInt8](repeating: 0, count: sw * sh * 4)
for (i, f) in frames.enumerated() {
  let col = i % 10, row = i / 10
  for yy in 0..<fh { for xx in 0..<fw {
    let s = (yy * fw + xx) * 4
    let d = ((row * fh + yy) * sw + (col * fw + xx)) * 4
    sheet2[d] = f.rgba[s]; sheet2[d + 1] = f.rgba[s + 1]; sheet2[d + 2] = f.rgba[s + 2]; sheet2[d + 3] = 255
  } }
}
writePPM("\(outDir)/frames.ppm", sheet2, sw, sh)
print("pano \(pano.width)×\(pano.height) covered \(String(format: "%.1f", 100.0 * Double(pano.coveredPixels) / Double(pano.totalPixels)))% → \(outDir)/pano.ppm · truth.ppm · frames.ppm")
_ = sheet
