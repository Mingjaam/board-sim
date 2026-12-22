#!/usr/bin/env python3
"""Pick-and-place with the PiPER arm and the overhead camera, learned from demonstrations.

  pick_place.py look            what the camera sees: blocks and the drop zone, in pixels and (once calibrated) on the desk
  pick_place.py calibrate       the arm carries its green dot around; the camera's projection is solved from where it appears
  pick_place.py expert [N]      N picks by the demonstrator: find the block with the calibrated camera, plan, move
  pick_place.py collect [N]     the same, saving each successful pick as a demonstration (picture + what the arm did)
  pick_place.py train           fit the network to the demonstrations
  pick_place.py run [N]         N picks by the network: it looks at the picture and says where to grip (no calibration used)
  pick_place.py auto            calibrate, collect and train as far as still needed, then keep running
Options: --can can1  --speed 0..100  --color red|blue|green|yellow  --dev /dev/videoN

Nobody puts the block back by hand: before each try the block is taken off the drop zone and put down
somewhere else in the camera's view. A second arm does that when one is on the board's other CAN bus
(it is calibrated against the same camera the first time); otherwise the same arm does it.
"""
import json, math, os, random, sys, threading, time
sys.path.insert(0, '/opt/boardlab/piper')
import numpy as np
import cv2
import vision
from policy import VisionPolicy
from piperlab import Arm, DEG, BASE_H, MARKER, DATA, fk, ik, plan_grasp, tool_pose

CAL, DEMO_DIR, DEMOS, MODEL = DATA + '/camera.npz', DATA + '/demos', DATA + '/demos.json', DATA + '/policy.npz'
LOG = '/var/log/boardlab-exp.log'
ZONE_TOP = 0.003                              # the pad's top face above the desk
REACH = dict(rmin=0.2, rmax=0.42, spread=0.6)   # where blocks are put for a try: inside the camera's view and the arm's reach
N_DEMOS = 40
HELP = {'b': None, 'at': 0.0}                 # the second arm, when there is one, and when it was last looked for


def cal_path(can):
    return CAL if can == 'can0' else '%s/camera-%s.npz' % (DATA, can)


def say(s):
    print(s); sys.stdout.flush()
    for path, text in (('/dev/tty1', s + '\r\n'), (LOG, s + '\n')):
        try:
            with open(path, 'a' if path == LOG else 'w') as f: f.write(text)
        except OSError:
            pass


