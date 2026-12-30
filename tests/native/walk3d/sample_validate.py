#!/usr/bin/env python3
"""Build 29 host sample 검증: 아틀라스 JPEG 인코드 → Swift zipUSDZ → USDZ 구조/64바이트 정렬 확인,
USD 의 st 로 텍스처를 읽어 '진짜 무늬(ground truth)' 와 비교(MAE), 그리고 가상 시점 렌더 프리뷰 생성."""
import os, re, struct, zipfile, subprocess, json, math
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')
HOST = os.path.join(HERE, 'host')
S = 4096

# ---------- 1) atlas raw → texture.jpg (iOS 0.86 품질과 같은 값) + 미리보기 PNG ----------
raw = np.fromfile(os.path.join(OUT, 'atlas.rgba'), dtype=np.uint8).reshape(S, S, 4)
atlas_im = Image.fromarray(raw[:, :, :3], 'RGB')
atlas_im.save(os.path.join(OUT, 'texture.jpg'), quality=86)
atlas_im.resize((1024, 1024), Image.LANCZOS).save(os.path.join(OUT, 'atlas_preview.png'))
print('texture.jpg', os.path.getsize(os.path.join(OUT, 'texture.jpg')) // 1024, 'KB')

# ---------- 2) Swift zipUSDZ ----------
r = subprocess.run([os.path.join(HERE, 'sampleRun'), 'zip', OUT], capture_output=True, text=True)
print(r.stdout.strip(), r.stderr.strip())

# ---------- 3) USDZ 구조 확인 ----------
uz = os.path.join(OUT, 'lidar3d.usdz')
zf = zipfile.ZipFile(uz)
print('USDZ bytes', os.path.getsize(uz), 'entries', zf.namelist(), 'testzip', zf.testzip())
align_ok = True
for info in zf.infolist():
    with open(uz, 'rb') as f:
        f.seek(info.header_offset)
        hdr = f.read(30)
        nlen, elen = struct.unpack('<HH', hdr[26:30])
    data_off = info.header_offset + 30 + nlen + elen
    ok = (data_off % 64 == 0) and info.compress_type == zipfile.ZIP_STORED
    align_ok &= ok
    print(f'  {info.filename}: stored={info.compress_type == zipfile.ZIP_STORED}, data_offset={data_off}, %64={data_off % 64}, size={info.file_size}')
print('USDZ 64-byte alignment & stored:', 'OK' if align_ok else 'FAIL')

# ---------- 4) scene.usda 파싱 ----------
scene = zf.read('scene.usda').decode('utf-8')
def arr(name):
    m = re.search(re.escape(name) + r'\s*=\s*\[(.*?)\]', scene, re.S)
    return m.group(1)
pts = np.array([[float(x) for x in t.split(',')] for t in re.findall(r'\(([^()]+)\)', arr('point3f[] points'))], dtype=np.float64)
idx = np.array([int(v) for v in arr('int[] faceVertexIndices').replace('\n', ' ').split(',') if v.strip()], dtype=np.int64)
st = np.array([[float(x) for x in t.split(',')] for t in re.findall(r'\(([^()]+)\)', arr('texCoord2f[] primvars:st'))], dtype=np.float64)
counts = [int(v) for v in arr('int[] faceVertexCounts').split(',') if v.strip()]
print('usda: points', pts.shape, 'indices', idx.shape, 'st', st.shape, 'faces', len(counts), 'all 3:', all(c == 3 for c in counts))
assert len(idx) == len(st) == 3 * len(counts)

# ---------- 5) 진짜 무늬(ground truth) 와 비교 ----------
sys_path = os.path.join(HERE)
import importlib.util
spec = importlib.util.spec_from_file_location('genmod', os.path.join(HERE, 'gen_lib.py'))

def truth(P, mat):
    """gen.py 와 같은 무늬 — 여기 독립 구현 (ground truth)"""
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    N = len(x)
    if mat.startswith('tile'):
        tx = np.floor(x / 0.4); tz = np.floor(z / 0.4)
        fx = x / 0.4 - tx; fz = z / 0.4 - tz
        base = np.where(((tx + tz) % 2) == 0, 205.0, 150.0)
        col = np.stack([base, base * 0.95, base * 0.85], axis=1)
        grout = (fx < 0.04) | (fz < 0.04)
        col[grout] = np.array([70, 65, 60])
        if mat == 'tile1': col[:, 0] *= 0.9
        return np.clip(col, 0, 255)
    if mat.startswith('wall'):
        col = np.tile(np.array([238.0, 231.0, 215.0]), (N, 1))
        panel = (y - np.floor(y / 2.8) * 2.8) < 0.9 if mat.endswith('1') else y < 0.9
        col[panel] = np.array([150, 112, 82])
        s = mat[4]; lvl = mat[-1]
        if s == 'S':
            u = x; m = (u > 1.1) & (u < 2.3) & (y > 1.1) & (y < 1.9)
            col[m] = np.array([205, 62, 48]); col[m & ((np.floor(u / 0.12) % 2) == 0)] = np.array([120, 25, 20])
        elif s == 'N':
            u = x; m = (u > 2.0) & (u < 3.2) & (y > 1.0) & (y < 1.8); col[m] = np.array([40, 110, 190])
        elif s == 'W':
            u = z; col[(u > 0.9) & (u < 2.1) & ((np.floor(y / 0.18) % 2) == 0)] = np.array([60, 150, 90])
        else:
            u = z; col[(u > 0.6) & (u < 1.8) & (y > 1.2) & (y < 1.7)] = np.array([230, 180, 40])
        if lvl == '0':
            stripe = (np.floor((x if s in 'SN' else z) / 0.25) % 2) == 0
            col[stripe & ~panel] *= 0.96
        return np.clip(col, 0, 255)
    if mat.startswith('ceil'):
        return np.tile(np.array([246.0, 246.0, 242.0]), (N, 1))
    col = np.tile(np.array([172.0, 112.0, 62.0]), (N, 1))
    step = (x - 3.2) / 0.8 * 8.0
    col[(step - np.floor(step)) < 0.12] = np.array([95, 55, 28])
    col[np.abs(z - 0.45) < 0.03] = np.array([60, 60, 65])
    return np.clip(col, 0, 255)

mats = [l.strip() for l in open(os.path.join(HOST, 'mats.txt'))]
FR = [l.split()[1] for l in open(os.path.join(OUT, 'frames.txt'))]
tex = np.asarray(Image.open(os.path.join(OUT, 'texture.jpg')).convert('RGB')).astype(np.float64)
TH, TW = tex.shape[:2]

rng = np.random.default_rng(3)
nf = len(counts)
errs_textured = []
errs_filled = []
sat_faces = 0
for f in range(nf):
    i0, i1, i2 = idx[f * 3], idx[f * 3 + 1], idx[f * 3 + 2]
    a, b, c = pts[i0], pts[i1], pts[i2]
    uva, uvb, uvc = st[f * 3], st[f * 3 + 1], st[f * 3 + 2]
    # 표본 9개
    ts = rng.dirichlet([1, 1, 1], size=9)
    P = ts[:, 0:1] * a + ts[:, 1:2] * b + ts[:, 2:3] * c
    uv = ts[:, 0:1] * uva + ts[:, 1:2] * uvb + ts[:, 2:3] * uvc
    px = np.clip((uv[:, 0] * TW).astype(int), 0, TW - 1)
    py = np.clip(((1 - uv[:, 1]) * TH).astype(int), 0, TH - 1)
    got = tex[py, px]
    exp = truth(P, mats[f])
    e = np.abs(got - exp).mean(axis=1)
    # 텍스처 면 / 이웃 색 채움 면 구분은 베이커가 고른 프레임(frames.txt: -1 = 못 봄 → 채움)으로 한다
    if FR[f] != '-1':
        errs_textured.append(e.mean())
    else:
        errs_filled.append(e.mean())

et = np.array(errs_textured); ef = np.array(errs_filled)
print('faces textured:', len(et), ' filled:', len(ef))
print('textured face MAE (0..255): mean=%.2f median=%.2f p90=%.2f p99=%.2f max=%.2f' % (et.mean(), np.median(et), np.percentile(et, 90), np.percentile(et, 99), et.max()))
if len(ef):
    print('filled face MAE: mean=%.2f (주변 색 번짐이라 원래 무늬와는 다름)' % ef.mean())

# ---------- 6) 가상 시점 렌더 (USDZ 의 점·UV·텍스처로 실제로 그려 본다) ----------
def render_view(eye, target, W=520, H=390, fov_deg=68.0, use_truth=False):
    eye = np.array(eye, dtype=np.float64); target = np.array(target, dtype=np.float64)
    f = target - eye; f /= np.linalg.norm(f)
    r = np.cross(f, [0, 1, 0]); r /= np.linalg.norm(r)
    u = np.cross(r, f)
    fl = (W / 2) / math.tan(math.radians(fov_deg) / 2)
    img = np.full((H, W, 3), 24.0)
    zb = np.zeros((H, W))
    for fi in range(nf):
        vi = idx[fi * 3:fi * 3 + 3]
        Pw = pts[vi]
        rel = Pw - eye
        zc = rel @ f
        if np.any(zc < 0.08): continue
        xc = rel @ r; yc = rel @ u
        sx = W / 2 + fl * xc / zc
        sy = H / 2 - fl * yc / zc
        x0, x1, x2 = sx; y0, y1, y2 = sy
        minx = max(0, int(min(sx))); maxx = min(W - 1, int(max(sx)) + 1)
        miny = max(0, int(min(sy))); maxy = min(H - 1, int(max(sy)) + 1)
        if minx > maxx or miny > maxy: continue
        den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(den) < 1e-9: continue
        gx, gy = np.meshgrid(np.arange(minx, maxx + 1) + 0.5, np.arange(miny, maxy + 1) + 0.5)
        w0 = ((y1 - y2) * (gx - x2) + (x2 - x1) * (gy - y2)) / den
        w1 = ((y2 - y0) * (gx - x2) + (x0 - x2) * (gy - y2)) / den
        w2 = 1 - w0 - w1
        inside = (w0 >= -1e-4) & (w1 >= -1e-4) & (w2 >= -1e-4)
        if not inside.any(): continue
        invz = w0 / zc[0] + w1 / zc[1] + w2 / zc[2]
        sub = zb[miny:maxy + 1, minx:maxx + 1]
        upd = inside & (invz > sub)
        if not upd.any(): continue
        if use_truth:
            ww = np.stack([w0 / zc[0], w1 / zc[1], w2 / zc[2]], axis=-1)
            ws = ww.sum(axis=-1, keepdims=True)
            P = (ww[..., 0:1] * Pw[0] + ww[..., 1:2] * Pw[1] + ww[..., 2:3] * Pw[2]) / ws
            cols = np.zeros(gx.shape + (3,))
            cols[upd] = truth(P[upd], mats[fi])
        else:
            uvA = st[fi * 3:fi * 3 + 3]
            uu = w0[..., None] * uvA[0, 0] + w1[..., None] * uvA[1, 0] + w2[..., None] * uvA[2, 0]
            vv = w0[..., None] * uvA[0, 1] + w1[..., None] * uvA[1, 1] + w2[..., None] * uvA[2, 1]
            px = np.clip((uu[..., 0] * TW).astype(int), 0, TW - 1)
            py = np.clip(((1 - vv[..., 0]) * TH).astype(int), 0, TH - 1)
            cols = tex[py, px]
            # 아주 약한 면별 음영(보기 좋게)
            n = np.cross(Pw[1] - Pw[0], Pw[2] - Pw[0]); nl = np.linalg.norm(n)
            if nl > 1e-12:
                n = n / nl
                L = np.array([0.35, 0.8, 0.35]); L /= np.linalg.norm(L)
                shade = 0.72 + 0.28 * abs(float(n @ L))
                cols = cols * shade
        sub[upd] = invz[upd]
        img[miny:maxy + 1, minx:maxx + 1][upd] = cols[upd]
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))

