# 보드 실험실 (board_sim)

브라우저 3D 작업대에서 보드(Jetson Nano, RDK X5)에 케이블을 꽂으면 실제 ARM64 Ubuntu가 QEMU로 부팅되는 가상 실험실이다. 사용자는 화면 안의 좁은 채팅창으로 요청한다. 한국어로 짧게 답하고, 표는 쓰지 않는다(채팅창이 표를 그리지 못한다). 목록과 `코드`만 쓴다.

**여러 명이 서버 한 대를 같이 쓴다.** 코드를 고치거나 서버에 올리기 전에 `CONTRIBUTING.md`(협업 규칙)를 읽는다: 올리기 전에 최신 main 받기, 재시작은 합의 후, 웹·Unity 차이는 `unity/PARITY.md`에 기록.

## 서버는 다른 기기에서 돈다 (`tools/remote.json` 이 있을 때)

- 실험실 서버와 보드는 리눅스 PC(ssh 호스트 `5090`, 폴더 `~/board_sim`)에서 돈다. 이 PC의 이 폴더는 코드 원본이다.
- `node tools/lab.mjs ...` 는 자동으로 그 서버에 명령한다. 평소와 똑같이 쓴다.
- 코드를 고친 뒤에는 반드시 `node tools/sync.mjs` 로 올린다 (ssh로 복사). 올리지 않으면 사용자 화면에 반영되지 않는다.
- `server/` 를 고쳤으면 서버 재시작이 필요하다: `node tools/sync.mjs --restart`. 재시작하면 켜져 있던 보드가 전부 꺼졌다가 다시 부팅하므로(멀티탭 스위치 상태가 유지되어 스스로 켜지고, 자동 실험도 다시 시작한다. 2~3분), 사용자가 재시작해도 된다고 말했을 때만 쓴다. 아니면 올리기만 하고 재시작이 필요하다고 알린다.
- `images/`, `vms/` (OS 이미지, SD 카드, 배치)는 서버 쪽에만 최신이 있다. 이 PC의 것은 옮기기 전 사본이다.
- 사용자는 Tailscale 주소 `http://100.126.218.43:8088` 로 접속한다.
- 휴대폰(터치가 주 입력이고 화면이 작은 기기, 또는 주소 끝에 `?viewer=1`)에서는 보기 전용이다(`web/js/mobile.js`): 왼쪽 스틱으로 걷고, 화면을 끌어 둘러보고, ▲▼로 높이를 바꾸고, 물체를 누르면 정보 카드만 나온다. 편집 도구·채팅은 숨겨지고, 그 연결은 서버도 변경 명령을 거부한다(`?viewer=0`으로 끌 수 있으니 보안 장치는 아니다).

## 사용자가 배치·실험을 부탁하면

마우스 대신 `node tools/lab.mjs`로 직접 한다. 사용자의 화면에는 변경이 바로 보인다.

```
node tools/lab.mjs state                      # 현재 물체·연결·보드 상태 (먼저 이것부터)
node tools/lab.mjs types                      # 추가할 수 있는 종류와 플러그/포트 이름
node tools/lab.mjs add <type> [x z] [rotDeg] [--image jetson-nano|rdk-x5]   # 새 id 출력
node tools/lab.mjs move <id> <x> <z> [rotDeg]
node tools/lab.mjs remove <id>
node tools/lab.mjs connect <물체>:<플러그> <물체>:<포트>
node tools/lab.mjs disconnect <물체>:<플러그>
node tools/lab.mjs switch <멀티탭id> on|off
node tools/lab.mjs wait <보드> [running] [초]
node tools/lab.mjs exec <보드> <셸 명령>       # 보드 OS 안에서 root로 실행, 출력 반환
node tools/lab.mjs serial <보드> [bytes]
node tools/lab.mjs screen <보드> [out.png] [2] # 보드 영상 출력 캡처 (Read로 볼 수 있음, 끝에 2를 붙이면 두 번째 모니터)
node tools/lab.mjs cable <랜케이블id> <지연ms> <손실%>
node tools/lab.mjs camview <카메라id> on|off   # 카메라 영상을 그 보드의 모니터 화면에 표시
node tools/lab.mjs undo | redo                # 배치 변경 되돌리기 / 다시 실행
node tools/lab.mjs layout list | save <이름> | load <이름> | delete <이름>
node tools/lab.mjs wifi <보드> <SSID> [비밀번호]  # 보드를 공유기 Wi-Fi에 접속
node tools/lab.mjs press <버튼id> [ms]         # 버튼 모듈 누르기
node tools/lab.mjs set <id> <속성> <값>         # 예: set sensorbme2801 temp 31.5, set router1 ssid MyLab
node tools/lab.mjs gui <보드> on|off           # 보드 화면을 데스크톱(GUI) / 텍스트 콘솔로
node tools/lab.mjs accel <보드> on|off         # 추론 가속기 (실물의 GPU/BPU 자리, 서버의 GPU가 대신 계산)
node tools/lab.mjs exp <보드> <yolo|circuit|robot|piper|net-server|net-client|off> [상대 호스트이름]   # 보드가 부팅 후 스스로 돌리는 실험
node tools/lab.mjs add placard <x z> [rotDeg] --text <제목> [설명]   # 실험 이름표
node tools/lab.mjs arm <로봇팔id> <install|status|home|disable|teach|look|calib|expert|run>   # 팔이 연결된 보드에서 로봇팔 프로그램 실행
node tools/lab.mjs bench <보드>                # 속도 측정 (CPU·메모리·저장장치·실수 연산·YOLO), 1~2분
node tools/lab.mjs bench list                  # 이전 측정 기록
node tools/lab.mjs time <보드> <셸 명령>        # 명령 하나의 실행 시간·CPU 시간·메모리
```

