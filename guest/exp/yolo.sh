#!/bin/bash
# Vision experiment: wait for the desktop, then run the YOLO webcam demo on it.
EXP_NAME=yolo; . /run/exp-common.sh
U=$(ls /home | head -1)
# a new SD card gets its desktop and this app first (guest/gui-setup.sh, 10 to 30 minutes)
pgrep -u "$U" -x lxpanel >/dev/null || say "waiting for the desktop (a first start installs it, 10 to 30 minutes) ..."
for i in $(seq 1 1200); do pgrep -u "$U" -x lxpanel >/dev/null && break; sleep 2; done
sleep 3
# A desktop installed for another experiment ('lite') has no YOLO app: the lab installs it only with a new desktop. Add it now.
if [ ! -f /opt/boardlab/yolo/yolo_cam.py ]; then
  say "the YOLO app is not on this SD card yet: installing it (5 to 15 minutes, log: /var/log/boardlab-gui.log) ..."
  { curl -fsS http://10.0.2.2:8088/guest/gui-setup.sh -o /run/gui-setup.sh && bash /run/gui-setup.sh full; } >> /var/log/boardlab-gui.log 2>&1
  [ -f /opt/boardlab/yolo/yolo_cam.py ] || { say "installing the YOLO app failed (log: /var/log/boardlab-gui.log)"; exit 1; }
  say "YOLO app installed"
fi
pkill -f yolo_cam.py
exec su "$U" -c 'cd /opt/boardlab/yolo && DISPLAY=:0 python3 yolo_cam.py'
