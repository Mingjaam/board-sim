// D-Robotics RDK X5. Geometry is the manufacturer's own PCB STEP export
// (RDK_X5_LPDDR4_4266MHz_V1P0_pcb.stp, archive.d-robotics.cc), converted by
// tools/build_rdk_x5.py, so outline, heights and every connector position are
// the real ones. Colours are assigned by us (the STEP has none). Port and part
// descriptions follow the official datasheet (V1.1, 2025-05) interface table.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// CAD millimetres (x: 85 mm side, y: 56 mm side, z up, PCB top = 0) -> model metres.
const P = (x, y, z) => [-(y - 28) / 1000, (z + 4.5) / 1000, -(x - 42.5) / 1000];
const D = (dx, dy, dz) => [-dy || 0, dz || 0, -dx || 0];

const PARTS = {
  pcb: ['메인 PCB', '85 x 56 mm 다층 기판. 라즈베리 파이와 같은 크기·나사 구멍 배치여서 같은 케이스와 HAT 보드를 쓸 수 있습니다.'],
  soc: ['Sunrise 5 SoC', '보드의 두뇌. Cortex-A55 8코어 CPU(1.5 GHz), 10 TOPS BPU(신경망 가속기), 32 GFLOPS GPU가 한 칩에 들어 있습니다.'],
  ram: ['LPDDR4 메모리', '4 GB 또는 8 GB 주 기억장치. 실행 중인 프로그램과 모델 가중치가 올라갑니다.'],
  wifi_module: ['Wi-Fi 6 / Bluetooth 5.4 모듈', '2.4/5 GHz 무선랜과 블루투스를 담당하는 무선 모듈. 금속 캔은 전파 간섭을 막는 차폐입니다.'],
  wifi_antenna: ['온보드 안테나', 'Wi-Fi·블루투스 전파를 송수신하는 칩 안테나. 옆의 IPEX 단자로 외부 안테나를 달 수도 있습니다.'],
  usb_stack_a: ['USB 3.0 Type-A (2단)', '키보드·마우스·웹캠·USB 메모리 등을 꽂는 호스트 포트 2개.'],
  usb_stack_b: ['USB 3.0 Type-A (2단)', '키보드·마우스·웹캠·USB 메모리 등을 꽂는 호스트 포트 2개.'],
  rj45: ['기가비트 이더넷 (RJ45)', '유선랜 포트. 10/100/1000 Mbps를 지원하고 PoE 모듈을 달면 랜선으로 전원도 받습니다.'],
  hdmi: ['HDMI Type-A', '모니터 연결용 영상 출력. 최대 1080p 60fps.'],
  audio: ['3.5mm 오디오 잭', '이어폰·마이크 겸용 4극 단자. 음성 입출력에 씁니다.'],
  usbc_power: ['전원 입력 (USB Type-C)', '5V 5A 전원을 받는 단자. 여기에 어댑터를 꽂아야 보드가 켜집니다.'],
  usbc_device: ['USB 2.0 Type-C (디바이스)', 'PC에 연결해 이미지 플래싱(fastboot)이나 ADB에 쓰는 디바이스 포트. 전원 입력용이 아닙니다.'],
  micro_usb: ['디버그 UART (Micro-USB)', 'PC에 연결하면 시리얼 콘솔이 됩니다. 화면이 없어도 부팅 로그를 보고 로그인할 수 있습니다.'],
  csi0: ['MIPI CSI 카메라 커넥터 1', '4-lane MIPI CSI-2 카메라 모듈을 리본 케이블로 연결합니다.'],
  csi1: ['MIPI CSI 카메라 커넥터 2', '두 번째 카메라용. 두 개를 함께 쓰면 스테레오 카메라가 됩니다.'],
  dsi: ['MIPI DSI 디스플레이 커넥터', '기판 아랫면에 있는 LCD 패널용 4-lane 커넥터.'],
  microsd: ['microSD 슬롯', '기판 아랫면. OS가 담긴 microSD 카드를 꽂는 곳으로, 카드가 없으면 부팅되지 않습니다.'],
  header40: ['40핀 확장 헤더', 'GPIO 28개와 I2C·SPI·UART·PWM·I2S, 3.3V/5V 전원 핀. 센서와 모터 드라이버를 연결합니다.'],
  can: ['CAN FD 커넥터', '차량·로봇용 CAN 버스 연결 단자.'],
  can_term_jumper: ['CAN 종단저항 점퍼', '점퍼를 꽂으면 CAN 버스 끝단용 120Ω 종단저항이 연결됩니다.'],
  poe_header: ['PoE 헤더', 'PoE 모듈을 얹는 4핀 헤더. 랜선으로 들어온 전원을 보드로 넘겨줍니다.'],
  rtc_conn: ['RTC 배터리 커넥터', '전원이 꺼져도 시계가 가도록 코인 배터리를 연결합니다.'],
  misc_ic: ['IC 칩', '전원 관리(PMIC), 이더넷 PHY, USB 허브, 오디오 코덱 등 주변 회로용 반도체.'],
  misc_mlcc: ['적층 세라믹 콘덴서', '전원 잡음을 걸러 각 칩에 안정된 전압을 공급합니다.'],
  misc_chip_r: ['칩 저항', '전류 제한, 풀업/풀다운 등 신호 레벨을 맞춥니다.'],
  misc_inductor: ['인덕터·수정 발진자', '전압 변환 회로의 코일과 기준 클럭을 만드는 부품.'],
};

