#!/bin/bash
# Runs once inside the guest while a board's golden OS image is being built.
# usage: provision.sh <board-type> <host-base-url>
set -x
TYPE="$1"; HOST="$2"
export DEBIAN_FRONTEND=noninteractive
. /etc/os-release

apt-get update
PK="avahi-daemon libnss-mdns usbutils pciutils i2c-tools v4l-utils iperf3 net-tools iw wireless-tools wpasupplicant hostapd bluez htop sysbench curl git ethtool tcpdump python3-pip python3-smbus python3-serial fswebcam ffmpeg gpiod"
if [ "$VERSION_CODENAME" = "bionic" ]; then
  # 18.04 ships kernel 4.15; the HWE kernel (5.4) has the drivers the simulator relies on.
  KPK="linux-generic-hwe-18.04 linux-tools-generic-hwe-18.04"
else
  KPK="linux-image-generic linux-modules-extra-$(uname -r) linux-tools-generic linux-tools-$(uname -r)"
fi
apt-get install -y --no-install-recommends $PK $KPK
systemctl disable --now hostapd 2>/dev/null; systemctl mask hostapd 2>/dev/null

# Stable interface names: sim0 = simulator service link, eth0 = the board's RJ45 port.
mkdir -p /etc/systemd/network
printf '[Match]\nPath=pci-0000:00:03.0\n[Link]\nName=sim0\n' > /etc/systemd/network/10-sim0.link
printf '[Match]\nPath=pci-0000:00:04.0\n[Link]\nName=eth0\n' > /etc/systemd/network/10-eth0.link
rm -f /etc/netplan/*.yaml
cat > /etc/netplan/01-boardsim.yaml <<'NP'
network:
  version: 2
  renderer: networkd
  ethernets:
    sim0:
      dhcp4: true
      optional: true
      dhcp4-overrides: { route-metric: 900 }
    eth0:
      dhcp4: true
      optional: true
      link-local: [ ipv4, ipv6 ]
      dhcp4-overrides: { route-metric: 100 }
NP
chmod 600 /etc/netplan/01-boardsim.yaml

mkdir -p /opt/boardsim /etc/boardsim
echo "$TYPE" > /etc/boardsim/board-type
for f in firstboot.sh agent-boot.sh; do curl -fsS "$HOST/guest/$f" -o /opt/boardsim/$f; done
chmod +x /opt/boardsim/*.sh

cat > /etc/systemd/system/boardsim-firstboot.service <<'U'
[Unit]
Description=boardsim: give this SD card its identity
DefaultDependencies=no
After=local-fs.target systemd-remount-fs.service
Before=network-pre.target systemd-networkd.service avahi-daemon.service ssh.service sysinit.target
Wants=network-pre.target
[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/opt/boardsim/firstboot.sh
[Install]
WantedBy=sysinit.target
U
cat > /etc/systemd/system/boardsim-agent.service <<'U'
[Unit]
Description=boardsim guest agent
After=network-online.target
Wants=network-online.target
[Service]
ExecStart=/opt/boardsim/agent-boot.sh
Restart=always
RestartSec=5
[Install]
WantedBy=multi-user.target
U
systemctl enable boardsim-firstboot.service boardsim-agent.service

# From now on the image must not wait for cloud-init on every boot.
echo 'network: {config: disabled}' > /etc/cloud/cloud.cfg.d/99-disable-network-config.cfg
touch /etc/cloud/cloud-init.disabled
sed -i 's/^#\?PasswordAuthentication.*/PasswordAuthentication yes/' /etc/ssh/sshd_config
rm -f /etc/ssh/sshd_config.d/60-cloudimg-settings.conf
rm -f /etc/ssh/ssh_host_*
update-initramfs -u -k all
apt-get clean
rm -rf /var/lib/apt/lists/*
echo BOARDSIM-PROVISION-DONE