class Show(object):
    """What the windows on the board's desktop show (guest/exp/expview.py reads /run/exp/view.json):
    the camera picture with what was found in it, the state of the arm and of the task, and where in this file the program is."""
    DIR = '/run/exp'

    def __init__(self):
        self.lock = threading.Lock()
        self.mode, self.step, self.last, self.ok = '-', '-', '-', None
        self.n = self.good = self.total = 0
        self.block = self.place = self.mark = self.zone_px = None
        self.took = None
        self.code = [os.path.realpath(__file__), 1, '']
        self.b = None

    @property
    def on(self):
        return os.path.isdir(self.DIR)             # the experiment script makes it once the desktop is up

    def start(self, b):
        self.b = b
        threading.Thread(target=self._live, daemon=True).start()

    def stage(self, text, **kw):
        """Called at each step of the work: remembers the line it was called from, so the source window can point at it."""
        self.step = text
        self.code = [self.code[0], sys._getframe(1).f_lineno, text]
        for k, v in kw.items():
            setattr(self, k, v)
        self.publish()

    def picture(self, img):
        if not self.on or img is None:
            return
        img = img.copy()
        if self.zone_px is not None:
            cv2.circle(img, (int(self.zone_px[0]), int(self.zone_px[1])), 34, (255, 200, 60), 2)
            cv2.putText(img, 'drop zone', (int(self.zone_px[0]) - 38, int(self.zone_px[1]) + 52), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 200, 60), 1, cv2.LINE_AA)
        if self.mark is not None:
            u, v = int(self.mark[0]), int(self.mark[1])
            cv2.circle(img, (u, v), 22, (60, 255, 120), 2)
            cv2.line(img, (u - 30, v), (u + 30, v), (60, 255, 120), 1); cv2.line(img, (u, v - 30), (u, v + 30), (60, 255, 120), 1)
            if self.block:
                cv2.putText(img, 'grip x %.3f y %.3f  %.0f deg' % (self.block[0], self.block[1], math.degrees(self.block[2]) % 90), (max(4, u - 90), max(14, v - 34)), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (60, 255, 120), 1, cv2.LINE_AA)
        cv2.rectangle(img, (0, 0), (img.shape[1], 22), (0, 0, 0), -1)
        cv2.putText(img, '%s   %s' % (self.b.cam.dev if self.b else '', time.strftime('%H:%M:%S')), (6, 16), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (230, 230, 230), 1, cv2.LINE_AA)
        try:
            with open(self.DIR + '/cam.tmp', 'wb') as f:
                f.write(b'P6 %d %d 255\n' % (img.shape[1], img.shape[0])); f.write(cv2.cvtColor(img, cv2.COLOR_BGR2RGB).tobytes())
            os.rename(self.DIR + '/cam.tmp', self.DIR + '/cam.ppm')
        except OSError:
            pass

    def publish(self):
        if not self.on:
            return
        tiles = [['하는 일', self.mode, ''], ['지금 단계', self.step, 'warn'], ['시도', str(self.n), ''],
                 ['성공률', '%d / %d  (%.0f%%)' % (self.good, self.total, 100.0 * self.good / self.total) if self.total else '-', 'ok' if self.total and self.good >= 0.9 * self.total else ''],
                 ['마지막 결과', self.last, '' if self.ok is None else 'ok' if self.ok else 'bad'],
                 ['블록 (x, y m · 각도)', '%.3f, %.3f · %.0f°' % (self.block[0], self.block[1], math.degrees(self.block[2]) % 90) if self.block else '-', ''],
                 ['놓는 자리 (x, y m)', '%.3f, %.3f' % tuple(self.place[:2]) if self.place is not None else '-', ''],
                 ['블록 되돌리기', '두 번째 팔 (%s)' % HELP['b'].arm.can if HELP['b'] else '같은 팔이 직접', 'on' if HELP['b'] else '']]
        series = {}
        if self.total:
            series['성공률 (%)'] = round(100.0 * self.good / self.total, 1)
        if self.took:
            series['한 번에 걸린 시간 (s)'] = round(self.took, 1)
        try:
            arm = self.b.arm
            q, g, st = arm.joints(), arm.gripper(), arm.status()
            tiles += [['팔 상태', str(st.arm_status).split('.')[-1].split('(')[0], 'bad' if 'EMERGENCY' in str(st.arm_status) else 'ok'],
                      ['그리퍼 벌림', '%.1f mm' % (g * 1000), 'on' if g < 0.045 else ''],
                      ['관절 J1 J2 J3 (°)', '%.0f  %.0f  %.0f' % tuple(math.degrees(v) for v in q[:3]), ''],
                      ['관절 J4 J5 J6 (°)', '%.0f  %.0f  %.0f' % tuple(math.degrees(v) for v in q[3:]), '']]
            series['J2 어깨 (°)'] = round(math.degrees(q[1]), 1); series['J3 팔꿈치 (°)'] = round(math.degrees(q[2]), 1)
            series['그리퍼 (mm)'] = round(g * 1000, 1)
        except Exception:
            pass
        d = dict(title='로봇팔 실험  ·  AgileX PiPER + 오버헤드 카메라',
                 sub='카메라 사진만 보고 신경망이 잡을 위치·각도와 놓을 위치를 정합니다. 왼쪽이 카메라 입력(초록: 잡을 곳, 하늘색: 놓는 자리)입니다.',
                 tiles=tiles, series=series, image=self.DIR + '/cam.ppm', code=self.code)
        with self.lock:
            try:
                with open(self.DIR + '/view.tmp', 'w') as f:
                    json.dump(d, f)
                os.rename(self.DIR + '/view.tmp', self.DIR + '/view.json')
            except OSError:
                pass

    def _live(self):
        """The camera picture as it is now, several times a second (when the program is not using the camera),
        and once a second the arm's state."""
        said = 0.0
        while True:
            time.sleep(0.11)
            try:
                self.picture(self.b.cam.peek())
                if time.time() - said >= 1.0:
                    said = time.time()
                    self.publish()
            except Exception:
                pass


SHOW = Show()