const USB_DESC = 'USB 3.0 호스트 포트. 키보드, 마우스, 웹캠, USB 메모리 등을 꽂습니다.';
const PORTS = [
  { id: 'usb1', type: 'usb-a', label: 'USB 3.0 ①', desc: USB_DESC, pos: P(87.94, 29.21, 12.65), dir: D(1, 0, 0), up: D(0, 0, 1) },
  { id: 'usb2', type: 'usb-a', label: 'USB 3.0 ②', desc: USB_DESC, pos: P(87.94, 29.21, 4.15), dir: D(1, 0, 0), up: D(0, 0, 1) },
  { id: 'usb3', type: 'usb-a', label: 'USB 3.0 ③', desc: USB_DESC, pos: P(87.94, 47.17, 12.65), dir: D(1, 0, 0), up: D(0, 0, 1) },
  { id: 'usb4', type: 'usb-a', label: 'USB 3.0 ④', desc: USB_DESC, pos: P(87.94, 47.17, 4.15), dir: D(1, 0, 0), up: D(0, 0, 1) },
  { id: 'eth', type: 'rj45', label: '이더넷', desc: '기가비트 유선랜. 랜 케이블로 공유기·스위치·다른 보드와 연결합니다.', pos: P(88.22, 10.19, 5.8), dir: D(1, 0, 0), up: D(0, 0, -1) },
  { id: 'hdmi', type: 'hdmi', label: 'HDMI', desc: '모니터로 화면을 내보냅니다 (최대 1080p60).', pos: P(-2.27, 41.5, 3.3), dir: D(-1, 0, 0), up: D(0, 0, 1) },
  { id: 'audio', type: 'audio35', label: '오디오', desc: '3.5mm 이어폰/마이크 단자.', pos: P(-2.12, 27.69, 2.4), dir: D(-1, 0, 0), up: D(0, 0, 1) },
  { id: 'power', type: 'usb-c', label: '전원 (5V 5A)', desc: '전원 어댑터를 꽂는 USB-C 단자. 꽂으면 보드가 켜집니다.', pos: P(11.18, -1.19, 1.6), dir: D(0, -1, 0), up: D(0, 0, 1) },
  { id: 'usbc_device', type: 'usb-c', label: 'USB-C (디바이스)', desc: 'PC와 연결하는 USB 2.0 디바이스 포트. 전원 입력은 안 됩니다.', pos: P(25.78, -1.19, 1.6), dir: D(0, -1, 0), up: D(0, 0, 1) },
  { id: 'micro_usb', type: 'usb-micro-b', label: '디버그 UART', desc: 'PC에 연결하면 시리얼 콘솔로 쓸 수 있습니다.', pos: P(38.46, -1.22, 1.25), dir: D(0, -1, 0), up: D(0, 0, 1) },
  { id: 'csi0', type: 'csi', label: '카메라 1', desc: 'MIPI CSI-2 카메라 리본 케이블을 꽂습니다.', pos: P(48.77, 8.38, 4.5), dir: D(0, 0, 1), up: D(1, 0, 0) },
  { id: 'csi1', type: 'csi', label: '카메라 2', desc: 'MIPI CSI-2 카메라 리본 케이블을 꽂습니다.', pos: P(55.12, 8.38, 4.5), dir: D(0, 0, 1), up: D(1, 0, 0) },
  { id: 'microsd', type: 'microsd', label: 'microSD', desc: 'OS가 담긴 microSD 카드를 꽂습니다. 없으면 부팅되지 않습니다.', pos: P(2.03, 26.16, -2.35), dir: D(-1, 0, 0), up: D(0, 0, -1) },
  { id: 'gpio', type: 'gpio40', label: '40핀 헤더', desc: 'GPIO·I2C·SPI·UART·PWM 확장 핀.', pos: P(32.5, 52.48, 10.6), dir: D(0, 0, 1), up: D(0, 1, 0) },
  { id: 'can', type: 'can', label: 'CAN FD', desc: 'CAN 버스 연결 단자.', pos: P(67.36, 53.64, 4.4), dir: D(0, 0, 1), up: D(0, 1, 0) },
];

