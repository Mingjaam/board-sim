#!/bin/bash
# Installs what the PiPER programs need on this board:
#   - AgileX's piper_sdk (and python-can), NumPy, OpenCV (camera and picture processing)
#   - the lab's programs in /opt/boardlab/piper, with `piper-ctl` and `piper-pick` on the PATH
# The packages are the ones on PyPI; for Python 3.10 boards the lab server keeps copies, so no internet is needed.
set -e
BASE=http://10.0.2.2:8088/guest/piper
mkdir -p /opt/boardlab/piper /var/lib/boardlab/piper
for f in piperlab.py vision.py policy.py piper_ctl.py pick_place.py; do curl -fsS "$BASE/$f" -o "/opt/boardlab/piper/$f"; done
chmod +x /opt/boardlab/piper/piper_ctl.py /opt/boardlab/piper/pick_place.py
ln -sf /opt/boardlab/piper/piper_ctl.py /usr/local/bin/piper-ctl
ln -sf /opt/boardlab/piper/pick_place.py /usr/local/bin/piper-pick
if ! python3 -c 'import piper_sdk, numpy, cv2' 2>/dev/null; then
  command -v pip3 >/dev/null || { apt-get update -q; DEBIAN_FRONTEND=noninteractive apt-get install -y -q python3-pip; }
  W=/var/cache/boardlab-wheels; mkdir -p $W
  for f in $(curl -fsS http://10.0.2.2:8088/guest/wheels/index.txt); do [ -s "$W/$f" ] || curl -fsS "http://10.0.2.2:8088/guest/wheels/$f" -o "$W/$f"; done
  pip3 install -q --no-index --find-links $W piper_sdk numpy opencv-python-headless || { python3 -c 'import numpy' 2>/dev/null || pip3 install -q numpy; python3 -c 'import cv2' 2>/dev/null || pip3 install -q opencv-python-headless; pip3 install -q piper_sdk; }
fi
python3 -c 'import piper_sdk, numpy, cv2; print("piper_sdk", piper_sdk.PiperSDKVersion.PIPER_SDK_CURRENT_VERSION.value if hasattr(piper_sdk, "PiperSDKVersion") else "", "numpy", numpy.__version__, "opencv", cv2.__version__)'
