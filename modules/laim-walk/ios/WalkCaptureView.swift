import ExpoModulesCore
import UIKit
import ARKit
import SceneKit
import AVFoundation
import CoreMotion
import CoreMedia
import CoreImage
import ImageIO
import QuartzCore
import Metal
import simd

/// 걷기 스캔에서 고를 수 있는 후면 카메라 렌즈 (빌드 22)
enum WalkLens: String, CaseIterable {
  case ultraWide = "ultraWide"
  case wide = "wide"
  case telephoto = "telephoto"
}

/// 걷기 스캔 360° 가이드 — 위치 칸(2m) 하나의 12방향 섹터별 프레임 수 (빌드 23)
struct WalkCoverageCell {
  var sectors: [Int] = Array(repeating: 0, count: WalkCoverage.sectorCount)
  var frames: Int = 0

  var filledCount: Int {
    var n = 0
    for c in sectors where c >= WalkCoverage.sectorMinFrames { n += 1 }
    return n
  }

  var isComplete: Bool { filledCount >= WalkCoverage.sectorCount }
}

/**
 * 360° 가이드 커버리지 규칙 (빌드 23 · JS `src/domain/walkScan.ts` 와 같은 규칙)
 *
 *  · 방향 섹터: 스캔 시작 때의 카메라 방위를 기준으로 시계 방향(오른쪽) 30°씩 12개.
 *    프레임의 yaw 가 가까운 섹터(중심 ±15°)에 한 장씩 쌓이고, 섹터마다 2장 이상이면 '채움'.
 *  · 위치 칸: ARKit 월드 XZ 를 2m 격자로 나눈 칸 (+ 1.5m 마다 층 level). 칸마다 섹터 12개를 따로 센다.
 *  · 회전 캡처: 제자리에서 돌아도 마지막 캡처 방향에서 15° 이상 돌면 프레임을 찍는다 (0.25초 간격).
 *  · 머무름 캡처: 지금 보고 있는 섹터가 아직 덜 찼으면 0.8초(간격)마다 같은 방향으로 한 장 더.
 *  · 확장 지점: ARMeshAnchor(방 메시)·ARWorldMap feature points 로 '안 본 표면 면적'을 재려면
 *    applyCoverage(key:sector:) 와 computeGuide(...) 를 mesh 표면 커버리지로 바꿔 끼우면 된다.
 *    지금은 ARKit 카메라 pose(yaw)·위치만 쓴다 (LiDAR 없는 기기에서도 동작).
 */
enum WalkCoverage {
  static let sectorCount = 12
  static let sectorDegrees: Float = 30
  static let sectorMinFrames = 2
  static let cellSize: Float = 2.0
  static let yawCaptureStepDegrees: Float = 15
  static let rotationCaptureMinInterval: TimeInterval = 0.25
  static let holdToleranceDegrees: Float = 12
  static let guideInterval: TimeInterval = 0.1
  static let levelHeight: Float = 1.5
  /// 빌드 26: 위아래 기울기(pitch)가 이만큼 바뀌면 프레임을 찍는다 — 천장 단차·간접등·틈새 디테일용
  static let pitchCaptureStepDegrees: Float = 15

  static func normalize360(_ deg: Float) -> Float {
    var d = deg.truncatingRemainder(dividingBy: 360)
    if d < 0 { d += 360 }
    return d
  }

  /// from → to 최단 회전각 (오른쪽/시계 방향 +, 결과 (-180, 180])
  static func signedDelta(from: Float, to: Float) -> Float {
    var d = normalize360(to - from)
    if d > 180 { d -= 360 }
    return d
  }

  /// 시작 방향 기준 시계방향 각도(0~360) → 12방향 섹터 index (가까운 섹터 중심)
  static func sectorIndex(_ yaw: Float) -> Int {
    let raw = Int((normalize360(yaw) / sectorDegrees).rounded()) % sectorCount
    return raw < 0 ? raw + sectorCount : raw
  }

  /// 카메라가 보는 방위(도) — ARKit 카메라 앞(−Z)을 XZ 평면에 투영. 거의 위/아래를 보면 nil
  static func heading(of transform: simd_float4x4) -> Float? {
    let c = transform.columns.2
    let fx = -c.x
    let fz = -c.z
    let len = (fx * fx + fz * fz).squareRoot()
    if len < 0.25 { return nil }
    return atan2(fx, fz) * 180 / Float.pi
  }

  /// 세계 방위(도) → 시작 방향 기준 시계방향 각도(도). 오른쪽으로 돌면 heading 이 줄므로 start − heading.
  static func relativeYaw(startHeading: Float, heading: Float) -> Float {
    return normalize360(startHeading - heading)
  }

  /// 카메라 위아래 기울기(도, + 위로) — ARKit 카메라 앞(−Z)의 y 성분. 거의 위/아래를 봐도 값은 나온다.
  static func pitchDegrees(of transform: simd_float4x4) -> Float {
    let c = transform.columns.2
    let fy = max(-1, min(1, -c.y))
    return asin(fy) * 180 / Float.pi
  }

  static func cellKey(x: Float, z: Float, level: Int) -> String {
    let ix = Int((x / cellSize).rounded(.down))
    let iz = Int((z / cellSize).rounded(.down))
    return "\(ix),\(iz),\(level)"
  }
}

/**
 * WalkCaptureView — 걷기 스캔 자동 캡처 + AR 두 점 측정 뷰 (빌드 23: 360° 가이드 스캔)
 *
 *  · 빌드 23 360° 가이드: 제자리에서 돌아도 카메라 방위(yaw)가 15° 바뀌면 프레임을 찍고(회전 캡처),
 *    위치 2m 칸 × 12방향 섹터 커버리지를 세어 `onGuide`(10Hz)·`onWalk.coverage` 로 JS 에 보낸다.
 *    아직 덜 찬 섹터(안내: 오른쪽/왼쪽 n° · 여기서 머무르세요)와 다 찬 칸(문·계단·옆 칸 이동)을 알려 준다.
 *    (자세한 규칙은 아래 WalkCoverage 주석 참고)
 *  · 엔진은 한 번에 하나만 돈다 (iOS 는 ARSession 이 카메라를 독점하므로 동시에 못 쓴다).
 *      - AR 엔진: ARSCNView + ARWorldTrackingConfiguration. 기본은 1× 표준 렌즈(wide).
 *                 카메라 위치(pose)·걸은 거리·ARWorldMap·두 점 측정(raycast)을 쓴다.
 *                 (혹시 iOS 가 월드 트래킹 초광각 비디오 포맷을 제공하면 0.5× 도 AR 로 돈다)
 *      - 카메라 엔진: AVCaptureSession. 0.5× 초광각(ultraWide), 망원(telephoto), 또는 1× 라도
 *                     배율(zoomFactor)을 1.0 이외로 바꾸면 이 엔진으로 전환한다.
 *                     프레임만 모으고 pose·걸은 거리·ARWorldMap 은 없다 (arPaused 로 화면에 알린다).
 *  · 수동 줌: 핀치(UIPinchGestureRecognizer) 와 JS zoom prop.
 *             AVCaptureDevice.videoZoomFactor 를 lockForConfiguration() 안에서
 *             [minAvailableVideoZoomFactor, min(maxAvailableVideoZoomFactor, 5.0)] 로 잘라 바로 적용한다.
 *             (ramp 대신 즉시 설정 — 화면에 표시하는 배율과 실제 프레임 배율이 어긋나지 않게)
 *  · 렌즈 전환은 AR↔카메라 전환을 포함하므로 pause → 세션 정리 → 새 엔진 시작 순서로 하고,
 *    ARKit 이 카메라 하드웨어를 놓기까지 잠깐 걸릴 수 있어 카메라 입력 추가를 0.2초 간격으로 재시도한다.
 *
 * 이 파일은 Xcode 가 없어 컴파일 검증을 못 하므로 iOS 17 SDK 의 공개 API 만 보수적으로 쓴다.
 */
class WalkCaptureView: ExpoView, ARSessionDelegate, AVCaptureVideoDataOutputSampleBufferDelegate, UIGestureRecognizerDelegate {
  // JS 로 보내는 이벤트
  let onStatus = EventDispatcher()
  let onWalk = EventDispatcher()
  let onLens = EventDispatcher()
  /// 360° 가이드 — 방위·남은 방향·섹터 커버리지 (빌드 23 · 10Hz)
  let onGuide = EventDispatcher()

  // 배율 상한
  static let maxRelativeZoom: CGFloat = 5.0
  static let maxEffectiveZoom: CGFloat = 5.0
  static let zoomEpsilon: CGFloat = 0.005

  // MARK: - 이 기기의 후면 렌즈 목록 (정적 · 한 번만 탐색)

  private static let lensDevices: [WalkLens: AVCaptureDevice] = {
    var map: [WalkLens: AVCaptureDevice] = [:]
    let types: [AVCaptureDevice.DeviceType] = [.builtInUltraWideCamera, .builtInWideAngleCamera, .builtInTelephotoCamera]
    let session = AVCaptureDevice.DiscoverySession(deviceTypes: types, mediaType: .video, position: .back)
    let devices = session.devices
    if let d = devices.first(where: { $0.deviceType == .builtInUltraWideCamera }) { map[.ultraWide] = d }
    if let d = devices.first(where: { $0.deviceType == .builtInWideAngleCamera }) { map[.wide] = d }
    if let d = devices.first(where: { $0.deviceType == .builtInTelephotoCamera }) { map[.telephoto] = d }
    return map
  }()

  /// iOS 가 AR 월드 트래킹용 초광각 비디오 포맷을 제공하면 그 포맷 (일반 아이폰은 nil — 페이스 트래킹만 제공)
  private static let arUltraWideVideoFormat: ARConfiguration.VideoFormat? = {
    guard ARWorldTrackingConfiguration.isSupported else { return nil }
    return ARWorldTrackingConfiguration.supportedVideoFormats.first { $0.captureDeviceType == .builtInUltraWideCamera }
  }()

  private static func minZoom(for device: AVCaptureDevice) -> CGFloat {
    max(1.0, device.minAvailableVideoZoomFactor)
  }

  /// 이 렌즈의 상대 배율 상한 — maxAvailable, 상대 5.0, (광학 배율 × 상대) 5.0 세 가지 중 가장 작은 값
  private static func maxZoom(for lens: WalkLens, device: AVCaptureDevice) -> CGFloat {
    let lo = WalkCaptureView.minZoom(for: device)
    let optical = WalkCaptureView.opticalFactor(for: lens)
    let byEffective = optical > 0 ? WalkCaptureView.maxEffectiveZoom / optical : WalkCaptureView.maxRelativeZoom
    let limit = min(device.maxAvailableVideoZoomFactor, min(WalkCaptureView.maxRelativeZoom, byEffective))
    return max(lo, limit)
  }

