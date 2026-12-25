// The workstation PC's screen (a small desktop with a few apps) and the performance-measurement
// panel (web/js/workstation.js). The PC is not a real operating system: its terminal is a real SSH
// session to a board the PC can reach over the bench network, its serial monitor is the PC end of
// a USB serial cable, and the measurement app runs benchmarks inside the boards.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using Newtonsoft.Json.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace BoardLab {
  public sealed partial class Main {
    JObject pcs = new JObject();                       // pc id -> { on, boards: [{ board, iface }], serial: [...] }
    readonly Dictionary<string, VisualElement> pcWins = new Dictionary<string, VisualElement>();
    sealed class BenchView { public VisualElement host, boards, result; public Label statusL, outL; public DropdownField sel; public List<string> selIds = new List<string>(); public HashSet<string> picked = new HashSet<string>(); }
    readonly List<BenchView> benchViews = new List<BenchView>();
    JArray benchHistory = new JArray();
    readonly Dictionary<string, string> benchProgress = new Dictionary<string, string>();
    VisualElement benchPanel;
    static readonly (string k, string label, string unit, int d, int dir)[] Metrics = {
      ("cpu1", "CPU 1코어", "events/s", 0, 1), ("cpuN", "CPU 전체", "events/s", 0, 1), ("mem", "메모리", "MiB/s", 0, 1),
      ("disk", "저장장치 쓰기", "MB/s", 0, 1), ("pyMs", "실수 연산", "ms", 0, -1), ("yoloMs", "YOLO 추론", "ms", 0, -1), ("yoloFps", "YOLO", "FPS", 2, 1),
    };

    void BuildWorkstation() { }

    string BoardName(string id) { bench.entities.TryGetValue(id, out var e); return $"{e?.board?["short"].S() ?? id} ({(liveInfo.TryGetValue(id, out var li) ? li["hostname"].S(id) : id)})"; }
    /// The address a board has on an interface; a routed address is preferred over a link-local one.
    string IpOf(string id, string iface) {
      if (!liveInfo.TryGetValue(id, out var li)) return null;
      var a = (li["ifaces"]?[iface] as JArray ?? new JArray()).Select(x => x.S().Split('/')[0]).ToList();
      return a.FirstOrDefault(x => !x.StartsWith("169.254.")) ?? a.FirstOrDefault();
    }
    /// One row per board (the server may list both its wired and its Wi-Fi path).
    List<JObject> Reach(JObject st) {
      var all = (st?["boards"] as JArray ?? new JArray()).OfType<JObject>().ToList();
      return all.Where(r => r["iface"].S() == "eth0" || !all.Any(x => x["board"].S() == r["board"].S() && x["iface"].S() == "eth0")).ToList();
    }
    public bool PcOn(string id) => (pcs[id] as JObject)?["on"].B() ?? false;
    /// The PC a monitor's cable is plugged into, if any.
    public Entity PcOf(Entity monitor) {
      foreach (var p in monitor.plugs) if (bench.conns.TryGetValue(p.key, out var c) && c.port == "hdmi" && bench.entities.TryGetValue(c.obj, out var host) && host.Role == "pc") return host;
      return null;
    }
    Entity MonitorOf(Entity pc) => bench.All.FirstOrDefault(e => e.Role == "display" && PcOf(e) == pc);

    // Front LED and fan glow follow the PC's power.
    readonly Dictionary<string, Material> pcGlow = new Dictionary<string, Material>();
    void PcHook() {
      foreach (var e in bench.entities.Values) {
        if (e.Role != "pc" || e.model == null) continue;
        bool on = PcOn(e.id);
        if (e.pcOn == on) continue;
        e.pcOn = on;
        bench.SetLed(e, on ? 2.4f : 0);
        if (!pcGlow.TryGetValue(e.id, out var glow)) pcGlow[e.id] = glow = e.model.MatRef("glow");
        if (glow) { int mi = e.model.def.matRefs["glow"].I(); var v = ((JObject)e.model.def.matDefs[mi])["emissive"].V3(Vector3.zero); ModelLib.SetEmission(glow, ModelLib.Enc(new Color(v.x, v.y, v.z)), on ? 1.8f : 0); }
      }
    }

    // --------------------------------------------------------------- PC window
    void OpenPC(Entity pc) {
      if (pc == null) return;
      if (MonitorOf(pc) == null) { ui.Toast("PC에 모니터가 연결되어 있지 않습니다. 모니터의 HDMI 케이블을 PC 뒤쪽 HDMI에 꽂으세요", true); return; }
      if (!PcOn(pc.id)) { ui.Toast("PC 전원이 꺼져 있습니다. 전원 코드를 켜진 멀티탭에 꽂으세요", true); return; }
      if (pcWins.TryGetValue(pc.id, out var have)) { have.BringToFront(); return; }
      var cleanup = new List<Action>();
      VisualElement el = null;
      el = ui.Float("pcwin", $"워크스테이션 PC ({pc.id})", "pc", () => { foreach (var f in cleanup.ToArray()) f(); pcWins.Remove(pc.id); el.RemoveFromHierarchy(); }, out var body, out _);
      var desk = Ui.Box("pc-desk"); body.Add(desk);
      var apps = Ui.Box("pc-apps"); apps.pickingMode = PickingMode.Ignore; var icons = Ui.Box("pc-icons");
      var task = Ui.Box("pc-task"); var tasks = Ui.Box("rowx"); var clock = Ui.Lbl("");
      task.Add(Ui.Box("pc-start")); task.Add(tasks); task.Add(Ui.Box("grow")); task.Add(clock);
      desk.Add(icons); desk.Add(apps); desk.Add(task);
      var tick = clock.schedule.Execute(() => clock.text = DateTime.Now.ToString("tt h:mm", new CultureInfo("ko-KR"))).Every(1000);
      pcWins[pc.id] = el;
      int n = 0;

      // One app window inside the PC desktop.
      (VisualElement body, Action<string> setTitle, Action<Action> onClose) AppWindow(string title, float w, float h) {
        var win = Ui.Box("pc-app");
        win.style.left = 90 + (n % 5) * 26; win.style.top = 14 + (n % 5) * 22; win.style.width = w; win.style.height = h; n++;
        var tl = Ui.Lbl($"<b>{Ui.Esc(title)}</b>");
        var closers = new List<Action>();
        Button tb = null;
        Action close = null;
        close = () => { foreach (var f in closers) f(); win.RemoveFromHierarchy(); tb.RemoveFromHierarchy(); cleanup.Remove(close); };
        var bar = Ui.Box("pc-app-bar", tl, Ui.Box("grow"), Ui.Btn("×", () => close(), "flat"));
        var wb = Ui.Box("pc-app-body");
        win.Add(bar); win.Add(wb); apps.Add(win);
        tb = Ui.Btn(title, () => win.BringToFront()); tasks.Add(tb);
        win.RegisterCallback<PointerDownEvent>(_ => win.BringToFront(), TrickleDown.TrickleDown);
        cleanup.Add(close);
        bool drag = false; Vector2 off = default;
        bar.RegisterCallback<PointerDownEvent>(ev => { if (ev.target is Button) return; drag = true; off = new Vector2(ev.position.x - win.resolvedStyle.left, ev.position.y - win.resolvedStyle.top); bar.CapturePointer(ev.pointerId); ev.StopPropagation(); });
        bar.RegisterCallback<PointerMoveEvent>(ev => { if (!drag) return; win.style.left = Mathf.Max(0, ev.position.x - off.x); win.style.top = Mathf.Max(0, ev.position.y - off.y); });
        bar.RegisterCallback<PointerUpEvent>(ev => { drag = false; bar.ReleasePointer(ev.pointerId); });
        return (wb, t => { tl.text = $"<b>{Ui.Esc(t)}</b>"; tb.text = t; }, f => closers.Add(f));
      }

      // A terminal wired to a WebSocket (SSH session or serial cable).
      void Terminal((VisualElement body, Action<string> setTitle, Action<Action> onClose) w, string query, string banner) {
        w.body.Clear();
        var term = new VtView(4000); w.body.Add(term);
        if (banner != null) term.Write(banner);
        WsLink ws = null;
        term.schedule.Execute(() => {
          ws = new WsLink($"/pc/{pc.id}?{query}&cols={term.Cols}&rows={term.Rows}");
          ws.OnBinary = d => term.Write(d);
          ws.OnClose = () => term.Write("\r\n\x1b[90m(연결이 닫혔습니다)\x1b[0m\r\n");
        }).StartingIn(60);
        term.OnData = d => { if (ws != null && ws.IsOpen) ws.Send(d); };
        term.OnResize = (c, r) => { if (ws != null && ws.IsOpen) ws.Send($"{{\"cols\":{c},\"rows\":{r}}}"); };
        w.onClose(() => ws?.Close());
        term.Focus();
      }

      void LaunchTerm() {
        var w = AppWindow("터미널", 640, 380);
        Action list = null;
        list = () => {
          w.body.Clear();
          var pad = Ui.Box("pc-pad"); w.body.Add(pad);
          pad.Add(Ui.Lbl("이 PC와 같은 네트워크에 있는 보드입니다. 눌러서 접속하세요."));
          var rows = Reach(pcs[pc.id] as JObject);
          foreach (var r in rows) {
            string bid = r["board"].S(), iface = r["iface"].S(), ip = IpOf(bid, iface);
            bench.entities.TryGetValue(bid, out var be); bool up = bench.StateOf(bid) == "running" && liveInfo.ContainsKey(bid);
            string cmd = $"ssh {be?.board?["user"].S()}@{ip ?? (liveInfo.TryGetValue(bid, out var li) ? li["hostname"].S(bid) : bid)}";
            var btn = Ui.Btn(cmd, () => { w.setTitle(cmd); Terminal(w, "board=" + Uri.EscapeDataString(bid), $"\x1b[90m$ {cmd}\x1b[0m\r\n"); });
            btn.SetEnabled(up);
            pad.Add(Ui.Box("pc-li", btn, Ui.Lbl($"{Ui.Esc(BoardName(bid))} · {(iface == "wlan0" ? "Wi-Fi" : "유선")}{(up ? (ip != null ? "" : " · IP 없음(직결: 링크로컬)") : " · 꺼져 있음")}")));
          }
          if (rows.Count == 0) pad.Add(Ui.Lbl("연결된 보드가 없습니다. PC 뒤쪽 이더넷을 랜 케이블로 공유기·스위치·보드에 연결하세요.", "muted"));
          pad.Add(Ui.Lbl("비밀번호는 자동으로 입력됩니다 (책상 위 메모의 계정).", "muted"));
          pad.Add(Ui.Box("card-row", Ui.Btn("새로 고침", () => list())));
        };
        list();
      }
      void LaunchSerial() {
        var w = AppWindow("시리얼 모니터", 600, 340);
        var pad = Ui.Box("pc-pad"); w.body.Add(pad);
        pad.Add(Ui.Lbl("USB 시리얼 케이블로 보드와 직접 통신합니다 (네트워크 불필요)."));
        var list = (pcs[pc.id] as JObject)?["serial"] as JArray ?? new JArray();
        foreach (var s in list) {
          string key = $"{s["cable"].S()}:{s["end"].S()}";
          pad.Add(Ui.Box("pc-li", Ui.Btn($"COM{(s["end"].S() == "a" ? 3 : 4)} 열기", () => { w.setTitle("시리얼 " + key); Terminal(w, "serial=" + Uri.EscapeDataString(key), "\x1b[90m(시리얼 포트를 열었습니다)\x1b[0m\r\n"); }),
            Ui.Lbl($"{Ui.Esc(s["cable"].S())} → {(s["board"].Has() ? Ui.Esc(BoardName(s["board"].S())) + " 의 /dev/ttyUSB0" : "반대쪽이 보드에 안 꽂힘")}")));
        }
        if (list.Count == 0) pad.Add(Ui.Lbl("시리얼 케이블이 없습니다. \"시리얼 케이블\"의 한쪽을 이 PC의 USB에, 다른 쪽을 보드의 USB에 꽂으세요.", "muted"));
        pad.Add(Ui.Lbl("보드 쪽에서 " + Ui.Code("echo hello > /dev/ttyUSB0") + " 을 실행하면 여기에 보이고, 여기서 치는 글자는 보드에서 " + Ui.Code("cat /dev/ttyUSB0") + " 으로 읽힙니다.", "muted"));
      }
      void LaunchBench() { var w = AppWindow("성능 측정", 660, 420); var sv = new ScrollView(); sv.style.flexGrow = 1; w.body.Add(sv); var v = MountBench(sv.contentContainer); w.onClose(() => benchViews.Remove(v)); }
      void LaunchNet() {
        var w = AppWindow("네트워크", 440, 300);
        var pad = Ui.Box("pc-pad"); w.body.Add(pad);
        Action draw = () => {
          pad.Clear();
          pad.Add(Ui.Box("kv", Ui.Lbl("이더넷", "k"), Ui.Lbl(bench.Occupant(pc.id, "eth") != null ? "케이블 연결됨" : "케이블 없음", "v")));
          foreach (var r in Reach(pcs[pc.id] as JObject)) { var kv = Ui.Box("kv", Ui.Lbl(Ui.Esc(BoardName(r["board"].S())), "k"), Ui.Lbl($"{Ui.Esc(IpOf(r["board"].S(), r["iface"].S()) ?? "주소 없음")} · {(r["iface"].S() == "wlan0" ? "Wi-Fi 경유" : "유선")}", "v")); kv[0].style.width = 170; pad.Add(kv); }
          pad.Add(Ui.Lbl("같은 네트워크의 보드만 보입니다. 접속은 실제 SSH지만, 패킷은 가상 케이블이 아니라 관리용 통로로 흐릅니다 (지연·손실 설정이 적용되지 않음).", "muted"));
        };
        draw(); var iv = pad.schedule.Execute(() => draw()).Every(2000); w.onClose(() => iv.Pause());
      }
      VisualElement Icon(string glyph, string name, Action run) {
        var i = Ui.Box("pc-icon", Ui.Lbl(glyph, "i"), Ui.Lbl(name, "n"));
        i.RegisterCallback<PointerUpEvent>(_ => run());
        return i;
      }
      icons.Add(Icon(">_", "터미널 (SSH)", LaunchTerm)); icons.Add(Icon("⇄", "시리얼 모니터", LaunchSerial)); icons.Add(Icon("◔", "성능 측정", LaunchBench)); icons.Add(Icon("#", "네트워크", LaunchNet));
      cleanup.Add(() => tick.Pause());
    }

    // ------------------------------------------------------ performance panel
    static string Fmt(JToken n, int d = 0) => n == null || n.Type == JTokenType.Null ? "–" : ((double)n).ToString("N" + d, new CultureInfo("ko-KR"));

    BenchView MountBench(VisualElement host) {
      var v = new BenchView { host = host };
      var root = Ui.Box("bench"); host.Add(root);
      v.boards = Ui.Box("wrap"); root.Add(v.boards);
      v.statusL = Ui.Lbl("", "muted");
      root.Add(Ui.Box("card-row", Ui.Btn("선택한 보드 측정", () => {
        if (v.picked.Count == 0) { ui.Toast("측정할 보드를 선택하세요 (켜져 있는 보드만 가능)"); return; }
        foreach (var id in v.picked) { string bid = id; net.Send("benchRun", Lab.Obj("board", bid)).Then(null, e => ui.Toast($"{bid}: {e.Message}", true)); }
      }, "primary"), Ui.Btn("기록 지우기", () => ui.Ask("측정 기록을 모두 지울까요?", "같은 실험실을 쓰는 사람 모두의 기록이 지워지고, 되돌릴 수 없습니다.", "지우기", true, () => net.Send("benchClear").Then(h => { benchHistory = h as JArray ?? new JArray(); RedrawBench(); }, Fail))), v.statusL));
      v.result = new VisualElement(); root.Add(v.result);
      var form = Ui.Box("rowx");
      v.sel = new DropdownField(new List<string> { "" }, 0); v.sel.style.width = 180;
      var input = new TextField(); input.style.flexGrow = 1; input.style.marginLeft = 6; input.style.marginRight = 6; input.textEdition.placeholder = "직접 측정할 명령 (예: python3 my_test.py)";
      v.outL = Ui.Lbl("", "pre"); Ui.Show(v.outL, false);
      Action run = () => {
        int i = v.sel.index; string board = i >= 0 && i < v.selIds.Count ? v.selIds[i] : null, cmd = input.value.Trim();
        if (board == null || cmd.Length == 0) return;
        Ui.Show(v.outL, true); v.outL.text = "실행 중…";
        net.Send("benchCmd", Lab.Obj("board", board, "run", cmd)).Then(r => {
          v.outL.text = Ui.Esc($"걸린 시간 {Fmt(r["wall"], 3)} 초 · CPU 사용 {(r["user"].F() + r["sys"].F()).ToString("N2")} 초 · 최대 메모리 {(r["maxKB"].F() / 1024).ToString("N1")} MB · 종료 코드 {r["code"].S()}\n{r["out"].S()}");
        }, e => v.outL.text = "오류: " + Ui.Esc(e.Message));
      };
      input.RegisterCallback<KeyDownEvent>(ev => { if (ev.keyCode == KeyCode.Return || ev.keyCode == KeyCode.KeypadEnter) { run(); ev.StopPropagation(); } }, TrickleDown.TrickleDown);
      form.Add(v.sel); form.Add(input); form.Add(Ui.Btn("시간 재기", run));
      root.Add(form); root.Add(v.outL);
      root.Add(Ui.Lbl("이 수치는 서버 PC가 흉내 내는 보드의 속도입니다. 정수 연산은 실물과 비슷한 수준이지만 실수·벡터 연산(영상·AI)은 실물보다 느리고, GPU·BPU 가속은 없습니다. 보드끼리의 상대 비교와 코드 수정 전후 비교에 쓰세요.", "muted"));
      benchViews.Add(v);
      net.Send("benchList").Then(h => { benchHistory = h as JArray ?? new JArray(); RedrawBench(); }, _ => { });
      DrawBench(v);
      return v;
    }

    void DrawBench(BenchView v) {
      var boards = bench.All.Where(e => e.board != null).ToList();
      v.boards.Clear();
      foreach (var e in boards) {
        bool up = bench.StateOf(e.id) == "running" && liveInfo.ContainsKey(e.id); string id = e.id;
        var t = new Toggle { text = BoardName(id) + (up ? "" : " · 꺼짐"), value = up && v.picked.Contains(id) }; t.SetEnabled(up); t.style.marginRight = 12;
        t.RegisterValueChangedCallback(ev => { if (ev.newValue) v.picked.Add(id); else v.picked.Remove(id); });
        v.boards.Add(t);
      }
      if (boards.Count == 0) v.boards.Add(Ui.Lbl("책상 위에 보드가 없습니다.", "muted"));
      string keep = v.sel.index >= 0 && v.sel.index < v.selIds.Count ? v.selIds[v.sel.index] : null;
      var running = boards.Where(e => bench.StateOf(e.id) == "running").ToList();
      v.selIds = running.Select(e => e.id).ToList();
      v.sel.choices = running.Count > 0 ? running.Select(e => BoardName(e.id)).ToList() : new List<string> { "" };
      v.sel.index = Mathf.Max(0, keep != null ? v.selIds.IndexOf(keep) : 0);
      v.statusL.text = string.Join(" · ", benchProgress.Select(kv => $"{kv.Key}: {kv.Value}"));
      // Latest result of each board side by side; the better value in each row is bold.
      var latest = new Dictionary<string, JObject>(); var orderIds = new List<string>();
      foreach (JObject r in benchHistory) { string b = r["board"].S(); if (!latest.ContainsKey(b)) orderIds.Add(b); latest[b] = r; }
      var cols = orderIds.Select(b => latest[b]).ToList();
      v.result.Clear();
      if (cols.Count == 0) { v.result.Add(Ui.Lbl("아직 측정한 기록이 없습니다.", "muted")); return; }
      var table = Ui.Box("bench-table");
      var head = Ui.Box("bench-tr", Ui.Lbl("", "bench-td first"));
      foreach (var r in cols) head.Add(Ui.Lbl($"<b>{Ui.Esc(r["host"].S())}</b>\n<size=11>{Ui.Esc(bench.BoardDef(r["type"].S())?["short"].S() ?? r["type"].S())} · {DateTimeOffset.FromUnixTimeMilliseconds((long)r["t"].F()).LocalDateTime:HH:mm}</size>", "bench-td"));
      table.Add(head);
      foreach (var m in Metrics) {
        var vals = cols.Where(r => r[m.k].Has()).Select(r => (double)r[m.k]).ToList();
        if (vals.Count == 0) continue;
        double best = m.dir > 0 ? vals.Max() : vals.Min();
        var tr = Ui.Box("bench-tr", Ui.Lbl($"{m.label} <size=11><color=#94a0b0>{m.unit}{(m.dir < 0 ? " (낮을수록 빠름)" : "")}</color></size>", "bench-td first"));
        foreach (var r in cols) tr.Add(Ui.Lbl(Fmt(r[m.k].Has() ? r[m.k] : null, m.d), "bench-td" + (r[m.k].Has() && (double)r[m.k] == best && vals.Count > 1 ? " best" : "")));
        table.Add(tr);
      }
      var prev = cols.Select(r => benchHistory.OfType<JObject>().Where(h => h["board"].S() == r["board"].S()).Reverse().Skip(1).FirstOrDefault()).ToList();
      if (prev.Any(p => p != null)) {
        var tr = Ui.Box("bench-tr", Ui.Lbl("이전 측정 대비 <size=11><color=#94a0b0>CPU 1코어</color></size>", "bench-td first"));
        for (int i = 0; i < cols.Count; i++) tr.Add(Ui.Lbl(prev[i] != null && prev[i]["cpu1"].F() > 0 && cols[i]["cpu1"].F() > 0 ? (cols[i]["cpu1"].F() / prev[i]["cpu1"].F() * 100 - 100).ToString("F1") + " %" : "–", "bench-td"));
        table.Add(tr);
      }
      v.result.Add(table);
    }
    void RedrawBench() { foreach (var v in benchViews) DrawBench(v); }

    void OnBenchMsg(JObject m) {
      string b = m["board"].S();
      if (m["done"].B()) {
        benchProgress.Remove(b);
        if (m["rec"] is JObject rec) benchHistory.Add(rec);
        if (m["error"].Has()) ui.Toast($"{b} 측정 실패: {m["error"].S()}", true); else ui.Toast($"{b} 측정이 끝났습니다");
      } else benchProgress[b] = $"{m["step"].S()}/{m["of"].S()} {m["label"].S()}";
      RedrawBench();
    }

    void OpenBench(string pick) {
      if (benchPanel == null) {
        benchPanel = ui.Float("benchwin", "성능 측정", "bench", () => Ui.Show(benchPanel, false), out var body, out _);
        var sv = new ScrollView(); sv.style.maxHeight = 560; body.Add(sv);
        MountBench(sv.contentContainer);
      }
      Ui.Show(benchPanel, true); benchPanel.BringToFront();
      if (pick != null) { foreach (var v in benchViews) v.picked.Add(pick); RedrawBench(); }
    }
  }
}
