// A board's screen in a 2D window ("큰 창으로 보기" in web/js/main.js), with keyboard and mouse.
using System;
using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace BoardLab {
  public sealed partial class Main {
    sealed class ScreenWin { public VisualElement el; public Image img; public double last; public string board; public int head, of; }
    readonly Dictionary<string, ScreenWin> wins = new Dictionary<string, ScreenWin>();      // video output ("<board id>" or "<board id>#1") -> window
    ScreenWin keyWin;                                                                     // the window the keyboard goes to

    void OpenScreen(Entity board, (int head, int of) span) {
      string id = board.id + (span.head != 0 ? "#1" : "");
      if (wins.TryGetValue(id, out var have)) { have.el.BringToFront(); have.img.Focus(); return; }
      var w = new ScreenWin { board = board.id, head = span.head, of = span.of };
      w.el = ui.Float("screenwin", $"{board.board["short"].S()} ({board.id}) 화면{(span.head != 0 ? " 2" : "")}", "screen", () => { displays.pinned.Remove(id); wins.Remove(id); if (keyWin == w) keyWin = null; w.el.RemoveFromHierarchy(); }, out var body, out _);
      var img = w.img = new Image { scaleMode = ScaleMode.StretchToFill, focusable = true }; img.AddToClassList("screen-img");
      img.style.width = Length.Percent(100); img.style.height = 660 * 800f / 1280f;
      body.Add(img);
      var note = Ui.Lbl("화면을 클릭하면 키보드·마우스 입력이 이 보드로 갑니다. 다른 곳을 클릭하면 풀립니다. 오른쪽 아래 모서리로 크기 조절.", "muted"); note.style.fontSize = 12; note.style.marginLeft = 10; note.style.marginBottom = 8; note.style.marginTop = 4; body.Add(note);
      void Send(JArray events) => net.Post("input", Lab.Obj("board", board.id, "events", events));
      Vector2 Uv(Vector2 local) => new Vector2(local.x / Mathf.Max(1, img.resolvedStyle.width), 1 - local.y / Mathf.Max(1, img.resolvedStyle.height));
      int Btn(int uitk) => uitk == 1 ? 2 : uitk == 2 ? 1 : uitk;
      img.RegisterCallback<PointerMoveEvent>(ev => Send(Displays.PointerEvents(Uv(ev.localPosition), w.head, w.of)));
      img.RegisterCallback<PointerDownEvent>(ev => { img.Focus(); keyWin = w; img.CapturePointer(ev.pointerId); var e = Displays.PointerEvents(Uv(ev.localPosition), w.head, w.of); e.Add(Displays.ButtonEvent(Btn(ev.button), true)); Send(e); ev.StopPropagation(); });
      img.RegisterCallback<PointerUpEvent>(ev => { if (img.HasPointerCapture(ev.pointerId)) img.ReleasePointer(ev.pointerId); Send(new JArray(Displays.ButtonEvent(Btn(ev.button), false))); });
      img.RegisterCallback<WheelEvent>(ev => { Send(Displays.WheelEvents(ev.delta.y)); ev.StopPropagation(); });
      img.RegisterCallback<FocusOutEvent>(_ => { if (keyWin == w) { ReleaseKeys(w); keyWin = null; } });
      img.RegisterCallback<KeyDownEvent>(ev => { ev.StopPropagation(); img.focusController?.IgnoreEvent(ev); }, TrickleDown.TrickleDown);
      img.RegisterCallback<NavigationMoveEvent>(ev => { ev.StopPropagation(); img.focusController?.IgnoreEvent(ev); }, TrickleDown.TrickleDown);
      // Resize by the lower right corner, keeping the picture's shape.
      var grip = Ui.Box("resize-grip"); w.el.Add(grip);
      bool sizing = false; Vector2 from = default; float w0 = 0;
      grip.RegisterCallback<PointerDownEvent>(ev => { sizing = true; from = ev.position; w0 = w.el.resolvedStyle.width; grip.CapturePointer(ev.pointerId); ev.StopPropagation(); });
      grip.RegisterCallback<PointerMoveEvent>(ev => { if (!sizing) return; float nw = Mathf.Max(320, w0 + ev.position.x - from.x); w.el.style.width = nw; var t = img.image; img.style.height = nw * (t ? (float)t.height / t.width : 800f / 1280f); });
      grip.RegisterCallback<PointerUpEvent>(ev => { sizing = false; grip.ReleasePointer(ev.pointerId); });
      displays.pinned.Add(id);
      wins[id] = w;
      img.Focus(); keyWin = w;
    }

    readonly HashSet<KeyCode> winHeld = new HashSet<KeyCode>();
    void ReleaseKeys(ScreenWin w) {
      var ev = new JArray(); foreach (var k in winHeld) { var e = Displays.KeyEvent(k, false); if (e != null) ev.Add(e); }
      winHeld.Clear();
      if (ev.Count > 0) net.Post("input", Lab.Obj("board", w.board, "events", ev));
    }

    void ScreenWins(double t) {
      foreach (var kv in wins) {
        var w = kv.Value;
        if (t - w.last < 50) continue;
        w.last = t;
        var src = displays.PictureOf(kv.Key);
        if (w.img.image != src) { w.img.image = src; if (src) w.img.style.height = w.el.resolvedStyle.width * src.height / src.width; }
        w.img.MarkDirtyRepaint();
      }
      // Keys for the window that has the keyboard.
      if (keyWin != null && control == null) {
        var events = new JArray();
        foreach (var k in Displays.Keys) {
          if (Input.GetKeyDown(k)) { var ev = Displays.KeyEvent(k, true); if (ev != null) { events.Add(ev); winHeld.Add(k); } }
          if (Input.GetKeyUp(k)) { var ev = Displays.KeyEvent(k, false); if (ev != null) { events.Add(ev); winHeld.Remove(k); } }
        }
        if (events.Count > 0) net.Post("input", Lab.Obj("board", keyWin.board, "events", events));
      }
    }
  }
}
