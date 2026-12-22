#!/usr/bin/env python3
"""piper-ctl: drive the PiPER arm from the board's shell (AgileX's piper_sdk over can0).

  piper-ctl status                        joints, flange pose, gripper, joint torques, mode
  piper-ctl enable | disable              motors on / off (off: the arm sinks under its own weight, as the real one does)
  piper-ctl home | observe                all joints to 0 / folded back out of the camera's view
  piper-ctl joint j1 j2 j3 j4 j5 j6       joint move, degrees
  piper-ctl pose x y z [rx ry rz]         flange pose, mm and degrees (default: gripper straight down)
  piper-ctl line x y z [rx ry rz]         same, along a straight line (MOVE L)
  piper-ctl arc x1 y1 z1 x2 y2 z2 x3 y3 z3 [rx ry rz]   circular arc from point 1 through 2 to 3 (MOVE C)
  piper-ctl grip <mm> [effort]            opening between the fingers, 0..70; effort 0..5000 (0.001 N m)
  piper-ctl mit <kp> <kd> [seconds]       MIT torque control: hold the present pose with these gains plus gravity feed-forward
  piper-ctl mit-free [seconds]            MIT with zero gains and gravity feed-forward only: the arm floats and can be pushed
  piper-ctl teach | teach-off | replay    drag teaching: go limp and record / stop recording / run the recorded path
  piper-ctl master | slave                teaching-input arm (sends its joints as commands on the bus) / normal motion-output arm
  piper-ctl stop | resume                 quick stop / leave quick stop
  piper-ctl shuffle                       have the blocks put somewhere else
Options: --can can1   --speed 0..100
"""
import math, sys, time
sys.path.insert(0, '/opt/boardlab/piper')

# Rough masses for the gravity feed-forward of the MIT demo (link mass, centre of mass in the link frame).
LINKS = [(0.71, (0, 0, -0.02)), (1.17, (0.14, 0, 0)), (0.50, (-0.02, -0.06, 0)), (0.38, (0, 0, -0.07)), (0.383, (0, -0.045, 0)), (0.52, (0, 0, 0.045))]


def gravity(q):
    """Torque each joint needs to hold the arm still at q: from how the height of each link's centre of mass changes with each joint."""
    import numpy as np
    from piperlab import _A, _ALPHA, _THETA, _D
    def heights(q):
        T, out = np.eye(4), []
        for i in range(6):
            ca, sa = math.cos(_ALPHA[i]), math.sin(_ALPHA[i]); th = q[i] + _THETA[i]; ct, st = math.cos(th), math.sin(th)
            T = T.dot(np.array([[ct, -st, 0, _A[i]], [st * ca, ct * ca, -sa, -sa * _D[i]], [st * sa, ct * sa, ca, ca * _D[i]], [0, 0, 0, 1.0]]))
            out.append(T.dot(np.append(LINKS[i][1], 1.0))[2])
        return np.array(out)
    m = np.array([l[0] for l in LINKS]); h0 = heights(q); tau = []
    for j in range(6):
        q2 = list(q); q2[j] += 1e-5
        tau.append(9.81 * float(m.dot(heights(q2) - h0)) / 1e-5)
    return tau


