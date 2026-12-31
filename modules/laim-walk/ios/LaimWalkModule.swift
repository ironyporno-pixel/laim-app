import ExpoModulesCore
import ARKit
import AVFoundation
import QuickLook
import UIKit

/**
 * LaimTorch — 손전등(후면 카메라 LED 토치) 켜기/끄기 (빌드 22)
 *
 *  · 카메라 세션(ARKit·AVCaptureSession)과 별개로 AVCaptureDevice.default(for: .video) 의
 *    torchMode 를 켜고 끈다. 세션이 없어도 동작한다.
 *  · 깜빡임(켜기/끄기 반복)은 JS 타이머가 이 함수를 번갈아 호출한다 (네이티브 타이머 없음).
 */
private enum LaimTorch {
  static func result(ok: Bool, on: Bool, available: Bool, reason: String? = nil) -> [String: Any] {
    var out: [String: Any] = ["ok": ok, "on": on, "available": available]
    if let reason = reason {
      out["reason"] = reason
    }
    return out
  }

  static func state() -> [String: Any] {
    guard let device = AVCaptureDevice.default(for: .video), device.hasTorch else {
      return result(ok: false, on: false, available: false, reason: "no_torch")
    }
    return result(ok: true, on: device.torchMode == .on, available: device.isTorchAvailable)
  }

  static func set(on: Bool) -> [String: Any] {
    guard let device = AVCaptureDevice.default(for: .video), device.hasTorch else {
      return result(ok: false, on: false, available: false, reason: "no_torch")
    }
    do {
      try device.lockForConfiguration()
      defer { device.unlockForConfiguration() }
      if on {
        guard device.isTorchAvailable else {
          return result(ok: false, on: device.torchMode == .on, available: false, reason: "unavailable")
        }
        try device.setTorchModeOn(level: AVCaptureDevice.maxAvailableTorchLevel)
        return result(ok: true, on: device.torchMode == .on, available: true)
      }
      device.torchMode = .off
      return result(ok: true, on: device.torchMode == .on, available: device.isTorchAvailable)
    } catch {
      return result(ok: false, on: device.torchMode == .on, available: device.isTorchAvailable, reason: "lock_failed")
    }
  }
}

/**
 * LaimQuickLook — 앱 안 AR Quick Look (빌드 25 · 온디바이스 3D 스캔 M1)
 *
 *  · RoomPlan 이 내보낸 USDZ(로컬 file://…/laim-scans/<id>.usdz)를 Quick Look(ARQuickLookPreviewItem)으로 띄운다.
 *    Quick Look 은 USDZ 를 만나면 3D 미리보기와 AR 버튼을 보여 주고, AR 을 누르면 실제 바닥에 1:1 크기로 선다.
 *  · 카메라 권한이 없으면 미리 denied 를 돌려준다 — 앱이 "설정에서 카메라 허용" 안내를 띄운다(크래시 없음).
 *  · 파일 없음 · USDZ 아님 · AR 미지원 기기 · 띄울 화면 없음도 ok:false + reason 으로 돌려준다
 *    — 앱이 기존 공유 시트 폴백을 안내한다.
 */
private final class LaimQuickLookPresenter: NSObject, QLPreviewControllerDataSource {
  static let shared = LaimQuickLookPresenter()
  private var previewItem: ARQuickLookPreviewItem?

  func setItem(_ url: URL) {
    previewItem = ARQuickLookPreviewItem(fileAt: url)
  }

  func numberOfPreviewItems(in controller: QLPreviewController) -> Int {
    return previewItem == nil ? 0 : 1
  }

  func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
    if let item = previewItem { return item }
    return URL(fileURLWithPath: "/nonexistent.usdz") as QLPreviewItem
  }
}

private enum LaimQuickLook {
  static func result(ok: Bool, reason: String? = nil) -> [String: Any] {
    var out: [String: Any] = ["ok": ok]
    if let reason = reason {
      out["reason"] = reason
    }
    return out
  }

