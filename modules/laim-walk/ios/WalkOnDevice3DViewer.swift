import ExpoModulesCore
import UIKit
import SceneKit
import QuickLookThumbnailing
import ImageIO
import UniformTypeIdentifiers

/**
 * Walk3DViewer — 앱 안 3D 뷰어 (빌드 30) — AR 없이 손가락으로 온디바이스 3D 라이다(USDZ)를 돌려 본다
 *
 *  · SceneKit SCNView · allowsCameraControl = true
 *      한 손가락: 돌리기(orbit turntable) · 두 손가락: 이동(pan) · 핀치: 확대/축소
 *  · 로컬 USDZ(file://…/laim-walk/<id>/lidar3d.usdz 또는 저장 목록의 사본)를 SCNScene(url:) 로 읽어
 *    모델 바운딩 박스에 맞게 카메라를 잡고(가운데를 바라봄) 조명(환경광 + 방향광 2개)을 더한다.
 *  · props: url (로컬 USDZ file:// 주소) · autoRotate (천천히 자동 회전 · 기본 false)
 *  · event onState: { state: "loading" | "loaded" | "error", reason?, triangles?, sizeM?: [x,y,z] }
 *      reason: bad_url · not_usdz · file_missing · load_failed · no_geometry
 *  · 카메라 권한이 필요 없다(AR 아님) · 네트워크 0 · 파일은 읽기만 한다(지우지 않는다).
 *
 *  ※ USDZ 안의 좌표는 ARKit 월드(Y 위 · 미터) 그대로다 — 우리 baker(buildUSDA)는 카메라/조명을 넣지 않으므로
 *    여기서 카메라·조명을 만든다. USDZ 안에 원래 카메라가 있으면 그건 무시하고 우리 카메라를 쓴다.
 */
public final class Walk3DViewer: ExpoView {
  let onState = EventDispatcher()

  private let sceneView = SCNView()
  private let modelNode = SCNNode()
  private let viewerBackground = UIColor(red: 0.043, green: 0.051, blue: 0.039, alpha: 1) // #0B0D0A — Lidar3DTool 배경과 같은 톤
  private var currentURL: String = ""
  private var loadToken: Int = 0
  private var autoRotate: Bool = false
  private var hasScene: Bool = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    backgroundColor = viewerBackground

