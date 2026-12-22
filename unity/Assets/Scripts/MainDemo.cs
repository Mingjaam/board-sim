// Demo recording: extra steps for the scripted runner (see MainTest.cs) that fly the camera along smooth
// paths, show captions and title cards, move a pointer mark, and record what is on the screen to a video file
// (frames are read back from the graphics card in real time and piped to ffmpeg, which must be on the PATH).
//   BoardLab.exe -test demo.txt
using System;
using System.Collections;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading;
using Newtonsoft.Json.Linq;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.UIElements;

namespace BoardLab {
  public sealed partial class Main {
    // ---------------------------------------------------------------- recorder
    System.Diagnostics.Process recProc; Stream recIn; RenderTexture recRt; Thread recThread;
    BlockingCollection<(byte[] data, int times)> recQueue;
    bool recOn, recLoop; float recSpeed = 1, recAcc; int recFrames, recDropped;

    void RecOpen(string file) {
      int w = Screen.width & ~1, h = Screen.height & ~1;
      recRt = new RenderTexture(Screen.width, Screen.height, 0, RenderTextureFormat.ARGB32);
      var si = new System.Diagnostics.ProcessStartInfo("ffmpeg", $"-y -loglevel error -f rawvideo -pix_fmt rgba -s {Screen.width}x{Screen.height} -r 30 -i - -vf \"crop={w}:{h}:0:0\" -c:v libx264 -preset veryfast -crf 15 -pix_fmt yuv420p \"{file}\"") { UseShellExecute = false, RedirectStandardInput = true, CreateNoWindow = true };
      recProc = System.Diagnostics.Process.Start(si); recIn = recProc.StandardInput.BaseStream;
      var q = recQueue = new BlockingCollection<(byte[], int)>(90); recFrames = recDropped = 0;
      recThread = new Thread(() => {
        try { foreach (var (data, times) in q.GetConsumingEnumerable()) for (int i = 0; i < times; i++) recIn.Write(data, 0, data.Length); } catch (Exception e) { Debug.Log("REC writer stopped: " + e.Message); }
        try { recIn.Flush(); recIn.Close(); } catch { }
      }) { IsBackground = true };
      recThread.Start();
      if (!recLoop) { recLoop = true; StartCoroutine(RecFrames()); }
      T("rec open " + file + $" {Screen.width}x{Screen.height}");
    }
    IEnumerator RecFrames() {
      var eof = new WaitForEndOfFrame();
      while (recLoop) {
        yield return eof;
        if (!recOn || recRt == null) continue;
        recAcc += Time.unscaledDeltaTime * 30f / recSpeed;
        int n = Mathf.Min(4, (int)recAcc); recAcc -= (int)recAcc;
        if (n <= 0) continue;
        ScreenCapture.CaptureScreenshotIntoRenderTexture(recRt);
        int times = n; var q = recQueue;
        AsyncGPUReadback.Request(recRt, 0, TextureFormat.RGBA32, req => {
          if (req.hasError || q.IsAddingCompleted) return;
          if (q.TryAdd((req.GetData<byte>().ToArray(), times))) recFrames += times; else recDropped += times;
        });
      }
    }
    IEnumerator RecClose() {
      recOn = false;
      yield return new WaitForSeconds(0.5f);
      AsyncGPUReadback.WaitAllRequests();
      recQueue.CompleteAdding();
      float t0 = Time.realtimeSinceStartup;
      while (recThread != null && recThread.IsAlive && Time.realtimeSinceStartup - t0 < 60) yield return null;
      if (recProc != null) { float t1 = Time.realtimeSinceStartup; while (!recProc.HasExited && Time.realtimeSinceStartup - t1 < 60) yield return null; }
      T($"rec closed frames {recFrames} ({recFrames / 30f:F1} s) dropped {recDropped}");
    }