### 실험 세트를 구성해 달라고 하면

```
node tools/lab.mjs kit list                    # 준비된 실험 세트 (버튼·LED, 온습도, 거리+서보, YOLO, 네트워크, 인터넷 센서)
node tools/lab.mjs kit <세트> [x z]             # 부품·배선·자동 실험까지 한 번에. 좌표를 빼면 빈자리를 찾는다. undo 한 번으로 되돌아간다
```

- 목록에 맞는 것이 있으면 그것을 쓴다. 조금 다르면 세트를 놓은 뒤 `add`·`connect`·`set`으로 고친다. 맞는 것이 없으면 부품을 하나씩 놓아 구성하고 `placard`로 이름을 붙인다(가이드의 제목이 된다). 자주 쓸 만하면 `server/kits.js`에 세트를 더하자고 제안한다(서버 재시작 필요).
- "빈 자리가 없습니다"가 나오면 마음대로 치우지 않는다. 지금 배치를 `layout save`로 저장하고 어떤 실험을 치울지 사용자에게 묻는다.
- 화면에서는 부품이 하나씩 놓이고 선이 하나씩 꽂힌다(`web/js/assemble.js`). 부품을 하나씩 놓아 구성할 때도 `add`한 뒤 바로 `connect`하면 같은 순서로 보인다.
- 놓은 뒤 `wait <보드> running 180`으로 켜지는지 확인하고 알린다.

### 없는 물건을 추가해 달라고 하면

1. 카탈로그(`types`)에 있으면 `add`.
2. 없고 모양만 있으면 되는 물건(화분, 상자, 컵, 거치대…)은 코드를 고치지 말고 `make`로 만든다. 바로 화면에 나오고 재시작도 필요 없다.

```
node tools/lab.mjs make '{"name":"화분","desc":"…","parts":[{"shape":"cylinder","size":[0.07,0.06,0.07],"pos":[0,0.03,0],"color":"#b5653a"}, …]}' <x> <z> [rotDeg]
node tools/lab.mjs set <id> parts '[…]'        # 만든 물건 고치기 (name, desc, parts)
```

- `shape`: box, cylinder, cone, sphere, torus(눕힌 고리, y가 두께), capsule, text(+Z를 보는 글자, `text`에 내용). `size`는 [폭, 높이, 깊이] m, `pos`는 도형 가운데 [x, y, z] m (책상 면이 y 0, 앞이 +z), `rot`은 도 단위. 그 밖에 `color` "#rrggbb", `metal`·`rough`·`clear`(투명) 0~1, `glow` 0~8. 도형 160개까지.
- 실물 크기로, 도형을 충분히 써서 알아볼 수 있게 만든다. 도형끼리 같은 면에 겹치면 깜빡이므로 1 mm쯤 어긋나게 한다.
3. 보드와 통신하는 새 부품(새 센서 등)은 코드가 필요하다. 아래 "코드 수정을 부탁하면"과 `CONTRIBUTING.md`의 순서를 따르고, 서버 재시작은 사용자 허락을 받은 뒤에 한다.

### 가이드를 인쇄해 달라고 하면

책상 위 실험을 실물로 만들기 위한 A4 문서(준비물·센서 배선·케이블·설치 순서·프로그램·확인·문제 해결)를 프린터가 뽑는다. 내용은 지금 책상의 부품과 배선에서 자동으로 만들어진다.

```
node tools/lab.mjs guides                      # 인쇄할 수 있는 실험과 프린터 상태
node tools/lab.mjs print <보드id> ['{"goal":"…","steps":[{"t":"제목","d":"설명","warn":"주의"}],"cautions":["…"],"checks":["…"],"code":[{"t":"제목","code":"…"}]}']
```

- 뒤의 JSON은 덧붙일 내용이다(없어도 된다). 사용자가 목적을 따로 말했거나 세트에 없는 구성이면 채운다. 실물에서 해 보지 않은 것을 되는 것처럼 쓰지 않고, 가격·품번은 지어내지 않는다.
- 프린터가 없으면 `kit printer`(PC 옆에 놓고 연결까지). 프린터는 켜진 멀티탭과 켜진 PC의 USB에 꽂혀 있어야 한다.
- 쪽 그림은 열려 있는 웹 화면이 그린다. 웹 화면이 하나도 없으면 인쇄되지 않는다(Unity 앱만으로는 안 됨).
- 나온 종이(`paper`)는 더블클릭하면 읽고 PDF로 저장한다. 책상·바닥·물건 위에 놓거나 벽에 붙일 수 있다.

### 규칙 (실물과 같다)

