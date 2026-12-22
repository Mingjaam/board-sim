// Parts shelf (web/js/parts.js + the kit code of main.js): a side panel listing everything that
// can go on the bench. Click a part to put it in the middle of the view, or drag it from the shelf
// to where it should go. "Sets" add a board (or a PC) together with what it needs, already connected.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace BoardLab {
  public sealed partial class Main {
    VisualElement shelf, ghost; TextField shelfSearch; bool shelfOn;
    readonly List<(JObject item, VisualElement el, VisualElement head, VisualElement grid, string catLabel)> shelfItems = new List<(JObject, VisualElement, VisualElement, VisualElement, string)>();
    readonly HashSet<string> reserved = new HashSet<string>();

    void BuildShelf() {
      shelf = new VisualElement(); shelf.AddToClassList("parts"); ui.panels.Add(shelf);
      shelf.Add(Ui.Box("parts-head", Ui.Lbl("<b>부품</b>"), Ui.Box("grow"), Ui.Btn("×", () => SetShelf(false), "flat")));
      shelfSearch = new TextField(); shelfSearch.AddToClassList("parts-search"); shelfSearch.textEdition.placeholder = "검색 (예: 모니터, 센서, 랜)";
      shelfSearch.RegisterValueChangedCallback(_ => FilterShelf());
      shelfSearch.RegisterCallback<KeyDownEvent>(ev => {
        if (ev.keyCode == KeyCode.Return || ev.keyCode == KeyCode.KeypadEnter) { var first = shelfItems.FirstOrDefault(x => x.el.style.display != DisplayStyle.None); if (first.item != null) PickPart(first.item, null); }
        if (ev.keyCode == KeyCode.Escape) { shelfSearch.value = ""; FilterShelf(); ui.view.Focus(); }
      }, TrickleDown.TrickleDown);
      shelf.Add(shelfSearch);
      var sv = new ScrollView(ScrollViewMode.Vertical); sv.AddToClassList("parts-list"); shelf.Add(sv);
      shelf.Add(Ui.Lbl("클릭하면 화면 가운데에 놓이고, 끌어다 놓으면 그 자리에 놓입니다.", "parts-foot"));
      ghost = new VisualElement(); ghost.AddToClassList("part-ghost"); ghost.pickingMode = PickingMode.Ignore; Ui.Show(ghost, false); ui.top.Add(ghost);

      JArray cats;
      try { cats = JArray.Parse(File.ReadAllText(Path.Combine(Lab.DataDir, "parts.json"))); } catch { cats = new JArray(); }
      foreach (JObject c in cats) {
        var head = Ui.Lbl(c["label"].S(), "parts-cat"); sv.Add(head);
        var grid = Ui.Box("parts-grid"); sv.Add(grid);
        foreach (JObject it in c["items"] as JArray) {
          var el = Ui.Box("part" + (it["kit"].Has() ? " kit" : ""));
          var thumb = Ui.Box("thumb"); thumb.pickingMode = PickingMode.Ignore;
          if (it["thumb"].S().Length > 0) thumb.style.backgroundImage = new StyleBackground(ModelLib.Picture("thumbs/" + it["thumb"].S()));
          el.Add(thumb);
          var text = new VisualElement(); text.pickingMode = PickingMode.Ignore; text.style.flexShrink = 1;
          var b = Ui.Lbl(it["title"].S(), "b"); b.pickingMode = PickingMode.Ignore; text.Add(b);
          if (it["sub"].S().Length > 0) { var s = Ui.Lbl(it["sub"].S(), "s"); s.pickingMode = PickingMode.Ignore; text.Add(s); }
          el.Add(text);
          WirePart(el, it, thumb);
          grid.Add(el);
          shelfItems.Add((it, el, head, grid, c["label"].S()));
        }
      }
      SetShelf(Lab.Get("lab.parts") != "0");
    }

    void SetShelf(bool on, bool focus = false) {
      shelfOn = on; Ui.Show(shelf, on); btnParts.EnableInClassList("on", on); Lab.Set("lab.parts", on ? "1" : "0");
      if (on && focus) { shelfSearch.Focus(); shelfSearch.SelectAll(); }
      if (!on) ui.view.Focus();
    }

    void FilterShelf() {
      string q = shelfSearch.value.Trim().ToLowerInvariant();
      foreach (var g in shelfItems.GroupBy(x => x.head)) {
        bool any = false;
        foreach (var x in g) {
          bool hit = q.Length == 0 || $"{x.item["title"].S()} {x.item["sub"].S()} {x.item["type"].S()} {x.catLabel}".ToLowerInvariant().Contains(q);
          Ui.Show(x.el, hit); any |= hit;
        }
        Ui.Show(g.Key, any); Ui.Show(g.First().grid, any);
      }
    }

    /// Click = add in the middle of the view; drag off the shelf = add where it is dropped.
    void WirePart(VisualElement el, JObject it, VisualElement thumb) {
      bool down = false, dragging = false; Vector2 start = default;
      el.RegisterCallback<PointerDownEvent>(ev => { if (ev.button != 0) return; down = true; dragging = false; start = ev.position; el.CapturePointer(ev.pointerId); ev.StopPropagation(); });
      el.RegisterCallback<PointerMoveEvent>(ev => {
        if (!down) return;
        if (!dragging && Vector2.Distance(ev.position, start) < 6) return;
        if (!dragging) { dragging = true; ghost.style.backgroundImage = thumb.style.backgroundImage; Ui.Show(ghost, true); }
        ghost.style.left = ev.position.x - 42; ghost.style.top = ev.position.y - 42;
      });
      el.RegisterCallback<PointerUpEvent>(ev => {
        if (!down) return;
        down = false; el.ReleasePointer(ev.pointerId); Ui.Show(ghost, false);
        if (!dragging) { PickPart(it, null); return; }
        var px = new Vector2(ev.position.x, ev.position.y) * ui.Scale;
        if (!ui.OverUi(px)) PickPart(it, px);
      });
    }

    /// A free spot on the desk near (x, z): steps aside until nothing else is there.
    Vector2 FreeSpot(float x, float z, float r = 0.07f) {
      bool Taken(float px, float pz) => bench.entities.Values.Any(e => e.group && Mathf.Sqrt(Mathf.Pow(e.group.localPosition.x - px, 2) + Mathf.Pow(e.group.localPosition.z - pz, 2)) < r + e.radius * 0.8f);
      for (int i = 0; i < 40; i++) {
        float a = i * 2.4f, d = 0.05f * Mathf.Sqrt(i);
        var p = Lab.ClampToDesk(x + Mathf.Cos(a) * d * 2, z + Mathf.Sin(a) * d * 2, 0.07f);
        if (!Taken(p.x, p.y)) return p;
      }
      return Lab.ClampToDesk(x, z, 0.07f);
    }

    void PickPart(JObject item, Vector2? at) {
      // Dropped on the bench: there. Clicked: the middle of the view.
      var px = at ?? new Vector2(Screen.width / 2f + (shelfOn ? 120 * ui.Scale : 0), Screen.height * 0.55f);
      Vector3 p = bench.DeskPoint(px, out var dp) ? dp : bench.rig.target;
      var c = Lab.ClampToDesk(p.x, p.z, 0.07f);
      if (at == null) c = FreeSpot(c.x, c.y);
      if (item["kit"].Has()) { AddKit(item["kit"].S(), c.x, c.y); return; }
      net.Send("add", Lab.Obj("type", item["type"].S(), "pos", new JArray(c.x, 0f, c.y), "props", item["props"] as JObject)).Then(o => {
        string id = o["id"].S();
        ui.root.schedule.Execute(() => { if (bench.entities.TryGetValue(id, out var e)) bench.Select(e); }).StartingIn(150);
      }, Fail);
    }

    Task<JToken> AddAt(string type, float x, float z, JObject props = null, float rotY = 0) {
      var c = Lab.ClampToDesk(x, z, 0.05f);
      return net.Send("add", Lab.Obj("type", type, "pos", new JArray(c.x, 0f, c.y), "props", props, "rotY", rotY));
    }
    Task<JToken> PlugIn(string plug, string obj, string port) => net.Send("connect", Lab.Obj("plug", plug, "obj", obj, "port", port));

    /// A mains socket that is free: on an existing strip, or on a new one.
    async Task<(string strip, string outlet)> FreeOutlet(float x, float z) {
      foreach (var e in bench.All) {
        if (e.Role != "power-strip") continue;
        var port = e.ports.Find(p => bench.Occupant(e.id, p.id) == null && !reserved.Contains(e.id + ":" + p.id));
        if (port != null) { reserved.Add(e.id + ":" + port.id); return (e.id, port.id); }
      }
      var s = await AddAt("power_strip", x, Mathf.Min(z, -0.45f));
      reserved.Add(s["id"].S() + ":o1");
      return (s["id"].S(), "o1");
    }
    static readonly Regex UsbPort = new Regex(@"^usb\d");

    /// Sets: several parts at once, already plugged together.
    async void AddKit(string kit, float x, float z) {
      try {
        reserved.Clear();
        if (kit.StartsWith("set:") || kit == "printer") {
          var r = await net.Send("kit", Lab.Obj("kit", kit.Replace("set:", ""), "near", new JArray(x, z)));
          ui.Toast(kit == "printer" ? "프린터를 PC 옆에 놓고 연결했습니다. 더블클릭하면 가이드를 인쇄합니다" : $"\"{r["title"].S()}\" 세트를 놓았습니다. 보드가 켜지면 실험이 저절로 시작됩니다");
          return;
        }
        if (kit == "jetson" || kit == "rdk") {
          string type = kit == "jetson" ? "jetson-nano" : "rdk-x5";
          var board = await AddAt(type, x, z);
          var sd = await AddAt("microsd", x - 0.12f, z + 0.05f, Lab.Obj("image", type));
          var ad = await AddAt(kit == "jetson" ? "power_barrel" : "power_usbc", x - 0.05f, z - 0.2f);
          await PlugIn(sd["id"].S() + ":self", board["id"].S(), "microsd");
          await PlugIn(ad["id"].S() + ":dc", board["id"].S(), kit == "jetson" ? "dc" : "power");
          var so = await FreeOutlet(x - 0.25f, z - 0.3f);
          await PlugIn(ad["id"].S() + ":ac", so.strip, so.outlet);
          ui.Toast("보드 세트를 놓았습니다. 멀티탭 스위치가 켜져 있으면 바로 부팅합니다");
          return;
        }
        if (kit == "arm") {
          // The arm goes to the nearest desk edge (the server decides where its clamp fits); blocks and the drop zone in front of it.
          var board = bench.selected?.board != null ? bench.selected : null;
          var arm = await net.Send("add", Lab.Obj("type", "piper_arm", "pos", new JArray(x, 0f, z), "props", new JObject()));
          float ar = arm["rotY"].F(), c = Mathf.Cos(ar), s = Mathf.Sin(ar); var ap = arm["pos"].V3();
          Vector2 Front(float fwd, float left) => new Vector2(ap.x + left * c + fwd * s, ap.z - left * s + fwd * c);
          foreach (var (t, f, l, props) in new[] { ("block", 0.27f, 0.09f, Lab.Obj("color", "red")), ("block", 0.22f, 0.0f, Lab.Obj("color", "blue")), ("drop_zone", 0.28f, -0.12f, new JObject()) }) {
            var fp = Front(f, l); await net.Send("add", Lab.Obj("type", t, "pos", new JArray(fp.x, 0f, fp.y), "props", props));
          }
          var so = await FreeOutlet(ap.x, ap.z);
          await PlugIn(arm["id"].S() + ":ac", so.strip, so.outlet);
          var usb = board?.ports.Find(p => UsbPort.IsMatch(p.id) && bench.Occupant(board.id, p.id) == null);
          if (usb != null) await PlugIn(arm["id"].S() + ":can", board.id, usb.id);
          // The camera stands beside the work area, its boom reaching over it (lens above a point 0.3 m in front of the arm).
          var cp = Front(0.3f, 0.3f);
          var cam = await net.Send("add", Lab.Obj("type", "cam_stand", "pos", new JArray(cp.x, 0f, cp.y), "props", new JObject(), "rotY", ar - Mathf.PI / 2));
          var usb2 = board?.ports.Find(p => UsbPort.IsMatch(p.id) && p.id != usb?.id && bench.Occupant(board.id, p.id) == null);
          if (usb2 != null) await PlugIn(cam["id"].S() + ":usb", board.id, usb2.id);
          ui.Toast(usb != null ? "로봇팔을 보드에 연결했습니다. 팔을 선택해 \"프로그램 설치\"를 누르세요" : "로봇팔을 놓았습니다. CAN-USB 케이블을 보드의 USB에 꽂으세요 (보드를 선택하고 추가하면 자동 연결)");
          return;
        }
        // Screen, keyboard and mouse: wired to the selected board or PC when there is one.
        string hostId = null; bool hostPc = false; JObject hostBoard = null; List<string> hostUsb = null;
        var selE = kit == "desk" ? bench.selected : null;
        if (selE != null && (selE.board != null || selE.Role == "pc")) { hostId = selE.id; hostPc = selE.Role == "pc"; hostBoard = selE.board; hostUsb = selE.ports.Where(p => UsbPort.IsMatch(p.id) && bench.Occupant(selE.id, p.id) == null).Select(p => p.id).ToList(); }
        if (kit == "pc") {
          var pc = await AddAt("pc_tower", x + 0.45f, z - 0.15f);
          var so = await FreeOutlet(x + 0.3f, z - 0.4f);
          await PlugIn(pc["id"].S() + ":ac", so.strip, so.outlet);
          hostId = pc["id"].S(); hostPc = true; hostUsb = new List<string> { "usb3", "usb4", "usb1", "usb2" };
        }
        var mon = await AddAt("monitor", x, z - 0.25f); var kb = await AddAt("keyboard", x, z + 0.12f); var ms = await AddAt("mouse", x + 0.32f, z + 0.12f);
        if (hostId != null) {
          string video = hostPc ? "hdmi" : (hostBoard["displayPorts"] as JArray ?? new JArray()).Select(p => p.S()).FirstOrDefault(p => bench.Occupant(hostId, p) == null);
          if (video == "hdmi") await PlugIn(mon["id"].S() + ":hdmi", hostId, "hdmi");
          if (hostUsb.Count > 0) await PlugIn(kb["id"].S() + ":usb", hostId, hostUsb[0]);
          if (hostUsb.Count > 1) await PlugIn(ms["id"].S() + ":usb", hostId, hostUsb[1]);
          ui.Toast(kit == "pc" ? "PC 세트를 놓았습니다. 모니터를 더블클릭하면 PC 화면이 열립니다" : "모니터·키보드·마우스를 연결했습니다");
        } else ui.Toast("모니터·키보드·마우스를 놓았습니다. 보드를 먼저 선택하고 추가하면 자동으로 연결됩니다");
      } catch (Exception e) { Fail(e); }
    }
  }
}
