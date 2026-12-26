import ExpoModulesCore
import UIKit
import ARKit
import SceneKit
import AVFoundation
import CoreMedia
import CoreImage
import ImageIO
import QuartzCore
import simd

/**
 * WalkCaptureView — 걷기 스캔 자동 캡처 + AR 두 점 측정 뷰
 *
 *  · AR 모드: ARSCNView + ARWorldTrackingConfiguration. 프레임마다 카메라 위치를 기록하고,
 *    일정 시간/이동 간격마다 frame.capturedImage 를 JPEG 로 저장한다(캐시 폴더).
 *    ARKit 이 지원되지 않거나 세션이 실패하면 AVCaptureSession(카메라 단독)으로 폴백한다.
 *  · 측정 모드: 화면 가운데 조준점으로 raycast(.estimatedPlane) → 두 점 사이 거리는 JS 가 계산.
 *  · 멈출 때 path.json(프레임별 카메라 자세) · meta.json · worldmap.arexperience(ARWorldMap) 저장.
 *
 * 이 파일은 Xcode 가 없어 컴파일 검증을 못 하므로 iOS 17 SDK 의 기본 API 만 보수적으로 쓴다.
 */
class WalkCaptureView: ExpoView, ARSessionDelegate, AVCaptureVideoDataOutputSampleBufferDelegate {
  // JS 로 보내는 이벤트
  let onStatus = EventDispatcher()
  let onWalk = EventDispatcher()

  // 화면
  private let arView = ARSCNView(frame: .zero)
  private var fallbackLayer: AVCaptureVideoPreviewLayer?

  // 스레드 · 공용
  private let ciContext = CIContext(options: nil)
  private let saveQueue = DispatchQueue(label: "kr.co.laim.walk.save", qos: .userInitiated)
  private let avQueue = DispatchQueue(label: "kr.co.laim.walk.av", qos: .userInitiated)
  private let fileManager = FileManager.default

  // 수명 주기
  private var active = false
  private var mode = "walk"
  private var arRunning = false
  private var usingFallback = false
  private var fallbackStarting = false
  private var avSession: AVCaptureSession?

  // 걷기 캡처 상태
  private var walkRunning = false
  private var captureDir: URL?
  private var framesDir: URL?
  private var walkStartTime: TimeInterval = 0
  private var walkElapsed: TimeInterval = 0
  private var captureInterval: TimeInterval = 0.8
  private var captureMaxFrames = 90
  private var captureMaxEdge: CGFloat = 1280
  private var captureQuality: CGFloat = 0.72
  private var captureMinMove: Float = 0.18
  private var captureLastTime: TimeInterval = 0
  private var captureLastPos: SIMD3<Float>?
  private var capturedCount = 0
  private var saving = false
  private var walkedDistance: Float = 0
  private var lastPosForDistance: SIMD3<Float>?
  private var lastMoveTime: TimeInterval = 0
  private var history: [(time: TimeInterval, pos: SIMD3<Float>)] = []
  private var pathEntries: [[String: Any]] = []
  private var lastHint = ""
  private var lastEmitTime: TimeInterval = 0
  private var reachedFull = false

  // 두 점 측정 상태
  private var measurePoints: [SIMD3<Float>] = []
  private let overlayRoot = SCNNode()

  // MARK: - init

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    backgroundColor = .black

