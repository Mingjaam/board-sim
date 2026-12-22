"""Helpers on top of AgileX's piper_sdk, shared by the programs in this folder.

Everything that moves the arm goes through the SDK (C_PiperInterface_V2) and
therefore over CAN, exactly as with the real arm. The SDK itself only has
forward kinematics, so the inverse (which joint angles put the gripper
somewhere) and the choice of a grasp are done here, on the board.

The one lab-specific call is `shuffle()`: it asks the bench to put the blocks
somewhere else, as a person would between tries.
"""
import json, math, os, subprocess, time
import numpy as np

DEG = 180.0 / math.pi
TOOL = 0.135            # flange -> point between the finger pads (m)
TIP = 0.012             # the fingertips reach this far past that point
BASE_H = 0.012          # the arm's base frame sits this far above the desk top (its mounting plate)
MARKER = np.array([-0.0256, 0.0, 0.032])    # centre of the green calibration dot, in the flange frame (on the gripper's -x side)
LAB_DIR = '/run/boardlab/piper'
DATA = '/var/lib/boardlab/piper'

# Modified DH parameters of the arm (the SDK's piper_fk.py, with the 2 degree offset) and its joint limits.
_A = [0, 0, 0.28503, -0.02198, 0, 0]
_ALPHA = [0, -math.pi / 2, 0, math.pi / 2, -math.pi / 2, math.pi / 2]
_THETA = [0, -172.22 / DEG, -102.78 / DEG, 0, 0, 0]
_D = [0.123, 0, 0, 0.25075, 0, 0.091]
LIMITS = np.array([[-2.6179, 2.6179], [0, 3.14], [-2.967, 0], [-1.745, 1.745], [-1.22, 1.22], [-2.09439, 2.09439]])
# Folded back over its own base: nothing of the arm is over the work area, so the camera sees all of it.
OBSERVE = [0.0, 0.06, -1.57, 0.0, 1.2, 0.0]


# ---- kinematics ------------------------------------------------------------------
def fk(q):
    """Flange pose (4x4, base frame, metres) for joint angles q (radians)."""
    T = np.eye(4)
    for i in range(6):
        ca, sa = math.cos(_ALPHA[i]), math.sin(_ALPHA[i])
        th = q[i] + _THETA[i]
        ct, st = math.cos(th), math.sin(th)
        T = T.dot(np.array([[ct, -st, 0, _A[i]], [st * ca, ct * ca, -sa, -sa * _D[i]], [st * sa, ct * sa, ca, ca * _D[i]], [0, 0, 0, 1.0]]))
    return T


def rpy_of(R):
    """Roll, pitch, yaw in degrees with R = Rz(yaw) Ry(pitch) Rx(roll): what the arm calls RX, RY, RZ."""
    if R[2, 0] < -1 + 1e-6:
        return [math.atan2(R[0, 1], R[1, 1]) * DEG, 90.0, 0.0]
    if R[2, 0] > 1 - 1e-6:
        return [-math.atan2(R[0, 1], R[1, 1]) * DEG, -90.0, 0.0]
    p = math.atan2(-R[2, 0], math.hypot(R[0, 0], R[1, 0]))
    return [math.atan2(R[2, 1], R[2, 2]) * DEG, p * DEG, math.atan2(R[1, 0], R[0, 0]) * DEG]


def rot_of(rx, ry, rz):
    """The inverse of rpy_of (degrees in)."""
    cr, sr, cp, sp, cy, sy = math.cos(rx / DEG), math.sin(rx / DEG), math.cos(ry / DEG), math.sin(ry / DEG), math.cos(rz / DEG), math.sin(rz / DEG)
    return np.array([[cy * cp, cy * sp * sr - sy * cr, cy * sp * cr + sy * sr], [sy * cp, sy * sp * sr + cy * cr, sy * sp * cr - cy * sr], [-sp, cp * sr, cp * cr]])


def _rot_err(Ra, Rb):
    """Rotation that takes Ra to Rb, as a rotation vector."""
    E = Rb.dot(Ra.T)
    c = min(1.0, max(-1.0, (np.trace(E) - 1) / 2))
    ang = math.acos(c)
    if ang < 1e-9:
        return np.zeros(3)
    if math.pi - ang < 1e-3:
        ax = np.sqrt(np.maximum(0, (np.diag(E) + 1) / 2))
        if E[0, 1] + E[1, 0] < 0: ax[1] = -ax[1]
        if E[0, 2] + E[2, 0] < 0: ax[2] = -ax[2]
        return ax * ang
    return np.array([E[2, 1] - E[1, 2], E[0, 2] - E[2, 0], E[1, 0] - E[0, 1]]) * ang / (2 * math.sin(ang))


