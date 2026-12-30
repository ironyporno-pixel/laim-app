#!/usr/bin/env python3
"""
호스트 검산 — Walk3DViewer(빌드 30 · SceneKit 3D 뷰어)의 USDZ 읽기·초기 카메라 구도
  · USDZ 를 pxr(usd-core)로 열어 upAxis/metersPerUnit · 메시/삼각형 수 · 바운딩 박스(sizeM)를 확인한다.
  · WalkOnDevice3DViewer.swift 의 buildScene 카메라 계산(세로 화면 · fov 50° · fitDist = r / sin(min(halfV, halfH)) × 1.08)을
    그대로 재현해, 모델 바운딩 박스 8개 꼭지점이 초기 화면 안에 들어오는지 수치로 확인한다.
  · SceneKit 자체(실기기 렌더)는 이 호스트(Linux)에서 돌릴 수 없다 — 구도 계산만 검산한다.

  사용: python3 checkViewerFraming.py <file.usdz> [width=393 height=852]
"""
import sys, math
from pxr import Usd, UsdGeom

def main():
    path = sys.argv[1]
    W = float(sys.argv[2]) if len(sys.argv) > 2 else 393.0
    H = float(sys.argv[3]) if len(sys.argv) > 3 else 852.0
    stage = Usd.Stage.Open(path)
    if stage is None:
        print('OPEN_FAILED'); sys.exit(1)
    up = UsdGeom.GetStageUpAxis(stage)
    mpu = UsdGeom.GetStageMetersPerUnit(stage)
    meshes = tris = 0
    mpu = float(mpu) if mpu else 1.0
    for prim in stage.Traverse():
        if prim.IsA(UsdGeom.Mesh):
            meshes += 1
            counts = UsdGeom.Mesh(prim).GetFaceVertexCountsAttr().Get()
            if counts:
                tris += sum(c - 2 for c in counts)
    cache = UsdGeom.BBoxCache(Usd.TimeCode.Default(), ['default', 'render'])
    rng = cache.ComputeWorldBound(stage.GetPseudoRoot()).ComputeAlignedRange()
    mn, mx = rng.GetMin(), rng.GetMax()
    size = ((mx[0]-mn[0])*mpu, (mx[1]-mn[1])*mpu, (mx[2]-mn[2])*mpu)
    print(f'usdz: {path}')
    print(f'upAxis={up} metersPerUnit={mpu} meshes={meshes} triangles={tris}')
    print(f'bbox size (m): {size[0]:.2f} x {size[1]:.2f} x {size[2]:.2f}  ({[round(v,2) for v in size]})')

    # Walk3DViewer.buildScene 카메라 계산과 같은 식 (미터 기준)
    cx = (mn[0]+mx[0])/2*mpu; cy = (mn[1]+mx[1])/2*mpu; cz = (mn[2]+mx[2])/2*mpu
    radius = max(0.1, 0.5*math.sqrt(size[0]**2 + size[1]**2 + size[2]**2))
    aspect = W / H
    fov_deg = 50.0
    half_v = fov_deg * math.pi / 360.0
    half_h = math.atan(math.tan(half_v) * aspect)
    half_min = min(half_v, half_h)
    fit_dist = radius / math.sin(half_min) * 1.08
    cam = (cx + fit_dist*0.22, cy + fit_dist*0.42, cz + fit_dist*0.88)

    def sub(a, b): return (a[0]-b[0], a[1]-b[1], a[2]-b[2])
    def norm(a):
        l = math.sqrt(sum(x*x for x in a)); return tuple(x/l for x in a)
    def cross(a, b): return (a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0])
    def dot(a, b): return sum(x*y for x, y in zip(a, b))
    f = norm(sub((cx, cy, cz), cam))
    r = norm(cross(f, (0, 1, 0))); u = cross(r, f)
    inside = 0; worst_h = worst_v = 0.0
    for ix in (0, 1):
        for iy in (0, 1):
            for iz in (0, 1):
                p = ((mx[0] if ix else mn[0])*mpu, (mx[1] if iy else mn[1])*mpu, (mx[2] if iz else mn[2])*mpu)
                d = sub(p, cam)
                dv = dot(d, f); dh = dot(d, r); du = dot(d, u)
                ah = math.atan2(abs(dh), dv); av = math.atan2(abs(du), dv)
                worst_h = max(worst_h, ah); worst_v = max(worst_v, av)
                if ah <= half_h and av <= half_v:
                    inside += 1
    print(f'viewport {int(W)}x{int(H)} · fov(vertical) {fov_deg}° · halfV {math.degrees(half_v):.1f}° · halfH {math.degrees(half_h):.1f}°')
    print(f'radius {radius:.2f}m · fitDist {fit_dist:.2f}m · cam ({cam[0]:.2f}, {cam[1]:.2f}, {cam[2]:.2f})')
    print(f'bbox vertices inside initial frustum: {inside}/8  (worst h {math.degrees(worst_h):.1f}° / halfH {math.degrees(half_h):.1f}°, worst v {math.degrees(worst_v):.1f}° / halfV {math.degrees(half_v):.1f}°)')
    # 예전 고정 2.7r 계산(참고) — 세로 화면에서 가로가 잘렸음을 보여 준다
    old_dist = radius * 2.7
    old_cam = (cx + old_dist*0.22, cy + old_dist*0.42, cz + old_dist*0.88)
    old_f = norm(sub((cx, cy, cz), old_cam))
    old_r = norm(cross(old_f, (0, 1, 0))); old_u = cross(old_r, old_f)
    old_inside = 0
    for ix in (0, 1):
        for iy in (0, 1):
            for iz in (0, 1):
                p = ((mx[0] if ix else mn[0])*mpu, (mx[1] if iy else mn[1])*mpu, (mx[2] if iz else mn[2])*mpu)
                d = sub(p, old_cam)
                dv = dot(d, old_f); dh = dot(d, old_r); du = dot(d, old_u)
                if math.atan2(abs(dh), dv) <= half_h and math.atan2(abs(du), dv) <= half_v:
                    old_inside += 1
    print(f'(참고) 예전 고정 2.7r 카메라: {old_inside}/8 — 세로 화면에서 가로가 잘린다')
    ok = inside == 8
    print('OK' if ok else 'FAIL')
    sys.exit(0 if ok else 1)

if __name__ == '__main__':
    main()
