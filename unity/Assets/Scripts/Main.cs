// Page wiring (web/js/main.js): starts everything, connects the bench to the server and to the UI.
// The other Main*.cs files are parts of this class: the info card, the parts shelf, live effects
// (LEDs, arms, servos), the console drawer, control mode, the workstation PC and the chat.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace BoardLab {
  public sealed partial class Main : MonoBehaviour, IBenchApi {
    public static Main I;
    public Stage stage; public Ui ui; public Bench bench; public LabNet net; public JObject catalog;
    public Displays displays; public CameraFeeds cameras;
    public readonly Dictionary<string, JObject> liveInfo = new Dictionary<string, JObject>();      // board id -> latest report from its guest agent
    readonly Dictionary<string, JObject> gpio = new Dictionary<string, JObject>();                  // board id -> { out, dir } of its header GPIO lines
    readonly Dictionary<string, JObject> pwm = new Dictionary<string, JObject>();                   // board id -> { pin: [frequency, duty %] }
    readonly Dictionary<string, string> oled = new Dictionary<string, string>();                    // board id -> picture of its SSD1306 (base64, 1 bit per pixel)
    readonly Dictionary<string, JObject> arms = new Dictionary<string, JObject>();                  // arm id -> { q, g, en, held, on, link, st, mode }
    HashSet<string> inet = new HashSet<string>();                                                    // routers that have an internet uplink
    string shotPath; float shotAt = -1; bool quitAfterShot = true; string shotView;
    Button btnParts, btnTidy, btnGfx;
    string gfx = "auto"; bool clean; string testFile;
    static readonly HttpClient http = new HttpClient { Timeout = TimeSpan.FromSeconds(8) };

    void Awake() {
      I = this;
      Application.targetFrameRate = 60; Application.runInBackground = true;
      var args = Environment.GetCommandLineArgs();
      for (int i = 0; i < args.Length; i++) {
        if (args[i] == "-shot" && i + 1 < args.Length) shotPath = args[i + 1];
        if (args[i] == "-host" && i + 1 < args.Length) Lab.Host = args[i + 1];
        if (args[i] == "-shotAfter" && i + 1 < args.Length) shotAt = float.Parse(args[i + 1]);
        if (args[i] == "-view" && i + 1 < args.Length) shotView = args[i + 1];
        if (args[i] == "-stay") quitAfterShot = false;
        if (args[i] == "-uiscale" && i + 1 < args.Length) Ui.ForceScale = float.Parse(args[i + 1], System.Globalization.CultureInfo.InvariantCulture);
        if (args[i] == "-clean") clean = true;
        if (args[i] == "-loginput") Ui.LogInput = true;
        if (args[i] == "-test" && i + 1 < args.Length) testFile = args[i + 1];
      }
      var saved = Lab.Get("lab.host"); if (saved != null && Array.IndexOf(args, "-host") < 0) Lab.Host = saved;
      var root = new GameObject("Lab"); root.transform.localScale = new Vector3(1, 1, -1); Lab.Root = root.transform;
      stage = new Stage();
      ui = new Ui(gameObject);
      gfx = Lab.Get("lab.gfx", "auto"); stage.SetGraphics(gfx);
      Boot();
    }

    async void Boot() {
      try {
        // The catalog comes from the server; the copy exported with the models is used while it is unreachable.
        try { catalog = JObject.Parse(await http.GetStringAsync($"http://{Lab.Host}/api/catalog")); }
        catch (Exception e) { Debug.LogWarning("catalog from server failed: " + e.Message); catalog = JObject.Parse(System.IO.File.ReadAllText(System.IO.Path.Combine(Lab.DataDir, "catalog.json"))); }
        net = new LabNet();
        bench = new Bench(catalog, this, stage);
        displays = new Displays(this);
        cameras = new CameraFeeds(this);
        BuildDock(); BuildShelf(); BuildCard(); BuildDrawer(); BuildWorkstation(); BuildChat();
        WireInput();
        LiveHooks();
        WireNet();
        net.Connect();
        if (clean) { SetShelf(false); SetChatMin(true); Ui.Show(chatBubble, false); }
        if (testFile != null) RunTest(testFile);
        if (shotPath != null && shotAt < 0) shotAt = 14;
        if (shotAt > 0) shotAt += Time.realtimeSinceStartup;
        Invoke(nameof(ForceLoaded), 20);          // never leave the picture covered, whatever went wrong
        if (Lab.Get("lab.seenHelp") == null && shotPath == null) { Lab.Set("lab.seenHelp", "1"); ShowHelp(); }
      } catch (Exception e) { Debug.LogException(e); ui.Toast("시작하지 못했습니다: " + e.Message, true); ui.Loaded(); }
    }
    void ForceLoaded() { ui.Loaded(); }

    // --------------------------------------------------------------- IBenchApi
    public Task<JToken> Send(string op, JObject args = null) => net.Send(op, args);
    public void Post(string op, JObject args = null) => net.Post(op, args);
    public void Toast(string msg, bool bad = false) => ui.Toast(msg, bad);
    void Fail(Exception e) => ui.Toast(e.Message, true);
    public void OnSelect(Entity e) => RenderCard(e);
    public void OnHover(string title, string desc, string extra, float x, float y) => ui.Hover(title, desc, extra, x, y);
    public void OnHint(string text) => ui.SetHint(text);
    public void OnContext(Hit h, float x, float y) => OpenMenu(h, x, y);
    public void OnProgress(int n, int of) => ui.Progress(n, of);
    public void OnReady() { ui.Loaded(); if (shotView != null) ShotView(shotView); }
    public void OnActivate(Entity e, Hit h) {
      string role = e.Role;
      if (role == "printer") PrintMenu(e);
      else if (role == "paper") OpenGuide(e);
      else if (role == "pc") OpenPC(e);
      else if (role == "display" && PcOf(e) != null) OpenPC(PcOf(e));
      else if (role == "display") EnterControl(e);
      else if (role == "power-strip") Act("switch", e);
      else if (e.per?["gpio"].S() == "in") {
        net.Post("sensorInput", Lab.Obj("id", e.id, "down", true));
        string id = e.id; ui.root.schedule.Execute(() => net.Post("sensorInput", Lab.Obj("id", id, "down", false))).StartingIn(500);
        ui.Toast(e.per["kind"].S() == "pir" ? "움직임을 감지시켰습니다" : "버튼을 눌렀다 뗐습니다");
      }
      else if (e.board != null) OpenConsole(e.id);
      else bench.Focus(e);
    }

    // -------------------------------------------------------------------- dock
    void BuildDock() {
      var d = ui.dock;
      Button B(string icon, string label, Action fn, string cls = null) { var b = Ui.IconBtn(icon, label, fn, cls); d.Add(b); return b; }
      btnParts = B("plus", "부품", () => SetShelf(!shelfOn, true), "strong");
      d.Add(Ui.Box("sep"));
      B("home", "기본", () => bench.View("home")); B("top", "위", () => bench.View("top")); B("front", "정면", () => bench.View("front"));
      d.Add(Ui.Box("sep"));
      B("undo", null, () => Step("undo")); B("redo", null, () => Step("redo"));
      B("layout", "배치", ToggleLayouts);
      btnTidy = B("tidy", "선 정리", () => SetTidy(!bench.tidy));
      d.Add(Ui.Box("sep"));
      B("terminal", "콘솔", () => SetDrawer(!drawerOn, null));
      B("gauge", "성능", () => OpenBench(null));
      btnGfx = B("sun", "화질", () => { var order = new[] { "auto", "high", "low" }; gfx = order[(Array.IndexOf(order, gfx) + 1) % 3]; Lab.Set("lab.gfx", gfx); stage.SetGraphics(gfx); ShowGfx(); });
      B("help", "조작법", ShowHelp);
      B("net", "서버", ServerDialog);
      ShowGfx();
      SetTidy(Lab.Get("lab.tidy") == "1", false);
    }
    void ShowGfx() { btnGfx.Q<Label>().text = "화질: " + (gfx == "high" ? "높음" : gfx == "low" ? "낮음" : "자동"); }
    void Step(string name) => net.Send(name).Then(ok => { if (!ok.B()) ui.Toast(name == "undo" ? "더 되돌릴 것이 없습니다" : "다시 실행할 것이 없습니다"); }, Fail);

    /// Which lab server this app talks to (the web client gets this from its address bar).
    void ServerDialog() {
      TextField tf = null;
      var dlg = ui.Dialog("실험실 서버", c => {
        c.Add(Ui.Lbl("접속할 서버 주소(호스트:포트)입니다. 바꾸면 앱을 다시 시작해야 적용됩니다.", "muted"));
        tf = new TextField { value = Lab.Host }; tf.style.marginTop = 8; tf.style.width = 320; c.Add(tf);
        c.Add(Ui.Btn("저장", () => { Lab.Set("lab.host", tf.value.Trim()); ui.Toast("저장했습니다. 앱을 다시 시작하세요"); }, "primary"));
      });
    }

    /// Cable-tidy mode. Turning it on also turns boards, hubs, switches and routers so their connectors
    /// face what they are wired to; turning it off turns back the ones that have not been touched since.
    void SetTidy(bool on, bool orient = true) {
      bench.SetTidy(on);
      btnTidy.EnableInClassList("on", on);
      Lab.Set("lab.tidy", on ? "1" : null);
      if (!orient) return;
      if (on) {
        var plan = bench.PlanOrient();
        var rec = new JArray(); var list = new JArray();
        foreach (var m in plan) { rec.Add(Lab.Obj("id", m.e.id, "from", m.from, "to", m.rotY)); list.Add(Lab.Obj("id", m.e.id, "pos", m.e.obj["pos"], "rotY", m.rotY)); }
        Lab.Set("lab.tidyTurned", rec.ToString(Newtonsoft.Json.Formatting.None));
        if (plan.Count > 0) net.Send("moveMany", Lab.Obj("list", list)).Then(_ => ui.Toast($"선이 덜 꺾이도록 {plan.Count}개의 방향을 돌렸습니다 (선 정리를 끄면 되돌아갑니다)"), Fail);
      } else {
        JArray turned; try { turned = JArray.Parse(Lab.Get("lab.tidyTurned", "[]")); } catch { turned = new JArray(); }
        Lab.Set("lab.tidyTurned", null);
        var back = new JArray(); float two = Mathf.PI * 2;
        foreach (var t in turned) {
          if (!bench.entities.TryGetValue(t["id"].S(), out var e)) continue;
          float to = ((t["to"].F() % two) + two) % two;
          if (Mathf.Abs(e.RotY - to) < 0.02f) back.Add(Lab.Obj("id", e.id, "pos", e.obj["pos"], "rotY", t["from"].F()));
        }
        if (back.Count > 0) net.Send("moveMany", Lab.Obj("list", back)).Then(null, Fail);
      }
    }

    // ----------------------------------------------------------------- layouts
    VisualElement layouts, layoutList;
    void ToggleLayouts() {
      if (layouts == null) {
        layouts = ui.Float("layouts", "배치", "layouts", () => { Ui.Show(layouts, false); ui.root.RemoveFromClassList("layouts-open"); }, out var body, out _);
        var sv = new ScrollView(ScrollViewMode.Vertical); sv.AddToClassList("layouts-list"); layoutList = sv.contentContainer; body.Add(sv);
        var form = Ui.Box("layouts-form"); var name = new TextField { maxLength = 40 }; name.style.flexGrow = 1; name.style.marginRight = 6;
        name.textEdition.placeholder = "이름 (예: 젯슨 2대 + 허브)";
        Action save = () => {
          string n = name.value.Trim(); if (n.Length == 0) { ui.Toast("배치 이름을 적어 주세요"); name.Focus(); return; }
          void Go() => net.Send("layoutSave", Lab.Obj("name", n)).Then(list => { RenderLayouts(list as JArray); name.value = ""; ui.Toast($"\"{n}\" 으로 저장했습니다"); }, Fail);
          if (layoutNames.Contains(n)) ui.Ask($"\"{n}\"에 덮어쓸까요?", "같은 이름으로 저장된 배치가 지금 배치로 바뀝니다.", "덮어쓰기", false, Go); else Go();
        };
        name.RegisterCallback<KeyDownEvent>(ev => { if (ev.keyCode == KeyCode.Return || ev.keyCode == KeyCode.KeypadEnter) { save(); ev.StopPropagation(); } }, TrickleDown.TrickleDown);
        form.Add(name); form.Add(Ui.Btn("현재 배치 저장", save)); body.Add(form);
        Ui.Show(layouts, false);
      }
      bool show = layouts.style.display == DisplayStyle.None;
      Ui.Show(layouts, show); ui.root.EnableInClassList("layouts-open", show);
      if (show) { layouts.BringToFront(); net.Send("layoutList").Then(l => RenderLayouts(l as JArray), Fail); }
    }
    readonly HashSet<string> layoutNames = new HashSet<string>();
    void RenderLayouts(JArray list) {
      layoutList.Clear(); layoutNames.Clear(); foreach (var t in list ?? new JArray()) layoutNames.Add(t.S());
      if (list == null || list.Count == 0) { layoutList.Add(Ui.Lbl("저장된 배치가 없습니다", "muted")); return; }
      foreach (var t in list) {
        string n = t.S();
        var row = Ui.Box("layouts-item"); var l = Ui.Lbl(Ui.Esc(n), "grow"); l.style.overflow = Overflow.Hidden; l.style.whiteSpace = WhiteSpace.NoWrap; row.Add(l);
        row.Add(Ui.Btn("불러오기", () => {
          int on = bench.entities.Values.Count(BoardOn);
          ui.Ask($"\"{n}\" 배치를 불러올까요?", "지금 책상 위 물건이 모두 이 배치로 바뀝니다. 같은 실험실을 보는 다른 사람의 화면도 바뀝니다." + (on > 0 ? $" 켜져 있는 보드 {on}대 중 이 배치에 없는 것은 꺼집니다." : ""), "불러오기", false,
            () => net.Send("layoutLoad", Lab.Obj("name", n)).Then(_ => ui.Toast($"\"{n}\" 배치를 불러왔습니다", false, "되돌리기", () => net.Send("undo").Then(null, Fail)), Fail));
        }));
        row.Add(Ui.IconBtn("trash", null, () => ui.Ask($"\"{n}\" 배치를 삭제할까요?", "삭제한 배치는 되돌릴 수 없습니다.", "삭제", true, () => net.Send("layoutDelete", Lab.Obj("name", n)).Then(x => RenderLayouts(x as JArray), Fail)), "flat"));
        layoutList.Add(row);
      }
    }

    // -------------------------------------------------------------------- help
    static readonly string[][] HelpRows = {
      new[] { "기본 조작" },
      new[] { "부품 꺼내기", "왼쪽 <b>부품 선반</b>(Tab)에서 클릭하거나 책상으로 끌어다 놓기. \"세트\"는 보드·SD·전원을 연결된 채로 한 번에 놓음" },
      new[] { "옮기기", "물체를 끌기. 끄는 중 <b>휠</b>을 돌리면 회전" },
      new[] { "돌리기", "선택하면 나오는 <b>파란 고리</b>를 끌기 (Shift: 15° 단위) · Q E 15°씩 · R 90°" },
      new[] { "메뉴", "물체나 빈 책상을 <b>오른쪽 클릭</b>: 그 자리에서 할 수 있는 일(뽑기, 돌리기, 복제, 화면 열기 등)" },
      new[] { "치우기", "선택한 뒤 Delete" },
      new[] { "설명 보기", "부품이나 포트에 마우스를 올리기" },
      new[] { "여러 개 선택", "Shift+클릭으로 더하기/빼기, Ctrl+끌기로 범위 선택. 하나를 끌면 함께 움직임" },
      new[] { "되돌리기 · 복제", "Ctrl+Z 실행 취소 · Ctrl+Shift+Z 다시 실행 · Ctrl+D 복제" },
      new[] { "시점", "빈 곳 끌기: 회전 · 휠: 확대 · W A S D: 앞뒤·좌우 이동 (Shift: 빠르게) · <b>오른쪽 버튼 끌기</b>(또는 가운데 버튼, Shift+끌기): 이동 · 1 2 3: 기본/위/정면 · F: 선택한 물체로 · 빈 책상 <b>더블클릭</b>: 그곳으로 이동" },
      new[] { "선과 전원" },
      new[] { "꽂기", "플러그를 끌어 파란 원 근처에 놓기, 플러그를 <b>클릭</b>한 뒤 파란 원을 <b>클릭</b>, 또는 물체 카드의 <b>\"꽂을 곳 선택\"</b> 목록에서 고르기" },
      new[] { "뽑기", "꽂힌 플러그를 <b>더블클릭</b>하거나 끌어내기" },
      new[] { "전원", "어댑터 본체를 <b>멀티탭</b>에 끌어다 꽂고, 멀티탭을 <b>더블클릭</b>해 스위치 켜기" },
      new[] { "선 옮기기", "케이블 <b>중간을 잡고 끌면</b> 선만 그 자리를 지나가게 옮겨짐. 여러 군데 잡을 수 있고, 선을 <b>더블클릭</b>하면 원래대로" },
      new[] { "선 정리", "G 또는 아래 \"선 정리\" 버튼: 케이블이 덜 꺾이고 덜 겹치는 직각 경로로 놓이고, 보드·허브가 연결된 쪽을 향해 돌아감. 다시 누르면 원래대로" },
      new[] { "케이블 찾기", "케이블에 마우스를 올리면 그 선과 양 끝이 밝아짐" },
      new[] { "보드와 화면" },
      new[] { "보드 화면 쓰기", "모니터를 더블클릭 → 키보드·마우스가 그 보드로 감. Ctrl+Alt+Q로 나옴" },
      new[] { "보드 데스크톱", "보드 카드의 <b>데스크톱 화면</b> 스위치: 보드 모니터에 GUI가 뜨고, 바탕화면의 YOLO Detect로 웹캠 물체 인식" },
      new[] { "센서 · 무선", "센서의 리드선을 보드 <b>40핀 헤더</b>에 꽂기. 버튼 모듈은 <b>더블클릭</b>으로 누름. Wi-Fi는 보드 카드의 Wi-Fi 줄에 있는 \"연결\"" },
      new[] { "웹캠 영상", "웹캠을 클릭하면 보는 장면이 카드에 나오고, \"보드 모니터에 띄우기\"로 보드 화면에 표시" },
      new[] { "PC · 성능", "\"워크스테이션 PC 세트\"를 놓고 모니터를 더블클릭: 터미널(SSH)·시리얼·성능 측정. 아래 \"성능\" 버튼으로도 측정 가능" },
      new[] { "계정 메모", "노란 메모지를 끌면 책상 위 원하는 곳으로 옮겨짐 (이 PC가 위치를 기억)" },
      new[] { "실험과 저장" },
      new[] { "실험 세트", "부품 선반의 <b>실험 세트</b>를 고르거나 채팅에 \"온습도 실험 차려줘\"라고 하면 배선까지 놓임. 목록에 없는 물건도 \"화분 놔줘\"처럼 말하면 만들어 줌" },
      new[] { "가이드 인쇄", "<b>프린터를 더블클릭</b>하고 실험을 고르면 준비물·배선·설치 순서가 종이로 나옴. 종이를 <b>더블클릭</b>하면 PDF로 열림" },
      new[] { "배치 저장", "아래 \"배치\" 버튼: 지금 구성을 이름 붙여 저장하고 나중에 한 번에 불러오기" },
    };
    void ShowHelp() {
      ui.Dialog("조작법", c => { foreach (var r in HelpRows) c.Add(r.Length == 1 ? Ui.Lbl(r[0], "h3") : Ui.Box("kv", Ui.Lbl(r[0], "k"), Ui.Lbl(r[1], "v"))); });
    }

    // ------------------------------------------------------------ context menu
    void OpenMenu(Hit h, float x, float y) {
      var e = h?.entity; var items = new List<(string, string, Action, string, string)>();
      void Add(string label, Action fn, string key = "", string icon = "cube", string cls = null) => items.Add((label, key, fn, icon, cls));
      if (e != null) {
        if (!bench.sel.Contains(e)) bench.Select(e);
        string role = e.Role;
        if (h.plug != null && bench.conns.ContainsKey(h.plug.key)) { string k = h.plug.key; Add("뽑기", () => net.Send("disconnect", Lab.Obj("plug", k)).Then(null, Fail), "더블클릭", "unplug"); }
        if (h.line != null && bench.ViaOf(h.line.owner.kind == "cable" ? h.line.owner.plugs[0] : h.line).Count > 0) Add("선 원래대로 펴기", () => bench.SetVia(h.line, new List<Vector2>()), "더블클릭", "link");
        if (e.board != null) {
          Add("콘솔 열기", () => OpenConsole(e.id), "더블클릭", "terminal");
          if (bench.StateOf(e.id) == "running") Add("화면 보기", () => Act("screen", e), "", "screen");
          if (BoardOn(e) || bench.StateOf(e.id) == "halted") Add(BoardOn(e) ? "전원 끄기" : "다시 켜기", () => Act("power", e), "", "power");
          if (liveInfo.ContainsKey(e.id)) Add(e.Props["gui"].B() ? "데스크톱 화면 끄기" : "데스크톱 화면 켜기", () => Act("gui", e), "", "layout");
          Add("이 실험 가이드 인쇄", () => PrintMenu(null, e.id), "", "print");
          Add("성능 측정", () => OpenBench(e.id), "", "gauge");
        }
        if (role == "printer") Add("가이드 인쇄…", () => PrintMenu(e), "더블클릭", "print");
        if (role == "paper") { Add("PDF로 열기", () => OpenGuide(e), "더블클릭", "paper"); Add("PDF로 저장", () => OpenGuide(e, true), "", "download"); }
        if (role == "display") { Add(PcOf(e) != null ? "PC 화면 열기" : "이 화면 조작하기", () => OnActivate(e, null), "더블클릭", "screen"); if (PcOf(e) == null) Add("큰 창으로 보기", () => Act("popout", e), "", "focus"); }
        if (role == "pc") Add("PC 화면 열기", () => OpenPC(e), "더블클릭", "pc");
        if (role == "power-strip") Add(Bench.IsOff(e.obj) ? "스위치 켜기" : "스위치 끄기", () => Act("switch", e), "더블클릭", "power");
        if (IsCamera(e)) Add("보드 모니터에 영상 띄우기", () => Act("camview", e), "", "screen");
        if (e.kind != "cable" && e.kind != "selfplug") Add("90° 돌리기", () => bench.RotateSelected(90), "R", "rotate");
        Add("가까이 보기", () => bench.Focus(e), "F", "focus");
        Add("복제", Duplicate, "Ctrl+D", "copy");
        Add(bench.sel.Count > 1 ? $"{bench.sel.Count}개 치우기" : "치우기", () => Act("remove", e), "Del", "trash", "danger");
      } else {
        bool got = bench.DeskPoint(new Vector2(x, y), out var p);
        Add("부품 추가…", () => SetShelf(true, true), "Tab", "plus");
        Add(bench.tidy ? "선 정리 끄기" : "선 정리 켜기", () => SetTidy(!bench.tidy), "G", "tidy");
        if (got) Add("여기를 화면 가운데로", () => bench.rig.FlyTo(bench.rig.position + (p - bench.rig.target), p, 400), "", "focus");
        Add("되돌리기", () => Step("undo"), "Ctrl+Z", "undo");
      }
      ui.Menu(items, x, y);
    }

    static bool IsCamera(Entity e) => e != null && (e.Role == "usb-camera" || e.Role == "csi-camera");

    /// Put a copy of every selected object next to the original.
    void Duplicate() {
      foreach (var e in bench.sel.ToArray()) {
        var props = (JObject)e.Props.DeepClone(); props.Remove("rest"); props.Remove("hostname"); props.Remove("line"); props.Remove("at"); props.Remove("slot"); props.Remove("kit");
        var c = Lab.ClampToDesk(e.Pos.x + 0.08f, e.Pos.z + 0.08f, 0.04f);
        net.Send("add", Lab.Obj("type", e.type, "pos", new JArray(c.x, 0f, c.y), "rotY", e.RotY, "props", props)).Then(null, Fail);
      }
    }

    // ------------------------------------------------------------------ network
    void WireNet() {
      net.On("open", _ => { ui.Offline(false); if (consoleBoard != null && serial != null && !serial.IsOpen) { bool was = drawerOn; OpenConsole(consoleBoard, true); if (!was) SetDrawer(false, null); } });
      net.On("close", _ => ui.Offline(true));
      net.On("pwm", m => { pwm[m["id"].S()] = m["pins"] as JObject; });
      net.On("arm", m => { m["fresh"] = true; arms[m["id"].S()] = m; });
      net.On("oled", m => { oled[m["id"].S()] = m["fb"].S(null); });
      net.On("gpio", m => { gpio[m["id"].S()] = m; });
      net.On("state", m => {
        gpio.Clear();
        if (m["gpio"] is JObject g) foreach (var p in g.Properties()) gpio[p.Name] = p.Value as JObject;
        if (m["pwm"] is JObject pw) foreach (var p in pw.Properties()) pwm[p.Name] = p.Value as JObject;
        if (m["oled"] is JObject ol) foreach (var p in ol.Properties()) oled[p.Name] = p.Value.S(null);
        if (m["arms"] is JObject ar) foreach (var p in ar.Properties()) { var a = (JObject)p.Value; a["fresh"] = true; arms[p.Name] = a; }
        inet = new HashSet<string>((m["inet"] as JArray ?? new JArray()).Select(x => x.S()));
        pcs = m["pcs"] as JObject ?? new JObject();
        bench.SetWifi(m["wifi"] as JArray);
        bench.ApplyState(m);
      });
      net.On("status", m => {
        var st = m["status"] as JObject; if (st == null) return;
        bench.StatusNews(m["id"].S(), st);
        if (drawerOn) ConsoleBoards();
        if (st["state"].S() == "error") ui.Toast($"{m["id"].S()}: {st["msg"].S()}", true);
      });
      net.On("moved", m => {
        if (!bench.entities.TryGetValue(m["id"].S(), out var e) || bench.drag?.entity == e || bench.drag?.rotate == e) return;
        e.obj["pos"] = m["pos"]; e.obj["rotY"] = m["rotY"];
        if (e.type == "paper") {
          if (m["quat"] is JArray) e.obj["quat"] = m["quat"]; else e.obj.Remove("quat");
          if (!m["tray"].B()) (e.obj["props"] as JObject)?.Remove("at");
          if (e.group) Bench.PlaceObject(e.group, e.obj);
          return;
        }
        if (e.group && !bench.HostOf(e.id + ":ac", out _, out _)) { e.group.localPosition = new Vector3(e.Pos.x, 0, e.Pos.z); e.group.localRotation = Lab.RotY(e.RotY); }
        bench.dirty = true;
      });
      // Blocks pushed, dropped or carried by an arm: the server's physics reports where each one is.
      net.On("phys", m => {
        foreach (var b in m["list"] as JArray ?? new JArray()) {
          if (!bench.entities.TryGetValue(b["id"].S(), out var e) || bench.drag?.entity == e) continue;
          var c = b["c"].V3(); float s = b["s"].F(0.03f);
          e.obj["pos"] = new JArray(c.x, c.y - s / 2, c.z); e.obj["quat"] = b["q"];
          if (e.group) Bench.PlaceObject(e.group, e.obj);
        }
        bench.ShadowSoon();          // blocks carry no cable and are not in a cable's way: nothing to lay out again
      });
      net.On("traffic", m => AddPackets(m["links"] as JArray));
      net.On("info", m => {
        liveInfo[m["id"].S()] = m["info"] as JObject;
        if (bench.selected?.id == m["id"].S()) RenderCard(bench.selected);
      });
      net.On("bench", OnBenchMsg);
      net.On("error", m => ui.Toast(m["error"].S(), true));
      // The server's physics needs to know how big each kind of thing is; the models here know.
      InvokeRepeating(nameof(SendSizes), 5, 5);
    }
    string sizesSent = ""; int fpsFrames; float fpsT0, fpsLast; float fontLogAt = 0.5f;
    void SendSizes() {
      if (bench == null || !net.IsOpen) return;
      var sizes = new JObject();
      foreach (var e in bench.entities.Values) if (e.size.sqrMagnitude > 0 && e.model != null && e.model.def.info["size"] != null) sizes[e.type] = new JArray(e.size.x, e.size.y, e.size.z);
      string key = sizes.ToString(Newtonsoft.Json.Formatting.None);
      if (key != sizesSent && sizes.Count > 0) { sizesSent = key; net.Send("sizes", Lab.Obj("sizes", sizes)).Then(null, _ => { sizesSent = ""; }); }
    }

    // -------------------------------------------------------------------- frame
    void Update() {
      WsLink.PumpAll();
      if (bench == null) return;
      net.Tick();
      Keys();
      bench.Frame();
      DrawOverlay();
      if (fontLogAt >= 0 && Time.realtimeSinceStartup > fontLogAt) { Debug.Log(Ui.FontState()); fontLogAt = fontLogAt < 1 ? 12 : -1; }
      fpsFrames++; if (Time.realtimeSinceStartup - fpsT0 > 4) { fpsLast = fpsFrames / (Time.realtimeSinceStartup - fpsT0); fpsFrames = 0; fpsT0 = Time.realtimeSinceStartup; }
      if (shotAt > 0 && Time.realtimeSinceStartup > shotAt) { Debug.Log($"SHOT fps {fpsLast:F1} layouts {Bench.layoutN} layoutMs {Bench.layoutMs:F0} ways {Bench.ways} tubes {Bench.tubes} phases {string.Join(" ", Bench.phase.Select(x => x.ToString("F0")))} t {Time.realtimeSinceStartup:F0} entities {bench.entities.Count} screen {Screen.width}x{Screen.height} dpi {Screen.dpi}"); ScreenCapture.CaptureScreenshot(shotPath); shotAt = -1; if (quitAfterShot) Invoke(nameof(Quit), 1.5f); }
    }
    void Quit() { Application.Quit(); }
    void OnApplicationQuit() { WsLink.CloseAll(); displays?.Dispose(); }

    /// Camera presets for screenshots taken from the command line (-view arm|main|right|all|top).
    void ShotView(string v) {
      Vector3 V(float x, float y, float z) => new Vector3(x, y, z);
      var n = v.Split(',');
      if (n.Length == 6) { var f = System.Array.ConvertAll(n, x => float.Parse(x, System.Globalization.CultureInfo.InvariantCulture)); bench.rig.FlyTo(V(f[0], f[1], f[2]), V(f[3], f[4], f[5]), 0); return; }
      if (v == "arm") bench.rig.FlyTo(V(-0.95f, 0.8f, 2.55f), V(-1.9f, 0.08f, 1.4f), 0);
      else if (v == "right") bench.rig.FlyTo(V(0.85f, 0.85f, 2.3f), V(1.9f, 0.05f, 0.6f), 0);
      else if (v == "all") bench.rig.FlyTo(V(0, 2.0f, 3.45f), V(0, 0, 0.5f), 0);
      else if (v == "top") bench.rig.FlyTo(V(0, 1.9f, 0.02f), V(0, 0.04f, 0), 0);
      else if (v == "main") bench.rig.FlyTo(V(0, 0.95f, 1.5f), V(0, 0.04f, 0), 0);
    }

    void DrawOverlay() {
      ui.SelBox(bench.box, bench.boxNow);
      ui.BeginMarkers();
      float h = Screen.height;
      foreach (var c in bench.markers) {
        var s = bench.rig.Project(c.pose.pos + c.pose.dir * 0.004f, out bool front);
        if (front) ui.Marker(s, 0.048f * h, bench.markersBright ? 0.9f : c == bench.markerHot ? 1f : 0.45f);
      }
      for (int i = 0; i < bench.hlDots.Count; i++) {
        var s = bench.rig.Project(bench.hlDots[i], out bool front);
        if (front) ui.Marker(s, bench.hlDotSize[i] / 0.035f * 0.048f * h, 0.95f);
      }
      ui.EndMarkers();
    }
  }
}