- 보드가 켜지려면 세 가지가 모두 필요하다: ① 그 보드용 OS가 든 `microsd`가 `microsd` 포트에 ② 전원 어댑터의 `dc` 플러그가 보드 전원 포트에 ③ 어댑터의 `ac` 플러그가 켜진 멀티탭(`power_strip`) 콘센트 `o1`~`o4`에.
- 전원 어댑터: Jetson Nano는 `power_barrel` → 포트 `dc`, RDK X5는 `power_usbc` → 포트 `power`.
- microSD는 `add microsd --image <보드종류>`로 만든다. 플러그 이름은 `self`.
- 보드 포트: `usb1`~`usb4`, `hdmi`(Jetson은 `dp`도), `eth`, `microsd`.
- 주변기기 플러그: 모니터 `hdmi`, 키보드·마우스·웹캠 `usb`, USB 메모리 `self`, 랜 케이블 `a`·`b`.
- 랜: 보드끼리 직결하거나 `ethernet_switch`(`p1`~`p5`), `router`(`lan1`~`lan4`, DHCP 192.168.0.x)를 거친다. 직결하면 링크로컬 주소가 잡히고 `<호스트이름>.local`로 서로 찾는다.
- USB 허브 `usb_hub`: 플러그 `usb`를 보드에, 장치를 허브 포트 `h1`~`h4`에 꽂는다.
- Wi-Fi: RDK X5는 내장, Jetson Nano는 `wifi_dongle`(플러그 `self`)을 USB에 꽂아야 `wlan0`이 생긴다. 공유기의 `ssid`/`psk` 속성이 Wi-Fi 이름과 비밀번호(기본 BoardLab / boardlab1234). `wifi` 명령으로 접속하면 192.168.0.x 주소를 받는다. 재부팅하면 다시 접속해야 한다.
- 블루투스: RDK X5는 내장, Jetson Nano는 `bt_dongle`. 보드에 `hci0`이 생기고 BLE 검색·연결이 된다 (클래식 블루투스와 페어링은 확인되지 않음).
- 시리얼: `serial_cable`의 `a`, `b`를 두 보드 USB에 꽂으면 양쪽에 `/dev/ttyUSB0`.
- 카메라: `usb_camera`(플러그 `usb`), `csi_camera`(플러그 `csi` → 보드 `csi0`/`csi1`). 둘 다 보드에서 `/dev/videoN`.
- 센서: `sensor_bme280`, `sensor_mpu6050`, `sensor_led`, `sensor_button`의 플러그 `lead`를 보드 포트 `gpio`(40핀 헤더, 여러 개 꽂을 수 있음)에. I2C 센서는 버스 1의 0x76 / 0x68. LED·버튼은 gpiochip `mcp23008`의 줄 번호(물체의 `line` 속성)로 다룬다: `gpioset $(gpiodetect | grep mcp23008 | cut -d' ' -f1) 0=1`. 센서 값은 `set <id> temp|hum|pres|tilt <값>`.
- GPIO 한 줄짜리 모듈: 출력 `sensor_led`, `sensor_buzzer`(화면에서 소리 남), `sensor_relay` / 입력 `sensor_button`, `sensor_pir`. 모두 LED·버튼과 같은 방식(줄 번호 `line`, `press`로 입력).
- 워크스테이션 PC `pc_tower`: 플러그 `ac`를 멀티탭에 꽂으면 켜진다. 포트 `usb1`~`usb4`, `hdmi`(모니터의 `hdmi` 플러그를 여기에), `eth`. 랜으로 이어진(공유기·스위치·직결·Wi-Fi 경유) 보드에 화면 안 PC 창의 터미널로 SSH 접속하고, `serial_cable` 한쪽을 PC USB에 꽂으면 시리얼 모니터로 보드의 `/dev/ttyUSB0`과 통신한다. 실제 Windows가 아니다. `state`의 `pc` 항목에 켜짐 여부와 닿는 보드가 나온다.
- 멀티탭: `power_strip` 4구(`o1`~`o4`), `power_strip6` 6구(`o1`~`o6`).
- 데스크톱(GUI): `gui <보드> on` 하면 보드 모니터에 LXDE 데스크톱이 뜬다(1분쯤). SD 카드에 데스크톱이 없으면 실험실이 먼저 설치한다(`guest/gui-setup.sh`, 10~20분, 우분투 패키지는 서버를 거쳐 받으므로 공유기가 없어도 된다. `/var/log/boardlab-gui.log`). `exp`를 정하면 `gui`가 같이 켜진다. 바탕화면의 YOLO Detect가 웹캠(`/dev/video0`)으로 물체 인식을 한다(YOLO 앱은 `exp yolo`인 보드에만 설치). 추론은 CPU 에뮬레이션이라 느리다.
- 모니터 두 대: 보드의 영상 출력은 둘이다. Jetson Nano는 `hdmi`와 `dp`, RDK X5는 `hdmi`와 `usb_display`(USB-HDMI 어댑터: 플러그 `usb`를 보드에, 모니터의 `hdmi`를 어댑터 포트 `hdmi`에). 데스크톱이 켜져 있으면 두 번째 모니터가 오른쪽으로 이어진다(각 1280×800, 전체 2560×800). 텍스트 콘솔에서는 두 번째 모니터에 아무것도 나오지 않는다.
- 실험 화면: 데스크톱이 켜진 보드에서는 실험이 창으로 보인다(`guest/exp/common.sh`의 `gui_standard`/`win_view`/`win_term`, 상태판 프로그램 `guest/exp/expview.py`). 위에 상태판(칸·그래프), 아래에 로그 터미널. 로봇팔 실험은 모니터가 둘이면 1번에 카메라 입력(찾은 위치 표시)·상태·그래프, 2번에 소스코드(지금 실행 중인 줄 강조)·로그 터미널·제어 터미널(`piper-ctl`)을 띄우고, 하나면 한 화면에 줄여서 띄운다. 실험이 `/run/exp/view.json`을 쓰면 상태판이 그린다. 데스크톱이 꺼져 있으면 예전처럼 텍스트 콘솔(tty1)에 나온다.
- 자동 실험(`exp` 속성, 스크립트는 `guest/exp/*.sh`): `yolo`(데스크톱에서 YOLO 앱 실행, `gui on` 필요), `circuit`(버튼→LED·부저, PIR→릴레이, BME280·MPU6050 값을 보드 화면에 표시), `net-server`(iperf3 서버 + `/dev/ttyUSB0`로 상태 출력), `net-client`(상대 보드로 ping·iperf3, `expPeer` 속성이 상대 호스트이름). 결과는 보드 화면(데스크톱의 창, 데스크톱이 꺼져 있으면 tty1)과 `/var/log/boardlab-exp.log`. 텍스트 콘솔은 한글을 못 그리므로 로그에 쓰는 글은 영문으로 쓴다(상태판의 글은 한글). 웹의 보드 카드에는 자동 실험 칸 아래에 실험이 도는지·멈췄는지(끝난 코드 `/run/exp.rc`)와 이 로그의 마지막 3줄이 나온다(서버 `lab.expStatus`, 카드가 열려 있을 때만 4초마다 보드에서 읽음).
- 실제 웹캠: 카메라의 `real` 속성이 켜지면 화면을 연 브라우저의 실제 웹캠 영상이 보드로 간다. 브라우저 제약으로 `https://100.126.218.43:8443` (자체 서명 인증서)로 접속했을 때만 된다.
- 인터넷: 보드의 인터넷은 공유기를 거쳐야만 된다. `wall_jack`(인터넷 단자, 포트 `net`)과 공유기의 `wan` 포트를 랜 케이블로 이으면 그 공유기의 LAN·Wi-Fi에 물린 보드가 192.168.x.254를 게이트웨이로 받아 인터넷에 나간다. 연결이 없으면 `apt`·`pip`·`curl`이 실패한다(보드의 `sim0`은 실험실 내부 통로라 인터넷이 막혀 있음). `state`의 보드 `guest.inet`, 공유기 `internet`으로 확인.
- 핀 라이브러리: 보드에서 `import Jetson.GPIO as GPIO`(RDK는 `Hobot.GPIO`, 둘 다 `RPi.GPIO`도 가능)가 실물과 같은 BOARD/BCM 핀 번호로 동작한다(호환 라이브러리 `guest/boardlab_gpio.py`, root로 실행). GPIO 모듈의 핀은 물체의 `pin` 속성(줄 0~7 → 핀 7, 11, 12, 13, 15, 16, 18, 22).
- 라이브러리 전용 부품: `sensor_hcsr04`(초음파, `pins.trig`/`pins.echo`, 거리는 `set <id> dist <cm>`), `sensor_servo`(SG90, `pin`, `GPIO.PWM(pin, 50)` 듀티 2.5~12.5 %가 0~180°), `sensor_oled`(SSD1306, I2C 0x3C, SMBus 쓰기만 지원: `write_byte_data(0x3C, 0x00, 명령)`, `write_i2c_block_data(0x3C, 0x40, 데이터)`). 실험 `robot`이 이 셋을 함께 쓴다.
- 추론 가속: `accel <보드> on` 하면 YOLO 앱·벤치가 추론을 서버의 가속기(`tools/accel.py`, RTX 5090)에 맡긴다. CUDA·TensorRT·BPU API 자체가 생기는 것은 아니다.
- 로봇팔 `piper_arm` (AgileX PiPER, 6축 + 그리퍼): 어디에 놓든 가장 가까운 책상 모서리로 가서 클램프로 고정된다(위치·방향은 서버가 정함, 여러 대 가능). 플러그 `ac`를 켜진 멀티탭에, `can`(CAN-USB)을 보드 USB에 꽂으면 보드에 `can0`(두 번째 어댑터는 `can1`, 보드당 2개까지)이 생긴다. 실물 어댑터처럼 꺼진 상태로 나타나므로 `ip link set can0 up type can bitrate 1000000` 이 필요하다(로봇팔 프로그램은 스스로 한다). 그 뒤 제조사의 `piper_sdk`가 기본 옵션 그대로 동작한다: `C_PiperInterface_V2("can0")`. `arm install`이 SDK·NumPy·OpenCV를 설치한다(Python 3.10 보드는 서버에 받아 둔 설치 파일, 그 외는 PyPI).
  - 팔은 물리 모델이다(`server/piper.js`): 링크 질량·중력·관성·관절 마찰·모터 토크 한계. 모터를 끄거나(`disable`, 전원 차단) 급정지하면 제 무게로 내려앉고, 책상과 그 위 물건에 닿으면 멈춘다. 블록(`block`, 3 cm·16 g)은 물리 엔진(`server/physics.js`, Rapier)으로 밀리고 넘어지고 쌓이고 바닥에 떨어지며, 그리퍼는 정해진 힘까지만 조이고 블록은 손가락 패드의 마찰로 들린다. 블록의 옆면이 손가락과 20~28° 어긋나면 모서리만 물려 놓치므로 프로그램이 각도를 맞춰 잡는다.
  - 지원하는 제어: 관절 이동, 좌표 이동(MOVE P), 직선(MOVE L), 원호(MOVE C), MIT 토크 제어(관절별 kp·kd·토크, 토크는 SDK가 ±8 N·m로 보냄), 손 교시(drag teach: 중력만 받치고 기록 → 재생), 급정지, 마스터-슬레이브(교시 입력 팔 `0xFA` / 동작 출력 팔 `0xFC`), 관절 한계·속도·가속도 설정, 충돌 보호 단계. 두 팔을 한 버스에 묶으려면 한쪽 팔의 `bus` 속성에 다른 팔 id를 넣는다(`set <팔2> bus <팔1>`, 카드의 "버스 공유"): 팔2는 자기 CAN-USB 없이 팔1의 버스를 같이 쓴다.
  - 손으로 움직이기: 팔 카드의 "손으로 잡기"를 켜고 화면을 끌면 그리퍼에 당기는 힘이 걸린다(API `armHand`). 모터가 꺼져 있거나 손 교시·마스터 모드일 때 잘 따라온다.
  - 보드 셸: `piper-ctl status | enable | disable | home | observe | joint j1..j6(도) | pose x y z [rx ry rz](mm, 도) | line … | arc x1 y1 z1 x2 y2 z2 x3 y3 z3 | grip <mm> [힘] | mit <kp> <kd> [초] | mit-free [초] | teach | teach-off | replay | master | slave | stop | resume | shuffle`.
  - 카메라 `cam_stand`(오버헤드 카메라, 플러그 `usb`): 렌즈가 책상 위 62 cm에서 정확히 아래를 본다(약 74 × 56 cm). 영상은 브라우저가 아니라 서버가 그려 보낸다(`server/camrender.js`: 책상·블록·놓는 자리·로봇팔은 모양대로, 그 밖의 물건은 상자). 그래서 화면을 닫아도 보드에 영상이 계속 간다. 팔 앞 30 cm 지점 위에 렌즈가 오도록 거치대를 팔 옆에 세운다(로봇팔 세트가 그렇게 놓는다).
  - 영상·학습: `piper-pick look`(영상에서 블록·놓는 자리 찾기) `| calibrate`(팔이 그리퍼의 초록 점을 여러 위치로 옮기고, 카메라가 그 점을 찾아 투영 행렬을 계산) `| expert [N]`(보정된 카메라로 블록을 찾아 옮김) `| collect [N]`(성공한 시연을 사진과 함께 저장) `| train`(신경망 학습) `| run [N]`(신경망이 사진만 보고 잡을 위치·각도·놓을 위치를 냄, 보정값을 쓰지 않음) `| auto`. 자료는 `/var/lib/boardlab/piper/`(`camera.npz`, `demos/`, `demos.json`, `policy.npz`). 블록 위치를 실험실이 알려 주는 통로는 없다. 매 시도 전에 블록을 놓는 자리에서 꺼내 카메라 안의 임의 위치에 다시 놓는 일은 팔이 한다(`scatter`): 같은 보드의 다른 CAN 버스(`can1`)에 두 번째 팔이 있으면 그 팔이(첫 실행 때 같은 카메라로 따로 보정, `camera-can1.npz`), 없으면 같은 팔이 한다. 블록을 순간이동시키는 `shuffle`은 자동 실험에서 쓰지 않고 `piper-ctl shuffle` 수동 명령으로만 남아 있다(책상에서 떨어진 블록을 올려놓을 때).
  - `block`과 `drop_zone`(놓는 자리)은 카메라에 보이고 팔이 닿는 곳(팔 앞 약 20~42 cm, 좌우 ±24 cm)에 둔다. 가까운 곳은 그리퍼를 수직으로, 40 cm 너머는 바깥으로 기울여 잡는다.
  - 실험 `piper`: 카메라 보정 → 시연 40회 → 신경망 학습 → 학습한 신경망으로 끝없이 반복. 두 번째 팔은 두 팔과 카메라가 함께 닿는 곳에 둔다(지금: 1번 팔 왼쪽 책상 앞 모서리, 2번 팔 같은 책상 오른쪽 모서리 x −1.385, z 1.365, CAN은 USB 허브). 프로그램이 죽거나 5분간 멈추면 스크립트가 다시 띄우고, 매 시도 전에 급정지·모터 꺼짐을 풀며, 3회 연속 실패하면 카메라를 다시 보정하고 시연 방식으로 이어 가고, 6회 연속이면 시연을 새로 모아 다시 학습한다. 보드나 서버가 다시 켜져도 스스로 이어서 돈다.
  - 실물과 다른 점: 팔의 질량·관성·모터 토크 한계·마찰 값은 추정치다. 팔이 자기 몸이나 다른 팔과 부딪히는 것은 계산하지 않는다. 블록은 팔을 멈추지 못한다(팔이 블록을 민다). CAN 어댑터는 USB(gs_usb)가 아니라 PCI 카드(SJA1000)로 보이고, `ip link`에 실험실 쪽 끝 `labcan0`·`labcan1`이 함께 보인다(건드리지 않는다). 카메라 영상은 단순화된 그림이고 렌즈 왜곡이 없다. 오프라인 궤적·이더넷/Wi-Fi 제어 모드, 펌웨어 갱신은 없다.