  private static func clampedZoom(_ raw: CGFloat, for lens: WalkLens) -> CGFloat {
    guard let device = WalkCaptureView.lensDevices[lens] else { return 1.0 }
    let lo = WalkCaptureView.minZoom(for: device)
    let hi = WalkCaptureView.maxZoom(for: lens, device: device)
    if !raw.isFinite { return lo }
    return max(lo, min(hi, raw))
  }

  /// wide(1×) 기준 광학 배율 — 초광각 0.5, 와이드 1.0, 망원은 화각(FOV) 비로 계산 (2×/3×/5×)
  private static func opticalFactor(for lens: WalkLens) -> CGFloat {
    switch lens {
    case .ultraWide:
      return 0.5
    case .wide:
      return 1.0
    case .telephoto:
      guard let wide = WalkCaptureView.lensDevices[.wide], let tele = WalkCaptureView.lensDevices[.telephoto] else { return 2.0 }
      // videoFieldOfView 는 Float — Double 로 올려 계산하고 CGFloat 로 되돌린다
      let wideFov = Double(wide.activeFormat.videoFieldOfView)
      let teleFov = Double(tele.activeFormat.videoFieldOfView)
      guard wideFov > 0, teleFov > 0, teleFov < wideFov else { return 2.0 }
      let ratio = tan(wideFov * .pi / 360.0) / tan(teleFov * .pi / 360.0)
      guard ratio.isFinite, ratio > 1.0 else { return 2.0 }
      return CGFloat((ratio * 10.0).rounded() / 10.0)
    }
  }

  private static func chipLabel(for lens: WalkLens) -> String {
    switch lens {
    case .ultraWide:
      return "0.5×"
    case .wide:
      return "1×"
    case .telephoto:
      let n = Int(max(2.0, WalkCaptureView.opticalFactor(for: .telephoto).rounded()))
      return "\(n)×"
    }
  }

  private static let lensCapabilities: [[String: Any]] = {
    var out: [[String: Any]] = []
    let arSupported = ARWorldTrackingConfiguration.isSupported
    let arUltra = WalkCaptureView.arUltraWideVideoFormat != nil
    for lens in WalkLens.allCases {
      guard let device = WalkCaptureView.lensDevices[lens] else { continue }
      var arCapable = false
      if arSupported {
        if lens == .wide { arCapable = true }
        else if lens == .ultraWide { arCapable = arUltra }
      }
      out.append([
        "id": lens.rawValue,
        "chipLabel": WalkCaptureView.chipLabel(for: lens),
        "opticalFactor": Double(WalkCaptureView.opticalFactor(for: lens)),
        "minZoom": Double(WalkCaptureView.minZoom(for: device)),
        "maxZoom": Double(WalkCaptureView.maxZoom(for: lens, device: device)),
        "fovDegrees": Double(device.activeFormat.videoFieldOfView),
        "arCapable": arCapable,
      ])
    }
    return out
  }()

