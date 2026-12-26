import ExpoModulesCore
import ARKit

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
    //  { arSupported, arUltraWideSupported, maxEffectiveZoom, lenses: [{ id, chipLabel, opticalFactor, minZoom, maxZoom, arCapable }] }
    Function("getCameraCapabilities") { () -> [String: Any] in
      return WalkCaptureView.cameraCapabilities()
    }

    View(WalkCaptureView.self) {
      Events("onStatus", "onWalk", "onLens")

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
