// Board video output -> 3D monitor screens, and keyboard/mouse -> board (web/js/display.js).
// Each powered board's framebuffer arrives over VNC (Rfb.cs decodes it on a background thread);
// that picture is the texture of whichever monitor's HDMI plug is in that board.
using System;
using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace BoardLab {
  public sealed class Displays : IDisposable {
    sealed class Feed { public RfbClient rfb; public Texture2D tex; public byte[] buf; public int w, h; public double retry, uploaded; public bool has; }
    static readonly HashSet<string> Live = new HashSet<string> { "starting", "booting", "running" };
    readonly Main main; Bench bench => main.bench;
    readonly Dictionary<string, Feed> feeds = new Dictionary<string, Feed>();      // "<board id>" is the first video output, "<board id>#1" the second
    readonly Dictionary<Transform, Material> materials = new Dictionary<Transform, Material>();
    public readonly HashSet<string> pinned = new HashSet<string>();                // outputs also shown in a 2D window
    public readonly Texture2D noSignal, unplugged, pcDesk;
    readonly Plane[] planes = new Plane[6];

    public Displays(Main main) {
      this.main = main;
      noSignal = ModelLib.Picture("misc/nosignal.png"); unplugged = ModelLib.Picture("misc/unplugged.png"); pcDesk = ModelLib.Picture("misc/pcdesk.png");
      main.bench.frameHooks.Add(_ => Update());
    }

    Feed FeedOf(string id) {
      if (feeds.TryGetValue(id, out var f)) return f;
      f = new Feed(); feeds[id] = f; Open(id, f);
      return f;
    }
    void Open(string id, Feed f) {
      f.rfb?.Dispose();
      f.rfb = new RfbClient(new Uri($"ws://{Lab.Host}/vnc/{id.Replace("#1", "?head=1")}"));
      f.rfb.Start();
    }
    void Drop(string id) {
      if (!feeds.TryGetValue(id, out var f)) return;
      feeds.Remove(id);
      try { f.rfb?.Dispose(); } catch { }
      if (f.tex) UnityEngine.Object.Destroy(f.tex);
    }
    public void Dispose() { foreach (var id in feeds.Keys.ToArray()) Drop(id); }

    /// Texture currently showing output `id`, or null while it has no picture. `gap`: least time between uploads (ms).
    Texture2D TextureOf(string id, double gap = 66) {
      var f = FeedOf(id); double now = Lab.Now;
      if (f.rfb.Closed) { if (f.retry == 0) f.retry = now + 1500; else if (now > f.retry) { f.retry = 0; Open(id, f); } return f.has ? f.tex : null; }
      if (!f.rfb.Connected) return f.has ? f.tex : null;
      // Uploading a full screen is expensive: only when its picture changed, and 15 times a second at most.
      if (now - f.uploaded > gap && f.rfb.TryCopy(ref f.buf, out int w, out int h) && w >= 16) {
        if (!f.tex || f.w != w || f.h != h) {
          if (f.tex) UnityEngine.Object.Destroy(f.tex);
          // Mipmaps + anisotropic filtering: without them small or tilted screens shimmer and text breaks up.
          f.tex = new Texture2D(w, h, TextureFormat.BGRA32, true, false) { wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Trilinear, anisoLevel = 8, name = id };
          f.w = w; f.h = h;
        }
        f.tex.SetPixelData(f.buf, 0); f.tex.Apply(true, false);
        f.uploaded = now; f.has = true;
      }
      return f.has ? f.tex : null;
    }

    /// Board whose video output this monitor's cable is plugged into (directly, or through a USB display adapter).
    public Entity SourceOf(Entity monitor) {
      foreach (var p in monitor.plugs) {
        if (!bench.conns.TryGetValue(p.key, out var c) || !bench.entities.TryGetValue(c.obj, out var host)) continue;
        if (host.board != null && (host.board["displayPorts"] as JArray ?? new JArray()).Any(x => x.S() == c.port)) return host;
        if (host.Role != "usb-display") continue;
        for (int depth = 0; host != null && host.board == null && depth < 5; depth++) {          // the adapter's USB lead, perhaps through hubs
          Entity up = null;
          foreach (var q in host.plugs) if (bench.conns.TryGetValue(q.key, out var uc) && bench.entities.TryGetValue(uc.obj, out up)) break;
          host = up;
        }
        if (host?.board != null) return host;
      }
      return null;
    }

    /// Monitors on a board's video outputs, in output order (the server counts the same way): display ports, then adapters.
    public List<Entity> ScreensOf(Entity board) {
      var direct = new List<(int, Entity)>(); var via = new List<Entity>();
      var ports = (board.board["displayPorts"] as JArray ?? new JArray()).Select(x => x.S()).ToList();
      foreach (var e in bench.All) {
        if (e.Role != "display" || SourceOf(e) != board) continue;
        Conn c = default; bool got = false;
        foreach (var q in e.plugs) if (bench.conns.TryGetValue(q.key, out c)) { got = true; break; }
        int n = got && c.obj == board.id ? ports.IndexOf(c.port) : -1;
        if (n >= 0) direct.Add((n, e)); else via.Add(e);
      }
      var list = direct.OrderBy(x => x.Item1).Select(x => x.Item2).ToList(); list.AddRange(via);
      return list;
    }

    /// Which video output of its board a monitor shows (0 or 1), and how many screens that board's desktop spans.
    public (int head, int of) HeadOf(Entity monitor) {
      var board = SourceOf(monitor);
      if (board == null) return (0, 1);
      var list = ScreensOf(board);
      return (Mathf.Min(1, Mathf.Max(0, list.IndexOf(monitor))), Mathf.Min(2, list.Count));
    }

    void Update() {
      var needed = new HashSet<string>();
      var cam = bench.Cam;
      GeometryUtility.CalculateFrustumPlanes(cam, planes);
      foreach (var e in bench.entities.Values) {
        if (e.Role != "display") continue;
        var screen = e.model?.Ref("screen"); if (!screen) continue;
        var src = SourceOf(e);
        Texture2D tex = unplugged;
        var pc = src == null ? main.PcOf(e) : null;            // a workstation PC instead of a board
        if (pc != null) tex = main.PcOn(pc.id) ? pcDesk : noSignal;
        if (src != null) {
          tex = noSignal;
          string fid = src.id + (HeadOf(e).head != 0 ? "#1" : "");
          if (Live.Contains(bench.StateOf(src.id))) {
            needed.Add(fid);
            // In view and close: 15 a second. Far away: 5. Out of view: once a second (a webcam on the bench may still be watching it).
            var centre = screen.position;
            double gap = !GeometryUtility.TestPlanesAABB(planes, new Bounds(centre, Vector3.one * 0.8f)) ? 1000 : Vector3.Distance(centre, cam.transform.position) > 2.4f ? 200 : 66;
            tex = TextureOf(fid, gap) ?? noSignal;
          }
        }
        if (!materials.TryGetValue(screen, out var m) || !m) {
          m = ModelLib.Unlit(); m.SetColor("_BaseColor", Color.white);
          var r = screen.GetComponent<MeshRenderer>(); if (r) r.sharedMaterial = m;
          materials[screen] = m;
        }
        if (m.GetTexture("_BaseMap") != tex) m.SetTexture("_BaseMap", tex);
        bench.SetLed(e, tex == unplugged || tex == noSignal ? 0.4f : 2);
      }
      foreach (var id in pinned) if (Live.Contains(bench.StateOf(id.Replace("#1", "")))) needed.Add(id);
      foreach (var id in feeds.Keys.ToArray()) if (!needed.Contains(id)) Drop(id);
    }

    /// The decoded picture of output `id`, or null while there is none.
    public Texture2D PictureOf(string id) {
      if (!Live.Contains(bench.StateOf(id.Replace("#1", "")))) return null;
      return TextureOf(id, 50);
    }

    // --- keyboard / mouse -> QEMU input events -----------------------------------
    static readonly Dictionary<KeyCode, string> QCode = Build();
    public static readonly KeyCode[] Keys = QCode.Keys.ToArray();
    static Dictionary<KeyCode, string> Build() {
      var d = new Dictionary<KeyCode, string> {
        { KeyCode.Return, "ret" }, { KeyCode.Space, "spc" }, { KeyCode.Backspace, "backspace" }, { KeyCode.Tab, "tab" }, { KeyCode.Escape, "esc" }, { KeyCode.Minus, "minus" }, { KeyCode.Equals, "equal" },
        { KeyCode.LeftBracket, "bracket_left" }, { KeyCode.RightBracket, "bracket_right" }, { KeyCode.Backslash, "backslash" }, { KeyCode.Semicolon, "semicolon" },
        { KeyCode.Quote, "apostrophe" }, { KeyCode.BackQuote, "grave_accent" }, { KeyCode.Comma, "comma" }, { KeyCode.Period, "dot" }, { KeyCode.Slash, "slash" },
        { KeyCode.LeftShift, "shift" }, { KeyCode.RightShift, "shift_r" }, { KeyCode.LeftControl, "ctrl" }, { KeyCode.RightControl, "ctrl_r" }, { KeyCode.LeftAlt, "alt" }, { KeyCode.RightAlt, "alt_r" },
        { KeyCode.LeftWindows, "meta_l" }, { KeyCode.RightWindows, "meta_r" }, { KeyCode.CapsLock, "caps_lock" }, { KeyCode.UpArrow, "up" }, { KeyCode.DownArrow, "down" }, { KeyCode.LeftArrow, "left" },
        { KeyCode.RightArrow, "right" }, { KeyCode.Delete, "delete" }, { KeyCode.Insert, "insert" }, { KeyCode.Home, "home" }, { KeyCode.End, "end" }, { KeyCode.PageUp, "pgup" }, { KeyCode.PageDown, "pgdn" },
        { KeyCode.Print, "print" }, { KeyCode.ScrollLock, "scroll_lock" }, { KeyCode.Pause, "pause" }, { KeyCode.Numlock, "num_lock" }, { KeyCode.Menu, "menu" },
        { KeyCode.KeypadEnter, "kp_enter" }, { KeyCode.KeypadPlus, "kp_add" }, { KeyCode.KeypadMinus, "kp_subtract" }, { KeyCode.KeypadMultiply, "kp_multiply" },
        { KeyCode.KeypadDivide, "kp_divide" }, { KeyCode.KeypadPeriod, "kp_decimal" },
      };
      for (int i = 0; i < 26; i++) d[KeyCode.A + i] = ((char)('a' + i)).ToString();
      for (int i = 0; i < 10; i++) { d[KeyCode.Alpha0 + i] = i.ToString(); d[KeyCode.Keypad0 + i] = "kp_" + i; }
      for (int i = 0; i < 12; i++) d[KeyCode.F1 + i] = "f" + (i + 1);
      return d;
    }
    public static JObject KeyEvent(KeyCode k, bool down) => QCode.TryGetValue(k, out var q) ? KeyEvent(q, down) : null;
    public static JObject KeyEvent(string qcode, bool down) => new JObject { ["type"] = "key", ["data"] = new JObject { ["down"] = down, ["key"] = new JObject { ["type"] = "qcode", ["data"] = qcode } } };

    /// uv: 0..1 across the screen, origin bottom-left. head/of: this is monitor `head` of a desktop spanning `of` monitors side by side.
    public static JArray PointerEvents(Vector2 uv, int head = 0, int of = 1) => new JArray {
      new JObject { ["type"] = "abs", ["data"] = new JObject { ["axis"] = "x", ["value"] = Mathf.RoundToInt((Mathf.Clamp01(uv.x) + head) / Mathf.Max(1, of) * 32767) } },
      new JObject { ["type"] = "abs", ["data"] = new JObject { ["axis"] = "y", ["value"] = Mathf.RoundToInt(Mathf.Clamp01(1 - uv.y) * 32767) } },
    };
    public static JObject ButtonEvent(int button, bool down) => new JObject { ["type"] = "btn", ["data"] = new JObject { ["down"] = down, ["button"] = button == 1 ? "middle" : button == 2 ? "right" : "left" } };
    public static JArray WheelEvents(float dy) {
      string b = dy < 0 ? "wheel-up" : "wheel-down";
      return new JArray { new JObject { ["type"] = "btn", ["data"] = new JObject { ["down"] = true, ["button"] = b } }, new JObject { ["type"] = "btn", ["data"] = new JObject { ["down"] = false, ["button"] = b } } };
    }
  }
}
