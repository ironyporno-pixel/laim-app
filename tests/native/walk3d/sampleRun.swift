import Foundation

// =====================================================================================
//  sampleRun — 합성 스캔(호스트 입력)으로 WalkOnDevice3DCore 의 전체 파이프라인을 실제로 돌린다.
//  (iOS 의 WalkOnDevice3D.swift 는 ImageIO 로 JPEG 를 디코드하지만, 호스트 Swift 에는 ImageIO 가 없어
//   같은 픽셀을 raw RGBA 파일로 읽는다 — 베이커 코어(WalkOnDevice3DCore)는 iOS 와 100% 같은 코드.)
//
//    sampleRun bake <hostdir> <outdir> [atlasSize]
//    sampleRun zip  <outdir>                    (outdir/scene.usda + outdir/texture.jpg → lidar3d.usdz)
// =====================================================================================

func readData(_ path: String) -> Data {
  return (try? Data(contentsOf: URL(fileURLWithPath: path))) ?? Data()
}

func f32(_ d: Data) -> [Float] {
  let n = d.count / 4
  var out = [Float](repeating: 0, count: n)
  d.withUnsafeBytes { raw in
    let p = raw.bindMemory(to: Float.self)
    for i in 0..<n { out[i] = p[i] }
  }
  return out
}

func i32(_ d: Data) -> [Int32] {
  let n = d.count / 4
  var out = [Int32](repeating: 0, count: n)
  d.withUnsafeBytes { raw in
    let p = raw.bindMemory(to: Int32.self)
    for i in 0..<n { out[i] = p[i] }
  }
  return out
}

let args = CommandLine.arguments
if args.count < 3 {
  print("usage: sampleRun bake <hostdir> <outdir> [atlasSize] | zip <outdir>")
  exit(2)
}
let mode = args[1]

if mode == "zip" {
  let outDir = args[2]
  let usda = readData(outDir + "/scene.usda")
  let tex = readData(outDir + "/texture.jpg")
  guard !usda.isEmpty, !tex.isEmpty else {
    print("missing scene.usda or texture.jpg")
    exit(1)
  }
  guard let zip = Walk3DCore.zipUSDZ(entries: [(name: "scene.usda", data: usda), (name: "texture.jpg", data: tex)]) else {
    print("zip failed")
    exit(1)
  }
  do {
    try zip.write(to: URL(fileURLWithPath: outDir + "/lidar3d.usdz"), options: .atomic)
  } catch {
    print("write failed")
    exit(1)
  }
  print("zip ok bytes=\(zip.count)")
  exit(0)
}

let hostDir = args[2]
let outDir = args[3]
let atlasArg = args.count > 4 ? Int(args[4]) ?? 4096 : 4096
try? FileManager.default.createDirectory(atPath: outDir, withIntermediateDirectories: true)

let vf = f32(readData(hostDir + "/verts.bin"))
var verts: [SIMD3<Float>] = []
verts.reserveCapacity(vf.count / 3)
var i = 0
while i + 2 < vf.count {
  verts.append(SIMD3<Float>(vf[i], vf[i + 1], vf[i + 2]))
  i += 3
}
let faces = i32(readData(hostDir + "/faces.bin"))

// cams.txt
var cameras: [Walk3DCamera] = []
let camText = (try? String(contentsOfFile: hostDir + "/cams.txt", encoding: .utf8)) ?? ""
let lines = camText.split(separator: "\n").map { String($0) }
var li = 0
while li + 1 < lines.count {
  let p = lines[li].split(separator: " ").map { String($0) }
  let m = lines[li + 1].split(separator: " ").map { Float($0) ?? 0 }
  li += 2
  if p.count >= 10 && m.count == 12 {
    let idx = Int(p[0]) ?? 0
    let fx = Float(p[1]) ?? 0, fy = Float(p[2]) ?? 0, cx = Float(p[3]) ?? 0, cy = Float(p[4]) ?? 0
    let rawW = Float(p[5]) ?? 0, rawH = Float(p[6]) ?? 0
    let imgW = Int(p[7]) ?? 0, imgH = Int(p[8]) ?? 0
    let layout: Walk3DImageLayout = p[9] == "rawLandscape" ? .rawLandscape : .portraitRotated
    let luma = Float(p[10]) ?? 1
    let cam = Walk3DCamera(
      index: idx, rawW: rawW, rawH: rawH, fx: fx, fy: fy, cx: cx, cy: cy,
      c0: SIMD3<Float>(m[0], m[1], m[2]), c1: SIMD3<Float>(m[3], m[4], m[5]), c2: SIMD3<Float>(m[6], m[7], m[8]),
      position: SIMD3<Float>(m[9], m[10], m[11]), imgW: imgW, imgH: imgH, layout: layout, luma: luma
    )
    cameras.append(cam)
  }
}

