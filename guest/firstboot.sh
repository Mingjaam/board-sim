#!/bin/bash
# Every boot: if this disk has not been personalised for the SD card it now is
# (identity arrives in the DMI serial as "boardsim;sd=<id>;host=<name>"), do so.
S=$(cat /sys/class/dmi/id/product_serial 2>/dev/null)
SD=$(echo "$S" | sed -n 's/.*sd=\([^;]*\).*/\1/p')
HN=$(echo "$S" | sed -n 's/.*host=\([^;]*\).*/\1/p')
[ -z "$SD" ] && exit 0
mkdir -p /etc/boardsim
[ "$(cat /etc/boardsim/sd-id 2>/dev/null)" = "$SD" ] && { ls /etc/ssh/ssh_host_*_key >/dev/null 2>&1 || ssh-keygen -A; exit 0; }
if [ -n "$HN" ]; then
  echo "$HN" > /etc/hostname
  hostname "$HN"
  grep -q '^127.0.1.1' /etc/hosts && sed -i "s/^127.0.1.1.*/127.0.1.1 $HN/" /etc/hosts || echo "127.0.1.1 $HN" >> /etc/hosts
fi
rm -f /etc/machine-id /var/lib/dbus/machine-id
systemd-machine-id-setup
rm -f /etc/ssh/ssh_host_*
ssh-keygen -A
echo "$SD" > /etc/boardsim/sd-id