def main():
    a = sys.argv[1:]
    can, speed = 'can0', 60
    for flag in ('--can', '--speed'):
        if flag in a:
            i = a.index(flag); v = a[i + 1]; del a[i:i + 2]
            if flag == '--can': can = v
            else: speed = int(v)
    if not a or a[0] in ('-h', '--help', 'help'):
        print(__doc__); return 0
    from piperlab import Arm, DEG, OBSERVE
    arm = Arm(can); arm.speed = speed
    time.sleep(0.5)             # let the first feedback frames arrive
    cmd, n = a[0], [float(x) for x in a[1:]]
    if cmd == 'status':
        st = arm.status()
        print('enabled :', all(arm.sdk.GetArmEnableStatus()))
        print('mode    :', st.ctrl_mode, '/', st.mode_feed, '/', st.arm_status)
        print('joints  :', ' '.join('%7.2f' % (v * DEG) for v in arm.joints()), 'deg')
        print('torque  :', ' '.join('%7.2f' % v for v in arm.torques()), 'N m')
        p = arm.pose()
        print('flange  : x %.1f  y %.1f  z %.1f mm   rx %.1f  ry %.1f  rz %.1f deg' % (p[0] * 1000, p[1] * 1000, p[2] * 1000, p[3], p[4], p[5]))
        print('gripper : %.1f mm, load %.2f N m' % (arm.gripper() * 1000, arm.grip_load()))
        return 0
    if cmd == 'shuffle':
        arm.shuffle(); print('asked'); return 0
    if cmd == 'disable':
        arm.disable(); time.sleep(0.3); print('disabled: the arm sinks under its own weight'); return 0
    if cmd == 'stop':
        arm.sdk.MotionCtrl_1(0x01, 0, 0); time.sleep(0.2); print('quick stop'); return 0
    if cmd == 'resume':
        arm.sdk.MotionCtrl_1(0x02, 0, 0); time.sleep(0.2); print('resumed'); return 0
    if cmd == 'master':
        arm.master(); time.sleep(0.3); print('teaching-input arm: move it by hand, an arm on the same bus follows'); return 0
    if cmd == 'slave':
        arm.slave(); time.sleep(0.3); print('motion-output arm'); return 0
    if cmd in ('teach', 'teach-off'):
        on = cmd == 'teach' and int(arm.status().teach_status) != 1
        if on: arm.enable()
        arm.teach(on); time.sleep(0.3)
        print('drag teaching on: the motors only carry the arm\'s weight, move it by hand (recording)' if on else 'drag teaching off: holding position'); return 0
    arm.enable()
    if cmd == 'enable': print('enabled'); return 0
    if cmd == 'replay':
        arm.replay(); print('replaying the recorded path'); return 0
    if cmd in ('mit', 'mit-free'):
        kp, kd = (n[0], n[1]) if cmd == 'mit' else (0.0, 0.3)
        secs = (n[2] if len(n) > 2 else 10.0) if cmd == 'mit' else (n[0] if n else 10.0)
        q0 = arm.joints()
        arm.mit_mode(True)
        t0 = time.time()
        while time.time() - t0 < secs:
            q = arm.joints(); g = gravity(q)
            for j in range(6):
                arm.mit(j + 1, q0[j], 0.0, kp, kd, max(-8.0, min(8.0, g[j])))          # the SDK sends torques of -8 .. 8 N m
            time.sleep(0.02)
        q = arm.joints()
        arm.mit_mode(False); time.sleep(0.1)
        print('MIT for %.0f s: joints moved by %s deg' % (secs, ' '.join('%.2f' % ((b - c) * DEG) for b, c in zip(q, q0))))
        return 0
    if cmd == 'home': ok = arm.home()
    elif cmd == 'observe': ok = arm.move_j(OBSERVE)
    elif cmd == 'joint': ok = arm.move_j([v / DEG for v in n])
    elif cmd in ('pose', 'line'):
        x, y, z = [v / 1000.0 for v in n[:3]]
        r = n[3:6] if len(n) >= 6 else [0.0, 180.0, 0.0]
        ok = (arm.move_p if cmd == 'pose' else arm.move_l)(x, y, z, *r)
    elif cmd == 'arc':
        r = n[9:12] if len(n) >= 12 else [0.0, 180.0, 0.0]
        pts = [[v / 1000.0 for v in n[i:i + 3]] + r for i in (0, 3, 6)]
        ok = arm.move_c(*pts)
    elif cmd == 'grip':
        if len(n) > 1: arm.effort = int(n[1])
        print('opening %.1f mm, load %.2f N m' % (arm.grip(n[0] / 1000.0) * 1000, arm.grip_load())); return 0
    else:
        print(__doc__); return 2
    print('reached' if ok else 'NOT reached (status: %s)' % arm.status().arm_status)
    return 0 if ok else 1

sys.exit(main())
