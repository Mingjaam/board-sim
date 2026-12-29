#!/usr/bin/env python3
"""YOLO Detect: live webcam object detection window.
  yolo_cam.py               first working /dev/video*
  yolo_cam.py --image f.jpg detect on a still picture instead of a camera
  yolo_cam.py --save out.jpg  also write every annotated frame there (for checks)
Keys: q / Esc quit, +/- confidence threshold."""
import sys, os, glob, time, threading, argparse, collections
import numpy as np, cv2
from yolo_common import Detector, draw

ap = argparse.ArgumentParser()
ap.add_argument('--image')
ap.add_argument('--save')
ap.add_argument('--dev')
a = ap.parse_args()

WIN = 'YOLO Detect'
state = {'frame': None, 'fid': 0, 'dets': [], 'ms': 0.0, 'det_fid': -1, 'cam': None, 'quit': False,
         'conf': 0.35, 'msg': 'loading model...', 'n': 0}
lock = threading.Lock()
_said = [None]


def note(msg):
    """One line to stdout (the experiment log) when the camera's state changes, not on every retry."""
    if msg != _said[0]:
        _said[0] = msg
        print(msg, flush=True)


def open_cam():
    devs = [a.dev] if a.dev else sorted(glob.glob('/dev/video*'), key=lambda p: int(''.join(filter(str.isdigit, p)) or 0))
    for d in devs:
        # V4L2 by name: given a path alone, OpenCV first tries it as a GStreamer pipeline and logs an error each time
        cap = cv2.VideoCapture(d, cv2.CAP_V4L2) if cv2.__version__ >= '3.4' else cv2.VideoCapture(int(''.join(filter(str.isdigit, d)) or 0))
        if not cap.isOpened():
            continue
        cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*'MJPG'))
        cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640); cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
        try: cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        except Exception: pass
        ok, f = cap.read()
        if ok and f is not None:
            return d, cap
        cap.release()
    return None, None


def capture():
    """Always keep only the newest frame so detection never works on stale ones."""
    if a.image:
        img = cv2.imread(a.image)
        with lock:
            state.update(frame=img, fid=1, cam=os.path.basename(a.image))
        return
    cap = None
    fails = 0
    while not state['quit']:
        if cap is None:
            dev, cap = open_cam()
            if cap is None:
                note('no picture from any camera yet, waiting (the lab sends one while a web page shows the lab)')
                with lock: state.update(cam=None, frame=None)
                time.sleep(2); continue
            note('camera %s open' % dev)
            with lock: state['cam'] = dev
            fails = 0
        ok, f = cap.read()
        if not ok or f is None:
            fails += 1
            if fails > 20:
                cap.release(); cap = None
            time.sleep(0.1); continue
        fails = 0
        with lock:
            state['frame'] = f; state['fid'] += 1


def infer():
    det = Detector()
    state['msg'] = ''
    state['model'] = '%s %dpx x%d threads' % (det.model.replace('.onnx', ''), det.size, det.threads)
    while not state['quit']:
        with lock:
            f, fid = state['frame'], state['fid']
        if f is None or (fid == state['det_fid'] and a.image and state['n']):
            time.sleep(0.1); continue
        try:
            dets, ms = det.detect(f, state['conf'])
        except RuntimeError as e:
            state['msg'] = str(e); time.sleep(2); continue
        state['msg'] = ''
        # which engine ran the network: the lab's accelerator (GPU / BPU stand-in) or this board's CPU
        state['model'] = '%s %dpx | %s' % (det.model.replace('.onnx', ''), det.size, det.accel or 'CPU x%d' % det.threads)
        with lock:
            state.update(dets=dets, ms=ms, det_fid=fid, n=state['n'] + 1)


threading.Thread(target=capture, daemon=True).start()
threading.Thread(target=infer, daemon=True).start()
cv2.namedWindow(WIN, cv2.WINDOW_AUTOSIZE)
cv2.moveWindow(WIN, 330, 30)
shown = False
while True:
    with lock:
        f = None if state['frame'] is None else state['frame'].copy()
        dets, ms, cam, n = list(state['dets']), state['ms'], state['cam'], state['n']
    if f is None:
        f = np.full((480, 640, 3), 40, np.uint8)
        busy = bool(glob.glob('/dev/video*'))
        cv2.putText(f, 'Camera is busy or sends no picture (turn camview off).' if busy else 'No camera. Plug a USB/CSI camera into the board.', (30, 230), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (220, 220, 220), 1, cv2.LINE_AA)
        cv2.putText(f, 'Keep the lab page open in your browser for the picture.', (30, 262), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (160, 160, 160), 1, cv2.LINE_AA)
        dets = []
    if f.shape[1] != 640:
        s = 640.0 / f.shape[1]
        f = cv2.resize(f, (640, int(f.shape[0] * s)))
        dets = [(nm, sc, [int(v * s) for v in b]) for nm, sc, b in dets]
    draw(f, dets)
    bar = np.full((54, f.shape[1], 3), 24, np.uint8)
    l1 = state['msg'] or ('%s | %.0f ms/frame = %.2f FPS | conf %.2f' % (state.get('model', ''), ms, 1000 / ms if ms else 0, state['conf']))
    cnt = collections.Counter(nm for nm, _, _ in dets)
    l2 = ('%s | #%d | ' % (cam or '-', n)) + (', '.join('%d %s' % (c, nm) for nm, c in cnt.most_common(6)) or 'no objects')
    cv2.putText(bar, l1, (8, 20), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (120, 230, 120), 1, cv2.LINE_AA)
    cv2.putText(bar, l2, (8, 43), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (230, 230, 230), 1, cv2.LINE_AA)
    out = np.vstack([bar, f])
    cv2.imshow(WIN, out)
    if a.save and n:
        cv2.imwrite(a.save + '.tmp.jpg', out); os.replace(a.save + '.tmp.jpg', a.save)
    k = cv2.waitKey(100) & 0xFF
    if k in (27, ord('q')):
        break
    if k in (ord('+'), ord('=')): state['conf'] = min(0.9, state['conf'] + 0.05)
    if k == ord('-'): state['conf'] = max(0.05, state['conf'] - 0.05)
    try:
        if shown and hasattr(cv2, 'WND_PROP_VISIBLE') and cv2.getWindowProperty(WIN, cv2.WND_PROP_VISIBLE) == 0:
            break
    except Exception:
        break
    shown = True
state['quit'] = True
cv2.destroyAllWindows()
os._exit(0)
