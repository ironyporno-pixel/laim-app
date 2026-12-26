import ExpoModulesCore
import ARKit
import AVFoundation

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
  }
}
