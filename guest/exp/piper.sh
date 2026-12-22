#!/bin/bash
# Robot arm experiment: an AgileX PiPER on can0, driven with the vendor's SDK, and an overhead camera.
# First run: the camera is calibrated against the arm, 40 demonstrations are recorded
# (picture + what the arm did) and a network is trained on them. After that the arm keeps
# moving the block to the drop zone with the network looking at the camera picture.
# Before each try the block is taken off the zone and put somewhere else in view: by a second
# arm when one is on can1 (plugged into this board too), otherwise by the same arm.
EXP_NAME=piper; . /run/exp-common.sh
banner "ROBOT ARM LAB: AgileX PiPER + camera, pick and place learned from demonstrations"
curl -fsS http://10.0.2.2:8088/guest/piper/setup.sh -o /run/piper-setup.sh
for i in 1 2 3 4 5 6; do
  bash /run/piper-setup.sh >> "$LOG" 2>&1 && break
  say "installing the arm programs failed, trying again in 20 s"; sleep 20
done
for i in $(seq 1 30); do [ -d /sys/class/net/can0 ] && break; say "waiting for can0 (plug the arm's CAN-USB lead into this board)"; sleep 4; done
for i in $(seq 1 30); do ls /dev/video* >/dev/null 2>&1 && break; say "waiting for the camera (plug the overhead camera's USB lead into this board)"; sleep 4; done
# On the desktop. Two monitors: the first shows the camera picture with what was found in it, the state of the task
# and of the arm, and graphs; the second the program's source with the line it is at, the log, and a terminal for
# driving the arm by hand (piper-ctl). One monitor: picture and state on the left, the two terminals on the right.
# (In the background: the arm starts working at once, the windows open when the desktop is there.)
( gui_ready || exit 0
  cat > /run/exp/ctl.rc <<'RC'
PS1='\[\033[1;36m\]piper\[\033[0m\]:\w\$ '
echo "PiPER control terminal (the pick-and-place program keeps running next to it)"
echo "  piper-ctl status            joints, pose, gripper, torques, mode"
echo "  piper-ctl stop | resume     quick stop / leave it (the program recovers by itself)"
echo "  piper-ctl grip 40           open the gripper to 40 mm"
echo "  piper-ctl                   every command"
echo "  piper-ctl shuffle           have the bench put the blocks somewhere else (also fetches one that fell off the desk)"
echo
piper-ctl status 2>/dev/null
RC
  if [ "$SCREENS" = 2 ]; then
    win_view 0 0 1276 742 image,tiles,plots "PiPER: camera and state"
    win_view 1280 0 664 772 code "PiPER: source (pick_place.py)"
    win_log 1948 0 608 372
    win_term "Control: piper-ctl" 1948 402 608 370 "exec bash --rcfile /run/exp/ctl.rc -i"
  else
    win_view 0 0 664 742 image,tiles "PiPER: camera and state"
    win_log 668 0 608 372
    win_term "Control: piper-ctl" 668 402 608 340 "exec bash --rcfile /run/exp/ctl.rc -i"
  fi ) &
# Keep it going for as long as the board is on: restart the program when it stops (arm power, CAN lead or camera
# gone for a while) and also when it has written nothing for five minutes (stuck).
while true; do
  python3 -u /opt/boardlab/piper/pick_place.py auto > /dev/null 2>> "$LOG" &
  pid=$!
  while kill -0 $pid 2>/dev/null; do
    sleep 20
    if [ $(( $(date +%s) - $(stat -c %Y "$LOG") )) -gt 300 ]; then say "arm program is stuck, restarting it"; kill $pid; sleep 2; kill -9 $pid 2>/dev/null; fi
  done
  say "arm program stopped (power, CAN lead or camera?), starting it again in 10 s"
  sleep 10
done
