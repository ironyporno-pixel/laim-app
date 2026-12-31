import Foundation

/**
 * 지점 360° 로드뷰 — 순수 계산부 (UIKit · ARKit 없음 → 호스트 Swift 로 그대로 컴파일·검증)
 *
 *  ① PointGuideEngine — 제자리 3링(가운데 0° · 위 +47° · 아래 −50°) 촬영 안내 상태 기계.
 *       바퀴마다 36°(=360/10) 마다 1장 → 링당 10장. 목표 방향 ±7° · 목표 기울기 ±11° 안에서
 *       천천히(≤45°/s) 돌면 「지금 찍어라」(capture = true)를 준다. 기울기가 안 맞으면 기울이게,
 *       너무 빠르면 천천히 돌라고 안내한다.
 *  ② PanoStitchCore — 프레임의 ARKit 4×4 자세(rot)만으로 equirect(2:1) 파노라마를 만든다.
 *       출력 픽셀 (x,y) → 월드 방향 dir(θ,φ) → 카메라 좌표 v = Rᵀ·dir → 저장된 세로 프레임 좌표
 *          u = 0.5 + ax·vy/d ,  v = 0.5 + ay·vx/d   (d = −vz, ax = fy/원본짧은변, ay = fx/원본긴변)
 *       (src/domain/roadview.ts · WalkCaptureView.writeJPEG(.right 세로 저장) · WalkOnDevice3DCore 와 같은 규약)
 *       · 프레임 밝기는 가운데 띠 평균을 중앙값에 맞춘다(0.85~1.2배)
 *       · 겹치는 픽셀은 가장자리 페더 × 중심 가중 × 기울기 가중의 가중 평균 (이음매 없음)
 *       · 프레임이 안 덮은 천장·바닥(극)은 세로 최근접 + 가로 번짐으로 채운다 (구멍 0)
 *       · 결과는 RGBA8 버퍼 — 4096×2048 이면 33.5MB, 누적 버퍼 4×Float32 = 134MB (한 지점 처리 후 즉시 반환)
 *
 *  스레드: View 가 백그라운드 큐에서 호출. 이 파일에는 IO 가 없다.
 */

/* ───────────────────────── ① 3링 안내 ───────────────────────── */

public struct PointRingSpec {
  public let id: String
  public let label: String
  public let pitchDeg: Double
  public init(id: String, label: String, pitchDeg: Double) {
    self.id = id; self.label = label; self.pitchDeg = pitchDeg
  }
}

public enum PointGuideConst {
  /// 가운데 → 위 47° → 아래 −50°
  public static let rings: [PointRingSpec] = [
    PointRingSpec(id: "mid", label: "가운데", pitchDeg: 0),
    PointRingSpec(id: "up", label: "위", pitchDeg: 47),
    PointRingSpec(id: "down", label: "아래", pitchDeg: -50),
  ]
  public static let framesPerRing = 10
  public static let frameStepDeg = 36.0
  /// 자동 셔터: 목표 방향 ±이 안
  public static let yawToleranceDeg = 7.0
  /// 링의 첫 장은 기울이는 동안 방향이 조금 흔들리므로 넓게
  public static let firstFrameYawToleranceDeg = 14.0
  /// 자동 셔터: 목표 기울기 ±이 안
  public static let pitchToleranceDeg = 11.0
  /// 이보다 빠르게 돌면 자동 셔터를 멈추고 천천히 안내(도/초)
  public static let slowSpeedDegPerSec = 45.0
  /// 자동 셔터 사이 최소 간격(초)
  public static let minCaptureInterval = 0.45
}

