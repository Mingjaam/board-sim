// Things that follow the lab while it runs: LEDs on GPIO lines, robot arms, servos, OLEDs, sounds,
// board labels; and the keyboard: shortcuts, WASD travel, "sit at this monitor" control mode,
// and taking an arm's gripper in hand.
using System;
using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace BoardLab {
  public sealed partial class Main {
    static readonly float[] THETA = { 0, -172.22f * Mathf.Deg2Rad, -102.78f * Mathf.Deg2Rad, 0, 0, 0 };
    static readonly Dictionary<string, string> ArmMode = new Dictionary<string, string> { { "master", "교시 입력(마스터) — 손으로 움직이면 같은 버스의 팔이 따라 함" }, { "teach", "손 교시 — 중력만 받쳐 줌" }, { "estop", "급정지" }, { "mit", "MIT 토크 제어" } };
    readonly Dictionary<string, (Texture2D tex, string fb, bool set)> oledTex = new Dictionary<string, (Texture2D, string, bool)>();
    readonly Dictionary<string, VisualElement> labelEls = new Dictionary<string, VisualElement>();
    readonly Dictionary<string, AudioSource> tones = new Dictionary<string, AudioSource>();
    AudioClip buzzClip, clickClip; AudioSource clickSrc;
    public static readonly Dictionary<string, string> StateLabel = new Dictionary<string, string> { { "off", "꺼짐" }, { "nosd", "SD 카드 없음" }, { "starting", "전원 켜는 중" }, { "booting", "부팅 중" }, { "running", "실행 중" }, { "halted", "종료됨" }, { "error", "오류" } };

    void LiveHooks() {
      bench.frameHooks.Add(_ => LedHook());
      bench.frameHooks.Add(_ => ArmHook());
      bench.frameHooks.Add(_ => ServoOledHook());
      bench.frameHooks.Add(_ => ControlHook());
      bench.frameHooks.Add(_ => Travel());
      bench.frameHooks.Add(_ => Labels());
      bench.frameHooks.Add(_ => PcHook());
      bench.frameHooks.Add(t => ScreenWins(t));
      InvokeRepeating(nameof(HandTick), 0.08f, 0.08f);
      InvokeRepeating(nameof(PreviewTick), 0.4f, 0.4f);
    }

    // LEDs on the bench follow the GPIO lines of the board they are wired to.
    void LedHook() {
      if (tones.Count > 0) foreach (var id in tones.Keys.ToArray()) if (!bench.entities.ContainsKey(id)) { if (tones[id]) { tones[id].Stop(); Destroy(tones[id]); } tones.Remove(id); }          // its module was taken away while beeping
      foreach (var e in bench.entities.Values) {
        if (e.per?["gpio"].S() != "out" || e.model?.Ref("led") == null) continue;
        bool hosted = bench.HostOf(e.id + ":lead", out var host, out _);
        JObject g = hosted && host.board != null && bench.StateOf(host.id) == "running" && gpio.TryGetValue(host.id, out var gg) ? gg : null;
        bool on = g != null && e.Props["line"].Has() && ((g["out"].I() >> e.Props["line"].I()) & 1) == 1;
        if (e.ledOn == on) continue;
        bool? was = e.ledOn; e.ledOn = on;
        var led = e.model.Ref("led"); int onColor = e.model.Ud(led)?["onColor"].I(0xff2a1a) ?? 0xff2a1a;
        bench.SetLed(e, on ? 3.2f : 0, onColor);
        string kind = e.per["kind"].S();
        if (kind == "buzzer" && (on || was == true)) Buzz(e, on);
        if (kind == "relay" && was != null) Click();
      }
    }

    // Robot arms follow the joint angles their (simulated) controller reports.
    Entity ArmBoard(Entity e) {
      Entity h = bench.HostEntity(e.id + ":can");
      for (int i = 0; h != null && h.board == null && i < 4; i++) h = bench.HostEntity(h.id + ":usb");
      return h?.board != null ? h : null;
    }
    void ArmHook() {
      foreach (var kv in arms) {
        if (!bench.entities.TryGetValue(kv.Key, out var e) || e.model == null) continue;
        var a = kv.Value;
        if (!a["fresh"].B() && e.armShown) continue;
        a["fresh"] = false; e.armShown = true;
        var joints = e.model.Refs("joints"); var fingers = e.model.Refs("fingers");
        var q = a["q"] as JArray; float g = a["g"].F();
        if (joints != null && q != null) for (int i = 0; i < 6 && i < joints.Length; i++) joints[i].localRotation = Lab.RotZ(THETA[i] + q[i].F());
        if (fingers != null) foreach (var f in fingers) { float sign = e.model.Ud(f)?["sign"].F(1) ?? 1; var p = f.localPosition; p.y = sign * g / 2; f.localPosition = p; }
        bench.SetLed(e, a["on"].B() ? 2.4f : 0, a["en"].B() ? 0x39ff6a : 0x3aa0ff);
        bench.ShadowSoon();          // the joints carry no cable: nothing to lay out again
        if (cardShown == kv.Key && armQ != null && q != null) {
          for (int i = 0; i < 6 && i < q.Count; i++) armQ[i].text = (q[i].F() * 180 / Mathf.PI).ToString("F1") + "°";
          armG.text = $"{g * 1000:F1} mm" + (a["held"].Has() ? $" · {a["held"].S()} 잡음" : "");
          armEn.text = (a["en"].B() ? "켜짐" : "꺼짐 — 제 무게로 내려앉음") + (ArmMode.TryGetValue(a["mode"].S(), out var mm) ? " · " + mm : "") + (a["st"].I() != 0 ? $" · 상태 코드 {a["st"].I()}" : "");
        }
      }
    }

    // Taking the gripper in hand: with "손으로 잡기" on, dragging on the picture pulls the gripper toward the pointer.
    string handArm; bool handDrag; Vector3 handPlaneP, handPlaneN; Vector3? handPoint;
    bool HandCapture(Ptr ev, int phase) {            // phase: 0 down, 1 move, 2 up
      if (handArm == null || !bench.entities.TryGetValue(handArm, out var e) || !e.group) return false;
      if (phase == 0) {
        if (ev.button != 0) return false;
        var fingers = e.model?.Refs("fingers"); if (fingers == null || fingers.Length == 0) return false;
        handPlaneP = Lab.Mat(fingers[0].parent).MultiplyPoint3x4(new Vector3(0, 0, 0.135f)); handPlaneN = -bench.rig.Forward;
        handDrag = true; handPoint = null;
      }
      if (!handDrag) return false;
      if (phase == 2) { handDrag = false; handPoint = null; net.Send("armHand", Lab.Obj("id", handArm, "point", null)).Then(null, _ => { }); return true; }
      bench.rig.Ray(ev.pos, out var o, out var d);
      float den = Vector3.Dot(d, handPlaneN);
      if (Mathf.Abs(den) > 1e-9f) { float t = Vector3.Dot(handPlaneP - o, handPlaneN) / den; if (t > 0) { var hit = o + d * t; handPoint = new Vector3(hit.x, Mathf.Max(0.01f, hit.y), hit.z); } }
      return true;
    }
    void HandTick() { if (handDrag && handPoint != null && handArm != null) net.Send("armHand", Lab.Obj("id", handArm, "point", Lab.Arr(handPoint.Value))).Then(null, _ => { }); }

    // Servo horns follow the PWM duty their board's GPIO library reports; OLEDs show what the board drew.
    void ServoOledHook() {
      foreach (var e in bench.entities.Values) {
        string kind = e.per?["kind"].S();
        if (kind != "servo_sg90" && kind != "oled_ssd1306") continue;
        bool hosted = bench.HostOf(e.id + ":lead", out var host, out _);
        bool live = hosted && host.board != null && bench.StateOf(host.id) == "running";
        if (kind == "servo_sg90") {
          var horn = e.model?.Ref("horn"); if (!horn) continue;
          JArray d = live && pwm.TryGetValue(host.id, out var pw) && pw != null ? pw[e.Props["pin"].S()] as JArray : null;
          // 50 Hz signal: a 0.5 ms pulse is 0 degrees, 2.5 ms is 180.
          float target = d != null && d.Count >= 2 && d[1].F() > 0 ? Mathf.Min(180, Mathf.Max(0, (d[1].F() / 100 * 1000 / d[0].F() - 0.5f) / 2 * 180)) : 90;
          e.angle = float.IsNaN(e.angle) ? target : e.angle + (target - e.angle) * 0.15f;
          horn.localRotation = Lab.RotY(Mathf.PI + (e.angle - 90) * Mathf.PI / 180);      // the model's rest pose is the middle (90 degrees)
          continue;
        }
        var screen = e.model?.Ref("screen"); if (!screen) continue;
        string fb = live && oled.TryGetValue(host.id, out var f) ? f : null;
        if (!oledTex.TryGetValue(e.id, out var t)) { t = (new Texture2D(128, 64, TextureFormat.RGBA32, false) { filterMode = FilterMode.Point, wrapMode = TextureWrapMode.Clamp }, "\0", false); }
        if (t.fb == fb) continue;
        byte[] bin = null; try { if (fb != null) bin = Convert.FromBase64String(fb); } catch { }
        var px = new Color32[128 * 64];
        for (int page = 0; page < 8; page++) for (int x = 0; x < 128; x++) {
          int b = bin != null && page * 128 + x < bin.Length ? bin[page * 128 + x] : 0;
          for (int bit = 0; bit < 8; bit++) { bool on = ((b >> bit) & 1) != 0; int row = page * 8 + bit; px[(63 - row) * 128 + x] = on ? new Color32(150, 225, 255, 255) : new Color32(4, 6, 10, 255); }
        }
        t.tex.SetPixels32(px); t.tex.Apply(false);
        if (!t.set) { var r = screen.GetComponent<MeshRenderer>(); if (r) { var m = ModelLib.Unlit(); m.SetTexture("_BaseMap", t.tex); r.sharedMaterial = m; } }
        oledTex[e.id] = (t.tex, fb, true);
      }
    }

    // Sound: a buzzer module beeps while its line is high; a relay clicks when it switches.
    void Buzz(Entity e, bool on) {
      if (tones.TryGetValue(e.id, out var old) && old) { old.Stop(); Destroy(old); tones.Remove(e.id); }
      if (!on) return;
      if (!buzzClip) {
        const int rate = 44100; var data = new float[rate / 10 * 23 / 23];
        data = new float[4410];
        for (int i = 0; i < data.Length; i++) data[i] = (Mathf.FloorToInt(i * 2300f * 2 / rate) & 1) == 0 ? 0.03f : -0.03f;
        buzzClip = AudioClip.Create("buzz", data.Length, 1, rate, false); buzzClip.SetData(data, 0);
      }
      var src = gameObject.AddComponent<AudioSource>(); src.clip = buzzClip; src.loop = true; src.spatialBlend = 0; src.Play();
      tones[e.id] = src;
    }
    void Click() {
      if (!clickClip) {
        const int rate = 44100; var data = new float[rate / 20];
        for (int i = 0; i < data.Length; i++) data[i] = Mathf.Sin(i * 900f * 2 * Mathf.PI / rate) * 0.08f * Mathf.Exp(-i / (rate * 0.008f));
        clickClip = AudioClip.Create("click", data.Length, 1, rate, false); clickClip.SetData(data, 0);
        clickSrc = gameObject.AddComponent<AudioSource>(); clickSrc.spatialBlend = 0;
      }
      clickSrc.PlayOneShot(clickClip);
    }

    // --------------------------------------------------- labels above each board
    void Labels() {
      foreach (var id in labelEls.Keys.ToArray()) if (!bench.entities.ContainsKey(id)) { labelEls[id].RemoveFromHierarchy(); labelEls.Remove(id); }
      foreach (var e in bench.entities.Values) {
        if (e.board == null || !e.group) continue;
        if (!e.group.gameObject.activeSelf) continue;      // not brought to the bench yet
        if (!labelEls.TryGetValue(e.id, out var el)) {
          el = Ui.Box("board-label", Ui.Box("dot"), new Label(), Ui.Lbl("", "small")); el.pickingMode = PickingMode.Ignore;
          foreach (var c in el.Children()) c.pickingMode = PickingMode.Ignore;
          ui.labels.Add(el); labelEls[e.id] = el;
        }
        string state = bench.StateOf(e.id);
        JObject info = state == "running" && liveInfo.TryGetValue(e.id, out var li) ? li : null;
        string name = info?["hostname"].S() ?? e.board["short"].S();
        var addrs = new List<string>();
        if (info?["ifaces"]?["eth0"] is JArray a0) addrs.AddRange(a0.Select(x => x.S()));
        if (info?["ifaces"]?["wlan0"] is JArray a1) addrs.AddRange(a1.Select(x => x.S()));
        addrs = addrs.OrderBy(x => x.StartsWith("169.254.") ? 1 : 0).ToList();
        var st = bench.status.TryGetValue(e.id, out var sj) ? sj : null;
        string sub = addrs.Count > 0 ? addrs[0] : st?["why"] is JArray why && why.Count > 0 ? string.Join(" · ", why.Select(x => x.S())) : StateLabel.TryGetValue(state, out var sl) ? sl : "";
        string text = name + "|" + sub + "|" + state;
        if ((string)el.userData != text) {
          el.userData = text; ((Label)el[1]).text = name; ((Label)el[2]).text = sub;
          foreach (var k in StateLabel.Keys) el.RemoveFromClassList(k);
          el.AddToClassList(state);
        }
        var p = e.group.localPosition; p.y += (e.size.y > 0 ? e.size.y : 0.03f) + 0.02f;
        var s = bench.rig.Project(p, out bool front);
        bool show = front && control == null && s.x > -0.1f * Screen.width && s.x < 1.1f * Screen.width && s.y > -0.1f * Screen.height && s.y < 1.1f * Screen.height;
        Ui.Show(el, show);
        if (show) el.style.translate = new Translate(new Length(s.x / ui.Scale - el.resolvedStyle.width / 2), new Length(s.y / ui.Scale - el.resolvedStyle.height));
      }
    }

    // ------------------------------------------------------ WASD camera movement
    void Travel() {
      float dt = Mathf.Min(0.1f, Time.unscaledDeltaTime);
      var rig = bench.rig;
      if (control != null || ui.Typing || ui.DialogOpen || Ctrl) { rig.velocity = Vector3.zero; return; }
      var fwd = rig.target - rig.position; fwd.y = 0;
      if (fwd.sqrMagnitude < 1e-8f) fwd = new Vector3(0, 0, -1);
      fwd.Normalize();
      var right = new Vector3(-fwd.z, 0, fwd.x);
      var step = fwd * ((Input.GetKey(KeyCode.W) ? 1 : 0) - (Input.GetKey(KeyCode.S) ? 1 : 0)) + right * ((Input.GetKey(KeyCode.D) ? 1 : 0) - (Input.GetKey(KeyCode.A) ? 1 : 0));
      float speed = Lab.Clamp(Vector3.Distance(rig.position, rig.target), 0.15f, 3) * (Shift ? 2.4f : 0.9f);
      if (step.sqrMagnitude > 0) step = step.normalized * speed;
      // Ease in and out instead of starting and stopping dead.
      rig.velocity = Vector3.Lerp(rig.velocity, step, 1 - Mathf.Exp(-dt * 9));
      if (rig.velocity.sqrMagnitude < 1e-6f) { rig.velocity = Vector3.zero; return; }
      step = rig.velocity * dt;
      // Stay over the room: the look-at point may not leave the area around the desk.
      float nx = Lab.Clamp(rig.target.x + step.x, -2.2f, 2.8f), nz = Lab.Clamp(rig.target.z + step.z, -1.0f, 2.6f);
      step = new Vector3(nx - rig.target.x, 0, nz - rig.target.z);
      rig.StopFly();
      rig.position += step; rig.target += step;
    }

    // --------------------------------------------------------------- shortcuts
    static bool Shift => Input.GetKey(KeyCode.LeftShift) || Input.GetKey(KeyCode.RightShift);
    static bool Ctrl => Input.GetKey(KeyCode.LeftControl) || Input.GetKey(KeyCode.RightControl);
    static bool Alt => Input.GetKey(KeyCode.LeftAlt) || Input.GetKey(KeyCode.RightAlt);

    void Keys() {
      if (Ui.LogInput && Input.anyKeyDown) foreach (var k in Displays.Keys) if (Input.GetKeyDown(k)) Debug.Log($"INPUT key {k} typing {ui.Typing} comp '{Input.compositionString}'");
      if (control != null) { ControlKeys(); return; }
      if (ui.DialogOpen) { if (Input.GetKeyDown(KeyCode.Escape)) ui.CloseDialog(); return; }          // keys must not reach the bench behind a question
      if (ui.Typing) return;
      if (Input.GetKeyDown(KeyCode.Tab)) { SetShelf(!shelfOn, true); return; }
      if (Ctrl) {
        if (Input.GetKeyDown(KeyCode.Z)) Step(Shift ? "redo" : "undo");
        if (Input.GetKeyDown(KeyCode.Y)) Step("redo");
        if (Input.GetKeyDown(KeyCode.D)) Duplicate();
        return;
      }
      float step = Shift ? 5 : 15;
      if (Input.GetKeyDown(KeyCode.Q)) bench.RotateSelected(step);
      if (Input.GetKeyDown(KeyCode.E)) bench.RotateSelected(-step);
      if (Input.GetKeyDown(KeyCode.R)) bench.RotateSelected(90);
      if (Input.GetKeyDown(KeyCode.F)) bench.Focus(bench.selected);
      if (Input.GetKeyDown(KeyCode.G)) SetTidy(!bench.tidy);
      if (Input.GetKeyDown(KeyCode.Alpha1)) bench.View("home");
      if (Input.GetKeyDown(KeyCode.Alpha2)) bench.View("top");
      if (Input.GetKeyDown(KeyCode.Alpha3)) bench.View("front");
      if (Input.GetKeyDown(KeyCode.Escape)) { if (ui.MenuOpen) ui.CloseMenu(); else if (bench.selected != null || bench.markers.Count > 0) bench.Select(null); else if (drawerOn) SetDrawer(false, null); }
      if (Input.GetKeyDown(KeyCode.Delete) && bench.selected != null) Act("remove", bench.selected);
    }

    void WireInput() {
      ui.OnDown = e => { if (ControlPointer(e, 0) || HandCapture(e, 0)) return; bench.Down(e); };
      ui.OnMove = e => { if (ControlPointer(e, 1) || HandCapture(e, 1)) return; bench.Move(e); };
      ui.OnUp = e => { if (ControlPointer(e, 2) || HandCapture(e, 2)) return; bench.Up(e); };
      ui.OnDouble = e => { if (control != null && ScreenHit(e.pos, out _)) return; bench.DoubleClick(e); };
      ui.OnWheel = (e, dy) => { if (control != null && ScreenHit(e.pos, out _)) { SendInput(Displays.WheelEvents(dy)); return; } bench.Wheel(e, dy); };
      ui.OnLeave = () => bench.PointerLeave();
    }

    // ------------------------------------------------------------- control mode
    sealed class ControlState { public Entity monitor, board; public int head, of; }
    ControlState control;
    readonly HashSet<KeyCode> heldKeys = new HashSet<KeyCode>();

    /// How a monitor sits in its board's desktop: which of the screens it is, when the desktop (GUI) spans two.
    public (int head, int of) SpanOf(Entity monitor) {
      var s = displays.HeadOf(monitor); var board = displays.SourceOf(monitor);
      return (s.head, board != null && board.Props["gui"].B() ? s.of : 1);
    }

    void EnterControl(Entity monitor) {
      var board = displays.SourceOf(monitor);
      if (board == null) { ui.Toast("이 모니터의 HDMI 케이블이 보드에 꽂혀 있지 않습니다", true); return; }
      var span = SpanOf(monitor);
      control = new ControlState { monitor = monitor, board = board, head = span.head, of = span.of };
      ui.Control($"{board.board["short"].S()} 조작 중 — 키보드·마우스 입력이 보드로 갑니다", ExitControl);
      ui.view.Focus();
      bench.Select(null);
      bench.FaceScreen(monitor);        // fill the view with the screen so text is readable
      var roles = bench.conns.Where(kv => kv.Value.obj == board.id).Select(kv => bench.plugs.TryGetValue(kv.Key, out var p) ? p.owner.Role : null).ToList();
      if (!roles.Contains("usb-kbd")) ui.Toast("이 보드에는 키보드가 꽂혀 있지 않아 키 입력이 전달되지 않습니다");
    }
    /// The monitor was unplugged or taken away while its board was being used.
    void ControlHook() {
      if (control == null || (bench.entities.ContainsKey(control.monitor.id) && displays.SourceOf(control.monitor) == control.board)) return;
      ExitControl(); ui.Toast("모니터 연결이 바뀌어 조작을 끝냈습니다");
    }
    /// Let go of held keys when the window loses the keyboard (Alt+Tab), or the board keeps them pressed.
    void OnApplicationFocus(bool on) {
      if (on || net == null) return;
      if (control != null) { var up = new JArray(); foreach (var k in heldKeys) { var ev = Displays.KeyEvent(k, false); if (ev != null) up.Add(ev); } heldKeys.Clear(); if (up.Count > 0) SendInput(up); }
      if (keyWin != null) ReleaseKeys(keyWin);
    }
    void ExitControl() {
      foreach (var k in heldKeys) { var ev = Displays.KeyEvent(k, false); if (ev != null && control != null) SendInput(new JArray(ev)); }
      heldKeys.Clear();
      control = null; ui.Control(null, null); bench.rig.enabled = true;
    }

    bool ScreenHit(Vector2 at, out Vector2 uv) {
      uv = default;
      if (control == null) return false;
      var h = bench.Pick(at);
      if (h == null || !h.hasUv || h.obj != control.monitor.model?.Ref("screen")) return false;
      uv = h.uv; return true;
    }
    void SendInput(JArray events) { if (control != null) net.Post("input", Lab.Obj("board", control.board.id, "events", events)); }
    bool controlDown;
    bool ControlPointer(Ptr e, int phase) {
      if (control == null || bench.drag != null) return false;
      bool hit = ScreenHit(e.pos, out var uv);
      if (phase == 1) {
        if (!hit) return controlDown;
        bench.cursor = "crosshair";
        SendInput(Displays.PointerEvents(uv, control.head, control.of));
        return true;
      }
      if (phase == 0) {
        if (!hit) return false;
        controlDown = true;
        var ev = Displays.PointerEvents(uv, control.head, control.of); ev.Add(Displays.ButtonEvent(e.button, true)); SendInput(ev);
        return true;
      }
      if (!controlDown) return false;
      controlDown = false;
      var up = hit ? Displays.PointerEvents(uv, control.head, control.of) : new JArray(); up.Add(Displays.ButtonEvent(e.button, false)); SendInput(up);
      return true;
    }

    void ControlKeys() {
      if (Ctrl && Alt && Input.GetKeyDown(KeyCode.Q)) { ExitControl(); return; }
      var events = new JArray();
      foreach (var k in Displays.Keys) {
        if (Input.GetKeyDown(k)) { var ev = Displays.KeyEvent(k, true); if (ev != null) { events.Add(ev); heldKeys.Add(k); } }
        if (Input.GetKeyUp(k)) { var ev = Displays.KeyEvent(k, false); if (ev != null) { events.Add(ev); heldKeys.Remove(k); } }
      }
      if (events.Count > 0) SendInput(events);
    }
  }
}