// 법선 (꼭짓점 면적 가중 평균)
var normals = [SIMD3<Float>](repeating: SIMD3<Float>(0, 1, 0), count: verts.count)
var t = 0
while t + 2 < faces.count {
  let ia = Int(faces[t]), ib = Int(faces[t + 1]), ic = Int(faces[t + 2])
  let fn = w3cross(verts[ib] - verts[ia], verts[ic] - verts[ia])
  normals[ia] += fn; normals[ib] += fn; normals[ic] += fn
  t += 3
}
for k in 0..<normals.count {
  let l = w3len(normals[k])
  normals[k] = l > 1e-9 ? normals[k] / l : SIMD3<Float>(0, 1, 0)
}

let start = Date()
let orientation = Walk3DCore.orientationVote(verts: verts, faces: faces, cameras: cameras)
if orientation < 0 {
  for k in 0..<normals.count { normals[k] = -normals[k] }
}

var params = Walk3DParams()
params.atlasSize = atlasArg
let baker = Walk3DBaker(verts: verts, faces: faces, normals: normals, cameras: cameras, params: params)
baker.prepareGeometry(orientation: orientation)
for ci in 0..<cameras.count { baker.scoreFrame(cameraIndex: ci) }
var fb = ""
for f in 0..<baker.faceCount { fb += "\(f) \(baker.proj[f].frame) \(baker.proj[f].score)\n" }
try? fb.write(toFile: outDir + "/frames.txt", atomically: true, encoding: .utf8)
let scored = Date()
if !baker.allocateSlots() {
  print("allocateSlots failed")
  exit(1)
}
var renderedFaces = 0
for ci in 0..<cameras.count {
  if baker.frameBuckets[ci].isEmpty { continue }
  let cam = cameras[ci]
  let raw = readData(hostDir + "/raw/" + String(format: "f%04d.rgba", cam.index))
  if raw.count != cam.imgW * cam.imgH * 4 { continue }
  let img = Walk3DImage(width: cam.imgW, height: cam.imgH, rgba: [UInt8](raw))
  renderedFaces += baker.renderFrame(cameraIndex: ci, image: img)
}
let rendered = Date()
baker.finishFill()
let done = Date()
var cb = ""
for f in 0..<baker.faceCount {
  let c = baker.avgColor[f]
  cb += "\(f) \(baker.texturedFlag[f] ? 1 : 0) \(c.x) \(c.y) \(c.z)\n"
}
try? cb.write(toFile: outDir + "/avgcolor.txt", atomically: true, encoding: .utf8)

let S = baker.atlasSize
try? Data(baker.atlas).write(to: URL(fileURLWithPath: outDir + "/atlas.rgba"))
try? baker.buildUSDA(textureName: "texture.jpg").write(toFile: outDir + "/scene.usda", atomically: true, encoding: .utf8)
var stats = ""
stats += "triangles=\(baker.faceCount)\n"
stats += "vertices=\(verts.count)\n"
stats += "cameras=\(cameras.count)\n"
stats += "atlasSize=\(S)\n"
stats += "density=\(baker.density)\n"
stats += "framesUsed=\(baker.framesUsed)\n"
stats += "texturedFaces=\(baker.texturedFaces)\n"
stats += "coverage=\(baker.coverage)\n"
stats += "atlasFill=\(baker.atlasFill)\n"
stats += "renderedPatches=\(renderedFaces)\n"
stats += "attemptedFaces=\(baker.slots.count)\n"
stats += "msScore=\(Int(scored.timeIntervalSince(start) * 1000))\n"
stats += "msRender=\(Int(rendered.timeIntervalSince(scored) * 1000))\n"
stats += "msFill=\(Int(done.timeIntervalSince(rendered) * 1000))\n"
try? stats.write(toFile: outDir + "/stats.txt", atomically: true, encoding: .utf8)
print(stats)
