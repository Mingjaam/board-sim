// The page around the 3D view (web/index.html + the generic parts of main.js): toasts, tooltip,
// hint line, dock, context menu, help, loading cover, and the element that takes the pointer for
// the bench. Built in code with UI Toolkit; the look is Resources/Ui/app.uss.
using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.TextCore.Text;
using UnityEngine.UIElements;

namespace BoardLab {
  public sealed class Ui {
    public readonly UIDocument doc; public readonly VisualElement root, view, overlay, labels, panels, top;
    public static FontAsset Font, Mono;
    public float Scale = 1;                      // panel units -> pixels
    public static float ForceScale; public static bool LogInput;
    readonly VisualElement tooltip, toasts, selbox, markerLayer, loading, loadingFill, offline, ctx, controlBar;
    readonly Label hint, loadingText, tipTitle, tipDesc, tipExtra, controlText;
    public readonly VisualElement dock;
    public const string DefaultHint = "끌기: 옮기기 · 더블클릭: 사용/뽑기 · 우클릭: 메뉴 · 빈 곳 끌기: 시점 회전 · 우클릭 끌기: 시점 이동";
    readonly List<VisualElement> markerPool = new List<VisualElement>();
    public Action<Ptr> OnDown, OnMove, OnUp, OnDouble; public Action<Ptr, float> OnWheel; public Action OnLeave;
    public bool MenuOpen => ctx.style.display == DisplayStyle.Flex;
    public Vector2 pointer;                     // last pointer position over the view, pixels

    public Ui(GameObject host) {
      doc = host.AddComponent<UIDocument>();
      var ps = UnityEngine.Object.Instantiate(Resources.Load<PanelSettings>("Ui/Panel"));
      ps.scaleMode = PanelScaleMode.ConstantPixelSize;
      Scale = Mathf.Clamp(Mathf.Round(Screen.dpi / 96f * 4) / 4, 1, 2);
      if (Screen.dpi <= 0) Scale = 1;
      if (ForceScale > 0) Scale = ForceScale;
      ps.scale = Scale; ps.sortingOrder = 10;
      doc.panelSettings = ps;
      root = new VisualElement(); root.AddToClassList("root");
      doc.rootVisualElement.Add(root);
      doc.rootVisualElement.style.position = Position.Absolute; doc.rootVisualElement.style.left = 0; doc.rootVisualElement.style.top = 0; doc.rootVisualElement.style.right = 0; doc.rootVisualElement.style.bottom = 0;
      var sheet = Resources.Load<StyleSheet>("Ui/app");
      if (sheet) root.styleSheets.Add(sheet);
      LoadFonts();
      if (Font != null) root.style.unityFontDefinition = new StyleFontDefinition(FontDefinition.FromSDFFont(Font));

      view = Layer("view", true); view.focusable = true;
      labels = Layer("labels", false);
      markerLayer = Layer("markers", false);
      selbox = new VisualElement(); selbox.AddToClassList("selbox"); selbox.pickingMode = PickingMode.Ignore; Show(selbox, false); root.Add(selbox);
      panels = Layer("panels", false);            // floating panels live here
      overlay = Layer("overlay", false);

      hint = new Label(); hint.AddToClassList("hint"); hint.pickingMode = PickingMode.Ignore; overlay.Add(hint);
      dock = new VisualElement(); dock.AddToClassList("dock"); overlay.Add(dock);
      controlBar = new VisualElement(); controlBar.AddToClassList("control-bar"); controlText = new Label(); controlBar.Add(controlText); Show(controlBar, false); overlay.Add(controlBar);
      offline = new Label("서버와 연결이 끊겼습니다. 다시 연결하는 중…"); offline.AddToClassList("offline"); Show(offline, false); overlay.Add(offline);
      toasts = new VisualElement(); toasts.AddToClassList("toasts"); toasts.pickingMode = PickingMode.Ignore; overlay.Add(toasts);
      top = Layer("top", false);
      ctx = new VisualElement(); ctx.AddToClassList("ctx"); Show(ctx, false); top.Add(ctx);
      tooltip = new VisualElement(); tooltip.AddToClassList("tooltip"); tooltip.pickingMode = PickingMode.Ignore;
      tipTitle = new Label(); tipTitle.AddToClassList("t"); tipDesc = new Label(); tipExtra = new Label(); tipExtra.AddToClassList("x");
      tooltip.Add(tipTitle); tooltip.Add(tipDesc); tooltip.Add(tipExtra); Show(tooltip, false); top.Add(tooltip);
      foreach (var l in new[] { tipTitle, tipDesc, tipExtra }) l.pickingMode = PickingMode.Ignore;

      loading = new VisualElement(); loading.AddToClassList("loading");
      var lt = new Label("보드 실험실"); lt.AddToClassList("title"); loading.Add(lt);
      loadingText = new Label("불러오는 중…"); loadingText.AddToClassList("muted"); loading.Add(loadingText);
      var bar = new VisualElement(); bar.AddToClassList("bar"); loadingFill = new VisualElement(); loadingFill.AddToClassList("fill2"); bar.Add(loadingFill); loading.Add(bar);
      top.Add(loading);

      SetHint("");
      WireView();
      root.RegisterCallback<GeometryChangedEvent>(_ => root.EnableInClassList("narrow", root.resolvedStyle.width < 1180));
      // A click anywhere outside the menu closes it.
      root.RegisterCallback<PointerDownEvent>(ev => { if (MenuOpen && !ctx.Contains(ev.target as VisualElement)) Show(ctx, false); }, TrickleDown.TrickleDown);
    }