public struct PointGuideSnapshot {
  /// idle(지점 시작 전) · pitch(기울기 맞추기) · turn(목표 방향으로 돌기) · hold(찍힘/멈춰) · ring_done · point_done · limited · move
  public var state: String = "idle"
  public var seq: Int = 0
  public var ring: Int = 0
  public var ringLabel: String = ""
  public var ringFrames: Int = 0
  public var ringTotal: Int = PointGuideConst.framesPerRing
  public var turnDeg: Double = 0
  public var targetDeltaDeg: Double = 0
  public var hasTarget: Bool = false
  public var pitchDeg: Double = 0
  public var pitchTargetDeg: Double = 0
  public var pitchDeltaDeg: Double = 0
  public var ready: Bool = false
  public var speedDegPerSec: Double = 0
  public var trackingOK: Bool = true
  public var hint: String = ""
  public var frames: Int = 0
}

public struct PointGuideEngine {
  public private(set) var snapshot = PointGuideSnapshot()
  private var running = false
  private var seq = 0
  private var ring = 0
  private var capturedInRing = 0
  private var capturedTotal = 0
  private var lastYaw: Double? = nil
  private var awaitingRingStart = true
  private var turn = 0.0
  private var speed = 0.0
  private var lastTime: Double? = nil
  private var lastCaptureTime = -100.0

  public init() {}

  public var isRunning: Bool { running }
  public var isDone: Bool { snapshot.state == "point_done" }

  private static func wrap180(_ d: Double) -> Double {
    var v = d.truncatingRemainder(dividingBy: 360)
    if v > 180 { v -= 360 }
    if v <= -180 { v += 360 }
    return v
  }

  /// 이 자리 찍기 시작 — 지금 보는 방향(yawDeg, 월드 정면 기준 0~360)을 링의 시작(0°)으로 잡는다
  public mutating func beginPoint(seq: Int, yawDeg: Double) {
    self.seq = seq
    ring = 0
    capturedInRing = 0
    capturedTotal = 0
    lastYaw = yawDeg
    awaitingRingStart = true
    turn = 0
    speed = 0
    lastTime = nil
    lastCaptureTime = -100
    running = true
    snapshot = PointGuideSnapshot()
    snapshot.seq = seq
    snapshot.state = "pitch"
    snapshot.ring = 0
    snapshot.ringLabel = PointGuideConst.rings[0].label
    snapshot.ringTotal = PointGuideConst.framesPerRing
    snapshot.hint = "폰을 세로로 바르게 들고 가운데 링을 시작해요"
  }

  /// 지점이 끝난 뒤 다음 지점을 기다리는 상태로
  public mutating func idle() {
    running = false
    snapshot.state = "move"
    snapshot.hint = "1.5~2m 옮겨 서서 「이 자리 찍기」를 눌러 주세요"
    snapshot.hasTarget = false
  }

  /// 손 셔터 — 지금 방향·기울기와 상관없이 한 장 더 찍는다 (자동 셔터가 안 걸릴 때)
  public mutating func forceCapture() -> Bool {
    guard running, capturedInRing < PointGuideConst.framesPerRing else { return false }
    awaitingRingStart = false
    capturedInRing += 1
    capturedTotal += 1
    lastCaptureTime = lastTime ?? 0
    snapshot.frames = capturedTotal
    if capturedInRing >= PointGuideConst.framesPerRing {
      if ring + 1 < PointGuideConst.rings.count {
        ring += 1
        capturedInRing = 0
        awaitingRingStart = true
        turn = 0
        lastCaptureTime = -100
        snapshot.ring = ring
        snapshot.ringLabel = PointGuideConst.rings[ring].label
        snapshot.ringFrames = 0
        snapshot.state = "ring_done"
        snapshot.hasTarget = false
        let upNext = PointGuideConst.rings[ring].pitchDeg
        let how = upNext > 0 ? "위로 \(Int(upNext.rounded()))°" : (upNext < 0 ? "아래로 \(Int((-upNext).rounded()))°" : "바르게")
        snapshot.hint = "\(PointGuideConst.rings[ring - 1].label) 링 완료 — 폰을 \(how) 기울여 \(PointGuideConst.rings[ring].label) 링"
      } else {
        running = false
        snapshot.ring = PointGuideConst.rings.count - 1
        snapshot.ringFrames = PointGuideConst.framesPerRing
        snapshot.hasTarget = false
        snapshot.state = "point_done"
        snapshot.hint = "이 지점을 다 찍었어요"
      }
    } else {
      snapshot.ringFrames = capturedInRing
      snapshot.state = "hold"
      snapshot.hint = "찍었어요 — 오른쪽으로 천천히"
    }
    return true
  }

