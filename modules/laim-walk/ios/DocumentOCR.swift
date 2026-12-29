import ExpoModulesCore
import Foundation
import UIKit
import Vision
import ImageIO

/**
 * LaimDocumentOCR — 문서 스캔 글자 인식 (Vision `VNRecognizeTextRequest`, 빌드 23)
 *
 *  · 문서 찍기(테두리 자동 감지·펴기·다중 페이지·PDF)는 expo-camera 의
 *    `CameraView.scanDocumentAsync`(VisionKit `VNDocumentCameraViewController`)가 그대로 맡는다.
 *    여기서는 그 페이지 이미지들의 글자를 읽어(OCR) 페이지별 글줄·상자 좌표를 돌려준다.
 *  · 인식 언어는 한국어(ko-KR) 우선 + 영어(en-US). 번역은 하지 않는다.
 *  · 금액·숫자 강조와 요약은 JS(domain/docScanStore.ts)가 이 글줄로 처리한다.
 *  · 카메라 권한 문구(NSCameraUsageDescription)는 이미 있고, Vision OCR 은 새 권한이 없다.
 *  · Xcode 가 없어 컴파일 검증을 할 수 없으므로 iOS 17 SDK 의 공개 API 만 보수적으로 쓴다.
 */
enum LaimDocumentOCR {
  /// 한 번에 글자를 읽는 최대 페이지 수 (메모리·시간 보호 — JS DOC_SCAN_MAX_PAGES 와 같은 값)
  static let maxPages = 12
  /// 기본 인식 언어 — 한국어 우선, 그다음 영어
  static let defaultLanguages = ["ko-KR", "en-US"]

  /**
   * 페이지 이미지 주소들(file://… 또는 절대경로)의 글자를 읽는다.
   *  → { ok, pages: [{ uri, ok, text, lineCount, lines: [{ text, confidence, x, y, w, h }], width, height }],
   *      text, durationMs, languages, maxPages, reason? }
   *  · lines 의 x·y·w·h 는 페이지 기준 0~1 상자이고, 기준점은 왼쪽 위(0,0)다.
   *  · 읽지 못한 페이지는 ok:false, error 를 담고 나머지 페이지는 계속 읽는다.
   */
  static func recognize(uris: [String], languages: [String]?) -> [String: Any] {
    let started = Date()
    let cleaned = uris
      .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
      .filter { !$0.isEmpty }
    guard !cleaned.isEmpty else {
      return ["ok": false, "reason": "no_pages", "pages": [], "text": "", "durationMs": 0]
    }

    let request = makeRequest(languages: languages)
    let usedLanguages = request.recognitionLanguages

    var pages: [[String: Any]] = []
    var texts: [String] = []
    var readCount = 0

    for (index, uri) in cleaned.enumerated() {
      if index >= maxPages { break }

      guard let url = fileURL(from: uri),
            let image = UIImage(contentsOfFile: url.path),
            let cgImage = image.cgImage else {
        pages.append([
          "uri": uri,
          "ok": false,
          "error": "unreadable",
          "text": "",
          "lineCount": 0,
          "lines": [],
          "width": 0,
          "height": 0,
        ])
        continue
      }

      let width = cgImage.width
      let height = cgImage.height

      do {
        let handler = VNImageRequestHandler(
          cgImage: cgImage,
          orientation: cgOrientation(image.imageOrientation),
          options: [:]
        )
        try handler.perform([request])
        let observations = request.results ?? []
        let sorted = sortObservations(observations)

        var lines: [[String: Any]] = []
        var lineTexts: [String] = []
        for observation in sorted {
          guard let candidate = observation.topCandidates(1).first else { continue }
          let text = candidate.string.trimmingCharacters(in: .whitespacesAndNewlines)
          if text.isEmpty { continue }
          let box = observation.boundingBox
          lines.append([
            "text": text,
            "confidence": Double(candidate.confidence),
            // Vision 은 왼쪽 아래가 (0,0) — JS 화면 좌표에 맞게 위가 0 이 되도록 뒤집는다
            "x": Double(box.minX),
            "y": Double(1.0 - box.maxY),
            "w": Double(box.width),
            "h": Double(box.height),
          ])
          lineTexts.append(text)
        }

        let pageText = lineTexts.joined(separator: "\n")
        readCount += 1
        pages.append([
          "uri": uri,
          "ok": true,
          "text": pageText,
          "lineCount": lines.count,
          "lines": lines,
          "width": width,
          "height": height,
        ])
        if !pageText.isEmpty { texts.append(pageText) }
      } catch {
        pages.append([
          "uri": uri,
          "ok": false,
          "error": "vision_failed",
          "text": "",
          "lineCount": 0,
          "lines": [],
          "width": width,
          "height": height,
        ])
      }
    }

    var out: [String: Any] = [
      "ok": readCount > 0,
      "pages": pages,
      "text": texts.joined(separator: "\n\n"),
      "durationMs": Int(Date().timeIntervalSince(started) * 1000),
      "languages": usedLanguages,
      "maxPages": maxPages,
    ]
    if readCount == 0 { out["reason"] = "unreadable" }
    return out
  }

  // MARK: - Vision 요청

  /// 한국어·영어 정확 모드 글자 인식 요청. 이 기기가 지원하지 않는 언어는 빼고 남은 지원 언어로 채운다
  private static func makeRequest(languages: [String]?) -> VNRecognizeTextRequest {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    request.minimumTextHeight = 0.005
    request.revision = VNRecognizeTextRequestRevision3

    let wanted = (languages ?? defaultLanguages)
      .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
      .filter { !$0.isEmpty }

    let supported = (try? VNRecognizeTextRequest.supportedRecognitionLanguages(
      for: .accurate,
      revision: VNRecognizeTextRequestRevision3
    )) ?? []

    let available = wanted.filter { supported.isEmpty || supported.contains($0) }
    if !available.isEmpty {
      request.recognitionLanguages = available
    } else if let first = supported.first {
      request.recognitionLanguages = [first]
    } else {
      request.recognitionLanguages = ["en-US"]
    }
    return request
  }

  /// 같은 줄(위치가 비슷한)은 왼쪽부터, 다른 줄은 위에서 아래로 — 읽는 순서대로 정렬
  private static func sortObservations(_ observations: [VNRecognizedTextObservation]) -> [VNRecognizedTextObservation] {
    return observations.sorted { a, b in
      let ay = a.boundingBox.midY
      let by = b.boundingBox.midY
      // Vision 좌표는 위로 갈수록 y 가 크다 → 큰 y 가 위쪽(먼저)
      if abs(ay - by) > 0.012 { return ay > by }
      return a.boundingBox.minX < b.boundingBox.minX
    }
  }

  // MARK: - 이미지 주소 · 방향

  private static func fileURL(from uri: String) -> URL? {
    let trimmed = uri.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.lowercased().hasPrefix("file://"), let url = URL(string: trimmed) {
      return url
    }
    if trimmed.hasPrefix("/") {
      return URL(fileURLWithPath: trimmed)
    }
    return URL(string: trimmed)
  }

  private static func cgOrientation(_ orientation: UIImage.Orientation) -> CGImagePropertyOrientation {
    switch orientation {
    case .up: return .up
    case .down: return .down
    case .left: return .left
    case .right: return .right
    case .upMirrored: return .upMirrored
    case .downMirrored: return .downMirrored
    case .leftMirrored: return .leftMirrored
    case .rightMirrored: return .rightMirrored
    @unknown default: return .up
    }
  }
}
