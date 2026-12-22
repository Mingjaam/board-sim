#!/bin/bash
# Vision experiment: wait for the desktop, then run the YOLO webcam demo on it.
EXP_NAME=yolo; . /run/exp-common.sh
U=$(ls /home | head -1)
for i in $(seq 1 90); do pgrep -u "$U" -x lxpanel >/dev/null && break; sleep 2; done
sleep 3
pkill -f yolo_cam.py
exec su "$U" -c 'cd /opt/boardlab/yolo && DISPLAY=:0 python3 yolo_cam.py'