  /// AR 프레임마다 호출 — (스냅숏, 지금 이 프레임을 찍을지)
  public mutating func update(time: Double, yawDeg: Double, pitchDeg: Double, trackingOK: Bool) -> (PointGuideSnapshot, Bool) {
    // 각속도(도/초) — EMA
    if let lt = lastTime, time > lt {
      let dt = min(0.5, time - lt)
      if dt > 0.001 {
        let inst = abs(PointGuideEngine.wrap180(yawDeg - (lastYaw ?? yawDeg))) / dt
        speed = speed * 0.75 + min(inst, 400) * 0.25
      }
    }
    lastTime = time
    if awaitingRingStart {
      // 링이 새로 시작될 때는 지금 보는 방향이 그 링의 0° — 기울이는 동안 방향이 조금 흔들려도 다시 맞춘다
      turn = 0
    } else if let ly = lastYaw {
      turn += PointGuideEngine.wrap180(yawDeg - ly)
    }
    lastYaw = yawDeg
    snapshot.pitchDeg = pitchDeg
    snapshot.speedDegPerSec = speed
    snapshot.trackingOK = trackingOK
    snapshot.frames = capturedTotal

    let ringSpec = PointGuideConst.rings[ring]
    snapshot.ring = ring
    snapshot.ringLabel = ringSpec.label
    snapshot.ringFrames = capturedInRing
    snapshot.ringTotal = PointGuideConst.framesPerRing
    snapshot.pitchTargetDeg = ringSpec.pitchDeg
    snapshot.pitchDeltaDeg = ringSpec.pitchDeg - pitchDeg
    snapshot.turnDeg = turn

    guard running else {
      if snapshot.state != "point_done" && snapshot.state != "move" { snapshot.state = "idle" }
      snapshot.hasTarget = false
      return (snapshot, false)
    }

    let pitchOK = abs(snapshot.pitchDeltaDeg) <= PointGuideConst.pitchToleranceDeg
    snapshot.ready = pitchOK
    let hasTarget = capturedInRing < PointGuideConst.framesPerRing
    let target = Double(capturedInRing) * PointGuideConst.frameStepDeg
    let delta = target - turn
    snapshot.hasTarget = hasTarget
    snapshot.targetDeltaDeg = delta

    guard trackingOK else {
      snapshot.state = "limited"
      snapshot.hint = "카메라 추적이 흔들려요 — 잠시 멈춰 주세요"
      return (snapshot, false)
    }
    guard hasTarget else {
      snapshot.state = "ring_done"
      snapshot.hint = ring + 1 < PointGuideConst.rings.count ? "\(PointGuideConst.rings[ring + 1].label) 링을 준비해요" : "세 바퀴를 다 찍었어요"
      return (snapshot, false)
    }
    guard pitchOK else {
      snapshot.state = "pitch"
      let d = snapshot.pitchDeltaDeg
      snapshot.hint = d > 0 ? "폰을 위로 \(Int(d.rounded()))° 기울여 주세요" : "폰을 아래로 \(Int((-d).rounded()))° 기울여 주세요"
      return (snapshot, false)
    }

    let tol = capturedInRing == 0 ? PointGuideConst.firstFrameYawToleranceDeg : PointGuideConst.yawToleranceDeg
    let inWindow = abs(delta) <= tol
    let slowEnough = speed <= PointGuideConst.slowSpeedDegPerSec
    if inWindow && slowEnough && (time - lastCaptureTime) >= PointGuideConst.minCaptureInterval {
      // ── 찍는다 ──
      lastCaptureTime = time
      awaitingRingStart = false
      capturedInRing += 1
      capturedTotal += 1
      snapshot.frames = capturedTotal
      if capturedInRing >= PointGuideConst.framesPerRing {
        if ring + 1 < PointGuideConst.rings.count {
          ring += 1
          capturedInRing = 0
          awaitingRingStart = true
          turn = 0
          lastCaptureTime = -100
          snapshot.ring = ring
          snapshot.ringLabel = PointGuideConst.rings[ring].label
          snapshot.ringFrames = 0
          snapshot.turnDeg = 0
          snapshot.state = "ring_done"
          let upNext = PointGuideConst.rings[ring].pitchDeg
          let how = upNext > 0 ? "위로 \(Int(upNext.rounded()))°" : (upNext < 0 ? "아래로 \(Int((-upNext).rounded()))°" : "바르게")
          snapshot.hint = "\(PointGuideConst.rings[ring - 1].label) 링 완료 — 폰을 \(how) 기울여 \(PointGuideConst.rings[ring].label) 링"
        } else {
          running = false
          snapshot.ring = PointGuideConst.rings.count - 1
          snapshot.ringFrames = PointGuideConst.framesPerRing
          snapshot.hasTarget = false
          snapshot.state = "point_done"
          snapshot.hint = "이 지점을 다 찍었어요"
        }
      } else {
        snapshot.state = "hold"
        snapshot.ringFrames = capturedInRing
        snapshot.turnDeg = turn
        snapshot.targetDeltaDeg = Double(capturedInRing) * PointGuideConst.frameStepDeg - turn
        snapshot.hint = "찍었어요 — 오른쪽으로 천천히"
      }
      return (snapshot, true)
    }

    if delta < -PointGuideConst.yawToleranceDeg {
      snapshot.state = "turn"
      snapshot.hint = "왼쪽으로 \(Int((-delta).rounded()))° 돌아와 주세요"
    } else if !slowEnough {
      snapshot.state = "turn"
      snapshot.hint = "조금 천천히 — 1바퀴에 15~20초"
    } else if inWindow {
      snapshot.state = "hold"
      snapshot.hint = "잠깐 멈춰 주세요"
    } else {
      snapshot.state = "turn"
      snapshot.hint = "오른쪽으로 \(Int(max(0, delta).rounded()))°"
    }
    return (snapshot, false)
  }
}

