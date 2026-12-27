// Scripted checks, run from the command line:  BoardLab.exe -test <file>
// Each line of the file is one step; pointer steps go through the same handlers the mouse uses.
// Results are written to the player log with the prefix TEST.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using Newtonsoft.Json.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace BoardLab {
  public sealed partial class Main {
    readonly Dictionary<string, string> testVars = new Dictionary<string, string>();
    static float Num(string s) => float.Parse(s, CultureInfo.InvariantCulture);
    void RunTest(string file) { StartCoroutine(TestSteps(File.ReadAllLines(file))); }
    static void T(string s) => Debug.Log("TEST " + s);

    Vector2 ScreenOf(Vector3 lab) => bench.rig.Project(lab, out _);
    Vector2 ScreenOfEntity(string id) { var e = bench.entities[id]; var b = bench.BoxOf(e.group); return ScreenOf(new Vector3(e.group.localPosition.x, b.center.y, e.group.localPosition.z)); }
    Ptr Pt(Vector2 p, int button = 0, int buttons = 0, bool shift = false, bool ctrl = false) => new Ptr { pos = p, button = button, buttons = buttons, shift = shift, ctrl = ctrl };

    IEnumerator Drag(Vector2 a, Vector2 b, int button = 0, int steps = 12, bool ctrl = false) {
      demoCurAt = a;
      ui.OnDown(Pt(a, button, 1, false, ctrl)); yield return null;
      for (int i = 1; i <= steps; i++) { float k = (float)i / steps; if (steps > 30) k = k * k * (3 - 2 * k); demoCurAt = Vector2.Lerp(a, b, k); ui.OnMove(Pt(demoCurAt, button, 1, false, ctrl)); yield return null; }
      ui.OnUp(Pt(b, button, 0, false, ctrl)); yield return null;
    }
    IEnumerator Click(Vector2 a, int button = 0, bool twice = false) {
      if (demoCursorOn) { yield return CursorTo(a, 0.6f); yield return CursorTap(); }
      ui.OnDown(Pt(a, button, 1)); yield return null; ui.OnUp(Pt(a, button, 0)); yield return null;
      if (twice) { ui.OnDown(Pt(a, button, 1)); yield return null; ui.OnUp(Pt(a, button, 0)); ui.OnDouble(Pt(a, button, 0)); yield return null; }
    }

    IEnumerator TestSteps(string[] lines) {
      while (bench == null || !bench.ready) yield return null;
      yield return new WaitForSeconds(2);
      foreach (var raw in lines) {
        string line = raw.Trim(); if (line.Length == 0 || line.StartsWith("#")) continue;
        foreach (var kv in testVars) line = line.Replace("$" + kv.Key, kv.Value);
        var a = line.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries); string cmd = a[0];
        IEnumerator sub = null;
        try {
          switch (cmd) {
            case "wait": sub = Wait(Num(a[1])); break;
            case "view": ShotView(a[1]); break;
            case "shot": ScreenCapture.CaptureScreenshot(a[1]); sub = Wait(0.6f); break;
            case "hover": ui.OnMove(Pt(ScreenOfEntity(a[1]))); break;
            case "hoverpt": ui.OnMove(Pt(new Vector2(Num(a[1]), Num(a[2])))); break;
            case "click": sub = Click(new Vector2(Num(a[1]), Num(a[2]))); break;
            case "clickid": sub = Click(ScreenOfEntity(a[1])); break;
            case "dblid": sub = Click(ScreenOfEntity(a[1]), 0, true); break;
            case "rclickid": sub = Click(ScreenOfEntity(a[1]), 2); break;
            case "dragid": sub = Drag(ScreenOfEntity(a[1]), ScreenOf(new Vector3(Num(a[2]), 0, Num(a[3])))); break;        // dragid <id> <x> <z>
            case "dragpx": sub = Drag(new Vector2(Num(a[1]), Num(a[2])), new Vector2(Num(a[3]), Num(a[4])), a.Length > 5 ? int.Parse(a[5]) : 0); break;
            case "picks": {                                                                                                  // what a press on every plugged-in connector, and on the middle of every cable, takes hold of
              int plugN = 0, plugOk = 0, plugLine = 0, midN = 0, midLine = 0;
              foreach (var q in bench.plugs.Values) {
                if (q.mesh && q.mesh != q.owner.group && bench.conns.ContainsKey(q.key)) {
                  var h = bench.Pick(ScreenOf(Lab.Mat(q.mesh).MultiplyPoint3x4(new Vector3(0, 0, 0.008f)))); plugN++;
                  if (h?.plug != null) plugOk++; else if (h?.line != null) plugLine++;
                }
                if (q.cableGo && q.curve != null) { midN++; if (bench.Pick(ScreenOf(q.curve.GetPointAt(0.5f)))?.line != null) midLine++; }
              }
              T($"picks plugs {plugN} plug {plugOk} line {plugLine} | middles {midN} line {midLine}"); break;
            }
            case "boxsel": sub = Drag(new Vector2(Num(a[1]), Num(a[2])), new Vector2(Num(a[3]), Num(a[4])), 0, 8, true); break;
            case "plugdrag": {                                                                                               // plugdrag <plugKey> <obj> <port>
              var p = bench.plugs[a[1]]; var host = bench.entities[a[2]]; var port = host.ports.Find(x => x.id == a[3]);
              var from = p.body ? ScreenOfEntity(p.owner.id) : ScreenOf(Lab.Pos(p.mesh) + new Vector3(0, 0.002f, 0)); var to = ScreenOf(bench.PortPose(host, port, p.key).pos);
              sub = Drag(from, to, 0, 16); break;
            }
            case "plugpull": { var p = bench.plugs[a[1]]; var from = ScreenOf(Lab.Pos(p.mesh)); sub = Drag(from, ScreenOf(new Vector3(Num(a[2]), 0, Num(a[3]))), 0, 16); break; }
            case "cabledrag": { var p = bench.plugs[a[1]]; var mid = p.curve.GetPointAt(0.5f); sub = Drag(ScreenOf(mid), ScreenOf(new Vector3(Num(a[2]), 0, Num(a[3]))), 0, 14); break; }
            case "wheel": ui.OnWheel(Pt(new Vector2(Num(a[1]), Num(a[2]))), Num(a[3])); break;
            case "add": {                                                                                                    // add <var> <type> <x> <z> [json props]
              var props = a.Length > 5 ? JObject.Parse(string.Join(" ", a.Skip(5))) : new JObject(); string v = a[1]; bool done = false;
              net.Send("add", Lab.Obj("type", a[2], "pos", new JArray(Num(a[3]), 0f, Num(a[4])), "props", props)).Then(o => { testVars[v] = o["id"].S(); T($"added {v} = {o["id"].S()}"); done = true; }, e => { T("add failed " + e.Message); done = true; });
              sub = Until(() => done); break;
            }
            case "remove": { bool done = false; net.Send("remove", Lab.Obj("id", a[1])).Then(_ => { T("removed " + a[1]); done = true; }, e => { T("remove failed " + e.Message); done = true; }); sub = Until(() => done); break; }
            case "send": { bool done = false; net.Send(a[1], JObject.Parse(string.Join(" ", a.Skip(2)))).Then(r => { T($"send {a[1]} -> {r?.ToString(Newtonsoft.Json.Formatting.None)}"); done = true; }, e => { T($"send {a[1]} failed {e.Message}"); done = true; }); sub = Until(() => done); break; }
            case "select": bench.Select(bench.entities[a[1]]); break;
            case "deselect": bench.Select(null); break;
            case "act": Act(a[1], bench.entities[a[2]]); break;                                                              // act <what> <id>: as if the card's button was pressed
            case "press": {                                                                                                  // press <label>: click the button that says this
              string want = string.Join(" ", a.Skip(1)); var b = ui.root.Query<Button>().ToList().LastOrDefault(x => Seen(x) && (x.text == want || x.Query<Label>().ToList().Any(l => l.text.Replace("<b>", "").Replace("</b>", "") == want)));
              if (b == null) { T("press: no button " + want); break; }
              using (var ev = NavigationSubmitEvent.GetPooled()) { ev.target = b; b.SendEvent(ev); }
              T("pressed " + want); break;
            }
            case "folds": foreach (var f in new[] { "conn", "more", "how", "prep" }) if (a[1] == "on") openFolds.Add(f); else openFolds.Remove(f); break;
            case "scroll": cardScroll.scrollOffset = new Vector2(0, Num(a[1])); break;
            case "cards": sub = CheckCards(); break;
            case "ui": T($"ui dialog {ui.DialogOpen} control {control != null} drawer {drawerOn} menu {ui.MenuOpen} card {Seen(card)} scroll {cardScroll.scrollOffset.y:F0} | " + string.Join(" ", new[] { ("card", card), ("dock", ui.dock), ("drawer", drawer), ("chat", chat) }.Where(x => Seen(x.Item2)).Select(x => $"{x.Item1} {x.Item2.worldBound.x:F0},{x.Item2.worldBound.y:F0} {x.Item2.worldBound.width:F0}x{x.Item2.worldBound.height:F0}")) + $" of {ui.root.worldBound.width:F0}x{ui.root.worldBound.height:F0}"); break;
            case "tidy": SetTidy(a[1] == "on", false); break;
            case "shelf": SetShelf(a[1] == "on"); break;
            case "console": OpenConsole(a[1]); break;
            case "drawer": SetDrawer(a[1] != "off", a[1] == "off" ? null : a[1]); break;
            case "control": EnterControl(bench.entities[a[1]]); break;
            case "uncontrol": ExitControl(); break;
            case "openpc": OpenPC(bench.entities[a[1]]); break;
            case "bench": OpenBench(a.Length > 1 ? a[1] : null); break;
            case "popout": { var m = bench.entities[a[1]]; OpenScreen(displays.SourceOf(m), SpanOf(m)); break; }
            case "help": ShowHelp(); break;
            case "layouts": ToggleLayouts(); break;
            case "menu": OpenMenu(bench.Pick(ScreenOfEntity(a[1])), ScreenOfEntity(a[1]).x, ScreenOfEntity(a[1]).y); break;
            case "focus": bench.Focus(bench.entities[a[1]]); break;
            case "chatmin": SetChatMin(a[1] == "on"); break;
            case "pick": { var p = new Vector2(Num(a[1]), Num(a[2])); var h = bench.Pick(p); T($"pick {p} -> entity {h?.entity?.id} plug {h?.plug?.key} line {h?.line?.key} rotate {h?.rotate} part {h?.part?["id"].S()} uv {(h != null && h.hasUv ? h.uv.ToString("F3") : "-")}"); break; }
            case "pickid": { var p = ScreenOfEntity(a[1]); var h = bench.Pick(p); T($"pickid {a[1]} @{p} -> entity {h?.entity?.id} plug {h?.plug?.key} line {h?.line?.key} part {h?.part?["id"].S()}"); break; }
            case "state": {
              foreach (var id in a.Skip(1)) {
                if (bench.entities.TryGetValue(id, out var e)) T($"state {id} type {e.type} pos {e.Pos.x:F3},{e.Pos.z:F3} rot {e.RotY * 180 / Mathf.PI:F1} group {(e.group ? e.group.localPosition.ToString("F3") : "-")} plugs [{string.Join(" ", e.plugs.Select(p => p.key + (bench.conns.TryGetValue(p.key, out var c) ? "->" + c.obj + ":" + c.port : "")))}]{(e.bodyPlug != null && bench.conns.TryGetValue(e.bodyPlug.key, out var bc) ? " body->" + bc.obj + ":" + bc.port : "")} via {e.Props["via"]?.ToString(Newtonsoft.Json.Formatting.None)}");
                else T($"state {id} MISSING");
              }
              T($"sel {bench.selected?.id} n {bench.sel.Count} card {(card.style.display != DisplayStyle.None ? cardTitle.text : "hidden")} drag {(bench.drag != null)} markers {bench.markers.Count} entities {bench.entities.Count} fps {fpsLast:F0}");
              break;
            }
            case "log": T(string.Join(" ", a.Skip(1))); break;
            case "quit": Application.Quit(); yield break;
            default: if (!DemoStep(cmd, a, line, out sub)) T("unknown step " + line); break;
          }
        } catch (Exception err) { T($"step '{line}' threw {err.GetType().Name}: {err.Message}"); }
        if (sub != null) yield return sub;
        yield return null;
      }
      T("done");
      Application.Quit();
    }
    static bool Seen(VisualElement e) { for (; e != null; e = e.parent) if (e.resolvedStyle.display == DisplayStyle.None) return false; return true; }
    /// Open the card of everything on the bench and look for broken text and parts that stick out.
    IEnumerator CheckCards() {
      int n = 0, bad = 0;
      foreach (var e in bench.entities.Values.ToList()) {
        cardHover = false; bench.Select(e); yield return null; yield return null; n++;
        string why = !Seen(card) ? "no card" : null; float right = cardScroll.contentViewport.worldBound.xMax + 0.6f;
        foreach (var l in card.Query<TextElement>().ToList()) {
          if (!Seen(l)) continue;
          if (l.text.Contains("NaN") || l.text.Contains("Newtonsoft") || l.text.Contains("System.")) why = "text " + l.text;
          if (cardBody.Contains(l) && l.worldBound.xMax > right) why = $"sticks out {l.worldBound.xMax - right:F0}: {l.text}";
        }
        if (why != null) { bad++; T($"card {e.id}: {why}"); }
      }
      T($"cards {n} bad {bad}");
    }
    static IEnumerator Wait(float s) { yield return new WaitForSeconds(s); }
    static IEnumerator Until(Func<bool> f) { float t = Time.realtimeSinceStartup; while (!f() && Time.realtimeSinceStartup - t < 15) yield return null; }
  }
}