    // ---------------------------------------------------------------- overlays
    VisualElement demoCap, demoCard, demoCur; Label capTag, capTitle, capSub; bool demoCursorOn; Vector2 demoCurAt = new Vector2(800, 450);
    readonly Dictionary<VisualElement, float> fades = new Dictionary<VisualElement, float>();
    void DemoUi() {
      if (demoCap != null) return;
      demoCap = new VisualElement { pickingMode = PickingMode.Ignore };
      var s = demoCap.style; s.position = Position.Absolute; s.left = 44; s.bottom = 92; s.maxWidth = 920; s.paddingLeft = 22; s.paddingRight = 24; s.paddingTop = 14; s.paddingBottom = 16;
      s.backgroundColor = new Color(0.04f, 0.05f, 0.07f, 0.8f); Round(demoCap, 14); Border(demoCap, new Color(1, 1, 1, 0.12f)); s.opacity = 0;
      capTag = Ui.Lbl(""); capTag.style.fontSize = 14; capTag.style.unityFontStyleAndWeight = FontStyle.Bold; capTag.style.color = Color.white; capTag.style.backgroundColor = Lab.Hex(0x2f7fd6); capTag.style.alignSelf = Align.FlexStart; capTag.style.paddingLeft = 10; capTag.style.paddingRight = 10; capTag.style.paddingTop = 1; capTag.style.paddingBottom = 2; capTag.style.marginBottom = 8; Round(capTag, 11);
      capTitle = Ui.Lbl(""); capTitle.style.fontSize = 30; capTitle.style.unityFontStyleAndWeight = FontStyle.Bold; capTitle.style.color = Color.white;
      capSub = Ui.Lbl(""); capSub.style.fontSize = 18; capSub.style.color = Lab.Hex(0xb9c6d6); capSub.style.marginTop = 6; capSub.style.whiteSpace = WhiteSpace.Normal;
      demoCap.Add(capTag); demoCap.Add(capTitle); demoCap.Add(capSub);
      demoCard = new VisualElement { pickingMode = PickingMode.Ignore };
      s = demoCard.style; s.position = Position.Absolute; s.left = 0; s.top = 0; s.right = 0; s.bottom = 0; s.alignItems = Align.Center; s.justifyContent = Justify.Center; s.opacity = 0;
      demoCur = new VisualElement { pickingMode = PickingMode.Ignore };
      s = demoCur.style; s.position = Position.Absolute; s.width = 22; s.height = 22; s.backgroundColor = new Color(1, 1, 1, 0.92f); Round(demoCur, 11); Border(demoCur, new Color(0.1f, 0.5f, 0.9f, 1), 3); s.opacity = 0;
      ui.top.Add(demoCard); ui.top.Add(demoCap); ui.top.Add(demoCur);
      StartCoroutine(DemoFades());
    }
    static void Round(VisualElement e, float r) { e.style.borderTopLeftRadius = r; e.style.borderTopRightRadius = r; e.style.borderBottomLeftRadius = r; e.style.borderBottomRightRadius = r; }
    static void Border(VisualElement e, Color c, float w = 1) { e.style.borderLeftWidth = w; e.style.borderRightWidth = w; e.style.borderTopWidth = w; e.style.borderBottomWidth = w; e.style.borderLeftColor = c; e.style.borderRightColor = c; e.style.borderTopColor = c; e.style.borderBottomColor = c; }
    IEnumerator DemoFades() {
      while (true) {
        foreach (var kv in fades.ToArray()) {
          float cur = kv.Key.resolvedStyle.opacity, next = Mathf.MoveTowards(cur, kv.Value, Time.unscaledDeltaTime * 2.2f);
          kv.Key.style.opacity = next; if (Mathf.Approximately(next, kv.Value)) fades.Remove(kv.Key);
        }
        if (demoCur != null) { demoCur.style.left = demoCurAt.x / ui.Scale - 11; demoCur.style.top = demoCurAt.y / ui.Scale - 11; }
        yield return null;
      }
    }
    IEnumerator Caption(string tag, string title, string sub) {
      DemoUi();
      if (demoCap.resolvedStyle.opacity > 0.05f) { fades[demoCap] = 0; yield return new WaitForSeconds(0.45f); }
      if (string.IsNullOrEmpty(title)) yield break;
      capTag.text = tag ?? ""; Ui.Show(capTag, !string.IsNullOrEmpty(tag)); capTitle.text = title; capSub.text = sub ?? ""; Ui.Show(capSub, !string.IsNullOrEmpty(sub));
      fades[demoCap] = 1;
    }
    /// A card over the whole picture: "clear|…" keeps the lab visible behind it, an image path shows that picture.
    void Card(string[] f) {
      DemoUi();
      demoCard.Clear();
      if (f.Length == 0 || f[0] == "off") { fades[demoCard] = 0; return; }
      bool clear = f[0] == "clear"; if (clear) f = f.Skip(1).ToArray();
      demoCard.style.backgroundColor = new Color(0.03f, 0.04f, 0.06f, clear ? 0.5f : 0.93f);
      foreach (var raw in f) {
        string t = raw.Trim();
        if (t.EndsWith(".png", StringComparison.OrdinalIgnoreCase) || t.EndsWith(".jpg", StringComparison.OrdinalIgnoreCase)) {
          var tex = new Texture2D(2, 2, TextureFormat.RGBA32, false, false); tex.LoadImage(File.ReadAllBytes(t));
          var img = new VisualElement(); float w = 1120, h = w * tex.height / tex.width; if (h > 600) { h = 600; w = h * tex.width / tex.height; }
          img.style.width = w; img.style.height = h; img.style.backgroundImage = new StyleBackground(tex); img.style.marginBottom = 20; Round(img, 12); Border(img, new Color(1, 1, 1, 0.18f));
          demoCard.Add(img); continue;
        }
        int size = t.StartsWith("# ") ? 66 : t.StartsWith("## ") ? 28 : 21;
        var l = Ui.Lbl(t.TrimStart('#', ' ')); l.style.fontSize = size; l.style.color = size > 60 ? Color.white : size > 25 ? Lab.Hex(0xc8d4e2) : Lab.Hex(0x93a4b8);
        if (size > 60) l.style.unityFontStyleAndWeight = FontStyle.Bold;
        l.style.marginTop = size > 60 ? 0 : size > 25 ? 16 : 8; l.style.unityTextAlign = TextAnchor.MiddleCenter; l.style.whiteSpace = WhiteSpace.Normal; l.style.maxWidth = 1250;
        demoCard.Add(l);
      }
      fades[demoCard] = 1;
    }
    IEnumerator CursorTo(Vector2 px, float sec) {
      DemoUi();
      var from = demoCurAt; float t = 0;
      while (t < sec) { t += Time.unscaledDeltaTime; float k = Mathf.Clamp01(t / sec), e = k * k * (3 - 2 * k); demoCurAt = Vector2.Lerp(from, px, e); yield return null; }
      demoCurAt = px;
    }
    IEnumerator CursorTap() {
      if (!demoCursorOn) yield break;
      demoCur.style.scale = new Scale(new Vector3(1.6f, 1.6f, 1)); yield return new WaitForSeconds(0.16f); demoCur.style.scale = new Scale(Vector3.one); yield return new WaitForSeconds(0.1f);
    }
    /// Screen pixel (top-left origin) of the first visible label or button whose text contains `text`.
    bool FindText(string text, out Vector2 px) {
      px = default;
      foreach (var el in ui.root.Query<TextElement>().ToList()) {
        if (el.text == null || !el.text.Contains(text) || el.resolvedStyle.display == DisplayStyle.None || el.worldBound.width < 2 || demoCap.Contains(el) || demoCard.Contains(el)) continue;
        bool shown = true; for (var p = el.parent; p != null; p = p.parent) if (p.resolvedStyle.display == DisplayStyle.None) { shown = false; break; }
        if (!shown) continue;
        px = el.worldBound.center * ui.Scale; return true;
      }
      return false;
    }