class Bench(object):
    """The arm, the camera, and what is known about how they relate."""
    def __init__(self, can, speed, color, dev, cam=None):
        self.arm = Arm(can); self.arm.speed = speed
        time.sleep(0.4)
        self.arm.enable()
        self.arm.grip(0.07, wait=1.0)                  # whatever an earlier run still held is let go
        self.cam = cam or vision.Camera(dev)           # a second arm looks through the first one's camera
        self.color = color
        self.cal = cal_path(can)
        self.P = vision.load_calibration(self.cal)
        if cam is None:
            SHOW.start(self)

    def ready(self):
        """Before each try: leave a quick stop, switch the motors back on if something turned them off."""
        arm = self.arm
        if 'EMERGENCY' in str(arm.status().arm_status):
            arm.sdk.MotionCtrl_1(0x02, 0, 0); time.sleep(0.3)
        try:
            if int(arm.status().teach_status) == 1:
                arm.teach(False); time.sleep(0.3)
        except (TypeError, ValueError):
            pass
        if not all(arm.sdk.GetArmEnableStatus()):
            arm.enable()

    # ---- seeing ---------------------------------------------------------------------
    def look(self):
        """Fold the arm out of the way and take a picture."""
        if not self.arm.observe():
            say('could not reach the observing pose (status %s)' % self.arm.status().arm_status)
        img = self.cam.frame()
        SHOW.picture(img)
        return img

    def locate(self, img):
        """The block to move and the drop zone, on the desk (arm frame, metres): (x, y, yaw, pixel), (zx, zy)."""
        blocks = vision.find_blocks(img, self.color)
        zone = vision.find_zone(img)
        z = vision.pixel_to_desk(self.P, zone[0], zone[1], ZONE_TOP - BASE_H) if zone else None
        for b in blocks:
            u, v = b['px']
            x, y = vision.pixel_to_desk(self.P, u, v, vision.BLOCK_TOP - BASE_H)
            if z and math.hypot(x - z[0], y - z[1]) < 0.035:
                continue                                    # already on the zone
            return (x, y, vision.yaw_to_desk(self.P, u, v, b['yaw'], vision.BLOCK_TOP - BASE_H), (u, v)), z
        return None, z

    def on_zone(self, img):
        """Is a block of the wanted colour lying on the drop zone? (None: cannot tell)"""
        zone = vision.find_zone(img)
        if self.P is None:
            return None
        blocks = vision.find_blocks(img, self.color)
        if zone is None:
            # The pad is hidden when a block covers its middle only partly; fall back on where it was last seen.
            z = getattr(self, 'zone_xy', None)
        else:
            z = self.zone_xy = vision.pixel_to_desk(self.P, zone[0], zone[1], ZONE_TOP - BASE_H)
        if z is None:
            return None
        for b in blocks:
            x, y = vision.pixel_to_desk(self.P, b['px'][0], b['px'][1], vision.BLOCK_TOP + ZONE_TOP - BASE_H)
            if math.hypot(x - z[0], y - z[1]) < 0.03:
                return True
        return False

    # ---- moving ---------------------------------------------------------------------
    def pick_place(self, x, y, yaw, place, back=None):
        """Pick the block lying at (x, y, yaw) and put it down at `place`. Returns (problem or None, what was actually done).
        `back`: the other way round, from the drop zone's pad to the desk, the block's sides ending up at that angle."""
        arm, done = self.arm, {}
        if back is None:
            plan = plan_grasp(x, y, yaw)
        else:
            plan = plan_grasp(x, y, yaw, z=ZONE_TOP + 0.016 - BASE_H, tilts=(0.0, 0.17, -0.17, 0.35, -0.35))
        if plan is None:
            return 'out of reach', done
        q0, q1, tilt = plan
        if back is None:
            put = plan_grasp(place[0], place[1], math.atan2(place[1], place[0]) + math.pi / 2, seed=q0, z=ZONE_TOP + 0.018 - BASE_H, tilts=(tilt, 0.0, 0.17, 0.35, 0.52))
        else:
            put = plan_grasp(place[0], place[1], back, seed=q0)      # far spots are reached with the gripper leaning outward
        if put is None:
            return 'drop zone out of reach' if back is None else 'the new spot is out of reach', done
        p0, p1, _ = put
        SHOW.stage('블록 위로 이동')
        arm.grip(0.07, wait=1.0)
        if not arm.move_j(q0):
            return 'could not reach the block (status %s)' % arm.status().arm_status, done
        SHOW.stage('블록까지 내려가기')
        if not arm.move_j(q1, speed=25):
            return 'could not reach the block (status %s)' % arm.status().arm_status, done
        p, axis = tool_pose(arm.joints())
        done['grasp'], done['yaw'] = [float(p[0]), float(p[1])], float(axis)
        SHOW.stage('그리퍼 닫기 (잡기)')
        g = arm.grip(0.0)
        SHOW.stage('들어 올리기')
        arm.move_j(q0, speed=30)
        g = arm.gripper()
        if g < 0.015:
            arm.grip(0.07, wait=0.8)
            return 'the fingers closed on nothing', done
        SHOW.stage('놓는 자리 위로 이동')
        if not arm.move_j(p0):
            return 'could not reach the drop zone (status %s)' % arm.status().arm_status, done
        SHOW.stage('놓는 자리로 내려가기')
        if not arm.move_j(p1, speed=25):
            return 'could not reach the drop zone (status %s)' % arm.status().arm_status, done
        p, _ = tool_pose(arm.joints())
        done['place'] = [float(p[0]), float(p[1])]
        SHOW.stage('그리퍼 열기 (놓기)')
        arm.grip(0.07, wait=1.2)
        SHOW.stage('물러나기')
        arm.move_j(p0, speed=40)
        return None, done


