"""The learned part: a small network that looks at the camera picture and says where to grip.

    picture --> colour filter (learned) --> where the filter responds (soft arg-max: one point)
            --> the patch around that point: exact centre and how the square is turned
            --> small fully connected network (with a straight linear path beside it)
            --> grip point (x, y) and block angle in the arm's frame, and where to put the block down

It is trained on demonstrations only: the picture taken before each successful
pick, the pixel the demonstrator found the block at (this teaches the colour
filter where to look), the place and angle at which the gripper actually
closed, and where it let go (these teach the rest). It never sees the camera
calibration; it learns the picture-to-desk mapping itself.
Plain NumPy (plus OpenCV to shrink and crop pictures), so it trains on the board.
"""
import math
import numpy as np
import cv2

SW, SH = 160, 120           # the colour filter runs on a picture shrunk to this
PATCH = 64                  # side of the full-resolution patch looked at closely, pixels


def _small(img):
    """BGR picture -> shrunk RGB in 0..1, flattened to (SH*SW, 3)."""
    s = cv2.resize(img, (SW, SH), interpolation=cv2.INTER_AREA)[:, :, ::-1]
    return (s.reshape(-1, 3) / 255.0).astype(np.float32)


_U, _V = np.meshgrid(np.linspace(-1, 1, SW), np.linspace(-1, 1, SH))
_U, _V = _U.reshape(-1).astype(np.float32), _V.reshape(-1).astype(np.float32)