    // ---------------------------------------------------------------- camera
    bool camBusy;
    IEnumerator CamPath(float sec, List<(Vector3 p, Vector3 t)> keys) {
      camBusy = true;
      var K = new List<(Vector3 p, Vector3 t)> { (bench.rig.position, bench.rig.target) }; K.AddRange(keys);
      int n = K.Count - 1; float t0 = Time.realtimeSinceStartup;
      Vector3 CR(Vector3 a, Vector3 b, Vector3 c, Vector3 d, float u) => 0.5f * ((2 * b) + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);
      (Vector3, Vector3) G(int j) => K[Mathf.Clamp(j, 0, n)];
      while (true) {
        float k = Mathf.Clamp01((Time.realtimeSinceStartup - t0) / sec), e = k * k * k * (k * (k * 6 - 15) + 10);
        float s = Mathf.Min(n - 1e-5f, e * n); int i = (int)s; float u = s - i;
        bench.rig.StopFly();
        bench.rig.position = CR(G(i - 1).Item1, G(i).Item1, G(i + 1).Item1, G(i + 2).Item1, u);
        bench.rig.target = CR(G(i - 1).Item2, G(i).Item2, G(i + 1).Item2, G(i + 2).Item2, u);
        if (k >= 1) break;
        yield return null;
      }
      camBusy = false;
    }
    static List<(Vector3, Vector3)> CamKeys(string[] a, int from) {
      var l = new List<(Vector3, Vector3)>();
      for (int i = from; i + 5 < a.Length; i += 6) l.Add((new Vector3(Num(a[i]), Num(a[i + 1]), Num(a[i + 2])), new Vector3(Num(a[i + 3]), Num(a[i + 4]), Num(a[i + 5]))));
      return l;
    }