  static func resolve(_ promise: Promise, _ value: [String: Any]) {
    if Thread.isMainThread {
      promise.resolve(value)
    } else {
      DispatchQueue.main.async { promise.resolve(value) }
    }
  }

  static func topViewController() -> UIViewController? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let windows = scenes.flatMap { $0.windows }
    let window = windows.first { $0.isKeyWindow } ?? windows.first
    var top = window?.rootViewController
    while let presented = top?.presentedViewController {
      top = presented
    }
    return top
  }

  static func present(urlString: String, promise: Promise) {
    // UIKit · ARKit 확인은 모두 메인 스레드에서
    DispatchQueue.main.async {
      let trimmed = urlString.trimmingCharacters(in: .whitespacesAndNewlines)
      guard let url = URL(string: trimmed), url.isFileURL else {
        promise.resolve(result(ok: false, reason: "bad_url"))
        return
      }
      let path = url.path
      guard path.lowercased().hasSuffix(".usdz") else {
        promise.resolve(result(ok: false, reason: "not_usdz"))
        return
      }
      guard FileManager.default.fileExists(atPath: path) else {
        promise.resolve(result(ok: false, reason: "file_missing"))
        return
      }
      guard ARWorldTrackingConfiguration.isSupported else {
        promise.resolve(result(ok: false, reason: "unsupported_device"))
        return
      }

      // AR 카메라 권한 — 거부돼 있으면 Quick Look 을 띄우지 않고 앱이 설정 안내를 띄우게 한다
      let status = AVCaptureDevice.authorizationStatus(for: .video)
      if status == .denied || status == .restricted {
        promise.resolve(result(ok: false, reason: "camera_denied"))
        return
      }

      let show: () -> Void = {
        DispatchQueue.main.async {
          guard let top = topViewController() else {
            resolve(promise, result(ok: false, reason: "no_presenter"))
            return
          }
          let presenter = LaimQuickLookPresenter.shared
          presenter.setItem(url)
          let controller = QLPreviewController()
          controller.dataSource = presenter
          controller.modalPresentationStyle = .fullScreen
          top.present(controller, animated: true) {
            resolve(promise, result(ok: true))
          }
        }
      }

      if status == .notDetermined {
        AVCaptureDevice.requestAccess(for: .video) { granted in
          if granted {
            show()
          } else {
            resolve(promise, result(ok: false, reason: "camera_denied"))
          }
        }
      } else {
        show()
      }
    }
  }
}

/**
 * LaimWalk — 라임 걷기 스캔 자동 캡처 · AR 두 점 측정 (로컬 Expo 모듈, 빌드 22: 초광각·수동 줌)
 *
 * 화면(WalkCaptureView)이 ARWorldTracking 세션을 돌리며 걸어 다니는 동안
 * 카메라 프레임을 알아서 모아 JPEG 로 저장하고, 프레임마다의 카메라 위치(경로)를
 * path.json 으로 남긴다. ARKit 이 지원되지 않거나 세션이 실패하면
 * AVCaptureSession(월드 트래킹 없음)으로 자동 폴백해 프레임 수집만 이어 간다.
 *
 * 빌드 22 추가:
 *  · getCameraCapabilities() — 이 기기의 후면 렌즈(0.5× 초광각 / 1× 표준 / 망원), 줌 범위, LiDAR 메시 지원
 *  · prop `lens` ("ultraWide" | "wide" | "telephoto"), prop `zoom` (렌즈 기준 상대 배율 1.0~)
 *  · prop `mesh` (LiDAR 메시 저장 여부 — ARMeshAnchor → mesh.json, AR 엔진일 때만)
 *  · event `onLens` — { lens, zoom, effectiveZoom, engine, arRunning, arPaused, lenses }
 *
 * 빌드 23 추가 — 360° 가이드 스캔:
 *  · event `onGuide` (10Hz) — { state:"guide", ar, hint, yaw, delta, turnDeg, targetSector, targetYaw,
 *      arrowDeg, hasArrow, sectors[12], minFrames, filled, total, cellComplete, cellsVisited, cellsComplete, doors, level, moveDeg? }
 *  · event `onWalk`.coverage — 위와 같은 커버리지 스냅샷 (진행 이벤트에 실어 보냄)
 *  · `stopWalk` 결과·meta.json 에 coverage 요약 { cellsVisited, cellsComplete, sectorsFilled, sectorsTotal }
 *  · 회전 캡처: 제자리에서 15° 돌 때마다(0.25s 간격) 프레임 캡처 — 기존 이동(0.15m/0.8s) 캡처는 그대로
 * 빌드 23 추가:
 *  · recognizeDocument(uris, languages?) — 문서 스캔 페이지 이미지들의 글자를 Vision OCR 로 읽는다 (DocumentOCR.swift)
 *
 * 빌드 25 추가 (온디바이스 3D 스캔 M1):
 *  · presentQuickLook(url) — RoomPlan USDZ 를 앱 안 AR Quick Look(QLPreviewController + ARQuickLookPreviewItem)으로 띄운다
 *    → { ok: true } | { ok: false, reason: "bad_url" | "not_usdz" | "file_missing" | "unsupported_device" | "camera_denied" | "no_presenter" }
 *
 * JS 쪽 사용법은 같은 폴더의 index.ts 참고.
 */