class VisionPolicy(object):
    def __init__(self, hidden=32, seed=0):
        r = np.random.RandomState(seed)
        self.w = r.randn(3).astype(np.float32) * 0.5                 # the colour filter
        sizes = [4, hidden, hidden, 6]
        self.W = [r.randn(a, b).astype(np.float32) * math.sqrt(1.0 / a) for a, b in zip(sizes[:-1], sizes[1:])]
        self.B = [np.zeros(b, np.float32) for b in sizes[1:]]
        self.W[-1] *= 0.05
        self.decay = 1e-3                    # pull on the hidden layers' weights toward zero
        # A straight (linear) path beside the hidden layers: most of the picture-to-desk mapping is close to linear,
        # and the hidden layers only have to add what is left (perspective, the block's height).
        self.A = np.zeros((4, 6), np.float32); self.c = np.zeros(6, np.float32)
        self.mean = np.zeros(6, np.float32); self.std = np.ones(6, np.float32)

    # ---- looking -------------------------------------------------------------------
    def _where(self, small):
        """Soft arg-max of the colour filter's response: (N, 2) in -1..1, and the weights it came from."""
        s = small.dot(self.w)                                        # (N, HW)
        s = s - s.max(axis=1, keepdims=True)
        p = np.exp(s); p /= p.sum(axis=1, keepdims=True)
        return np.stack([p.dot(_U), p.dot(_V)], axis=1), p

    def _close(self, img, kp):
        """The patch around the point found: centre of what the filter picks out there, and the angle signature of its outline."""
        h, w = img.shape[:2]
        cx = int(round((kp[0] + 1) / 2 * (w - 1))); cy = int(round((kp[1] + 1) / 2 * (h - 1)))
        x0 = min(max(cx - PATCH // 2, 0), w - PATCH); y0 = min(max(cy - PATCH // 2, 0), h - PATCH)
        patch = img[y0:y0 + PATCH, x0:x0 + PATCH, ::-1].astype(np.float32) / 255.0
        s = patch.dot(self.w)
        top, mid = s.max(), np.median(s)
        m = (s >= top - 0.3 * (top - mid)) & (top - mid > 1e-3)
        n = m.sum()
        if n < 12:
            return np.array([kp[0], kp[1], 0, 0], np.float32)
        ys, xs = np.nonzero(m)
        mx, my = xs.mean(), ys.mean()
        dx, dy = xs - mx, ys - my
        r2 = dx * dx + dy * dy
        r4 = (r2 * r2).sum() + 1e-9
        # Fourth-order angular moment: for a square it is a fixed number times (cos 4a, sin 4a), a = how the square is turned.
        c4 = ((dx ** 4) - 6 * dx * dx * dy * dy + (dy ** 4)).sum() / r4
        s4 = (4 * dx * dy * (dx * dx - dy * dy)).sum() / r4
        return np.array([(x0 + mx) / (w - 1) * 2 - 1, (y0 + my) / (h - 1) * 2 - 1, c4 * 2, s4 * 2], np.float32)

    def _mlp(self, x):
        acts = [x]
        for i, (W, B) in enumerate(zip(self.W, self.B)):
            x = x.dot(W) + B
            if i < len(self.W) - 1:
                x = np.tanh(x)
            acts.append(x)
        acts[-1] = acts[-1] + acts[0].dot(self.A) + self.c
        return acts

    def predict(self, img):
        """What to do for this picture: grip point, block angle (radians, arm frame), put-down point, and the pixel it looked at."""
        kp, _ = self._where(_small(img)[None])
        f = self._close(img, kp[0])
        y = self._mlp(f[None])[-1][0] * self.std + self.mean
        h, w = img.shape[:2]
        return {'x': float(y[0]), 'y': float(y[1]), 'yaw': math.atan2(y[3], y[2]) / 4, 'place': (float(y[4]), float(y[5])),
                'px': ((f[0] + 1) / 2 * (w - 1), (f[1] + 1) / 2 * (h - 1))}

    # ---- learning ------------------------------------------------------------------
    def train(self, imgs, grasp, yaw, place, px, steps=1500, log=None):
        """imgs: pictures (BGR); grasp, place: (N, 2) metres; yaw: (N,) radians; px: (N, 2) pixel the demonstrator found the block at."""
        N = len(imgs)
        h, w = imgs[0].shape[:2]
        small = np.stack([_small(i) for i in imgs])                  # (N, HW, 3)
        Y = np.concatenate([grasp, np.cos(4 * yaw)[:, None], np.sin(4 * yaw)[:, None], place], axis=1).astype(np.float32)
        self.mean, self.std = Y.mean(0), Y.std(0) + 1e-3
        self.mean[2:4] = 0; self.std[2:4] = 1
        Yn = (Y - self.mean) / self.std
        K = np.stack([px[:, 0] / (w - 1) * 2 - 1, px[:, 1] / (h - 1) * 2 - 1], axis=1).astype(np.float32)
        params = [self.w] + self.W + self.B + [self.A, self.c]
        m = [np.zeros_like(p) for p in params]; v = [np.zeros_like(p) for p in params]
        fine = None
        for t in range(1, steps + 1):
            kp, p = self._where(small)
            if fine is None or t % 25 == 1:
                fine = np.stack([self._close(imgs[i], kp[i]) for i in range(N)])
            acts = self._mlp(fine)
            err = acts[-1] - Yn
            loss, aim = float((err ** 2).mean()), float(((kp - K) ** 2).mean())
            # Backward through the fully connected layers.
            g = 2 * err / err.size
            gA, gc = acts[0].T.dot(g), g.sum(0)
            gW, gB = [None] * len(self.W), [None] * len(self.B)
            for i in range(len(self.W) - 1, -1, -1):
                gW[i] = acts[i].T.dot(g); gB[i] = g.sum(0)
                g = g.dot(self.W[i].T)
                if i > 0:
                    g = g * (1 - acts[i] ** 2)
            # The colour filter learns where to look: its soft arg-max is pulled toward the pixel the demonstrator found the block at.
            gk = 2 * (kp - K) / K.size
            ds = p * ((_U[None] - kp[:, :1]) * gk[:, :1] + (_V[None] - kp[:, 1:]) * gk[:, 1:])     # (N, HW)
            gw = np.einsum('nj,njc->c', ds, small)
            lr = 3e-3 * (0.5 * (1 + math.cos(math.pi * t / steps)) * 0.95 + 0.05)
            for i, (prm, grad) in enumerate(zip(params, [gw] + [a + self.decay * b for a, b in zip(gW, self.W)] + gB + [gA, gc])):
                m[i] = 0.9 * m[i] + 0.1 * grad; v[i] = 0.999 * v[i] + 0.001 * grad * grad
                step = (m[i] / (1 - 0.9 ** t)) / (np.sqrt(v[i] / (1 - 0.999 ** t)) + 1e-8)
                prm -= lr * (60 if i == 0 else 20 if i >= len(params) - 2 else 1) * step      # the filter has to grow sharp, the linear path steep: bigger steps there
            if log and (t % 100 == 0 or t == 1):
                log('step %4d  loss %.5f  aim error %.4f' % (t, loss, math.sqrt(aim)))
        return loss

    def save(self, path):
        np.savez(path, w=self.w, mean=self.mean, std=self.std, A=self.A, c=self.c, n=len(self.W), **{'W%d' % i: a for i, a in enumerate(self.W)}, **{'B%d' % i: a for i, a in enumerate(self.B)})

    @classmethod
    def load(cls, path):
        d = np.load(path)
        p = cls()
        p.w, p.mean, p.std, p.A, p.c = d['w'], d['mean'], d['std'], d['A'], d['c']
        p.W = [d['W%d' % i] for i in range(int(d['n']))]; p.B = [d['B%d' % i] for i in range(int(d['n']))]
        return p