/* ───────────────────────── ② equirect 스티칭 ───────────────────────── */

public struct PanoStitchFrame {
  public var index: Int
  /// 카메라 X·Y·Z 축(월드) 9개 — ARKit 4×4 의 열 0·1·2 에서 회전 3×3
  public var rot: [Double]
  /// 저장된 세로 프레임 정규 좌표의 탄젠트 값 (roadview.ts ax·ay 와 같은 규약)
  public var ax: Double
  public var ay: Double
  public var width: Int
  public var height: Int
  /// RGBA8 (width*height*4)
  public var rgba: [UInt8]

  public init(index: Int, rot: [Double], ax: Double, ay: Double, width: Int, height: Int, rgba: [UInt8]) {
    self.index = index; self.rot = rot; self.ax = ax; self.ay = ay
    self.width = width; self.height = height; self.rgba = rgba
  }
}

public struct PanoStitchResult {
  public var width: Int
  public var height: Int
  /// RGBA8
  public var rgba: [UInt8]
  /// 프레임이 실제로 덮은 픽셀 수
  public var coveredPixels: Int
  public var totalPixels: Int
  public var framesUsed: Int
  public var gains: [Double]
}

public enum PanoStitchCore {
  public static let EDGE_U = 0.14
  public static let EDGE_V = 0.12

  /// 가운데 띠(0.3~0.7) 평균 밝기 (0~255) — 노출 맞춤용
  public static func centerLuminance(_ frame: PanoStitchFrame) -> Double {
    let sw = frame.width, sh = frame.height
    if sw < 4 || sh < 4 { return 1 }
    let x0 = Int(Double(sw) * 0.3), x1 = Int(Double(sw) * 0.7)
    let y0 = Int(Double(sh) * 0.3), y1 = Int(Double(sh) * 0.7)
    var sum = 0.0
    var n = 0
    var y = y0
    while y < y1 {
      var x = x0
      while x < x1 {
        let p = (y * sw + x) * 4
        sum += 0.299 * Double(frame.rgba[p]) + 0.587 * Double(frame.rgba[p + 1]) + 0.114 * Double(frame.rgba[p + 2])
        n += 1
        x += 4
      }
      y += 4
    }
    return n > 0 ? sum / Double(n) : 1
  }