- 케이블 경로: 물체의 `via` 속성(`{플러그이름: [[x,z],...]}`)이 선이 지나가는 고정점이다. 화면에서는 선 중간을 끌어 만든다.
- 랜 케이블 길이: `eth_cable_short` 0.3 m, `eth_cable` 1 m, `eth_cable_long` 2 m.
- 부팅은 약 40초~2분. 전원을 넣은 뒤 `wait`으로 기다렸다가 `exec` 한다.
- 로그인 계정: Jetson `jetson`/`jetson`, RDK X5 `sunrise`/`sunrise`.

### 배치

- 좌표는 미터, 주 책상 윗면 중심이 (0, 0). x는 오른쪽, z는 사용자 쪽(앞).
- 책상은 ㄷ자(세 개)다. 주 책상(매트 있음): x −1.3~1.3, z ±0.61. 오른쪽 책상: x 1.3~2.36, z −0.61~1.71. 왼쪽 책상(로봇팔): x −2.36~−1.3, z −0.61~1.71. 이 영역 밖에는 놓지 않는다(블록은 밀려 떨어지면 바닥, y −0.75에 있을 수 있다) (`state`의 `desks` 참고). 책상 목록은 `server/catalog.js`의 `DESKS`와 `web/models/room.js`의 `DESKS` 두 곳에 있으니 함께 고친다.
- 크기 감각: 보드 약 0.1, 키보드 0.44 × 0.14, 24인치 모니터 폭 0.54, 멀티탭 0.29 × 0.06.
- 겹치지 않게 놓는다. 모니터는 뒤쪽(z < 0), 키보드·마우스는 앞쪽(z > 0.2), 보드는 가운데, 멀티탭은 뒤쪽 가장자리.
- 케이블 길이: USB·HDMI·전원 1.5 m, 7인치 디스플레이 HDMI 0.5 m, 랜 케이블 1 m.

