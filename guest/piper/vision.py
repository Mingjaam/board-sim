"""The camera over the work area: finding blocks in its picture, and calibrating it against the arm.

Nothing here knows where the camera is. The calibration finds that out the way
it is done on a real bench: the arm carries a green dot around, the camera sees
where the dot lands in the picture, and from those pairs the camera's
projection (which point in front of the arm lands on which pixel) is solved.
After that a pixel can be turned back into a place on the desk.
"""
import glob, math, os, threading, time
import numpy as np
import cv2

# Hue ranges in OpenCV units (0..179) of the block colours.
HUES = {'red': [(0, 9), (170, 179)], 'yellow': [(17, 30)], 'green': [(50, 80)], 'blue': [(98, 128)]}
# How strong the colour must be at least (0..255): the wooden desk is a pale yellow, a yellow block a strong one.
SAT = {'red': 140, 'yellow': 175, 'green': 120, 'blue': 140}
BLOCK_TOP = 0.030           # height of a lying block's top face above the desk (m)


class Camera(object):
    def __init__(self, dev=None, w=640, h=480):
        devs = [dev] if dev else sorted(glob.glob('/dev/video*'), key=lambda p: int(''.join(c for c in p if c.isdigit()) or 0))
        self.cap = None
        for d in devs:
            cap = cv2.VideoCapture(d, cv2.CAP_V4L2)
            cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*'MJPG'))
            cap.set(cv2.CAP_PROP_FRAME_WIDTH, w); cap.set(cv2.CAP_PROP_FRAME_HEIGHT, h)
            try: cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
            except Exception: pass
            ok = False
            for _ in range(20):
                ok, _f = cap.read()
                if ok: break
                time.sleep(0.2)
            if ok:
                self.cap, self.dev = cap, d
                self.lock = threading.Lock()
                break
            cap.release()
        if self.cap is None:
            raise RuntimeError('no camera: plug the overhead camera\'s USB lead into this board')

    def frame(self, settle=0.7):
        """A picture taken now (BGR). Waits a moment and throws away what was buffered, so nothing in it is still moving."""
        t0 = time.time()
        img = None
        with self.lock:
            while time.time() - t0 < settle or img is None:
                ok, f = self.cap.read()
                if ok:
                    img = f
                if time.time() - t0 > settle + 5:
                    break
        if img is None:
            raise RuntimeError('the camera delivers no pictures')
        return img

    def peek(self):
        """The picture of this moment for a live view, or None when the camera is busy taking one for the program."""
        if not self.lock.acquire(False):
            return None
        try:
            ok, f = self.cap.read()
            return f if ok else None
        finally:
            self.lock.release()

    def close(self):
        self.cap.release()


def _contours(mask):
    return cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[-2]


