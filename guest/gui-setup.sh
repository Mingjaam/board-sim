#!/bin/bash
# Installs the optional desktop (LXDE + lightdm, autologin) and the YOLO demo
# on a board's SD card. Idempotent; run as root inside the guest:
#   curl -fsS http://10.0.2.2:8088/guest/gui-setup.sh | bash
#   bash gui-setup.sh lite      the desktop and what the experiment windows need, without the YOLO demo
# The desktop stays OFF by default; the agent starts/stops lightdm from the
# lab's "gui" setting. The lab runs this by itself when the desktop is switched on
# for a board that does not have it. A board without internet gets its Ubuntu
# packages through the lab server.
set -u
MODE=${1:-full}
export DEBIAN_FRONTEND=noninteractive
SRC=http://10.0.2.2:8088/guest
U=$(id -un 1000)
H=$(getent passwd "$U" | cut -d: -f6)
. /etc/os-release
echo "== gui-setup on $VERSION_CODENAME for $U"

PX="-o Acquire::http::Proxy=http://10.0.2.2:8088"      # Ubuntu packages come through the lab server: works with or without a router
APT="apt-get $PX -o DPkg::Lock::Timeout=900"
EXTRA=""
[ "$MODE" = full ] && EXTRA="python3-opencv python3-numpy python3-pip v4l-utils"
ok=0
for i in 1 2 3 4 5 6 7 8; do          # the system's own updater may hold the package lock right after boot
  $APT update -q
  $APT install -y -q --no-install-recommends \
    xserver-xorg-core xserver-xorg-input-libinput xserver-xorg-video-fbdev x11-xserver-utils xinit \
    lightdm lightdm-gtk-greeter lxde-core lxterminal dbus-x11 xdotool xterm python3-tk \
    fonts-dejavu-core $EXTRA && { ok=1; break; }
  sleep 30
done
[ $ok = 1 ] || exit 1
# nice-to-have, names differ between releases
for p in lxde-icon-theme fonts-nanum gvfs policykit-1 lxtask leafpad mousepad; do
  $APT install -y -q --no-install-recommends $p >/dev/null 2>&1 || echo "skip $p"
done

# desktop off by default, autologin when it is started
echo /usr/sbin/lightdm > /etc/X11/default-display-manager
systemctl disable lightdm >/dev/null 2>&1
mkdir -p /etc/lightdm/lightdm.conf.d
cat > /etc/lightdm/lightdm.conf.d/50-boardlab.conf <<CONF
[Seat:*]
autologin-user=$U
autologin-user-timeout=0
user-session=LXDE
CONF

if [ "$MODE" = full ]; then
# python runtime for YOLO (keep apt's numpy/opencv on jammy)
if [ "$VERSION_CODENAME" = bionic ]; then
  python3 -m pip install -q --upgrade "pip<22"
  python3 -m pip install -q "numpy==1.19.5"
  python3 -m pip install -q --no-deps "onnxruntime==1.10.0" flatbuffers "protobuf<4"
else
  python3 -m pip install -q --no-deps "onnxruntime==1.16.3" flatbuffers packaging protobuf coloredlogs humanfriendly sympy mpmath
fi

# app files
mkdir -p /opt/boardlab/yolo
for f in yolo_common.py yolo_cam.py yolo_bench.py yolov8n-320.onnx test.jpg; do
  curl -fsS "$SRC/yolo/$f" -o /opt/boardlab/yolo/$f.new && mv /opt/boardlab/yolo/$f.new /opt/boardlab/yolo/$f || echo "fetch failed: $f"
done
chmod 755 /opt/boardlab/yolo/*.py
python3 - <<'PY'
import cv2, numpy as np
i = np.zeros((96, 96, 4), np.uint8)
cv2.rectangle(i, (4, 4), (91, 91), (60, 40, 30, 255), -1)
cv2.rectangle(i, (16, 26), (78, 78), (60, 220, 90, 255), 5)
cv2.rectangle(i, (16, 12), (62, 28), (60, 220, 90, 255), -1)
cv2.putText(i, 'YOLO', (18, 25), cv2.FONT_HERSHEY_SIMPLEX, 0.42, (0, 0, 0, 255), 1, cv2.LINE_AA)
cv2.circle(i, (47, 52), 12, (240, 240, 240, 255), 3)
cv2.imwrite('/opt/boardlab/yolo/icon.png', i)
PY
cp /opt/boardlab/yolo/icon.png /usr/share/pixmaps/yolo-detect.png

cat > /usr/share/applications/yolo-detect.desktop <<DESK
[Desktop Entry]
Type=Application
Name=YOLO Detect
Comment=Webcam object detection (YOLOv8n)
Exec=python3 /opt/boardlab/yolo/yolo_cam.py
Icon=yolo-detect
Terminal=false
Categories=Graphics;Science;
DESK
fi
mkdir -p "$H/Desktop" "$H/.config/lxsession/LXDE" "$H/.config/libfm" "$H/.config/pcmanfm/LXDE"
[ "$MODE" = full ] && cp /usr/share/applications/yolo-detect.desktop "$H/Desktop/"
cp /usr/share/applications/lxterminal.desktop "$H/Desktop/" 2>/dev/null
chmod 755 "$H/Desktop/"*.desktop
# no screen blanking; no "run this file?" question for launchers
cat > "$H/.config/lxsession/LXDE/autostart" <<AUTO
@lxpanel --profile LXDE
@pcmanfm --desktop --profile LXDE
@xset s off -dpms
AUTO
[ -f "$H/.config/libfm/libfm.conf" ] || printf '[config]\nquick_exec=1\nsingle_click=0\n' > "$H/.config/libfm/libfm.conf"
[ -f "$H/.config/pcmanfm/LXDE/desktop-items-0.conf" ] || printf '[*]\nwallpaper_mode=color\ndesktop_bg=#24303c\ndesktop_fg=#ffffff\ndesktop_shadow=#000000\nshow_documents=0\nshow_trash=0\nshow_mounts=0\n' > "$H/.config/pcmanfm/LXDE/desktop-items-0.conf"
chown -R "$U:$U" "$H/Desktop" "$H/.config"
usermod -aG video "$U"
mkdir -p /opt/boardlab
touch /opt/boardlab/gui-installed
echo "== gui-setup done"
