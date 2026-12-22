#!/usr/bin/env python3
"""YOLO inference benchmark: prints one JSON line.
usage: yolo_bench.py [-n runs] [-t threads] [--model file.onnx]"""
import sys, json, time, argparse, os
import numpy as np, cv2
from yolo_common import Detector, HERE, MODEL

ap = argparse.ArgumentParser()
ap.add_argument('-n', type=int, default=5)
ap.add_argument('-t', type=int, default=0)
ap.add_argument('--model', default=MODEL)
a = ap.parse_args()
d = Detector(a.model, a.t or None)
img = cv2.imread(os.path.join(HERE, 'test.jpg'))
x, meta = d.pre(img)
d.run(x)                                   # warm-up
ts = []
for _ in range(a.n):
    t = time.time(); out = d.run(x); ts.append((time.time() - t) * 1000)
ms = float(np.median(ts))
dets = d.post(out, meta, img.shape)
print(json.dumps({'model': d.model, 'size': d.size, 'ms': round(ms, 1), 'fps': round(1000 / ms, 2),
                  'threads': d.threads, 'accel': bool(d.accel), 'runs': a.n, 'min_ms': round(min(ts), 1),
                  'objects': sorted(n for n, _, _ in dets)}))