## 코드 수정을 부탁하면

- `web/` (화면): 고치면 사용자가 새로고침할 때 반영된다. 서버 재시작 불필요.
- `server/`, `guest/`: 서버를 다시 시작해야 반영되고, 재시작하면 켜져 있던 보드가 전부 꺼진다. 서버가 이 PC에서 돌 때는 직접 재시작하지 말고 사용자에게 `start.bat`을 다시 실행하라고 알린다 (원격일 때는 위 절 참고). `guest/agent.py`는 보드가 다음에 부팅할 때 반영된다.
- 고친 뒤 `node --check <파일>`로 문법을 확인한다.
- 건드리지 않는 것: `images/`, `vms/`, `tools/qemu/`, `node_modules/`.

### 구조

| 경로 | 역할 |
|---|---|
| `server/index.js` | HTTP·WebSocket 진입점, `/api/*` |
| `server/lab.js` | 작업대 상태 → 실제 효과(부팅, 핫플러그, 링크) |
| `server/vm.js`, `qmp.js` | QEMU 프로세스와 제어 |
| `server/netsim.js` | 랜 케이블·허브·공유기 패킷 전달 |
| `server/usbip.js` | 가상 USB 웹캠(UVC) |
| `server/catalog.js` | 보드·주변기기 정의 |
| `server/kits.js` | 실험 세트(부품·배선·자동 실험), 빈자리 찾기, 프린터 놓기 |
| `server/guide.js`, `print.js` | 책상 구성 → 실물 설치 가이드 내용 / 인쇄 작업, 종이, PDF (쪽 그림은 `vms/docs/`) |
| `server/custom.js`, `web/models/custom.js` | 도형 목록으로 만든 물건 (`make`) |
| `web/js/docpages.js`, `print.js` | 가이드를 A4로 그리기 / 프린터 움직임, 종이 읽기 화면, 인쇄할 실험 고르기 |
| `web/js/bench.js` | 3D 작업대, 케이블, 드래그 |
| `web/js/main.js` | 정보 카드, 콘솔, 조작 모드 |
| `web/js/card.js`, `icons.js`, `ask.js` | 정보 카드의 내용(Unity 짝: `MainCard.cs`, `MainCardParts.cs`), 선 아이콘, 확인 창. 아이콘을 고치면 `node unity/tools/export-icons.mjs` 후 Unity 빌드 |
| `web/js/parts.js`, `chat.js`, `display.js`, `camera.js` | 부품 선반(왼쪽 패널), 채팅창, 모니터 화면, 웹캠 영상 |
| `web/js/workstation.js` | 워크스테이션 PC 화면(터미널·시리얼·네트워크 앱), 성능 측정 패널 |
| `web/models/*.js` | 3D 모델 (단위 m, Y가 위, `userData.ports`·`cables`) |
| `guest/agent.py` | 보드 안에서 도는 에이전트 |
| `guest/gui-setup.sh`, `guest/yolo/` | 데스크톱(GUI)과 YOLO 앱 설치 스크립트·소스 |
| `guest/boardlab_gpio.py`, `guest/exp/` | 핀 번호 호환 GPIO 라이브러리, 자동 실험 스크립트, 실험 상태판(`expview.py`, Tk) |
| `server/piper.js` | PiPER 로봇팔: CAN 프레임 해석·응답, 기구학, 관절 동역학(중력·관성·토크 한계·접촉), 궤적(관절·직선·원호), MIT·교시·마스터 모드 |
| `server/physics.js` | 작업대 물리(Rapier): 블록, 책상·물건, 팔 링크(움직이는 몸체)와 힘 제한 손가락 |
| `server/camrender.js` | 서버가 그리는 카메라 영상(소프트웨어 래스터라이저 + JPEG) |
| `guest/piper/`, `guest/wheels/` | 보드용 로봇팔 프로그램(`piperlab.py` 팔·역기구학·잡기 계획, `vision.py` 카메라·인식·보정, `policy.py` 신경망, `pick_place.py`, `piper_ctl.py`), piper_sdk·numpy·opencv 설치 파일 사본 |
| `tools/accel.py`, `tools/bt_radio.py` | 서버가 띄우는 추론 가속기, 블루투스 공용 라디오 |

