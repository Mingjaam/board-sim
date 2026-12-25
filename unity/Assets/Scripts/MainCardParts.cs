// The building blocks of the information card (web/js/card.js): buttons with icons, warnings, label/value
// lines, meters, switches, sliders and folded parts. Their look is in Resources/Ui/app.uss.
using System;
using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace BoardLab {
  public sealed partial class Main {
    /// Everyday names of the plugs (the catalog's own names are the connector standards).
    static readonly Dictionary<string, string> PlugKo = new Dictionary<string, string> { { "usb-a", "USB" }, { "usb-c", "USB-C" }, { "usb-micro-b", "Micro USB" }, { "hdmi", "HDMI" }, { "dp", "DP" }, { "rj45", "랜" }, { "dc-barrel", "전원 잭" }, { "ac", "전원 코드" }, { "dupont", "리드선" }, { "csi", "카메라 띠선" }, { "microsd", "SD 카드" } };
    readonly HashSet<string> openFolds = new HashSet<string>();      // folded parts the user has opened; they stay open for the next object too

    static Color Hex(string s) { ColorUtility.TryParseHtmlString(s, out var c); return c; }
    /// What an object's icon is, and the colour of its family (face() in web/js/icons.js).
    static (string icon, Color tone) Face(Entity e) {
      if (e.board != null) return ("board", Hex("#5eead4"));
      switch (e.Role) {
        case "bootdisk": return ("sd", Hex("#5eead4"));
        case "usb-storage": return ("usb", Hex("#5eead4"));
        case "power-strip": case "power": return ("bolt", Hex("#fbbf24"));
        case "display": case "usb-display": return ("screen", Hex("#a5b4fc"));
        case "pc": return ("pc", Hex("#a5b4fc"));
        case "usb-kbd": return ("keyboard", Hex("#cbd5e1"));
        case "usb-mouse": return ("mouse", Hex("#cbd5e1"));
        case "usb-hub": return ("usb", Hex("#cbd5e1"));
        case "usb-camera": case "csi-camera": return ("camera", Hex("#f0abfc"));
        case "eth-cable": case "switch": return ("net", Hex("#7dd3fc"));
        case "router": case "usb-wifi": return ("wifi", Hex("#7dd3fc"));
        case "isp": return ("globe", Hex("#7dd3fc"));
        case "usb-bt": return ("bt", Hex("#7dd3fc"));
        case "serial-cable": return ("link", Hex("#7dd3fc"));
        case "sensor": return ("sensor", Hex("#fda4af"));
        case "usb-can": return ("arm", Hex("#fdba74"));
        case "printer": return ("print", Hex("#cbd5e1"));
        case "paper": return ("paper", Hex("#cbd5e1"));
        case "label": return ("tag", Hex("#cbd5e1"));
      }
      return ("cube", Hex("#cbd5e1"));
    }

    VisualElement Note(string rich) => Ui.Lbl(rich, "note");
    /// A coloured box for what is missing or wrong; `lines` are listed under the bold first line.
    VisualElement AlertBox(string head, string text = null, bool bad = false, IEnumerable<string> lines = null) {
      var body = Ui.Box("alert-text"); if (head != null) body.Add(Ui.Lbl(Ui.Esc(head), "alert-head")); if (text != null) body.Add(Ui.Lbl(Ui.Esc(text)));
      foreach (var l in lines ?? new string[0]) body.Add(Ui.Lbl("· " + Ui.Esc(l)));
      return Ui.Box("alert" + (bad ? " bad" : ""), Ui.Icon("warn"), body);
    }
    /// A card button: icon and label. `click` may be null when the caller wires it itself.
    Button Ab(string icon, string label, Action click, string cls = null) {
      var b = Ui.IconBtn(icon, label, click, "ab" + (cls != null ? " " + cls : ""));
      if (cls == null) b.Q(className: "ic").style.unityBackgroundImageTintColor = cardTone;
      return b;
    }
    /// Buttons in a grid: one or two side by side, otherwise three to a row (four make two rows of two).
    VisualElement Acts(params VisualElement[] all) {
      var b = all.Where(x => x != null).ToList(); int cols = b.Count == 1 ? 1 : b.Count == 2 || b.Count == 4 ? 2 : 3;
      var g = Ui.Box("acts" + (b.Count <= 2 ? " flat-acts" : ""));
      foreach (var x in b) { var cell = Ui.Box("act-cell", x); cell.style.width = Length.Percent(cols == 1 ? 100 : cols == 2 ? 50 : 33.33f); g.Add(cell); }
      return g;
    }
    VisualElement Dotted(bool on, string rich) => Ui.Box("dotted" + (on ? " on" : ""), Ui.Box("st-dot" + (on ? " running" : "")), Ui.Lbl(rich, "dotted-text"));
    Button Copyable(string text) {
      var b = Ui.Btn("", () => CopyText(text), "copy"); var l = Ui.Lbl(Ui.Code(text)); Ui.UseMono(l); l.pickingMode = PickingMode.Ignore; b.Add(l); b.Add(Ui.Icon("copy")); return b;
    }
    void CopyText(string text) { GUIUtility.systemCopyBuffer = text; ui.Toast("복사했습니다: " + text.Split('\n')[0]); }
    /// Label and value lines.
    VisualElement Facts(params (string k, VisualElement v)[] rows) {
      var f = Ui.Box("facts"); bool first = true;
      foreach (var r in rows) { if (r.v == null) continue; var row = Ui.Box(first ? "fact first" : "fact", Ui.Lbl(Ui.Esc(r.k), "k"), Ui.Box("v", r.v)); f.Add(row); first = false; }
      return f;
    }
    VisualElement Txt(string rich, string cls = null) => Ui.Lbl(rich, cls);
    VisualElement Meter(string label, float part, string text) {
      var fill = Ui.Box("meter-fill" + (part > 0.9f ? " hot" : part > 0.7f ? " warm" : "")); fill.style.width = Length.Percent(Mathf.Clamp(part, 0.02f, 1) * 100);
      return Ui.Box("meter", Ui.Box("meter-top", Ui.Lbl(Ui.Esc(label), "muted grow"), Ui.Lbl("<b>" + Ui.Esc(text) + "</b>")), Ui.Box("meter-bar", fill));
    }
    /// An on/off setting with one line saying what it does.
    Button Toggle(bool on, string label, string desc, Action click) {
      var b = Ui.Btn("", click, "tog" + (on ? " on" : "")); b.Add(Ui.Box("tog-text", Ui.Lbl("<b>" + Ui.Esc(label) + "</b>"), Ui.Lbl(Ui.Esc(desc), "tog-desc"))); b.Add(Ui.Box("tog-sw", Ui.Box("tog-knob")));
      foreach (var x in b.Query<VisualElement>().ToList()) if (x != b) x.pickingMode = PickingMode.Ignore;
      return b;
    }
    VisualElement Slide(Entity e, string prop, string label, float min, float max, float step, float value, string unit) {
      var s = new Slider(min, max) { value = value, fill = true }; s.AddToClassList("slide-bar");
      var l = Ui.Lbl($"<b>{value:0.##} {unit}</b>");
      var tone = cardTone; s.RegisterCallback<GeometryChangedEvent>(_ => { var fill = s.Q("unity-fill") ?? s.Q(className: "unity-base-slider__fill"); if (fill != null) fill.style.backgroundColor = tone; });          // made on the first layout
      s.RegisterValueChangedCallback(ev => { float v = Mathf.Round(ev.newValue / step) * step; l.text = $"<b>{v:0.##} {unit}</b>"; });
      s.RegisterCallback<PointerCaptureOutEvent>(_ => net.Send("prop", Lab.Obj("id", e.id, "key", prop, "value", Mathf.Round(s.value / step) * step)).Then(null, Fail));
      return Ui.Box("slide", Ui.Box("meter-top", Ui.Lbl(Ui.Esc(label), "muted grow"), l), s);
    }
    VisualElement FieldRow(string label, VisualElement field) { field.style.flexGrow = 1; field.style.flexShrink = 1; return Ui.Box("fieldrow", Ui.Lbl(Ui.Esc(label), "k"), field); }
    VisualElement TextRow(Entity e, string label, string key, int max) {
      var t = new TextField { value = e.Props[key].S(), maxLength = max, isDelayed = true };
      t.RegisterValueChangedCallback(ev => net.Send("prop", Lab.Obj("id", e.id, "key", key, "value", ev.newValue.Trim())).Then(null, Fail));
      return FieldRow(label, t);
    }
    DropdownField Drop(List<string> labels, int index, Action<int> pick) {
      var d = new DropdownField(labels, Mathf.Clamp(index, 0, Mathf.Max(0, labels.Count - 1)));
      d.RegisterValueChangedCallback(ev => pick(labels.IndexOf(ev.newValue)));
      return d;
    }
    /// A part that stays folded until asked for.
    VisualElement Fold(string key, string title, string count, params VisualElement[] kids) {
      var body = Ui.Box("fold-body", kids); var arrow = Ui.Icon("play", "fold-arrow");
      var head = Ui.Btn("", null, "fold-head"); head.Add(Ui.Lbl("<b>" + Ui.Esc(title) + "</b>")); if (count != null) head.Add(Ui.Lbl(count, "fold-count")); head.Add(Ui.Box("grow")); head.Add(arrow);
      foreach (var x in head.Query<VisualElement>().ToList()) if (x != head) x.pickingMode = PickingMode.Ignore;
      void Set(bool on) { Ui.Show(body, on); arrow.style.rotate = new Rotate(on ? -90 : 90); }
      head.clicked += () => { bool on = openFolds.Add(key); if (!on) openFolds.Remove(key); Set(on); };
      Set(openFolds.Contains(key));
      return Ui.Box("fold", head, body);
    }
    VisualElement Snip(string code) {
      var l = Ui.Lbl(Ui.Esc(code), "snip-text"); Ui.UseMono(l);
      return Ui.Box("snip", l, Ui.Btn("복사", () => CopyText(code), "mini"));
    }
    VisualElement H4(string text) => Ui.Lbl(Ui.Esc(text), "h4");
    static string C(string s) => Ui.Code(s);
  }
}