def find_blocks(img, color='red'):
    """Blocks of one colour: [{'px': (u, v), 'yaw': angle of a side in the picture (radians), 'side': side length in pixels}], biggest first.

    A block shows its top face and, away from the middle of the picture, one or two side faces.
    The sides are in shadow, so only the brightest part of each blob is taken as the top.
    """
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    mask = np.zeros(hsv.shape[:2], np.uint8)
    for lo, hi in HUES[color]:
        mask |= cv2.inRange(hsv, (lo, SAT[color], 50), (hi, 255, 255))
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    out = []
    for c in _contours(mask):
        if cv2.contourArea(c) < 120:
            continue
        x, y, w, h = cv2.boundingRect(c)
        blob = np.zeros((h, w), np.uint8)
        cv2.drawContours(blob, [c], -1, 255, -1, offset=(-x, -y))
        v = hsv[y:y + h, x:x + w, 2]
        bright = np.percentile(v[blob > 0], 92)
        top = ((blob > 0) & (v >= 0.87 * bright)).astype(np.uint8) * 255
        top = cv2.morphologyEx(top, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        cs = _contours(top)
        if not cs:
            continue
        t = max(cs, key=cv2.contourArea)
        if cv2.contourArea(t) < 80:
            continue
        (cx, cy), (rw, rh), ang = cv2.minAreaRect(t)
        if min(rw, rh) < 0.6 * max(rw, rh):
            continue                                    # not a square: something else of that colour
        out.append({'px': (cx + x, cy + y), 'yaw': math.radians(ang), 'side': (rw + rh) / 2, 'area': cv2.contourArea(t)})
    out.sort(key=lambda b: -b['area'])
    return out


def find_zone(img):
    """The drop zone: an off-white square pad. Returns its centre pixel or None."""
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    mask = cv2.inRange(hsv, (0, 0, 200), (179, 45, 255))
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
    best = None
    for c in _contours(mask):
        a = cv2.contourArea(c)
        if a < 1500:
            continue
        (cx, cy), (rw, rh), _ = cv2.minAreaRect(c)
        if min(rw, rh) < 0.75 * max(rw, rh) or a < 0.8 * rw * rh:
            continue
        if best is None or a > best[0]:
            best = (a, (cx, cy))
    return best[1] if best else None


def find_marker(img):
    """Centre pixel of the green calibration dot on the gripper, or None when it is not in view."""
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    mask = cv2.inRange(hsv, (58, 180, 190), (80, 255, 255))
    cs = [c for c in _contours(mask) if cv2.contourArea(c) > 25]
    if not cs:
        return None
    m = cv2.moments(max(cs, key=cv2.contourArea))
    return (m['m10'] / m['m00'], m['m01'] / m['m00'])


# ---- camera model -----------------------------------------------------------------------
def fit_projection(X, uv):
    """Projection matrix P (3x4) with [u, v, 1] ~ P [x, y, z, 1], from points X (N x 3, arm frame) seen at pixels uv (N x 2)."""
    X, uv = np.asarray(X, float), np.asarray(uv, float)
    mx, sx = X.mean(0), X.std()
    mu, su = uv.mean(0), uv.std()
    Tx = np.array([[1 / sx, 0, 0, -mx[0] / sx], [0, 1 / sx, 0, -mx[1] / sx], [0, 0, 1 / sx, -mx[2] / sx], [0, 0, 0, 1]])
    Tu = np.array([[1 / su, 0, -mu[0] / su], [0, 1 / su, -mu[1] / su], [0, 0, 1]])
    Xn = (X - mx) / sx
    un = (uv - mu) / su
    A = []
    for (x, y, z), (u, v) in zip(Xn, un):
        A.append([x, y, z, 1, 0, 0, 0, 0, -u * x, -u * y, -u * z, -u])
        A.append([0, 0, 0, 0, x, y, z, 1, -v * x, -v * y, -v * z, -v])
    P = np.linalg.svd(np.array(A))[2][-1].reshape(3, 4)
    P = np.linalg.inv(Tu).dot(P).dot(Tx)
    return P / np.linalg.norm(P[2, :3])


def project(P, X):
    h = P.dot(np.append(np.asarray(X, float), 1.0))
    return h[0] / h[2], h[1] / h[2]


def pixel_to_desk(P, u, v, z):
    """Where the ray through pixel (u, v) meets the plane at height z above the arm's base frame: (x, y)."""
    A = np.array([[P[0, 0] - u * P[2, 0], P[0, 1] - u * P[2, 1]], [P[1, 0] - v * P[2, 0], P[1, 1] - v * P[2, 1]]])
    b = -np.array([(P[0, 2] - u * P[2, 2]) * z + P[0, 3] - u * P[2, 3], (P[1, 2] - v * P[2, 2]) * z + P[1, 3] - v * P[2, 3]])
    x, y = np.linalg.solve(A, b)
    return float(x), float(y)


def yaw_to_desk(P, u, v, yaw, z):
    """Direction of a line seen at angle `yaw` in the picture, as an angle on the desk (arm frame)."""
    a = pixel_to_desk(P, u, v, z)
    b = pixel_to_desk(P, u + 20 * math.cos(yaw), v + 20 * math.sin(yaw), z)
    return math.atan2(b[1] - a[1], b[0] - a[0])


def save_calibration(path, P, err):
    np.savez(path, P=P, err=err)


def load_calibration(path):
    if not os.path.exists(path):
        return None
    return np.load(path)['P']
