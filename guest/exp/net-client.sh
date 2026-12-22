#!/bin/bash
# Network experiment, measuring side: every 15 s ping the server board and
# measure TCP throughput to it with iperf3. EXP_ARGS: the server's host name.
EXP_NAME=net-client; . /run/exp-common.sh
PEER=${EXP_ARGS:-jetson-2}
banner "NETWORK LAB (client): ping + iperf3 to $PEER"
join_wifi
# On the desktop: ping and throughput as tiles and graphs, over a terminal with the log.
gui_standard tiles,plots "Network lab" && GUI=1
N=0; OK=0
need iperf3 iperf3 || say "could not install iperf3 (ping only)"
while true; do
  IP=$(getent ahostsv4 "$PEER.local" | awk 'NR==1{print $1}')
  if [ -z "$IP" ]; then
    say "$(date +%T) cannot find $PEER.local (check cables and power)"
    [ -n "$GUI" ] && view "{\"title\":\"네트워크 실험  ·  측정하는 쪽\",\"sub\":\"15초마다 $PEER 에 ping 3회와 iperf3 3초(TCP)를 보냅니다.\",\"tiles\":[[\"상대 보드\",\"$PEER.local\",\"\"],[\"상태\",\"찾을 수 없음\",\"bad\"],[\"내 주소\",\"$(hostname -I | tr ' ' '\n' | grep -v '^10\.0\.2\.' | head -2 | tr '\n' ' ')\",\"\"]]}"
    sleep 8; continue
  fi
  P=$(ping -c 3 -q "$IP" | tail -1 | cut -d/ -f5)
  T=$(command -v iperf3 >/dev/null && iperf3 -c "$IP" -t 3 -f m 2>/dev/null | awk '/receiver/{print $(NF-2), $(NF-1)}')
  say "$(date +%T)  $PEER ($IP)  ping ${P:-FAILED} ms   throughput ${T:-FAILED}"
  N=$((N + 1)); [ -n "$P" ] && OK=$((OK + 1))
  if [ -n "$GUI" ]; then
    M=${T%% *}; S=""
    [ -n "$P" ] && S="\"ping (ms)\":$P"
    [ -n "$M" ] && S="$S${S:+,}\"전송 속도 (Mbit/s)\":$M"
    view "{\"title\":\"네트워크 실험  ·  측정하는 쪽\",\"sub\":\"15초마다 $PEER 에 ping 3회와 iperf3 3초(TCP)를 보냅니다.\",\"tiles\":[[\"상대 보드\",\"$PEER ($IP)\",\"ok\"],[\"ping 평균\",\"${P:-실패} ms\",\"$([ -n "$P" ] || echo bad)\"],[\"전송 속도 (TCP)\",\"${T:-실패}\",\"$([ -n "$T" ] || echo bad)\"],[\"측정 횟수\",\"$OK / $N 성공\",\"\"],[\"내 주소\",\"$(hostname -I | tr ' ' '\n' | grep -v '^10\.0\.2\.' | head -2 | tr '\n' ' ')\",\"\"]],\"series\":{$S}}"
  fi
  sleep 15
done
