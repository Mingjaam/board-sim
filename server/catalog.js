// What each board type is: how its VM is configured, which OS image it boots,
// and the facts shown in the UI. Hardware numbers come from the vendors' public
// datasheets; "emulation" says how each real feature is reproduced here.

export const BOARDS = {
  'jetson-nano': {
    title: 'NVIDIA Jetson Nano Developer Kit (B01)',
    short: 'Jetson Nano',
    model: 'jetson_nano',
    hostnamePrefix: 'jetson',
    cpu: 'cortex-a57',          // Tegra X1: 4x Cortex-A57 @ 1.43 GHz
    cores: 4,
    cpuMHz: 1430,
    memMB: 4096,
    baseImage: 'bionic-arm64.img',   // Jetson Nano ships L4T = Ubuntu 18.04 arm64 userspace
    golden: 'jetson-nano.qcow2',
    osName: 'Ubuntu 18.04 LTS (arm64)',
    user: 'jetson', password: 'jetson',
    dmiProduct: 'NVIDIA Jetson Nano Developer Kit',
    powerPorts: ['dc', 'micro_usb'],
    bootMedia: 'microsd',
    usbPorts: ['usb1', 'usb2', 'usb3', 'usb4'],
    displayPorts: ['hdmi', 'dp'],
    ethPort: 'eth',
    wifi: false,                // no onboard radio; needs a USB/M.2 adapter
    accelName: 'GPU (Maxwell)',
    bluetooth: false,
    specs: [
      ['SoC', 'NVIDIA Tegra X1 (T210)'],
      ['CPU', 'ARM Cortex-A57 4코어, 1.43 GHz'],
      ['GPU', 'NVIDIA Maxwell 128코어 (CUDA)'],
      ['메모리', 'LPDDR4 4 GB'],
      ['저장장치', 'microSD'],
      ['유선랜', '기가비트 이더넷 (RJ45)'],
      ['무선', '없음 (M.2 Key E 또는 USB 어댑터 필요)'],
      ['영상 출력', 'HDMI 2.0, DisplayPort 1.2'],
      ['카메라', 'MIPI CSI-2 2개'],
      ['USB', 'USB 3.0 Type-A 4개, Micro-B 1개'],
      ['확장', '40핀 헤더, M.2 Key E'],
      ['전원', '5V 4A 배럴잭 또는 5V 2A Micro-USB'],
      ['크기', '100 x 80 x 29 mm'],
    ],
    emulation: [
      ['CPU', '같은 코어(Cortex-A57) 4개를 명령어 수준으로 에뮬레이션'],
      ['OS', '실제 Ubuntu 18.04 arm64가 부팅됨. 커널은 범용 가상머신용'],
      ['GPU/CUDA', '가속 설정을 켜면 추론을 서버의 GPU가 대신 수행 (CUDA·TensorRT·BPU API 자체는 없음). 끄면 CPU로 느리게 실행'],
      ['40핀 GPIO 라이브러리', 'Jetson.GPIO 와 같은 호출·실물 핀 번호(BOARD/BCM)로 동작하는 호환 라이브러리 제공'],
      ['인터넷', '공유기의 WAN을 인터넷 단자에 연결했을 때만 됨'],
      ['이더넷', '가상 케이블로 다른 보드·공유기와 실제 패킷 교환'],
      ['Wi-Fi', 'USB Wi-Fi 동글을 꽂으면 wlan0 생성. 공유기에 WPA2로 실제 접속'],
      ['블루투스', 'USB 블루투스 동글을 꽂으면 hci0 생성. 보드끼리 BLE 검색·연결'],
      ['40핀 헤더', 'I2C 센서는 버스 1, LED·버튼은 GPIO 칩 mcp23008로 재현 (핀 번호는 실물과 다름)'],
      ['CSI 카메라', '영상은 들어오지만 보드에서는 USB 카메라로 인식됨'],
    ],
  },
  'rdk-x5': {
    title: 'D-Robotics RDK X5',
    short: 'RDK X5',
    model: 'rdk_x5',
    hostnamePrefix: 'rdk',
    cpu: 'cortex-a55',          // Sunrise 5: 8x Cortex-A55 @ 1.5 GHz
    cores: 8,
    cpuMHz: 1500,
    memMB: 4096,
    baseImage: 'jammy-arm64.img',    // RDK OS 3.x = Ubuntu 22.04 arm64
    golden: 'rdk-x5.qcow2',
    osName: 'Ubuntu 22.04 LTS (arm64)',
    user: 'sunrise', password: 'sunrise',
    dmiProduct: 'D-Robotics RDK X5',
    powerPorts: ['power'],
    bootMedia: 'microsd',
    usbPorts: ['usb1', 'usb2', 'usb3', 'usb4'],
    displayPorts: ['hdmi'],
    ethPort: 'eth',
    wifi: true,                 // onboard dual-band Wi-Fi 6
    accelName: 'BPU',
    bluetooth: true,            // onboard Bluetooth 5.4
    specs: [
      ['SoC', 'D-Robotics Sunrise 5'],
      ['CPU', 'ARM Cortex-A55 8코어, 1.5 GHz'],
      ['BPU', '10 TOPS (INT8)'],
      ['GPU', '32 GFLOPS'],
      ['메모리', 'LPDDR4 4 GB / 8 GB'],
      ['저장장치', 'microSD (UHS-I), 온보드 NAND 1 Gbit'],
      ['유선랜', '기가비트 이더넷 (RJ45), PoE 지원'],
      ['무선', 'Wi-Fi 6 (2.4/5 GHz), Bluetooth 5.4'],
      ['영상 출력', 'HDMI (1080p60), MIPI DSI'],
      ['카메라', 'MIPI CSI-2 4-lane 2개'],
      ['USB', 'USB 3.0 Type-A 4개, Type-C(디바이스) 1개, Micro-B(디버그 UART) 1개'],
      ['확장', '40핀 헤더(GPIO 28개), CAN FD, 3.5mm 오디오'],
      ['전원', '5V 5A USB Type-C'],
      ['크기', '85 x 56 x 20 mm'],
    ],
    emulation: [
      ['CPU', '같은 코어(Cortex-A55) 8개를 명령어 수준으로 에뮬레이션'],
      ['OS', '실제 Ubuntu 22.04 arm64가 부팅됨. 커널은 범용 가상머신용'],
      ['BPU', '가속 설정을 켜면 추론을 서버의 GPU가 대신 수행 (CUDA·TensorRT·BPU API 자체는 없음). 끄면 CPU로 느리게 실행'],
      ['40핀 GPIO 라이브러리', 'Hobot.GPIO 와 같은 호출·실물 핀 번호(BOARD/BCM)로 동작하는 호환 라이브러리 제공'],
      ['인터넷', '공유기의 WAN을 인터넷 단자에 연결했을 때만 됨'],
      ['이더넷', '가상 케이블로 다른 보드·공유기와 실제 패킷 교환'],
      ['Wi-Fi', '내장 무선으로 wlan0 생성. 공유기에 WPA2로 실제 접속'],
      ['블루투스', '내장 블루투스로 hci0 생성. 보드끼리 BLE 검색·연결'],
      ['40핀 헤더', 'I2C 센서는 버스 1, LED·버튼은 GPIO 칩 mcp23008로 재현 (핀 번호는 실물과 다름)'],
      ['CSI 카메라', '영상은 들어오지만 보드에서는 USB 카메라로 인식됨'],
    ],
  },
};

