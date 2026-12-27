# Shared by the experiment scripts: one experiment per board, shown on its screen.
# Sourced with EXP_NAME set. Output goes to a log and to the board's text console (tty1); with the desktop on,
# the experiment opens windows instead (see "the desktop" below) and a terminal there follows the log.
# The text console has no Korean font, so everything written to the log is in English.
LOG=/var/log/boardlab-exp.log
say() { printf '%s\n' "$*" | tee -a "$LOG" > /dev/tty1 2>/dev/null || true; }
banner() { printf '\033[2J\033[H\033[1;36m== %s ==\033[0m\n' "$1" > /dev/tty1 2>/dev/null || true; echo "== $1 ==" >> "$LOG"; }
apt_install() {   # install packages; waits while another install (the desktop setup, the system's updater) holds apt
  export DEBIAN_FRONTEND=noninteractive
  say "installing $* ..."
  lab_install "$@" && return 0          # through the lab server: works without a router
  _apt_try "apt-get -o DPkg::Lock::Timeout=900" "$@" && return 0      # straight out (needs a router with internet)
  local why; why=$(grep -E '^(E|Err):' "$LOG" | tail -1)
  case "$why" in
    *'Could not get lock'*|*'Unable to acquire'*) say "install failed: another install on this board did not finish in time (log: $LOG)" ;;
    *) say "install failed: ${why:-unknown error} (log: $LOG)" ;;
  esac
  return 1
}
# _apt_try "<apt-get with options>" <packages>: refresh the package lists, then install. Right after the first boot
# the desktop setup (guest/gui-setup.sh) runs apt at the same moment: the lists are locked, or not filled in yet,
# which shows as "Unable to locate package". A lock is waited out (up to 10 min); a missing package is tried
# again only a few times, so a board without internet is not kept waiting. Any other error is final.
_apt_try() {
  local apt=$1 out=/run/exp-apt-update.txt missing=0; shift
  for i in $(seq 1 40); do
    if ! $apt update -q > "$out" 2>&1; then
      grep -qE 'Could not get lock|Unable to acquire' "$out" && { sleep 15; continue; }
    fi
    $apt install -y -q "$@" >> "$LOG" 2>&1 && return 0
    if tail -5 "$LOG" | grep -qE 'Could not get lock|Unable to acquire'; then sleep 15; continue; fi
    tail -5 "$LOG" | grep -qE 'Unable to locate package|has no installation candidate' && [ $((missing += 1)) -lt 3 ] && { sleep 15; continue; }
    return 1
  done
  cat "$out" >> "$LOG" 2>/dev/null      # gave up waiting: keep why in the log
  return 1
}
need() {   # need <command> <package>: install a tool the experiment uses
  command -v "$1" >/dev/null && return 0
  apt_install "$2"
  command -v "$1" >/dev/null
}
# Join the bench Wi-Fi if this board has a radio and is not on a network yet.
join_wifi() {
  for i in $(seq 1 20); do [ -x /usr/local/bin/wifi-connect ] && [ -d /sys/class/net/wlan0 ] && break; sleep 2; done
  [ -x /usr/local/bin/wifi-connect ] || return 1
  ip -4 addr show wlan0 2>/dev/null | grep -q 'inet ' || wifi-connect "${1:-BoardLab}" "${2:-boardlab1234}" >> "$LOG" 2>&1
}

# ---- the desktop -------------------------------------------------------------------------------
# When the lab has the board's desktop switched on (EXP_GUI=1), an experiment shows itself there: a status
# window (expview.py draws what the experiment writes to /run/exp/view.json) and terminals. With a second
# monitor (EXP_SCREENS=2) the desktop is 2560 wide and the second screen starts at x = 1280.
GUI_USER=$(id -un 1000 2>/dev/null)
SCREEN_W=1280; SCREEN_H=800
lab_install() {   # packages for the lab's own windows; fetched through the lab server, so no router is needed
  export DEBIAN_FRONTEND=noninteractive
  _apt_try "apt-get -o Acquire::http::Proxy=http://10.0.2.2:8088 -o DPkg::Lock::Timeout=900 -o APT::Install-Recommends=false" "$@"
}
gui_up() { pgrep -u "$GUI_USER" -x lxpanel >/dev/null 2>&1; }
gui_ready() {   # true once the desktop is up and the window tools are there; false: use the text console
  [ "$EXP_GUI" = 1 ] && [ -n "$GUI_USER" ] || return 1
  gui_up || say "waiting for the desktop (a first start installs it, 10 to 20 minutes) ..."
  for i in $(seq 1 600); do gui_up && break; sleep 3; done
  gui_up || { say "no desktop: showing on the text console"; return 1; }
  sleep 4
  if ! command -v xterm >/dev/null || ! python3 -c 'import tkinter' 2>/dev/null; then
    say "installing the window tools (xterm, python3-tk) ..."
    lab_install xterm python3-tk fonts-nanum || lab_install xterm python3-tk || { say "could not install them: showing on the text console"; return 1; }
  fi
  fc-list 2>/dev/null | grep -qi nanum || lab_install fonts-nanum        # the windows are labelled in Korean
  curl -fsS http://10.0.2.2:8088/guest/exp/expview.py -o /run/expview.py || return 1
  mkdir -p /run/exp; chmod 755 /run/exp
  pkill -f '[E]XPWIN'
  SCREENS=1
  if [ "$EXP_SCREENS" = 2 ]; then
    for i in $(seq 1 15); do xq | grep -q '^Virtual-2 [a-z]* [0-9]*x' && { SCREENS=2; break; }; sleep 3; done
  fi
  return 0
}
xq() { su "$GUI_USER" -c 'DISPLAY=:0 xrandr --query' 2>/dev/null; }
# win_term <title> <x> <y> <width> <height> <command...>: a terminal window running the command (as the board's user)
win_term() {
  local t=$1 x=$2 y=$3 w=$4 h=$5; shift 5
  local cols=$(( (w - 14) / 7 )) rows=$(( (h - 36) / 15 ))
  printf '%s\n' "$*" > "/run/exp/term-$x-$y.sh"; chmod 755 "/run/exp/term-$x-$y.sh"
  setsid su "$GUI_USER" -c "DISPLAY=:0 exec xterm -name EXPWIN -T '$t' -geometry ${cols}x${rows}+$x+$y -fa 'DejaVu Sans Mono' -fs 9 -bg '#0d1117' -fg '#d8dee9' -sb -sl 3000 -e bash /run/exp/term-$x-$y.sh" >/dev/null 2>&1 &
}
# win_view <x> <y> <width> <height> <panels> [title]: the status window (panels: image,tiles,plots or code)
win_view() {
  setsid su "$GUI_USER" -c "DISPLAY=:0 exec python3 /run/expview.py --tag EXPWIN --geometry ${3}x${4}+${1}+${2} --panels $5 --title '${6:-Experiment}'" >/dev/null 2>&1 &
}
# win_log <x> <y> <width> <height>: a terminal following this experiment's log
win_log() { win_term "Log: $LOG" "$1" "$2" "$3" "$4" "tail -n 200 -F $LOG"; }
# The usual single-screen layout: status on top, the log in a terminal underneath.
gui_standard() {
  gui_ready || return 1
  win_view 0 0 1276 452 "${1:-tiles,plots}" "$2"
  win_log 0 482 1276 286
  return 0
}
# view <json>: publish what the status window shows
view() { printf '%s' "$1" > /run/exp/view.json.tmp 2>/dev/null && mv /run/exp/view.json.tmp /run/exp/view.json; }