    arView.frame = bounds
    arView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    arView.automaticallyUpdatesLighting = false
    arView.autoenablesDefaultLighting = false
    let scene = SCNScene()
    arView.scene = scene
    scene.rootNode.addChildNode(overlayRoot)
    arView.session.delegate = self
    addSubview(arView)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    arView.frame = bounds
    fallbackLayer?.frame = bounds
  }

  deinit {
    arView.session.pause()
    if let session = avSession {
      session.stopRunning()
    }
  }

  // MARK: - JS props

  func setActive(_ value: Bool) {
    guard value != active else { return }
    active = value
    if value {
      startCapture()
    } else {
      stopCapture()
    }
  }

  func setMode(_ value: String) {
    mode = value
  }

  // MARK: - 세션 시작 / 정지

  private func startCapture() {
    if ARWorldTrackingConfiguration.isSupported {
      switch AVCaptureDevice.authorizationStatus(for: .video) {
      case .authorized:
        startARSession()
      case .notDetermined:
        AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
          DispatchQueue.main.async {
            guard let self = self, self.active else { return }
            if granted {
              self.startARSession()
            } else {
              self.onStatus(["state": "denied", "message": "카메라 권한이 필요해요."])
            }
          }
        }
      default:
        onStatus(["state": "denied", "message": "카메라 권한이 꺼져 있어요. 설정에서 카메라를 허용해 주세요."])
      }
    } else {
      // 시뮬레이터 등 ARKit 미지원 기기 → 카메라 단독 수집으로 폴백
      startFallback(reason: "ar_unsupported")
    }
  }

  private func startARSession() {
    let config = ARWorldTrackingConfiguration()
    config.planeDetection = [.horizontal, .vertical]
    config.worldAlignment = .gravity
    config.isLightEstimationEnabled = false
    config.environmentTexturing = .none
    arView.isHidden = false
    arView.session.run(config, options: [.resetTracking, .removeExistingAnchors])
    usingFallback = false
    arRunning = true
    onStatus(["state": "running", "mode": "ar"])
  }

  private func stopCapture() {
    walkRunning = false
    arView.session.pause()
    arRunning = false
    if let session = avSession {
      let s = session
      avQueue.async { s.stopRunning() }
      avSession = nil
    }
    if let layer = fallbackLayer {
      layer.removeFromSuperlayer()
      fallbackLayer = nil
    }
    usingFallback = false
    fallbackStarting = false
    onStatus(["state": "stopped"])
  }

  // MARK: - ARKit → 카메라 단독 폴백 (AVCaptureSession)

  private func startFallback(reason: String) {
    if usingFallback || fallbackStarting { return }
    if AVCaptureDevice.authorizationStatus(for: .video) != .authorized {
      onStatus(["state": "denied", "message": "카메라 권한이 필요해요."])
      return
    }
    fallbackStarting = true
    usingFallback = true
    arRunning = false
    arView.isHidden = true
    onStatus(["state": "fallback", "mode": "camera", "message": reason])

    avQueue.async { [weak self] in
      guard let self = self else { return }
      guard
        let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
        let input = try? AVCaptureDeviceInput(device: device)
      else {
        DispatchQueue.main.async {
          self.fallbackStarting = false
          self.onStatus(["state": "failed", "message": "카메라를 열 수 없어요."])
        }
        return
      }
      let session = AVCaptureSession()
      session.beginConfiguration()
      if session.canSetSessionPreset(.hd1280x720) {
        session.sessionPreset = .hd1280x720
      }
      if session.canAddInput(input) {
        session.addInput(input)
      }
      let output = AVCaptureVideoDataOutput()
      output.alwaysDiscardsLateVideoFrames = true
      output.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
      if session.canAddOutput(output) {
        session.addOutput(output)
      }
      output.setSampleBufferDelegate(self, queue: self.avQueue)
      session.commitConfiguration()
      session.startRunning()

      DispatchQueue.main.async {
        self.avSession = session
        self.fallbackStarting = false
        if self.active {
          let layer = AVCaptureVideoPreviewLayer(session: session)
          layer.videoGravity = .resizeAspectFill
          layer.frame = self.bounds
          self.layer.addSublayer(layer)
          self.fallbackLayer = layer
          self.onStatus(["state": "running", "mode": "camera"])
        }
      }
    }
  }

  // MARK: - ARSessionDelegate

  func session(_ session: ARSession, didUpdate frame: ARFrame) {
    guard walkRunning else { return }
    let now = frame.timestamp
    let col = frame.camera.transform.columns.3
    let pos = SIMD3<Float>(col.x, col.y, col.z)

    // 걷기 거리
    if let last = lastPosForDistance {
      let d = simd_distance(last, pos)
      if d > 0.001 && d < 0.5 {
        walkedDistance += d
        if d > 0.02 {
          lastMoveTime = now
        }
      }
    }
    lastPosForDistance = pos

    // 최근 1초 속도
    history.append((now, pos))
    while let first = history.first, now - first.time > 1.0 {
      history.removeFirst()
    }
    var speed: Float = 0
    if let first = history.first, let last = history.last, now - first.time > 0.25 {
      speed = simd_distance(first.pos, last.pos) / Float(now - first.time)
    }

    let tracking = trackingName(frame.camera.trackingState)
    let hint = currentHint(speed: speed, tracking: tracking, now: now)

    // 캡처 조건: 시간 간격 + 이동 거리
    let sinceLast = now - captureLastTime
    var moved = Float.greatestFiniteMagnitude
    if let lp = captureLastPos {
      moved = simd_distance(lp, pos)
    }
    if !reachedFull && !saving && capturedCount < captureMaxFrames && sinceLast >= captureInterval && moved >= captureMinMove {
      captureLastTime = now
      captureLastPos = pos
      saving = true
      let index = capturedCount + 1
      let entry: [String: Any] = [
        "i": index,
        "t": Double(now - walkStartTime),
        "px": Double(pos.x),
        "py": Double(pos.y),
        "pz": Double(pos.z),
        "m": matrixArray(frame.camera.transform),
      ]
      captureARFrame(frame.capturedImage, index: index, entry: entry, speed: speed, tracking: tracking, hint: hint)
      return
    }

    // 캡처가 없어도 안내 문구가 바뀌면 알린다 (멈춰 있을 때 등)
    if hint != lastHint || now - lastEmitTime > 2.0 {
      emitWalk("progress", hint: hint, speed: speed, tracking: tracking)
    }
  }

  func session(_ session: ARSession, didFailWithError error: Error) {
    DispatchQueue.main.async { [weak self] in
      guard let self = self, self.active else { return }
      self.arView.session.pause()
      self.startFallback(reason: "ar_failed: \(error.localizedDescription)")
    }
  }

  // MARK: - AVCaptureVideoDataOutputSampleBufferDelegate (폴백 경로)

  func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
    guard walkRunning, usingFallback, !reachedFull, !saving, capturedCount < captureMaxFrames else { return }
    let now = CACurrentMediaTime()
    if now - captureLastTime < captureInterval { return }
    guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
    captureLastTime = now
    saving = true
    let index = capturedCount + 1
    let entry: [String: Any] = [
      "i": index,
      "t": Double(now - walkStartTime),
      "cameraOnly": true,
    ]
    captureFrameBuffer(pixelBuffer, index: index, entry: entry)
  }

  // MARK: - 프레임 저장

  private func captureARFrame(_ pixelBuffer: CVPixelBuffer, index: Int, entry: [String: Any], speed: Float, tracking: String, hint: String) {
    let dir = framesDir
    saveQueue.async { [weak self] in
      guard let self = self else { return }
      let ok = self.writeJPEG(pixelBuffer: pixelBuffer, dir: dir, index: index)
      DispatchQueue.main.async {
        self.finishCapture(ok: ok, entry: entry, speed: speed, tracking: tracking, hint: hint)
      }
    }
  }

  private func captureFrameBuffer(_ pixelBuffer: CVPixelBuffer, index: Int, entry: [String: Any]) {
    let dir = framesDir
    saveQueue.async { [weak self] in
      guard let self = self else { return }
      let ok = self.writeJPEG(pixelBuffer: pixelBuffer, dir: dir, index: index)
      DispatchQueue.main.async {
        self.finishCapture(ok: ok, entry: entry, speed: 0, tracking: "camera", hint: "camera_mode")
      }
    }
  }

  private func finishCapture(ok: Bool, entry: [String: Any], speed: Float, tracking: String, hint: String) {
    saving = false
    guard ok else {
      emitWalk("progress", hint: hint, speed: speed, tracking: tracking)
      return
    }
    capturedCount += 1
    pathEntries.append(entry)
    if capturedCount >= captureMaxFrames {
      reachedFull = true
      emitWalk("full", hint: "full", speed: speed, tracking: tracking)
    } else {
      emitWalk("frame", hint: hint, speed: speed, tracking: tracking)
    }
  }

  private func writeJPEG(pixelBuffer: CVPixelBuffer, dir: URL?, index: Int) -> Bool {
    guard let dir = dir else { return false }
    // ARKit/AVCapture 프레임은 가로 방향 → 세로로 세워 .right(EXIF 6) 회전
    let ci = CIImage(cvPixelBuffer: pixelBuffer).oriented(.right)
    let ext = ci.extent
    let longest = max(ext.width, ext.height)
    let scale = longest > captureMaxEdge ? captureMaxEdge / longest : 1.0
    let scaled = ci.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
    let rect = scaled.extent
    guard let cg = ciContext.createCGImage(scaled, from: rect) else { return false }
    let image = UIImage(cgImage: cg)
    guard let data = image.jpegData(compressionQuality: captureQuality) else { return false }
    let name = String(format: "frame_%04d.jpg", index)
    let url = dir.appendingPathComponent(name)
    do {
      try data.write(to: url, options: .atomic)
      return true
    } catch {
      return false
    }
  }

  // MARK: - 걷기 시작 / 정지

  func startWalk(maxFrames: Int, intervalMs: Double, minMoveMeters: Double, maxEdge: Double, quality: Double, promise: Promise) {
    if !arRunning && !usingFallback {
      promise.resolve(["ok": false, "reason": "not_running"])
      return
    }
    let base = (try? fileManager.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)) ?? fileManager.temporaryDirectory
    let scanId = "walk-\(Int(Date().timeIntervalSince1970 * 1000))"
    let dir = base.appendingPathComponent("laim-walk", isDirectory: true).appendingPathComponent(scanId, isDirectory: true)
    let fdir = dir.appendingPathComponent("frames", isDirectory: true)
    do {
      try fileManager.createDirectory(at: fdir, withIntermediateDirectories: true)
    } catch {
      promise.resolve(["ok": false, "reason": "dir_failed"])
      return
    }

    captureDir = dir
    framesDir = fdir
    captureMaxFrames = max(1, min(120, maxFrames))
    captureInterval = max(0.3, intervalMs / 1000.0)
    captureMinMove = Float(max(0.0, minMoveMeters))
    captureMaxEdge = CGFloat(max(480, min(2000, maxEdge)))
    captureQuality = CGFloat(max(0.4, min(0.95, quality)))

    capturedCount = 0
    saving = false
    reachedFull = false
    captureLastTime = 0
    captureLastPos = nil
    lastPosForDistance = nil
    walkedDistance = 0
    pathEntries = []
    history = []
    lastHint = ""
    lastEmitTime = 0
    walkElapsed = 0
    walkStartTime = CACurrentMediaTime()
    lastMoveTime = walkStartTime
    walkRunning = true

    let walkMode = usingFallback ? "camera" : "ar"
    onWalk(["state": "started", "count": 0, "maxFrames": captureMaxFrames, "mode": walkMode])
    promise.resolve(["ok": true, "dir": dir.path, "framesDir": fdir.path, "mode": walkMode, "maxFrames": captureMaxFrames])
  }

  func stopWalk(promise: Promise) {
    // 저장 중인 프레임이 있으면 끝날 때까지 잠깐 기다렸다가 목록을 만든다
    if saving {
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak self] in
        self?.stopWalk(promise: promise)
      }
      return
    }
    walkRunning = false
    walkElapsed = walkStartTime > 0 ? max(0, CACurrentMediaTime() - walkStartTime) : 0

    let dir = captureDir
    let frames = listFrameFiles(dir)
    writeWalkFiles(dir: dir, frames: frames)

    let resolveWithMap: (Bool) -> Void = { [weak self] worldMapSaved in
      guard let self = self else { return }
      let payload: [String: Any] = [
        "ok": true,
        "dir": dir?.path ?? "",
        "count": frames.count,
        "frames": frames.map { $0.absoluteString },
        "path": dir?.appendingPathComponent("path.json").absoluteString ?? "",
        "worldMap": worldMapSaved,
        "mode": self.usingFallback ? "camera" : "ar",
        "distance": Double(self.walkedDistance),
        "elapsed": Double(self.walkElapsed),
      ]
      promise.resolve(payload)
    }

    if !usingFallback && arView.session.currentFrame != nil {
      arView.session.getCurrentWorldMap { worldMap, _ in
        var saved = false
        if let worldMap = worldMap, let dir = dir {
          do {
            let data = try NSKeyedArchiver.archivedData(withRootObject: worldMap, requiringSecureCoding: true)
            try data.write(to: dir.appendingPathComponent("worldmap.arexperience"), options: .atomic)
            saved = true
          } catch {
            saved = false
          }
        }
        DispatchQueue.main.async {
          resolveWithMap(saved)
        }
      }
    } else {
      resolveWithMap(false)
    }
  }

  private func listFrameFiles(_ dir: URL?) -> [URL] {
    guard let dir = dir else { return [] }
    let fdir = dir.appendingPathComponent("frames", isDirectory: true)
    guard let items = try? fileManager.contentsOfDirectory(at: fdir, includingPropertiesForKeys: nil) else { return [] }
    return items.filter { $0.pathExtension.lowercased() == "jpg" }.sorted { $0.lastPathComponent < $1.lastPathComponent }
  }

  private func writeWalkFiles(dir: URL?, frames: [URL]) {
    guard let dir = dir else { return }
    // path.json — 프레임 순서대로의 카메라 자세(ARKit 월드 좌표, 미터). 카메라 단독 폴백이면 cameraOnly:true 만 남는다.
    let pathObj: [String: Any] = [
      "version": 1,
      "unit": "m",
      "mode": usingFallback ? "camera" : "ar",
      "frames": frames.count,
      "distance": Double(walkedDistance),
      "elapsed": Double(walkElapsed),
      "poses": pathEntries,
    ]
    if let data = try? JSONSerialization.data(withJSONObject: pathObj, options: []) {
      try? data.write(to: dir.appendingPathComponent("path.json"), options: .atomic)
    }
    let meta: [String: Any] = [
      "version": 1,
      "frameCount": frames.count,
      "maxFrames": captureMaxFrames,
      "intervalMs": Int(captureInterval * 1000),
      "minMoveMeters": Double(captureMinMove),
      "distance": Double(walkedDistance),
      "elapsed": Double(walkElapsed),
      "mode": usingFallback ? "camera" : "ar",
      "hasPoses": !usingFallback,
      "createdAt": ISO8601DateFormatter().string(from: Date()),
    ]
    if let data = try? JSONSerialization.data(withJSONObject: meta, options: []) {
      try? data.write(to: dir.appendingPathComponent("meta.json"), options: .atomic)
    }
  }

  // MARK: - 상태 이벤트

  private func trackingName(_ state: ARCamera.TrackingState) -> String {
    switch state {
    case .normal:
      return "normal"
    case .notAvailable:
      return "not_available"
    case .limited:
      return "limited"
    @unknown default:
      return "unknown"
    }
  }

  private func currentHint(speed: Float, tracking: String, now: TimeInterval) -> String {
    if usingFallback { return "camera_mode" }
    if tracking != "normal" { return "limited" }
    if speed > 1.4 { return "slow_down" }
    if now - lastMoveTime > 5.0 { return "keep_moving" }
    return "ok"
  }

  private func emitWalk(_ state: String, hint: String, speed: Float, tracking: String) {
    lastHint = hint
    lastEmitTime = CACurrentMediaTime()
    let elapsed: TimeInterval = walkStartTime > 0 ? max(0, CACurrentMediaTime() - walkStartTime) : walkElapsed
    let payload: [String: Any] = [
      "state": state,
      "count": capturedCount,
      "maxFrames": captureMaxFrames,
      "distance": Double(walkedDistance),
      "elapsed": Double(elapsed),
      "speed": Double(speed),
      "hint": hint,
      "tracking": usingFallback ? "camera" : tracking,
      "mode": usingFallback ? "camera" : "ar",
    ]
    onWalk(payload)
  }

  private func matrixArray(_ m: simd_float4x4) -> [Double] {
    let c = m.columns
    return [
      Double(c.0.x), Double(c.0.y), Double(c.0.z), Double(c.0.w),
      Double(c.1.x), Double(c.1.y), Double(c.1.z), Double(c.1.w),
      Double(c.2.x), Double(c.2.y), Double(c.2.z), Double(c.2.w),
      Double(c.3.x), Double(c.3.y), Double(c.3.z), Double(c.3.w),
    ]
  }

  // MARK: - 두 점 측정 (AR 줄자)

  func measureAtCenter(promise: Promise) {
    guard !usingFallback, let frame = arView.session.currentFrame else {
      promise.resolve(["hit": false, "reason": usingFallback ? "no_tracking" : "no_frame", "count": measurePoints.count])
      return
    }
    let center = CGPoint(x: 0.5, y: 0.5)
    let query = frame.raycastQuery(from: center, allowing: .estimatedPlane, alignment: .any)
    let results = arView.session.raycast(query)
    guard let hit = results.first else {
      promise.resolve(["hit": false, "reason": "no_surface", "count": measurePoints.count])
      return
    }
    let c = hit.worldTransform.columns.3
    let point = SIMD3<Float>(c.x, c.y, c.z)
    measurePoints.append(point)
    rebuildMeasureNodes()

    var payload: [String: Any] = [
      "hit": true,
      "count": measurePoints.count,
      "point": ["x": Double(point.x), "y": Double(point.y), "z": Double(point.z)],
      "points": measurePoints.map { ["x": Double($0.x), "y": Double($0.y), "z": Double($0.z)] },
    ]
    if measurePoints.count >= 2 {
      let n = measurePoints.count
      payload["distance"] = Double(simd_distance(measurePoints[n - 2], measurePoints[n - 1]))
    }
    promise.resolve(payload)
  }

  func undoMeasure(promise: Promise) {
    if !measurePoints.isEmpty {
      measurePoints.removeLast()
      rebuildMeasureNodes()
    }
    promise.resolve(["count": measurePoints.count])
  }

  func resetMeasure() {
    measurePoints.removeAll()
    rebuildMeasureNodes()
  }

  private func rebuildMeasureNodes() {
    for node in overlayRoot.childNodes {
      node.removeFromParentNode()
    }
    for point in measurePoints {
      overlayRoot.addChildNode(dotNode(at: point))
    }
    if measurePoints.count >= 2 {
      for i in 1..<measurePoints.count {
        if let line = lineNode(from: measurePoints[i - 1], to: measurePoints[i]) {
          overlayRoot.addChildNode(line)
        }
      }
    }
  }

  private func dotNode(at point: SIMD3<Float>) -> SCNNode {
    let sphere = SCNSphere(radius: 0.012)
    sphere.segmentCount = 12
    let material = SCNMaterial()
    material.diffuse.contents = UIColor(red: 0.78, green: 1.0, blue: 0.24, alpha: 1.0)
    material.lightingModel = .constant
    sphere.materials = [material]
    let node = SCNNode(geometry: sphere)
    node.simdPosition = point
    return node
  }

  private func lineNode(from a: SIMD3<Float>, to b: SIMD3<Float>) -> SCNNode? {
    let v = b - a
    let length = simd_length(v)
    if length < 0.0001 { return nil }
    let cylinder = SCNCylinder(radius: 0.004, height: CGFloat(length))
    let material = SCNMaterial()
    material.diffuse.contents = UIColor(red: 0.78, green: 1.0, blue: 0.24, alpha: 1.0)
    material.lightingModel = .constant
    cylinder.materials = [material]
    let node = SCNNode(geometry: cylinder)
    node.simdPosition = (a + b) * 0.5
    node.simdOrientation = simd_quatf(from: SIMD3<Float>(0, 1, 0), to: simd_normalize(v))
    return node
  }
}
