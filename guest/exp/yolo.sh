#!/bin/bash
# Vision experiment: wait for the desktop, then run the YOLO webcam demo on it.
EXP_NAME=yolo; . /run/exp-common.sh
U=$(ls /home | head -1)
# a new SD card gets its desktop and this app first (guest/gui-setup.sh, 10 to 30 minutes)
pgrep -u "$U" -x lxpanel >/dev/null || say "waiting for the desktop (a first start installs it, 10 to 30 minutes) ..."
for i in $(seq 1 1200); do pgrep -u "$U" -x lxpanel >/dev/null && break; sleep 2; done
sleep 3
# A desktop installed for another experiment ('lite') has no YOLO app: the lab installs it only with a new desktop. Add it now.
# The install gets a session of its own (setsid): the lab stops an experiment by killing its process group, and an apt/dpkg
# killed halfway leaves the SD card unable to install anything. It goes on after a switch to another experiment, and
# the lock makes a second start of this one wait for it instead of installing twice.
have_app() { [ -f /opt/boardlab/yolo/yolo_cam.py ] && [ -f /opt/boardlab/yolo/yolov8n-320.onnx ]; }
if ! have_app; then
  say "the YOLO app is not on this SD card yet: installing it (5 to 15 minutes, log: /var/log/boardlab-gui.log) ..."
  export -f have_app
  # (flock -o: services the packages start must not inherit the lock)
  setsid -w flock -o /run/boardlab-yolo-setup.lock bash -c 'have_app && exit 0
    dpkg --configure -a      # finishes an install that was cut off (power, or an older version of this script)
    curl -fsS http://10.0.2.2:8088/guest/gui-setup.sh -o /run/gui-setup-full.sh && bash /run/gui-setup-full.sh full' >> /var/log/boardlab-gui.log 2>&1 < /dev/null
  have_app || { say "installing the YOLO app failed (log: /var/log/boardlab-gui.log)"; exit 1; }
  say "YOLO app installed"
fi
# The agent takes the lab's current app at every boot (guest/agent.py, yolo_refresh); take it here too, so a fix
# reaches a board at its next start of this experiment without a reboot. No answer in 10 s: the copy it has runs.
for f in yolo_common.py yolo_cam.py yolo_bench.py; do
  curl -fsS --max-time 10 "http://10.0.2.2:8088/guest/yolo/$f" -o "/opt/boardlab/yolo/$f.new" && chmod 755 "/opt/boardlab/yolo/$f.new" \
    && mv "/opt/boardlab/yolo/$f.new" "/opt/boardlab/yolo/$f" || rm -f "/opt/boardlab/yolo/$f.new"
done
say "starting the YOLO app"
pkill -f yolo_cam.py
# OPENCV_LOG_LEVEL: OpenCV's warnings (a camera that gives no picture for a while) would fill the log
exec su "$U" -c 'cd /opt/boardlab/yolo && OPENCV_LOG_LEVEL=ERROR DISPLAY=:0 python3 yolo_cam.py'