### 알아 둘 함정

- QEMU는 한글이 든 절대경로를 못 연다. 파일은 프로젝트 루트 기준 상대경로로만 넘긴다.
- 브라우저 창이 가려지면 화면 갱신이 느려진다. 웹캠 캡처는 그래서 타이머와 동기 인코딩을 쓴다.
- 아직 없는 기능: 실제 Windows(PC는 가상 화면. 서버 계정에 KVM 권한이 없어 보류), 클래식 블루투스와 페어링(가상 컨트롤러가 LE 전용이고 LE 페어링도 인증 실패), CUDA·TensorRT·BPU API 자체, OLED의 I2C_RDWR 방식 전송(luma.oled 등), 제조사 원본 GPIO 라이브러리(호환 라이브러리로 대체). 요청받으면 없다고 말한다.
- `pkill -f '패턴'` 이나 `kill $(pgrep -f 패턴)` 을 `lab exec`·ssh 한 줄 명령으로 돌리면 명령줄에 패턴이 들어 있는 자기 셸이 죽는다. pid로 죽이거나 패턴을 `[x]yz` 꼴로 쓴다.
- 실험 창은 제 세션에서 뜨므로 실험을 멈출 때 프로세스 그룹만 죽여서는 남는다. 창의 명령줄에 든 표시 `EXPWIN`으로 함께 죽인다(`server/lab.js`의 stop). 보드의 두 번째 화면은 게스트에서 `Virtual-2`이고 연결 안 됨으로 보이지만, 에이전트가 `xrandr`로 모드를 넣어 켠다(`guest/agent.py`의 `screens_apply`).
- 성능 수치는 에뮬레이션 속도다. 실물 보드의 절대 성능이 아니라 보드 간·수정 전후 비교용이라고 말한다.
- `guest/agent.py`는 보드 안의 가상 장치(Wi-Fi 라디오, I2C 버스, GPIO 칩, 블루투스 컨트롤러)를 만든다. `tools/bt_radio.py`는 서버가 띄우는 블루투스 공용 라디오(.venv의 bumble 사용).
- **모델은 재질별로 합쳐서 그린다** (`web/js/batch.js`). 실행 중에 움직이거나 재질을 바꾸는 부품(화면, LED, 서보 날개 등)은 반드시 모델의 `root.userData`에 객체로 넣어야 합쳐지지 않는다. 안 넣으면 바꿔도 화면에 반영되지 않는다. 원본 메시는 레이어 1(마우스 판정용), 차폐(AO) 계산용 모양은 레이어 2.
- **화질 단계**: 독의 "화질" 버튼(자동/높음/낮음, `localStorage lab.gfx`). 높음은 후처리(`EffectComposer`: GTAO → 블룸 → 출력)를 쓰고, 자동은 프레임이 느리면 블룸 → 전체 효과 순으로 끈다.
- **보드의 CAN은 QEMU의 Kvaser PCI CAN 카드(SJA1000) 네 장이다** (`server/vm.js`): 버스 두 개에 각각 보드 쪽(`can0`/`can1`, PCI 00:10.0·00:12.0)과 실험실 쪽(`labcan0`/`labcan1`, 00:11.0·00:13.0). 에이전트가 어댑터가 꽂혔을 때만 보드 쪽 장치를 드라이버에 묶고(`bind`), `labcanN`에서 프레임을 주고받는다. 보드 쪽이 1 Mbit/s로 올라와 있지 않으면 프레임을 버린다(실물 팔과 같다). 팔의 응답은 한꺼번에 쏟지 않고 프레임 사이를 띄워 보낸다(컨트롤러 수신 버퍼가 작다).
- **물리에서 조심할 것**: 움직이는 몸체(팔 링크)의 회전은 쿼터니언 부호를 이전 값과 맞춰야 한다(q와 −q가 섞이면 한 바퀴 회전으로 읽혀 물체가 튕겨 나간다). 몸체는 만들 때부터 제자리에 둔다(원점에 만들었다 옮기면 지나가는 길의 물체를 친다). 손가락은 책상에 박히지 않게 팔 모델이 1.5 mm 먼저 멈춘다.
- `server/` 에 `@dimforge/rapier3d-compat`, `jpeg-js` 가 필요하다. 서버에서 `npm install` (`PATH=$PWD/tools/env/bin:$PATH npm install`).
- **Wi-Fi 경로는 대용량 내려받기가 매우 느리다**(약 10 KB/s, 유선은 정상). 원인은 아직 모른다. Wi-Fi만 연결된 보드에서 `apt`·`pip`으로 큰 파일을 받으면 시간 초과가 난다.
- **서버는 `connect`를 플러그·포트 종류로 검사한다**(`server/lab.js`의 `misfit`, 웹의 `_candidates`와 같은 규칙: 같은 커넥터이거나 40핀 헤더에 리드선). 종류 표 `server/connectors.js`는 3D 모델에서 만든 것이라, 모델의 플러그·포트를 더하거나 이름을 바꾸면 `unity/tools/export-models.mjs` 뒤에 `node tools/connectors.mjs`로 다시 만든다(`--check`로 최신인지 확인). 표에 없는 종류는 이름만 카탈로그로 검사한다.