def ik(T, seed, iters=120):
    """Joint angles that put the flange at pose T (4x4), searching from `seed`. None if out of reach."""
    starts = [seed, [0, 1.2, -1.0, 0, 0.9, 0], [0, 1.9, -1.4, 0, 1.0, 0], [0, 0.7, -0.7, 0, 0.6, 0]]
    for s in starts:
        q = np.clip(np.array(s, dtype=float), LIMITS[:, 0], LIMITS[:, 1])
        for _ in range(iters):
            F = fk(q)
            e = np.concatenate([T[:3, 3] - F[:3, 3], _rot_err(F[:3, :3], T[:3, :3])])
            if np.linalg.norm(e[:3]) < 1e-4 and np.linalg.norm(e[3:]) < 1e-3:
                return q
            J = np.zeros((6, 6))
            for j in range(6):
                q2 = q.copy(); q2[j] += 1e-5
                F2 = fk(q2)
                J[:3, j] = (F2[:3, 3] - F[:3, 3]) / 1e-5
                J[3:, j] = _rot_err(F[:3, :3], F2[:3, :3]) / 1e-5
            dq = J.T.dot(np.linalg.solve(J.dot(J.T) + 1e-4 * np.eye(6), e))
            big = np.abs(dq).max()
            if big > 0.4:
                dq *= 0.4 / big
            q = np.clip(q + dq, LIMITS[:, 0], LIMITS[:, 1])
    return None


def tool_pose(q):
    """Point between the finger pads and the closing direction (angle of the finger axis in the desk plane), from joint angles."""
    F = fk(q)
    p = F[:3, 3] + F[:3, 2] * TOOL
    return p, math.atan2(F[1, 1], F[0, 1])


def grasp_frame(x, y, z, axis, tilt):
    """Flange pose for gripping at (x, y, z) with the fingers closing along `axis` (angle in the desk plane),
    the gripper pointing down and leaning outward by `tilt` radians in the plane across the fingers."""
    c = np.array([math.cos(axis), math.sin(axis), 0.0])
    h = np.array([-math.sin(axis), math.cos(axis), 0.0])
    if h[0] * x + h[1] * y < 0:
        h = -h                                              # lean away from the arm's base
    zt = np.array([0, 0, -1.0]) * math.cos(tilt) + h * math.sin(tilt)
    T = np.eye(4)
    T[:3, 0], T[:3, 1], T[:3, 2] = np.cross(c, zt), c, zt
    T[:3, 3] = np.array([x, y, z]) - zt * TOOL
    return T


def plan_grasp(x, y, yaw, seed=None, lift=0.07, z=None, tilts=(0.0, 0.17, -0.17, 0.35, -0.35, 0.52, 0.7, 0.87)):
    """How to pick up a block lying at (x, y) with its sides at angle `yaw`: joint angles above it and at it.
    `z` is the height of the grip point in the arm's frame (default: the middle of a block lying on the desk).

    The fingers must close across two opposite faces, level with the desk. The gripper comes
    straight down where the arm reaches that way, and leans outward for blocks further off.
    Returns (q_above, q_at, tilt) or None when the block is out of reach.
    """
    seed = [0, 1.2, -1.0, 0, 0.9, 0] if seed is None else seed
    best = None
    for tilt in tilts:
        # Height of the grip point over the desk: the middle of a 3 cm block, or as low as the leaning fingertips allow.
        zt = z if z is not None else max(0.015, 0.004 + TIP * math.cos(tilt) + 0.010 * abs(math.sin(tilt))) - BASE_H
        for axis in (yaw, yaw + math.pi / 2, yaw + math.pi, yaw - math.pi / 2):
            T = grasp_frame(x, y, zt, axis, tilt)
            q1 = ik(T, seed, 60)
            if q1 is None:
                continue
            T0 = T.copy(); T0[:3, 3] -= T[:3, 2] * lift          # back out along the gripper's own axis
            q0 = ik(T0, q1, 60)
            if q0 is None or np.abs(q0 - q1).max() > 1.0:
                continue
            cost = abs(q1[3]) + abs(q1[5]) + 2 * abs(q1[0] - math.atan2(y, x))      # prefer an untwisted wrist
            if best is None or cost < best[0]:
                best = (cost, q0, q1, tilt)
        if best is not None:
            return best[1], best[2], best[3]
    return None


