#!/bin/bash
# Network experiment, serving side: an iperf3 server, and a status line once a
# second on the USB serial cable (read it in the PC's serial monitor).
EXP_NAME=net-server; . /run/exp-common.sh
banner "NETWORK LAB (server): iperf3 -s"
join_wifi
# On the desktop: address, load and what the last test measured, over a terminal with iperf3's own output.
gui_standard tiles,plots "Network lab" && GUI=1
need iperf3 iperf3 || say "could not install iperf3 (ping only)"
( while true; do
    [ -c /dev/ttyUSB0 ] && { stty -F /dev/ttyUSB0 115200 raw -echo 2>/dev/null; printf '%s up %s load %s ip %s\r\n' "$(hostname)" "$(cut -d. -f1 /proc/uptime)s" "$(cut -d' ' -f1 /proc/loadavg)" "$(hostname -I | tr ' ' ',')" > /dev/ttyUSB0; }
    if [ -n "$GUI" ]; then
      R=$(grep receiver "$LOG" | tail -1 | awk '{print $(NF-2), $(NF-1)}'); C=$(grep -c receiver "$LOG")
      view "{\"title\":\"네트워크 실험  ·  받는 쪽 (iperf3 서버)\",\"sub\":\"상대 보드의 속도 측정을 받아 줍니다. 상태 한 줄은 USB 시리얼 케이블(/dev/ttyUSB0)로도 나갑니다.\",\"tiles\":[[\"이름\",\"$(hostname).local\",\"\"],[\"주소\",\"$(hostname -I | tr ' ' '\n' | grep -v '^10\.0\.2\.' | head -2 | tr '\n' ' ')\",\"\"],[\"마지막 측정 (받은 속도)\",\"${R:-아직 없음}\",\"$([ -n "$R" ] && echo ok)\"],[\"받은 측정 횟수\",\"$C\",\"\"],[\"시리얼 케이블\",\"$([ -c /dev/ttyUSB0 ] && echo '연결됨 (115200)' || echo 없음)\",\"$([ -c /dev/ttyUSB0 ] && echo on || echo off)\"]],\"series\":{\"부하 (load)\":$(cut -d' ' -f1 /proc/loadavg)${R:+,\"받은 속도 (Mbit/s)\":${R%% *}}}}"
    fi
    sleep 2
  done ) &
say "address: $(hostname -I)   name: $(hostname).local"
# One test per server run: a test cut off half way (cable pulled, link reset) cannot leave it stuck.
pkill -x iperf3
OUT=/dev/tty1; [ -n "$GUI" ] && OUT=$LOG
while true; do iperf3 -s -1 -f m >> "$OUT" 2>&1 || sleep 2; done
