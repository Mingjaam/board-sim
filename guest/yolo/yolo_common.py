"""YOLOv8 (ONNX) detection helpers shared by yolo_cam.py and yolo_bench.py.
Only numpy, OpenCV and onnxruntime are needed (not even onnxruntime while the lab's accelerator is on); NMS is done in numpy so old
OpenCV builds (3.2 on Ubuntu 18.04) work too."""
import json, os, time
import numpy as np
import cv2
try:
    import onnxruntime as ort
except ImportError:          # it comes from PyPI: a board set up without internet does not have it
    ort = None

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = os.path.join(HERE, 'yolov8n-320.onnx')
NAMES = (
    'person,bicycle,car,motorcycle,airplane,bus,train,truck,'
    'boat,traffic light,fire hydrant,stop sign,parking meter,bench,bird,cat,'
    'dog,horse,sheep,cow,elephant,bear,zebra,giraffe,'
    'backpack,umbrella,handbag,tie,suitcase,frisbee,skis,snowboard,'
    'sports ball,kite,baseball bat,baseball glove,skateboard,surfboard,tennis racket,bottle,'
    'wine glass,cup,fork,knife,spoon,bowl,banana,apple,'
    'sandwich,orange,broccoli,carrot,hot dog,pizza,donut,cake,'
    'chair,couch,potted plant,bed,dining table,toilet,tv,laptop,'
    'mouse,remote,keyboard,cell phone,microwave,oven,toaster,sink,'
    'refrigerator,book,clock,vase,scissors,teddy bear,hair drier,toothbrush,'
).rstrip(',').split(',')
assert len(NAMES) == 80, len(NAMES)


def color(i):
    h = (i * 47) % 180
    c = cv2.cvtColor(np.uint8([[[h, 200, 255]]]), cv2.COLOR_HSV2BGR)[0][0]
    return int(c[0]), int(c[1]), int(c[2])


ACCEL_FILE = '/run/boardlab/accel'


def accel_info():
    """The lab's inference accelerator (stands in for the board's GPU / BPU), if it is switched on."""
    if os.environ.get('BOARDLAB_NO_ACCEL'):
        return None
    try:
        with open(ACCEL_FILE) as f:
            return json.load(f)
    except Exception:
        return None


class Detector:
    def __init__(self, model=MODEL, threads=None):
        self.accel = None
        self.threads = threads or os.cpu_count() or 1
        self.model = os.path.basename(model)
        self.sess, self.size = None, 320
        if ort is None:
            return
        so = ort.SessionOptions()
        so.intra_op_num_threads = self.threads
        so.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        self.sess = ort.InferenceSession(model, so, providers=['CPUExecutionProvider'])
        inp = self.sess.get_inputs()[0]
        self.inp = inp.name
        self.size = int(inp.shape[2])

    def pre(self, img):
        s = self.size
        h, w = img.shape[:2]
        r = min(s / h, s / w)
        nw, nh = int(round(w * r)), int(round(h * r))
        px, py = (s - nw) // 2, (s - nh) // 2
        canvas = np.full((s, s, 3), 114, np.uint8)
        canvas[py:py + nh, px:px + nw] = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_LINEAR)
        x = canvas[:, :, ::-1].transpose(2, 0, 1)[None].astype(np.float32) / 255.0
        return np.ascontiguousarray(x), (r, px, py)

    def run(self, x):
        a = accel_info()
        if a:
            try:
                out = self._remote(a, x)
                self.accel = a.get('name', 'accelerator')
                return out
            except Exception:
                pass                                  # accelerator not reachable: fall back to the CPU
        self.accel = None
        if self.sess is None:
            raise RuntimeError('onnxruntime is missing: switch the accelerator on, or connect the internet and pip3 install onnxruntime')
        return self.sess.run(None, {self.inp: x})[0]

    def _remote(self, a, x):
        """Send the input (as bytes) to the accelerator and get the network output back."""
        try:
            from urllib.request import Request, urlopen
        except ImportError:
            raise RuntimeError('no urllib')
        body = (x * 255.0 + 0.5).astype(np.uint8).tobytes()
        r = urlopen(Request(a['url'] + '/infer', data=body, headers={'Content-Type': 'application/octet-stream'}), timeout=10)
        shape = [int(v) for v in r.headers['X-Shape'].split(',')]
        return np.frombuffer(r.read(), np.float32).reshape(shape)

    def post(self, out, meta, shape, conf=0.35, iou=0.5):
        r, px, py = meta
        p = out[0].T                                  # (N, 4+80)
        sc = p[:, 4:]
        cls = sc.argmax(1)
        s = sc[np.arange(len(cls)), cls]
        k = s >= conf
        p, cls, s = p[k, :4], cls[k], s[k]
        if not len(s):
            return []
        b = np.empty_like(p)
        b[:, 0] = (p[:, 0] - p[:, 2] / 2 - px) / r
        b[:, 1] = (p[:, 1] - p[:, 3] / 2 - py) / r
        b[:, 2] = (p[:, 0] + p[:, 2] / 2 - px) / r
        b[:, 3] = (p[:, 1] + p[:, 3] / 2 - py) / r
        h, w = shape[:2]
        b[:, [0, 2]] = b[:, [0, 2]].clip(0, w - 1)
        b[:, [1, 3]] = b[:, [1, 3]].clip(0, h - 1)
        keep = []
        order = s.argsort()[::-1]
        area = (b[:, 2] - b[:, 0]) * (b[:, 3] - b[:, 1])
        off = cls * 10000.0                           # class-wise NMS
        bb = b + off[:, None]
        while len(order):
            i = order[0]
            keep.append(i)
            o = order[1:]
            iw = np.minimum(bb[i, 2], bb[o, 2]) - np.maximum(bb[i, 0], bb[o, 0])
            ih = np.minimum(bb[i, 3], bb[o, 3]) - np.maximum(bb[i, 1], bb[o, 1])
            inter = iw.clip(0) * ih.clip(0)
            order = o[inter / (area[i] + area[o] - inter + 1e-9) <= iou]
        return [(NAMES[cls[i]], float(s[i]), [int(v) for v in b[i]]) for i in keep]

    def detect(self, img, conf=0.35):
        x, meta = self.pre(img)
        t = time.time()
        out = self.run(x)
        ms = (time.time() - t) * 1000
        return self.post(out, meta, img.shape, conf), ms


def draw(img, dets):
    for name, s, (x1, y1, x2, y2) in dets:
        c = color(NAMES.index(name))
        cv2.rectangle(img, (x1, y1), (x2, y2), c, 2)
        label = '%s %.0f%%' % (name, s * 100)
        (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 1)
        y = max(y1, th + 6)
        cv2.rectangle(img, (x1, y - th - 6), (x1 + tw + 6, y), c, -1)
        cv2.putText(img, label, (x1 + 3, y - 4), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 0), 1, cv2.LINE_AA)
    return img
