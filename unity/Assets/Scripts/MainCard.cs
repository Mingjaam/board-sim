// The info card of the selected object (renderCard / act / armCard in web/js/main.js).
using System;
using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace BoardLab {
  public sealed partial class Main {
    VisualElement card, cardBody, cardFoot, cardHead, cardIcon, cardState; ScrollView cardScroll; Label cardTitle, cardSub;
    string cardId = "", cardShown = ""; bool cardHover, cardStale; Color cardTone = Color.white;      // cardShown: whose card is on the page; cardId is cleared to force a redraw
    Label[] armQ; Label armG, armEn, armOut; Image camPreview;

    void BuildCard() {
      card = ui.Float("card", "", "card", null, out var body, out cardTitle);
      cardHead = cardTitle.parent; cardHead.Clear(); cardHead.AddToClassList("card-head");
      cardIcon = Ui.Box("card-face"); cardSub = Ui.Lbl("", "card-sub"); cardTitle.AddToClassList("card-title"); cardState = Ui.Box("state");
      cardHead.Add(cardIcon); cardHead.Add(Ui.Box("card-names", cardTitle, cardSub)); cardHead.Add(cardState); cardHead.Add(Ui.Btn("×", () => bench.Select(null), "flat card-close"));
      body.style.flexShrink = 1; body.style.minHeight = 0;
      cardScroll = new ScrollView(ScrollViewMode.Vertical) { horizontalScrollerVisibility = ScrollerVisibility.Hidden }; cardScroll.AddToClassList("card-body"); body.Add(cardScroll); cardBody = cardScroll.contentContainer;
      cardFoot = Ui.Box("card-foot"); card.Add(cardFoot);
      card.RegisterCallback<PointerEnterEvent>(_ => cardHover = true); card.RegisterCallback<PointerLeaveEvent>(_ => cardHover = false);
      ui.root.RegisterCallback<GeometryChangedEvent>(_ => FitCard());
      card.schedule.Execute(() => { if (cardStale && bench.selected != null && !CardBusy()) RenderCard(bench.selected); }).Every(150);
      Ui.Show(card, false); FitCard();
    }
    /// Leave room for the tool bar and the chat below.
    void FitCard() {
      if (card == null) return;
      float h = ui.root.resolvedStyle.height; if (float.IsNaN(h) || h < 1) return;
      card.style.maxHeight = chat != null && chat.style.display != DisplayStyle.None ? Mathf.Max(260, h - 502) : h - 100;
    }
    /// Do not rebuild under the pointer or while something is being typed or picked: it is redrawn right after.
    bool CardBusy() {
      if (cardHover || ui.root.panel?.visualTree.Q(className: "unity-base-dropdown") != null) return true;
      for (var f = ui.root.panel?.focusController?.focusedElement as VisualElement; f != null; f = f.parent) if (f is TextField) return card.Contains(f);
      return false;
    }

    string NameOf(Entity e) => e.board != null ? $"{e.board["short"].S()} ({e.id})" : e.per?["title"].S(e.type) ?? e.type;
    bool BoardOn(Entity e) => e.board != null && (bench.StateOf(e.id) is var s) && (s == "running" || s == "booting" || s == "starting");
    void Refresh(Entity e) { cardId = ""; RenderCard(e); }

    /// Where each of this object's plugs is, and what is in each of its ports.
    List<VisualElement> ConnectionRows(Entity e) {
      var rows = new List<VisualElement>();
      void Add(string label, bool on, VisualElement what) => rows.Add(Ui.Box(rows.Count == 0 ? "conn first" : "conn", Ui.Box("st-dot" + (on ? " running" : " starting")), Ui.Lbl(Ui.Esc(label), "k"), what));
      var all = new List<Plug>(e.plugs); if (e.bodyPlug != null) all.Add(e.bodyPlug);
      foreach (var p in all) {
        string label = p.body ? "콘센트" : e.kind == "cable" ? $"한쪽 끝 {p.cable.ToUpper()}" : e.kind == "selfplug" ? "꽂힌 곳" : PlugKo.TryGetValue(p.type, out var ko) ? ko : p.type, key = p.key;
        if (bench.HostOf(p.key, out var host, out var port)) {
          Add(label, true, Ui.Box("conn-what", Ui.Box("conn-name", Ui.Lbl(Ui.Esc(NameOf(host))), Ui.Lbl(Ui.Esc(port.label), "small")), Ui.Btn("뽑기", () => { cardId = ""; net.Send("disconnect", Lab.Obj("plug", key)).Then(null, Fail); }, "mini")));
        } else {
          // Not plugged in: offer every port it fits, so it can be connected without dragging.
          var c = bench.Candidates(p);
          if (c.Count == 0) { Add(label, false, Ui.Lbl("꽂을 수 있는 빈 단자가 없습니다", "muted conn-what")); continue; }
          var labels = new List<string> { "꽂을 곳 선택…" }; labels.AddRange(c.Select((x, i) => $"{NameOf(x.entity)} · {x.port.label}" + (c.Take(i).Any(y => NameOf(y.entity) == NameOf(x.entity) && y.port.label == x.port.label) ? $" ({x.entity.id})" : "")));
          var d = Drop(labels, 0, i => { if (i <= 0) return; cardId = ""; net.Send("connect", Lab.Obj("plug", key, "obj", c[i - 1].entity.id, "port", c[i - 1].port.id)).Then(null, Fail); }); d.AddToClassList("conn-what");
          Add(label, false, d);
        }
      }
      foreach (var port in e.ports) {
        string occ = bench.Occupant(e.id, port.id);
        if (occ != null && bench.plugs.TryGetValue(occ, out var who)) Add(port.label, true, Ui.Lbl(Ui.Esc(who.owner.per?["title"].S(who.owner.id) ?? who.owner.id), "conn-what"));
      }
      return rows;
    }

    void CardHead(string icon, Color tone, string title, string sub, string state = null, string stateText = null) {
      cardTone = tone; cardIcon.Clear(); cardIcon.style.backgroundColor = tone; cardIcon.Add(Ui.Icon(icon));
      cardHead.style.backgroundColor = new Color(tone.r, tone.g, tone.b, 0.14f);
      cardTitle.text = title; cardSub.text = Ui.Esc(sub);
      Ui.Show(cardState, state != null); if (state == null) return;
      cardState.ClearClassList(); cardState.AddToClassList("state"); cardState.AddToClassList(state);
      cardState.Clear(); cardState.Add(Ui.Box("st-dot " + state)); cardState.Add(Ui.Lbl(Ui.Esc(stateText)));
    }

    void RenderCard(Entity e) {
      if (card == null) return;
      if (e == null) { Ui.Show(card, false); cardId = cardShown = ""; cardStale = cardHover = false; return; }
      if (bench.sel.Count > 1) {
        Ui.Show(card, true); cardId = cardShown = ""; cardStale = false; armQ = null; camPreview = null;
        CardHead("cube", Hex("#7dd3fc"), $"{bench.sel.Count}개 선택됨", "하나를 끌면 함께 움직입니다");
        cardBody.Clear(); cardFoot.Clear();
        cardFoot.Add(Ab("copy", "모두 복제", Duplicate)); cardFoot.Add(Ab("trash", "모두 치우기", () => Act("remove", e), "danger"));
        return;
      }
      if (card.style.display != DisplayStyle.None && cardId == e.id && CardBusy()) { cardStale = true; return; }
      cardStale = false;
      var scroll = cardShown == e.id ? cardScroll.scrollOffset : Vector2.zero;
      Ui.Show(card, true); cardId = cardShown = e.id;
      cardBody.Clear(); cardFoot.Clear(); armQ = null; armG = armEn = armOut = null; camPreview = null;
      var (icon, tone) = Face(e); cardTone = tone;
      if (e.board != null) BoardCard(e, icon); else ThingCard(e, icon);
      cardFoot.Add(Ab("copy", "복제", Duplicate)); cardFoot.Add(Ab("trash", "치우기", () => Act("remove", e), "danger"));
      cardScroll.schedule.Execute(() => { if (cardShown == e.id) cardScroll.scrollOffset = scroll; });
    }

    void BoardCard(Entity e, string icon) {
      var body = cardBody; var props = e.Props; var b = e.board;
      var st = bench.status.TryGetValue(e.id, out var sj) ? sj : new JObject { ["state"] = "off" };
      string state = st["state"].S("off"), msg = st["msg"].S(); bool on = state == "running";
      JObject i = on && liveInfo.TryGetValue(e.id, out var li) ? li : null;
      CardHead(icon, cardTone, b["short"].S(), i != null ? $"{i["hostname"].S()} · {e.id}" : e.id, state, StateLabel.TryGetValue(state, out var sl) ? sl : state);
      if (st["why"] is JArray why && why.Count > 0) body.Add(AlertBox("켜려면", null, false, why.Select(x => x.S())));
      else if (state == "error") body.Add(AlertBox(null, msg, true));
      else if (msg.Length > 0 && !on) body.Add(Note(Ui.Esc(msg)));
      if (!b["imageReady"].B(true) && state != "error") body.Add(AlertBox(null, "이 보드의 OS 이미지가 아직 없습니다."));
      body.Add(Acts(on ? Ab("screen", "화면 보기", () => Act("screen", e), "primary") : null, Ab("terminal", "콘솔", () => Act("console", e)),
        BoardOn(e) || state == "halted" ? Ab("power", state == "halted" ? "다시 켜기" : "전원 끄기", () => Act("power", e)) : null, on ? Ab("gauge", "성능 측정", () => Act("bench", e)) : null,
        Ab("print", "가이드 인쇄", () => PrintMenu(null, e.id)), Ab("focus", "가까이 보기", () => Act("focus", e))));
      if (i != null) {
        float total = Mathf.Max(1, i["memTotalMB"].F()), used = total - i["memAvailMB"].F(), cpus = Mathf.Max(1, i["ncpu"].F());
        body.Add(Meter("CPU", i["load"].F() / cpus, $"{i["load"].F():F1} / {i["ncpu"].I()}코어")); body.Add(Meter("메모리", used / total, $"{used / 1024:F1} / {total / 1024:F1} GB"));
        // A routed address is the useful one; the link-local one only matters when there is nothing else.
        List<Button> Ips(JToken l) { var a = (l as JArray ?? new JArray()).Select(x => x.S().Split('/')[0]).ToList(); var r = a.Where(x => !x.StartsWith("169.254.")).ToList(); return (r.Count > 0 ? r : a).Select(Copyable).ToList(); }
        VisualElement eth = Ui.Box("wrap"); foreach (var x in Ips(i["ifaces"]?["eth0"])) eth.Add(x);
        if (eth.childCount == 0) eth = Dotted(false, i["links"]?["eth0"].B() == true ? "주소 없음" : "케이블 없음");
        VisualElement wifi = null;
        if (i["wifi"] is JObject wf) {
          string ssid = wf["ssid"].S(); wifi = Ui.Box("wrap", Dotted(ssid.Length > 0, ssid.Length > 0 ? Ui.Esc(ssid) : "연결 안 됨")); if (ssid.Length > 0) foreach (var x in Ips(i["ifaces"]?["wlan0"])) wifi.Add(x);
          foreach (var r in bench.All) if (r.Role == "router" && r.Props["ssid"].S() != ssid) {
            string to = r.Props["ssid"].S(), psk = r.Props["psk"].S();
            wifi.Add(Ui.Btn(to + " 연결", () => { ui.Toast($"{to} 에 연결하는 중입니다…"); net.Send("wifi", Lab.Obj("board", e.id, "ssid", to, "psk", psk)).Then(_ => ui.Toast($"{to} 에 연결했습니다"), Fail); }, "mini"));
          }
        }
        body.Add(Facts(("유선 주소", eth), ("Wi-Fi", wifi), ("인터넷", (VisualElement)(i["inet"].B() ? Dotted(true, "연결됨") : Dotted(false, "없음 — 공유기 WAN을 인터넷 단자에"))),
          ("블루투스", (VisualElement)(i["bt"].B() ? Dotted(true, "사용 가능 " + C("hci0")) : null)), ("I2C 센서", i["i2c"] is JArray i2c && i2c.Count > 0 ? Txt(string.Join("  ", i2c.Select(a => C("0x" + a.I().ToString("x"))))) : null)));
      }
      body.Add(Facts(("로그인", Ui.Box("rowx", Copyable(b["user"].S()), Ui.Lbl("/", "muted"), Copyable(b["password"].S())))));
      bool gui = props["gui"].B();
      if (i != null) body.Add(Toggle(gui, "데스크톱 화면", !i["guiAvailable"].B() ? (gui ? "설치하는 중입니다 (10~20분). 끝나면 저절로 바뀝니다" : "아직 설치 안 됨. 켜면 먼저 설치합니다 (10~20분)") : gui ? "모니터에 바탕화면이 나옵니다" : "끄면 글자만 나오는 콘솔 화면입니다", () => Act("gui", e)));
      body.Add(Toggle(props["accel"].B(), "AI 가속", $"YOLO 등을 서버 GPU가 대신 계산합니다 (실물의 {b["accelName"].S()} 자리)", () => Act("accel", e)));
      // The experiment this board starts by itself after booting.
      var exps = (catalog["experiments"] as JObject ?? new JObject()).Properties().ToList();
      var labels = new List<string> { "없음" }; labels.AddRange(exps.Select(x => x.Value.S()));
      int cur = exps.FindIndex(x => x.Name == props["exp"].S()) + 1;
      body.Add(FieldRow("자동 실험", Drop(labels, cur, idx => { string v = idx <= 0 ? "" : exps[idx - 1].Name; cardId = ""; net.Send("prop", Lab.Obj("id", e.id, "key", "exp", "value", v)).Then(_ => ui.Toast(v.Length > 0 ? "실험을 시작합니다. 결과는 보드 화면에 나옵니다" : "실험을 멈췄습니다"), Fail); })));
      var conn = ConnectionRows(e);
      if (conn.Count > 0) body.Add(Fold("conn", "연결", conn.Count.ToString(), conn.ToArray()));
      var more = new List<VisualElement>();
      if (st["ssh"].Has()) { more.Add(H4("SSH (서버 컴퓨터 안에서)")); more.Add(Snip($"ssh -p {st["ssh"].S()} {b["user"].S()}@127.0.0.1")); }
      if (i?["usb"] is JArray usb && usb.Count > 0) { more.Add(H4("인식된 USB 장치")); more.Add(Note(string.Join("\n", usb.Select(u => Ui.Esc(u.S().Trim())).Where(u => u.Length > 0)))); }
      (string, VisualElement)[] Table(JToken t) => (t as JArray ?? new JArray()).Select(r => (r[0].S(), Txt(Ui.Esc(r[1].S())))).ToArray();
      more.Add(H4("실제 보드 사양")); more.Add(Facts(Table(b["specs"]))); more.Add(H4("이 시뮬레이터에서의 재현")); more.Add(Facts(Table(b["emulation"])));
      body.Add(Fold("more", "자세히", null, more.ToArray()));
    }

    void ThingCard(Entity e, string icon) {
      var body = cardBody; var props = e.Props; var p = e.per ?? new JObject(); string role = p["role"].S(), kind = p["kind"].S(), state = null, stateText = null;
      VisualElement how = null;          // folded instructions, shown after the connections
      void State(bool on, string yes, string no) { state = on ? "running" : "off"; stateText = on ? yes : no; }
      void How(string title, params VisualElement[] kids) => how = Fold("how", title, null, kids);
      if (role == "bootdisk") { var img = bench.BoardDef(props["image"].S()); body.Add(Facts(("담긴 OS", Txt(Ui.Esc(img?["osName"].S()))), ("맞는 보드", Txt(Ui.Esc(img?["short"].S()))), ("호스트 이름", Copyable(props["hostname"].S())))); }
      if (role == "power-strip") { bool on = !Bench.IsOff(e.obj); State(on, "켜짐", "꺼짐"); body.Add(Acts(Ab("power", on ? "스위치 끄기" : "스위치 켜기", () => Act("switch", e), on ? null : "primary"))); body.Add(Note(on ? "끄면 여기에 꽂힌 보드가 모두 꺼집니다." : "켜면 여기에 꽂힌 보드가 부팅합니다.")); }
      if (role == "printer") { body.Add(Acts(Ab("print", "가이드 인쇄", () => PrintMenu(e), "primary"))); body.Add(Note("책상 위 실험을 실물로 만들기 위한 준비물·배선·설치 순서를 A4로 뽑습니다. 켜진 PC에 USB로 연결되어 있어야 합니다.")); }
      if (role == "paper") { body.Add(Txt($"<b>{Ui.Esc(props["title"].S())}</b>  A4 {props["pages"].I()}장")); body.Add(Acts(Ab("paper", "PDF로 열기", () => OpenGuide(e), "primary"), Ab("download", "PDF로 저장", () => OpenGuide(e, true)))); }
      if (e.type == "custom") { body.Add(Txt("<b>" + Ui.Esc(props["name"].S()) + "</b>")); if (props["desc"].S().Length > 0) body.Add(Note(Ui.Esc(props["desc"].S()))); body.Add(Note("Claude에게 \"색을 바꿔 줘\"처럼 말하면 고칠 수 있습니다.")); }
      if (role == "power" && !bench.HostOf(e.id + ":ac", out _, out _)) body.Add(AlertBox("멀티탭에 안 꽂힘", "본체를 멀티탭에 끌어다 꽂아야 전기가 들어옵니다."));
      if (role == "display") {
        if (PcOf(e) != null) body.Add(Acts(Ab("pc", "PC 화면 열기", () => Act("pc", e), "primary")));
        else if (displays.SourceOf(e) == null) body.Add(AlertBox("영상 신호 없음", "HDMI 케이블을 보드나 PC에 꽂으세요."));
        else body.Add(Acts(Ab("screen", "이 화면 조작하기", () => Act("control", e), "primary"), Ab("focus", "큰 창으로 보기", () => Act("popout", e))));
      }
      if (role == "pc") {
        var s = pcs[e.id] as JObject; bool on = s != null && s["on"].B(); State(on, "켜짐", "꺼짐");
        if (!on) body.Add(AlertBox("전원이 꺼져 있음", "전원 코드를 켜진 멀티탭에 꽂으세요."));
        var names = Reach(s).Select(r => liveInfo.TryGetValue(r["board"].S(), out var l2) ? l2["hostname"].S(r["board"].S()) : r["board"].S()).Distinct().ToList(); int ns = (s?["serial"] as JArray)?.Count ?? 0;
        body.Add(Acts(Ab("pc", "PC 화면 열기", () => Act("pc", e), "primary")));
        body.Add(Facts(("접속할 보드", (VisualElement)(names.Count > 0 ? Txt(Ui.Esc(string.Join(", ", names))) : Dotted(false, "없음"))), ("시리얼", (VisualElement)(ns > 0 ? Txt($"케이블 {ns}개") : Dotted(false, "없음")))));
        How("사용법", Note("모니터 HDMI는 PC 뒤쪽에, 랜 케이블은 공유기·스위치·보드에 연결합니다. 실제 Windows가 아니라 터미널(SSH)·시리얼 모니터·성능 측정 앱이 있는 가상 PC입니다."));
      }
      if (IsCamera(e)) {
        camPreview = new Image { scaleMode = ScaleMode.ScaleToFit }; camPreview.AddToClassList("cam-preview"); body.Add(camPreview);
        bool real = props["real"].B();
        body.Add(Acts(Ab("screen", "보드 모니터에 띄우기", () => Act("camview", e), "primary"), Ab("stop", "그만 띄우기", () => Act("camstop", e))));
        if (p["view"].S() != "server") body.Add(Toggle(real, "내 실제 웹캠 쓰기", real ? "이 컴퓨터의 웹캠 영상이 보드로 갑니다" : "지금은 3D 책상을 비춥니다", () => Act("realcam", e)));
        if (real && cameras.realError != null) body.Add(AlertBox(null, cameras.realError));
        How("보드에서 쓰는 법", Note("보드에는 일반 웹캠처럼 이 장치로 보입니다."), Snip("/dev/video0"));
      }
      if (role == "eth-cable") { body.Add(Slide(e, "latencyMs", "지연", 0, 300, 5, props["latencyMs"].F(), "ms")); body.Add(Slide(e, "lossPct", "손실률", 0, 50, 1, props["lossPct"].F(), "%")); body.Add(Note("느리거나 끊기는 네트워크를 흉내 낼 때 올립니다.")); }
      if (role == "router") {
        bool up = inet.Contains(e.id); State(up, "인터넷 연결됨", "인터넷 없음");
        if (!up) body.Add(AlertBox("인터넷 없음", "WAN 포트를 인터넷 단자에 랜 케이블로 연결하세요."));
        body.Add(TextRow(e, "Wi-Fi 이름", "ssid", 32)); body.Add(TextRow(e, "비밀번호", "psk", 63));
        How("보드에서 접속하는 법", Note("보드 카드의 \"Wi-Fi 연결\"을 누르거나 콘솔에 아래처럼 입력합니다. 주소는 192.168.x.100부터 자동으로 받습니다."), Snip($"wifi-connect {props["ssid"].S()} {props["psk"].S()}"));
      }
      if (role == "label") { body.Add(TextRow(e, "제목", "text", 20)); body.Add(TextRow(e, "설명", "sub", 30)); }
      if (role == "usb-can") { State(arms.TryGetValue(e.id, out var arm) && arm["on"].B(), "전원 켜짐", "전원 꺼짐"); how = ArmCard(e, body); }
      if (kind == "block") body.Add(Note("로봇팔이 집는 블록입니다. 팔 앞 20~33 cm 안에 두세요."));
      if (kind == "zone") body.Add(Note("로봇팔이 블록을 내려놓는 자리입니다. 팔 앞 20~33 cm 안에 두세요."));
      string plain = role == "usb-display" ? "보드의 두 번째 화면을 만듭니다. 케이블을 보드 USB에, 모니터의 HDMI를 이 어댑터에 꽂으세요. 데스크톱이 켜져 있어야 나옵니다."
        : role == "usb-hub" ? "케이블을 보드에 꽂고, USB 장치를 허브 포트에 꽂습니다."
        : role == "usb-wifi" ? $"보드에 꽂으면 Wi-Fi({C("wlan0")})가 생깁니다."
        : role == "usb-bt" ? $"보드에 꽂으면 블루투스({C("hci0")})가 생깁니다. {C("bluetoothctl")}로 다른 보드를 찾고 연결합니다."
        : role == "serial-cable" ? $"양 끝을 두 보드의 USB에 꽂으면 양쪽에 {C("/dev/ttyUSB0")}이 생기고 서로 통신합니다."
        : role == "isp" ? "공유기의 <b>WAN</b> 포트를 랜 케이블로 여기에 연결하면, 그 공유기에 연결된 보드들이 인터넷을 씁니다." : null;
      if (plain != null) body.Add(Note(plain));
      bool lead = bench.HostOf(e.id + ":lead", out var lh, out _); string lib = lead && lh.type == "rdk-x5" ? "Hobot.GPIO" : "Jetson.GPIO", imp = $"import {lib} as GPIO\nGPIO.setmode(GPIO.BOARD)\n";
      if (!lead && role == "sensor") body.Add(AlertBox("아직 연결 안 됨", "리드선을 보드의 40핀 헤더에 꽂으세요."));
      if (kind == "bme280") {
        body.Add(Slide(e, "temp", "온도", -10, 60, 0.5f, props["temp"].F(24.5f), "°C")); body.Add(Slide(e, "hum", "습도", 0, 100, 1, props["hum"].F(45), "%")); body.Add(Slide(e, "pres", "기압", 900, 1100, 1, props["pres"].F(1013), "hPa"));
        body.Add(Note("여기서 바꾼 값을 보드가 그대로 읽습니다.")); How("코드에서 쓰는 법", Facts(("연결", Txt("I2C 버스 1")), ("주소", Copyable("0x76"))));
      }
      if (kind == "mpu6050") { body.Add(Slide(e, "tilt", "기울기", -90, 90, 1, props["tilt"].F(), "°")); body.Add(Note("기울이면 보드가 읽는 가속도 X·Z 값이 바뀝니다.")); How("코드에서 쓰는 법", Facts(("연결", Txt("I2C 버스 1")), ("주소", Copyable("0x68")))); }
      if (kind == "hcsr04") {
        body.Add(Slide(e, "dist", "앞 물체까지 거리", 2, 400, 1, props["dist"].F(30), "cm")); string trig = props["pins"]?["trig"].S(), echo = props["pins"]?["echo"].S();
        if (lead) { body.Add(Facts(("TRIG 핀", Txt(C(trig))), ("ECHO 핀", Txt(C(echo))))); How("코드에서 쓰는 법", Note("TRIG에 10µs 펄스를 주고 ECHO가 HIGH인 시간을 재면 거리가 나옵니다. 핀은 BOARD 번호입니다."), Snip($"{imp}GPIO.setup({trig}, GPIO.OUT)\nGPIO.setup({echo}, GPIO.IN)")); }
      }
      if (kind == "servo_sg90" && lead) { string pin = props["pin"].S(); body.Add(Facts(("신호 핀", Txt(C(pin))))); How("코드에서 쓰는 법", Note("듀티 2.5 %가 0°, 12.5 %가 180°입니다. 핀은 BOARD 번호입니다."), Snip($"{imp}GPIO.setup({pin}, GPIO.OUT)\npwm = GPIO.PWM({pin}, 50)\npwm.start(7.5)")); }
      if (kind == "oled_ssd1306" && lead) { body.Add(Note("보드가 보낸 그림이 이 화면(128×64)에 그대로 나옵니다.")); How("코드에서 쓰는 법", Facts(("연결", Txt("I2C 버스 1")), ("주소", Copyable("0x3C"))), Note("SMBus 블록 쓰기 방식만 됩니다.")); }
      string gp = p["gpio"].S();
      if (gp.Length > 0 && lead) {
        int line = props["line"].I(); string pin = props["pin"].Has() ? props["pin"].S() : Bench.PinOfLine[Mathf.Clamp(line, 0, 7)].ToString(); bool output = gp == "out";
        if (!output) {
          var press = Ab(kind == "pir" ? "sensor" : "hand", kind == "pir" ? "누르는 동안 움직임 감지" : "누르고 있기", null, "primary");
          press.RegisterCallback<PointerDownEvent>(_ => net.Post("sensorInput", Lab.Obj("id", e.id, "down", true)), TrickleDown.TrickleDown);
          press.RegisterCallback<PointerUpEvent>(_ => net.Post("sensorInput", Lab.Obj("id", e.id, "down", false)), TrickleDown.TrickleDown);
          press.RegisterCallback<PointerLeaveEvent>(_ => net.Post("sensorInput", Lab.Obj("id", e.id, "down", false)));
          body.Add(Acts(press));
        }
        body.Add(Facts(("헤더 핀", Txt(C(pin))), ("GPIO 줄", Txt(C(line.ToString())))));
        How("코드에서 쓰는 법", Note("파이썬 (핀은 BOARD 번호)"), Snip($"{imp}GPIO.setup({pin}, GPIO.{(output ? "OUT" : "IN")})\n" + (output ? $"GPIO.output({pin}, GPIO.HIGH)" : $"print(GPIO.input({pin}))")),
          Note("터미널"), Snip($"{(output ? "gpioset" : "gpioget")} $(gpiodetect | grep mcp23008 | cut -d' ' -f1) {line}{(output ? "=1" : "")}"));
      }
      var conn = ConnectionRows(e);
      if (conn.Count > 0) { body.Add(H4("연결")); body.Add(Ui.Box("conns", conn.ToArray())); }
      if (how != null) body.Add(how);
      CardHead(icon, cardTone, p["title"].S(e.type), e.id, state, stateText);
    }

    /// Fills in the robot arm's card; returns its folded instructions.
    VisualElement ArmCard(Entity e, VisualElement body) {
      arms.TryGetValue(e.id, out var a); a = a ?? new JObject();
      var h = ArmBoard(e); string busId = e.Props["bus"].S(); bool bus = busId.Length > 0 && bench.entities.ContainsKey(busId), hand = handArm == e.id;
      a["fresh"] = true;          // fill in the live values on the next frame
      if (!a["on"].B()) body.Add(AlertBox("전원이 꺼져 있음", "전원 코드를 켜진 멀티탭에 꽂으세요."));
      if (!bus && h == null) body.Add(AlertBox("보드에 연결 안 됨", "CAN-USB 케이블을 보드 USB에 꽂으세요."));
      Button Arm(string action, string icon, string label, string cls = null) {
        Button btn = null;
        btn = Ab(icon, label, () => {
          var tips = new Dictionary<string, string> { { "install", "보드에 piper_sdk 와 영상 라이브러리를 설치하는 중입니다 (몇 분 걸릴 수 있음)…" }, { "home", "원점으로 이동합니다…" }, { "expert", "카메라로 블록을 찾아 옮깁니다 (시연)…" }, { "run", "학습한 신경망이 영상을 보고 블록을 옮깁니다…" }, { "status", "상태를 읽는 중…" }, { "disable", "모터를 끕니다. 팔이 내려앉습니다…" }, { "teach", "손 교시 모드를 바꿉니다…" }, { "look", "카메라 영상에서 블록을 찾는 중…" }, { "calib", "카메라 보정: 팔이 초록 점을 여러 위치로 옮깁니다 (2~3분)…" } };
          ui.Toast(tips[action]);
          btn.SetEnabled(false);
          net.Send("armRun", Lab.Obj("id", e.id, "action", action)).Then(r => { btn.SetEnabled(true); if (armOut != null) { armOut.text = Ui.Esc(r["out"].S()); Ui.Show(armOut, armOut.text.Length > 0); } bool ok = r["code"].I() == 0; ui.Toast(ok ? "완료" : "실패: 아래 출력을 확인하세요", !ok); }, err => { btn.SetEnabled(true); Fail(err); });
        }, cls);
        return btn;
      }
      body.Add(Acts(Arm("run", "play", "스스로 집기 1회", "primary"), Arm("expert", "focus", "시연 1회"), Arm("home", "home", "원점으로"), Arm("disable", "power", "모터 끄기"),
        Ab("hand", hand ? "손 놓기" : "손으로 잡기", () => {
          if (handArm == e.id) { net.Send("armHand", Lab.Obj("id", e.id, "point", null)).Then(null, _ => { }); handArm = null; }
          else { handArm = e.id; ui.Toast("그리퍼를 잡았습니다. 화면을 누른 채 끌면 그 방향으로 당깁니다"); }
          handDrag = false; Refresh(e);
        }, hand ? "primary" : null), Arm("status", "gauge", "상태 읽기")));
      armOut = Ui.Lbl("", "out"); Ui.UseMono(armOut); Ui.Show(armOut, false); body.Add(armOut);
      body.Add(H4("관절 각도")); var joints = Ui.Box("joints"); armQ = new Label[6];
      for (int i = 0; i < 6; i++) { armQ[i] = Ui.Lbl("–", "joint-v"); joints.Add(Ui.Box(i == 5 ? "joint last" : "joint", Ui.Lbl((i + 1).ToString(), "joint-n"), armQ[i])); }
      body.Add(joints);
      armEn = Ui.Lbl(""); armG = Ui.Lbl("");
      body.Add(Facts(("모터", armEn), ("그리퍼", armG), ("조종하는 보드", (VisualElement)(bus ? Txt($"{Ui.Esc(busId)}와 같은 선") : h != null ? Dotted(a["link"].B(), Ui.Esc(NameOf(h)) + (a["link"].B() ? "" : " (꺼져 있음)")) : Dotted(false, "없음")))));
      if (h != null) { bool on = h.Props["exp"].S() == "piper"; body.Add(Toggle(on, "자동 실험", "카메라 보정 → 시연 모으기 → 학습 → 계속 반복", () => { cardId = ""; net.Send("prop", Lab.Obj("id", h.id, "key", "exp", "value", on ? "" : "piper")).Then(_ => { Refresh(e); ui.Toast(on ? "자동 실험을 껐습니다" : "카메라 보정 → 시연 모으기 → 학습 → 반복을 시작합니다. 진행 상황은 보드 화면에 나옵니다"); }, Fail); })); }
      var others = bench.All.Where(x => x.type == "piper_arm" && x.id != e.id).ToList();
      if (others.Count > 0) {
        var labels = new List<string> { "혼자 쓰기" }; labels.AddRange(others.Select(x => $"{x.id}와 같이 쓰기"));
        body.Add(FieldRow("CAN 선 공유", Drop(labels, others.FindIndex(x => x.id == busId) + 1, i => { string v = i <= 0 ? "" : others[i - 1].id; net.Send("prop", Lab.Obj("id", e.id, "key", "bus", "value", v)).Then(_ => ui.Toast(v.Length > 0 ? $"{v} 와 CAN 선을 병렬로 이었습니다 (같은 버스)" : "CAN 버스를 분리했습니다"), Fail); })));
      }
      body.Add(Fold("prep", "준비 · 점검", null, Acts(Arm("install", "download", "프로그램 설치"), Arm("calib", "camera", "카메라 보정"), Arm("look", "front", "카메라로 찾기"), Arm("teach", "hand", "손 교시 모드"))));
      return Fold("how", "사용법", null, Note($"보드에서 제조사 프로그램 {C("piper_sdk")}가 {C("can0")}으로 팔을 움직입니다. 모터를 끄면 제 무게로 내려앉고, 책상에 닿으면 멈춥니다. \"손으로 잡기\"를 켜고 화면을 끌면 그리퍼를 당깁니다(모터가 꺼졌거나 손 교시 모드일 때 잘 움직임)."),
        Snip("piper-ctl status | home | joint … | pose … | line … | grip mm | teach"), Snip("piper-pick look | calibrate | collect | train | run"), Note("자동 실험이 도는 동안에는 버튼 동작과 겹치니 끄고 쓰세요."));
    }

    // Live picture in a webcam's card.
    void PreviewTick() {
      var e = bench?.selected;
      if (camPreview == null || e == null || !IsCamera(e) || card.style.display == DisplayStyle.None) return;
      if (e.per["view"].S() == "server") {
        // That camera's picture is drawn by the server: ask it for the latest frame.
        net.Send("camshot", Lab.Obj("camera", e.id)).Then(r => {
          string b64 = r?.Type == JTokenType.String ? r.S() : r?["jpeg"].S();
          if (string.IsNullOrEmpty(b64) || camPreview == null) return;
          int comma = b64.IndexOf(','); if (comma >= 0) b64 = b64.Substring(comma + 1);
          try { var t = camPreview.image as Texture2D; if (t == null || t.name != "shot") { t = new Texture2D(2, 2) { name = "shot" }; camPreview.image = t; } t.LoadImage(Convert.FromBase64String(b64)); camPreview.MarkDirtyRepaint(); } catch { }
        }, _ => { });
        return;
      }
      var tex = cameras.Preview(e);
      if (tex != null) { camPreview.image = tex; camPreview.MarkDirtyRepaint(); }
    }

    void Act(string name, Entity e) {
      var props = e.Props;
      switch (name) {
        case "power": {
          void Press() => net.Send("powerButton", Lab.Obj("board", e.id)).Then(_ => ui.Toast("전원 버튼을 눌렀습니다"), Fail);
          if (BoardOn(e)) ui.Ask($"{NameOf(e)} 전원을 끌까요?", "실행 중인 프로그램과 실험이 멈춥니다. 같은 실험실을 보는 다른 사람에게도 꺼집니다.", "전원 끄기", true, Press); else Press();
          break;
        }
        case "screen": { var m = bench.All.FirstOrDefault(x => x.Role == "display" && displays.SourceOf(x) == e && SpanOf(x).head == 0); OpenScreen(e, m != null ? SpanOf(m) : (0, 1)); break; }
        case "console": OpenConsole(e.id); break;
        case "focus": bench.Focus(e); break;
        case "bench": OpenBench(e.id); break;
        case "accel": cardId = ""; net.Send("prop", Lab.Obj("id", e.id, "key", "accel", "value", !props["accel"].B())).Then(null, Fail); break;
        case "realcam": cardId = ""; cameras.realTried = false; net.Send("prop", Lab.Obj("id", e.id, "key", "real", "value", !props["real"].B())).Then(_ => ui.root.schedule.Execute(() => Refresh(e)).StartingIn(1500), Fail); break;
        case "pc": OpenPC(e.Role == "pc" ? e : PcOf(e)); break;
        case "gui": { bool on = !props["gui"].B(); cardId = ""; net.Send("prop", Lab.Obj("id", e.id, "key", "gui", "value", on)).Then(_ => ui.Toast(on ? "데스크톱을 켜는 중입니다. 화면이 나오기까지 1분쯤 걸립니다" : "텍스트 콘솔로 돌아갑니다"), Fail); break; }
        case "switch": cardId = ""; net.Send("prop", Lab.Obj("id", e.id, "key", "on", "value", Bench.IsOff(e.obj))).Then(null, Fail); break;
        case "control": EnterControl(e); break;
        case "camview": ui.Toast("보드에서 카메라 영상을 띄우는 중입니다…"); net.Send("camview", Lab.Obj("camera", e.id, "on", true)).Then(_ => ui.Toast("보드 모니터에 웹캠 영상이 나옵니다"), Fail); break;
        case "camstop": net.Send("camview", Lab.Obj("camera", e.id, "on", false)).Then(_ => ui.Toast("카메라 영상을 껐습니다"), Fail); break;
        case "remove": {
          var all = bench.sel.Count > 0 ? bench.sel.ToList() : new List<Entity> { e }; var on = all.Where(BoardOn).ToList();
          void Go() {
            bench.Select(null); int left = all.Count, gone = 0;
            void One(bool ok) {
              if (ok) gone++;
              if (--left > 0 || gone == 0) return;
              ui.Toast(all.Count > 1 ? $"{gone}개를 치웠습니다" : $"{(all[0].board != null ? all[0].board["short"].S() : all[0].per?["title"].S(all[0].type) ?? all[0].type)}을(를) 치웠습니다", false, "되돌리기", () => { for (int i = 0; i < gone; i++) net.Send("undo").Then(null, Fail); });
            }
            foreach (var x in all) net.Send("remove", Lab.Obj("id", x.id)).Then(_ => One(true), err => { Fail(err); One(false); });
          }
          if (on.Count > 0) ui.Ask($"켜져 있는 보드{(on.Count > 1 ? $" {on.Count}대" : "")}를 치울까요?", $"{string.Join(", ", on.Select(NameOf))}의 전원이 꺼지고 실험이 멈춥니다.", "치우기", true, Go); else Go();
          break;
        }
        case "dup": Duplicate(); break;
        case "popout": { var b = displays.SourceOf(e); if (b != null) OpenScreen(b, SpanOf(e)); else ui.Toast("이 모니터의 HDMI 케이블이 보드에 꽂혀 있지 않습니다", true); break; }
      }
    }
  }
}