// 2x20, 2.54 mm pitch. Numbering follows the Raspberry Pi layout the board is
// compatible with: pin 1 at the end away from the USB ports, odd pins on the
// inner row. (Position of pin 1 is taken from that convention, not from CAD.)
function gpioPins() {
  const pins = {};
  for (let n = 1; n <= 40; n++) {
    const col = Math.floor((n - 1) / 2);
    pins[n] = P(8.37 + col * 2.54, n % 2 ? 51.21 : 53.75, 10.6);
  }
  return pins;
}

let template, loading;

/** Start fetching the scanned model (called as soon as a bench is known to contain this board). */
export function preload() {
  return loading ||= new GLTFLoader().loadAsync(new URL('./glb/rdk_x5.glb', import.meta.url).href).then(gltf => {
    template = gltf.scene;
    template.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
    });
  }, err => { loading = null; throw err; });
}

export async function build() {
  if (!template) await preload();
  const group = new THREE.Group();
  const model = template.clone(true);
  group.add(model);
  model.traverse(o => {
    const id = (o.name || '').split('__')[0];
    if (PARTS[id]) o.userData.part = { id, name: PARTS[id][0], desc: PARTS[id][1] };
  });

  // Power LED (not in the CAD export): small indicator next to the power input.
  const led = new THREE.Mesh(
    new THREE.BoxGeometry(0.0010, 0.0005, 0.0016),
    new THREE.MeshStandardMaterial({ color: 0x113311, emissive: 0x00ff44, emissiveIntensity: 0 }),
  );
  led.position.set(...P(18.5, 9.6, 0.25));
  led.userData.part = { id: 'power_led', name: '전원 LED', desc: '전원이 들어오면 켜집니다.' };
  group.add(led);

  group.userData = {
    kind: 'board', boardType: 'rdk-x5',
    size: { x: 0.0572, y: 0.0207, z: 0.0905 },
    ports: PORTS.map(p => ({ ...p })),
    gpioPins: gpioPins(),
    led,
  };
  return group;
}
