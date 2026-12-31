import ExpoModulesCore
import UIKit
import SceneKit
import simd
import QuickLookThumbnailing
import ImageIO
import UniformTypeIdentifiers

/**
 * Walk3DViewer — 앱 안 3D 뷰어 (빌드 30 도입 · 빌드 31에서 **1인칭 로드뷰형**으로 개편)
 *
 *  빌드 31 — 「안에서 보기」(기본 · 1인칭 로드뷰):
 *   · 스캔을 시작한 자리(첫 카메라 프레임, path.json 첫 pose)에 눈높이(바닥 + 1.5m)로 서서,
 *     그때의 수평 방향을 바라보며 시작한다 (startPose 없으면 모델 가운데에서 긴 축을 따라).
 *   · 한 손가락 드래그 = 둘러보기(좌우 yaw · 위아래 pitch 는 ±60° 제한). 방을 잡고 끄는 느낌 —
 *     오른쪽으로 끌면 시야가 왼쪽으로 돈다.
 *   · 「앞으로·뒤로」 버튼을 누르고 있는 동안(move prop) 초당 1.2m 로 걷는다.
 *   · 두 손가락으로 위/아래 밀어도 걷는다 (위로 밀면 앞으로 · 1pt = 0.012m).
 *   · 걷는 동안 XZ 만 움직이고 Y(눈높이)는 고정 — 바닥·천장 밖으로 나가지 않는다.
 *     모델 바운딩 박스 밖으로는 나가지 않게 XZ 를 상자 안으로 자른다.
 *   · 벽 뒷면: 불러온 재질 전부 isDoubleSided = true (뒷면이 뚫려 검게 보이던 문제).
 *   · 「천장 숨기기」(showCeiling=false): 천장 꼭짓점(천장 높이 근처 + 아래를 향한 법선) 셋으로만
 *     이뤄진 삼각형을 뺀 지오메트리로 바꿔 끼운다 — 밖에서 볼 때 천장이 안을 가리지 않게.
 *
 *  빌드 30 — 「밖에서 보기」(궤도 · 보조):
 *   · SceneKit SCNView allowsCameraControl · orbitTurntable — 한 손가락: 돌리기 · 두 손가락: 옮기기 · 핀치: 확대.
 *   · 모델 바운딩 구가 세로 화면 안에 다 들어오는 거리(빌드 30 검산 8/8)에서 가운데를 내려다본다.
 *   · 자동 회전(autoRotate)은 이 모드에서만 돈다.
 *
 *  공통:
 *   · 로컬 USDZ(file://…/laim-walk/<id>/lidar3d.usdz 또는 저장 목록의 사본)를 SCNScene(url:) 로 읽는다.
 *   · props: url · autoRotate · mode("walk" 기본 | "orbit") · startPose("px,py,pz,fx,fy,fz") ·
 *            move("forward" | "back" | "") · showCeiling(Bool · 기본 true)
 *   · event onState: { state: "loading" | "loaded" | "error", reason?, triangles?, sizeM?, ceiling? }
 *       reason: bad_url · not_usdz · file_missing · load_failed · no_geometry
 *   · 카메라 권한이 필요 없다(AR 아님) · 네트워크 0 · 파일은 읽기만 한다(지우지 않는다).
 *
 *  ※ USDZ 안의 좌표는 ARKit 월드(Y 위 · 미터) 그대로다 — baker(buildUSDA)는 카메라/조명을 넣지 않으므로
 *    여기서 카메라·조명을 만든다. USDZ 안에 원래 카메라가 있으면 그건 무시하고 우리 카메라를 쓴다.
 *  ※ 계산(시선·걷기·쿼터니언·천장 판별)은 Walk3DWalkCore.swift 의 순수 함수가 맡고,
 *    호스트 단위 테스트(tests/native/walk3d/walkViewTests.swift)로 수치 검증한다.
 */
final class Walk3DViewer: ExpoView {
  let onState = EventDispatcher()

