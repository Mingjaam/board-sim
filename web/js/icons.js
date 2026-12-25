// Line icons (24 x 24, drawn with a stroke) shared by both screens. unity/tools/export-icons.mjs turns them into
// white PNGs for the Unity app: run it after changing this file.
export const ICONS = {
  board: 'M5 5h14v14H5zM9 9h6v6H9zM9 5V2.5M15 5V2.5M9 21.5V19M15 21.5V19M5 9H2.5M5 15H2.5M21.5 9H19M21.5 15H19',
  bolt: 'M13 2.5 5 13.5h6l-1 8 8-11h-6z',
  power: 'M12 3v8M6.8 6.5a8 8 0 1 0 10.4 0',
  plug: 'M9 2.5v5M15 2.5v5M6 7.5h12v3a6 6 0 0 1-12 0zM12 16.5v5',
  unplug: 'M9 2.5v5M15 2.5v5M6 7.5h12v3a6 6 0 0 1-12 0zM3 21 21 3',
  screen: 'M3 4h18v12H3zM12 16v4M8 20h8',
  pc: 'M6 2.5h12v19H6zM9.5 6.5h5M9.5 10h5M12 16.5v.1',
  terminal: 'M3 4h18v16H3zM7 9l3 3-3 3M12.5 15H17',
  gauge: 'M4.2 18a9.5 9.5 0 1 1 15.6 0M12 14l4-5M12 14v.1',
  print: 'M7 8V3h10v5M7 17H3.5V8h17v9H17M7 14h10v7H7z',
  focus: 'M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  copy: 'M8 8h12v12H8zM16 8V4H4v12h4',
  trash: 'M4 6.5h16M9 6.5V3.5h6v3M6.5 6.5l1 14h9l1-14M10 10.5v6M14 10.5v6',
  net: 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4',
  wifi: 'M2.5 9a14 14 0 0 1 19 0M5.8 12.7a9 9 0 0 1 12.4 0M9 16.2a4.5 4.5 0 0 1 6 0M12 19.5v.1',
  bt: 'M7 7.5l10 9-5 4.5V3l5 4.5-10 9',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3.5 3.5 3.5 14.5 0 18M12 3c-3.5 3.5-3.5 14.5 0 18',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3zM12 9.500a3.7 3.7 0 1 0 0 7.4 3.7 3.7 0 0 0 0-7.400z',
  sensor: 'M12 10.500a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM8 16a5.6 5.6 0 0 1 0-8M16 8a5.6 5.6 0 0 1 0 8M5 19a10 10 0 0 1 0-14M19 5a10 10 0 0 1 0 14',
  sd: 'M6 3h9l4 4v14H6zM10 3v4M13 3v4',
  usb: 'M12 21V4M9 7l3-4 3 4M12 17l-5-3v-3M12 14l5-3V8.500M12 21v.1',
  arm: 'M4 21h8M8 21v-5l7-6-4-5M15 10a1.5 1.5 0 1 0 .1 0M11 5l4-2M11 5l-1-3',
  tag: 'M3 6h18v10H3zM7 20h10M7 11h10',
  cube: 'M12 2.500l8.5 4.700v9.600L12 21.500l-8.5-4.700V7.200zM3.5 7.200l8.5 4.7 8.5-4.700M12 12v9.5',
  keyboard: 'M2.5 6h19v12h-19zM6 10h.1M10 10h.1M14 10h.1M18 10h.1M7.5 14h9',
  mouse: 'M12 2.500a6 6 0 0 0-6 6v7a6 6 0 0 0 12 0v-7a6 6 0 0 0-6-6zM12 6v4',
  paper: 'M6 2.500h8l4 4v15H6zM9 11h6M9 14.500h6M9 18h4',
  rotate: 'M20 12a8 8 0 1 1-2.5-5.800M20 3v5h-5',
  undo: 'M8 4 3.5 8.5 8 13M4 8.500h10a6 6 0 0 1 0 12H9',
  redo: 'M16 4l4.5 4.500L16 13M20 8.500H10a6 6 0 0 0 0 12h5',
  layout: 'M3 4h18v16H3zM3 10h18M10 10v10',
  tidy: 'M3 6h6v12h6V6h6M3 6v.1M21 6v.1',
  help: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.5 9.500a2.5 2.5 0 1 1 3.6 2.300c-.8.4-1.1.9-1.1 1.700M12 17v.1',
  home: 'M3.5 11.5 12 4l8.5 7.500M6 10v10h12V10',
  top: 'M12 3v11M7.5 9.5 12 14l4.5-4.500M4 20h16',
  front: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.500a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  plus: 'M12 5v14M5 12h14',
  play: 'M7 4.500v15l12-7.500z',
  stop: 'M6 6h12v12H6z',
  hand: 'M8 12V5.500a1.5 1.5 0 0 1 3 0V11M11 10.500v-6a1.5 1.5 0 0 1 3 0V11M14 11V6.500a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7c-2.5 0-4-1.5-5.5-4L3 13.500c1-1.5 2.5-1 3.5 0L8 15',
  download: 'M12 3v12M7 10.500l5 5 5-5M4 20.500h16',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2.500M12 19.500V22M2 12h2.500M19.5 12H22M5 5l1.7 1.700M17.3 17.3 19 19M5 19l1.7-1.700M17.3 6.7 19 5',
  chip: 'M4 12h3l2-6 4 13 3-9 1.5 2H20',
  warn: 'M12 3 2 20.500h20zM12 10v5M12 17.800v.1',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.700l1-1',
};
export const icon = name => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name] || ICONS.cube}"/></svg>`;

/** What an object's icon is, and the colour of its family: [icon, colour, family]. */
export function face(e) {
  const p = e.per || {};
  if (e.board) return ['board', '#5eead4', '보드'];
  return ({
    bootdisk: ['sd', '#5eead4', '저장장치'], 'usb-storage': ['usb', '#5eead4', '저장장치'],
    'power-strip': ['bolt', '#fbbf24', '전원'], power: ['bolt', '#fbbf24', '전원'],
    display: ['screen', '#a5b4fc', '화면'], 'usb-display': ['screen', '#a5b4fc', '화면'], pc: ['pc', '#a5b4fc', 'PC'],
    'usb-kbd': ['keyboard', '#cbd5e1', '입력 장치'], 'usb-mouse': ['mouse', '#cbd5e1', '입력 장치'], 'usb-hub': ['usb', '#cbd5e1', 'USB'],
    'usb-camera': ['camera', '#f0abfc', '카메라'], 'csi-camera': ['camera', '#f0abfc', '카메라'],
    'eth-cable': ['net', '#7dd3fc', '네트워크'], switch: ['net', '#7dd3fc', '네트워크'], router: ['wifi', '#7dd3fc', '네트워크'], isp: ['globe', '#7dd3fc', '네트워크'],
    'usb-wifi': ['wifi', '#7dd3fc', '네트워크'], 'usb-bt': ['bt', '#7dd3fc', '네트워크'], 'serial-cable': ['link', '#7dd3fc', '통신'],
    sensor: ['sensor', '#fda4af', '센서·모듈'], 'usb-can': ['arm', '#fdba74', '로봇팔'], printer: ['print', '#cbd5e1', '인쇄'], paper: ['paper', '#cbd5e1', '인쇄'],
    label: ['tag', '#cbd5e1', '이름표'],
  })[p.role] || ['cube', '#cbd5e1', '물건'];
}
