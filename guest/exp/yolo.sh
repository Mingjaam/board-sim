#!/bin/bash
# Vision experiment: wait for the desktop, then run the YOLO webcam demo on it.
EXP_NAME=yolo; . /run/exp-common.sh
U=$(ls /home | head -1)
# a new SD card gets its desktop and this app first (guest/gui-setup.sh, 10 to 30 minutes)
pgrep -u "$U" -x lxpanel >/dev/null || say "waiting for the desktop (a first start installs it, 10 to 30 minutes) ..."
for i in $(seq 1 1200); do pgrep -u "$U" -x lxpanel >/dev/null && break; sleep 2; done
sleep 3
pkill -f yolo_cam.py
exec su "$U" -c 'cd /opt/boardlab/yolo && DISPLAY=:0 python3 yolo_cam.py'