  /**
   * 프레임들 → equirect 파노라마 (RGBA8).
   *  · hx,hz: 파노라마 왼쪽 끝(x=0, θ=0)의 월드 방향 — 모든 지점이 같은 값을 쓴다 (월드 −Z = 0, −1)
   *  · 출력 (x,y): θ = (x+0.5)/W·2π, φ = (0.5 − (y+0.5)/H)·π
   */
  public static func stitch(
    frames: [PanoStitchFrame],
    width W: Int,
    height H: Int,
    hx: Double,
    hz: Double,
    adjustExposure: Bool = true
  ) -> PanoStitchResult {
    let n = W * H
    if frames.isEmpty || n <= 0 {
      return PanoStitchResult(width: W, height: H, rgba: [UInt8](repeating: 0, count: max(0, n * 4)), coveredPixels: 0, totalPixels: n, framesUsed: 0, gains: [])
    }
    let rx = -hz
    let rz = hx

    // 노출 맞춤 — 프레임 가운데 띠 밝기를 중앙값에 맞춘다
    var gains = [Double](repeating: 1, count: frames.count)
    if adjustExposure {
      let lums: [Double] = frames.map { max(1, centerLuminance($0)) }
      let sorted = lums.sorted()
      let med = sorted[sorted.count / 2]
      for i in 0..<lums.count {
        gains[i] = max(0.85, min(1.2, med / max(1, lums[i])))
      }
    }

    var cosT = [Double](repeating: 0, count: W)
    var sinT = [Double](repeating: 0, count: W)
    for x in 0..<W {
      let th = (Double(x) + 0.5) / Double(W) * 2 * Double.pi
      cosT[x] = cos(th)
      sinT[x] = sin(th)
    }

    let cov = UnsafeMutablePointer<UInt8>.allocate(capacity: n)
    cov.initialize(repeating: 0, count: n)
    let sumR = UnsafeMutablePointer<Float>.allocate(capacity: n)
    let sumG = UnsafeMutablePointer<Float>.allocate(capacity: n)
    let sumB = UnsafeMutablePointer<Float>.allocate(capacity: n)
    let sumW = UnsafeMutablePointer<Float>.allocate(capacity: n)
    sumR.initialize(repeating: 0, count: n)
    sumG.initialize(repeating: 0, count: n)
    sumB.initialize(repeating: 0, count: n)
    sumW.initialize(repeating: 0, count: n)
    let out = UnsafeMutablePointer<UInt8>.allocate(capacity: n * 4)
    out.initialize(repeating: 0, count: n * 4)
    defer {
      cov.deallocate(); sumR.deallocate(); sumG.deallocate(); sumB.deallocate(); sumW.deallocate(); out.deallocate()
    }

    for (fi, f) in frames.enumerated() {
      let sw = f.width, sh = f.height
      if sw < 2 || sh < 2 || f.rgba.count < sw * sh * 4 { continue }
      let rot = f.rot
      if rot.count < 9 { continue }
      let gain = Float(gains[fi])
      let fwdX = -rot[6], fwdY = -rot[7], fwdZ = -rot[8]
      var tilt = (1 - 0.65 * abs(rot[4])) * (1 - 0.2 * abs(fwdY))
      if tilt < 0.3 { tilt = 0.3 }
      let thetaF = atan2(fwdX * rx + fwdZ * rz, fwdX * hx + fwdZ * hz)
      let phiF = asin(min(1, max(-1, fwdY)))
      let corner = min(Double.pi * 0.5, atan(sqrt(0.25 / max(0.0025, f.ax * f.ax) + 0.25 / max(0.0025, f.ay * f.ay))) + 0.06)
      let halfT = corner
      let halfP = corner
      var yLo = Int(floor((0.5 - (phiF + halfP) / Double.pi) * Double(H)))
      var yHi = Int(ceil((0.5 - (phiF - halfP) / Double.pi) * Double(H)))
      if yLo < 0 { yLo = 0 }
      if yHi > H { yHi = H }
      if yLo >= yHi { continue }
      let dsw = Double(sw), dsh = Double(sh)
      let maxU = Double(sw - 1), maxV = Double(sh - 1)
      let data = f.rgba
      data.withUnsafeBufferPointer { dp in
        let d = dp.baseAddress!
        for y in yLo..<yHi {
          let phi = (0.5 - (Double(y) + 0.5) / Double(H)) * Double.pi
          let cph = cos(phi)
          let sph = sin(phi)
          let dT = min(Double.pi, halfT / max(0.15, cph))
          var xLo = Int(floor(((thetaF - dT) / (2 * Double.pi)) * Double(W)))
          var xHi = Int(ceil(((thetaF + dT) / (2 * Double.pi)) * Double(W)))
          if xHi - xLo >= W { xLo = 0; xHi = W }
          let rowBase = y * W
          for x in xLo..<xHi {
            var xi = x % W
            if xi < 0 { xi += W }
            let ct = cosT[xi], st = sinT[xi]
            let dx = cph * (ct * hx + st * rx)
            let dz = cph * (ct * hz + st * rz)
            let dy = sph
            let vx = rot[0] * dx + rot[1] * dy + rot[2] * dz
            let vy = rot[3] * dx + rot[4] * dy + rot[5] * dz
            let vz = rot[6] * dx + rot[7] * dy + rot[8] * dz
            let dd = -vz
            if dd <= 0.02 { continue }
            let u = (0.5 + f.ax * vy / dd) * dsw
            let v = (0.5 + f.ay * vx / dd) * dsh
            if u < 0 || u > maxU || v < 0 || v > maxV { continue }
            let idx = rowBase + xi
            cov[idx] = 1
            let eu = min(u, maxU - u)
            let ev = min(v, maxV - v)
            var tu = eu / (dsw * EDGE_U); if tu > 1 { tu = 1 }
            var tv = ev / (dsh * EDGE_V); if tv > 1 { tv = 1 }
            let we = (0.08 + 0.92 * tu * tu * (3 - 2 * tu)) * (0.08 + 0.92 * tv * tv * (3 - 2 * tv))
            let nu = (u / dsw - 0.5) * 2
            let nv = (v / dsh - 0.5) * 2
            let wt = tilt * we / (1 + 1.3 * (nu * nu + nv * nv))
            let ux = Int(u), vy0 = Int(v)
            let ux1 = ux + 1 < sw ? ux + 1 : ux
            let vy1 = vy0 + 1 < sh ? vy0 + 1 : vy0
            let fu = u - Double(ux), fv = v - Double(vy0)
            let p00 = (vy0 * sw + ux) * 4
            let p10 = (vy0 * sw + ux1) * 4
            let p01 = (vy1 * sw + ux) * 4
            let p11 = (vy1 * sw + ux1) * 4
            let w00 = (1 - fu) * (1 - fv)
            let w10 = fu * (1 - fv)
            let w01 = (1 - fu) * fv
            let w11 = fu * fv
            let gw = gain * Float(wt)
            let r = Double(d[p00]) * w00 + Double(d[p10]) * w10 + Double(d[p01]) * w01 + Double(d[p11]) * w11
            let g = Double(d[p00 + 1]) * w00 + Double(d[p10 + 1]) * w10 + Double(d[p01 + 1]) * w01 + Double(d[p11 + 1]) * w11
            let b = Double(d[p00 + 2]) * w00 + Double(d[p10 + 2]) * w10 + Double(d[p01 + 2]) * w01 + Double(d[p11 + 2]) * w11
            sumR[idx] += Float(r) * gw
            sumG[idx] += Float(g) * gw
            sumB[idx] += Float(b) * gw
            sumW[idx] += Float(wt)
          }
        }
      }
    }

    // 가중 평균 + 덮은 픽셀 수
    var covered = 0
    var meanR = 0.0, meanG = 0.0, meanB = 0.0
    var meanN = 0
    for i in 0..<n {
      let o = i * 4
      if cov[i] == 1 {
        let ww = Double(sumW[i])
        if ww > 0 {
          let r = Double(sumR[i]) / ww
          let g = Double(sumG[i]) / ww
          let b = Double(sumB[i]) / ww
          out[o] = UInt8(max(0, min(255, r.rounded())))
          out[o + 1] = UInt8(max(0, min(255, g.rounded())))
          out[o + 2] = UInt8(max(0, min(255, b.rounded())))
          meanR += r; meanG += g; meanB += b; meanN += 1
        } else {
          // 가중치가 0 으로 떨어진 극픽셀 — 관측으로는 남는다
          out[o] = 0; out[o + 1] = 0; out[o + 2] = 0
        }
        out[o + 3] = 255
        covered += 1
      }
    }
    if meanN > 0 { meanR /= Double(meanN); meanG /= Double(meanN); meanB /= Double(meanN) }

    // ── 안 찍힌 천장·바닥(극) 채우기 : 세로 최근접 → 가로 번짐 ──
    let R1 = max(3, W / 36)
    let R2 = max(R1 * 2, W / 9)
    let noData: Int32 = 30000
    let upDist = UnsafeMutablePointer<Int32>.allocate(capacity: n)
    let dCov = UnsafeMutablePointer<Int32>.allocate(capacity: n)
    upDist.initialize(repeating: 0, count: n)
    dCov.initialize(repeating: 0, count: n)
    defer { upDist.deallocate(); dCov.deallocate() }

    for x in 0..<W {
      var yA = -1
      for y in 0..<H {
        let ia = y * W + x
        if cov[ia] == 1 { yA = y; continue }
        if yA >= 0 { upDist[ia] = Int32(y - yA) }
      }
      var yB = -1
      var y = H - 1
      while y >= 0 {
        let ib = y * W + x
        if cov[ib] == 1 { yB = y; y -= 1; continue }
        let ob = ib * 4
        let up = Int(upDist[ib])
        if yB < 0 {
          if up > 0 {
            let oa = ((y - up) * W + x) * 4
            out[ob] = out[oa]; out[ob + 1] = out[oa + 1]; out[ob + 2] = out[oa + 2]; out[ob + 3] = 255
            dCov[ib] = Int32(up)
          } else {
            dCov[ib] = noData
            out[ob] = UInt8(max(0, min(255, meanR))); out[ob + 1] = UInt8(max(0, min(255, meanG))); out[ob + 2] = UInt8(max(0, min(255, meanB))); out[ob + 3] = 255
          }
          y -= 1
          continue
        }
        let obb = (yB * W + x) * 4
        if up == 0 {
          out[ob] = out[obb]; out[ob + 1] = out[obb + 1]; out[ob + 2] = out[obb + 2]; out[ob + 3] = 255
          dCov[ib] = Int32(yB - y)
        } else {
          let dd2 = yB - y
          let oaa = ((y - up) * W + x) * 4
          let tt = Double(up) / Double(up + dd2)
          out[ob] = UInt8(max(0, min(255, Double(out[oaa]) * (1 - tt) + Double(out[obb]) * tt)))
          out[ob + 1] = UInt8(max(0, min(255, Double(out[oaa + 1]) * (1 - tt) + Double(out[obb + 1]) * tt)))
          out[ob + 2] = UInt8(max(0, min(255, Double(out[oaa + 2]) * (1 - tt) + Double(out[obb + 2]) * tt)))
          out[ob + 3] = 255
          dCov[ib] = Int32(min(up, dd2))
        }
        y -= 1
      }
    }

    // 가로 번짐 — 한 줄을 원형(좌우 끝이 이어짐)으로 상자 번짐 3번
    var rowBuf = [Double](repeating: 0, count: W)
    var blurA = [Double](repeating: 0, count: W)
    var blurB = [Double](repeating: 0, count: W)
    var preBuf = [Double](repeating: 0, count: W + 1)
    func boxRow(_ src: [Double], _ r: Int, _ dst: inout [Double]) {
      var sum = 0.0
      preBuf[0] = 0
      for j in 0..<W { sum += src[j]; preBuf[j + 1] = sum }
      let span = Double(2 * r + 1)
      let total = sum
      for j in 0..<W {
        let lo = j - r, hi = j + r
        var val: Double
        if lo < 0 { val = preBuf[hi + 1] + (total - preBuf[W + lo]) }
        else if hi >= W { val = (preBuf[W] - preBuf[lo]) + preBuf[hi - W + 1] }
        else { val = preBuf[hi + 1] - preBuf[lo] }
        dst[j] = val / span
      }
    }
    func smooth(_ t: Double) -> Double { t <= 0 ? 0 : (t >= 1 ? 1 : t * t * (3 - 2 * t)) }
    for y in 0..<H {
      let baseRow = y * W
      var hole = false
      for x in 0..<W { if cov[baseRow + x] == 0 { hole = true; break } }
      if !hole { continue }
      for ch in 0..<3 {
        for x in 0..<W { rowBuf[x] = Double(out[(baseRow + x) * 4 + ch]) }
        boxRow(rowBuf, R1, &blurA); boxRow(blurA, R1, &blurB); boxRow(blurB, R1, &blurA)
        let nearB = blurA
        boxRow(rowBuf, R2, &blurB); boxRow(blurB, R2, &blurA); boxRow(blurA, R2, &blurB)
        let farB = blurB
        for x in 0..<W {
          let ip = baseRow + x
          if cov[ip] == 1 { continue }
          let dc = Double(dCov[ip])
          let t1 = smooth(dc / Double(R1))
          let t2 = smooth(dc / Double(R2))
          let v0 = Double(out[ip * 4 + ch])
          let v1 = v0 * (1 - t1) + nearB[x] * t1
          out[ip * 4 + ch] = UInt8(max(0, min(255, (v1 * (1 - t2) + farB[x] * t2).rounded())))
        }
        // nearB/farB 가 blurA/blurB 배열을 가리키므로 다음 채널 전에 덮어써도 된다 (값은 매번 새로 계산)
        _ = nearB.count
        _ = farB.count
      }
    }

    let result = Array(UnsafeBufferPointer(start: out, count: n * 4))
    return PanoStitchResult(width: W, height: H, rgba: result, coveredPixels: covered, totalPixels: n, framesUsed: frames.count, gains: gains)
  }