  /// LiDAR 메시(sceneReconstruction = .mesh)를 쓸 수 있는 기기인지 (아이폰 프로 LiDAR)
  private static let lidarMeshSupported: Bool = {
    guard ARWorldTrackingConfiguration.isSupported else { return false }
    return ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh)
  }()

  /// JS `getCameraCapabilities()` — 이 기기의 후면 렌즈(0.5×·1×·2×…)와 줌 범위, LiDAR 메시 지원
  static func cameraCapabilities() -> [String: Any] {
    let arSupported = ARWorldTrackingConfiguration.isSupported
    return [
      "arSupported": arSupported,
      "arUltraWideSupported": WalkCaptureView.arUltraWideVideoFormat != nil,
      "lidarMeshSupported": WalkCaptureView.lidarMeshSupported,
      "maxEffectiveZoom": Double(WalkCaptureView.maxEffectiveZoom),
      "lenses": WalkCaptureView.lensCapabilities,
    ]
  }

  // MARK: - 화면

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
  private var avInput: AVCaptureDeviceInput?
  private var avOutput: AVCaptureVideoDataOutput?
  private var cameraDevice: AVCaptureDevice?
  private var cameraLens: WalkLens?
  private var cameraSwapInFlight = false
  private var engineToken = 0

  // 렌즈 · 줌 상태 (메인 스레드)
  private var selectedLens: WalkLens = .wide
  private var zoomFactor: CGFloat = 1.0        // selectedLens 기준 상대 배율 (1.0 = 그 렌즈의 원래 화각)
  private var arActiveLens: WalkLens = .wide   // 지금 AR 이 쓰고 있는 렌즈 (보통 wide, 초광각 포맷이 있으면 ultraWide)
  private var arPausedForLens = false          // AR 추적을 멈추고 카메라(초광각·줌)로 모으는 중
  private var arUnavailable = false            // 이번 세션에서 AR 이 실패해 카메라로 내려옴
  private var pinchStartZoom: CGFloat = 1.0
  private var lastLensEmit: TimeInterval = 0

  // LiDAR 메시(ARMeshAnchor) 저장 — 선택 prop `mesh` + LiDAR 지원 기기일 때만
  private var meshRequested = false
  private var meshCaptureActive = false
  private var meshAnchors: [UUID: ARMeshAnchor] = [:]

  // AR 평면(ARPlaneAnchor) — 걷기 스캔의 AR 엔진이면 항상 모은다 (벽·바닥·천장·문·창 분류 → planes.json)
  private var planeCaptureActive = false
  private var planeAnchors: [UUID: ARPlaneAnchor] = [:]

  // 걷기 캡처 상태
  private var walkRunning = false
  private var captureDir: URL?
  private var framesDir: URL?
  private var walkStartTime: TimeInterval = 0
  private var walkElapsed: TimeInterval = 0
  private var captureInterval: TimeInterval = 0.8
  /// 프레임 하드 안전 상한 — JS WALK_MAX_FRAMES 와 같은 값. 평소 스캔은 여기에 닿지 않는다.
  private static let walkHardCapFrames = 1000
  private var captureMaxFrames = 1000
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
  private var arFrameCount = 0
  private var cameraFrameCount = 0
  private var lastHint = ""
  private var lastEmitTime: TimeInterval = 0
  private var reachedFull = false

  // 360° 가이드 커버리지 (빌드 23)
  private var guidePitch: Float = 0              // 지금 카메라 위아래 기울기 (도, + 위)
  private var captureLastPitch: Float?           // 마지막 캡처 때 기울기 — 15° 바뀌면 pitch 캡처
  private let surfaceCoverage = WalkSurfaceCoverage()   // 빌드 26: LiDAR 표면 조각 판정 (빌드 33: 벽·천장·바닥·계단 표면 기준)
  private var stairDetector = WalkStairDetector()       // 빌드 26: 단차 연속 → 계단 구역
  private var surfaceSummary = WalkSurfaceSummary()     // 빌드 33: 아직 안 본 표면 조각 요약 (0.2초마다 계산)
  private var lastSurfaceSummaryTime: TimeInterval = 0
  private var coverageCells: [String: WalkCoverageCell] = [:]
  private var guideStartHeading: Float?
  private var guideStartPos: SIMD3<Float>?
  private var guideHeading: Float = 0
  private var guideRelYaw: Float = 0
  private var guideLevel: Int = 0
  private var captureLastYaw: Float?
  private var lastGuideEmit: TimeInterval = 0
  private var lastDoorCheck: TimeInterval = 0
  private var doorPlaneCountCache = 0
  private var pendingCoverageKey: String?
  private var pendingCoverageSector = -1
  private var lastCoveragePayload: [String: Any]?

  // 빌드 27: 초광각(카메라 엔진) 방향 커버리지 가이드 — CoreMotion deviceMotion
  private let motionManager = CMMotionManager()
  private let motionQueue: OperationQueue = {
    let q = OperationQueue()
    q.name = "kr.co.laim.walk.motion"
    q.maxConcurrentOperationCount = 1
    q.qualityOfService = .userInteractive
    return q
  }()
  private var motionGuideActive = false         // 카메라 모드 + 자이로 방향 추적 중 → onGuide 를 방향 가이드로 보낸다
  private var motionRunning = false
  private var motionLastStamp: TimeInterval = 0 // 마지막 deviceMotion.timestamp (dt 계산용)
  private var motionYaw: Float = 0              // 스캔 시작 기준 시계방향 회전각 (도, 0~360)
  private var motionPitch: Float = 0            // 카메라 기울기 (도, + 위) — 중력(gravity.z)으로 계산
  private var motionHasSample = false
  private var motionLastSampleTime: TimeInterval = 0
  private var motionStartTime: TimeInterval = 0
  private var guideTimer: Timer?
  private static let motionCellKey = "motion"   // 초광각 방향 모드 — 위치가 없어 360° 한 칸(cell)으로만 센다

  /// computeGuide 결과 — 한 프레임에서 캡처 판정·이벤트·안내 문구를 모두 이걸로 만든다
  private struct GuideSnapshot {
    var hint: String
    var delta: Float
    var targetSector: Int
    var targetYaw: Float
    var moveDeg: Float?
    var sectors: [Int]
    var filled: Int
    var complete: Bool
    var targetCount: Int
    var cellKey: String
    var cellsVisited: Int
    var cellsComplete: Int
    var arrowDeg: Float
    var hasArrow: Bool
  }

  // 두 점 측정 상태
  private var measurePoints: [SIMD3<Float>] = []
  private let overlayRoot = SCNNode()
  // 빌드 31 · AR 커버리지 표시 — 이미 찍은 표면 조각만 라임색으로 그리는 노드 (overlayRoot 와 따로 둠 — 줄자 표시가 지우지 않게)
  private let coverageOverlay = WalkCoverageOverlay()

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
    scene.rootNode.addChildNode(coverageOverlay.root)
    arView.session.delegate = self
    addSubview(arView)

    // 핀치로 배율 조절 (미리보기 위 어디서나 두 손가락)
    let pinch = UIPinchGestureRecognizer(target: self, action: #selector(handlePinch(_:)))
    pinch.delegate = self
    pinch.cancelsTouchesInView = false
    addGestureRecognizer(pinch)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    arView.frame = bounds
    fallbackLayer?.frame = bounds
  }

  deinit {
    guideTimer?.invalidate()
    motionManager.stopDeviceMotionUpdates()
    arView.session.pause()
    if let session = avSession {
      avQueue.async { session.stopRunning() }
    }
  }

  // MARK: - JS props

  func setActive(_ value: Bool) {
    guard value != active else { return }
    active = value
    if value {
      arUnavailable = false
      arPausedForLens = false
      requestCameraThenStart()
    } else {
      stopCapture()
    }
  }

  func setMode(_ value: String) {
    let next = value == "measure" ? "measure" : "walk"
    guard next != mode else { return }
    mode = next
    if mode == "measure" {
      // AR 줄자(raycast)는 ARKit 표준(1× 와이드) 렌즈만 쓴다
      selectedLens = .wide
      zoomFactor = 1.0
    }
    if active {
      reconcileEngine()
      emitLens(force: true)
    }
  }

  /// "ultraWide" | "wide" | "telephoto" — 렌즈를 바꾸면 배율은 그 렌즈의 1.0× 로 초기화한다.
  /// 같은 렌즈를 다시 누르면 그 렌즈의 기본(1.0×)으로 되돌린다 (1× 면 AR 추적 복귀).
  func setLens(_ value: String?) {
    guard let raw = value, let lens = WalkLens(rawValue: raw) else { return }
    guard mode != "measure" else {
      emitLens(force: true)
      return
    }
    if lens != selectedLens {
      // 이 기기에 없는 렌즈면 무시하고 지금 상태를 다시 알린다
      guard WalkCaptureView.lensDevices[lens] != nil else {
        emitLens(force: true)
        return
      }
      selectedLens = lens
      zoomFactor = 1.0
      if active { reconcileEngine() }
      emitLens(force: true)
      return
    }
    // 같은 렌즈를 다시 눌렀다 → 기본(1.0×)으로 되돌리고 엔진을 다시 맞춘다 (1× wide 면 AR 추적 복귀)
    zoomFactor = 1.0
    if active { reconcileEngine() }
    emitLens(force: true)
  }

  /// selectedLens 기준 상대 배율 (1.0 = 렌즈 기본 화각). 안전 범위로 잘라 적용한다.
  func setZoom(_ value: Double?) {
    guard let value = value, value.isFinite else { return }
    guard mode != "measure" else {
      emitLens(force: true)
      return
    }
    let target = WalkCaptureView.clampedZoom(CGFloat(value), for: selectedLens)
    guard abs(target - zoomFactor) > 0.0005 else { return }
    zoomFactor = target
    if active {
      reconcileEngine()
    }
    emitLens(force: true)
  }

  /// LiDAR 메시(ARMeshAnchor) 저장 여부. 켜져 있고 LiDAR 지원 기기면 AR 세션을 mesh 모드로 다시 연다.
  func setMeshCapture(_ value: Bool) {
    guard value != meshRequested else { return }
    meshRequested = value
    guard active, mode == "walk" else { return }
    if arRunning {
      arView.session.pause()
      arRunning = false
    }
    reconcileEngine()
  }

  // MARK: - 권한 · 시작

  private func requestCameraThenStart() {
    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .authorized:
      reconcileEngine()
    case .notDetermined:
      AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
        DispatchQueue.main.async {
          guard let self = self, self.active else { return }
          if granted {
            self.reconcileEngine()
          } else {
            self.onStatus(["state": "denied", "message": "카메라 권한이 필요해요."])
          }
        }
      }
    default:
      onStatus(["state": "denied", "message": "카메라 권한이 꺼져 있어요. 설정에서 카메라를 허용해 주세요."])
    }
  }

  private enum Engine {
    case none
    case ar
    case camera
  }

  /// 지금 렌즈·배율·모드에서 써야 할 엔진.
  /// AR 은 표준 1× (또는 월드 트래킹 초광각 포맷이 있으면 0.5×) 에서만 쓴다.
  private func desiredEngine() -> Engine {
    guard active else { return .none }
    if mode == "measure" {
      return (ARWorldTrackingConfiguration.isSupported && !arUnavailable) ? .ar : .camera
    }
    guard ARWorldTrackingConfiguration.isSupported, !arUnavailable,
          AVCaptureDevice.authorizationStatus(for: .video) == .authorized else {
      return .camera
    }
    if selectedLens == .wide && abs(zoomFactor - 1.0) < WalkCaptureView.zoomEpsilon {
      return .ar
    }
    if selectedLens == .ultraWide && abs(zoomFactor - 1.0) < WalkCaptureView.zoomEpsilon &&
        WalkCaptureView.arUltraWideVideoFormat != nil {
      return .ar
    }
    return .camera
  }

  private func cameraReason() -> String {
    if arUnavailable { return "ar_failed" }
    if !ARWorldTrackingConfiguration.isSupported { return "ar_unsupported" }
    return "lens"
  }

  /// 현재 렌즈·배율에 맞춰 엔진을 맞춘다. 꼭 필요할 때만 전환한다.
  private func reconcileEngine() {
    guard active else { return }
    let want = desiredEngine()
    if want == .ar {
      if arRunning { return }
      engineToken += 1
      let token = engineToken
      teardownCameraEngine { [weak self] in
        guard let self = self, token == self.engineToken, self.active, self.desiredEngine() == .ar else { return }
        self.startARSession(lens: self.selectedLens)
      }
      return
    }

    // 카메라 엔진
    let lens = selectedLens
    var pausedARNow = false
    if arRunning {
      arView.session.pause()
      arRunning = false
      arPausedForLens = true
      pausedARNow = true
    }
    if usingFallback, !fallbackStarting, let session = avSession, let currentLens = cameraLens {
      if currentLens == lens {
        // 이미 같은 카메라 세션 — 배율만 바꾼다
        applyZoom(zoomFactor)
        if session.isRunning {
          emitLens(force: true)
          return
        }
      } else {
        // 같은 세션에서 입력만 갈아 끼운다 (미리보기 깜빡임 없음)
        swapCameraInput(to: lens)
        return
      }
    }
    startCameraEngine(lens: lens, reason: cameraReason(), initialDelay: pausedARNow ? 0.25 : 0.0)
  }

  // MARK: - AR 엔진

  private func startARSession(lens: WalkLens) {
    // 빌드 27: AR 엔진으로 돌아오면 초광각 자이로 방향 가이드는 멈춘다 (AR 이 방위·위치를 맡는다)
    stopMotionGuide()
    let config = ARWorldTrackingConfiguration()
    config.planeDetection = [.horizontal, .vertical]
    config.worldAlignment = .gravity
    config.isLightEstimationEnabled = false
    config.environmentTexturing = .none
    // LiDAR 메시 — AR 위치와 같은 월드 좌표계의 ARMeshAnchor 를 받는다 (지원 기기 + 요청 시에만)
    meshAnchors.removeAll()
    surfaceCoverage.reset()
    coverageOverlay.reset()
    meshCaptureActive = false
    if meshRequested, mode == "walk", WalkCaptureView.lidarMeshSupported {
      config.sceneReconstruction = .mesh
      meshCaptureActive = true
    }
    // AR 평면 — planeDetection(.horizontal/.vertical)으로 ARKit 이 찾은 평면을 함께 모은다
    planeAnchors.removeAll()
    planeCaptureActive = mode == "walk"
    var activeLens: WalkLens = .wide
    if lens == .ultraWide, let format = WalkCaptureView.arUltraWideVideoFormat {
      config.videoFormat = format
      activeLens = .ultraWide
    }
    arActiveLens = activeLens
    arView.isHidden = false
    arView.session.run(config, options: [.resetTracking, .removeExistingAnchors])
    usingFallback = false
    fallbackStarting = false
    arRunning = true
    arPausedForLens = false
    // AR 세션이 새 좌표계로 시작되면(스캔 중 렌즈 전환 후 복귀 등) 커버리지도 새 기준으로 다시 센다
    if walkRunning { resetCoverage() }
    emitLens(force: true)
    onStatus(["state": "running", "mode": "ar", "lens": activeLens.rawValue, "zoom": 1.0])
  }

  private func stopCapture() {
    walkRunning = false
    stopMotionGuide()
    coverageOverlay.reset()
    engineToken += 1
    arView.session.pause()
    arRunning = false
    if let session = avSession {
      avSession = nil
      avOutput = nil
      avInput = nil
      avQueue.async { session.stopRunning() }
    }
    cameraDevice = nil
    cameraLens = nil
    cameraSwapInFlight = false
    removePreviewLayer()
    usingFallback = false
    fallbackStarting = false
    arPausedForLens = false
    onStatus(["state": "stopped"])
    emitLens(force: true)
  }

  // MARK: - 카메라 엔진 (AVCaptureSession)

  private func teardownCameraEngine(_ completion: @escaping () -> Void) {
    guard let session = avSession else {
      clearCameraState()
      completion()
      return
    }
    avSession = nil
    avOutput = nil
    avInput = nil
    cameraDevice = nil
    cameraLens = nil
    cameraSwapInFlight = false
    usingFallback = false
    fallbackStarting = false
    removePreviewLayer()
    avQueue.async {
      session.stopRunning()
      DispatchQueue.main.async {
        completion()
      }
    }
  }

  private func clearCameraState() {
    if let session = avSession {
      avSession = nil
      avQueue.async { session.stopRunning() }
    }
    avOutput = nil
    avInput = nil
    cameraDevice = nil
    cameraLens = nil
    cameraSwapInFlight = false
    usingFallback = false
    fallbackStarting = false
    removePreviewLayer()
  }

  private func removePreviewLayer() {
    fallbackLayer?.removeFromSuperlayer()
    fallbackLayer = nil
  }

  private func attachPreviewLayer(session: AVCaptureSession) {
    removePreviewLayer()
    let layer = AVCaptureVideoPreviewLayer(session: session)
    layer.videoGravity = .resizeAspectFill
    layer.frame = bounds
    self.layer.addSublayer(layer)
    fallbackLayer = layer
  }

  private func startCameraEngine(lens: WalkLens, reason: String, initialDelay: TimeInterval) {
    guard AVCaptureDevice.authorizationStatus(for: .video) == .authorized else {
      onStatus(["state": "denied", "message": "카메라 권한이 필요해요."])
      return
    }
    let actualLens: WalkLens = WalkCaptureView.lensDevices[lens] != nil ? lens : .wide
    guard let device = WalkCaptureView.lensDevices[actualLens] else {
      onStatus(["state": "failed", "message": "카메라를 열 수 없어요."])
      return
    }
    // 이전 카메라 세션이 남아 있으면 정리 (새 세션 시작 전에 카메라를 놓는다)
    if let old = avSession {
      avSession = nil
      avOutput = nil
      avInput = nil
      removePreviewLayer()
      avQueue.async { old.stopRunning() }
    }
    engineToken += 1
    let token = engineToken
    fallbackStarting = true
    usingFallback = true
    arRunning = false
    arView.isHidden = true
    onStatus(["state": "fallback", "mode": "camera", "message": reason, "lens": actualLens.rawValue])

    let attempt = { [weak self] in
      guard let self = self, token == self.engineToken, self.active, self.desiredEngine() == .camera else { return }
      self.startCameraEngineAttempt(device: device, lens: actualLens, token: token, attempt: 0)
    }
    if initialDelay > 0 {
      DispatchQueue.main.asyncAfter(deadline: .now() + initialDelay, execute: attempt)
    } else {
      attempt()
    }
  }

  private func startCameraEngineAttempt(device: AVCaptureDevice, lens: WalkLens, token: Int, attempt: Int) {
    avQueue.async { [weak self] in
      guard let self = self else { return }
      var input: AVCaptureDeviceInput?
      var output: AVCaptureVideoDataOutput?
      var ready = false
      if let candidate = try? AVCaptureDeviceInput(device: device) {
        let session = AVCaptureSession()
        session.beginConfiguration()
        if session.canSetSessionPreset(.hd1280x720) {
          session.sessionPreset = .hd1280x720
        }
        if session.canAddInput(candidate) {
          session.addInput(candidate)
          let out = AVCaptureVideoDataOutput()
          out.alwaysDiscardsLateVideoFrames = true
          out.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
          if session.canAddOutput(out) {
            session.addOutput(out)
            out.setSampleBufferDelegate(self, queue: self.avQueue)
            input = candidate
            output = out
            ready = true
          }
        }
        session.commitConfiguration()
        if ready {
          session.startRunning()
        }
        DispatchQueue.main.async {
          guard token == self.engineToken, self.active, self.desiredEngine() == .camera else {
            // 그새 다른 엔진으로 바뀌었다 → 방금 만든 세션 정리
            if ready { self.avQueue.async { session.stopRunning() } }
            if token == self.engineToken {
              self.fallbackStarting = false
              self.usingFallback = false
            }
            return
          }
          if ready, let input = input, let output = output {
            self.avSession = session
            self.avInput = input
            self.avOutput = output
            self.cameraDevice = device
            self.cameraLens = lens
            self.fallbackStarting = false
            self.attachPreviewLayer(session: session)
            self.applyZoom(self.zoomFactor)
            // 빌드 29: 스캔 중 엔진이 카메라(0.5×·줌)로 바뀌었으면 노출·화밸을 고정한다
            if self.walkRunning && self.mode == "walk" { self.lockCameraExposureAndWhiteBalance() }
            self.emitLens(force: true)
            self.onStatus(["state": "running", "mode": "camera", "lens": lens.rawValue, "zoom": Double(self.zoomFactor)])
            // 빌드 27: 스캔 도중 AR→카메라 엔진(초광각·줌)으로 바뀌면 자이로 방향 가이드를 새로 시작한다
            if self.walkRunning && self.mode == "walk" && !self.motionRunning {
              self.resetCoverage()
              self.startMotionGuide()
            }
          } else if attempt < 8 {
            // ARKit 이 카메라 하드웨어를 놓기까지 잠깐 걸릴 수 있다 → 0.2초 뒤 다시 시도
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { [weak self] in
              guard let self = self, token == self.engineToken, self.active, self.desiredEngine() == .camera else { return }
              self.startCameraEngineAttempt(device: device, lens: lens, token: token, attempt: attempt + 1)
            }
          } else {
            self.failCameraStart(token: token)
          }
        }
      } else {
        DispatchQueue.main.async { self.failCameraStart(token: token) }
      }
    }
  }

  private func failCameraStart(token: Int) {
    guard token == engineToken else { return }
    fallbackStarting = false
    usingFallback = false
    cameraDevice = nil
    cameraLens = nil
    onStatus(["state": "failed", "message": "카메라를 열 수 없어요."])
  }

  /// 카메라 세션은 그대로 두고 입력(렌즈)만 바꾼다. 한 번에 하나만 진행하고,
  /// 진행 중에 렌즈를 또 고르면 끝날 때 한 번 더 맞춘다.
  private func swapCameraInput(to lens: WalkLens) {
    if cameraSwapInFlight { return }
    guard let session = avSession, let oldInput = avInput, let oldDevice = cameraDevice else {
      startCameraEngine(lens: lens, reason: cameraReason(), initialDelay: 0.0)
      return
    }
    guard let newDevice = WalkCaptureView.lensDevices[lens], newDevice !== oldDevice,
          let newInput = try? AVCaptureDeviceInput(device: newDevice) else {
      emitLens(force: true)
      return
    }
    cameraSwapInFlight = true
    let token = engineToken
    avQueue.async { [weak self] in
      guard let self = self else { return }
      session.beginConfiguration()
      session.removeInput(oldInput)
      var swapped = false
      if session.canAddInput(newInput) {
        session.addInput(newInput)
        swapped = true
      } else {
        session.addInput(oldInput)
      }
      session.commitConfiguration()
      DispatchQueue.main.async {
        self.cameraSwapInFlight = false
        guard token == self.engineToken, self.active, self.desiredEngine() == .camera, self.avSession === session else { return }
        guard swapped else {
          // 입력 교체 실패 → 세션을 새로 만든다
          if self.selectedLens != lens {
            self.reconcileEngine()
          } else {
            self.startCameraEngine(lens: lens, reason: self.cameraReason(), initialDelay: 0.0)
          }
          return
        }
        self.avInput = newInput
        self.cameraDevice = newDevice
        self.cameraLens = lens
        if self.selectedLens != lens {
          // 그새 다른 렌즈를 골랐다 → 한 번 더 맞춘다
          self.reconcileEngine()
          return
        }
        self.applyZoom(self.zoomFactor)
        self.emitLens(force: true)
      }
    }
  }

  /// 배율을 적용한다. clamp 는 minAvailable ~ min(maxAvailable, 5.0) (+ 실제 배율 5.0 이하).
  private func applyZoom(_ factor: CGFloat) {
    guard usingFallback, let device = cameraDevice else { return }
    let lo = max(1.0, device.minAvailableVideoZoomFactor)
    let hi = max(lo, min(device.maxAvailableVideoZoomFactor, WalkCaptureView.maxRelativeZoom))
    let target = max(lo, min(hi, factor))
    do {
      try device.lockForConfiguration()
      if device.isRampingVideoZoom {
        device.cancelVideoZoomRamp()
      }
      device.videoZoomFactor = target
      // 빌드 29: 스캔 도중 배율을 바꾸면 노출이 다시 흔들린다 → 한 번 자동 노출로 맞춘 뒤 다시 고정한다
      if walkRunning && WalkCaptureView.cameraScanLockEnabled {
        if device.isExposureModeSupported(.autoExpose) { device.exposureMode = .autoExpose }
        if device.isWhiteBalanceModeSupported(.locked) { device.whiteBalanceMode = .locked }
      }
      device.unlockForConfiguration()
    } catch {
      // 잠금 실패는 무시 (크래시 방지) — 다음 기회에 다시 적용된다
    }
  }

  // MARK: - 빌드 29: 카메라 엔진(0.5×·줌) 스캔 중 노출·화이트밸런스 고정 (AE/AWB lock)
  //  프레임마다 노출·색온도가 흔들리면 3D 질감과 자동 로드뷰 이음매의 색이 달라진다.
  //  스캔을 시작할 때 한 번 자동으로 맞춘 뒤 고정하고(exposureMode = .autoExpose 는 한 번 조절 뒤 스스로 .locked 가 된다 ·
  //  whiteBalanceMode = .locked), 스캔이 끝나면 연속 자동으로 되돌린다. 지원하지 않는 기기·실패는 조용히 넘어간다.
  //  ※ 아주 어두운 곳으로 옮겨 가면 고정 노출이라 화면이 어두울 수 있다 — 문제가 되면 cameraScanLockEnabled = false 로 끈다.
  static let cameraScanLockEnabled = true

  private func lockCameraExposureAndWhiteBalance() {
    guard WalkCaptureView.cameraScanLockEnabled, usingFallback, let device = cameraDevice else { return }
    do {
      try device.lockForConfiguration()
      if device.isExposureModeSupported(.autoExpose) {
        device.exposureMode = .autoExpose
      }
      if device.isWhiteBalanceModeSupported(.locked) {
        device.whiteBalanceMode = .locked
      }
      device.unlockForConfiguration()
    } catch {
      // 잠금 실패는 무시 (크래시 방지)
    }
  }

  private func unlockCameraExposureAndWhiteBalance() {
    guard usingFallback, let device = cameraDevice else { return }
    do {
      try device.lockForConfiguration()
      if device.isExposureModeSupported(.continuousAutoExposure) {
        device.exposureMode = .continuousAutoExposure
      }
      if device.isWhiteBalanceModeSupported(.continuousAutoWhiteBalance) {
        device.whiteBalanceMode = .continuousAutoWhiteBalance
      }
      device.unlockForConfiguration()
    } catch {
      // 무시
    }
  }

  // MARK: - 핀치 줌 (UIPinchGestureRecognizer)

  @objc private func handlePinch(_ gesture: UIPinchGestureRecognizer) {
    guard active, mode != "measure" else { return }
    switch gesture.state {
    case .began:
      pinchStartZoom = arRunning ? 1.0 : zoomFactor
    case .changed:
      let startingFromAR = arRunning
      let desired = WalkCaptureView.clampedZoom(pinchStartZoom * gesture.scale, for: selectedLens)
      if startingFromAR {
        // AR 추적 중에는 살짝 흔들린 핀치는 무시하고, 5% 이상 벗어나면 카메라 엔진으로 바꿔 배율을 적용한다
        if abs(gesture.scale - 1.0) < 0.05 {
          return
        }
        guard desired > 1.0 + WalkCaptureView.zoomEpsilon else { return }
        zoomFactor = desired
        reconcileEngine()
        emitLens(force: false)
        return
      }
      guard abs(desired - zoomFactor) > 0.002 else { return }
      zoomFactor = desired
      if usingFallback {
        applyZoom(desired)
      }
      emitLens(force: false)
    case .ended, .cancelled, .failed:
      // 핀치를 되돌려 1×·wide 가 되면 AR 추적으로 복귀
      if active, desiredEngine() == .ar, !arRunning {
        reconcileEngine()
      }
      emitLens(force: true)
    default:
      break
    }
  }

  override func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
    if gestureRecognizer is UIPinchGestureRecognizer {
      return active && mode != "measure" && WalkCaptureView.lensDevices[selectedLens] != nil
    }
    return super.gestureRecognizerShouldBegin(gestureRecognizer)
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool {
    return true
  }

  // MARK: - 렌즈 상태 이벤트

  private func emitLens(force: Bool) {
    let now = CACurrentMediaTime()
    if !force && now - lastLensEmit < 0.06 { return }
    lastLensEmit = now
    let lens = selectedLens
    let optical = WalkCaptureView.opticalFactor(for: lens)
    var engineName = "idle"
    if arRunning {
      engineName = "ar"
    } else if usingFallback {
      engineName = fallbackStarting ? "starting" : "camera"
    }
    let payload: [String: Any] = [
      "lens": lens.rawValue,
      "zoom": Double(zoomFactor),
      "effectiveZoom": Double(optical * zoomFactor),
      "engine": engineName,
      "arRunning": arRunning,
      "arPaused": arPausedForLens,
      "lenses": WalkCaptureView.lensCapabilities,
    ]
    onLens(payload)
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

    // 360° 가이드 — 카메라 방위(yaw) · 위치 칸(2m) · 층(level)
    if let h = WalkCoverage.heading(of: frame.camera.transform) {
      guideHeading = h
      if guideStartHeading == nil {
        guideStartHeading = h
        guideStartPos = pos
      }
    }
    if let start = guideStartHeading {
      guideRelYaw = WalkCoverage.relativeYaw(startHeading: start, heading: guideHeading)
    }
    guidePitch = WalkCoverage.pitchDegrees(of: frame.camera.transform)
    // 빌드 31 · 계단 구역 판정을 먼저 갱신 — 계단 표면(detail)은 계단 구역에서 완화 기준(50°·2.4m)으로 찍힘을 인정한다
    _ = stairDetector.update(pos: pos, now: now)
    // 빌드 33 · LiDAR 표면 커버리지 — 벽·천장·바닥·계단 조각이 화각·입사각·거리·가림 안에 들어왔나로 센다
    // (안에서 0.1초 메시 / 0.05초 특징 / 0.06초 전수 보임 검사로 나눠 돌린다 — 라운드로빈 배치 없음)
    if meshCaptureActive {
      let viewSize = bounds.size.width > 1 && bounds.size.height > 1 ? bounds.size : UIScreen.main.bounds.size
      surfaceCoverage.tick(frame: frame, now: now, stairActive: stairDetector.isStairZone(now: now), viewSize: viewSize)
      // AR 커버리지 표시 — 본 조각을 라임색 진하기 단계로 그린다 (revision 바뀔 때만 · 0.12초 간격)
      coverageOverlay.update(revision: surfaceCoverage.revision, now: now, camPos: pos) { limit, cam in
        self.surfaceCoverage.coveredDisplayCells(limit: limit, camPos: cam)
      }
      // 안내용 요약(아직 안 본 조각 수 · 가장 가까운 안 본 조각 방향) — 0.2초마다 (전에는 매 프레임)
      if now - lastSurfaceSummaryTime >= WalkCoverageRules.targetInterval {
        lastSurfaceSummaryTime = now
        surfaceSummary = surfaceCoverage.guideSummary(
          camPos: pos,
          startHeading: guideStartHeading ?? 0,
          currentRelYaw: guideRelYaw
        )
      }
    } else {
      surfaceSummary = WalkSurfaceSummary()
    }
    if let base = guideStartPos {
      guideLevel = Int(((pos.y - base.y) / WalkCoverage.levelHeight).rounded(.down))
    }
    // 문(ARPlaneAnchor classification == .door)은 0.5초마다 다시 센다 — 다 찍은 구역에서 "문 밖으로" 안내에 쓴다
    if now - lastDoorCheck > 0.5 {
      lastDoorCheck = now
      var doors = 0
      for plane in planeAnchors.values where planeClassName(plane) == "door" {
        doors += 1
      }
      doorPlaneCountCache = doors
    }

    let tracking = trackingName(frame.camera.trackingState)
    let snap = computeGuide(pos: pos, speed: speed, tracking: tracking)
    let hint = snap.hint

    // 캡처 조건: 이동 거리(기존) · 회전 각도(yaw, 제자리 회전) · 한 방향 머무름(덜 찬 섹터 채우기)
    let sinceLast = now - captureLastTime
    var moved = Float.greatestFiniteMagnitude
    if let lp = captureLastPos {
      moved = simd_distance(lp, pos)
    }
    var yawSinceLast: Float = 180
    if let ly = captureLastYaw {
      yawSinceLast = abs(WalkCoverage.signedDelta(from: ly, to: guideRelYaw))
    }
    let moveReady = sinceLast >= captureInterval && moved >= captureMinMove
    let turnReady = sinceLast >= WalkCoverage.rotationCaptureMinInterval && yawSinceLast >= WalkCoverage.yawCaptureStepDegrees
    let holdReady = !snap.complete && snap.targetSector >= 0 && abs(snap.delta) <= WalkCoverage.holdToleranceDegrees
      && sinceLast >= captureInterval && snap.targetCount < WalkCoverage.sectorMinFrames
    // 빌드 26: 위·아래로 들면(기울기 15° 변화) 천장 단차·간접등·틈새 디테일을 찍는다
    var pitchSinceLast: Float = 180
    if let lp = captureLastPitch {
      pitchSinceLast = abs(guidePitch - lp)
    }
    let pitchReady = sinceLast >= WalkCoverage.rotationCaptureMinInterval && pitchSinceLast >= WalkCoverage.pitchCaptureStepDegrees
    var captureKind = ""
    if !reachedFull && !saving && capturedCount < captureMaxFrames && sinceLast > 0 {
      if moveReady {
        captureKind = "move"
      } else if turnReady {
        captureKind = "turn"
      } else if pitchReady {
        captureKind = "pitch"
      } else if holdReady {
        captureKind = "hold"
      }
    }

    if !captureKind.isEmpty {
      captureLastTime = now
      captureLastPos = pos
      captureLastYaw = guideRelYaw
      captureLastPitch = guidePitch
      saving = true
      let index = capturedCount + 1
      let sector = WalkCoverage.sectorIndex(guideRelYaw)
      pendingCoverageKey = snap.cellKey
      pendingCoverageSector = sector
      let entry: [String: Any] = [
        "i": index,
        "t": Double(now - walkStartTime),
        "px": Double(pos.x),
        "py": Double(pos.y),
        "pz": Double(pos.z),
        "m": matrixArray(frame.camera.transform),
        "intrinsics": matrix3Array(frame.camera.intrinsics),
        "imageWidth": Double(frame.camera.imageResolution.width),
        "imageHeight": Double(frame.camera.imageResolution.height),
        "lens": arActiveLens.rawValue,
        "zoom": 1.0,
        "yaw": Double(guideRelYaw),
        "pitch": Double(guidePitch),
        "sector": sector,
        "capture": captureKind,
      ]
      emitGuide(now: now, snapshot: snap)
      captureARFrame(frame.capturedImage, index: index, entry: entry, speed: speed, tracking: tracking, hint: hint)
      return
    }

    // 가이드(노란 야간 투시 오버레이)용 — 10Hz 로 방위·남은 방향·섹터 상태를 보낸다
    emitGuide(now: now, snapshot: snap)

    // 캡처가 없어도 안내 문구가 바뀌면 알린다 (멈춰 있을 때 등)
    if hint != lastHint || now - lastEmitTime > 2.0 {
      emitWalk("progress", hint: hint, speed: speed, tracking: tracking)
    }
  }

  // MARK: - 360° 가이드 커버리지 (빌드 23)

  private func resetCoverage() {
    coverageCells.removeAll()
    guideStartHeading = nil
    guideStartPos = nil
    guideHeading = 0
    guideRelYaw = 0
    guideLevel = 0
    captureLastYaw = nil
    captureLastPitch = nil
    guidePitch = 0
    lastGuideEmit = 0
    lastDoorCheck = 0
    doorPlaneCountCache = 0
    pendingCoverageKey = nil
    pendingCoverageSector = -1
    lastCoveragePayload = nil
    surfaceCoverage.reset()
    coverageOverlay.reset()
    stairDetector.reset()
    surfaceSummary = WalkSurfaceSummary()
    lastSurfaceSummaryTime = 0
  }

  private func applyCoverage(key: String, sector: Int) {
    var cell = coverageCells[key] ?? WalkCoverageCell()
    if sector >= 0 && sector < cell.sectors.count {
      cell.sectors[sector] += 1
    }
    cell.frames += 1
    coverageCells[key] = cell
  }

  private func coverageSummaryDict() -> [String: Any] {
    var complete = 0
    var filled = 0
    for (_, cell) in coverageCells {
      if cell.isComplete { complete += 1 }
      filled += cell.filledCount
    }
    let visited = coverageCells.count
    // 빌드 33 · 표면 기준 커버리지 요약 (LiDAR 메시가 있을 때만 — 벽·천장·바닥·계단 조각 수)
    var sc = (total: 0, covered: 0)
    if meshCaptureActive { sc = surfaceCoverage.surfaceCounts() }
    return [
      "cellsVisited": visited,
      "cellsComplete": complete,
      "sectorsFilled": filled,
      "sectorsTotal": visited * WalkCoverage.sectorCount,
      "surfaceTotal": sc.total,
      "surfaceCovered": sc.covered,
    ]
  }

  /// 다 찍은 칸에서 '아직 안 가 본 옆 칸'의 중심이 어느 방향인지 (오른쪽 +, 도). 없으면 nil
  private func nextCellDirection(pos: SIMD3<Float>) -> Float? {
    let size = WalkCoverage.cellSize
    let ix = Int((pos.x / size).rounded(.down))
    let iz = Int((pos.z / size).rounded(.down))
    let offsets: [(Int, Int)] = [(0, 1), (1, 0), (0, -1), (-1, 0)]
    var best: Float?
    var bestAbs = Float.greatestFiniteMagnitude
    for (ox, oz) in offsets {
      let nx = ix + ox
      let nz = iz + oz
      let key = "\(nx),\(nz),\(guideLevel)"
      if let existing = coverageCells[key], existing.frames > 0 { continue }
      let cx = (Float(nx) + 0.5) * size
      let cz = (Float(nz) + 0.5) * size
      let vx = cx - pos.x
      let vz = cz - pos.z
      if (vx * vx + vz * vz) < 0.0025 { continue }
      let moveHeading = atan2(vx, vz) * 180 / Float.pi
      let rel = WalkCoverage.relativeYaw(startHeading: guideStartHeading ?? 0, heading: moveHeading)
      let d = WalkCoverage.signedDelta(from: guideRelYaw, to: rel)
      let ads = abs(d)
      if ads < bestAbs {
        bestAbs = ads
        best = d
      }
    }
    return best
  }

  private func computeGuide(pos: SIMD3<Float>, speed: Float, tracking: String) -> GuideSnapshot {
    let key = WalkCoverage.cellKey(x: pos.x, z: pos.z, level: guideLevel)
    let cell = coverageCells[key] ?? WalkCoverageCell()
    let filled = cell.filledCount
    let complete = filled >= WalkCoverage.sectorCount
    var hint = "ok"
    var targetSector = -1
    var targetYaw: Float = 0
    var delta: Float = 0
    var moveDeg: Float?

    if usingFallback {
      hint = arPausedForLens ? "ar_paused" : "camera_mode"
    } else if tracking != "normal" {
      hint = "limited"
    } else if speed > 1.7 {
      hint = "slow_down"
    } else if complete {
      // 이 칸의 360° 를 다 채웠다 — 문·계단·옆 칸 쪽으로 이동 안내
      if doorPlaneCountCache > 0 {
        hint = "move_door"
      } else {
        moveDeg = nextCellDirection(pos: pos)
        hint = guideLevel != 0 ? "move_stairs" : "move_next"
      }
    } else {
      // 가장 가까운 '덜 찬' 섹터 (같은 거리면 오른쪽 우선)
      var best = Float.greatestFiniteMagnitude
      for i in 0..<WalkCoverage.sectorCount where cell.sectors[i] < WalkCoverage.sectorMinFrames {
        let d = WalkCoverage.signedDelta(from: guideRelYaw, to: Float(i) * WalkCoverage.sectorDegrees)
        let ads = abs(d)
        let better = ads < best - 0.01 || (abs(ads - best) <= 0.01 && d > 0 && delta <= 0)
        if better {
          best = ads
          targetSector = i
          targetYaw = Float(i) * WalkCoverage.sectorDegrees
          delta = d
        }
      }
      if targetSector >= 0 {
        if targetSector == WalkCoverage.sectorIndex(guideRelYaw) || abs(delta) <= WalkCoverage.holdToleranceDegrees {
          // 지금 보는 섹터가 아직 덜 찼거나 목표가 코앞 — 이 방향 그대로 머물러 한 장 더
          hint = "hold_still"
          delta = 0
          targetYaw = guideRelYaw
        } else if delta > 0 {
          hint = "turn_right"
        } else {
          hint = "turn_left"
        }
      }
    }

    var visited = 0
    var completeCells = 0
    for (_, c) in coverageCells {
      visited += 1
      if c.isComplete { completeCells += 1 }
    }
    let targetCount = targetSector >= 0 && targetSector < cell.sectors.count ? cell.sectors[targetSector] : 0
    let arrowDeg: Float = complete ? (moveDeg ?? 0) : delta
    let hasArrow: Bool = complete ? (moveDeg != nil) : (targetSector >= 0)

    return GuideSnapshot(
      hint: hint,
      delta: delta,
      targetSector: targetSector,
      targetYaw: targetYaw,
      moveDeg: moveDeg,
      sectors: cell.sectors,
      filled: filled,
      complete: complete,
      targetCount: targetCount,
      cellKey: key,
      cellsVisited: visited,
      cellsComplete: completeCells,
      arrowDeg: arrowDeg,
      hasArrow: hasArrow
    )
  }

  private func emitGuide(now: TimeInterval, snapshot s: GuideSnapshot) {
    guard now - lastGuideEmit >= WalkCoverage.guideInterval else { return }
    lastGuideEmit = now
    // 빌드 27: 카메라 엔진(초광각·줌)이면 자이로 기준 방위·기울기를, AR 이면 ARKit 자세를 싣는다
    let motion = motionGuideActive
    var payload: [String: Any] = [
      "state": "guide",
      "ar": arRunning && !usingFallback,
      "motion": motion,
      "hint": s.hint,
      "yaw": Double(motion ? motionYaw : guideRelYaw),
      "delta": Double(s.delta),
      "turnDeg": Double(abs(s.delta)),
      "targetSector": s.targetSector,
      "targetYaw": Double(s.targetYaw),
      "arrowDeg": Double(s.arrowDeg),
      "hasArrow": s.hasArrow,
      "sectors": s.sectors,
      "minFrames": WalkCoverage.sectorMinFrames,
      "filled": s.filled,
      "total": WalkCoverage.sectorCount,
      "cellComplete": s.complete,
      "cellsVisited": s.cellsVisited,
      "cellsComplete": s.cellsComplete,
      "doors": motion ? 0 : doorPlaneCountCache,
      "level": motion ? 0 : guideLevel,
      "pitch": Double(motion ? motionPitch : guidePitch),
      "stairs": motion ? 0 : stairDetector.zoneCount,
    ]
    if motion {
      // 노란 방향 막을 화면 가로에 매핑할 시야각(도) — 초광각은 1× 보다 넓다
      payload["hfov"] = WalkCaptureView.guideHfovDegrees(for: selectedLens, zoom: zoomFactor)
    }
    if let md = s.moveDeg {
      payload["moveDeg"] = Double(md)
    }
    // 빌드 33 · 표면 기준 커버리지 — 아직 안 본 표면 조각 수와 가장 가까운 안 본 조각의 방향·기울기 (JS 가 우선 안내)
    if meshCaptureActive && surfaceSummary.total > 0 {
      payload["surfaceMode"] = true
      payload["surfaceTotal"] = surfaceSummary.total
      payload["surfaceCovered"] = surfaceSummary.covered
      payload["surfacePending"] = surfaceSummary.pending
      if let t = surfaceSummary.target {
        payload["surfaceYaw"] = Double(t.yawDeltaDeg)
        payload["surfacePitch"] = Double(t.targetPitchDeg)
        payload["surfaceDist"] = Double(t.distanceM)
      }
    }
    lastCoveragePayload = payload
    onGuide(payload)
  }

  // MARK: - 빌드 27: 초광각(카메라 엔진) 방향 가이드 — CoreMotion deviceMotion

  /// 카메라 엔진(0.5× 초광각·망원·줌)에는 ARKit 위치 추적이 없다.
  /// 대신 CoreMotion deviceMotion 의 자이로(rotationRate)·중력(gravity)으로 시작 방향 기준 yaw 와 기울기(pitch)를
  /// 계산해, AR 모드와 같은 12방향(30°×12) 커버리지 규칙으로 방향 가이드를 보낸다.
  ///  · yaw  : 세계 수직축(중력 반대) 방향 각속도 성분을 적분 — 오른쪽(시계 방향) +
  ///  · pitch: gravity.z 로 바로 계산 — 카메라 앞(−z)이 수평이면 0°, 위를 보면 +
  private func startMotionGuide() {
    guard !motionRunning else { return }
    guard motionManager.isDeviceMotionAvailable else { return }
    motionYaw = 0
    motionPitch = 0
    motionHasSample = false
    motionLastStamp = 0
    motionLastSampleTime = 0
    motionStartTime = CACurrentMediaTime()
    captureLastYaw = nil
    captureLastPitch = nil
    motionRunning = true
    motionGuideActive = true
    motionManager.deviceMotionUpdateInterval = 1.0 / 30.0
    let queue = motionQueue
    motionManager.startDeviceMotionUpdates(using: .xArbitraryZVertical, to: queue) { [weak self] motion, _ in
      guard let motion = motion else { return }
      DispatchQueue.main.async {
        self?.applyMotion(motion)
      }
    }
    startGuideTimer()
  }

  private func stopMotionGuide() {
    guideTimer?.invalidate()
    guideTimer = nil
    if motionRunning {
      motionManager.stopDeviceMotionUpdates()
    }
    motionRunning = false
    motionGuideActive = false
    motionHasSample = false
    motionLastStamp = 0
    motionLastSampleTime = 0
    motionStartTime = 0
  }

  /// deviceMotion 한 샘플(메인 스레드) — 수직축 각속도를 적분해 yaw, 중력으로 pitch 를 갱신한다.
  private func applyMotion(_ motion: CMDeviceMotion) {
    guard motionRunning else { return }
    let now = CACurrentMediaTime()
    let g = motion.gravity
    let mag = (g.x * g.x + g.y * g.y + g.z * g.z).squareRoot()
    let dt: TimeInterval
    if motionLastStamp > 0 {
      dt = min(0.1, max(0.0, motion.timestamp - motionLastStamp))
    } else {
      dt = 0
    }
    motionLastStamp = motion.timestamp
    if mag > 0.2 {
      // 세계 위쪽(+up)을 기기 좌표로 나타낸 벡터 = −gravity. 폰을 위아래로 들지 않아도 이 축만 보면 방위 회전이 나온다.
      let ux = -g.x / mag
      let uy = -g.y / mag
      let uz = -g.z / mag
      let rr = motion.rotationRate
      // ω·u : 세계 위축 기준 반시계(왼쪽) 회전이 + → 오른쪽(시계) yaw 는 빼서 더한다
      let omegaUp = rr.x * ux + rr.y * uy + rr.z * uz
      if dt > 0 {
        motionYaw = WalkCoverage.normalize360(motionYaw - Float(omegaUp * dt) * 180 / Float.pi)
      }
      // 카메라 앞(−z)의 위쪽 성분 = gravity.z → 카메라가 수평이면 0°, 위를 보면 +
      let gz = max(-1.0, min(1.0, g.z / mag))
      motionPitch = Float(asin(gz) * 180 / Double.pi)
    }
    motionLastSampleTime = now
    motionHasSample = true
  }

  private func startGuideTimer() {
    guideTimer?.invalidate()
    // emitGuide 가 0.1초 간격으로 솎아 내므로, 타이머는 그 절반 간격으로 돌려 정확히 10Hz 가 되게 한다
    let timer = Timer(timeInterval: WalkCoverage.guideInterval / 2, repeats: true) { [weak self] _ in
      self?.motionGuideTick()
    }
    RunLoop.main.add(timer, forMode: .common)
    guideTimer = timer
  }

  /// 10Hz — 초광각·줌(카메라 엔진) 모드에서도 방향 가이드 스냅샷을 onGuide 로 보낸다.
  private func motionGuideTick() {
    guard walkRunning, motionGuideActive, usingFallback, !fallbackStarting else { return }
    let now = CACurrentMediaTime()
    // 첫 샘플을 기다리는 1초 동안은 경고하지 않는다 — 샘플이 오다 멤추면(1.5초) motion_limited
    let stale: Bool
    if motionHasSample {
      stale = now - motionLastSampleTime > 1.5
    } else {
      stale = now - motionStartTime > 1.0
    }
    let snap = computeMotionGuide(stale: stale)
    emitGuide(now: now, snapshot: snap)
  }

  /// 초광각 방향 모드의 가이드 판정 — AR computeGuide 와 같은 12방향 섹터 규칙(위치 칸 대신 360° 한 칸).
  private func computeMotionGuide(stale: Bool) -> GuideSnapshot {
    let key = WalkCaptureView.motionCellKey
    let cell = coverageCells[key] ?? WalkCoverageCell()
    let filled = cell.filledCount
    let complete = filled >= WalkCoverage.sectorCount
    var hint = "ok"
    var targetSector = -1
    var targetYaw: Float = 0
    var delta: Float = 0

    if stale {
      hint = "motion_limited"
    } else if !complete {
      // 가장 가까운 '덜 찬' 섹터 (같은 거리면 오른쪽 우선) — computeGuide 와 같은 규칙
      var best = Float.greatestFiniteMagnitude
      for i in 0..<WalkCoverage.sectorCount where cell.sectors[i] < WalkCoverage.sectorMinFrames {
        let d = WalkCoverage.signedDelta(from: motionYaw, to: Float(i) * WalkCoverage.sectorDegrees)
        let ads = abs(d)
        let better = ads < best - 0.01 || (abs(ads - best) <= 0.01 && d > 0 && delta <= 0)
        if better {
          best = ads
          targetSector = i
          targetYaw = Float(i) * WalkCoverage.sectorDegrees
          delta = d
        }
      }
      if targetSector >= 0 {
        if targetSector == WalkCoverage.sectorIndex(motionYaw) || abs(delta) <= WalkCoverage.holdToleranceDegrees {
          hint = "hold_still"
          delta = 0
          targetYaw = motionYaw
        } else if delta > 0 {
          hint = "turn_right"
        } else {
          hint = "turn_left"
        }
      }
    }

    let visited = cell.frames > 0 ? 1 : 0
    let completeCells = complete ? 1 : 0
    let targetCount = targetSector >= 0 && targetSector < cell.sectors.count ? cell.sectors[targetSector] : 0
    return GuideSnapshot(
      hint: hint,
      delta: delta,
      targetSector: targetSector,
      targetYaw: targetYaw,
      moveDeg: nil,
      sectors: cell.sectors,
      filled: filled,
      complete: complete,
      targetCount: targetCount,
      cellKey: key,
      cellsVisited: visited,
      cellsComplete: completeCells,
      arrowDeg: complete ? 0 : delta,
      hasArrow: !complete && targetSector >= 0
    )
  }

  /// 초광각·줌 모드에서 노란 방향 막이 화면 가로에 매핑할 시야각(도) — 1× 기준(64°)을 광학 배율·줌으로 나눠 환산
  private static func guideHfovDegrees(for lens: WalkLens, zoom: CGFloat) -> Double {
    let base = 64.0
    let opt = Double(WalkCaptureView.opticalFactor(for: lens))
    var eff = opt * Double(zoom)
    if !eff.isFinite || eff < 0.05 { eff = 1.0 }
    let half = base / 2 * Double.pi / 180
    let h = 2 * atan(tan(half) / eff) * 180 / Double.pi
    if !h.isFinite || h <= 1 { return base }
    return (h * 10).rounded() / 10
  }

  // MARK: - LiDAR 메시 앵커 (ARMeshAnchor)

  func session(_ session: ARSession, didAdd anchors: [ARAnchor]) {
    if meshCaptureActive {
      for case let mesh as ARMeshAnchor in anchors {
        meshAnchors[mesh.identifier] = mesh
      }
      surfaceCoverage.markDirty(anchors.compactMap { $0 as? ARMeshAnchor })
    }
    if planeCaptureActive {
      for case let plane as ARPlaneAnchor in anchors {
        planeAnchors[plane.identifier] = plane
      }
    }
  }

  func session(_ session: ARSession, didUpdate anchors: [ARAnchor]) {
    if meshCaptureActive {
      for case let mesh as ARMeshAnchor in anchors {
        meshAnchors[mesh.identifier] = mesh
      }
      surfaceCoverage.markDirty(anchors.compactMap { $0 as? ARMeshAnchor })
    }
    if planeCaptureActive {
      for case let plane as ARPlaneAnchor in anchors {
        planeAnchors[plane.identifier] = plane
      }
    }
  }

  func session(_ session: ARSession, didRemove anchors: [ARAnchor]) {
    for anchor in anchors {
      if meshCaptureActive {
        meshAnchors.removeValue(forKey: anchor.identifier)
      }
      if planeCaptureActive {
        planeAnchors.removeValue(forKey: anchor.identifier)
      }
    }
  }

  /// 이번 세션의 ARMeshAnchor 를 mesh.json 으로 저장 (vertex·face·transform — ARKit 월드 좌표, 미터)
  private func writeMeshFile(dir: URL?, anchors: [ARMeshAnchor]) {
    guard let dir = dir, !anchors.isEmpty else { return }
    var items: [[String: Any]] = []
    for anchor in anchors {
      let geo = anchor.geometry
      // ARGeometrySource(vertices)는 subscript 가 없다 — 버퍼를 offset·stride 로 직접 읽는다 (Apple 예제 방식)
      let vertices = geo.vertices
      let vCount = vertices.count
      var verts = [Double]()
      verts.reserveCapacity(vCount * 3)
      let vBase = vertices.buffer.contents()
      for i in 0..<vCount {
        let v = vBase.advanced(by: vertices.offset + vertices.stride * i).assumingMemoryBound(to: Float.self)
        verts.append(Double(v[0]))
        verts.append(Double(v[1]))
        verts.append(Double(v[2]))
      }
      let fCount = geo.faces.count
      var faces = [Int]()
      faces.reserveCapacity(fCount * 3)
      for f in 0..<fCount {
        let tri = geo.faces[f]
        for idx in tri {
          faces.append(Int(idx))
        }
      }
      items.append([
        "id": anchor.identifier.uuidString,
        "vertices": verts,
        "faces": faces,
        "transform": matrixArray(anchor.transform),
      ])
    }
    let payload: [String: Any] = [
      "version": 1,
      "unit": "m",
      "coordinateSpace": "arkit_world",
      "anchorCount": items.count,
      "anchors": items,
      "createdAt": ISO8601DateFormatter().string(from: Date()),
    ]
    saveQueue.async {
      if let data = try? JSONSerialization.data(withJSONObject: payload, options: []) {
        try? data.write(to: dir.appendingPathComponent("mesh.json"), options: .atomic)
      }
    }
  }

  // MARK: - AR 평면 (ARPlaneAnchor → planes.json)

  private func planeArea(_ plane: ARPlaneAnchor) -> Float {
    let e = plane.planeExtent
    return max(0, e.width) * max(0, e.height)
  }

  /// 큰 평면부터 최대 64개 (벽·바닥 같은 큰 면이 우선 · 아주 작은 조각은 생략)
  private func sortedPlanes(_ planes: [ARPlaneAnchor]) -> [ARPlaneAnchor] {
    let sorted = planes.sorted { planeArea($0) > planeArea($1) }
    return Array(sorted.prefix(64))
  }

  /// ARPlaneAnchor.Classification → 문자열 (.none 은 연관값이 있어 default 로 처리)
  private func planeClassName(_ plane: ARPlaneAnchor) -> String {
    switch plane.classification {
    case .wall:
      return "wall"
    case .floor:
      return "floor"
    case .ceiling:
      return "ceiling"
    case .table:
      return "table"
    case .seat:
      return "seat"
    case .window:
      return "window"
    case .door:
      return "door"
    default:
      return "unknown"
    }
  }

  private func planeClassCounts(_ planes: [ARPlaneAnchor]) -> [String: Int] {
    var counts: [String: Int] = [:]
    for plane in planes {
      let name = planeClassName(plane)
      counts[name] = (counts[name] ?? 0) + 1
    }
    return counts
  }

  /// 이번 세션의 ARPlaneAnchor 를 planes.json 으로 저장 (ARKit 월드 좌표, 미터 · width/height/rotationOnYAxis)
  private func writePlanesFile(dir: URL?, planes: [ARPlaneAnchor]) {
    guard let dir = dir, !planes.isEmpty else { return }
    var items: [[String: Any]] = []
    for plane in planes {
      let e = plane.planeExtent
      items.append([
        "id": plane.identifier.uuidString,
        "alignment": plane.alignment == .vertical ? "vertical" : "horizontal",
        "classification": planeClassName(plane),
        "transform": matrixArray(plane.transform),
        "center": [Double(plane.center.x), Double(plane.center.y), Double(plane.center.z)],
        "width": Double(e.width),
        "height": Double(e.height),
        "rotationOnYAxis": Double(e.rotationOnYAxis),
        "areaSqm": Double(max(0, e.width) * max(0, e.height)),
      ])
    }
    let payload: [String: Any] = [
      "version": 1,
      "unit": "m",
      "coordinateSpace": "arkit_world",
      "planeCount": items.count,
      "planes": items,
      "createdAt": ISO8601DateFormatter().string(from: Date()),
    ]
    saveQueue.async {
      if let data = try? JSONSerialization.data(withJSONObject: payload, options: []) {
        try? data.write(to: dir.appendingPathComponent("planes.json"), options: .atomic)
      }
    }
  }

  func session(_ session: ARSession, didFailWithError error: Error) {
    DispatchQueue.main.async { [weak self] in
      guard let self = self, self.active else { return }
      self.arUnavailable = true
      self.arRunning = false
      self.arView.session.pause()
      self.onStatus(["state": "fallback", "mode": "camera", "message": "ar_failed: \(error.localizedDescription)"])
      if self.desiredEngine() == .camera {
        self.startCameraEngine(lens: self.selectedLens, reason: "ar_failed", initialDelay: 0.25)
      }
    }
  }

  // MARK: - AVCaptureVideoDataOutputSampleBufferDelegate (카메라 엔진)

  func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
    guard walkRunning, usingFallback, !fallbackStarting, !reachedFull, !saving, capturedCount < captureMaxFrames else { return }
    guard let current = avOutput, output === current else { return }
    let now = CACurrentMediaTime()
    let sinceLast = now - captureLastTime
    // 빌드 27: 초광각·줌(카메라 엔진) 모드에서도 방향이 15°·기울기가 15° 바뀌면 AR 회전·기울기 캡처처럼 바로 한 장
    var trigger = ""
    if sinceLast >= captureInterval {
      trigger = "walk"
    } else if motionGuideActive, sinceLast >= WalkCoverage.rotationCaptureMinInterval {
      if let ly = captureLastYaw, abs(WalkCoverage.signedDelta(from: ly, to: motionYaw)) >= WalkCoverage.yawCaptureStepDegrees {
        trigger = "turn"
      } else if let lp = captureLastPitch, abs(motionPitch - lp) >= WalkCoverage.pitchCaptureStepDegrees {
        trigger = "pitch"
      }
    }
    guard !trigger.isEmpty else { return }
    guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
    captureLastTime = now
    saving = true
    let index = capturedCount + 1
    var entry: [String: Any] = [
      "i": index,
      "t": Double(now - walkStartTime),
      "cameraOnly": true,
      "lens": (cameraLens ?? selectedLens).rawValue,
      "zoom": Double(zoomFactor),
    ]
    // 이 렌즈 포맷의 기본 화각(도) — 실제 화각은 zoom 으로 나눠 추정 (서버에서 초점거리 환산용)
    if let device = cameraDevice {
      entry["fov"] = Double(device.activeFormat.videoFieldOfView)
    }
    if motionGuideActive {
      // 빌드 27: 초광각 방향 가이드 — 자이로 기준 상대 방위·기울기와 12방향 섹터를 프레임 기록에도 남긴다
      captureLastYaw = motionYaw
      captureLastPitch = motionPitch
      let sector = WalkCoverage.sectorIndex(motionYaw)
      pendingCoverageKey = WalkCaptureView.motionCellKey
      pendingCoverageSector = sector
      entry["yaw"] = Double(motionYaw)
      entry["pitch"] = Double(motionPitch)
      entry["sector"] = sector
      entry["capture"] = trigger
    }
    let hint = motionGuideActive ? "camera_mode" : (arPausedForLens ? "ar_paused" : "camera_mode")
    captureFrameBuffer(pixelBuffer, index: index, entry: entry, hint: hint)
  }

  // MARK: - 프레임 저장

  private func captureARFrame(_ pixelBuffer: CVPixelBuffer, index: Int, entry: [String: Any], speed: Float, tracking: String, hint: String) {
    let dir = framesDir
    saveQueue.async { [weak self] in
      guard let self = self else { return }
      let ok = self.writeJPEG(pixelBuffer: pixelBuffer, dir: dir, index: index)
      DispatchQueue.main.async {
        self.finishCapture(ok: ok, entry: entry, speed: speed, tracking: tracking, hint: hint, isCamera: false)
      }
    }
  }

  private func captureFrameBuffer(_ pixelBuffer: CVPixelBuffer, index: Int, entry: [String: Any], hint: String) {
    let dir = framesDir
    saveQueue.async { [weak self] in
      guard let self = self else { return }
      let ok = self.writeJPEG(pixelBuffer: pixelBuffer, dir: dir, index: index)
      DispatchQueue.main.async {
        self.finishCapture(ok: ok, entry: entry, speed: 0, tracking: "camera", hint: hint, isCamera: true)
      }
    }
  }

  private func finishCapture(ok: Bool, entry: [String: Any], speed: Float, tracking: String, hint: String, isCamera: Bool) {
    saving = false
    // 360° 가이드 커버리지 — 저장에 성공한 AR 프레임만 섹터에 한 장 더한다
    let covKey = pendingCoverageKey
    let covSector = pendingCoverageSector
    pendingCoverageKey = nil
    pendingCoverageSector = -1
    guard ok else {
      emitWalk("progress", hint: hint, speed: speed, tracking: tracking)
      return
    }
    // 빌드 27: 카메라(초광각) 프레임도 방향 섹터 커버리지에 센다
    if let key = covKey, covSector >= 0 {
      applyCoverage(key: key, sector: covSector)
    }
    capturedCount += 1
    if isCamera {
      cameraFrameCount += 1
    } else {
      arFrameCount += 1
    }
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
    // 빌드 23: 120장 상한 해제 — 하드 안전 상한(walkHardCapFrames)까지만 허용한다
    captureMaxFrames = max(1, min(WalkCaptureView.walkHardCapFrames, maxFrames))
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
    arFrameCount = 0
    cameraFrameCount = 0
    history = []
    lastHint = ""
    lastEmitTime = 0
    walkElapsed = 0
    walkStartTime = CACurrentMediaTime()
    lastMoveTime = walkStartTime
    walkRunning = true

    // 360° 가이드 — 새 스캔이므로 커버리지를 비우고 지금 보는 방향을 시작 방향(0°)으로 잡는다
    resetCoverage()
    if arRunning && !usingFallback, let frame = arView.session.currentFrame {
      if let h = WalkCoverage.heading(of: frame.camera.transform) {
        guideStartHeading = h
        guideHeading = h
        guideRelYaw = 0
      }
      let c = frame.camera.transform.columns.3
      guideStartPos = SIMD3<Float>(c.x, c.y, c.z)
    } else if usingFallback {
      // 빌드 27: 초광각·줌(카메라 엔진) — CoreMotion 자이로로 방향(360° 회전) 가이드를 시작
      startMotionGuide()
      // 빌드 29: 스캔 동안 노출·화이트밸런스 고정 (프레임 간 색·명암 일관성)
      lockCameraExposureAndWhiteBalance()
    }

    let walkMode = usingFallback ? "camera" : "ar"
    onWalk(["state": "started", "count": 0, "maxFrames": captureMaxFrames, "mode": walkMode, "lens": selectedLens.rawValue, "zoom": Double(zoomFactor)])
    promise.resolve([
      "ok": true,
      "dir": dir.path,
      "framesDir": fdir.path,
      "mode": walkMode,
      "lens": selectedLens.rawValue,
      "zoom": Double(zoomFactor),
      "maxFrames": captureMaxFrames,
    ])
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
    unlockCameraExposureAndWhiteBalance()
    stopMotionGuide()
    walkElapsed = walkStartTime > 0 ? max(0, CACurrentMediaTime() - walkStartTime) : 0

    let dir = captureDir
    let frames = listFrameFiles(dir)
    writeWalkFiles(dir: dir, frames: frames)

    // LiDAR 메시 — 이번 스캔에서 AR 이 돌았던 월드의 ARMeshAnchor 들
    let meshList = Array(meshAnchors.values)
    let meshSaved = meshCaptureActive && !meshList.isEmpty
    if meshSaved {
      writeMeshFile(dir: dir, anchors: meshList)
    }

    // AR 평면 — ARKit 이 찾은 벽·바닥·천장·문·창 (planes.json · 분류 포함)
    let planeList = sortedPlanes(Array(planeAnchors.values))
    let planesSaved = planeCaptureActive && !planeList.isEmpty
    if planesSaved {
      writePlanesFile(dir: dir, planes: planeList)
    }
    let planeClasses = planeClassCounts(planeList)

    let resolveWithMap: (Bool) -> Void = { [weak self] worldMapSaved in
      guard let self = self else { return }
      let payload: [String: Any] = [
        "ok": true,
        "dir": dir?.path ?? "",
        "count": frames.count,
        "frames": frames.map { $0.absoluteString },
        "path": dir?.appendingPathComponent("path.json").absoluteString ?? "",
        "worldMap": worldMapSaved,
        "mesh": meshSaved,
        "meshFile": meshSaved ? (dir?.appendingPathComponent("mesh.json").absoluteString ?? "") : "",
        "planes": planesSaved,
        "planesFile": planesSaved ? (dir?.appendingPathComponent("planes.json").absoluteString ?? "") : "",
        "planeCount": planeList.count,
        "planeClasses": planeClasses,
        "mode": self.captureModeName(),
        "lens": self.selectedLens.rawValue,
        "zoom": Double(self.zoomFactor),
        "arFrames": self.arFrameCount,
        "cameraFrames": self.cameraFrameCount,
        "arPaused": self.arPausedForLens,
        "distance": Double(self.walkedDistance),
        "elapsed": Double(self.walkElapsed),
        "coverage": self.coverageSummaryDict(),
      ]
      promise.resolve(payload)
    }

    if arRunning && !usingFallback && arView.session.currentFrame != nil {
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

  private func captureModeName() -> String {
    if arFrameCount > 0 && cameraFrameCount > 0 { return "mixed" }
    if arFrameCount > 0 { return "ar" }
    if cameraFrameCount > 0 { return "camera" }
    return usingFallback ? "camera" : "ar"
  }

  private func listFrameFiles(_ dir: URL?) -> [URL] {
    guard let dir = dir else { return [] }
    let fdir = dir.appendingPathComponent("frames", isDirectory: true)
    guard let items = try? fileManager.contentsOfDirectory(at: fdir, includingPropertiesForKeys: nil) else { return [] }
    return items.filter { $0.pathExtension.lowercased() == "jpg" }.sorted { $0.lastPathComponent < $1.lastPathComponent }
  }

  private func writeWalkFiles(dir: URL?, frames: [URL]) {
    guard let dir = dir else { return }
    let lensName = selectedLens.rawValue
    let zoomOut = Double(zoomFactor)
    // path.json — 프레임 순서대로의 카메라 자세(ARKit 월드 좌표, 미터).
    // 카메라 엔진(초광각·망원·줌) 프레임은 cameraOnly:true + 그때의 lens·zoom 만 남는다.
    let pathObj: [String: Any] = [
      "version": 1,
      "unit": "m",
      "mode": captureModeName(),
      "lens": lensName,
      "zoom": zoomOut,
      "arFrames": arFrameCount,
      "cameraFrames": cameraFrameCount,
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
      "mode": captureModeName(),
      "lens": lensName,
      "zoom": zoomOut,
      "arFrames": arFrameCount,
      "cameraFrames": cameraFrameCount,
      "arPausedAtEnd": arPausedForLens,
      "meshCapture": meshCaptureActive,
      "meshAnchors": meshAnchors.count,
      "planeCapture": planeCaptureActive,
      "planeAnchors": planeAnchors.count,
      "hasPoses": arFrameCount > 0,
      "rotationCapture": true,
      "yawCaptureStepDegrees": Double(WalkCoverage.yawCaptureStepDegrees),
      "coverageCellMeters": Double(WalkCoverage.cellSize),
      "coverage": coverageSummaryDict(),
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

  // 안내 문구(hint)는 이제 computeGuide 가 360° 커버리지와 함께 정한다 (빌드 23).
  private func emitWalk(_ state: String, hint: String, speed: Float, tracking: String) {
    lastHint = hint
    lastEmitTime = CACurrentMediaTime()
    let elapsed: TimeInterval = walkStartTime > 0 ? max(0, CACurrentMediaTime() - walkStartTime) : walkElapsed
    let lens = selectedLens
    let optical = WalkCaptureView.opticalFactor(for: lens)
    var payload: [String: Any] = [
      "state": state,
      "count": capturedCount,
      "maxFrames": captureMaxFrames,
      "distance": Double(walkedDistance),
      "elapsed": Double(elapsed),
      "speed": Double(speed),
      "hint": hint,
      "tracking": usingFallback ? "camera" : tracking,
      "mode": usingFallback ? "camera" : "ar",
      "lens": lens.rawValue,
      "zoom": Double(zoomFactor),
      "effectiveZoom": Double(optical * zoomFactor),
      "arPaused": arPausedForLens,
    ]
    // 진행 이벤트에도 지금 커버리지 상태(섹터 12개·남은 방향·채운 구역)를 함께 싣는다 (빌드 23)
    if let cov = lastCoveragePayload {
      payload["coverage"] = cov
    }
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

  /// ARCamera.intrinsics (3×3 · 열 우선으로 9개) — 행렬 [[fx, 0, cx], [0, fy, cy], [0, 0, 1]] 의 열 순서 값
  private func matrix3Array(_ m: simd_float3x3) -> [Double] {
    let c = m.columns
    return [
      Double(c.0.x), Double(c.0.y), Double(c.0.z),
      Double(c.1.x), Double(c.1.y), Double(c.1.z),
      Double(c.2.x), Double(c.2.y), Double(c.2.z),
    ]
  }

  // MARK: - 두 점 측정 (AR 줄자)

  func measureAtCenter(promise: Promise) {
    guard !usingFallback, arRunning, let frame = arView.session.currentFrame else {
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
