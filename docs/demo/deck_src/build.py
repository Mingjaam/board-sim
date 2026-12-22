# -*- coding: utf-8 -*-
import io, json, os
A = dict(overview='a92f4c589c615020474a0bbaa554f0de', webarm='0c453a3ac87859b7e6a8a9a5c466ae35', unityarm='b6b39789aa6a11b73549678213fec7ea', screen1='3ff79836e5b055f42ad8b9c4112cd9cb',
         screen2='3f67a53bbaeab59c07dea60efe9c2162', term='095fba3387dc4e31ac5af10fe4e76539', chat='bca8dd753e22522b68b414d21e656775', net='a91029a5fa114e5c75b426af85998c5c',
         yolo='844f2697420ce8541db5ed93da0bb3db', tidy='b33d2beac8a62e3a5cc1a2aaa0459c80', arms='829cffe915caafa0fc1dcc32c8c3f6fb')
img = lambda k: '/_blob/' + A[k]
S = {}
S['cover'] = f'''<section id="cover" class="dark cover" data-transition="fade">
<img class="bg" src="{img('overview')}" alt="책상 세 개에 보드와 모니터, 로봇팔이 놓인 3D 실험실 전체 화면">
<div class="scrim">
<p class="eyebrow">생성형 AI 학습·개발도구 활용 지원 · 프로젝트 발표</p>
<h1>보드 실험실</h1>
<p class="lead">실제 ARM64 리눅스가 보드마다 부팅되고<br>로봇팔까지 다루는 3D 가상 임베디드 실험실</p>
<p class="meta">Board Lab · 웹 판 + Unity 판</p>
</div>
<aside>인사와 한 줄 소개. 화면 속 실험실은 그림이 아니라 지금도 서버에서 돌고 있는 실제 시스템이라는 점부터 말한다.</aside>
</section>'''
S['why'] = '''<section id="why" class="light" data-transition="fade">
<p class="eyebrow">추진 배경</p>
<h2>보드 실습은 장비가 병목입니다</h2>
<div class="cards">
<div class="card"><p class="num">01</p><h3>장비와 공간</h3><p class="body">보드·전원·모니터·카메라·센서를 모두 갖춰야 하고, 여러 대가 필요한 통신 실험은 개인이 재현하기 어렵습니다.</p></div>
<div class="card"><p class="num">02</p><h3>기존 에뮬레이터</h3><p class="body">실제 OS는 돌지만 명령줄 도구입니다. 무엇을 어디에 꽂아야 동작하는지, 구성 감각을 익힐 수 없습니다.</p></div>
<div class="card"><p class="num">03</p><h3>3D 교육용 시뮬레이터</h3><p class="body">눈에는 보이지만 실제 OS가 돌지 않습니다. 작성한 코드를 검증하는 데 쓸 수 없습니다.</p></div>
</div>
<p class="foot">로봇팔은 가격과 안전 문제까지 더해져 접근이 더 어렵습니다.</p>
<aside>세 가지 문제를 차례로 짚는다. 결론: 보이는 구성과 실제로 도는 OS를 한곳에 합쳐야 한다.</aside>
</section>'''
S['what'] = f'''<section id="what" class="dark" data-transition="fade">
<p class="eyebrow">결과물</p>
<h2>꽂은 대로 실제 리눅스가 부팅됩니다</h2>
<div class="split wide-right">
<div class="col">
<p class="lead">3D 작업대에서 부품을 꺼내 케이블을 꽂으면, 그 구성 그대로 보드가 켜집니다.</p>
<p class="body">지금 이 실험실에서는 보드 6대와 로봇팔 2대가 6개 실험대에서 동시에 돌고 있습니다.</p>
<p class="body">주변기기와 부품은 39종입니다.</p>
</div>
<img class="shot" src="{img('overview')}" alt="ㄷ자 책상 위에 보드 6대와 모니터, 로봇팔 2대가 배치된 실험실">
</div>
<aside>한 문장 정의. 사진은 실제 화면 캡처다.</aside>
</section>'''
S['arch'] = '''<section id="arch" class="light" data-transition="fade">
<p class="eyebrow">구조</p>
<h2>화면은 상태만 고치고, 서버가 실제로 만듭니다</h2>
<div class="layers">
<div class="layer"><h3>화면</h3><p class="body">웹 판 (Three.js)<br>Unity 판 (Windows 앱)</p><p class="tag">배치와 연결을 편집</p></div>
<p class="arrow">→</p>
<div class="layer strong"><h3>서버</h3><p class="body">Node.js<br>연결 상태를 부팅·장치 꽂기·네트워크 링크로 변환</p><p class="tag">팔의 물리 · 카메라 영상도 여기서 계산</p></div>
<p class="arrow">→</p>
<div class="layer"><h3>보드</h3><p class="body">QEMU ARM64 가상 머신<br>보드 한 대에 한 개</p><p class="tag">실제 Ubuntu 18.04 / 22.04</p></div>
</div>
<p class="foot">두 화면은 같은 서버에 접속합니다. 한쪽에서 옮긴 부품이 다른 쪽에 바로 보입니다.</p>
<aside>3계층. 화면은 무엇이 어디에 꽂혔는지만 서버에 알린다. 서버가 그것을 가상 머신의 실제 장치 구성으로 바꾼다.</aside>
</section>'''
S['os'] = f'''<section id="os" class="dark" data-transition="fade">
<p class="eyebrow">핵심 ①</p>
<h2>보드마다 실제 OS가 따로 돕니다</h2>
<div class="split wide-right">
<div class="col">
<p class="lead">보드 하나가 ARM64 가상 머신 하나입니다.</p>
<p class="body">각자의 OS 이미지, 호스트이름, IP 주소, 저장 내용을 갖습니다.</p>
<p class="body">apt, pip, Python, SSH 같은 리눅스 명령과 사용자 코드가 그대로 실행됩니다.</p>
<p class="note">오른쪽: 시연 중에 새로 놓은 일곱 번째 보드. 방금 꽂은 USB 메모리가 sda로 보입니다.</p>
</div>
<img class="shot" src="{img('term')}" alt="새로 켠 보드의 모니터에 uname, lscpu, lsblk, lsusb 명령 결과가 표시된 화면">
</div>
<aside>가장 강조할 점. 그림이 아니라 진짜 리눅스다. aarch64, CPU 4개, 방금 꽂은 USB 메모리가 보인다.</aside>
</section>'''
S['benches'] = '''<section id="benches" class="light" data-transition="fade">
<p class="eyebrow">지금 구성</p>
<h2>실험대 여섯 개가 동시에 돌고 있습니다</h2>
<table>
<tr><th>실험대</th><th>보드</th><th>보드가 스스로 하는 일</th></tr>
<tr><td>YOLO 비전</td><td>rdk-1</td><td>카메라 영상에서 물체 인식, 추론 가속기 사용</td></tr>
<tr><td>회로</td><td>jetson-1</td><td>버튼 → LED·부저, 온습도·기울기 센서 읽기</td></tr>
<tr><td>핀 라이브러리</td><td>jetson-3</td><td>초음파 거리 → 서보 각도, OLED 표시</td></tr>
<tr><td>네트워크</td><td>jetson-2, rdk-2</td><td>유선·Wi-Fi 속도 측정, 시리얼 통신</td></tr>
<tr><td>워크스테이션 PC</td><td>PC</td><td>보드에 SSH 접속, 시리얼 모니터, 성능 측정</td></tr>
<tr><td>로봇팔</td><td>rdk-3</td><td>카메라로 블록을 찾아 집어 옮기기 (팔 2대)</td></tr>
</table>
<aside>보드가 부팅하면 지정된 실험을 스스로 시작한다. 서버나 보드가 다시 켜져도 이어서 돈다.</aside>
</section>'''
S['network'] = f'''<section id="network" class="dark" data-transition="fade">
<p class="eyebrow">네트워크</p>
<h2>네트워크를 자유롭게 구성합니다</h2>
<div class="split wide-right">
<div class="col">
<p class="lead">케이블을 꽂은 대로 실제 패킷이 오갑니다.</p>
<p class="body">랜 케이블 직결, 스위칭 허브, 공유기(DHCP), Wi-Fi를 원하는 대로 연결합니다.</p>
<p class="body">보드마다 IP 주소를 직접 바꾸거나 무선으로 접속해 ping, iperf3, SSH 실험을 합니다.</p>
<p class="note">확인: 주소를 직접 넣은 두 보드 사이 ping 3/3, 무선 ping 3/3</p>
</div>
<img class="shot crop" src="{img('net')}" alt="공유기와 스위칭 허브, 보드 두 대가 랜 케이블로 연결된 책상과 패킷 목록 창">
</div>
<aside>공유기의 WAN을 인터넷 단자에 이으면 그 공유기에 물린 보드만 인터넷이 된다. 케이블별 지연과 손실도 줄 수 있다.</aside>
</section>'''
S['can'] = f'''<section id="can" class="light" data-transition="fade">
<p class="eyebrow">핵심 ②</p>
<h2>로봇팔은 CAN 통신으로만 움직입니다</h2>
<div class="split wide-right">
<div class="col">
<p class="lead">AgileX PiPER의 공개 제원과 CAN 프레임 규격을 구현했습니다.</p>
<p class="body">보드에 can0 장치가 생기고, 제조사 SDK를 수정 없이 설치해 그대로 씁니다.</p>
<p class="body">보드가 아는 것은 카메라 영상과 CAN으로 받는 팔의 상태뿐입니다. 블록의 위치를 알려 주는 통로는 없습니다.</p>
</div>
<img class="shot crop" src="{img('arms')}" alt="책상 모서리에 고정된 로봇팔 두 대와 오버헤드 카메라, 빨간 블록과 놓는 자리">
</div>
<aside>팔은 질량, 중력, 모터 토크 한계를 가진 물리 모델이다. 모터를 끄면 제 무게로 내려앉는다. 블록은 그리퍼 패드의 마찰로 들린다.</aside>
</section>'''
S['learn'] = '''<section id="learn" class="dark" data-transition="fade">
<p class="eyebrow">핵심 ③</p>
<h2>로봇의 동작은 학습한 것입니다</h2>
<div class="steps">
<div class="step"><p class="num">1</p><h3>카메라 보정</h3><p class="body">팔이 초록 점을 여러 위치로 옮기고, 카메라가 그 점을 찾아 투영 행렬을 계산</p></div>
<div class="step"><p class="num">2</p><h3>시연 수집</h3><p class="body">성공한 40회의 사진과 실제로 잡은 위치·각도, 놓은 위치를 저장</p></div>
<div class="step"><p class="num">3</p><h3>학습</h3><p class="body">보드 안에서 작은 신경망을 약 6분간 학습</p></div>
<div class="step"><p class="num">4</p><h3>실행</h3><p class="body">신경망이 사진만 보고 잡을 위치·각도와 놓을 위치를 결정</p></div>
</div>
<p class="foot">두 번째 팔이 블록을 다시 꺼내 임의 위치에 놓습니다. 사람 손 없이 계속 반복합니다.</p>
<aside>모방학습이다. 전 과정이 보드 안에서 돈다. 3회 연속 실패하면 스스로 다시 보정하고, 6회 연속이면 시연을 새로 모아 다시 학습한다.</aside>
</section>'''
S['screens'] = f'''<section id="screens" class="light" data-transition="fade">
<p class="eyebrow">로봇 보드의 화면</p>
<h2>보드가 보는 것과 하는 일이 화면에 나옵니다</h2>
<div class="pair">
<div class="fig"><img class="shot" src="{img('screen1')}" alt="카메라 입력과 잡을 위치 표시, 성공률 타일, 관절 그래프가 있는 보드 화면"><p class="cap">1번 모니터: 카메라 입력, 상태, 그래프</p></div>
<div class="fig"><img class="shot" src="{img('screen2')}" alt="실행 중인 소스코드 줄이 강조된 창과 실험 기록, 제어 터미널"><p class="cap">2번 모니터: 실행 중인 코드 줄, 기록, 제어 터미널</p></div>
</div>
<aside>보드의 데스크톱에 실제로 뜨는 창들이다. 화면 속 모니터에 그대로 보인다.</aside>
</section>'''
S['twoviews'] = f'''<section id="twoviews" class="dark" data-transition="fade">
<p class="eyebrow">두 가지 화면</p>
<h2>웹 판과 Unity 판을 모두 개발했습니다</h2>
<div class="pair">
<div class="fig"><img class="shot" src="{img('webarm')}" alt="웹 브라우저 판의 로봇팔 실험대"><p class="cap">웹 판: 설치 없이 브라우저로 접속</p></div>
<div class="fig"><img class="shot" src="{img('unityarm')}" alt="Unity 판의 같은 로봇팔 실험대"><p class="cap">Unity 판: Windows 앱, 같은 서버에 접속</p></div>
</div>
<aside>웹 판의 3D 모델을 내보내 Unity가 읽는다. 그래서 두 판의 모습과 조작이 같다. 시연 영상은 Unity 판으로 찍었다.</aside>
</section>'''
S['extend'] = f'''<section id="extend" class="accent" data-transition="fade">
<p class="eyebrow">확장성</p>
<h2>필요한 것은 말로 추가합니다</h2>
<div class="split wide-right">
<div class="col">
<p class="lead">화면 안 채팅창에서 Claude에게 요청하면, 실험실을 직접 조작하고 코드까지 고칩니다.</p>
<p class="body">새 부품은 세 가지를 만들어 넣습니다: 3D 모델, 서버 쪽 장치 동작, 보드 안의 프로그램.</p>
<p class="body">로봇팔, 오버헤드 카메라, 초음파 센서, OLED, 추론 가속기가 모두 이렇게 추가한 것입니다.</p>
</div>
<img class="shot" src="{img('chat')}" alt="채팅창에 이름표를 놓아 달라는 요청과, Claude가 명령을 실행해 놓았다는 답이 보이는 화면">
</div>
<aside>시연에서는 이름표를 하나 놓아 달라고 요청했다. 같은 방식으로 원하는 부품과 기능을 계속 늘릴 수 있다. 서버 쪽 장치를 새로 넣을 때는 서버를 다시 시작해야 한다.</aside>
</section>'''
S['results'] = '''<section id="results" class="light" data-transition="fade">
<p class="eyebrow">검증 결과</p>
<h2>실제로 재서 확인한 숫자입니다</h2>
<div class="stats">
<div class="stat"><p class="big">6대</p><p class="body">보드가 각자의 OS로 동시에 실행</p></div>
<div class="stat"><p class="big">99%</p><p class="body">학습한 신경망의 집어 옮기기 성공률 (2,848 / 2,869회)</p></div>
<div class="stat"><p class="big">0.18 px</p><p class="body">카메라 보정의 평균 재투영 오차</p></div>
<div class="stat"><p class="big">60 fps</p><p class="body">Unity 판 화면, 팔이 움직이는 동안 52 fps</p></div>
</div>
<p class="foot">코드 약 25,000줄: 서버, 웹 화면, 3D 모델, 보드 내부 프로그램, Unity 판</p>
<aside>보드 안에서 lsusb, i2cdetect, ping, iperf3 같은 표준 도구로 확인했다. 두 팔 협업으로 바꾼 뒤에도 연속 성공이 이어지고 있다.</aside>
</section>'''
S['limits'] = '''<section id="limits" class="dark" data-transition="fade">
<p class="eyebrow">한계와 다음 단계</p>
<h2>되지 않는 것도 분명히 적습니다</h2>
<div class="cards two">
<div class="card"><h3>한계</h3><p class="body">성능 수치는 에뮬레이션 속도라 보드 간, 수정 전후 비교용입니다.</p><p class="body">CUDA, TensorRT 같은 GPU 전용 API는 없습니다.</p><p class="body">팔의 질량과 마찰은 추정치이고, 팔끼리의 충돌은 계산하지 않습니다.</p></div>
<div class="card"><h3>다음 단계</h3><p class="body">실물 측정값으로 성능과 로봇 물리 값 보정</p><p class="body">보드, 센서, 로봇 종류 확대</p><p class="body">수업용 실습 시나리오 추가</p></div>
</div>
<aside>한계를 숨기지 않는다. 실물에 올리기 전 코드와 구성을 미리 검증하는 용도로 쓴다.</aside>
</section>'''
S['demo'] = f'''<section id="demo" class="dark cover" data-transition="fade">
<img class="bg" src="{img('tidy')}" alt="선 정리 모드로 케이블이 직각으로 정리된 주 책상">
<div class="scrim">
<p class="eyebrow">시연</p>
<h1>시연 영상</h1>
<p class="lead">부품 추가 · 연결 · 부팅 · YOLO · 회로 · 네트워크 · 로봇팔 · 채팅 요청</p>
<p class="meta">4분 44초 · 감사합니다</p>
</div>
<aside>여기서 시연 영상을 재생한다. 파일: board_sim/docs/demo/보드실험실_시연영상.mp4</aside>
</section>'''
order = ['cover', 'why', 'what', 'arch', 'os', 'benches', 'network', 'can', 'learn', 'screens', 'twoviews', 'extend', 'results', 'limits', 'demo']
CSS = '''section { padding: 128px; font-family: 'Noto Sans KR', 'Malgun Gothic', Arial, sans-serif; display: flex; flex-direction: column; box-sizing: border-box; --ink: #14202E; --paper: #F5F2EA; --soft: #46566A; --accent: #1F8F86; --amber: #F2B84B; }
section.light { background: #F5F2EA; color: #14202E; }
section.dark { background: #101A26; color: #F5F2EA; }
section.accent { background: #F2B84B; color: #14202E; }
.eyebrow { margin: 0 0 14px; font-size: 26px; font-weight: 700; letter-spacing: 2px; color: #1F8F86; }
.dark .eyebrow { color: #5FD0C5; }
.accent .eyebrow { color: #14202E; }
h1 { margin: 0; font-size: 132px; font-weight: 900; line-height: 1.08; letter-spacing: -3px; }
h2 { margin: 0 0 48px; font-size: 64px; font-weight: 900; line-height: 1.18; letter-spacing: -1.5px; }
h3 { margin: 0 0 14px; font-size: 36px; font-weight: 700; line-height: 1.25; }
.lead { margin: 0 0 28px; font-size: 38px; font-weight: 700; line-height: 1.42; }
.body { margin: 0 0 20px; font-size: 28px; line-height: 1.55; color: #46566A; }
.dark .body { color: #B9C8D8; }
.accent .body { color: #2B3340; }
.note { margin: 12px 0 0; font-size: 24px; line-height: 1.5; color: #5FD0C5; }
.foot { margin: auto 0 0; font-size: 30px; line-height: 1.5; font-weight: 700; color: #1F8F86; }
.dark .foot { color: #F2B84B; }
.meta { margin: 36px 0 0; font-size: 28px; color: #F2B84B; font-weight: 700; }
.cover { padding: 0; }
.cover .bg { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; object-fit: cover; }
.cover .scrim { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; box-sizing: border-box; padding: 128px; display: flex; flex-direction: column; justify-content: flex-end; background: linear-gradient(180deg, rgba(16,26,38,0.35) 0%, rgba(16,26,38,0.72) 45%, rgba(16,26,38,0.96) 100%); }
.cover .lead { margin: 28px 0 0; font-size: 44px; font-weight: 400; color: #E7EDF3; }
.cover .eyebrow { color: #5FD0C5; }
.cards { display: flex; gap: 36px; flex: 1; min-height: 0; margin-bottom: 44px; }
.card { flex: 1; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; padding: 44px 44px 30px; border-radius: 22px; background: #FFFDF8; border: 2px solid #E2DCCD; }
.dark .card { background: #1A2838; border-color: #2B3D52; }
.card .num { margin: 0 0 22px; font-size: 72px; line-height: 1; font-weight: 900; color: #1F8F86; }
.cards.two { margin-bottom: 0; }
.cards.two .card { padding: 52px 56px 36px; justify-content: flex-start; }
.card h3 { font-size: 42px; margin-bottom: 20px; }
.card .body { font-size: 30px; }
.split { display: flex; gap: 64px; align-items: center; flex: 1; min-height: 0; }
.split .col { flex: 1; }
.split.wide-right .shot { width: 960px; height: 540px; }
.shot { display: block; object-fit: cover; border-radius: 18px; border: 2px solid rgba(20,32,46,0.25); box-shadow: 0 24px 60px rgba(0,0,0,0.28); }
.shot.crop { object-position: 50% 0%; }
.pair { display: flex; gap: 48px; }
.pair .fig { flex: 1; }
.pair .shot { width: 808px; height: 478px; }
.cap { margin: 22px 0 0; font-size: 28px; font-weight: 700; line-height: 1.4; }
.layers { display: flex; align-items: stretch; gap: 20px; flex: 1; min-height: 0; margin-bottom: 44px; }
.layer { flex: 1; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; padding: 44px 40px 34px; border-radius: 22px; background: #FFFDF8; border: 2px solid #E2DCCD; }
.layer.strong { background: #14202E; border-color: #14202E; color: #F5F2EA; }
.layer.strong .body { color: #C9D6E3; }
.layer h3 { font-size: 48px; margin-bottom: 22px; }
.layer .body { font-size: 30px; }
.layer .tag { margin: 14px 0 0; font-size: 26px; font-weight: 700; line-height: 1.45; color: #1F8F86; }
.layer.strong .tag { color: #F2B84B; }
.arrow { margin: 0; align-self: center; font-size: 56px; font-weight: 900; color: #1F8F86; }
table { width: 100%; border-collapse: collapse; font-size: 30px; }
th { text-align: left; padding: 14px 20px; font-size: 24px; font-weight: 700; color: #1F8F86; border-bottom: 3px solid #14202E; }
td { padding: 22px 20px; border-bottom: 1px solid #D6CFBE; line-height: 1.35; }
td:first-child { font-weight: 700; }
.steps { display: flex; gap: 28px; flex: 1; min-height: 0; margin-bottom: 44px; }
.step { flex: 1; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; padding: 38px 34px 24px; border-radius: 22px; background: #1A2838; border: 2px solid #2B3D52; }
.step h3 { font-size: 40px; }
.step .body { font-size: 28px; }
.step .num { margin: 0 0 22px; font-size: 104px; font-weight: 900; line-height: 1; color: #F2B84B; }
.stats { display: flex; gap: 32px; flex: 1; min-height: 0; margin-bottom: 44px; }
.stat { flex: 1; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; padding: 40px 36px 24px; border-radius: 22px; background: #FFFDF8; border: 2px solid #E2DCCD; }
.stat .body { font-size: 30px; }
.stat .big { margin: 0 0 24px; font-size: 100px; font-weight: 900; line-height: 1.05; letter-spacing: -2px; color: #14202E; white-space: nowrap; }
'''
deck = {"v": 5, "createdOnFiles": {"v": 1, "at": "2026-12-21T10:54:14Z"}, "lists": "css", "format": {"v": 1, "shared": ["project/deck.css"]}, "title": "보드 실험실 발표자료", "order": order, "cover": "cover",
        "sections": {"s1": {"description": "왜 만들었고 무엇인지 소개한다.", "start": "cover"}, "s2": {"description": "구조와, 보드마다 실제 OS가 도는 지금의 구성을 보인다.", "start": "arch"},
                     "s3": {"description": "로봇팔을 CAN으로 제어하고 학습시킨 방법을 설명한다.", "start": "can"}, "s4": {"description": "두 가지 화면과 말로 추가하는 확장성을 보인다.", "start": "twoviews"},
                     "s5": {"description": "검증 결과와 한계를 밝히고 시연으로 넘어간다.", "start": "results"}},
        "faces": {"noto-sans-kr": {"family": "Noto Sans KR", "href": "https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;700;900&display=swap"}}, "designSystems": []}
os.makedirs('project/slides', exist_ok=True)
io.open('project/deck.json', 'w', encoding='utf-8', newline='\n').write(json.dumps(deck, ensure_ascii=False, indent=1))
io.open('project/deck.css', 'w', encoding='utf-8', newline='\n').write(CSS)
for k, v in S.items(): io.open('project/slides/%s.html' % k, 'w', encoding='utf-8', newline='\n').write(v + '\n')
# local preview
inv = {v: k for k, v in A.items()}
html = '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;700;900&display=swap"><style>body{margin:0;background:#333}section{width:1920px;height:1080px;position:relative;overflow:hidden;margin:0 0 20px}aside{display:none}' + CSS + '</style>'
for k in order:
    h = S[k]
    for bid, name in inv.items(): h = h.replace('/_blob/' + bid, 'img/%s.jpg' % (name + '2' if name in ('term','chat','net','tidy','arms') else name))
    html += h
io.open('preview.html', 'w', encoding='utf-8').write(html)
print('slides', len(S))