views = {
    'view_floor0_room.png': ((0.6, 1.5, 2.7), (2.9, 1.1, 0.5)),
    'view_floor0_stairs.png': ((0.7, 1.3, 1.5), (4.0, 1.6, 0.45)),
    'view_floor1_room.png': ((3.4, 4.3, 2.7), (0.6, 3.6, 0.6)),
    'view_outside_cut.png': ((2.0, 6.6, 6.2), (2.0, 2.6, 1.0)),
}
for name, (eye, tgt) in views.items():
    a = render_view(eye, tgt, use_truth=False)
    b = render_view(eye, tgt, use_truth=True)
    sheet = Image.new('RGB', (a.width * 2, a.height))
    sheet.paste(a, (0, 0)); sheet.paste(b, (a.width, 0))
    sheet.save(os.path.join(OUT, name))

# 요약
summary = {
    'usdz_bytes': os.path.getsize(uz),
    'zip_entries': zf.namelist(),
    'zip_stored_and_aligned': bool(align_ok),
    'scene_usda_bytes': len(scene.encode('utf-8')),
    'triangles': nf,
    'textured_faces': int(len(et)),
    'filled_faces': int(len(ef)),
    'textured_mae_mean': float(et.mean()),
    'textured_mae_median': float(np.median(et)),
    'textured_mae_p90': float(np.percentile(et, 90)),
    'textured_mae_max': float(et.max()),
    'atlas_texture_bytes': os.path.getsize(os.path.join(OUT, 'texture.jpg')),
}
json.dump(summary, open(os.path.join(OUT, 'validate.json'), 'w'), indent=1)
print(json.dumps(summary, indent=1))
