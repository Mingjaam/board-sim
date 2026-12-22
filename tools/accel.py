"""Inference accelerator for the lab's boards.

The boards' GPU (Jetson) and BPU (RDK) cannot be emulated, so a board whose
"accel" setting is on sends the prepared input tensor here and this process
runs the network on the host: on its NVIDIA GPU when onnxruntime can use it,
otherwise on the host CPU. Boards reach it as http://10.0.2.2:<port>.

  POST /infer   body: uint8 image, 1x3xSxS (RGB, letterboxed), S = sqrt(len/3)
                reply: float32 network output, shape in the X-Shape header
  GET  /info    {"device": "...", "model": "..."}

usage: python tools/accel.py <port>
"""
import json, os, sys, threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from socketserver import ThreadingMixIn
import numpy as np
import onnxruntime as ort

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODEL = os.path.join(ROOT, 'guest', 'yolo', 'yolov8n-320.onnx')
try:
    ort.preload_dlls()          # CUDA / cuDNN shipped as pip packages (onnxruntime-gpu >= 1.21)
except Exception:
    pass
sess, device = None, 'CPU'
if 'CUDAExecutionProvider' in ort.get_available_providers():
    try:
        s = ort.InferenceSession(MODEL, providers=['CUDAExecutionProvider', 'CPUExecutionProvider'])
        if s.get_providers()[0] == 'CUDAExecutionProvider':
            sess, device = s, 'GPU'
    except Exception as e:
        print('GPU not usable:', e, file=sys.stderr)
if sess is None:
    sess = ort.InferenceSession(MODEL, providers=['CPUExecutionProvider'])
if device == 'GPU':
    try:
        import subprocess
        device = 'GPU ' + subprocess.check_output(['nvidia-smi', '--query-gpu=name', '--format=csv,noheader'], timeout=5).decode().splitlines()[0].strip()
    except Exception:
        pass
INPUT = sess.get_inputs()[0].name
LOCK = threading.Lock()
sess.run(None, {INPUT: np.zeros((1, 3, 320, 320), np.float32)})      # warm up


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, *a):
        pass

    def _send(self, code, body, headers=()):
        self.send_response(code)
        for k, v in headers:
            self.send_header(k, v)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self._send(200, json.dumps({'device': device, 'model': os.path.basename(MODEL)}).encode(), [('Content-Type', 'application/json')])

    def do_POST(self):
        n = int(self.headers.get('Content-Length', 0))
        raw = self.rfile.read(n)
        side = int(round((n / 3) ** 0.5))
        if n == 0 or side * side * 3 != n:
            return self._send(400, b'bad input size')
        x = np.frombuffer(raw, np.uint8).reshape(1, 3, side, side).astype(np.float32) / 255.0
        with LOCK:
            out = sess.run(None, {INPUT: x})[0]
        self._send(200, out.astype(np.float32).tobytes(), [('Content-Type', 'application/octet-stream'), ('X-Shape', ','.join(map(str, out.shape)))])


class Server(ThreadingMixIn, HTTPServer):
    daemon_threads = True


srv = Server(('127.0.0.1', int(sys.argv[1])), Handler)
print('listening on %s (%s)' % (sys.argv[1], device), flush=True)
srv.serve_forever()
