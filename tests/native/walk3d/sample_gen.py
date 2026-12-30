#!/usr/bin/env python3
"""Build 29 host sample: 합성 2층 스캔(mesh.json/path.json/frames/*.jpg) + 호스트 러너 입력(verts/faces/cams/raw) 생성.

  방 구조: 1층 방 x∈[0,4], z∈[0,3], y∈[0,2.6]  +  계단 램프(구멍)  +  2층 방 y∈[2.8,5.4]
  사진: 각 면의 '진짜 무늬'(타일·도배·벽지 포스터·계단 목재)를 카메라로 랜더한 합성 JPEG (실제 JPEG 압축 손실 포함)
  카메라 규약: ARKit — 카메라 공간 +X 오른쪽, +Y 위, −Z 앞.  intrinsics 는 1920×1440 가로 센서 픽셀.
               저장 JPEG 은 writeJPEG 처럼 .right(90° CW) 회전한 세로 픽셀(1080×1440).
"""
import json, os, sys, math
import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'scan')
HOST = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'host')
os.makedirs(os.path.join(OUT, 'frames'), exist_ok=True)
os.makedirs(os.path.join(HOST, 'raw'), exist_ok=True)

RAW_W, RAW_H = 1920, 1440
IMG_W, IMG_H = 1080, 1440
FX = FY = 1560.0
CX, CY = 960.0, 720.0

rng = np.random.default_rng(7)

verts = []   # [x,y,z]
faces = []   # vertex indices
mats = []    # material per face (for truth colour)

def add_quad(a, b, c, d, mat, subdiv=0.4):
    """a,b,c,d: 4 corners (CCW seen from visible side). Subdivide into grid quads -> 2 tris each, winding preserved."""
    a, b, c, d = [np.array(p, dtype=np.float64) for p in (a, b, c, d)]
    nu = max(1, int(round(np.linalg.norm(b - a) / subdiv)))
    nv = max(1, int(round(np.linalg.norm(d - a) / subdiv)))
    base = len(verts)
    for j in range(nv + 1):
        for i in range(nu + 1):
            u = i / nu; v = j / nv
            p = a + (b - a) * u + (d - a) * v
            verts.append(p.tolist())
    def vid(i, j):
        return base + j * (nu + 1) + i
    for j in range(nv):
        for i in range(nu):
            v00, v10, v11, v01 = vid(i, j), vid(i + 1, j), vid(i + 1, j + 1), vid(i, j + 1)
            faces.extend([v00, v10, v11, v00, v11, v01])
            mats.extend([mat, mat])

def quad_hint(a, b, c, d, normal_hint, mat, subdiv=0.4):
    a, b, c, d = [np.array(p, dtype=np.float64) for p in (a, b, c, d)]
    n = np.cross(b - a, c - a)
    if np.dot(n, np.array(normal_hint, dtype=np.float64)) < 0:
        add_quad(a, d, c, b, mat, subdiv)
    else:
        add_quad(a, b, c, d, mat, subdiv)

# ---------- 1층 ----------
y0, y1 = 0.0, 2.6
# 바닥 (y=0, 위로)
add_quad((0, 0, 0), (0, 0, 3), (4, 0, 3), (4, 0, 0), 'tile0', 0.4)
# 벽 4개 (안쪽을 향해)
quad_hint((0, 0, 0), (4, 0, 0), (4, y1, 0), (0, y1, 0), (0, 0, 1), 'wallS0', 0.4)     # z=0, normal +z
quad_hint((4, 0, 3), (0, 0, 3), (0, y1, 3), (4, y1, 3), (0, 0, -1), 'wallN0', 0.4)   # z=3, normal -z
quad_hint((0, 0, 3), (0, 0, 0), (0, y1, 0), (0, y1, 3), (1, 0, 0), 'wallW0', 0.4)    # x=0, normal +x
quad_hint((4, 0, 0), (4, 0, 3), (4, y1, 3), (4, y1, 0), (-1, 0, 0), 'wallE0', 0.4)   # x=4, normal -x
# 천장 y=2.6 (아래로) — 계단 구멍 x∈[3.2,4], z∈[0,0.9] 제외: 3조각
hx0, hx1, hz0, hz1 = 3.2, 4.0, 0.0, 0.9
quad_hint((0, y1, 0), (hx0, y1, 0), (hx0, y1, 3), (0, y1, 3), (0, -1, 0), 'ceil0', 0.4)
quad_hint((hx0, y1, hz1), (hx1, y1, hz1), (hx1, y1, 3), (hx0, y1, 3), (0, -1, 0), 'ceil0', 0.4)