    sceneView.frame = bounds
    sceneView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    sceneView.backgroundColor = viewerBackground
    sceneView.allowsCameraControl = true
    sceneView.autoenablesDefaultLighting = false
    sceneView.antialiasingMode = .multisampling4X
    sceneView.preferredFramesPerSecond = 60
    sceneView.isPlaying = false
    sceneView.rendersContinuously = false
    sceneView.defaultCameraController.interactionMode = .orbitTurntable
    sceneView.defaultCameraController.inertiaEnabled = true
    addSubview(sceneView)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    sceneView.frame = bounds
  }

  deinit {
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

  // MARK: - 로딩

  private func sendState(_ payload: [String: Any]) {
    onState(payload)
  }

  private func loadScene(_ raw: String) {
    loadToken += 1
    let token = loadToken
    modelNode.removeAllActions()
    modelNode.childNodes.forEach { $0.removeFromParentNode() }
    sceneView.scene = nil
    sceneView.pointOfView = nil
    hasScene = false
    sceneView.isPlaying = false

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
        self.applyAutoRotate()
        self.sendState([
          "state": "loaded",
          "triangles": built.triangles,
          "sizeM": [built.size.x, built.size.y, built.size.z],
        ])
      }
    }
  }

  private struct BuiltScene {
    var nodes: Int
    var triangles: Int
    var size: SCNVector3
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

    // ── 바운딩 박스 (노드 계층 전체 · 월드 좌표) ──
    let finiteMax = CGFloat.greatestFiniteMagnitude
    var minV = SCNVector3(x: finiteMax, y: finiteMax, z: finiteMax)
    var maxV = SCNVector3(x: -finiteMax, y: -finiteMax, z: -finiteMax)
    var nodes = 0
    var triangles = 0

    modelNode.enumerateChildNodes { node, _ in
      guard let geometry = node.geometry else { return }
      nodes += 1
      let (bmin, bmax) = node.boundingBox
      let corners: [SCNVector3] = [
        SCNVector3(x: bmin.x, y: bmin.y, z: bmin.z), SCNVector3(x: bmax.x, y: bmin.y, z: bmin.z),
        SCNVector3(x: bmin.x, y: bmax.y, z: bmin.z), SCNVector3(x: bmax.x, y: bmax.y, z: bmin.z),
        SCNVector3(x: bmin.x, y: bmin.y, z: bmax.z), SCNVector3(x: bmax.x, y: bmin.y, z: bmax.z),
        SCNVector3(x: bmin.x, y: bmax.y, z: bmax.z), SCNVector3(x: bmax.x, y: bmax.y, z: bmax.z),
      ]
      for c in corners {
        let w = node.convertPosition(c, to: nil)
        minV = SCNVector3(x: min(minV.x, w.x), y: min(minV.y, w.y), z: min(minV.z, w.z))
        maxV = SCNVector3(x: max(maxV.x, w.x), y: max(maxV.y, w.y), z: max(maxV.z, w.z))
      }
      for element in geometry.elements {
        switch element.primitiveType {
        case .triangles:
          triangles += element.primitiveCount
        case .triangleStrip:
          triangles += max(0, element.primitiveCount)
        case .polygon:
          triangles += max(0, element.primitiveCount) * 2
        default:
          break
        }
      }
    }

    if nodes == 0 {
      return BuiltScene(nodes: 0, triangles: 0, size: SCNVector3(x: 0, y: 0, z: 0))
    }

    let dx = max(0, maxV.x - minV.x)
    let dy = max(0, maxV.y - minV.y)
    let dz = max(0, maxV.z - minV.z)
    let center = SCNVector3(x: (minV.x + maxV.x) / 2, y: (minV.y + maxV.y) / 2, z: (minV.z + maxV.z) / 2)
    let radius = max(0.1, 0.5 * sqrt(dx * dx + dy * dy + dz * dz))

    // ── 카메라: 모델(바운딩 구)이 세로 화면 안에 다 들어오는 거리 계산 ──
    //   세로 화면은 가로 반각이 더 좁아서(min(halfV, halfH)) 그 쪽에 맞춰 거리를 잡는다.
    //   ※ 호스트 검산(tests/native/walk3d · pxr): 이 합성 4.0×5.4×3.0m 모델의 8개 꼭지점이
    //      화면(393×852 · fov 50° 세로) 안에 8/8 들어옴 (기존 고정 2.7r 은 세로 화면에서 가로가 잘렸다).
    let aspect = (bounds.width > 0 && bounds.height > 0) ? Double(bounds.width / bounds.height) : (9.0 / 19.5)
    let fovDeg = 50.0
    let halfV = fovDeg * Double.pi / 360.0
    let halfH = atan(tan(halfV) * aspect)
    let halfMin = min(halfV, halfH)
    let fitDist = Double(radius) / sin(halfMin) * 1.08
    let camNode = SCNNode()
    let cam = SCNCamera()
    cam.fieldOfView = CGFloat(fovDeg)
    cam.projectionDirection = .vertical
    cam.zNear = CGFloat(max(0.005, Double(radius) * 0.02))
    cam.zFar = CGFloat(max(60, fitDist + Double(radius) * 20))
    cam.wantsHDR = false
    cam.wantsExposureAdaptation = false
    cam.automaticallyAdjustsZRange = false
    camNode.camera = cam
    // (0.22, 0.42, 0.88) 은 길이 1 에 가까운 단위 방향 — 모델 가운데를 비스듬히 위에서 내려다본다
    camNode.position = SCNVector3(
      x: center.x + CGFloat(fitDist * 0.22),
      y: center.y + CGFloat(fitDist * 0.42),
      z: center.z + CGFloat(fitDist * 0.88)
    )
    camNode.look(at: center)
    scene.rootNode.addChildNode(camNode)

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
    sceneView.defaultCameraController.target = center

    return BuiltScene(
      nodes: nodes,
      triangles: triangles,
      size: SCNVector3(x: dx, y: dy, z: dz)
    )
  }

  private func applyAutoRotate() {
    modelNode.removeAction(forKey: "autoRotate")
    guard autoRotate, hasScene else {
      sceneView.isPlaying = false
      return
    }
    let spin = SCNAction.rotateBy(x: 0, y: CGFloat.pi * 2, z: 0, duration: 16)
    modelNode.runAction(.repeatForever(spin), forKey: "autoRotate")
    sceneView.isPlaying = true
  }
}

/**
 * Laim3DThumbnail — 저장된 3D 목록용 썸네일 JPEG 만들기 (빌드 30 · QuickLookThumbnailing)
 *
 *  · QLThumbnailGenerator 로 USDZ 의 미리보기 그림을 받아 JPEG 로 저장한다(파일은 JS 가 준 경로).
 *  · 실패는 크래시 없이 { ok:false, reason } — 목록은 썸네일 없이 아이콘으로 보여 준다.
 *      reason: bad_url · file_missing · thumbnail_failed · encode_failed · write_failed
 */
private enum Laim3DThumbnail {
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
    let edge = CGFloat(min(1024, max(64, maxEdge > 0 ? maxEdge : 320)))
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
