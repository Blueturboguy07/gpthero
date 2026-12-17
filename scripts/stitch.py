#!/usr/bin/env python3
"""Stitch viewport screenshots into one full-page image.
usage: stitch.py <out.png> <width> <page_height> <seg.png:scrollY> ...
Needs Pillow."""
import sys
from PIL import Image

out, width, height = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
canvas = Image.new("RGB", (width, height), "white")
for spec in sys.argv[4:]:
    path, y = spec.rsplit(":", 1)
    im = Image.open(path).convert("RGB")
    if im.width != width:
        im = im.resize((width, round(im.height * width / im.width)))
    canvas.paste(im, (0, int(y)))
canvas.save(out, optimize=True)
