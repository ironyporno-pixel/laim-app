# 사용: python3 ppm_to_png.py <ppm> <png> [max_width]
import sys
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src)
if len(sys.argv) > 3:
    w = int(sys.argv[3])
    if im.width > w:
        im = im.resize((w, round(im.height * w / im.width)))
im.save(dst)
print(dst, im.size)
