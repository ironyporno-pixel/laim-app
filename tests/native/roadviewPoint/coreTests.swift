import Foundation

/**
 * WalkPointCaptureCore.swift 호스트 단위 테스트 (Linux/macOS swiftc)
 *   실행: sh tests/native/roadviewPoint/run-core-tests.sh
 *
 *  A. 3링 안내 상태 기계 — 정상 속도(20°/s) 3바퀴 = 30장 · 빠른 회전은 자동 셔터 없음 · 기울기 안 맞으면 안 찍음
 *  B. equirect 스티칭 — 합성 장면(12색 섹터 × 고도 띠)을 3링 30프레임으로 렌더 → 스티칭 → 정답과 비교
 *     (평균 오차 · 이음매 최대 점프 · 덮은 비율) · 4096×2048 크기·시간
 *  C. 노출이 다른 프레임도 밝기 맞춤 후 이음매가 낮다 · downscaleHalf
 */

var failures = 0
func check(_ cond: Bool, _ msg: String) {
  if cond { print("ok   - \(msg)") } else { print("FAIL - \(msg)"); failures += 1 }
}

/* ───────── A. 안내 상태 기계 ───────── */

func testGuide() {
  var e = PointGuideEngine()
  e.beginPoint(seq: 1, yawDeg: 10)
  var t = 0.0
  var captured: [(Double, Int, Double)] = [] // (time, ring, yaw)
  var yaw = 10.0
  let rings = PointGuideConst.rings
  // 세 링: 시작 기울기에서 목표 기울기까지 1.0초에 걸쳐 기울이고, 그 뒤 20°/s 로 한 바퀴(18초)
  for ring in 0..<rings.count {
    let fromPitch = ring == 0 ? 0.0 : rings[ring - 1].pitchDeg
    let toPitch = rings[ring].pitchDeg
    // 기울이는 1초 (링 전환 때만 — 첫 링은 이미 가운데)
    if ring > 0 {
      for k in 0..<60 {
        t += 1.0 / 60.0
        let a = Double(k + 1) / 60.0
        let p = fromPitch + (toPitch - fromPitch) * a
        let (_, c) = e.update(time: t, yawDeg: yaw, pitchDeg: p, trackingOK: true)
        if c { captured.append((t, ring, yaw)) }
      }
    }
    // 20°/s 로 한 바퀴 + 살짝 (18.3초) — 그 사이 10장이 36° 마다 찍혀야 한다
    let steps = Int((366.0 / 20.0) * 60)
    for _ in 0..<steps {
      t += 1.0 / 60.0
      yaw += 20.0 / 60.0
      let (_, c) = e.update(time: t, yawDeg: yaw, pitchDeg: toPitch, trackingOK: true)
      if c { captured.append((t, ring, yaw)) }
    }
  }
  check(captured.count == 30, "정상 속도 3링 → 자동 셔터 30장 (실제 \(captured.count))")
  let perRing = (0..<3).map { r in captured.filter { $0.1 == r }.count }
  check(perRing == [10, 10, 10], "링마다 10장 (\(perRing))")
  let midTimes = captured.filter { $0.1 == 0 }.map { $0.0 }
  if midTimes.count >= 10, let a = midTimes.first, let b = midTimes.last {
    let dur = b - a
    check(dur > 14 && dur < 21, "가운데 링 9칸 걸린 시간 \(String(format: "%.1f", dur))초 (15~20초 목표)")
  }
  check(e.isDone || e.snapshot.state == "point_done", "세 바퀴 뒤 상태 point_done (\(e.snapshot.state))")

  // 빠른 회전(150°/s)은 자동 셔터가 거의 없다
  var fast = PointGuideEngine()
  fast.beginPoint(seq: 1, yawDeg: 0)
  var ft = 0.0, fy = 0.0, fcap = 0
  for _ in 0..<(60 * 3) {
    ft += 1.0 / 60.0
    fy += 150.0 / 60.0
    let (_, c) = fast.update(time: ft, yawDeg: fy, pitchDeg: 0, trackingOK: true)
    if c { fcap += 1 }
  }
  check(fcap <= 1, "150°/s 로 빠르게 돌면 자동 셔터는 처음 1장뿐 (\(fcap)장) — 천천히 안내")

  // 기울기가 안 맞으면(위 링인데 0°) 찍지 않는다
  var tilt = PointGuideEngine()
  tilt.beginPoint(seq: 1, yawDeg: 0)
  var tt = 0.0, ty = 0.0, tcap = 0
  var states = Set<String>()
  for _ in 0..<(60 * 20) {
    tt += 1.0 / 60.0
    ty += 20.0 / 60.0
    let (s, c) = tilt.update(time: tt, yawDeg: ty, pitchDeg: 0, trackingOK: true)
    states.insert(s.state)
    if c { tcap += 1 }
  }
  check(tcap == 10, "기울기 0° 로 계속 돌면 가운데 링 10장에서 멈춤 (\(tcap)장)")
  check(tilt.snapshot.state == "pitch" || tilt.snapshot.state == "ring_done", "다음 링은 기울기 안내 상태 (\(tilt.snapshot.state))")

  // 손 셔터(forceCapture) — 자동 셔터가 안 거는 빠른 회전에서도 링당 10장을 채우면 링이 넘어간다
  var man = PointGuideEngine()
  man.beginPoint(seq: 5, yawDeg: 0)
  var forced = 0
  for _ in 0..<30 { if man.forceCapture() { forced += 1 } }
  check(forced == 30 && man.snapshot.state == "point_done", "손 셔터 30번 → 3링 완료 (\(forced)장 · \(man.snapshot.state))")
  check(!man.forceCapture(), "끝난 뒤에는 손 셔터도 안 찍는다")

  // 추적 끊김 → limited, 안 찍음
  var lim = PointGuideEngine()
  lim.beginPoint(seq: 2, yawDeg: 0)
  let (s1, c1) = lim.update(time: 0.1, yawDeg: 0, pitchDeg: 0, trackingOK: false)
  check(s1.state == "limited" && !c1, "추적 끊김이면 limited · 안 찍음")

  // 손으로 찍을 때의 각도 안내 — 목표까지 오른쪽 남은 각도
  var aim = PointGuideEngine()
  aim.beginPoint(seq: 3, yawDeg: 0)
  _ = aim.update(time: 0.1, yawDeg: 0, pitchDeg: 0, trackingOK: true) // 첫 장
  let (s2, _) = aim.update(time: 0.6, yawDeg: 5, pitchDeg: 0, trackingOK: true)
  check(s2.targetDeltaDeg > 25 && s2.targetDeltaDeg < 36, "첫 장 뒤 목표까지 오른쪽 남은 각도 \(String(format: "%.1f", s2.targetDeltaDeg))°")
  check(s2.hint.contains("오른쪽"), "오른쪽으로 돌라고 안내 (\(s2.hint))")
}