# ---- calibration ----------------------------------------------------------------------
def calibrate(b):
    """Hold the green dot up at places all over the work area and solve the camera's projection from where it shows."""
    arm = b.arm
    pitch = 25 / DEG
    X, uv = [], []
    SHOW.stage('초록 점을 여러 위치로', mode='카메라 보정', mark=None)
    arm.grip(0.0, wait=0.8)
    for z in (0.09, 0.17, 0.25):
        for r in (0.24, 0.33, 0.42):
            for a in (-0.42, 0.0, 0.42):
                # Gripper pointing outward and a little down, the dot's side up.
                ca, sa, cp, sp = math.cos(a), math.sin(a), math.cos(pitch), math.sin(pitch)
                zt, xt = np.array([cp * ca, cp * sa, -sp]), np.array([-sp * ca, -sp * sa, -cp])
                T = np.eye(4); T[:3, 0], T[:3, 1], T[:3, 2], T[:3, 3] = xt, np.cross(zt, xt), zt, [r * ca, r * sa, z]
                q = ik(T, [0, 1.2, -1.0, 0, 0.3, 0])
                if q is None or not arm.move_j(q, timeout=12):
                    continue
                img = b.cam.frame(0.9)
                m = vision.find_marker(img)
                SHOW.mark = m; SHOW.picture(img)
                if m is None:
                    continue
                F = fk(arm.joints())                       # where the arm says it is, not where it was told to go
                X.append(F[:3, 3] + F[:3, :3].dot(MARKER)); uv.append(m)
                say('  dot %2d at x %.3f y %.3f z %.3f m  ->  pixel (%.1f, %.1f)' % (len(X), X[-1][0], X[-1][1], X[-1][2], m[0], m[1]))
    if len(X) < 8:
        say('calibration failed: the dot was seen only %d times (is the camera over the work area in front of the arm?)' % len(X))
        return False
    P = vision.fit_projection(X, uv)
    err = [math.hypot(*(np.array(vision.project(P, x)) - np.array(u))) for x, u in zip(X, uv)]
    # A point that fits badly was a bad detection (the dot half hidden): leave those out and solve again.
    keep = [i for i, e in enumerate(err) if e < max(3.0, 2.5 * np.median(err))]
    if 8 <= len(keep) < len(X):
        P = vision.fit_projection([X[i] for i in keep], [uv[i] for i in keep])
        err = [math.hypot(*(np.array(vision.project(P, X[i])) - np.array(uv[i]))) for i in keep]
    vision.save_calibration(b.cal, P, np.array(err))
    b.P = P
    say('camera calibrated from %d points: reprojection error mean %.2f px, worst %.2f px' % (len(err), np.mean(err), np.max(err)))
    arm.observe()
    return True


# ---- demonstrations ---------------------------------------------------------------------
def load_demos():
    try:
        with open(DEMOS) as f:
            return json.load(f)
    except (OSError, ValueError):
        return []


def load_policy():
    """The trained network, or None when there is none (or only one saved by an older version of this program)."""
    try:
        return VisionPolicy.load(MODEL)
    except Exception:
        return None


