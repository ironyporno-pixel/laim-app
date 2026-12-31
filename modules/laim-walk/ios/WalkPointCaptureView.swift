import ExpoModulesCore
import UIKit
import ARKit
import SceneKit
import AVFoundation
import CoreImage
import QuartzCore
import simd

/**
 * WalkPointCaptureView — 「지점 360° 로드뷰」 촬영 화면 (빌드 35 · 지점 모드)
 *
 *  한 지점에서 제자리에서 세 바퀴(가운데 0° · 위 +47° · 아래 −50°)를 돌며 바퀴마다 36° 마다 한 장(10장)을
 *  자동으로 찍는다. 프레임마다 ARKit 4×4 자세(pose)·intrinsics·위치·높이·링을 path.json 에 남기고,
 *  프레임 JPEG(세로 · 긴 변 1920)는 frames/frame_0001.jpg … 로 쌓는다.
 *
 *  · 안내 상태 기계·자동 셔터 판정은 WalkPointCaptureCore.PointGuideEngine (호스트 Swift 로 검증)
 *  · 스티칭은 이 뷰가 아니라 모듈 함수 stitchRoadviewPanorama(dir, jobJson) → WalkPointStitcher 가 한다
 *  · JS 이벤트:
 *      onPointStatus — { state: running|denied|unsupported|stopped|frame|point_done|frame_failed, … }
 *      onPoint       — 10Hz 안내 스냅숏 { state, seq, ring, ringLabel, ringFrames, ringTotal, turnDeg,
 *                       targetDeltaDeg, hasTarget, pitchDeg, pitchTargetDeg, pitchDeltaDeg, ready, speed,
 *                       tracking, hint, frames, pointsDone, distance, ar }
 *  · JS 메서드(AsyncFunction · promise): startSession(maxEdge, quality) · beginPoint() · captureNow() ·
 *      finishPoint() · redoPoint() · stopSession()
 *  · prop: active(Bool) — 카메라 세션 시작/정지
 *
 *  이 파일은 Xcode 가 없어 컴파일 검증을 못 하므로 iOS 16 공개 API 만 보수적으로 쓴다.
 */
final class WalkPointCaptureView: ExpoView, ARSessionDelegate {
  let onPoint = EventDispatcher()
  let onPointStatus = EventDispatcher()

  private let arView = ARSCNView(frame: .zero)
  private let ciContext = CIContext(options: nil)
  private let saveQueue = DispatchQueue(label: "kr.co.laim.point.save", qos: .userInitiated)
  private let fileManager = FileManager.default

  private var active = false
  private var arRunning = false

  private var sessionDir: URL?
  private var framesDir: URL?
  private var maxEdge: CGFloat = 1920
  private var quality: CGFloat = 0.86
  private var sessionStart = CACurrentMediaTime()

  private var engine = PointGuideEngine()
  private var pointRunning = false
  private var currentSeq = 0
  private var saving = false
  private var capturedCount = 0
  private var pathEntries: [[String: Any]] = []
  private var nodeEntries: [[String: Any]] = []
  private var nodeSums: [Int: (x: Double, y: Double, z: Double, n: Int)] = [:]
  private var lastGuideEmit: TimeInterval = 0