## 화면 성능 · 로딩 (2026-12-21)

- 정적 파일은 `server/static.js` 가 보낸다: 압축(br/gzip, 메모리 캐시), ETag → 304, `/node_modules/` 는 하루 캐시, `index.html` 에 모든 모듈의 `modulepreload` 를 자동으로 넣는다(임포트를 정규식으로 따라감). 새 정적 확장자는 이 파일의 `MIME`/`SQUEEZE` 에 추가.
- 케이블 경로 계산은 비싸다(선 정리 모드에서 전체 다시 계획하면 100ms 이상). 스스로 움직이는 것(팔 관절, 블록)은 `bench.dirty` 를 켜지 말고 `bench.layoutSoon()` 을 쓴다(0.3초에 한 번). 케이블마다 양 끝과 닿을 수 있는 장애물이 그대로면 지난 경로를 다시 쓴다(`wayKey`, 선 정리는 `planTidy` 의 `tidyKey`). Unity 판도 같다.
- 프레임이 느려지는 3대 원인과 지금의 규칙: ① 보드 웹캠 영상(`web/js/camera.js`)은 방 전체를 한 번 더 그리는 일이라 초당 8장 이하·브라우저 시간의 12% 이하, 픽셀은 `readRenderTargetPixelsAsync` 로 읽는다(창이 가려졌을 때만 동기). 한 카메라는 브라우저 한 곳만 그린다(서버 `camSender`). ② 그림자는 `bench.shadowSoon()` 으로 요청하면 80ms 에 한 번만 다시 그린다 — 스스로 움직이는 것(팔, 블록)에서 `shadowMap.needsUpdate` 를 직접 켜지 말 것. ③ 모니터 화면 텍스처는 noVNC 가 실제로 그림을 바꿨을 때만(`flip` 가로채기), 시야 밖이면 1초에 한 번 올린다.
- 깊이 겹침: 카메라 near 는 보는 거리에 맞춰 움직인다(`_frame`). 책상 위에 얇게 깔리는 것은 **뒤로 미는** polygonOffset(책상 2, 매트 1)만 쓴다. 앞으로 당기면 그 위에 놓인 선·메모를 뚫고 보인다.
- 방 표면은 사진 텍스처(`web/models/tex/*.jpg`, `photo()` — 거울 반복으로 이음매를 숨김)이고 `roomReady()` 가 끝나야 로딩 화면이 걷힌다. 반사는 방 자체를 찍은 환경맵(`bench._reflect`). 창은 벽에 실제로 뚫려 있고 바깥 사진은 벽 뒤 2.6m 평면이다.
- 로그인 메모는 끌어서 옮긴다(위치는 브라우저 localStorage `lab.memo`).
- 모든 모델에 자동으로 걸리는 실사 처리(`web/js/batch.js`): ① 텍스처 없는 `BoxGeometry` 는 병합 때 모서리가 둥근 상자로 바뀐다(`softened`, 최소 변 1.8mm 이상만; 집기·호버는 원래 상자 사용) ② 모든 표준 재질에 위치 기반 미세 결·광택 얼룩 셰이더가 붙는다(`surfaced`, 프로그램 캐시 키 `lab-surface`). 새 모델은 평범한 상자·표준 재질로 만들면 이 처리를 그대로 받는다. 직접 `onBeforeCompile` 을 쓰는 재질과 InstancedMesh 는 제외.