def helper(b):
    """The arm on the board's other CAN bus, if one is there and answers: it is the one that takes the block back."""
    other = 'can1' if b.arm.can == 'can0' else 'can0'
    if HELP['b'] is None and time.time() - HELP['at'] > 60 and os.path.isdir('/sys/class/net/' + other):
        HELP['at'] = time.time()
        try:
            HELP['b'] = Bench(other, b.arm.speed, b.color, None, cam=b.cam)
            say('second arm on %s: it takes the block back off the drop zone' % other)
        except Exception as e:
            say('second arm on %s is not usable (%s): this arm puts the block back itself' % (other, e))
    return HELP['b']


def scatter(b):
    """Take the block off the drop zone and put it down somewhere else in the camera's view, at a spot the first arm
    can pick it from. Returns True (moved), False (tried, did not work) or None (no block on the zone: nothing to do)."""
    if b.P is None:
        return None                                        # without the camera's calibration nobody knows where the zone is
    h = helper(b)
    w = h or b                                             # the arm that does it
    try:
        if h is not None:
            b.arm.observe()                                # out of the other arm's way and out of the picture
            h.ready()
            if h.P is None:
                say('calibrating the camera for the second arm (%s)' % h.arm.can)
                if not calibrate(h):
                    HELP['b'] = None; w = b
        img = w.look()
        hz, hb = ZONE_TOP - BASE_H, vision.BLOCK_TOP - BASE_H
        zone = vision.find_zone(img)
        if zone is not None:
            b.zone_px = zone
        zone = zone or getattr(b, 'zone_px', None)         # a block lying half on the pad can hide it: where it was last seen
        if zone is None:
            return None
        zx, zy = vision.pixel_to_desk(w.P, zone[0], zone[1], hz)
        on, others = None, []
        for c in vision.HUES:
            for blk in vision.find_blocks(img, c):
                u, v = blk['px']
                x, y = vision.pixel_to_desk(w.P, u, v, hb + ZONE_TOP)
                if on is None and c == b.color and math.hypot(x - zx, y - zy) < 0.035:
                    on = (x, y, vision.yaw_to_desk(w.P, u, v, blk['yaw'], hb + ZONE_TOP))
                else:
                    others.append(vision.pixel_to_desk(w.P, u, v, hb))
        if on is None:
            return None
        SHOW.stage('블록을 놓는 자리에서 꺼내 다른 곳에 놓기', mode='블록 되돌리기 (%s)' % ('두 번째 팔' if w is not b else '같은 팔'), mark=None)
        plan = spot = None
        for _ in range(300):
            # A spot the first arm is used to (its own reach, as in the demonstrations), seen through the camera
            # and read back in the frame of the arm that carries the block there.
            r, a = random.uniform(REACH['rmin'], REACH['rmax']), random.uniform(-REACH['spread'], REACH['spread'])
            u, v = vision.project(b.P, [r * math.cos(a), r * math.sin(a), hb])
            if not (45 < u < img.shape[1] - 45 and 45 < v < img.shape[0] - 45):
                continue
            x, y = vision.pixel_to_desk(w.P, u, v, hb)
            if math.hypot(x - zx, y - zy) < 0.11 or any(math.hypot(x - ox, y - oy) < 0.07 for ox, oy in others):
                continue
            yaw = random.uniform(0, math.pi / 2)
            if plan_grasp(x, y, yaw) is None:
                continue
            spot = (x, y, yaw)
            break
        if spot is None:
            say('no free spot found to put the block back on')
            return False
        problem, _ = w.pick_place(on[0], on[1], on[2], spot[:2], back=spot[2])
        w.arm.observe()
        if problem:
            say('putting the block back failed: %s' % problem)
            return False
        say('block taken off the zone by %s and put at (%.3f, %.3f), turned %.0f deg' % (w.arm.can, spot[0], spot[1], math.degrees(spot[2])))
        return True
    except Exception as e:
        say('putting the block back failed: %s' % e)
        if w is not b:
            HELP['b'] = None                               # the second arm is gone (power, lead): looked for again in a minute
        return False