# ---- the arm ------------------------------------------------------------------------
def can_up(can='can0', bitrate=1000000):
    """Bring the CAN interface up at the arm's bitrate, as AgileX's can_activate.sh does."""
    try:
        out = subprocess.run(['ip', '-d', 'link', 'show', can], stdout=subprocess.PIPE, stderr=subprocess.PIPE).stdout.decode()
    except OSError:
        out = ''
    if not out:
        raise RuntimeError('%s does not exist: plug the arm\'s CAN-USB lead into this board' % can)
    if 'LOWER_UP' in out and 'bitrate %d' % bitrate in out:
        return
    subprocess.call('ip link set %s down; ip link set %s type can bitrate %d restart-ms 100; ip link set %s txqueuelen 1000; ip link set %s up' % (can, can, bitrate, can, can), shell=True)
    time.sleep(0.3)


class Arm(object):
    def __init__(self, can='can0'):
        from piper_sdk import C_PiperInterface_V2
        self.can = can
        can_up(can)
        self.sdk = C_PiperInterface_V2(can)            # checks that the port is up at 1 Mbit/s, like on the real arm
        self.sdk.ConnectPort()
        self.speed = 60
        self.effort = 1000                             # gripper force setting, 0.001 N m

    # ---- power -------------------------------------------------------------
    def enable(self, timeout=10):
        t0 = time.time()
        while not self.sdk.EnablePiper():
            if time.time() - t0 > timeout:
                raise RuntimeError('arm did not enable: is its power plugged in and the CAN lead connected?')
            time.sleep(0.05)
        self.sdk.GripperCtrl(int(self.gripper() * 1e6), self.effort, 0x01, 0)
        return True

    def disable(self):
        """Motors off. Like the real arm, it then sinks under its own weight."""
        self.sdk.DisablePiper()
        self.sdk.GripperCtrl(0, 0, 0x00, 0)

    # ---- reading -----------------------------------------------------------
    def joints(self):
        """Joint angles, radians."""
        j = self.sdk.GetArmJointMsgs().joint_state
        return [v * 0.001 / DEG for v in (j.joint_1, j.joint_2, j.joint_3, j.joint_4, j.joint_5, j.joint_6)]

    def pose(self):
        """Flange pose: x, y, z in metres, rx, ry, rz in degrees."""
        e = self.sdk.GetArmEndPoseMsgs().end_pose
        return [e.X_axis * 1e-6, e.Y_axis * 1e-6, e.Z_axis * 1e-6, e.RX_axis * 1e-3, e.RY_axis * 1e-3, e.RZ_axis * 1e-3]

    def gripper(self):
        """Opening between the fingers, metres."""
        return self.sdk.GetArmGripperMsgs().gripper_state.grippers_angle * 1e-6

    def grip_load(self):
        """Load on the gripper motor, N m (not zero while it squeezes something)."""
        return self.sdk.GetArmGripperMsgs().gripper_state.grippers_effort * 1e-3

    def torques(self):
        """Joint torques from the motor currents, N m."""
        m = self.sdk.GetArmHighSpdInfoMsgs()
        return [getattr(m, 'motor_%d' % i).effort * 1e-3 for i in range(1, 7)]

    def status(self):
        return self.sdk.GetArmStatus().arm_status

    # ---- moving ------------------------------------------------------------
    def _wait(self, send, done, timeout):
        t0 = time.time()
        while time.time() - t0 < timeout:
            send()
            time.sleep(0.04)
            if time.time() - t0 > 0.3 and done():
                return True
        return False

    def move_j(self, q, timeout=15, tol=0.008, speed=None):
        """Joint move to q (radians)."""
        cmd = [int(round(v * DEG * 1000)) for v in q]
        spd = speed or self.speed
        def send():
            self.sdk.MotionCtrl_2(0x01, 0x01, spd, 0x00)
            self.sdk.JointCtrl(*cmd)
        return self._wait(send, lambda: max(abs(a - b) for a, b in zip(self.joints(), q)) < tol and int(self.status().motion_status) == 0, timeout)

    def _cart(self, mode, x, y, z, rx, ry, rz, timeout, tol, speed):
        cmd = [int(round(v * 1e6)) for v in (x, y, z)] + [int(round(v * 1000)) for v in (rx, ry, rz)]
        spd = speed or self.speed
        def send():
            self.sdk.MotionCtrl_2(0x01, mode, spd, 0x00)
            self.sdk.EndPoseCtrl(*cmd)
        def done():
            p = self.pose()
            return max(abs(p[0] - x), abs(p[1] - y), abs(p[2] - z)) < tol and int(self.status().motion_status) == 0
        return self._wait(send, done, timeout)

    def move_p(self, x, y, z, rx=0.0, ry=180.0, rz=0.0, timeout=15, tol=0.002, speed=None):
        """Move the flange to a pose (metres, degrees); the arm's controller plans the joints. Default: gripper straight down."""
        return self._cart(0x00, x, y, z, rx, ry, rz, timeout, tol, speed)

    def move_l(self, x, y, z, rx=0.0, ry=180.0, rz=0.0, timeout=15, tol=0.002, speed=None):
        """Same, along a straight line."""
        return self._cart(0x02, x, y, z, rx, ry, rz, timeout, tol, speed)

    def move_c(self, p1, p2, p3, timeout=25, tol=0.003, speed=None):
        """Along a circular arc from pose p1 through p2 to p3 (each x, y, z in metres and rx, ry, rz in degrees): the arm's MOVE C."""
        spd = speed or self.speed
        self.sdk.MotionCtrl_2(0x01, 0x03, spd, 0x00)
        for n, p in enumerate((p1, p2, p3)):
            self.sdk.EndPoseCtrl(*([int(round(v * 1e6)) for v in p[:3]] + [int(round(v * 1000)) for v in p[3:6]]))
            time.sleep(0.02)
            self.sdk.MoveCAxisUpdateCtrl(n + 1)
            time.sleep(0.02)
        self.sdk.MotionCtrl_2(0x01, 0x03, spd, 0x00)
        t0 = time.time()
        while time.time() - t0 < timeout:
            time.sleep(0.05)
            p = self.pose()
            if time.time() - t0 > 0.5 and max(abs(p[i] - p3[i]) for i in range(3)) < tol and int(self.status().motion_status) == 0:
                return True
        return False

    def grip(self, opening, wait=1.6):
        """Set the opening between the fingers (metres, 0 .. 0.07). Returns the opening reached: more than asked means it holds something."""
        um = int(round(max(0.0, min(0.07, opening)) * 1e6))
        t0 = time.time()
        last = None
        while time.time() - t0 < wait:
            self.sdk.GripperCtrl(um, self.effort, 0x01, 0)
            time.sleep(0.06)
            g = self.gripper()
            if last is not None and abs(g - last) < 2e-5 and time.time() - t0 > 0.4:
                break
            last = g
        return self.gripper()

    def home(self):
        return self.move_j([0, 0, 0, 0, 0, 0])

    def observe(self):
        """Fold out of the camera's view."""
        return self.move_j(OBSERVE)

    # ---- torque control, hand guiding, master / slave ---------------------
    def mit_mode(self, on=True):
        """MIT mode: each motor then produces torque = kp (p - q) + kd (v - qd) + t, set per joint with mit()."""
        self.sdk.MotionCtrl_2(0x01, 0x04 if on else 0x01, self.speed, 0xAD if on else 0x00)

    def mit(self, joint, pos, vel=0.0, kp=10.0, kd=0.8, torque=0.0):
        self.sdk.JointMitCtrl(joint, pos, vel, kp, kd, torque)

    def teach(self, on=True):
        """Drag teaching: the motors only hold the arm's weight, so it can be moved by hand; its path is recorded."""
        self.sdk.MotionCtrl_1(0x00, 0x00, 0x01 if on else 0x02)

    def replay(self):
        """Run the recorded hand-guided path."""
        self.sdk.MotionCtrl_1(0x00, 0x00, 0x03)

    def master(self):
        """Teaching-input arm: moved by hand, it sends its joints as commands to the arm on the same bus."""
        self.sdk.MasterSlaveConfig(0xFA, 0, 0, 0)

    def slave(self):
        """Motion-output arm (the normal role)."""
        self.sdk.MasterSlaveConfig(0xFC, 0, 0, 0)

    # ---- the bench ---------------------------------------------------------
    def shuffle(self, wait=2.5, **limits):
        """Ask for the blocks to be put somewhere else, as a person would between tries (limits: rmin, rmax, spread, color)."""
        req = dict(op='shuffle', **limits)
        os.makedirs(LAB_DIR, exist_ok=True)
        tmp = '%s/.req-%s' % (LAB_DIR, self.can)
        with open(tmp, 'w') as f:
            json.dump(req, f)
        os.rename(tmp, '%s/request-%s' % (LAB_DIR, self.can))
        time.sleep(wait)