    // ---------------------------------------------------------------- steps
    HashSet<string> demoSnap = new HashSet<string>(); readonly List<string> demoNew = new List<string>();
    static IEnumerator WaitFor(Func<bool> f, float sec) { float t = Time.realtimeSinceStartup; while (!f() && Time.realtimeSinceStartup - t < sec) yield return null; }
    IEnumerator Seq(params IEnumerator[] parts) { foreach (var p in parts) if (p != null) yield return p; }
    IEnumerator Do(Action a) { a(); yield break; }

    /// Steps used for demo recordings. Returns false when `cmd` is not one of them.
    bool DemoStep(string cmd, string[] a, string line, out IEnumerator sub) {
      sub = null;
      string rest = line.Length > cmd.Length ? line.Substring(cmd.Length).Trim() : "";
      switch (cmd) {
        case "rec":
          if (a[1] == "open") RecOpen(rest.Substring(4).Trim());
          else if (a[1] == "on") { recSpeed = a.Length > 2 ? Num(a[2]) : 1; recAcc = 0; recOn = true; }
          else if (a[1] == "off") recOn = false;
          else if (a[1] == "close") sub = RecClose();
          return true;
        case "cam": sub = CamPath(Num(a[1]), CamKeys(a, 2)); return true;                       // cam <sec> px py pz tx ty tz [more keys]
        case "camgo": StartCoroutine(CamPath(Num(a[1]), CamKeys(a, 2))); return true;             // the same, without waiting for it
        case "camwait": sub = WaitFor(() => !camBusy, 120); return true;
        case "cap": { var f = rest.Split('|'); sub = Caption(f.Length > 2 ? f[0].Trim() : null, f.Length > 2 ? f[1].Trim() : f[0].Trim() == "off" ? null : f[0].Trim(), f.Length > 2 ? f[2].Trim() : f.Length > 1 ? f[1].Trim() : null); return true; }
        case "card": Card(rest.Split('|').Select(x => x.Trim()).Where(x => x.Length > 0).ToArray()); return true;
        case "cursor": DemoUi(); demoCursorOn = a[1] == "on"; fades[demoCur] = demoCursorOn ? 1 : 0; return true;
        case "mouse": sub = CursorTo(new Vector2(Num(a[1]), Num(a[2])), a.Length > 3 ? Num(a[3]) : 0.6f); return true;
        case "point": {                                                                           // point <sec> <text on a button or label>
          string text = string.Join(" ", a.Skip(2));
          if (FindText(text, out var px)) sub = Seq(CursorTo(px, Num(a[1])), CursorTap()); else T("point: no text " + text);
          return true;
        }
        case "pointid": sub = Seq(CursorTo(ScreenOfEntity(a[2]), Num(a[1])), CursorTap()); return true;
        case "slowdrag": sub = Seq(CursorTo(ScreenOfEntity(a[1]), 0.6f), Drag(ScreenOfEntity(a[1]), ScreenOf(new Vector3(Num(a[2]), 0, Num(a[3]))), 0, 50)); return true;
        case "slowplug": {                                                                        // slowplug <plugKey> <obj> <port>
          var p = bench.plugs[a[1]]; var host = bench.entities[a[2]]; var port = host.ports.Find(x => x.id == a[3]);
          var from = p.body ? ScreenOfEntity(p.owner.id) : ScreenOf(Lab.Pos(p.mesh) + new Vector3(0, 0.002f, 0)); var to = ScreenOf(bench.PortPose(host, port, p.key).pos);
          sub = Seq(CursorTo(from, 0.7f), Drag(from, to, 0, 55)); return true;
        }
        case "kit": AddKit(a[1], Num(a[2]), Num(a[3])); return true;
        case "snap": demoSnap = new HashSet<string>(bench.entities.Keys); return true;
        case "diff": {
          foreach (var id in bench.entities.Keys.Where(k => !demoSnap.Contains(k)).ToList()) {
            if (!demoNew.Contains(id)) demoNew.Add(id);
            string key = "new_" + bench.entities[id].type.Replace('-', '_'); if (!testVars.ContainsKey(key)) testVars[key] = id;
          }
          T("new " + string.Join(" ", demoNew) + " vars " + string.Join(" ", testVars.Select(kv => kv.Key + "=" + kv.Value)));
          return true;
        }
        case "cleanup": sub = Cleanup(); return true;
        case "move": { bool done = false; net.Send("move", Lab.Obj("id", a[1], "pos", new JArray(Num(a[2]), 0f, Num(a[3])), "rotY", a.Length > 4 ? Num(a[4]) * Mathf.PI / 180 : 0f)).Then(_ => done = true, e => { T("move failed " + e.Message); done = true; }); sub = WaitFor(() => done, 10); return true; }
        case "prop": { bool done = false; JToken v = a[3] == "true" ? true : a[3] == "false" ? false : float.TryParse(a[3], NumberStyles.Float, CultureInfo.InvariantCulture, out var fv) ? (JToken)fv : string.Join(" ", a.Skip(3)); net.Send("prop", Lab.Obj("id", a[1], "key", a[2], "value", v)).Then(_ => done = true, e => { T("prop failed " + e.Message); done = true; }); sub = WaitFor(() => done, 10); return true; }
        case "press": sub = Press(a[1], a.Length > 2 ? Num(a[2]) : 0.6f); return true;
        case "waitstate": sub = WaitFor(() => bench.StateOf(a[1]) == a[2], Num(a[3])); return true;
        case "waitentity": sub = WaitFor(() => bench.entities.TryGetValue(a[1], out var e) && e.group, 30); return true;
        case "facescreen": bench.FaceScreen(bench.entities[a[1]]); return true;
        case "chat": sub = ChatType(rest); return true;
        case "chatwait": sub = Seq(Wait(2), WaitFor(() => !chatBusy, Num(a[1]))); return true;
        case "gfx": stage.SetGraphics(a[1]); return true;
      }
      return false;
    }
    IEnumerator Cleanup() {
      foreach (var id in bench.entities.Keys.Where(k => demoSnap.Count > 0 && !demoSnap.Contains(k)).Concat(demoNew).Distinct().ToList()) {
        if (!bench.entities.ContainsKey(id)) continue;
        bool done = false; net.Send("remove", Lab.Obj("id", id)).Then(_ => done = true, e => { T("cleanup " + id + " failed " + e.Message); done = true; });
        yield return WaitFor(() => done, 10);
      }
      T("cleanup done, entities " + bench.entities.Count);
    }
    IEnumerator Press(string id, float sec) {
      net.Post("sensorInput", Lab.Obj("id", id, "down", true)); yield return new WaitForSeconds(sec); net.Post("sensorInput", Lab.Obj("id", id, "down", false));
    }
    IEnumerator ChatType(string text) {
      SetChatMin(false);
      yield return new WaitForSeconds(0.8f);
      for (int i = 1; i <= text.Length; i++) { chatInput.value = text.Substring(0, i); yield return new WaitForSeconds(0.045f); }
      yield return new WaitForSeconds(0.5f);
      ChatSubmit();
    }
  }
}