def one_try(b, n, label, use_policy=None, record=None):
    """Have the block put somewhere new, move it to the zone, check with the camera. Returns True / False / None (nothing to do)."""
    t0 = time.time()
    mode = '신경망 실행' if use_policy is not None else '시연 수집 (%d개째)' % n if record is not None else '시연 방식으로 실행'
    SHOW.stage('준비 (모터 확인)', n=n, mode=mode)
    b.ready()
    scatter(b)
    SHOW.stage('팔을 접고 사진 찍기', mode=mode, mark=None)
    img = b.look()
    SHOW.zone_px = vision.find_zone(img) if SHOW.on else None
    if b.P is not None and b.on_zone(img):
        say('%s %d  the block is still on the drop zone' % (label, n))
        return None
    if use_policy is not None:
        SHOW.stage('신경망 계산 (사진 → 잡을 곳)')
        g = use_policy.predict(img)
        x, y, yaw, place, px = g['x'], g['y'], g['yaw'], g['place'], g['px']
    else:
        t, zone = b.locate(img)
        if t is None or zone is None:
            say('%s %d  no %s block or no drop zone in the picture' % (label, n, b.color))
            return None
        (x, y, yaw, px), place = t, zone
    SHOW.block, SHOW.place, SHOW.mark = (x, y, yaw), place, px
    SHOW.picture(img)
    problem, done = b.pick_place(x, y, yaw, place)
    ok = False
    if problem is None:
        SHOW.stage('카메라로 결과 확인', mark=None)
        ok = b.on_zone(b.look())
        if ok is None:
            ok = True                                      # no calibration to check with: trust the gripper
    say('%s %d  %s block at (%.3f, %.3f) turned %3.0f deg -> zone  %s' % (label, n, b.color, x, y, math.degrees(yaw) % 90, 'OK' if ok else 'FAILED' + (': ' + problem if problem else ': not on the zone')))
    SHOW.stage('끝', ok=bool(ok), took=time.time() - t0, last='성공' if ok else '실패: ' + (problem or '놓는 자리에 없음'))
    if ok and record is not None and 'place' in done:
        os.makedirs(DEMO_DIR, exist_ok=True)
        name = '%04d.jpg' % len(record)
        cv2.imwrite(os.path.join(DEMO_DIR, name), img, [cv2.IMWRITE_JPEG_QUALITY, 92])
        record.append({'img': name, 'px': [float(px[0]), float(px[1])], 'grasp': done['grasp'], 'yaw': done['yaw'], 'place': done['place']})
        with open(DEMOS + '.tmp', 'w') as f:
            json.dump(record, f)
        os.rename(DEMOS + '.tmp', DEMOS)
    return ok


def collect(b, want):
    demos = load_demos()
    tries = 0
    while len(demos) < want and tries < want * 3:
        tries += 1
        one_try(b, len(demos) + 1, 'demo', record=demos)
    say('%d demonstrations recorded (%d tries)' % (len(demos), tries))
    return len(demos) >= want