  // MARK: - init

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    backgroundColor = .black
    arView.frame = bounds
    arView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    arView.automaticallyUpdatesLighting = false
    arView.autoenablesDefaultLighting = false
    arView.isUserInteractionEnabled = false
    arView.session.delegate = self
    addSubview(arView)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    arView.frame = bounds
  }

  deinit {
    arView.session.pause()
  }

  // MARK: - JS prop

  func setActive(_ value: Bool) {
    guard value != active else { return }
    active = value
    if value {
      requestCameraThenStart()
    } else {
      pointRunning = false
      arView.session.pause()
      arRunning = false
      onPointStatus(["state": "stopped"])
    }
  }

  private func requestCameraThenStart() {
    guard ARWorldTrackingConfiguration.isSupported else {
      onPointStatus(["state": "unsupported"])
      return
    }
    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .authorized:
      startARSession()
    case .notDetermined:
      AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
        DispatchQueue.main.async {
          guard let self = self else { return }
          if granted && self.active {
            self.startARSession()
          } else {
            self.onPointStatus(["state": "denied"])
          }
        }
      }
    default:
      onPointStatus(["state": "denied"])
    }
  }

  private func startARSession() {
    guard active else { return }
    let config = ARWorldTrackingConfiguration()
    config.worldAlignment = .gravity
    config.planeDetection = []
    config.isLightEstimationEnabled = false
    config.environmentTexturing = .none
    arView.session.run(config, options: [.resetTracking, .removeExistingAnchors])
    arRunning = true
    sessionStart = CACurrentMediaTime()
    onPointStatus(["state": "running", "mode": "ar"])
  }

  // MARK: - 세션 (JS AsyncFunction ⇒ 메인 스레드에서 불린다)

  func startSession(maxEdge: Double, quality: Double, promise: Promise) {
    guard arRunning else {
      promise.resolve(["ok": false, "reason": "not_running"])
      return
    }
    let base = (try? fileManager.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)) ?? fileManager.temporaryDirectory
    let sid = "roadview-\(Int(Date().timeIntervalSince1970 * 1000))"
    let dir = base.appendingPathComponent("laim-walk", isDirectory: true).appendingPathComponent(sid, isDirectory: true)
    let fdir = dir.appendingPathComponent("frames", isDirectory: true)
    do {
      try fileManager.createDirectory(at: fdir, withIntermediateDirectories: true)
    } catch {
      promise.resolve(["ok": false, "reason": "dir_failed"])
      return
    }
    sessionDir = dir
    framesDir = fdir
    self.maxEdge = CGFloat(max(960, min(2000, maxEdge)))
    self.quality = CGFloat(max(0.5, min(0.95, quality)))
    capturedCount = 0
    pathEntries = []
    nodeEntries = []
    nodeSums = [:]
    currentSeq = 0
    pointRunning = false
    saving = false
    engine = PointGuideEngine()
    sessionStart = CACurrentMediaTime()
    lastGuideEmit = 0
    promise.resolve(["ok": true, "dir": dir.path, "framesDir": fdir.path, "mode": "ar"])
  }

  func beginPoint(promise: Promise) {
    guard arRunning else {
      promise.resolve(["ok": false, "reason": "not_running"])
      return
    }
    guard sessionDir != nil else {
      promise.resolve(["ok": false, "reason": "no_session"])
      return
    }
    guard !pointRunning else {
      promise.resolve(["ok": false, "reason": "busy", "seq": currentSeq])
      return
    }
    guard let frame = arView.session.currentFrame else {
      promise.resolve(["ok": false, "reason": "no_frame"])
      return
    }
    let (yaw, _) = WalkPointCaptureView.cameraAngles(frame.camera.transform)
    currentSeq += 1
    engine.beginPoint(seq: currentSeq, yawDeg: yaw)
    nodeSums[currentSeq] = (0, 0, 0, 0)
    pointRunning = true
    emitGuide(force: true)
    promise.resolve(["ok": true, "seq": currentSeq])
  }

  /// 손 셔터 — 지금 한 장 더 찍는다
  func captureNow(promise: Promise) {
    guard pointRunning, !saving, let frame = arView.session.currentFrame else {
      promise.resolve(["ok": false, "reason": saving ? "busy" : "not_capturing"])
      return
    }
    let ok = engine.forceCapture()
    if ok {
      captureFrame(frame, snap: engine.snapshot, kind: "manual")
      if engine.snapshot.state == "point_done" { finalizePoint() }
      emitGuide(force: true)
    }
    promise.resolve(["ok": ok, "seq": currentSeq, "state": engine.snapshot.state])
  }

  /// 이 지점을 여기서 끝낸다 (세 바퀴를 다 채우지 않았어도)
  func finishPoint(promise: Promise) {
    guard pointRunning else {
      promise.resolve(["ok": false, "reason": "not_capturing"])
      return
    }
    finalizePoint()
    promise.resolve(["ok": true, "seq": currentSeq])
  }

  /// 방금 찍은 지점을 지운다 (다시 찍기) — 다음 beginPoint 가 같은 번호를 다시 쓴다
  func redoPoint(promise: Promise) {
    guard sessionDir != nil, !saving else {
      promise.resolve(["ok": false, "reason": "busy"])
      return
    }
    let seq = currentSeq
    let indices = pathEntries.filter { ($0["node"] as? Int) == seq }.compactMap { $0["i"] as? Int }
    pathEntries.removeAll { ($0["node"] as? Int) == seq }
    nodeEntries.removeAll { ($0["seq"] as? Int) == seq }
    nodeSums[seq] = nil
    capturedCount = max(0, capturedCount - indices.count)
    if let fdir = framesDir {
      for i in indices {
        let url = fdir.appendingPathComponent(String(format: "frame_%04d.jpg", i))
        try? fileManager.removeItem(at: url)
      }
    }
    pointRunning = false
    if currentSeq == seq { currentSeq = max(0, seq - 1) }
    engine = PointGuideEngine()
    // 이전 지점(있다면)은 이미 찍었으므로 다음 beginPoint 가 그 다음 번호로 이어 간다
    emitGuide(force: true)
    promise.resolve(["ok": true, "removed": indices.count])
  }

  func stopSession(promise: Promise) {
    if saving {
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak self] in
        self?.stopSession(promise: promise)
      }
      return
    }
    pointRunning = false
    arView.session.pause()
    arRunning = false
    let dir = sessionDir
    if let dir = dir {
      let pathObj: [String: Any] = [
        "version": 1,
        "unit": "m",
        "kind": "roadview-point",
        "mode": "point",
        "lens": "wide",
        "zoom": 1.0,
        "world": ["hx": 0, "hz": -1],
        "arFrames": pathEntries.count,
        "frames": pathEntries.count,
        "nodes": nodeEntries,
        "poses": pathEntries,
      ]
      if let data = try? JSONSerialization.data(withJSONObject: pathObj, options: []) {
        try? data.write(to: dir.appendingPathComponent("path.json"), options: .atomic)
      }
    }
    emitGuide(force: true)
    onPointStatus(["state": "stopped", "points": nodeEntries.count, "frames": pathEntries.count])
    promise.resolve([
      "ok": true,
      "dir": dir?.path ?? "",
      "path": dir?.appendingPathComponent("path.json").absoluteString ?? "",
      "count": pathEntries.count,
      "points": nodeEntries.count,
    ])
  }

  // MARK: - ARSessionDelegate

  func session(_ session: ARSession, didUpdate frame: ARFrame) {
    guard active, arRunning else { return }
    let t = frame.timestamp - sessionStart
    let (yaw, pitch) = WalkPointCaptureView.cameraAngles(frame.camera.transform)
    var trackingOK = true
    if case .normal = frame.camera.trackingState {
      trackingOK = true
    } else {
      trackingOK = false
    }
    guard pointRunning, !saving else {
      emitGuide(force: false)
      return
    }
    let (snap, shouldCapture) = engine.update(time: t, yawDeg: yaw, pitchDeg: pitch, trackingOK: trackingOK)
    if shouldCapture {
      captureFrame(frame, snap: snap, kind: "point")
    }
    if snap.state == "point_done" {
      finalizePoint()
    }
    emitGuide(force: false)
  }

  func session(_ session: ARSession, didFailWithError error: Error) {
    onPointStatus(["state": "failed", "message": error.localizedDescription])
  }

  // MARK: - 촬영 · 저장

  private func captureFrame(_ frame: ARFrame, snap: PointGuideSnapshot, kind: String) {
    guard let fdir = framesDir, !saving else { return }
    saving = true
    let index = capturedCount + 1
    let c = frame.camera.transform.columns.3
    let (yaw, pitch) = WalkPointCaptureView.cameraAngles(frame.camera.transform)
    let entry: [String: Any] = [
      "i": index,
      "node": currentSeq,
      "ring": snap.ring,
      "t": Double(frame.timestamp - sessionStart),
      "px": Double(c.x),
      "py": Double(c.y),
      "pz": Double(c.z),
      "m": WalkPointCaptureView.matrixArray(frame.camera.transform),
      "intrinsics": WalkPointCaptureView.matrix3Array(frame.camera.intrinsics),
      "imageWidth": Double(frame.camera.imageResolution.width),
      "imageHeight": Double(frame.camera.imageResolution.height),
      "lens": "wide",
      "zoom": 1.0,
      "yaw": yaw,
      "pitch": pitch,
      "capture": kind,
    ]
    let pixelBuffer = frame.capturedImage
    let maxEdge = self.maxEdge
    let quality = self.quality
    let seq = currentSeq
    let px = Double(c.x), py = Double(c.y), pz = Double(c.z)
    let ring = snap.ring
    saveQueue.async { [weak self] in
      guard let self = self else { return }
      let ok = self.writeJPEG(pixelBuffer: pixelBuffer, dir: fdir, index: index, maxEdge: maxEdge, quality: quality)
      DispatchQueue.main.async {
        self.saving = false
        guard ok else {
          self.onPointStatus(["state": "frame_failed", "index": index])
          return
        }
        self.pathEntries.append(entry)
        self.capturedCount += 1
        if var s = self.nodeSums[seq] {
          s.x += px
          s.y += py
          s.z += pz
          s.n += 1
          self.nodeSums[seq] = s
        }
        self.onPointStatus([
          "state": "frame",
          "seq": seq,
          "index": index,
          "ring": ring,
          "count": self.capturedCount,
        ])
      }
    }
  }

  private func finalizePoint() {
    guard pointRunning else { return }
    pointRunning = false
    let seq = currentSeq
    let frames = pathEntries.filter { ($0["node"] as? Int) == seq }.compactMap { $0["i"] as? Int }
    if let sum = nodeSums[seq], sum.n > 0 {
      nodeEntries.append([
        "seq": seq,
        "cx": sum.x / Double(sum.n),
        "cy": sum.y / Double(sum.n),
        "cz": sum.z / Double(sum.n),
        "frames": frames,
        "framesCount": frames.count,
      ])
    }
    engine.idle()
    onPointStatus(["state": "point_done", "seq": seq, "frames": frames.count, "points": nodeEntries.count])
    emitGuide(force: true)
  }

  private func writeJPEG(pixelBuffer: CVPixelBuffer, dir: URL, index: Int, maxEdge: CGFloat, quality: CGFloat) -> Bool {
    // ARKit 프레임은 가로 방향 → 세로로 세워 .right(90° CW) — 기존 걷기 스캔(WalkCaptureView)과 같은 규약
    let ci = CIImage(cvPixelBuffer: pixelBuffer).oriented(.right)
    let ext = ci.extent
    let longest = max(ext.width, ext.height)
    let scale = longest > maxEdge ? maxEdge / longest : 1.0
    let scaled = ci.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
    let rect = scaled.extent
    guard let cg = ciContext.createCGImage(scaled, from: rect) else { return false }
    let image = UIImage(cgImage: cg)
    guard let data = image.jpegData(compressionQuality: quality) else { return false }
    let url = dir.appendingPathComponent(String(format: "frame_%04d.jpg", index))
    do {
      try data.write(to: url, options: .atomic)
      return true
    } catch {
      return false
    }
  }

  // MARK: - 안내 이벤트

  private func emitGuide(force: Bool) {
    let now = CACurrentMediaTime()
    if !force && now - lastGuideEmit < 0.1 { return }
    lastGuideEmit = now
    let s = engine.snapshot
    var dist = 0.0
    if let last = nodeEntries.last,
       let lx = last["cx"] as? Double,
       let lz = last["cz"] as? Double,
       let frame = arView.session.currentFrame {
      let c = frame.camera.transform.columns.3
      dist = hypot(Double(c.x) - lx, Double(c.z) - lz)
    }
    let payload: [String: Any] = [
      "state": s.state,
      "seq": s.seq,
      "ring": s.ring,
      "ringLabel": s.ringLabel,
      "ringFrames": s.ringFrames,
      "ringTotal": s.ringTotal,
      "turnDeg": s.turnDeg,
      "targetDeltaDeg": s.targetDeltaDeg,
      "hasTarget": s.hasTarget,
      "pitchDeg": s.pitchDeg,
      "pitchTargetDeg": s.pitchTargetDeg,
      "pitchDeltaDeg": s.pitchDeltaDeg,
      "ready": s.ready,
      "speed": s.speedDegPerSec,
      "tracking": s.trackingOK,
      "hint": s.hint,
      "frames": s.frames,
      "pointsDone": nodeEntries.count,
      "distance": dist,
      "ar": arRunning,
    ]
    onPoint(payload)
  }

  // MARK: - 자세 → 방위·기울기

  /// 월드 정면(월드 −Z) 기준 방위(0~360, 오른쪽 +) 와 기울기(도, + 위)
  static func cameraAngles(_ transform: simd_float4x4) -> (yaw: Double, pitch: Double) {
    let c = transform.columns.2
    let fx = -c.x
    let fy = max(-1, min(1, -c.y))
    let fz = -c.z
    var yaw = atan2(Double(fx), Double(-fz)) * 180 / Double.pi
    if yaw < 0 { yaw += 360 }
    let pitch = asin(Double(fy)) * 180 / Double.pi
    return (yaw, pitch)
  }

  private static func matrixArray(_ m: simd_float4x4) -> [Double] {
    let c = m.columns
    return [
      Double(c.0.x), Double(c.0.y), Double(c.0.z), Double(c.0.w),
      Double(c.1.x), Double(c.1.y), Double(c.1.z), Double(c.1.w),
      Double(c.2.x), Double(c.2.y), Double(c.2.z), Double(c.2.w),
      Double(c.3.x), Double(c.3.y), Double(c.3.z), Double(c.3.w),
    ]
  }

  private static func matrix3Array(_ m: simd_float3x3) -> [Double] {
    let c = m.columns
    return [
      Double(c.0.x), Double(c.0.y), Double(c.0.z),
      Double(c.1.x), Double(c.1.y), Double(c.1.z),
      Double(c.2.x), Double(c.2.y), Double(c.2.z),
    ]
  }
}