// Experiments a board can run by itself after booting (its `exp` setting); scripts are in guest/exp/.
// 40-pin header: physical pin of each GPIO line of the board's gpiochip, and pins handed to library-driven parts.
export const PIN_OF_LINE = [7, 11, 12, 13, 15, 16, 18, 22];
export const FREE_PINS = [33, 32, 29, 31, 35, 36, 37, 38, 40];

// Desk tops (bench coordinates, metres): a U of three desks. web/models/room.js draws the same rectangles.
export const DESKS = [
  { id: 'left', name: 'left (로봇팔 책상)', minX: -2.4, maxX: -1.3, minZ: -0.65, maxZ: 1.75 },
  { id: 'main', name: 'main (매트 있음)', minX: -1.3, maxX: 1.3, minZ: -0.65, maxZ: 0.65 },
  { id: 'side', name: 'side (오른쪽 책상)', minX: 1.3, maxX: 2.4, minZ: -0.65, maxZ: 1.75 },
];
/** Free desk edges, where something can be clamped on: [x0, z0, x1, z1, inward normal x, z]. */
export const DESK_EDGES = [
  [-2.4, -0.65, 2.4, -0.65, 0, 1], [-2.4, -0.65, -2.4, 1.75, 1, 0], [-2.4, 1.75, -1.3, 1.75, 0, -1], [-1.3, 0.65, -1.3, 1.75, -1, 0],
  [-1.3, 0.65, 1.3, 0.65, 0, -1], [1.3, 0.65, 1.3, 1.75, 1, 0], [1.3, 1.75, 2.4, 1.75, 0, -1], [2.4, -0.65, 2.4, 1.75, -1, 0],
];