def train():
    demos = load_demos()
    if len(demos) < 10:
        say('not enough demonstrations (%d): run collect first' % len(demos)); return False
    imgs = [cv2.imread(os.path.join(DEMO_DIR, d['img'])) for d in demos]
    G, Y = np.array([d['grasp'] for d in demos]), np.array([d['yaw'] for d in demos])
    PL, PX = np.array([d['place'] for d in demos]), np.array([d['px'] for d in demos])
    hold = max(3, len(demos) // 7)                          # kept aside to see how well it does on pictures it was not trained on
    tr = len(demos) - hold
    say('training on %d demonstrations (%d kept aside for checking) ...' % (tr, hold))
    SHOW.stage('신경망 학습 (약 6분)', mode='학습: 시연 %d개' % tr)
    t0 = time.time()
    p = VisionPolicy()
    p.train(imgs[:tr], G[:tr], Y[:tr], PL[:tr], PX[:tr], steps=1500, log=say)
    ep, ey = [], []
    for i in range(tr, len(demos)):
        r = p.predict(imgs[i])
        ep.append(math.hypot(r['x'] - G[i, 0], r['y'] - G[i, 1]))
        ey.append(abs((r['yaw'] - Y[i] + math.pi / 4) % (math.pi / 2) - math.pi / 4))
    say('pictures kept aside: grip point off by %.1f mm on average (worst %.1f mm), block angle by %.1f deg (worst %.1f)  [%d s]'
        % (np.mean(ep) * 1000, np.max(ep) * 1000, np.degrees(np.mean(ey)), np.degrees(np.max(ey)), time.time() - t0))
    say('colour filter learned (red, green, blue weights): %s' % ' '.join('%.1f' % v for v in p.w))
    p.save(MODEL)
    return True


def main():
    a = sys.argv[1:]
    can, speed, color, dev = 'can0', 60, 'red', None
    for flag in ('--can', '--speed', '--color', '--dev'):
        if flag in a:
            i = a.index(flag); v = a[i + 1]; del a[i:i + 2]
            if flag == '--can': can = v
            elif flag == '--speed': speed = int(v)
            elif flag == '--color': color = v
            else: dev = v
    if not a or a[0] in ('-h', '--help', 'help'):
        print(__doc__); return 0
    cmd, n = a[0], int(a[1]) if len(a) > 1 else None
    if cmd == 'train':
        return 0 if train() else 1
    b = Bench(can, speed, color, dev)
    need_cal = lambda: b.P is not None or calibrate(b)
    if cmd == 'look':
        img = b.look()
        cv2.imwrite('/tmp/piper-look.jpg', img)
        for c in ('red', 'blue', 'green', 'yellow'):
            for blk in vision.find_blocks(img, c):
                u, v = blk['px']
                where = ''
                if b.P is not None:
                    x, y = vision.pixel_to_desk(b.P, u, v, vision.BLOCK_TOP - BASE_H)
                    where = '  ->  x %.3f  y %.3f m, turned %.0f deg' % (x, y, math.degrees(vision.yaw_to_desk(b.P, u, v, blk['yaw'], vision.BLOCK_TOP - BASE_H)) % 90)
                print('%-6s block at pixel (%.1f, %.1f), side %.0f px%s' % (c, u, v, blk['side'], where))
        z = vision.find_zone(img)
        if z:
            print('drop zone at pixel (%.1f, %.1f)%s' % (z[0], z[1], '  ->  x %.3f  y %.3f m' % vision.pixel_to_desk(b.P, z[0], z[1], ZONE_TOP - BASE_H) if b.P is not None else ''))
        if b.P is None:
            print('camera not calibrated yet: run "piper-pick calibrate" to get positions on the desk')
        print('picture saved as /tmp/piper-look.jpg')
        return 0
    if cmd == 'calibrate':
        return 0 if calibrate(b) else 1
    if cmd == 'expert':
        if not need_cal(): return 1
        good = sum(1 for i in range(n or 1) if one_try(b, i + 1, 'demonstrator try'))
        say('demonstrator: %d of %d' % (good, n or 1)); return 0
    if cmd == 'collect':
        if not need_cal(): return 1
        return 0 if collect(b, n or N_DEMOS) else 1
    if cmd == 'run':
        p = load_policy()
        if p is None:
            say('no trained network yet: run collect and train first'); return 1
        good = sum(1 for i in range(n or 1) if one_try(b, i + 1, 'network try', use_policy=p))
        say('network: %d of %d' % (good, n or 1)); return 0
    if cmd == 'auto':
        say('PiPER on %s, camera %s: calibrate -> %d demonstrations -> train -> run' % (can, b.cam.dev, N_DEMOS))
        if not need_cal(): return 1
        p = load_policy()
        if p is None:
            if not collect(b, N_DEMOS) or not train(): return 1
            p = load_policy()
        good = total = streak = 0
        while True:
            # Runs for as long as the board is on. When the network keeps failing, something on the bench has changed
            # (camera or arm moved, drop zone moved): check the camera again, keep working with the demonstrator,
            # and if that does not cure it, learn again from new demonstrations.
            r = one_try(b, total + 1, 'network try', use_policy=p)
            if r is None:
                time.sleep(5); continue
            total += 1; good += 1 if r else 0
            SHOW.good, SHOW.total = good, total
            streak = 0 if r else streak + 1
            say('          success %d/%d (%.0f%%)' % (good, total, 100.0 * good / total))
            if streak == 3:
                say('three failures in a row: calibrating the camera again')
                calibrate(b)
            if streak >= 3:
                one_try(b, total, 'demonstrator try')
            if streak >= 6:
                say('still failing: recording new demonstrations and training again')
                for f in [MODEL, DEMOS] + [os.path.join(DEMO_DIR, x) for x in (os.listdir(DEMO_DIR) if os.path.isdir(DEMO_DIR) else [])]:
                    try: os.unlink(f)
                    except OSError: pass
                if collect(b, N_DEMOS) and train():
                    p = load_policy() or p
                streak = 0
    print(__doc__); return 2


sys.exit(main())