/* ───────── B. 합성 장면 스티칭 ───────── */

func rotArkit(_ headingDeg: Double, _ pitchDeg: Double) -> [Double] {
  let h = headingDeg * Double.pi / 180
  let p = pitchDeg * Double.pi / 180
  let f = [sin(h) * cos(p), sin(p), -cos(h) * cos(p)]
  let c2 = f.map { -$0 }
  let c1 = [cos(h), 0.0, sin(h)]
  let up0 = [-sin(h) * sin(p), cos(p), cos(h) * sin(p)]
  let c0 = up0.map { -$0 }
  return [c0[0], c0[1], c0[2], c1[0], c1[1], c1[2], c2[0], c2[1], c2[2]]
}

/// 정답 장면 — 12색 섹터(30°마다) × 고도 띠(바닥 < −40 · 천장 > 40) + 가늘은 세로 무늬
func sceneColor(_ thetaDeg: Double, _ phiDeg: Double) -> (Double, Double, Double) {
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

/// 매끄러운 장면 — 이음매(프레임 경계) 점프를 재는 용도 (모서리·끊김이 없어 픽셀 차이가 곧 이음매)
func smoothScene(_ thetaDeg: Double, _ phiDeg: Double) -> (Double, Double, Double) {
  let a = thetaDeg * Double.pi / 180
  let e = phiDeg * Double.pi / 180
  let r = 128 + 82 * sin(2 * a) * cos(e) + 28 * cos(5 * a + 2 * e)
  let g = 128 + 72 * sin(3 * a + 1.0) * cos(e) + 24 * sin(7 * a - e)
  let b = 128 + 60 * cos(2 * a - e) + 30 * sin(4 * a + e)
  return (max(0, min(255, r)), max(0, min(255, g)), max(0, min(255, b)))
}

/// 거의 균일한 회색 장면 — 노출 맞춤만 따로 재는 용도 (내용 밝기 차이를 없앤다)
func uniformColor(_ thetaDeg: Double, _ phiDeg: Double) -> (Double, Double, Double) {
  let v = 150.0 + 10.0 * sin(thetaDeg * Double.pi / 180 * 12) + 6.0 * sin(phiDeg * Double.pi / 180 * 4)
  return (v, v, v)
}

/// 한 프레임 렌더 — 저장된 세로 프레임 정규 좌표 (u=0.5+ax·vy/d, v=0.5+ay·vx/d) 의 역
func renderFrame(rot: [Double], ax: Double, ay: Double, fw: Int, fh: Int, bright: Double = 1.0,
                 scene: (Double, Double) -> (Double, Double, Double) = sceneColor) -> [UInt8] {
  var px = [UInt8](repeating: 0, count: fw * fh * 4)
  let c0 = (rot[0], rot[1], rot[2])
  let c1 = (rot[3], rot[4], rot[5])
  let c2 = (rot[6], rot[7], rot[8])
  for v in 0..<fh {
    let vn = (Double(v) + 0.5) / Double(fh) - 0.5
    for u in 0..<fw {
      let un = (Double(u) + 0.5) / Double(fw) - 0.5
      let vx = vn / ay      // 카메라 X (세로 화면 아래)
      let vy = un / ax      // 카메라 Y (세로 화면 오른쪽)
      let vz = -1.0
      let dx = c0.0 * vx + c1.0 * vy + c2.0 * vz
      let dy = c0.1 * vx + c1.1 * vy + c2.1 * vz
      let dz = c0.2 * vx + c1.2 * vy + c2.2 * vz
      let len = (dx * dx + dy * dy + dz * dz).squareRoot()
      let theta = atan2(dx, -dz) * 180 / Double.pi
      let phi = asin(max(-1, min(1, dy / len))) * 180 / Double.pi
      let col = scene(theta, phi)
      let o = (v * fw + u) * 4
      px[o] = UInt8(max(0, min(255, (col.0 * bright).rounded())))
      px[o + 1] = UInt8(max(0, min(255, (col.1 * bright).rounded())))
      px[o + 2] = UInt8(max(0, min(255, (col.2 * bright).rounded())))
      px[o + 3] = 255
    }
  }
  return px
}

func makeRingFrames(fw: Int = 360, fh: Int = 480, brightByRing: [Double] = [1, 1, 1],
                    scene: (Double, Double) -> (Double, Double, Double) = sceneColor) -> [PanoStitchFrame] {
  let ax = 1560.0 / 1440.0
  let ay = 1560.0 / 1920.0
  var frames: [PanoStitchFrame] = []
  var idx = 0
  for (ring, pitch) in [0.0, 47.0, -50.0].enumerated() {
    for k in 0..<10 {
      let heading = Double(k) * 36.0 + Double(ring) * 11.0 // 링마다 시작 방위가 조금 다르다 (기울이는 동안 흔들림)
      let rot = rotArkit(heading, pitch)
      idx += 1
      let px = renderFrame(rot: rot, ax: ax, ay: ay, fw: fw, fh: fh, bright: brightByRing[ring], scene: scene)
      frames.append(PanoStitchFrame(index: idx, rot: rot, ax: ax, ay: ay, width: fw, height: fh, rgba: px))
    }
  }
  return frames
}

func compare(pano: PanoStitchResult, label: String, scene: (Double, Double) -> (Double, Double, Double) = smoothScene) -> (mae: Double, p99: Double, maxErr: Double, seamJump: Double, coveredPct: Double) {
  let W = pano.width, H = pano.height
  var sumErr = 0.0
  var n = 0
  var errs: [Double] = []
  var seamMax = 0.0
  for y in 0..<H {
    let phi = (0.5 - (Double(y) + 0.5) / Double(H)) * 180
    var prevLum: Double? = nil
    for x in 0..<W {
      let theta = (Double(x) + 0.5) / Double(W) * 360
      let truth = scene(theta, phi)
      let o = (y * W + x) * 4
      let r = Double(pano.rgba[o]), g = Double(pano.rgba[o + 1]), b = Double(pano.rgba[o + 2])
      let e = (abs(r - truth.0) + abs(g - truth.1) + abs(b - truth.2)) / 3
      if abs(phi) < 74 {   // 극(천장·바닥 구멍 채움) 밖만 — 3링이 실제로 덮은 영역
        sumErr += e; n += 1
        if x % 7 == 0 { errs.append(e) }
      }
      // 이음매 점프: 이웃 픽셀 사이 밝기 차 — 정답도 같은 계산을 해서 얼마나 더 튀는지 본다
      let lum = 0.299 * r + 0.587 * g + 0.114 * b
      if let pv = prevLum, abs(phi) < 74 {
        let jump = abs(lum - pv)
        let t1 = scene((Double(x) + 0.5) / Double(W) * 360, phi)
        let t0 = scene((Double(x) - 0.5) / Double(W) * 360, phi)
        let tJump = abs((0.299 * t1.0 + 0.587 * t1.1 + 0.114 * t1.2) - (0.299 * t0.0 + 0.587 * t0.1 + 0.114 * t0.2))
        let excess = jump - tJump
        if excess > seamMax { seamMax = excess }
      }
      prevLum = lum
    }
  }
  errs.sort()
  let p99 = errs.isEmpty ? 0 : errs[Int(Double(errs.count - 1) * 0.99)]
  let mae = n > 0 ? sumErr / Double(n) : 999
  let covPct = 100.0 * Double(pano.coveredPixels) / Double(max(1, pano.totalPixels))
  print("     [\(label)] \(W)×\(H) MAE \(String(format: "%.2f", mae)) · p99 \(String(format: "%.2f", p99)) · 이음매 최대 초과점프 \(String(format: "%.1f", seamMax)) · 덮음 \(String(format: "%.1f", covPct))%")
  return (mae, p99, seamMax, seamMax, covPct)
}

func testStitch() {
  let frames = makeRingFrames(brightByRing: [1.0, 1.0, 1.0], scene: smoothScene)
  // 1024×512 정밀 비교 (매끄러운 장면 — 모서리 없이 이음매만 본다 · 노출 맞춤 끔)
  let t0 = Date()
  let p1 = PanoStitchCore.stitch(frames: frames, width: 1024, height: 512, hx: 0, hz: -1, adjustExposure: false)
  let ms1 = Date().timeIntervalSince(t0) * 1000
  let m1 = compare(pano: p1, label: "1024×512 (노출 맞춤 끔)")
  print(String(format: "     스티칭 시간 %.0f ms (30프레임 360×480)", ms1))
  check(p1.width == 1024 && p1.height == 512 && p1.rgba.count == 1024 * 512 * 4, "출력 크기 1024×512 RGBA")
  check(m1.mae < 4.0, "평균 색 오차 < 4 / 255 (\(String(format: "%.2f", m1.mae)))")
  check(m1.p99 < 12.0, "p99 오차 < 12 / 255 (\(String(format: "%.2f", m1.p99)))")
  check(m1.seamJump < 12.0, "이음매 초과 점프 < 12 / 255 (\(String(format: "%.1f", m1.seamJump)))")
  check(m1.coveredPct > 85.0 && m1.coveredPct < 93.0, "프레임이 덮은 비율 85~93% (극 구멍 제외 — \(String(format: "%.1f", m1.coveredPct))%)")
  // 덮인 비율이 낮은 만큼은 천장·바닥 극뿐 — 채워진 픽셀에 검은 구멍(0,0,0)이 없다
  var dark = 0
  for i in stride(from: 0, to: p1.rgba.count, by: 4) {
    if p1.rgba[i] == 0 && p1.rgba[i + 1] == 0 && p1.rgba[i + 2] == 0 { dark += 1 }
  }
  check(dark == 0, "검은 구멍(미채움) 픽셀 0 (실제 \(dark))")
  // 극(천장) 채움 — 관측 경계(φ≈78.6°, 512행이면 y≈33) 바로 위 꼭대기 줄이 그 행 색과 크게 다르지 않다 (번짐이 이어짐)
  var topDiff = 0.0
  let edgeRow = Int((0.5 - 78.0 / 180.0) * 512)
  for x in 0..<1024 {
    let o0 = x * 4
    let o1 = (edgeRow * 1024 + x) * 4
    topDiff += (abs(Double(p1.rgba[o0]) - Double(p1.rgba[o1])) + abs(Double(p1.rgba[o0 + 1]) - Double(p1.rgba[o1 + 1])) + abs(Double(p1.rgba[o0 + 2]) - Double(p1.rgba[o1 + 2]))) / 3
  }
  topDiff /= 1024
  print(String(format: "     천장 극 채움 — 꼭대기 줄과 관측 경계(행 %d) 색 차이 %.1f / 255", edgeRow, topDiff))
  check(topDiff < 24, "천장 극이 번짐으로 이어진다 (평균 차이 < 24)")

  // 모서리가 있는 장면(12색 섹터)으로도 기하 정합 확인 — 평균 오차만
  let hf = makeRingFrames(brightByRing: [1.0, 1.0, 1.0], scene: sceneColor)
  let ph = PanoStitchCore.stitch(frames: hf, width: 1024, height: 512, hx: 0, hz: -1, adjustExposure: false)
  let mh = compare(pano: ph, label: "1024×512 12색 섹터 장면", scene: sceneColor)
  check(mh.mae < 6.0, "섹터 장면 평균 오차 < 6 (\(String(format: "%.2f", mh.mae)))")

  // 노출 맞춤 — 거의 균일한 회색 장면 + 링마다 다른 노출(1.0 / 0.78 / 1.28)
  let uframes = makeRingFrames(brightByRing: [1.0, 0.85, 1.15], scene: uniformColor)
  func uniformErr(_ p: PanoStitchResult) -> Double {
    var s = 0.0; var n = 0
    for y in 128..<384 { for x in 0..<1024 {
      let phi = (0.5 - (Double(y) + 0.5) / 512) * 180
      let theta = (Double(x) + 0.5) / 1024 * 360
      let t = uniformColor(theta, phi); let o = (y * 1024 + x) * 4
      s += (abs(Double(p.rgba[o]) - t.0) + abs(Double(p.rgba[o + 1]) - t.1) + abs(Double(p.rgba[o + 2]) - t.2)) / 3; n += 1 } }
    return s / Double(n)
  }
  let pOn = PanoStitchCore.stitch(frames: uframes, width: 1024, height: 512, hx: 0, hz: -1, adjustExposure: true)
  let pOff = PanoStitchCore.stitch(frames: uframes, width: 1024, height: 512, hx: 0, hz: -1, adjustExposure: false)
  let eOn = uniformErr(pOn), eOff = uniformErr(pOff)
  print(String(format: "     노출 맞춤 — 켬 MAE %.2f · 끔 MAE %.2f", eOn, eOff))
  check(eOn < eOff * 0.6, "노출 맞춤이 프레임 간 밝기 차이를 줄인다 (\(String(format: "%.2f", eOn)) < 0.6×\(String(format: "%.2f", eOff)))")
  check(pOn.gains.contains(where: { $0 > 1.05 }) && pOn.gains.contains(where: { $0 < 0.95 }), "프레임별 gain 이 0.85~1.2 안에서 계산됨")
  check(eOn < 6.0, "노출 맞춤 후 평균 오차 < 6 (\(String(format: "%.2f", eOn)))")

  // 4096×2048 실해상도 — 크기·시간·오차
  let t1 = Date()
  let full = PanoStitchCore.stitch(frames: frames, width: 4096, height: 2048, hx: 0, hz: -1, adjustExposure: false)
  let msFull = Date().timeIntervalSince(t1) * 1000
  print(String(format: "     [4096×2048] %.0f ms · %d bytes · 덮음 %.1f%%", msFull, full.rgba.count, 100.0 * Double(full.coveredPixels) / Double(full.totalPixels)))
  check(full.width == 4096 && full.height == 2048 && full.rgba.count == 4096 * 2048 * 4, "4096×2048 RGBA 출력")
  check(full.coveredPixels > full.totalPixels * 85 / 100, "4096×2048 덮은 비율 > 85%")
  var s = 0.0, n = 0
  var y = 205
  while y < 1844 {
    var x = 13
    while x < 4096 {
      let phi = (0.5 - (Double(y) + 0.5) / 2048) * 180
      if abs(phi) < 74 {
        let theta = (Double(x) + 0.5) / 4096 * 360
        let truth = smoothScene(theta, phi)
        let o = (y * 4096 + x) * 4
        s += (abs(Double(full.rgba[o]) - truth.0) + abs(Double(full.rgba[o + 1]) - truth.1) + abs(Double(full.rgba[o + 2]) - truth.2)) / 3
        n += 1
      }
      x += 31
    }
    y += 37
  }
  let maeFull = s / Double(n)
  print(String(format: "     [4096×2048 표본 %d점] MAE %.2f", n, maeFull))
  check(maeFull < 6.0, "4096×2048 평균 오차 < 6 (\(String(format: "%.2f", maeFull)))")

  // 2×2 축소 → 2048×1024 공유용
  let half = PanoStitchCore.downscaleHalf(full.rgba, width: 4096, height: 2048)
  check(half.width == 2048 && half.height == 1024 && half.rgba.count == 2048 * 1024 * 4, "공유용 축소본 2048×1024")
  let ox = 500, oy = 100
  let ha = (oy * 2048 + ox) * 4
  let fa0 = ((oy * 2) * 4096 + ox * 2) * 4
  let sr = (Int(full.rgba[fa0]) + Int(full.rgba[fa0 + 4]) + Int(full.rgba[fa0 + 4096 * 4]) + Int(full.rgba[fa0 + 4096 * 4 + 4]) + 2) / 4
  check(abs(Int(half.rgba[ha]) - sr) <= 1, "downscaleHalf 2×2 평균")

  // 다른 정면(hx=1,hz=0 — 월드 +X) — 장면이 그 방위만큼 돌아가야 맞는다
  let outX = PanoStitchCore.stitch(frames: frames, width: 512, height: 256, hx: 1, hz: 0, adjustExposure: false)
  var s2 = 0.0, n2 = 0
  for yy in 30..<226 {
    for xx in 0..<512 {
      let phi = (0.5 - (Double(yy) + 0.5) / 256) * 180
      if abs(phi) >= 62 { continue }
      let theta = ((Double(xx) + 0.5) / 512 * 360) + 90
      let truth = smoothScene(theta, phi)
      let o = (yy * 512 + xx) * 4
      s2 += (abs(Double(outX.rgba[o]) - truth.0) + abs(Double(outX.rgba[o + 1]) - truth.1) + abs(Double(outX.rgba[o + 2]) - truth.2)) / 3
      n2 += 1
    }
  }
  let maeX = s2 / Double(n2)
  check(maeX < 6.0, "정면을 월드 +X 로 바꾸면 장면이 그만큼 돌아간다 (MAE \(String(format: "%.2f", maeX)))")
}

/* ───────── 실행 ───────── */

testGuide()
testStitch()
if failures > 0 {
  print("FAILED \(failures)")
  exit(1)
}
print("ALL PASS")