public class LaimWalkModule: Module {
  public func definition() -> ModuleDefinition {
    Name("LaimWalk")

    // 이 기기에서 AR 월드 트래킹(ARKit)을 쓸 수 있는지 (시뮬레이터·일부 기기 false)
    Function("isSupported") { () -> Bool in
      return ARWorldTrackingConfiguration.isSupported
    }

    // 이 기기의 후면 렌즈 목록과 줌 범위 (동기).
    //  { arSupported, arUltraWideSupported, maxEffectiveZoom, lenses: [{ id, chipLabel, opticalFactor, minZoom, maxZoom, fovDegrees, arCapable }] }
    Function("getCameraCapabilities") { () -> [String: Any] in
      return WalkCaptureView.cameraCapabilities()
    }

    // 손전등(후면 카메라 토치) — 카메라 세션과 별개로 켜고 끈다 (빌드 22)
    //  { ok, on, available, reason? }
    Function("setTorch") { (on: Bool) -> [String: Any] in
      return LaimTorch.set(on: on)
    }

    Function("getTorchState") { () -> [String: Any] in
      return LaimTorch.state()
    }

    // 문서 스캔 글자 인식 (Vision OCR, 빌드 23)
    //  · uris: 스캔한 페이지 이미지 주소들(file://…) · languages: ["ko-KR","en-US"] (생략 시 한국어 우선 + 영어)
    //  · 스캔 카메라(테두리 감지·펴기·PDF)는 expo-camera 의 scanDocumentAsync(VisionKit)가 맡는다
    //  → { ok, pages: [{ uri, ok, text, lineCount, lines: [{ text, confidence, x, y, w, h }], width, height }], text, durationMs, languages, reason? }
    AsyncFunction("recognizeDocument") { (uris: [String], languages: [String]?) -> [String: Any] in
      return LaimDocumentOCR.recognize(uris: uris, languages: languages)
    }

    // 앱 안 AR Quick Look (빌드 25 · M1) — RoomPlan USDZ(로컬 file://)를 Quick Look(AR)으로 띄운다
    //  → { ok: true } 또는 { ok: false, reason: "bad_url" | "not_usdz" | "file_missing" | "unsupported_device" | "camera_denied" | "no_presenter" }
    AsyncFunction("presentQuickLook") { (url: String, promise: Promise) in
      LaimQuickLook.present(urlString: url, promise: promise)
    }

    // 온디바이스 3D (빌드 28 · M3) — 이 기기가 LiDAR 메시 3D 를 만들 수 있는지 (아이폰 프로 LiDAR)
    Function("isOnDevice3dSupported") { () -> Bool in
      return WalkOnDevice3D.supported()
    }

    // 앱 안 3D 뷰어 (빌드 30) — AR 없이 손가락으로 USDZ 를 돌려 보는 SceneKit 뷰(Walk3DViewer) + 썸네일이 이 바이너리에 있는지
    Function("is3DViewerAvailable") { () -> Bool in
      return true
    }

    // USDZ 썸네일 JPEG 만들기 (빌드 30 · QuickLookThumbnailing) — 저장된 3D 목록의 작은 그림
    //  → { ok: true, path } | { ok: false, reason: "bad_url" | "file_missing" | "thumbnail_failed" | "encode_failed" | "write_failed" }
    AsyncFunction("makeUsdzThumbnail") { (url: String, outPath: String, maxEdge: Double?, promise: Promise) in
      Laim3DThumbnail.make(urlString: url, outPath: outPath, maxEdge: maxEdge ?? 320, promise: promise)
    }

    // 걷기 스캔 폴더(laim-walk/<id>)의 mesh.json + frames + path.json 으로 텍스처 USDZ 를 폰 안에서 만든다 (서버 0원)
    //  → { ok: true, usdz, durationMs, frames, triangles, vertices, texture, coverage, bytes }
    //  | { ok: false, reason: "bad_dir" | "no_mesh" | "mesh_parse_failed" | "no_frames" | "no_poses" | "path_parse_failed" | "timeout" | "texture_failed" | "usdz_failed", durationMs }
    AsyncFunction("bakeWalkScan3D") { (dir: String, maxSeconds: Double?) -> [String: Any] in
      return WalkOnDevice3D.bake(dirPath: dir, maxSeconds: maxSeconds)
    }

    // 지점 촬영 폴더(laim-walk/roadview-<ts>/)의 프레임 + path.json 으로 equirect 파노라마를 만든다 (빌드 35)
    //  · jobJson = { width, height, shareWidth, shareHeight, quality, hx, hz, spots: [{ seq, frames: [i,…] }] }
    //  → { ok: true, spots: [{ seq, ok, pano, share, width, height, framesUsed, covered, ms }], durationMs }
    //  | { ok: false, reason: "bad_job" | "no_path" | "no_frames" | "io_failed" }
    AsyncFunction("stitchRoadviewPanorama") { (dir: String, jobJson: String) -> [String: Any] in
      return WalkPointStitcher.stitch(dirPath: dir, jobJson: jobJson)
    }

    // ⚠️ View 순서 중요: 정의에서 **첫 번째 View 가 기본 뷰(모듈 이름 `LaimWalk`)** 가 된다
    //    (ModuleDefinition.views[DEFAULT_MODULE_VIEW] = viewDefinitions.first).
    //    JS getWalkCaptureView() 가 requireNativeViewManager('LaimWalk') 로 기본 뷰를 잡으므로 WalkCaptureView 가 먼저다.
    //    빌드 30 3D 뷰어(Walk3DViewer)는 이름 있는 뷰 `LaimWalk_Walk3DViewer` 로 따로 등록한다.
    View(WalkCaptureView.self) {
      Events("onStatus", "onWalk", "onLens", "onGuide")

      // true 면 카메라 세션 시작, false 면 정지
      Prop("active") { (view, value: Bool?) in
        view.setActive(value ?? false)
      }
      // "walk"(걷기 스캔) | "measure"(AR 두 점 측정)
      Prop("mode") { (view, value: String?) in
        view.setMode(value ?? "walk")
      }
      // 후면 렌즈 선택: "ultraWide"(0.5×) | "wide"(1×, 기본) | "telephoto"(망원)
      Prop("lens") { (view, value: String?) in
        view.setLens(value)
      }
      // 선택한 렌즈 기준 상대 배율 (1.0 = 렌즈 기본 화각, 최대 min(5.0, 5.0 / 광학배율))
      Prop("zoom") { (view, value: Double?) in
        view.setZoom(value)
      }
      // LiDAR 메시(ARMeshAnchor → mesh.json)도 저장할지 — 아이폰 프로 LiDAR 지원 기기에서만 동작
      Prop("mesh") { (view, value: Bool?) in
        view.setMeshCapture(value ?? false)
      }

      AsyncFunction("startWalk") { (view, maxFrames: Int, intervalMs: Double, minMoveMeters: Double, maxEdge: Double, quality: Double, promise: Promise) in
        view.startWalk(
          maxFrames: maxFrames,
          intervalMs: intervalMs,
          minMoveMeters: minMoveMeters,
          maxEdge: maxEdge,
          quality: quality,
          promise: promise
        )
      }

      AsyncFunction("stopWalk") { (view, promise: Promise) in
        view.stopWalk(promise: promise)
      }

      AsyncFunction("measureAtCenter") { (view, promise: Promise) in
        view.measureAtCenter(promise: promise)
      }

      AsyncFunction("undoMeasure") { (view, promise: Promise) in
        view.undoMeasure(promise: promise)
      }

      AsyncFunction("resetMeasure") { (view) in
        view.resetMeasure()
      }
    }

    // 지점 360° 로드뷰 촬영 (빌드 35) — 제자리 3링(가운데·위·아래) 가이드 + 자동 셔터 + 프레임 자세 기록
    //  · 이 뷰는 맨 뒤에 등록한다(첫 번째 뷰만 기본 뷰가 되므로) — JS 는 getPointCaptureView() 로 이름으로 잡는다
    View(WalkPointCaptureView.self) {
      ViewName("PointCaptureView")
      Events("onPoint", "onPointStatus")

      // true 면 카메라(ARKit) 세션 시작, false 면 정지
      Prop("active") { (view, value: Bool?) in
        view.setActive(value ?? false)
      }

      AsyncFunction("startSession") { (view: WalkPointCaptureView, maxEdge: Double, quality: Double, promise: Promise) in
        DispatchQueue.main.async { view.startSession(maxEdge: maxEdge, quality: quality, promise: promise) }
      }
      AsyncFunction("beginPoint") { (view: WalkPointCaptureView, promise: Promise) in
        DispatchQueue.main.async { view.beginPoint(promise: promise) }
      }
      AsyncFunction("captureNow") { (view: WalkPointCaptureView, promise: Promise) in
        DispatchQueue.main.async { view.captureNow(promise: promise) }
      }
      AsyncFunction("finishPoint") { (view: WalkPointCaptureView, promise: Promise) in
        DispatchQueue.main.async { view.finishPoint(promise: promise) }
      }
      AsyncFunction("redoPoint") { (view: WalkPointCaptureView, promise: Promise) in
        DispatchQueue.main.async { view.redoPoint(promise: promise) }
      }
      AsyncFunction("stopSession") { (view: WalkPointCaptureView, promise: Promise) in
        DispatchQueue.main.async { view.stopSession(promise: promise) }
      }
    }

    // 앱 안 3D 뷰어 (빌드 30 · 빌드 31 1인칭 로드뷰 개편) — AR 없이 USDZ 를 걸어 보는 SceneKit 뷰 (기본 뷰 뒤에 둔다 — 위 주석 참고)
    //  props: url(로컬 USDZ file://) · autoRotate(밖에서 보기에서만 천천히 자동 회전)
    //         · mode("walk" 기본 1인칭 | "orbit" 밖에서 보기) · startPose("px,py,pz,fx,fy,fz")
    //         · move("forward" | "back" | 기타=멈춤) · showCeiling(Bool · 기본 true)
    //         · event onState { state: loading|loaded|error, reason?, triangles?, sizeM?, ceiling? }
    View(Walk3DViewer.self) {
      ViewName("Walk3DViewer")
      Events("onState")

      Prop("url") { (view, value: String?) in
        view.setURL(value)
      }
      Prop("autoRotate") { (view, value: Bool?) in
        view.setAutoRotate(value ?? false)
      }
      Prop("mode") { (view, value: String?) in
        view.setMode(value)
      }
      Prop("startPose") { (view, value: String?) in
        view.setStartPose(value)
      }
      Prop("move") { (view, value: String?) in
        view.setMove(value)
      }
      Prop("showCeiling") { (view, value: Bool?) in
        view.setShowCeiling(value)
      }
    }
  }
}