export const EXPERIMENTS = {
  piper: '로봇팔: 카메라 보정 → 시연 수집 → 영상 학습 → 블록 집어 옮기기',
  robot: '핀 라이브러리: 초음파 거리 → 서보 각도 + OLED 표시',
  yolo: 'YOLO 물체 인식 (데스크톱 + 웹캠)',
  circuit: '회로: 버튼→LED·부저, PIR→릴레이, I2C 센서',
  'net-server': '네트워크: iperf3 서버 + 시리얼 상태 출력',
  'net-client': '네트워크: ping · iperf3 측정',
};

// Things the user can put on the bench besides boards. `model` is the module
// in web/models; `role` tells the server what a connection to it means.
export const PERIPHERALS = {
  'microsd':        { title: 'microSD 카드 (OS 이미지)', role: 'bootdisk', selfPlug: 'microsd', plugs: ['self'] },
  'power_strip':    { title: '멀티탭 4구', role: 'power-strip', model: 'power_strip', ports: ['o1', 'o2', 'o3', 'o4'] },
  'power_strip6':   { title: '멀티탭 6구', role: 'power-strip', model: 'power_strip', opts: { outlets: 6 }, ports: ['o1', 'o2', 'o3', 'o4', 'o5', 'o6'] },
  // A desktop PC used as the developer's workstation: reaches boards over the bench network (SSH) and over a USB serial cable.
  'pc_tower':       { title: '워크스테이션 PC', role: 'pc', model: 'pc_tower', plugs: ['ac'], ports: ['usb1', 'usb2', 'usb3', 'usb4', 'hdmi', 'eth'] },
  // Prints build guides for the experiments on the bench (server/print.js). Needs mains and a USB cable to a PC that is on.
  'printer':        { title: '레이저 프린터 (A4)', role: 'printer', model: 'printer', plugs: ['usb', 'ac'] },
  // What comes out of it. `doc` in its props names the pages in vms/docs. Lies or hangs anywhere.
  'paper':          { title: '인쇄된 가이드', role: 'paper', model: 'paper' },
  // Anything the catalog does not have, described as simple shapes in its props (server/custom.js).
  'custom':         { title: '직접 만든 물건', role: 'prop', kind: 'custom', model: 'custom' },
  'power_barrel':   { title: '전원 어댑터 5V 4A (배럴잭)', role: 'power', model: 'power_adapter', opts: { plug: 'dc-barrel' }, plugs: ['dc', 'ac'] },
  'power_usbc':     { title: '전원 어댑터 5V 5A (USB-C)', role: 'power', model: 'power_adapter', opts: { plug: 'usb-c' }, plugs: ['dc', 'ac'] },
  'monitor':        { title: '24인치 모니터', role: 'display', model: 'monitor', plugs: ['hdmi'] },
  'monitor_small':  { title: '7인치 HDMI 디스플레이', role: 'display', model: 'monitor_small', plugs: ['hdmi'] },
  'keyboard':       { title: 'USB 키보드', role: 'usb-kbd', model: 'keyboard', plugs: ['usb'] },
  'mouse':          { title: 'USB 마우스', role: 'usb-mouse', model: 'mouse', plugs: ['usb'] },
  'usb_camera':     { title: 'USB 웹캠', role: 'usb-camera', model: 'usb_camera', plugs: ['usb'] },
  'usb_drive':      { title: 'USB 메모리', role: 'usb-storage', model: 'usb_drive', plugs: ['self'] },
  'usb_hub':        { title: 'USB 허브 (4포트)', role: 'usb-hub', model: 'usb_hub', plugs: ['usb'], ports: ['h1', 'h2', 'h3', 'h4'] },
  // A second video output for a board with one HDMI socket: the monitor plugged into it extends the desktop.
  'usb_display':    { title: 'USB-HDMI 어댑터 (보조 모니터)', role: 'usb-display', model: 'usb_display', plugs: ['usb'], ports: ['hdmi'] },
  'csi_camera':     { title: 'CSI 카메라 (IMX219)', role: 'csi-camera', model: 'csi_camera', plugs: ['csi'] },
  'wifi_dongle':    { title: 'USB Wi-Fi 동글', role: 'usb-wifi', model: 'usb_wifi_dongle', plugs: ['self'] },
  'bt_dongle':      { title: 'USB 블루투스 동글', role: 'usb-bt', model: 'usb_bt_dongle', plugs: ['self'] },
  'serial_cable':   { title: 'USB 시리얼 케이블 (보드↔보드)', role: 'serial-cable', plugs: ['a', 'b'], cable: { plug: 'usb-a', length: 1.0, color: 0x8a8f98 } },
  'eth_cable':      { title: '랜 케이블 1 m', role: 'eth-cable', plugs: ['a', 'b'], cable: { plug: 'rj45', length: 1.0, color: 0x2f6fd0 } },
  'eth_cable_short':{ title: '랜 케이블 0.3 m', role: 'eth-cable', plugs: ['a', 'b'], cable: { plug: 'rj45', length: 0.3, color: 0xe0b020 } },
  'eth_cable_long': { title: '랜 케이블 2 m', role: 'eth-cable', plugs: ['a', 'b'], cable: { plug: 'rj45', length: 2.0, color: 0x9aa0a8 } },
  // Modules for the 40-pin header. `kind` is the part; `addr` its I2C address.
  'sensor_bme280':  { title: 'BME280 온습도·기압 센서', role: 'sensor', model: 'sensor', opts: { kind: 'bme280' }, kind: 'bme280', addr: 0x76, plugs: ['lead'] },
  'sensor_mpu6050': { title: 'MPU6050 6축 IMU', role: 'sensor', model: 'sensor', opts: { kind: 'mpu6050' }, kind: 'mpu6050', addr: 0x68, plugs: ['lead'] },
  // `gpio`: the module is one GPIO line, driven by the board ('out') or read by it ('in').
  'sensor_led':     { title: 'LED 모듈', role: 'sensor', model: 'sensor', opts: { kind: 'led' }, kind: 'led', gpio: 'out', plugs: ['lead'] },
  'sensor_button':  { title: '푸시 버튼 모듈', role: 'sensor', model: 'sensor', opts: { kind: 'button' }, kind: 'button', gpio: 'in', plugs: ['lead'] },
  'sensor_buzzer':  { title: '부저 모듈', role: 'sensor', model: 'sensor', opts: { kind: 'buzzer' }, kind: 'buzzer', gpio: 'out', plugs: ['lead'] },
  'sensor_relay':   { title: '릴레이 모듈 (1채널)', role: 'sensor', model: 'sensor', opts: { kind: 'relay' }, kind: 'relay', gpio: 'out', plugs: ['lead'] },
  // Parts driven through the GPIO library (Jetson.GPIO / Hobot.GPIO / RPi.GPIO) on their header pins.
  'sensor_hcsr04':  { title: 'HC-SR04 초음파 거리 센서', role: 'sensor', model: 'sensor', opts: { kind: 'hcsr04' }, kind: 'hcsr04', plugs: ['lead'] },
  'sensor_servo':   { title: 'SG90 서보 모터', role: 'sensor', model: 'sensor', opts: { kind: 'servo_sg90' }, kind: 'servo_sg90', plugs: ['lead'] },
  'sensor_oled':    { title: '0.96인치 OLED (SSD1306)', role: 'sensor', model: 'sensor', opts: { kind: 'oled_ssd1306' }, kind: 'oled_ssd1306', addr: 0x3c, plugs: ['lead'] },
  'sensor_pir':     { title: 'PIR 동작 감지 센서', role: 'sensor', model: 'sensor', opts: { kind: 'pir' }, kind: 'pir', gpio: 'in', plugs: ['lead'] },
  // AgileX PiPER arm, clamped to a desk edge. Its CAN lead ends in a USB-CAN adapter (can0 on the board); power is its own 24 V supply.
  'piper_arm':      { title: 'AgileX PiPER 로봇팔 (6축 + 그리퍼)', role: 'usb-can', kind: 'piper', model: 'piper', plugs: ['can', 'ac'] },
  // A webcam on a stand, looking straight down at the desk in front of an arm. Its picture is drawn by the server (`view: 'server'`).
  'cam_stand':      { title: '오버헤드 카메라 (거치대)', role: 'usb-camera', model: 'cam_stand', view: 'server', plugs: ['usb'] },
  'block':          { title: '집기용 블록 (3 cm)', role: 'prop', kind: 'block', model: 'block' },
  'drop_zone':      { title: '놓는 자리 표시', role: 'prop', kind: 'zone', model: 'drop_zone' },
  'placard':        { title: '실험 이름표', role: 'label', model: 'placard' },
  // The building's network socket: a router whose WAN port is cabled to it has internet.
  'wall_jack':      { title: '인터넷 단자 (ISP 회선)', role: 'isp', model: 'wall_jack', ports: ['net'] },
  'router':         { title: 'Wi-Fi 공유기', role: 'router', model: 'router', ports: ['lan1', 'lan2', 'lan3', 'lan4', 'wan'] },
  'ethernet_switch':{ title: '5포트 스위칭 허브', role: 'switch', model: 'ethernet_switch', ports: ['p1', 'p2', 'p3', 'p4', 'p5'] },
};

// Rough outer sizes (x, y, z in metres) of things on the desk, for the physics: blocks and arms bump into them.
// The browser reports the exact sizes of the models it has built; these are used until it does.
export const SIZES = {
  'jetson-nano': [0.1, 0.03, 0.08], 'rdk-x5': [0.057, 0.021, 0.09], monitor: [0.54, 0.42, 0.18], monitor_small: [0.17, 0.12, 0.06],
  keyboard: [0.44, 0.03, 0.14], mouse: [0.06, 0.035, 0.11], power_strip: [0.29, 0.04, 0.06], power_strip6: [0.4, 0.04, 0.06],
  pc_tower: [0.2, 0.42, 0.42], router: [0.2, 0.04, 0.13], ethernet_switch: [0.16, 0.03, 0.1], usb_hub: [0.1, 0.02, 0.04], usb_display: [0.07, 0.015, 0.03],
  printer: [0.4, 0.26, 0.41], paper: [0.21, 0.002, 0.297], power_barrel: [0.06, 0.035, 0.1], power_usbc: [0.06, 0.035, 0.1], usb_camera: [0.08, 0.06, 0.05], placard: [0.12, 0.05, 0.03], wall_jack: [0.09, 0.09, 0.03],
};
