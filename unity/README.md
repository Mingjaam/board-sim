# 보드 실험실 — Unity 판

웹 판(`../web`)과 같은 실험실 서버에 접속하는 Windows 앱이다. 서버(QEMU, 로봇팔 물리, 실험)는 그대로이고, 이 앱은 화면만 맡는다.

- 실행: `Build\BoardLab.exe` (또는 `..\start-unity.bat`). 서버 주소는 앱 아래 도구 막대의 "서버"에서 바꾼다(기본 `100.126.218.43:8088`).
- 에디터: Unity 6000.7.1f1, URP. 한 번도 에디터 창을 열 필요 없이 명령으로 다룬다.

```
tools/export-models.mjs        웹 판의 3D 모델(web/models/*.js)을 Assets/StreamingAssets/lab 로 내보냄 (node, 서버가 켜져 있어야 함)
tools/unity.sh setup           렌더 파이프라인·재질 틀·장면 등 에셋 생성 (Assets/Editor/Setup.cs)
tools/unity.sh build           Build/BoardLab.exe 생성
tools/compile.sh               컴파일 오류만 확인
tools/shot.sh out.png [view]   실행해서 스크린샷 한 장 (view: arm|main|right|all|top 또는 "x,y,z,tx,ty,tz")
tools/test.sh script.txt       조작 시험 스크립트 실행 (Assets/Scripts/MainTest.cs 의 명령)
```

## 구조

| 경로 | 역할 | 웹 판의 짝 |
|---|---|---|
| `Assets/Scripts/Core/Lab.cs` | 좌표계·JSON 도우미. 실험실 좌표(오른손)는 z축을 뒤집은 루트 아래에 그대로 둔다 | — |
| `Core/Net.cs` | 웹소켓(`/ws` 명령·방송, 그 밖의 소켓) | `net.js` |
| `Core/ModelLib.cs` | 내보낸 모델 읽기·재질 만들기 | `web/models/*.js` |
| `Core/Stage.cs` | 카메라·조명·후처리·반사 | `bench.js` 장면 설정 |
| `Core/Rfb.cs`, `Core/Vt.cs` | VNC 수신, 터미널 에뮬레이터 (UnityEngine 비의존) | noVNC, xterm.js |
| `Bench/*.cs` | 작업대: 물체·플러그·케이블 경로·마우스 조작·시점 | `bench.js` |
| `Displays.cs`, `CameraFeeds.cs` | 모니터 화면, 웹캠 영상 전송 | `display.js`, `camera.js` |
| `Main*.cs`, `Ui/*.cs` | 화면 UI(카드·선반·콘솔·PC 창·채팅 등) | `main.js`, `parts.js`, `workstation.js`, `chat.js`, `app.css` |

## 알아 둘 것

- 웹 판의 모델이나 부품 목록을 고치면 `node tools/export-models.mjs` 를 다시 돌리고 빌드해야 Unity 판에 반영된다.
- 케이블 경로·플러그 자세 등 수식은 웹 판과 같은 숫자를 쓴다. 한쪽을 고치면 다른 쪽도 고친다.
- 재질은 `Assets/Resources/Mat` 의 틀을 복사해 쓴다(빌드에 셰이더 변형이 들어가게 하려는 것). 새 종류의 재질이 필요하면 `Setup.cs` 에 틀을 추가한다.
- 웹 판에만 있는 것: 휴대폰 보기 전용 모드, 재질의 미세 결 셰이더.

## 시연 영상 녹화 (2026-12-21)

- `Assets/Scripts/MainDemo.cs` 가 시험 스크립트(`-test <파일>`)에 녹화용 단계를 더한다: `rec open <mp4>` / `rec on [배속]` / `rec off` / `rec close`(화면을 초당 30장으로 읽어 ffmpeg 로 보냄, ffmpeg 가 PATH 에 있어야 함), `cam <초> x y z tx ty tz …`(부드러운 카메라 경로, `camgo` 는 기다리지 않음), `cap 꼬리표 | 제목 | 설명`, `card …`(전체 화면 카드, 그림 경로 가능), `cursor on`, `point <초> <글자>`, `kit`, `slowplug`, `chat <글>`, `chatwait <초>`, `waitstate <id> running <초>`.
- 이번 영상의 스크립트는 `docs/demo/run*.txt`, 장면별 원본은 `docs/demo/clips/`. 채팅 장면은 이 PC 에서 `start-chat-agent.bat` 이 떠 있어야 찍힌다.
- 글꼴은 Windows 글꼴 파일(`malgun.ttf`, `consola.ttf`, `seguisym.ttf`)에서 직접 만든다(`Ui.FromFile`). 예전처럼 시스템에 글꼴 이름으로 물으면 가끔 시작할 때 한글이 전부 빈칸으로 나왔다.