- 모델 부품 도구는 `web/models/detail.js` 다(2026-12-22): `Kit` 이 형상을 재질별로 모아 부품당 재질 하나에 메시 하나로 만든다. 나사·포트·칩·인쇄 등 공용 부품도 여기에 있다. 재질 수가 곧 드로우콜이니 새 재질을 아낀다.
- 병합한 형상은 같은 꼭짓점을 인덱스로 공유한다(`batch.js` 의 `indexed`). 새 모델은 삼각형이 이전의 2배지만 GPU 가 처리하는 꼭짓점 수는 이전과 같아 프레임이 유지된다. 이 처리를 빼면 가까운 화면이 눈에 띄게 느려진다. 삼각형 순서는 바꾸지 않는다(그림자 범위 `shadowVerts` 가 순서에 기댄다).
- 6 mm 미만 조각은 그림자를 만들지 않는다(`shadowOnly`, `shadowIslands`, 재질 단위는 `noShadow`). 병합 뒤에도 유지된다(`batch.js` 의 `byShadow`).
- 물체를 놓는 동안 로딩 화면 뒤에서는 250ms 마다 한 번만 화면을 그린다(`bench._apply`). 줄이면 물체마다 한 프레임씩 기다려 로딩이 크게 느려진다.

## Unity 판 (2026-12-21)

- `unity/` 는 웹 판과 같은 서버에 접속하는 Windows 앱(Unity 6000.7.1f1, URP)이다. 웹 판은 그대로 두고 화면만 하나 더 있는 것이라 서버 쪽 코드는 공유한다. 실행 파일은 `unity/Build/BoardLab.exe` (`start-unity.bat`). 자세한 구조와 명령은 `unity/README.md`.
- 에디터 창을 열지 않고 명령으로 다룬다: `unity/tools/unity.sh setup|build`, `compile.sh`, `shot.sh`, `test.sh` (Git Bash). 빌드에 3~4분 걸린다.
- 3D 모델은 웹 판의 모델 코드를 `node unity/tools/export-models.mjs` 로 내보낸 것이다(`unity/Assets/StreamingAssets/lab`). **`web/models/` 나 부품 선반 목록을 고치면 다시 내보내고 빌드해야** Unity 판에 반영된다. `web/js` 의 동작(케이블 경로, 조작, 카드 문구)을 고치면 `unity/Assets/Scripts` 의 짝이 되는 파일도 고친다.
- 좌표: Unity 장면의 `Lab` 루트는 z축이 뒤집혀 있고, 그 아래에서는 웹 판과 같은 숫자(오른손 좌표)를 쓴다. 카메라·조명만 Unity 좌표다(`Lab.W()` 로 변환).
- 웹 판에만 있는 것: 휴대폰 보기 전용 모드, 재질의 미세 결 셰이더. Unity 판에서 확인하지 못한 것: 한글 입력기로 글자 넣기, 실제 웹캠, 휠 한 칸의 확대량, "손으로 잡기".