    /// A font made from a font file of this PC. Its glyphs are drawn into this app's own texture as they are needed,
    /// which does not depend on the operating system's font lookup (that lookup now and then came back with
    /// nothing for Korean text at start-up: every label was blank).
    static FontAsset FromFile(int atlas, params string[] files) {
      var dirs = new[] { Environment.GetFolderPath(Environment.SpecialFolder.Fonts), System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Microsoft", "Windows", "Fonts") };
      foreach (var file in files) foreach (var dir in dirs) {
        string path = System.IO.Path.Combine(dir, file);
        if (!System.IO.File.Exists(path)) continue;
        try {
          var fa = FontAsset.CreateFontAsset(new Font(path), 44, 6, UnityEngine.TextCore.LowLevel.GlyphRenderMode.SDFAA, atlas, atlas, AtlasPopulationMode.Dynamic, true);
          if (fa != null && fa.TryAddCharacters("Aa0")) { fa.name = file; return fa; }
        } catch (Exception e) { Debug.Log("font " + path + ": " + e.Message); }
      }
      return null;
    }
    static void LoadFonts() {
      if (Font != null) return;
      Font = FromFile(4096, "malgun.ttf", "malgunsl.ttf", "NanumGothic.ttf", "gulim.ttc", "segoeui.ttf", "arial.ttf");
      Mono = FromFile(2048, "consola.ttf", "D2Coding.ttf", "cour.ttf");
      var sym = FromFile(2048, "seguisym.ttf", "segoeui.ttf");      // arrows and other symbols the Korean font lacks
      if (Font == null) {
        // No font file found: ask the system by family name, as before.
        foreach (var fam in new[] { "Malgun Gothic", "맑은 고딕", "Segoe UI", "Arial" }) { try { Font = FontAsset.CreateFontAsset(fam, "Regular", 64); } catch { Font = null; } if (Font != null) break; }
        if (Font != null) { Font.atlasPopulationMode = AtlasPopulationMode.DynamicOS; Font.isMultiAtlasTexturesEnabled = true; }
      }
      if (Font != null) { Font.fallbackFontAssetTable = new List<FontAsset>(); if (sym != null) Font.fallbackFontAssetTable.Add(sym); }
      if (Mono == null) Mono = Font;
      else if (Font != null) { Mono.fallbackFontAssetTable = new List<FontAsset> { Font }; if (sym != null) Mono.fallbackFontAssetTable.Add(sym); }
      Font?.TryAddCharacters("보드 실험실 부품 기본 위 정면 배치 선 정리 성능 화질 자동 콘솔 패킷 조작법 서버 실행 중");
    }
    /// What the fonts look like right now (for the log): family found, glyphs made so far, atlas textures.
    public static string FontState() {
      string One(FontAsset f) { if (f == null) return "null"; bool has = false; try { has = f.HasCharacter('가', false, true); } catch { } var tex = f.atlasTextures; return $"{f.faceInfo.familyName}/{f.faceInfo.styleName} pt {f.faceInfo.pointSize} chars {f.characterTable?.Count} atlases {tex?.Length} tex0 {(tex != null && tex.Length > 0 && tex[0] ? tex[0].width + "x" + tex[0].height : "none")} has가 {has} mode {f.atlasPopulationMode}"; }
      return $"FONT main [{One(Font)}] mono [{One(Mono)}]";
    }
    public static void UseMono(VisualElement e) { if (Mono != null) e.style.unityFontDefinition = new StyleFontDefinition(FontDefinition.FromSDFFont(Mono)); }

    VisualElement Layer(string name, bool pick) {
      var e = new VisualElement { name = name }; e.AddToClassList("fill"); e.pickingMode = pick ? PickingMode.Position : PickingMode.Ignore;
      root.Add(e); return e;
    }
    public static void Show(VisualElement e, bool on) { e.style.display = on ? DisplayStyle.Flex : DisplayStyle.None; }
    public static bool Shown(VisualElement e) => e.resolvedStyle.display != DisplayStyle.None && e.style.display != DisplayStyle.None;

    // ---------------------------------------------------------------- helpers
    public static Button Btn(string text, Action click, string cls = null) {
      var b = new Button(click) { text = text }; b.AddToClassList("btn"); b.focusable = false;
      if (cls != null) foreach (var c in cls.Split(' ')) if (c.Length > 0) b.AddToClassList(c);
      return b;
    }
    public static Label Lbl(string text, string cls = null) {
      var l = new Label(text); l.enableRichText = true;
      if (cls != null) foreach (var c in cls.Split(' ')) if (c.Length > 0) l.AddToClassList(c);
      return l;
    }
    /// A line icon (Resources/Ui/icons, drawn from web/js/icons.js), tinted by the style sheet or by `tint`.
    public static VisualElement Icon(string name, string cls = null, Color? tint = null) {
      var e = new VisualElement { pickingMode = PickingMode.Ignore }; e.AddToClassList("ic");
      if (cls != null) e.AddToClassList(cls);
      e.style.backgroundImage = Resources.Load<Texture2D>("Ui/icons/" + name);
      if (tint != null) e.style.unityBackgroundImageTintColor = tint.Value;
      return e;
    }
    /// A button showing an icon and a label.
    public static Button IconBtn(string icon, string label, Action click, string cls = null) {
      var b = Btn("", click, cls); b.AddToClassList("icb"); b.Add(Icon(icon));
      if (!string.IsNullOrEmpty(label)) { var l = Lbl(label); l.pickingMode = PickingMode.Ignore; b.Add(l); }
      return b;
    }
    public static VisualElement Box(string cls, params VisualElement[] kids) {
      var e = new VisualElement();
      if (cls != null) foreach (var c in cls.Split(' ')) if (c.Length > 0) e.AddToClassList(c);
      foreach (var k in kids) if (k != null) e.Add(k);
      return e;
    }
    /// Text safe to put in a rich-text label.
    public static string Esc(string s) => (s ?? "").Replace("<", "<\u200B");
    public static string Code(string s) => $"<color=#b9e6ff>{Esc(s)}</color>";

    /// A floating panel with a header that drags it; its place is remembered under `key`.
    public VisualElement Float(string cls, string title, string key, Action onClose, out VisualElement body, out Label titleLabel) {
      var el = new VisualElement(); el.AddToClassList("float");
      foreach (var c in cls.Split(' ')) if (c.Length > 0) el.AddToClassList(c);
      var head = new VisualElement(); head.AddToClassList("float-head");
      titleLabel = new Label(title); head.Add(titleLabel);
      head.Add(Box("grow"));
      if (onClose != null) head.Add(Btn("×", onClose, "flat"));
      el.Add(head);
      body = new VisualElement(); body.style.flexGrow = 1; el.Add(body);
      MakeDraggable(el, head, key);
      el.RegisterCallback<PointerDownEvent>(ev => el.BringToFront(), TrickleDown.TrickleDown);
      panels.Add(el);
      return el;
    }

    public void MakeDraggable(VisualElement el, VisualElement handle, string key) {
      bool placed = false;
      void Place(float x, float y) {
        placed = true;
        float w = root.resolvedStyle.width, h = root.resolvedStyle.height;
        el.style.left = Mathf.Clamp(x, 0, Mathf.Max(0, w - 60)); el.style.top = Mathf.Clamp(y, 0, Mathf.Max(0, h - 40));
        el.style.right = StyleKeyword.Auto; el.style.bottom = StyleKeyword.Auto; el.style.translate = new Translate(0, 0);
      }
      var saved = Lab.Get("lab.pos." + key);
      if (saved != null) { var p = saved.Split(','); if (p.Length == 2 && float.TryParse(p[0], out var sx) && float.TryParse(p[1], out var sy)) el.schedule.Execute(() => Place(sx, sy)); }
      bool dragging = false; Vector2 off = default;
      // Keep a moved panel on the page: when the window shrinks, and when the panel itself grows.
      void Keep(GeometryChangedEvent _) {
        if (!placed || dragging || el.panel == null || el.style.display == DisplayStyle.None) return;
        float w = root.resolvedStyle.width, h = root.resolvedStyle.height; var r = el.layout; if (float.IsNaN(r.width) || r.width < 1) return;
        float x = Mathf.Clamp(r.x, 0, Mathf.Max(0, w - r.width)), y = Mathf.Clamp(r.y, 0, Mathf.Max(0, h - r.height - 60));          // and clear of the tool bar
        if (Mathf.Abs(x - r.x) > 1 || Mathf.Abs(y - r.y) > 1) Place(x, y);
      }
      el.RegisterCallback<GeometryChangedEvent>(Keep); root.RegisterCallback<GeometryChangedEvent>(Keep);
      el.RegisterCallback<DetachFromPanelEvent>(_ => root.UnregisterCallback<GeometryChangedEvent>(Keep));
      handle.RegisterCallback<PointerDownEvent>(ev => {
        if (ev.button != 0 || ev.target is Button) return;
        dragging = true; off = (Vector2)ev.position - new Vector2(el.worldBound.x, el.worldBound.y);
        handle.CapturePointer(ev.pointerId); ev.StopPropagation();
      });
      handle.RegisterCallback<PointerMoveEvent>(ev => { if (dragging) Place(ev.position.x - off.x, ev.position.y - off.y); });
      handle.RegisterCallback<PointerUpEvent>(ev => {
        if (!dragging) return;
        dragging = false; handle.ReleasePointer(ev.pointerId);
        Lab.Set("lab.pos." + key, $"{el.worldBound.x:F0},{el.worldBound.y:F0}");
      });
    }

    // ------------------------------------------------------------- the 3D view
    Ptr P(IPointerEvent ev) => new Ptr { pos = new Vector2(ev.position.x, ev.position.y) * Scale, button = ev.button == 1 ? 2 : ev.button == 2 ? 1 : ev.button, shift = ev.shiftKey, ctrl = ev.ctrlKey || ev.commandKey, alt = ev.altKey, buttons = ev.pressedButtons, id = ev.pointerId };
    void WireView() {
      view.RegisterCallback<PointerDownEvent>(ev => {
        view.Focus();
        view.CapturePointer(ev.pointerId);
        var p = P(ev); pointer = p.pos;
        if (LogInput) Debug.Log($"INPUT down {p.pos} button {p.button} raw {ev.button} clicks {ev.clickCount} shift {p.shift} ctrl {p.ctrl}");
        OnDown?.Invoke(p);
        ev.StopPropagation();
      });
      view.RegisterCallback<PointerMoveEvent>(ev => { var p = P(ev); pointer = p.pos; OnMove?.Invoke(p); });
      view.RegisterCallback<PointerUpEvent>(ev => {
        if (view.HasPointerCapture(ev.pointerId) && ev.pressedButtons == 0) view.ReleasePointer(ev.pointerId);
        var p = P(ev); OnUp?.Invoke(p);
        if (LogInput) Debug.Log($"INPUT up {p.pos} button {p.button} clicks {ev.clickCount}");
        if (ev.button == 0 && ev.clickCount == 2) OnDouble?.Invoke(p);
      });
      view.RegisterCallback<WheelEvent>(ev => {
        var p = new Ptr { pos = new Vector2(ev.mousePosition.x, ev.mousePosition.y) * Scale, shift = ev.shiftKey, ctrl = ev.ctrlKey, alt = ev.altKey };
        if (LogInput) Debug.Log($"INPUT wheel {p.pos} delta {ev.delta}");
        // One notch of the wheel is 100 units in the web client. The legacy input value is one per notch on
        // every mouse; the event's own delta is used only when that is not available.
        float notch = -Input.mouseScrollDelta.y;
        OnWheel?.Invoke(p, Mathf.Abs(notch) > 1e-4f ? notch * 100f : ev.delta.y * 34f);
        ev.StopPropagation();
      });
      view.RegisterCallback<PointerLeaveEvent>(ev => OnLeave?.Invoke());
    }

    // ---------------------------------------------------------------- feedback
    public void Toast(string msg, bool bad = false) => Toast(msg, bad, null, null);
    public void Toast(string msg, bool bad, string action, Action fn) {
      var text = new Label(msg) { pickingMode = PickingMode.Ignore };
      var el = Box("toast", text); if (bad) el.AddToClassList("bad"); el.pickingMode = PickingMode.Ignore;
      if (action != null) el.Add(Btn(action, () => { el.RemoveFromHierarchy(); fn(); }));
      toasts.Add(el);
      el.schedule.Execute(() => el.RemoveFromHierarchy()).StartingIn(action != null ? 8000 : bad ? 6000 : 3500);
    }

    public void Hover(string title, string desc, string extra, float px, float py) {
      if (title == null || MenuOpen) { Show(tooltip, false); return; }
      tipTitle.text = title; tipDesc.text = desc ?? ""; tipExtra.text = extra ?? ""; Show(tipExtra, !string.IsNullOrEmpty(extra)); Show(tipDesc, !string.IsNullOrEmpty(desc));
      Show(tooltip, true);
      float x = px / Scale, y = py / Scale, w = float.IsNaN(tooltip.resolvedStyle.width) ? 200 : tooltip.resolvedStyle.width, h = float.IsNaN(tooltip.resolvedStyle.height) ? 60 : tooltip.resolvedStyle.height;
      tooltip.style.left = Mathf.Min(root.resolvedStyle.width - w - 8, x + 16); tooltip.style.top = Mathf.Min(root.resolvedStyle.height - h - 8, y + 16);
    }

    public void SetHint(string t) { hint.text = string.IsNullOrEmpty(t) ? DefaultHint : t; hint.EnableInClassList("idle", string.IsNullOrEmpty(t)); }
    public void Progress(int n, int of) { loadingText.text = $"부품 놓는 중 {n} / {of}"; loadingFill.style.width = Length.Percent(Mathf.Round(10 + 85f * n / Mathf.Max(1, of))); }
    public void Loaded() { if (loading.parent != null) loading.RemoveFromHierarchy(); }
    public void Offline(bool on) { Show(offline, on); }
    public void Control(string text, Action exit) {
      Show(controlBar, text != null);
      if (text == null) return;
      controlText.text = text;
      if (controlBar.childCount < 2) controlBar.Add(Btn("조작 종료 (Ctrl+Alt+Q)", () => exit(), null));
    }

    public void SelBox(Vector2? a, Vector2 b) {
      Show(selbox, a != null);
      if (a == null) return;
      var p = a.Value / Scale; var q = b / Scale;
      selbox.style.left = Mathf.Min(p.x, q.x); selbox.style.top = Mathf.Min(p.y, q.y); selbox.style.width = Mathf.Abs(p.x - q.x); selbox.style.height = Mathf.Abs(p.y - q.y);
    }

    /// Circles drawn over the picture: free ports a plug fits, and the ends of the highlighted cable.
    int markerUsed;
    public void BeginMarkers() { markerUsed = 0; }
    public void Marker(Vector2 px, float size, float opacity) {
      VisualElement m;
      if (markerUsed < markerPool.Count) m = markerPool[markerUsed];
      else { m = new VisualElement(); m.AddToClassList("marker"); m.pickingMode = PickingMode.Ignore; markerLayer.Add(m); markerPool.Add(m); }
      markerUsed++;
      float s = size / Scale;
      m.style.width = s; m.style.height = s; m.style.left = px.x / Scale - s / 2; m.style.top = px.y / Scale - s / 2;
      m.style.borderTopLeftRadius = m.style.borderTopRightRadius = m.style.borderBottomLeftRadius = m.style.borderBottomRightRadius = s / 2;
      m.style.opacity = opacity; Show(m, true);
    }
    public void EndMarkers() { for (int i = markerUsed; i < markerPool.Count; i++) Show(markerPool[i], false); }

    // ------------------------------------------------------------ context menu
    public void Menu(List<(string label, string key, Action fn)> items, float px, float py) {
      var l = new List<(string, string, Action, string, string)>(); foreach (var it in items) l.Add((it.label, it.key, it.fn, "print", null));
      Menu(l, px, py);
    }
    public void Menu(List<(string label, string key, Action fn, string icon, string cls)> items, float px, float py) {
      ctx.Clear();
      foreach (var it in items) {
        var row = new VisualElement(); row.AddToClassList("ctx-item"); if (it.cls != null) row.AddToClassList(it.cls);
        row.Add(Icon(it.icon)); row.Add(Lbl(it.label, "grow")); var k = new Label(it.key ?? ""); k.AddToClassList("key"); row.Add(k);
        var fn = it.fn;
        row.RegisterCallback<PointerUpEvent>(ev => { Show(ctx, false); fn(); ev.StopPropagation(); });
        ctx.Add(row);
      }
      Show(ctx, true); Show(tooltip, false);
      float x = px / Scale, y = py / Scale;
      ctx.style.left = x; ctx.style.top = y;
      ctx.schedule.Execute(() => {
        ctx.style.left = Mathf.Min(x, root.resolvedStyle.width - ctx.resolvedStyle.width - 8);
        ctx.style.top = Mathf.Min(y, root.resolvedStyle.height - ctx.resolvedStyle.height - 8);
      });
    }
    public void CloseMenu() { Show(ctx, false); }

    // ------------------------------------------------------------------ dialog
    public VisualElement Dialog(string title, Action<VisualElement> fill) {
      var back = new VisualElement(); back.AddToClassList("dialog-back");
      var dlg = new VisualElement(); dlg.AddToClassList("dialog");
      dlg.Add(Lbl(title, "h2"));
      var scroll = new ScrollView(ScrollViewMode.Vertical); dlg.Add(scroll);
      fill(scroll.contentContainer);
      var foot = Box("dialog-foot"); foot.Add(Btn("닫기", () => back.RemoveFromHierarchy(), null)); dlg.Add(foot);
      back.Add(dlg);
      back.RegisterCallback<PointerDownEvent>(ev => { if (ev.target == back) back.RemoveFromHierarchy(); });
      top.Add(back);
      return back;
    }

    /// Ask before something that is hard to take back or that everyone at this desk would notice.
    public void Ask(string title, string text, string ok, bool danger, Action yes) {
      var back = new VisualElement(); back.AddToClassList("dialog-back");
      var dlg = Box("dialog ask", Lbl(Esc(title), "h2"), Lbl(Esc(text), "ask-text"),
        Box("dialog-foot", Btn("취소", () => back.RemoveFromHierarchy()), Btn(ok, () => { back.RemoveFromHierarchy(); yes(); }, danger ? "danger" : "primary")));
      back.Add(dlg);
      back.RegisterCallback<PointerDownEvent>(ev => { if (ev.target == back) back.RemoveFromHierarchy(); });
      top.Add(back);
    }
    VisualElement TopDialog { get { for (int i = top.childCount - 1; i >= 0; i--) if (top[i].ClassListContains("dialog-back")) return top[i]; return null; } }
    public bool DialogOpen => TopDialog != null;
    public void CloseDialog() => TopDialog?.RemoveFromHierarchy();

    /// True while the keyboard belongs to a text box or a terminal.
    public bool Typing {
      get {
        var f = root.panel?.focusController?.focusedElement as VisualElement;
        if (f == null || f == view) return false;
        for (var e = f; e != null; e = e.parent) if (e is TextField || e.ClassListContains("term") || e.ClassListContains("screen-img") || e is DropdownField) return true;
        return false;
      }
    }
    public bool OverUi(Vector2 px) { var e = root.panel?.Pick(px / Scale); return e != null && e != view; }
  }
}