  /** 2×2 상자 평균으로 가로·세로 절반(4096×2048 → 2048×1024 공유용) */
  public static func downscaleHalf(_ rgba: [UInt8], width: Int, height: Int) -> (rgba: [UInt8], width: Int, height: Int) {
    let ow = width / 2
    let oh = height / 2
    if ow < 1 || oh < 1 { return (rgba, width, height) }
    var out = [UInt8](repeating: 0, count: ow * oh * 4)
    rgba.withUnsafeBufferPointer { sp in
      let s = sp.baseAddress!
      out.withUnsafeMutableBufferPointer { dp in
        let d = dp.baseAddress!
        for y in 0..<oh {
          let r0 = (y * 2) * width * 4
          let r1 = (y * 2 + 1) * width * 4
          for x in 0..<ow {
            let a = r0 + (x * 2) * 4
            let b = a + 4
            let c = r1 + (x * 2) * 4
            let e = c + 4
            let o = (y * ow + x) * 4
            for ch in 0..<3 {
              let v = (Int(s[a + ch]) + Int(s[b + ch]) + Int(s[c + ch]) + Int(s[e + ch]) + 2) / 4
              d[o + ch] = UInt8(min(255, v))
            }
            d[o + 3] = 255
          }
        }
      }
    }
    return (out, ow, oh)
  }
}