  private let sceneView = SCNView()
  private let modelNode = SCNNode()
  private let viewerBackground = UIColor(red: 0.043, green: 0.051, blue: 0.039, alpha: 1) // #0B0D0A — Lidar3DTool 배경과 같은 톤
  private var currentURL: String = ""
  private var loadToken: Int = 0
  private var autoRotate: Bool = false
  private var hasScene: Bool = false

  /* ── 빌드 31: 보기 모드 · 1인칭 상태 ── */
  private enum ViewMode { case walk, orbit }
  private var mode: ViewMode = .walk
  private var showCeiling: Bool = true

  private var camNode: SCNNode?
  private var minB = SIMD3<Float>(0, 0, 0)
  private var maxB = SIMD3<Float>(0, 0, 0)
  private var eyeY: Double = 0
  private var walkX: Double = 0
  private var walkZ: Double = 0
  private var yaw: Double = 0
  private var pitch: Double = 0

  private var startPoseString: String = ""
  private var startPose: [Float]? = nil

  private var orbitPos = SIMD3<Float>(0, 0, 0)
  private var orbitTarget = SIMD3<Float>(0, 0, 0)

  private var moveDirection: String = ""
  private var moveTimer: Timer?
  private var lastTick: CFTimeInterval = 0

  private var ceilingSwap: [(node: SCNNode, full: SCNGeometry, noCeiling: SCNGeometry)] = []
  private var ceilingAvailable: Bool = false

  private var lookPan: UIPanGestureRecognizer?
  private var twoFingerPan: UIPanGestureRecognizer?

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    backgroundColor = viewerBackground

    sceneView.frame = bounds
    sceneView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    sceneView.backgroundColor = viewerBackground
    sceneView.allowsCameraControl = false // 1인칭이 기본 — 궤도(밖에서 보기)로 바꿀 때만 켠다
    sceneView.autoenablesDefaultLighting = false
    sceneView.antialiasingMode = .multisampling4X
    sceneView.preferredFramesPerSecond = 60
    sceneView.isPlaying = false
    sceneView.rendersContinuously = false
    sceneView.defaultCameraController.interactionMode = .orbitTurntable
    sceneView.defaultCameraController.inertiaEnabled = true
    addSubview(sceneView)