# ---------- 계단 램프 (x 3.2→4.0, y 0→2.8, z 0..0.9) ----------
stair_a = np.array([hx0, 0.0, hz0]); stair_b = np.array([hx0, 0.0, hz1])
stair_c = np.array([hx1, 2.8, hz1]); stair_d = np.array([hx1, 2.8, hz0])
# 위쪽(+y 성분)을 향하는 권선으로
n_stair = np.cross(stair_b - stair_a, stair_c - stair_a)
quad_hint(stair_a, stair_b, stair_c, stair_d, (0, 1, 0) if n_stair[1] >= 0 else (0, 1, 0), 'stair', 0.35)

# ---------- 2층 ----------
y2, y3 = 2.8, 5.4
# 2층 바닥 (y=2.8, 위로) — 구멍 제외 3조각
quad_hint((0, y2, 0), (hx0, y2, 0), (hx0, y2, 3), (0, y2, 3), (0, 1, 0), 'tile1', 0.4)
quad_hint((hx0, y2, hz1), (hx1, y2, hz1), (hx1, y2, 3), (hx0, y2, 3), (0, 1, 0), 'tile1', 0.4)
# 2층 벽 (y2..y3)
quad_hint((0, y2, 0), (4, y2, 0), (4, y3, 0), (0, y3, 0), (0, 0, 1), 'wallS1', 0.4)
quad_hint((4, y2, 3), (0, y2, 3), (0, y3, 3), (4, y3, 3), (0, 0, -1), 'wallN1', 0.4)
quad_hint((0, y2, 3), (0, y2, 0), (0, y3, 0), (0, y3, 3), (1, 0, 0), 'wallW1', 0.4)
quad_hint((4, y2, 0), (4, y2, 3), (4, y3, 3), (4, y3, 0), (-1, 0, 0), 'wallE1', 0.4)
# 2층 천장 y=5.4 (아래로)
quad_hint((0, y3, 0), (4, y3, 0), (4, y3, 3), (0, y3, 3), (0, -1, 0), 'ceil1', 0.4)

