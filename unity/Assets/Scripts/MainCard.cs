// The info card of the selected object (renderCard / act / armCard in web/js/main.js).
using System;
using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace BoardLab {
  public sealed partial class Main {
    VisualElement card, cardBody; Label cardTitle; string cardId = ""; bool cardHover;
    Label armQ, armG, armEn, armOut; Image camPreview;

    void BuildCard() {
      card = ui.Float("card", "", "card", () => bench.Select(null), out var body, out cardTitle);
      var sv = new ScrollView(ScrollViewMode.Vertical); sv.style.maxHeight = Length.Percent(100);
      sv.AddToClassList("card-body"); body.Add(sv); cardBody = sv.contentContainer;
      card.style.maxHeight = Length.Percent(72);
      card.RegisterCallback<PointerEnterEvent>(_ => cardHover = true); card.RegisterCallback<PointerLeaveEvent>(_ => cardHover = false);
      Ui.Show(card, false);
    }

    string NameOf(Entity e) => e.board != null ? $"{e.board["short"].S()} ({e.id})" : e.per?["title"].S(e.type) ?? e.type;
    VisualElement Kv(string k, VisualElement v) { v.AddToClassList("v"); return Ui.Box("kv", Ui.Lbl(Ui.Esc(k), "k"), v); }
    VisualElement Kv(string k, string richText) => Kv(k, Ui.Lbl(richText));
    VisualElement P(string richText, string cls = null) => Ui.Lbl(richText, cls);
    VisualElement State(string cls, string text) => Ui.Lbl(text, "state " + cls);
    VisualElement Row(params VisualElement[] kids) => Ui.Box("card-row", kids);
    void Refresh(Entity e) { cardId = ""; RenderCard(e); }

    VisualElement SliderRow(Entity e, string prop, float min, float max, float step, float value, string unit) {
      var s = new Slider(min, max) { value = value }; s.style.width = 110;
      var l = Ui.Lbl($"{value} {unit}"); l.style.marginLeft = 6;
      s.RegisterValueChangedCallback(ev => { float v = Mathf.Round(ev.newValue / step) * step; l.text = $"{v:0.##} {unit}"; });
      s.RegisterCallback<PointerCaptureOutEvent>(_ => net.Send("prop", Lab.Obj("id", e.id, "key", prop, "value", Mathf.Round(s.value / step) * step)).Then(null, Fail));
      return Ui.Box("rowx", s, l);
    }
    TextField TextRow(Entity e, string key, string value, int max) {
      var t = new TextField { value = value ?? "", maxLength = max, isDelayed = true }; t.style.width = 150;
      t.RegisterValueChangedCallback(ev => net.Send("prop", Lab.Obj("id", e.id, "key", key, "value", ev.newValue.Trim())).Then(null, Fail));
      return t;
    }
    DropdownField Drop(List<string> labels, int index, Action<int> pick) {
      var d = new DropdownField(labels, Mathf.Clamp(index, 0, Mathf.Max(0, labels.Count - 1))); d.style.maxWidth = 190; d.style.flexShrink = 1;
      d.RegisterValueChangedCallback(ev => pick(labels.IndexOf(ev.newValue)));
      return d;
    }

    /// Where each of this object's plugs is, and what is in each of its ports.
    List<VisualElement> ConnectionRows(Entity e) {
      var rows = new List<VisualElement>();
      var all = new List<Plug>(e.plugs); if (e.bodyPlug != null) all.Add(e.bodyPlug);
      foreach (var p in all) {
        string label = p.body ? "콘센트" : e.kind == "cable" ? $"끝 {p.cable.ToUpper()}" : e.kind == "selfplug" ? "꽂힌 곳" : p.type;
        if (bench.HostOf(p.key, out var host, out var port)) {
          string key = p.key;
          rows.Add(Kv(label, Ui.Box("rowx", Ui.Lbl($"{Ui.Esc(NameOf(host))} · {Ui.Esc(port.label)}"), Ui.Btn("뽑기", () => { cardId = ""; net.Send("disconnect", Lab.Obj("plug", key)).Then(null, Fail); }, "mini"))));
        } else {
          // Not plugged in: offer every port it fits, so it can be connected without dragging.
          var c = bench.Candidates(p);
          if (c.Count == 0) { rows.Add(Kv(label, "안 꽂힘 (맞는 빈 포트 없음)")); continue; }
          var labels = new List<string> { "꽂을 곳 선택…" }; labels.AddRange(c.Select((x, i) => $"{NameOf(x.entity)} · {x.port.label}" + (c.Take(i).Any(y => NameOf(y.entity) == NameOf(x.entity) && y.port.label == x.port.label) ? $" ({x.entity.id})" : "")));
          string key = p.key;
          rows.Add(Kv(label, Drop(labels, 0, i => { if (i <= 0) return; cardId = ""; net.Send("connect", Lab.Obj("plug", key, "obj", c[i - 1].entity.id, "port", c[i - 1].port.id)).Then(null, Fail); })));
        }
      }
      foreach (var port in e.ports) {
        string occ = bench.Occupant(e.id, port.id);
        if (occ != null && bench.plugs.TryGetValue(occ, out var who)) rows.Add(Kv(port.label, Ui.Esc(who.owner.per?["title"].S(who.owner.id) ?? who.owner.id)));
      }
      return rows;
    }

    void RenderCard(Entity e) {
      if (card == null) return;
      if (e == null) { Ui.Show(card, false); cardId = ""; return; }
      if (bench.sel.Count > 1) {
        Ui.Show(card, true); cardId = "";
        cardTitle.text = $"{bench.sel.Count}개 선택됨";
        cardBody.Clear();
        cardBody.Add(P("하나를 끌면 함께 움직입니다.", "muted"));
        cardBody.Add(Row(Ui.Btn("복제", Duplicate), Ui.Btn("모두 치우기", () => Act("remove", e))));
        return;
      }
      // Do not rebuild under the pointer: it would eat clicks and reset sliders.
      if (card.style.display != DisplayStyle.None && cardId == e.id && cardHover) return;
      Ui.Show(card, true); cardId = e.id;
      cardTitle.text = e.board != null ? e.board["short"].S() : e.per?["title"].S(e.type) ?? e.type;
      var body = cardBody; body.Clear();
      armQ = armG = armEn = armOut = null; camPreview = null;
      var conn = ConnectionRows(e);
      var o = e.obj; var props = e.Props;
      if (e.board != null) {
        var b = e.board; var st = bench.status.TryGetValue(e.id, out var sj) ? sj : new JObject { ["state"] = "off" };
        string state = st["state"].S("off");
        JObject i = state == "running" && liveInfo.TryGetValue(e.id, out var li) ? li : null;
        body.Add(Ui.Box("rowx", State(state, StateLabel.TryGetValue(state, out var sl) ? sl : state), Ui.Lbl(Ui.Esc(e.id), "muted")));
        if (st["why"] is JArray why && why.Count > 0) body.Add(P("켜려면: " + Ui.Esc(string.Join(", ", why.Select(x => x.S()))), "muted"));
        else if (st["msg"].S().Length > 0) body.Add(P(Ui.Esc(st["msg"].S()), "muted"));
        if (!b["imageReady"].B(true)) body.Add(P("이 보드의 OS 이미지가 아직 없습니다.", "muted"));
        if (i != null) {
          body.Add(Kv("이름", Ui.Code(i["hostname"].S())));
          var eth = (i["ifaces"]?["eth0"] as JArray ?? new JArray()).Select(x => x.S()).ToList();
          body.Add(Kv("eth0", Ui.Esc(eth.Count > 0 ? string.Join(", ", eth) : i["links"]?["eth0"].B() == true ? "주소 없음" : "케이블 없음")));
          body.Add(Kv("부하", $"{i["load"].F():F2} / {i["ncpu"].I()}코어 · 메모리 {i["memTotalMB"].I() - i["memAvailMB"].I()}/{i["memTotalMB"].I()} MB"));
        }
        body.Add(Kv("계정", $"{Ui.Code(b["user"].S())} / {Ui.Code(b["password"].S())}"));
        if (i?["wifi"] is JObject wf) {
          var wl = (i["ifaces"]?["wlan0"] as JArray ?? new JArray()).Select(x => x.S()).ToList();
          body.Add(Kv("Wi-Fi", wf["ssid"].S().Length > 0 ? $"{Ui.Esc(wf["ssid"].S())} · {Ui.Esc(wl.Count > 0 ? string.Join(", ", wl) : "주소 없음")}" : "연결 안 됨 (wlan0)"));
        }
        if (i != null && i["bt"].B()) body.Add(Kv("블루투스", Ui.Code("hci0") + " 사용 가능"));
        if (i != null) body.Add(Kv("인터넷", i["inet"].B() ? "연결됨 (공유기 경유)" : "없음 — 공유기 WAN을 인터넷 단자에 연결해야 함"));
        if (i?["i2c"] is JArray i2c && i2c.Count > 0) body.Add(Kv("I2C", string.Join(" ", i2c.Select(a => Ui.Code("0x" + a.I().ToString("x")))) + " (버스 1)"));
        if (i?["wifi"] is JObject wf2) foreach (var r in bench.All) if (r.Role == "router" && r.Props["ssid"].S() != wf2["ssid"].S()) {
          var rr = r;
          body.Add(Row(Ui.Btn($"Wi-Fi 연결: {rr.Props["ssid"].S()}", () => { ui.Toast($"{rr.Props["ssid"].S()} 에 연결하는 중입니다…"); net.Send("wifi", Lab.Obj("board", e.id, "ssid", rr.Props["ssid"].S(), "psk", rr.Props["psk"].S())).Then(_ => ui.Toast($"{rr.Props["ssid"].S()} 에 연결했습니다"), Fail); })));
        }
        body.Add(Row(Ui.Btn("전원 버튼", () => Act("power", e)), Ui.Btn("콘솔", () => Act("console", e)), Ui.Btn("성능 측정", () => Act("bench", e)), Ui.Btn("가까이", () => Act("focus", e))));
        // Text console or desktop on the board's screen.
        bool gui = props["gui"].B();
        if (i != null) {
          body.Add(Row(Ui.Btn(gui ? "데스크톱 끄기 (텍스트 콘솔로)" : "데스크톱 화면 켜기 (GUI)", () => Act("gui", e), gui ? null : "primary")));
          if (gui) body.Add(P("모니터에 데스크톱이 나옵니다. 바탕화면의 <b>YOLO Detect</b> 를 더블클릭하면 웹캠 물체 인식이 시작됩니다 (웹캠을 보드에 꽂아 두세요).", "muted"));
          if (!i["guiAvailable"].B()) body.Add(P(gui ? "이 SD 카드에 데스크톱을 설치하는 중입니다. 10~20분 걸리고, 끝나면 화면이 저절로 바뀝니다." : "이 SD 카드에는 데스크톱(GUI)이 아직 없습니다. 켜면 먼저 설치합니다(10~20분).", "muted"));
        }
        if (gui && props["exp"].S().Length > 0) body.Add(P("실험 화면(상태판·그래프·로그 터미널)이 데스크톱에 뜹니다. 모니터를 두 대 달면(Jetson은 HDMI와 DP, RDK X5는 USB-HDMI 어댑터) 화면이 둘로 나뉩니다.", "muted"));
        bool accel = props["accel"].B(); string an = b["accelName"].S();
        body.Add(Row(Ui.Btn(accel ? $"{an} 가속 끄기" : $"{an} 가속 켜기", () => Act("accel", e), accel ? null : "primary")));
        if (accel) body.Add(P($"YOLO 등 추론을 서버의 가속기가 대신 수행합니다 (실물의 {Ui.Esc(an)} 자리). 끄면 보드 CPU로 느리게 실행됩니다.", "muted"));
        // The experiment this board starts by itself after booting.
        var exps = (catalog["experiments"] as JObject ?? new JObject()).Properties().ToList();
        var labels = new List<string> { "없음" }; labels.AddRange(exps.Select(x => x.Value.S()));
        int cur = exps.FindIndex(x => x.Name == props["exp"].S()) + 1;
        body.Add(Kv("자동 실험", Drop(labels, cur, idx => { string v = idx <= 0 ? "" : exps[idx - 1].Name; cardId = ""; net.Send("prop", Lab.Obj("id", e.id, "key", "exp", "value", v)).Then(_ => ui.Toast(v.Length > 0 ? "실험을 시작합니다. 결과는 보드 화면에 나옵니다" : "실험을 멈췄습니다"), Fail); })));
        var det = new Foldout { text = "자세히", value = false };
        if (st["ssh"].Has()) { det.Add(Ui.Lbl("SSH", "h4")); det.Add(P(Ui.Code($"ssh -p {st["ssh"].S()} {b["user"].S()}@127.0.0.1"))); }
        if (i?["usb"] is JArray usb && usb.Count > 0) { det.Add(Ui.Lbl("인식된 USB 장치", "h4")); foreach (var u in usb) det.Add(P(Ui.Esc(u.S()))); }
        if (conn.Count > 0) { det.Add(Ui.Lbl("연결", "h4")); foreach (var r in conn) det.Add(r); }
        det.Add(Ui.Lbl("실제 보드 사양", "h4")); foreach (var r in b["specs"] as JArray ?? new JArray()) det.Add(Kv(r[0].S(), Ui.Esc(r[1].S())));
        det.Add(Ui.Lbl("이 시뮬레이터에서의 재현", "h4")); foreach (var r in b["emulation"] as JArray ?? new JArray()) det.Add(Kv(r[0].S(), Ui.Esc(r[1].S())));
        body.Add(det);
      } else {
        var p = e.per ?? new JObject(); string role = p["role"].S(), kind = p["kind"].S();
        if (role == "bootdisk") { var img = bench.BoardDef(props["image"].S()); body.Add(Kv("담긴 OS", Ui.Esc(img?["osName"].S()))); body.Add(Kv("대상 보드", Ui.Esc(img?["short"].S()))); body.Add(Kv("호스트 이름", Ui.Code(props["hostname"].S()))); }
        if (role == "power-strip") { bool off = Bench.IsOff(o); body.Add(Ui.Box("rowx", State(off ? "off" : "running", off ? "스위치 꺼짐" : "스위치 켜짐"))); body.Add(Row(Ui.Btn(off ? "켜기" : "끄기", () => Act("switch", e), "primary"))); }
        if (role == "power") body.Add(P("본체를 멀티탭에 끌어다 꽂아야 전기가 들어옵니다.", "muted"));
        if (role == "display") body.Add(PcOf(e) != null ? Row(Ui.Btn("PC 화면 열기", () => Act("pc", e), "primary")) : Row(Ui.Btn("이 화면 앞에 앉기", () => Act("control", e), "primary"), Ui.Btn("큰 창으로 보기", () => Act("popout", e))));
        if (role == "pc") {
          var s = pcs[e.id] as JObject; bool on = s != null && s["on"].B();
          var boards = Reach(s);
          body.Add(Ui.Box("rowx", State(on ? "running" : "off", on ? "켜짐" : "꺼짐")));
          body.Add(Kv("네트워크", boards.Count > 0 ? Ui.Esc(string.Join(", ", boards.Select(r => liveInfo.TryGetValue(r["board"].S(), out var li2) ? li2["hostname"].S(r["board"].S()) : r["board"].S()))) + " 에 닿음" : "연결된 보드 없음"));
          int ns = (s?["serial"] as JArray)?.Count ?? 0; body.Add(Kv("시리얼", ns > 0 ? $"{ns}개 케이블" : "없음"));
          body.Add(Row(Ui.Btn("PC 화면 열기", () => Act("pc", e), "primary")));
          body.Add(P("전원 코드는 멀티탭에, 모니터 HDMI는 PC 뒤쪽에, 랜 케이블은 공유기·스위치·보드에 연결합니다. 실제 Windows가 아니라 터미널(SSH)·시리얼 모니터·성능 측정 앱이 있는 가상 PC입니다.", "muted"));
        }
        if (IsCamera(e)) {
          camPreview = new Image { scaleMode = ScaleMode.ScaleToFit }; camPreview.AddToClassList("cam-preview"); body.Add(camPreview);
          bool real = props["real"].B();
          body.Add(P((real ? "이 PC의 실제 웹캠 영상입니다." : "카메라가 지금 보고 있는 장면(3D 책상)입니다.") + " 보드에서는 " + Ui.Code("/dev/video0") + " 으로 들어옵니다.", "muted"));
          if (p["view"].S() != "server") body.Add(Row(Ui.Btn(real ? "3D 장면으로 되돌리기" : "내 실제 웹캠 영상 쓰기", () => Act("realcam", e), real ? null : "primary")));
          if (real && cameras.realError != null) body.Add(P($"<color=#fbbf24>{Ui.Esc(cameras.realError)}</color>"));
          body.Add(Row(Ui.Btn("보드 모니터에 띄우기", () => Act("camview", e), "primary"), Ui.Btn("끄기", () => Act("camstop", e))));
        }
        if (role == "eth-cable") { body.Add(Kv("지연", SliderRow(e, "latencyMs", 0, 300, 5, props["latencyMs"].F(), "ms"))); body.Add(Kv("손실률", SliderRow(e, "lossPct", 0, 50, 1, props["lossPct"].F(), "%"))); }
        if (role == "router") {
          body.Add(Kv("Wi-Fi 이름", TextRow(e, "ssid", props["ssid"].S(), 32))); body.Add(Kv("비밀번호", TextRow(e, "psk", props["psk"].S(), 63)));
          body.Add(P("LAN 포트와 Wi-Fi가 한 네트워크이고 DHCP로 192.168.x.100부터 주소를 줍니다. 보드에서는 " + Ui.Code("wifi-connect 이름 비밀번호") + ".", "muted"));
          bool up = inet.Contains(e.id);
          body.Add(Ui.Box("rowx", State(up ? "running" : "off", up ? "인터넷 연결됨" : "인터넷 없음"), Ui.Lbl(up ? "" : "WAN 포트를 인터넷 단자에 연결하세요", "muted")));
        }
        if (role == "printer") { body.Add(P("책상 위 실험을 실물로 만들기 위한 준비물·배선·설치 순서를 A4로 인쇄합니다. 켜진 PC에 USB로 연결되어 있어야 합니다.", "muted")); body.Add(Row(Ui.Btn("가이드 인쇄…", () => PrintMenu(e), "primary"))); }
        if (role == "paper") { body.Add(P(Ui.Esc(props["title"].S()) + $" · A4 {props["pages"].I()}장")); body.Add(Row(Ui.Btn("PDF로 열기", () => OpenGuide(e), "primary"), Ui.Btn("PDF로 저장", () => OpenGuide(e, true)))); }
        if (e.type == "custom") body.Add(P("<b>" + Ui.Esc(props["name"].S()) + "</b> " + Ui.Esc(props["desc"].S())));
        if (role == "label") {
          body.Add(Kv("제목", TextRow(e, "text", props["text"].S(), 20))); body.Add(Kv("설명", TextRow(e, "sub", props["sub"].S(), 30)));
        }
        if (role == "usb-can") ArmCard(e, body);
        if (role == "prop" && e.type != "custom") body.Add(P(kind == "block" ? "로봇팔이 집는 블록입니다. 팔 앞 20~33 cm 안에 두세요." : "로봇팔이 블록을 내려놓는 자리입니다. 팔 앞 20~33 cm 안에 두세요.", "muted"));
        if (role == "usb-display") body.Add(P("케이블을 보드 USB에, 모니터의 HDMI 케이블을 이 어댑터에 꽂으면 그 모니터가 보드의 두 번째 화면이 됩니다(데스크톱이 켜져 있을 때).", "muted"));
        if (role == "usb-hub") body.Add(P("케이블을 보드에 꽂고, USB 장치를 허브 포트에 꽂습니다.", "muted"));
        if (role == "usb-wifi") body.Add(P("보드에 꽂으면 " + Ui.Code("wlan0") + " 이 생깁니다. 공유기의 Wi-Fi 이름이 검색됩니다.", "muted"));
        if (role == "usb-bt") body.Add(P("보드에 꽂으면 " + Ui.Code("hci0") + " 이 생깁니다. " + Ui.Code("bluetoothctl") + " 로 다른 보드를 찾고 연결합니다.", "muted"));
        if (role == "serial-cable") body.Add(P("양 끝을 두 보드의 USB에 꽂으면 양쪽에 " + Ui.Code("/dev/ttyUSB0") + " 이 생기고 서로 시리얼 통신합니다.", "muted"));
        if (kind == "bme280") {
          body.Add(Kv("온도", SliderRow(e, "temp", -10, 60, 0.5f, props["temp"].F(24.5f), "°C"))); body.Add(Kv("습도", SliderRow(e, "hum", 0, 100, 1, props["hum"].F(45), "%"))); body.Add(Kv("기압", SliderRow(e, "pres", 900, 1100, 1, props["pres"].F(1013), "hPa")));
          body.Add(P("40핀 헤더에 꽂으면 I2C 버스 1의 주소 " + Ui.Code("0x76") + " 에서 읽힙니다.", "muted"));
        }
        if (kind == "mpu6050") { body.Add(Kv("기울기", SliderRow(e, "tilt", -90, 90, 1, props["tilt"].F(), "°"))); body.Add(P("I2C 버스 1의 주소 " + Ui.Code("0x68") + ". 기울이면 가속도 X·Z 값이 바뀝니다.", "muted")); }
        bool leadIn = bench.HostOf(e.id + ":lead", out var lh, out _);
        string lib = leadIn && lh.type == "rdk-x5" ? "Hobot.GPIO" : "Jetson.GPIO";
        if (kind == "hcsr04") {
          body.Add(Kv("거리", SliderRow(e, "dist", 2, 400, 1, props["dist"].F(30), "cm")));
          if (leadIn) { body.Add(P($"TRIG 핀 {Ui.Code(props["pins"]?["trig"].S())} · ECHO 핀 {Ui.Code(props["pins"]?["echo"].S())} (BOARD 번호)")); body.Add(P(Ui.Code($"import {lib} as GPIO") + " 로 TRIG에 10µs 펄스를 주고 ECHO가 HIGH인 시간을 재면 위 거리가 나옵니다.", "muted")); }
          else body.Add(P("리드선을 보드의 40핀 헤더에 꽂으세요.", "muted"));
        }
        if (kind == "servo_sg90") {
          if (leadIn) { body.Add(P($"신호 핀 {Ui.Code(props["pin"].S())} (BOARD 번호)")); body.Add(P(Ui.Code($"pwm = GPIO.PWM({props["pin"].S()}, 50); pwm.start(7.5)") + " — 듀티 2.5 %(0°) ~ 12.5 %(180°)에 따라 날개가 돕니다.", "muted")); }
          else body.Add(P("리드선을 보드의 40핀 헤더에 꽂으세요.", "muted"));
        }
        if (kind == "oled_ssd1306") body.Add(P("I2C 버스 1의 주소 " + Ui.Code("0x3C") + ". 보드에서 SMBus로 보낸 명령·화면 데이터가 이 화면에 그대로 나옵니다 (128×64). SMBus 블록 쓰기 방식만 지원합니다.", "muted"));
        if (role == "isp") body.Add(P("공유기의 <b>WAN</b> 포트를 랜 케이블로 이 단자에 연결하면, 그 공유기에 연결된 보드들이 인터넷을 쓸 수 있습니다.", "muted"));
        string gp = p["gpio"].S();
        if (gp.Length > 0) {
          int line = props["line"].I(); string pin = props["pin"].Has() ? props["pin"].S() : Bench.PinOfLine[Mathf.Clamp(line, 0, 7)].ToString();
          if (leadIn) {
            body.Add(P($"헤더 핀 {Ui.Code(pin)} (BOARD 번호) · GPIO 줄 {Ui.Code(line.ToString())} (칩 {Ui.Code("mcp23008")})"));
            body.Add(P("라이브러리: " + Ui.Code($"import {lib} as GPIO; GPIO.setmode(GPIO.BOARD); GPIO.setup({pin}, GPIO.{(gp == "out" ? "OUT" : "IN")})"), "muted"));
            body.Add(P(gp == "out" ? "켜기: " + Ui.Code($"gpioset $(gpiodetect | grep mcp23008 | cut -d' ' -f1) {line}=1") : "읽기: " + Ui.Code($"gpioget $(gpiodetect | grep mcp23008 | cut -d' ' -f1) {line}"), "muted"));
          } else body.Add(P("리드선을 보드의 40핀 헤더에 꽂으세요.", "muted"));
          if (gp == "in") {
            var press = Ui.Btn(kind == "pir" ? "누르고 있는 동안 움직임 감지" : "누르고 있는 동안 눌림", null, "primary");
            press.RegisterCallback<PointerDownEvent>(_ => net.Post("sensorInput", Lab.Obj("id", e.id, "down", true)), TrickleDown.TrickleDown);
            press.RegisterCallback<PointerUpEvent>(_ => net.Post("sensorInput", Lab.Obj("id", e.id, "down", false)), TrickleDown.TrickleDown);
            press.RegisterCallback<PointerLeaveEvent>(_ => net.Post("sensorInput", Lab.Obj("id", e.id, "down", false)));
            body.Add(Row(press));
          }
        }
        foreach (var r in conn) body.Add(r);
      }
      body.Add(Row(Ui.Btn("복제", Duplicate), Ui.Btn("치우기", () => Act("remove", e))));
    }

    void ArmCard(Entity e, VisualElement body) {
      arms.TryGetValue(e.id, out var a); a = a ?? new JObject();
      var h = ArmBoard(e); string busId = e.Props["bus"].S();
      bool bus = busId.Length > 0 && bench.entities.ContainsKey(busId);
      a["fresh"] = true;          // fill in the live values on the next frame
      var others = bench.All.Where(x => x.type == "piper_arm" && x.id != e.id).ToList();
      body.Add(Kv("전원", a["on"].B() ? Ui.Box("rowx", State("running", "켜짐")) : Ui.Box("rowx", State("off", "꺼짐"), Ui.Lbl("전원 코드를 켜진 멀티탭에"))));
      body.Add(Kv("CAN", bus ? $"{Ui.Esc(busId)} 의 CAN 버스에 병렬 연결" : h != null ? $"{Ui.Esc(h.id)} 의 {Ui.Code("can")} 인터페이스{(a["link"].B() ? "" : " (보드가 꺼져 있음)")}" : "미연결 — CAN-USB 케이블을 보드 USB에"));
      armEn = Ui.Lbl(""); body.Add(Kv("모터", armEn));
      armQ = Ui.Lbl(""); body.Add(Kv("관절 (°)", armQ));
      armG = Ui.Lbl(""); body.Add(Kv("그리퍼", armG));
      if (others.Count > 0) {
        var labels = new List<string> { "단독 (자기 CAN-USB)" }; labels.AddRange(others.Select(x => $"{x.id} 와 같은 버스"));
        body.Add(Kv("버스 공유", Drop(labels, others.FindIndex(x => x.id == busId) + 1, i => { string v = i <= 0 ? "" : others[i - 1].id; net.Send("prop", Lab.Obj("id", e.id, "key", "bus", "value", v)).Then(_ => ui.Toast(v.Length > 0 ? $"{v} 와 CAN 선을 병렬로 이었습니다 (같은 버스)" : "CAN 버스를 분리했습니다"), Fail); })));
      }
      Button Arm(string label, string action, string cls = null) {
        Button btn = null;
        btn = Ui.Btn(label, () => {
          var tips = new Dictionary<string, string> { { "install", "보드에 piper_sdk 와 영상 라이브러리를 설치하는 중입니다 (몇 분 걸릴 수 있음)…" }, { "home", "원점으로 이동합니다…" }, { "expert", "카메라로 블록을 찾아 옮깁니다 (시연)…" }, { "run", "학습한 신경망이 영상을 보고 블록을 옮깁니다…" }, { "status", "상태를 읽는 중…" }, { "disable", "모터를 끕니다. 팔이 내려앉습니다…" }, { "teach", "손 교시 모드를 바꿉니다…" }, { "look", "카메라 영상에서 블록을 찾는 중…" }, { "calib", "카메라 보정: 팔이 초록 점을 여러 위치로 옮깁니다 (2~3분)…" } };
          ui.Toast(tips[action]);
          btn.SetEnabled(false);
          net.Send("armRun", Lab.Obj("id", e.id, "action", action)).Then(r => { btn.SetEnabled(true); if (armOut != null) armOut.text = Ui.Esc(r["out"].S()); bool ok = r["code"].I() == 0; ui.Toast(ok ? "완료" : "실패: 아래 출력을 확인하세요", !ok); }, err => { btn.SetEnabled(true); Fail(err); });
        }, cls);
        return btn;
      }
      body.Add(Row(Arm("프로그램 설치", "install"), Arm("상태", "status"), Arm("원점", "home"), Arm("모터 끄기", "disable")));
      body.Add(Row(Arm("카메라로 찾기", "look"), Arm("카메라 보정", "calib"), Arm("시연 1회", "expert"), Arm("학습 정책 1회", "run", "primary")));
      bool expOn = h != null && h.Props["exp"].S() == "piper";
      body.Add(Row(
        Ui.Btn(expOn ? "자동 실험 끄기" : "자동 실험: 보정 → 수집 → 학습 → 반복", () => {
          if (h == null) return;
          net.Send("prop", Lab.Obj("id", h.id, "key", "exp", "value", expOn ? "" : "piper")).Then(_ => { Refresh(e); ui.Toast(expOn ? "자동 실험을 껐습니다" : "카메라 보정 → 시연 수집 → 학습 → 반복 실행을 시작합니다. 진행 상황은 보드 화면에 나옵니다"); }, Fail);
        }),
        Arm("손 교시 모드", "teach"),
        Ui.Btn(handArm == e.id ? "손 놓기" : "손으로 잡기", () => {
          if (handArm == e.id) { net.Send("armHand", Lab.Obj("id", e.id, "point", null)).Then(null, _ => { }); handArm = null; }
          else { handArm = e.id; ui.Toast("그리퍼를 잡았습니다. 화면을 누른 채 끌면 그 방향으로 당깁니다"); }
          handDrag = false; Refresh(e);
        }, handArm == e.id ? "primary" : null)));
      armOut = Ui.Lbl("", "pre"); body.Add(armOut);
      body.Add(P("보드에서 제조사 프로그램 " + Ui.Code("piper_sdk") + " 가 " + Ui.Code("can0") + " 으로 팔을 제어합니다. 팔은 중력·관성·모터 토크 한계가 있는 모델이라, 모터를 끄면 내려앉고 책상에 닿으면 멈춥니다. \"손으로 잡기\"를 켜고 화면을 끌면 그리퍼를 손으로 당기는 힘이 걸립니다(모터가 꺼져 있거나 \"손 교시 모드\"일 때 잘 움직입니다). 셸 명령: " + Ui.Code("piper-ctl status | home | joint … | pose … | line … | arc … | grip mm | mit … | teach | master | slave") + ", 영상·학습: " + Ui.Code("piper-pick look | calibrate | collect | train | run") + ". 자동 실험이 도는 동안에는 버튼 동작과 겹치니 끄고 쓰세요.", "muted"));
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
        case "power": net.Send("powerButton", Lab.Obj("board", e.id)).Then(null, Fail); break;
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
        case "remove": { var all = bench.sel.Count > 0 ? bench.sel.ToList() : new List<Entity> { e }; bench.Select(null); foreach (var x in all) net.Send("remove", Lab.Obj("id", x.id)).Then(null, Fail); break; }
        case "dup": Duplicate(); break;
        case "popout": { var b = displays.SourceOf(e); if (b != null) OpenScreen(b, SpanOf(e)); else ui.Toast("이 모니터의 HDMI 케이블이 보드에 꽂혀 있지 않습니다", true); break; }
      }
    }
  }
}