    // 한 손가락 드래그 — 둘러보기
    let look = UIPanGestureRecognizer(target: self, action: #selector(handleLook(_:)))
    look.minimumNumberOfTouches = 1
    look.maximumNumberOfTouches = 1
    look.cancelsTouchesInView = false
    look.isEnabled = false // 씬이 열리고 1인칭(안에서 보기)일 때만 켠다
    sceneView.addGestureRecognizer(look)
    lookPan = look

    // 두 손가락 위/아래 — 걷기
    let twoFinger = UIPanGestureRecognizer(target: self, action: #selector(handleTwoFingerWalk(_:)))
    twoFinger.minimumNumberOfTouches = 2
    twoFinger.maximumNumberOfTouches = 2
    twoFinger.cancelsTouchesInView = false
    twoFinger.isEnabled = false
    sceneView.addGestureRecognizer(twoFinger)
    twoFingerPan = twoFinger
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    sceneView.frame = bounds
  }

  deinit {
    moveTimer?.invalidate()
    modelNode.removeAllActions()
  }

  // MARK: - JS props

  func setURL(_ value: String?) {
    let raw = (value ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    guard raw != currentURL else { return }
    currentURL = raw
    loadScene(raw)
  }

  func setAutoRotate(_ value: Bool?) {
    autoRotate = value ?? false
    applyAutoRotate()
  }

  /// "walk"(1인칭 로드뷰 · 기본) | "orbit"(밖에서 돌려 보기)
  func setMode(_ value: String?) {
    let next: ViewMode = ((value ?? "").trimmingCharacters(in: .whitespacesAndNewlines) == "orbit") ? .orbit : .walk
    guard next != mode else { return }
    mode = next
    moveDirection = ""
    stopMoveTimer()
    applyAutoRotate()
    applyModeCamera()
  }

  /// 스캔 시작 카메라 자세 "px,py,pz,fx,fy,fz" (ARKit 월드 · 미터)
  func setStartPose(_ value: String?) {
    let raw = (value ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    guard raw != startPoseString else { return }
    startPoseString = raw
    startPose = Walk3DWalkCore.parsePoseString(raw)
    if hasScene {
      resetWalkStart()
    }
  }

  /// 누르고 있는 동안 걷기 — "forward" | "back" | 그 밖(멈춤)
  func setMove(_ value: String?) {
    let dir = (value ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    guard dir != moveDirection else { return }
    moveDirection = dir
    if hasScene && mode == .walk && (dir == "forward" || dir == "back") {
      startMoveTimer()
    } else {
      stopMoveTimer()
    }
  }

  /// 천장 보이기(true · 기본) / 숨기기(false)
  func setShowCeiling(_ value: Bool?) {
    let show = value ?? true
    guard show != showCeiling else { return }
    showCeiling = show
    applyCeiling()
  }

  // MARK: - 로딩

  private func sendState(_ payload: [String: Any]) {
    onState(payload)
  }

  private func loadScene(_ raw: String) {
    loadToken += 1
    let token = loadToken
    moveDirection = ""
    stopMoveTimer()
    modelNode.removeAllActions()
    modelNode.childNodes.forEach { $0.removeFromParentNode() }
    ceilingSwap = []
    ceilingAvailable = false
    camNode = nil
    sceneView.scene = nil
    sceneView.pointOfView = nil
    sceneView.allowsCameraControl = false
    hasScene = false
    sceneView.isPlaying = false
    lookPan?.isEnabled = false
    twoFingerPan?.isEnabled = false

    guard !raw.isEmpty, let url = URL(string: raw), url.isFileURL else {
      sendState(["state": "error", "reason": "bad_url"])
      return
    }
    guard url.path.lowercased().hasSuffix(".usdz") else {
      sendState(["state": "error", "reason": "not_usdz"])
      return
    }
    guard FileManager.default.fileExists(atPath: url.path) else {
      sendState(["state": "error", "reason": "file_missing"])
      return
    }
    sendState(["state": "loading"])

    // SCNScene 로딩은 무거울 수 있어(수 MB USDZ) 배경 큐에서 읽는다 — 끝나면 메인에서 확인
    DispatchQueue.global(qos: .userInitiated).async { [weak self] in
      let loaded = try? SCNScene(url: url, options: nil)
      DispatchQueue.main.async {
        guard let self = self, self.loadToken == token else { return }
        guard let src = loaded else {
          self.sendState(["state": "error", "reason": "load_failed"])
          return
        }
        let built = self.buildScene(from: src)
        if built.nodes == 0 {
          self.sendState(["state": "error", "reason": "no_geometry"])
          return
        }
        self.hasScene = true
        self.applyModeCamera() // 손가락 제스처도 여기서 켜진다
        self.applyAutoRotate()
        self.sendState([
          "state": "loaded",
          "triangles": built.triangles,
          "sizeM": [built.sizeX, built.sizeY, built.sizeZ],
          "ceiling": self.ceilingAvailable,
        ])
      }
    }
  }

  private struct BuiltScene {
    var nodes: Int
    var triangles: Int
    var sizeX: Float
    var sizeY: Float
    var sizeZ: Float
  }

  /// 불러온 씬의 모델 노드를 우리 씬으로 옮기고, 바운딩 박스에 맞춘 카메라 + 조명을 만든다
  private func buildScene(from src: SCNScene) -> BuiltScene {
    let scene = SCNScene()
    scene.background.contents = viewerBackground

    for child in src.rootNode.childNodes {
      child.removeFromParentNode()
      modelNode.addChildNode(child)
    }
    scene.rootNode.addChildNode(modelNode)

    // 벽 뒷면 뚫림 수정(빌드 31) — USDZ 는 doubleSided 지만 SceneKit 재질에도 따로 켜야 뒷면이 보인다
    modelNode.enumerateChildNodes { node, _ in
      guard let materials = node.geometry?.materials else { return }
      for m in materials { m.isDoubleSided = true }
    }

    // ── 바운딩 박스 (노드 계층 전체 · 월드 좌표) ──
    let big = Float.greatestFiniteMagnitude
    var minX: Float = big
    var minY: Float = big
    var minZ: Float = big
    var maxX: Float = -big
    var maxY: Float = -big
    var maxZ: Float = -big
    var nodes = 0
    var triangles = 0

    modelNode.enumerateChildNodes { node, _ in
      guard let geometry = node.geometry else { return }
      nodes += 1
      let box = node.boundingBox
      let bmin = box.min
      let bmax = box.max
      let corners: [SCNVector3] = [
        SCNVector3(x: bmin.x, y: bmin.y, z: bmin.z),
        SCNVector3(x: bmax.x, y: bmin.y, z: bmin.z),
        SCNVector3(x: bmin.x, y: bmax.y, z: bmin.z),
        SCNVector3(x: bmax.x, y: bmax.y, z: bmin.z),
        SCNVector3(x: bmin.x, y: bmin.y, z: bmax.z),
        SCNVector3(x: bmax.x, y: bmin.y, z: bmax.z),
        SCNVector3(x: bmin.x, y: bmax.y, z: bmax.z),
        SCNVector3(x: bmax.x, y: bmax.y, z: bmax.z),
      ]
      for corner in corners {
        let w = node.convertPosition(corner, to: nil)
        minX = min(minX, w.x)
        minY = min(minY, w.y)
        minZ = min(minZ, w.z)
        maxX = max(maxX, w.x)
        maxY = max(maxY, w.y)
        maxZ = max(maxZ, w.z)
      }
      for element in geometry.elements {
        let type = element.primitiveType
        let count = element.primitiveCount
        if type == .triangles {
          triangles += count
        } else if type == .triangleStrip {
          triangles += count
        } else if type == .polygon {
          triangles += count * 2
        }
      }
    }

    if nodes == 0 {
      return BuiltScene(nodes: 0, triangles: 0, sizeX: 0, sizeY: 0, sizeZ: 0)
    }

    let dx = max(Float(0), maxX - minX)
    let dy = max(Float(0), maxY - minY)
    let dz = max(Float(0), maxZ - minZ)
    let centerX = (minX + maxX) / 2
    let centerY = (minY + maxY) / 2
    let centerZ = (minZ + maxZ) / 2
    let diagonal = sqrt(dx * dx + dy * dy + dz * dz)
    let radius: Float = max(Float(0.1), 0.5 * diagonal)

    minB = SIMD3<Float>(minX, minY, minZ)
    maxB = SIMD3<Float>(maxX, maxY, maxZ)

    // ── 궤도(밖에서 보기) 카메라 구도: 모델(바운딩 구)이 세로 화면 안에 다 들어오는 거리 ──
    //   세로 화면은 가로 반각이 더 좁아서(min(halfV, halfH)) 그 쪽에 맞춰 거리를 잡는다.
    //   ※ 호스트 검산(tests/native/walk3d/checkViewerFraming.py · pxr): 합성 4.0×5.4×3.0m 모델의
    //      8개 꼭지점이 화면(393×852 · fov 50° 세로) 안에 8/8 들어옴 (고정 2.7r 카메라는 4/8 — 가로가 잘렸다).
    let widthPt = Double(bounds.width)
    let heightPt = Double(bounds.height)
    let aspect: Double = (widthPt > 0 && heightPt > 0) ? (widthPt / heightPt) : (9.0 / 19.5)
    let fovDeg: Double = Walk3DWalkCore.orbitFovDeg
    let halfV: Double = fovDeg * Double.pi / 360.0
    let halfH: Double = atan(tan(halfV) * aspect)
    let halfMin: Double = min(halfV, halfH)
    let fitDist: Double = Double(radius) / sin(halfMin) * 1.08
    let dt: Float = Float(fitDist)

    // ── 카메라 노드 — 두 모드가 같은 노드를 쓴다 ──
    let camNode = SCNNode()
    let cam = SCNCamera()
    cam.fieldOfView = CGFloat(fovDeg)
    cam.projectionDirection = .vertical
    cam.zNear = 0.05 // 1인칭에서 벽 가까이 서도 잘리지 않게 (빌드 30: radius*0.02 는 0.14m 까지 잘렸다)
    cam.zFar = CGFloat(max(60.0, fitDist + Double(radius) * 20.0))
    cam.wantsHDR = false
    cam.wantsExposureAdaptation = false
    cam.automaticallyAdjustsZRange = false
    camNode.camera = cam
    // (0.22, 0.42, 0.88) 은 길이 1 에 가까운 단위 방향 — 모델 가운데를 비스듬히 위에서 내려다본다
    orbitTarget = SIMD3<Float>(centerX, centerY, centerZ)
    orbitPos = SIMD3<Float>(centerX + dt * 0.22, centerY + dt * 0.42, centerZ + dt * 0.88)
    camNode.position = SCNVector3(x: orbitPos.x, y: orbitPos.y, z: orbitPos.z)
    camNode.look(at: SCNVector3(x: centerX, y: centerY, z: centerZ))
    scene.rootNode.addChildNode(camNode)
    self.camNode = camNode

    // ── 조명: 환경광 + 방향광 2개 (PBR 재질이 어둡게 죽지 않게) ──
    let ambientLight = SCNLight()
    ambientLight.type = .ambient
    ambientLight.color = UIColor.white
    ambientLight.intensity = 520
    let ambientNode = SCNNode()
    ambientNode.light = ambientLight
    scene.rootNode.addChildNode(ambientNode)

    let keyLight = SCNLight()
    keyLight.type = .directional
    keyLight.color = UIColor.white
    keyLight.intensity = 900
    let keyNode = SCNNode()
    keyNode.light = keyLight
    keyNode.eulerAngles = SCNVector3(x: -0.75, y: 0.6, z: 0)
    scene.rootNode.addChildNode(keyNode)

    let fillLight = SCNLight()
    fillLight.type = .directional
    fillLight.color = UIColor(white: 0.96, alpha: 1)
    fillLight.intensity = 380
    let fillNode = SCNNode()
    fillNode.light = fillLight
    fillNode.eulerAngles = SCNVector3(x: -0.25, y: -2.2, z: 0)
    scene.rootNode.addChildNode(fillNode)

    sceneView.scene = scene
    sceneView.pointOfView = camNode
    sceneView.defaultCameraController.target = SCNVector3(x: centerX, y: centerY, z: centerZ)

    // 천장 숨기기용 지오메트리(천장 삼각형만 뺀 사본)를 미리 만들어 둔다 — 실패해도 씬은 그대로 연다
    ceilingSwap = []
    ceilingAvailable = makeCeilingGeometries()
    applyCeiling() // prop 으로 천장 숨기기가 먼저 들어와 있었으면 그대로 반영

    // 1인칭 시작 자리 — 스캔 시작 카메라(첫 프레임) 자리 · 눈높이 1.5m · 그때 방향
    resetWalkStart()
    applyModeCamera()
    applyAutoRotate()

    return BuiltScene(nodes: nodes, triangles: triangles, sizeX: dx, sizeY: dy, sizeZ: dz)
  }

  // MARK: - 모드 · 카메라

  private func applyModeCamera() {
    guard let camNode = camNode else { return }
    // 1인칭 제스처는 씬이 열린 「안에서 보기」일 때만 — 「밖에서 보기」에선 SceneKit 기본 카메라 컨트롤이 받는다
    let walkGestures = hasScene && mode == .walk
    lookPan?.isEnabled = walkGestures
    twoFingerPan?.isEnabled = walkGestures
    if mode == .walk {
      sceneView.allowsCameraControl = false
      camNode.camera?.fieldOfView = CGFloat(Walk3DWalkCore.walkFovDeg)
      sceneView.pointOfView = camNode
      applyWalkCamera()
    } else {
      camNode.simdPosition = orbitPos
      camNode.simdLook(at: orbitTarget, up: SIMD3<Float>(0, 1, 0), localFront: SIMD3<Float>(0, 0, -1))
      camNode.camera?.fieldOfView = CGFloat(Walk3DWalkCore.orbitFovDeg)
      sceneView.pointOfView = camNode
      sceneView.defaultCameraController.target = SCNVector3(x: orbitTarget.x, y: orbitTarget.y, z: orbitTarget.z)
      sceneView.defaultCameraController.interactionMode = .orbitTurntable
      sceneView.defaultCameraController.inertiaEnabled = true
      sceneView.allowsCameraControl = true
    }
    syncPlaying()
  }

  /// 현재 1인칭 자리·방향을 카메라 노드에 반영 (Y 는 eyeY 고정)
  private func applyWalkCamera() {
    guard let camNode = camNode else { return }
    camNode.simdPosition = SIMD3<Float>(Float(walkX), Float(eyeY), Float(walkZ))
    let q = Walk3DWalkCore.cameraQuaternion(yaw: yaw, pitch: pitch)
    camNode.simdOrientation = simd_quatf(ix: Float(q.x), iy: Float(q.y), iz: Float(q.z), r: Float(q.w))
  }

  private func resetWalkStart() {
    let st = Walk3DWalkCore.startState(min: minB, max: maxB, startPose: startPose)
    walkX = st.x
    walkZ = st.z
    eyeY = st.eyeY
    yaw = st.yaw
    pitch = st.pitch
    if mode == .walk {
      applyWalkCamera()
    }
  }

  // MARK: - 손가락 조작 (1인칭)

  /// 한 손가락 drag = 둘러보기. 방을 잡고 끄는 느낌 — 오른쪽으로 끌면 시야가 왼쪽으로, 아래로 끌면 위를 본다.
  @objc private func handleLook(_ recognizer: UIPanGestureRecognizer) {
    guard hasScene, mode == .walk else { return }
    let t = recognizer.translation(in: self)
    recognizer.setTranslation(.zero, in: self)
    if t.x == 0 && t.y == 0 { return }
    let next = Walk3DWalkCore.lookAfterDrag(yaw: yaw, pitch: pitch, dx: Double(t.x), dy: Double(t.y))
    yaw = next.yaw
    pitch = next.pitch
    applyWalkCamera()
  }

  /// 두 손가락 위/아래 drag = 걷기. 위로 밀면 앞으로 · 한 포인트에 0.012m.
  @objc private func handleTwoFingerWalk(_ recognizer: UIPanGestureRecognizer) {
    guard hasScene, mode == .walk else { return }
    let t = recognizer.translation(in: self)
    recognizer.setTranslation(.zero, in: self)
    let meters = Double(-t.y) * Walk3DWalkCore.twoFingerMetersPerPt
    if meters == 0 { return }
    stepWalk(meters: meters)
  }

  /// yaw 방향으로 meters 걷는다 — XZ 만 바뀌고 Y(눈높이)는 그대로 · 상자 밖으로는 못 나간다
  private func stepWalk(meters: Double) {
    guard hasScene else { return }
    let moved = Walk3DWalkCore.move(x: walkX, z: walkZ, yaw: yaw, meters: meters, min: minB, max: maxB)
    walkX = moved.x
    walkZ = moved.z
    applyWalkCamera()
  }

  // MARK: - 「앞으로·뒤로」 누르고 걷기 (move prop)

  private func startMoveTimer() {
    if moveTimer != nil { return }
    lastTick = CACurrentMediaTime()
    let timer = Timer(timeInterval: 1.0 / 60.0, repeats: true) { [weak self] _ in
      self?.onMoveTimer()
    }
    RunLoop.main.add(timer, forMode: .common)
    moveTimer = timer
    syncPlaying()
  }

  private func stopMoveTimer() {
    if let timer = moveTimer {
      timer.invalidate()
      moveTimer = nil
    }
    syncPlaying()
  }

  private func onMoveTimer() {
    let now = CACurrentMediaTime()
    let dt = min(max(0, now - lastTick), 0.1)
    lastTick = now
    guard hasScene, mode == .walk, dt > 0 else { return }
    let sign: Double
    if moveDirection == "forward" {
      sign = 1
    } else if moveDirection == "back" {
      sign = -1
    } else {
      return
    }
    stepWalk(meters: sign * Walk3DWalkCore.walkSpeedMps * dt)
  }

  /// 움직이거나 자동 회전 중일 때만 SceneKit 을 계속 그린다
  private func syncPlaying() {
    let moving = moveTimer != nil
    let rotating = autoRotate && mode == .orbit && hasScene
    sceneView.isPlaying = moving || rotating
  }

  // MARK: - 천장 숨기기 (천장 삼각형만 뺀 지오메트리)

  private func applyCeiling() {
    for item in ceilingSwap {
      item.node.geometry = showCeiling ? item.full : item.noCeiling
    }
  }

  /// 모델 노드마다 「천장 삼각형만 뺀 지오메트리」를 만든다. 하나도 못 만들면 false (토글 숨김)
  private func makeCeilingGeometries() -> Bool {
    let ceilY = maxB.y
    let height = maxB.y - minB.y
    if !(height > 0.6) { return false }
    modelNode.enumerateChildNodes { node, _ in
      guard let geo = node.geometry else { return }
      guard let vSource = geo.sources(for: .vertex).first,
            let nSource = geo.sources(for: .normal).first,
            let positions = Walk3DViewer.readVec3Source(vSource),
            let normals = Walk3DViewer.readVec3Source(nSource) else { return }
      let mask = Walk3DWalkCore.ceilingVertexMask(positions: positions, normals: normals, ceilY: ceilY, height: height)
      var newElements: [SCNGeometryElement] = []
      var dropped = 0
      var keptTriangles = 0
      for el in geo.elements {
        guard el.primitiveType == .triangles, let idx = Walk3DViewer.readTriangleIndices(el) else {
          newElements.append(el)
          continue
        }
        var kept: [UInt32] = []
        kept.reserveCapacity(idx.count)
        var t = 0
        while t + 2 < idx.count {
          let a = Int(idx[t]), b = Int(idx[t + 1]), c = Int(idx[t + 2])
          t += 3
          if Walk3DWalkCore.isCeilingTriangle(mask, a, b, c) {
            dropped += 1
            continue
          }
          kept.append(UInt32(a))
          kept.append(UInt32(b))
          kept.append(UInt32(c))
        }
        if kept.isEmpty { continue } // 전부 천장인 요소 — 남길 면이 없다
        keptTriangles += kept.count / 3
        if let ne = Walk3DViewer.makeTriangleElement(kept) {
          newElements.append(ne)
        }
      }
      guard dropped > 0, keptTriangles > 0, !newElements.isEmpty else { return }
      let noCeil = SCNGeometry(sources: geo.sources, elements: newElements)
      noCeil.materials = geo.materials
      self.ceilingSwap.append((node: node, full: geo, noCeiling: noCeil))
    }
    return !ceilingSwap.isEmpty
  }

  /// SCNGeometrySource(정점·법선) → [SIMD3<Float>] — float 성분·stride 를 그대로 읽는다
  private static func readVec3Source(_ source: SCNGeometrySource) -> [SIMD3<Float>]? {
    guard source.usesFloatComponents, source.bytesPerComponent == 4, source.componentsPerVector >= 3 else { return nil }
    let count = source.vectorCount
    let stride = source.dataStride
    let offset = source.dataOffset
    if count <= 0 || stride < 12 || offset < 0 { return nil }
    let data = source.data
    if data.count < offset + (count - 1) * stride + 12 { return nil }
    var out = [SIMD3<Float>](repeating: SIMD3<Float>(0, 0, 0), count: count)
    data.withUnsafeBytes { raw in
      guard let base = raw.baseAddress else { return }
      for i in 0..<count {
        let p = base.advanced(by: offset + i * stride)
        let x = p.loadUnaligned(fromByteOffset: 0, as: Float.self)
        let y = p.loadUnaligned(fromByteOffset: 4, as: Float.self)
        let z = p.loadUnaligned(fromByteOffset: 8, as: Float.self)
        out[i] = SIMD3<Float>(x, y, z)
      }
    }
    return out
  }

  /// SCNGeometryElement(삼각형) → 인덱스 배열 (UInt16 · UInt32 모두)
  private static func readTriangleIndices(_ element: SCNGeometryElement) -> [UInt32]? {
    let count = element.primitiveCount * 3
    if count <= 0 { return nil }
    let bpi = element.bytesPerIndex
    if bpi != 2 && bpi != 4 { return nil }
    let data = element.data
    if data.count < count * bpi { return nil }
    var out = [UInt32](repeating: 0, count: count)
    data.withUnsafeBytes { raw in
      guard let base = raw.baseAddress else { return }
      for i in 0..<count {
        if bpi == 4 {
          out[i] = base.loadUnaligned(fromByteOffset: i * 4, as: UInt32.self)
        } else {
          out[i] = UInt32(base.loadUnaligned(fromByteOffset: i * 2, as: UInt16.self))
        }
      }
    }
    return out
  }

  private static func makeTriangleElement(_ indices: [UInt32]) -> SCNGeometryElement? {
    if indices.count < 3 { return nil }
    let data = indices.withUnsafeBufferPointer { Data(buffer: $0) }
    return SCNGeometryElement(data: data, primitiveType: .triangles, primitiveCount: indices.count / 3, bytesPerIndex: 4)
  }

  // MARK: - 자동 회전 (밖에서 보기에서만)

  private func applyAutoRotate() {
    modelNode.removeAction(forKey: "autoRotate")
    if autoRotate && hasScene && mode == .orbit {
      let spin = SCNAction.rotateBy(x: 0, y: CGFloat.pi * 2, z: 0, duration: 16)
      modelNode.runAction(.repeatForever(spin), forKey: "autoRotate")
    }
    syncPlaying()
  }
}

/**
 * Laim3DThumbnail — 저장된 3D 목록용 썸네일 JPEG 만들기 (빌드 30 · QuickLookThumbnailing)
 *
 *  · QLThumbnailGenerator 로 USDZ 의 미리보기 그림을 받아 JPEG 로 저장한다(파일은 JS 가 준 경로).
 *  · 실패는 크래시 없이 { ok:false, reason } — 목록은 썸네일 없이 아이콘으로 보여 준다.
 *      reason: bad_url · file_missing · thumbnail_failed · encode_failed · write_failed
 */
enum Laim3DThumbnail {
  static func result(ok: Bool, path: String? = nil, reason: String? = nil) -> [String: Any] {
    var out: [String: Any] = ["ok": ok]
    if let path = path { out["path"] = path }
    if let reason = reason { out["reason"] = reason }
    return out
  }

  static func make(urlString: String, outPath: String, maxEdge: Double, promise: Promise) {
    let resolveMain: ([String: Any]) -> Void = { value in
      if Thread.isMainThread {
        promise.resolve(value)
      } else {
        DispatchQueue.main.async { promise.resolve(value) }
      }
    }
    let trimmed = urlString.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let url = URL(string: trimmed), url.isFileURL, url.path.lowercased().hasSuffix(".usdz") else {
      resolveMain(result(ok: false, reason: "bad_url"))
      return
    }
    guard FileManager.default.fileExists(atPath: url.path) else {
      resolveMain(result(ok: false, reason: "file_missing"))
      return
    }
    let destTrim = outPath.trimmingCharacters(in: .whitespacesAndNewlines)
    let destURL: URL
    if destTrim.hasPrefix("file://"), let u = URL(string: destTrim) {
      destURL = u
    } else {
      destURL = URL(fileURLWithPath: destTrim)
    }
    let edge: CGFloat = CGFloat(min(1024, max(64, maxEdge > 0 ? maxEdge : 320)))
    let request = QLThumbnailGenerator.Request(
      fileAt: url,
      size: CGSize(width: edge, height: edge),
      scale: 1,
      representationTypes: .thumbnail
    )
    QLThumbnailGenerator.shared.generateBestRepresentation(for: request) { representation, error in
      guard let rep = representation, error == nil else {
        resolveMain(result(ok: false, reason: "thumbnail_failed"))
        return
      }
      let image = rep.uiImage
      guard let data = image.jpegData(compressionQuality: 0.82) else {
        resolveMain(result(ok: false, reason: "encode_failed"))
        return
      }
      do {
        try FileManager.default.createDirectory(at: destURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        try data.write(to: destURL, options: .atomic)
        resolveMain(result(ok: true, path: destURL.absoluteString))
      } catch {
        resolveMain(result(ok: false, reason: "write_failed"))
      }
    }
  }
}