verts = np.array(verts, dtype=np.float32)
faces = np.array(faces, dtype=np.int32)
print('synthetic two-floor mesh:', len(verts), 'verts,', len(faces) // 3, 'triangles')

# ---------- 진짜 무늬 (ground truth) ----------
def truth(P, mat):
    """P: (N,3) world points, mat: material string -> (N,3) float 0..255"""
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    N = len(x)
    c = np.zeros((N, 3))
    if mat.startswith('tile'):
        # 0.4m 타일 체커 + 줄눈
        tx = np.floor(x / 0.4); tz = np.floor(z / 0.4)
        fx = x / 0.4 - tx; fz = z / 0.4 - tz
        base = np.where(((tx + tz) % 2) == 0, 205.0, 150.0)
        col = np.stack([base, base * 0.95, base * 0.85], axis=1)
        grout = (fx < 0.04) | (fz < 0.04)
        col[grout] = np.array([70, 65, 60])
        if mat == 'tile1':
            col[:, 0] *= 0.9
        c = col
    elif mat.startswith('wall'):
        # 도배(아이보리) + 하단 목패널 + 포스터
        col = np.tile(np.array([238.0, 231.0, 215.0]), (N, 1))
        panel = (y - np.floor(y / 2.8) * 2.8) < 0.9 if mat.endswith('1') else y < 0.9
        col[panel] = np.array([150, 112, 82])
        s = mat[4]   # S/N/W/E
        lvl = mat[-1]
        if s == 'S':
            u = x
            m = (u > 1.1) & (u < 2.3) & (y > 1.1) & (y < 1.9)
            col[m] = np.array([205, 62, 48])
            m2 = m & ((np.floor(u / 0.12) % 2) == 0)
            col[m2] = np.array([120, 25, 20])
        elif s == 'N':
            u = x
            m = (u > 2.0) & (u < 3.2) & (y > 1.0) & (y < 1.8)
            col[m] = np.array([40, 110, 190])
        elif s == 'W':
            u = z
            m = (u > 0.9) & (u < 2.1) & (((np.floor(y / 0.18) % 2) == 0))
            col[m] = np.array([60, 150, 90])
        else:
            u = z
            m = (u > 0.6) & (u < 1.8) & (y > 1.2) & (y < 1.7)
            col[m] = np.array([230, 180, 40])
        if lvl == '0':
            # 1층 벽은 도배에 옅은 세로 줄무늬
            stripe = (np.floor((x if s in 'SN' else z) / 0.25) % 2) == 0
            col[stripe & ~panel] *= 0.96
        c = col
    elif mat.startswith('ceil'):
        c = np.tile(np.array([246.0, 246.0, 242.0]), (N, 1))
    else:  # stair
        col = np.tile(np.array([172.0, 112.0, 62.0]), (N, 1))
        step = (x - hx0) / (hx1 - hx0) * 8.0
        edge = (step - np.floor(step)) < 0.12
        col[edge] = np.array([95, 55, 28])
        zc = np.abs(z - (hz0 + hz1) / 2) < 0.03
        col[zc] = np.array([60, 60, 65])
        c = col
    return np.clip(c, 0, 255)

# ---------- 카메라 ----------
def look_pose(pos, target):
    pos = np.array(pos, dtype=np.float64); target = np.array(target, dtype=np.float64)
    f = target - pos; f /= np.linalg.norm(f)
    c2 = -f
    up = np.array([0, 1, 0.0])
    c0 = np.cross(up, c2); c0 /= np.linalg.norm(c0)
    c1 = np.cross(c2, c0)
    return pos, c0, c1, c2

cams = []
def add_cam(pos, target):
    cams.append(look_pose(pos, target))

for lvl, ybase in ((0, 0.0), (1, 2.8)):
    eye = ybase + 1.45
    for (px, pz) in ((1.2, 1.0), (2.0, 2.0), (2.9, 1.1)):
        for yaw, pitch in ((0, -25), (90, -25), (180, -25), (270, -25), (0, 22), (90, 22), (180, 22), (270, 22), (45, 0), (225, 0)):
            yr = math.radians(yaw); pr = math.radians(pitch)
            d = np.array([math.sin(yr) * math.cos(pr), math.sin(pr), math.cos(yr) * math.cos(pr)])
            add_cam((px, eye, pz), (px + d[0] * 2, eye + d[1] * 2, pz + d[2] * 2))

print('frames:', len(cams))

# ---------- 프레임 랜더 (세로 JPEG 픽셀 = 90° CW 회전 저장) ----------
def project_px(P, c0, c1, c2, pos):
    """world → 저장 JPEG(세로) 픽셀 좌표 + depth."""
    r = P - pos
    xc = r @ c0; yc = r @ c1; zc = r @ c2
    d = -zc
    px_raw = FX * (xc / d) + CX
    py_raw = -FY * (yc / d) + CY
    xi = (1.0 - py_raw / RAW_H) * IMG_W
    yi = (px_raw / RAW_W) * IMG_H
    return xi, yi, d

tri = faces.reshape(-1, 3)
A = verts[tri[:, 0]].astype(np.float64); B = verts[tri[:, 1]].astype(np.float64); C = verts[tri[:, 2]].astype(np.float64)
cen = (A + B + C) / 3.0

path = {'version': 1, 'unit': 'm', 'coordinateSpace': 'arkit_world', 'poses': []}

for fi, (pos, c0, c1, c2) in enumerate(cams, start=1):
    img = np.zeros((IMG_H, IMG_W, 3), dtype=np.float64)
    zbuf = np.zeros((IMG_H, IMG_W), dtype=np.float64)      # 1/depth, 0 = empty
    for t in range(len(tri)):
        pa = np.array([A[t], B[t], C[t]])
        xi, yi, d = project_px(pa, c0, c1, c2, pos)
        if np.any(d < 0.15) or np.any(d > 9.0):
            continue
        x0, x1, x2 = xi; y0, y1, y2 = yi
        minx = max(0, int(min(x0, x1, x2))); maxx = min(IMG_W - 1, int(max(x0, x1, x2)) + 1)
        miny = max(0, int(min(y0, y1, y2))); maxy = min(IMG_H - 1, int(max(y0, y1, y2)) + 1)
        if minx > maxx or miny > maxy:
            continue
        if max(x0, x1, x2) < 0 or min(x0, x1, x2) > IMG_W or max(y0, y1, y2) < 0 or min(y0, y1, y2) > IMG_H:
            continue
        den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(den) < 1e-9:
            continue
        gx, gy = np.meshgrid(np.arange(minx, maxx + 1) + 0.5, np.arange(miny, maxy + 1) + 0.5)
        w0 = ((y1 - y2) * (gx - x2) + (x2 - x1) * (gy - y2)) / den
        w1 = ((y2 - y0) * (gx - x2) + (x0 - x2) * (gy - y2)) / den
        w2 = 1 - w0 - w1
        inside = (w0 >= -1e-4) & (w1 >= -1e-4) & (w2 >= -1e-4)
        if not inside.any():
            continue
        invz = w0 / d[0] + w1 / d[1] + w2 / d[2]
        zsub = zbuf[miny:maxy + 1, minx:maxx + 1]
        upd = inside & (invz > zsub)
        if not upd.any():
            continue
        # perspective-correct world point
        ww0 = w0 / d[0]; ww1 = w1 / d[1]; ww2 = w2 / d[2]
        wsum = ww0 + ww1 + ww2
        P = np.stack([
            (ww0 * A[t, 0] + ww1 * B[t, 0] + ww2 * C[t, 0]) / wsum,
            (ww0 * A[t, 1] + ww1 * B[t, 1] + ww2 * C[t, 1]) / wsum,
            (ww0 * A[t, 2] + ww1 * B[t, 2] + ww2 * C[t, 2]) / wsum,
        ], axis=-1)[inside]
        cols = np.zeros(gx.shape + (3,))
        cols[inside] = truth(P, mats[t])
        zsub[upd] = invz[upd]
        img[miny:maxy + 1, minx:maxx + 1][upd] = cols[upd]
    # 아주 어두운 픽셀(안 채워짐)은 그대로 0 — 카메라에 안 들어온 방향
    im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
    jp = os.path.join(OUT, 'frames', 'frame_%04d.jpg' % fi)
    im.save(jp, quality=72)
    # host runner 용 raw RGBA (JPEG 압축 손실이 들어간 실제 픽셀)
    arr = np.asarray(Image.open(jp).convert('RGBA'))
    arr.tofile(os.path.join(HOST, 'raw', 'f%04d.rgba' % fi))
    m = np.eye(4)
    m[:3, 0] = c0; m[:3, 1] = c1; m[:3, 2] = c2; m[:3, 3] = pos
    path['poses'].append({
        'i': fi, 't': float(fi * 1.0),
        'm': [float(v) for v in m.flatten(order='F')],        # 열 우선
        'intrinsics': [FX, 0, 0, 0, FY, 0, CX, CY, 1],         # 열 우선 3×3
        'imageWidth': RAW_W, 'imageHeight': RAW_H,
        'lens': 'wide', 'zoom': 1.0,
    })
    print('  frame %d/%d done' % (fi, len(cams)), flush=True)

# mesh.json (ARKit ARMeshAnchor 형식과 같은: anchors[].vertices/faces/transform) — 3 앵커로 나눠 멀티 앵커 병합 경로 확인
anchors = []
face_list = faces.reshape(-1, 3)
nfaces = len(face_list)
bounds = [0, nfaces // 3, (2 * nfaces) // 3, nfaces]
for s in range(3):
    sel = range(bounds[s], bounds[s + 1])
    local_idx = {}
    lv = []
    lf = []
    for t in sel:
        for k in range(3):
            g = int(face_list[t, k])
            if g not in local_idx:
                local_idx[g] = len(lv) // 3
                lv.extend(verts[g].tolist())
            lf.append(local_idx[g])
    tr = np.eye(4)
    anchors.append({'id': 'anchor-%d' % s, 'vertices': lv, 'faces': lf, 'transform': [float(x) for x in tr.flatten(order='F')]})
mesh_json = {'version': 1, 'unit': 'm', 'coordinateSpace': 'arkit_world', 'anchorCount': len(anchors), 'anchors': anchors}
with open(os.path.join(OUT, 'mesh.json'), 'w') as f:
    json.dump(mesh_json, f)
with open(os.path.join(OUT, 'path.json'), 'w') as f:
    json.dump(path, f)

# host runner 입력
verts.astype('<f4').tofile(os.path.join(HOST, 'verts.bin'))
faces.astype('<i4').tofile(os.path.join(HOST, 'faces.bin'))
with open(os.path.join(HOST, 'cams.txt'), 'w') as f:
    for fi, (pos, c0, c1, c2) in enumerate(cams, start=1):
        f.write('%d %.6f %.6f %.6f %.6f %.1f %.1f %d %d portrait 1.0\n' % (fi, FX, FY, CX, CY, RAW_W, RAW_H, IMG_W, IMG_H))
        f.write(' '.join('%.8f' % v for v in list(c0) + list(c1) + list(c2) + list(pos)) + '\n')
# 검증용: 면 재질
with open(os.path.join(HOST, 'mats.txt'), 'w') as f:
    for m in mats:
        f.write(m + '\n')
print('wrote', OUT, 'and', HOST)
