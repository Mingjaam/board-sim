// A terminal on screen: draws a VtScreen (Core/Vt.cs) with UI Toolkit labels, one per row, and
// turns key presses into the bytes a terminal sends. Used for the debug UART console and for the
// workstation PC's SSH and serial windows (the web client uses xterm.js there).
using System;
using System.Collections.Generic;
using System.Text;
using UnityEngine;
using UnityEngine.UIElements;

namespace BoardLab {
  public sealed class VtView : VisualElement {
    public readonly VtScreen screen;
    public Action<byte[]> OnData;                 // bytes typed by the user
    public Action<int, int> OnResize;             // the box changed: new columns, rows
    const float FontSize = 13, CellEm = 0.55f, RowH = 17;
    readonly float cellW = FontSize * CellEm;
    readonly List<Label> rows = new List<Label>();
    readonly VisualElement cursor;
    long shown = -1; int scroll, shownScroll = -1; bool shownFocus;
    const int Fg = 0xd7dde6;

    public VtView(int scrollback = 5000) {
      screen = new VtScreen(80, 24, scrollback);
      screen.Reply += b => OnData?.Invoke(b);
      AddToClassList("term"); focusable = true; tabIndex = 0;
      style.paddingLeft = 6; style.paddingTop = 4;
      cursor = new VisualElement(); cursor.AddToClassList("term-cursor"); cursor.pickingMode = PickingMode.Ignore; Add(cursor);
      RegisterCallback<GeometryChangedEvent>(_ => Fit());
      RegisterCallback<PointerDownEvent>(ev => { Focus(); ev.StopPropagation(); });
      RegisterCallback<WheelEvent>(ev => { scroll = Mathf.Clamp(scroll - Mathf.RoundToInt(Mathf.Sign(ev.delta.y) * 3), 0, screen.AltScreen ? 0 : screen.ScrollbackCount); ev.StopPropagation(); });
      RegisterCallback<KeyDownEvent>(OnKey, TrickleDown.TrickleDown);
      RegisterCallback<NavigationMoveEvent>(ev => { ev.StopPropagation(); focusController?.IgnoreEvent(ev); }, TrickleDown.TrickleDown);
      schedule.Execute(Draw).Every(33);
    }

    public void Write(byte[] data) { screen.Write(data, 0, data.Length); scroll = 0; }
    public void Write(string text) => Write(Encoding.UTF8.GetBytes(text));
    public void Reset() { screen.Reset(); scroll = 0; }
    public int Cols => screen.Cols; public int Rows => screen.Rows;

    void Fit() {
      float w = contentRect.width, h = contentRect.height;
      if (float.IsNaN(w) || w < 40 || h < 30) return;
      int cols = Mathf.Max(20, Mathf.FloorToInt(w / cellW)), rws = Mathf.Max(4, Mathf.FloorToInt(h / RowH));
      if (cols == screen.Cols && rws == screen.Rows) return;
      screen.Resize(cols, rws);
      OnResize?.Invoke(cols, rws);
      shown = -1;
    }

    static readonly Dictionary<KeyCode, string> Named = new Dictionary<KeyCode, string> {
      { KeyCode.Return, "Enter" }, { KeyCode.KeypadEnter, "Enter" }, { KeyCode.Backspace, "Backspace" }, { KeyCode.Tab, "Tab" }, { KeyCode.Escape, "Escape" },
      { KeyCode.UpArrow, "Up" }, { KeyCode.DownArrow, "Down" }, { KeyCode.LeftArrow, "Left" }, { KeyCode.RightArrow, "Right" }, { KeyCode.Home, "Home" }, { KeyCode.End, "End" },
      { KeyCode.PageUp, "PageUp" }, { KeyCode.PageDown, "PageDown" }, { KeyCode.Insert, "Insert" }, { KeyCode.Delete, "Delete" },
      { KeyCode.F1, "F1" }, { KeyCode.F2, "F2" }, { KeyCode.F3, "F3" }, { KeyCode.F4, "F4" }, { KeyCode.F5, "F5" }, { KeyCode.F6, "F6" }, { KeyCode.F7, "F7" }, { KeyCode.F8, "F8" }, { KeyCode.F9, "F9" }, { KeyCode.F10, "F10" }, { KeyCode.F11, "F11" }, { KeyCode.F12, "F12" },
    };

    void OnKey(KeyDownEvent ev) {
      ev.StopPropagation(); focusController?.IgnoreEvent(ev);
      byte[] outb = null;
      if (ev.ctrlKey && ev.shiftKey && ev.keyCode == KeyCode.V) outb = screen.EncodePaste(GUIUtility.systemCopyBuffer ?? "");
      else if (ev.shiftKey && (ev.keyCode == KeyCode.PageUp || ev.keyCode == KeyCode.PageDown)) { scroll = Mathf.Clamp(scroll + (ev.keyCode == KeyCode.PageUp ? screen.Rows - 1 : -(screen.Rows - 1)), 0, screen.ScrollbackCount); return; }
      else if (Named.TryGetValue(ev.keyCode, out var name)) outb = screen.EncodeKey(name, 0, ev.ctrlKey, ev.altKey, ev.shiftKey);
      else if (ev.ctrlKey && ev.keyCode >= KeyCode.A && ev.keyCode <= KeyCode.Z) outb = screen.EncodeKey(null, 'a' + (ev.keyCode - KeyCode.A), true, ev.altKey, ev.shiftKey);
      else if (ev.ctrlKey && ev.keyCode == KeyCode.Space) outb = screen.EncodeKey(null, ' ', true, ev.altKey, ev.shiftKey);
      else if (ev.ctrlKey && (ev.keyCode == KeyCode.LeftBracket || ev.keyCode == KeyCode.Backslash || ev.keyCode == KeyCode.RightBracket)) outb = screen.EncodeKey(null, ev.keyCode == KeyCode.LeftBracket ? '[' : ev.keyCode == KeyCode.Backslash ? '\\' : ']', true, ev.altKey, ev.shiftKey);
      else if (ev.character >= 32 && ev.character != 127 && !ev.ctrlKey) outb = screen.EncodeKey(null, ev.character, false, ev.altKey, false);
      if (outb != null && outb.Length > 0) { scroll = 0; OnData?.Invoke(outb); }
    }

    void Draw() {
      bool focus = focusController?.focusedElement == this;
      if (screen.Version == shown && scroll == shownScroll && focus == shownFocus) return;
      shown = screen.Version; shownScroll = scroll; shownFocus = focus;
      while (rows.Count < screen.Rows) {
        var l = new Label { enableRichText = true, pickingMode = PickingMode.Ignore }; l.AddToClassList("term-row");
        Ui.UseMono(l); l.style.fontSize = FontSize; l.style.height = RowH; l.style.top = 4 + rows.Count * RowH; l.style.left = 6;
        Insert(rows.Count, l); rows.Add(l);
      }
      for (int i = 0; i < rows.Count; i++) {
        if (i >= screen.Rows) { rows[i].style.display = DisplayStyle.None; continue; }
        rows[i].style.display = DisplayStyle.Flex;
        string text = RowText(screen.Line(i - scroll));
        if (rows[i].text != text) rows[i].text = text;
      }
      bool showCursor = screen.CursorVisible && scroll == 0;
      cursor.style.display = showCursor ? DisplayStyle.Flex : DisplayStyle.None;
      if (showCursor) {
        cursor.style.left = 6 + screen.CursorX * cellW; cursor.style.top = 4 + screen.CursorY * RowH; cursor.style.width = cellW; cursor.style.height = RowH;
        cursor.style.opacity = focus ? 1 : 0.4f;
      }
    }

    readonly StringBuilder sb = new StringBuilder();
    string RowText(VtCell[] line) {
      sb.Clear();
      int cols = Mathf.Min(screen.Cols, line.Length), last = cols - 1;
      while (last >= 0 && (line[last].Rune == 0 || line[last].Rune == ' ' || line[last].Rune == -1) && line[last].Bg < 0 && (line[last].Flags & VtScreen.FlagInverse) == 0) last--;
      if (last < 0) return "";
      sb.Append("<mspace=").Append(CellEm.ToString(System.Globalization.CultureInfo.InvariantCulture)).Append("em>");
      int curFg = -2, curBg = -2; bool curBold = false, curWide = false, curUl = false, open = false;
      for (int x = 0; x <= last; x++) {
        var c = line[x];
        if (c.Rune == -1) continue;                       // right half of a wide character
        int fg = c.Fg < 0 ? Fg : c.Fg, bg = c.Bg;
        if ((c.Flags & VtScreen.FlagInverse) != 0) { int t = fg; fg = bg < 0 ? 0x0e1014 : bg; bg = t; }
        if ((c.Flags & VtScreen.FlagDim) != 0) fg = ((fg >> 17) & 0x7f) << 16 | ((fg >> 9) & 0x7f) << 8 | ((fg >> 1) & 0x7f);
        bool bold = (c.Flags & VtScreen.FlagBold) != 0, wide = (c.Flags & VtScreen.FlagWide) != 0, ul = (c.Flags & VtScreen.FlagUnderline) != 0;
        if (fg != curFg || bg != curBg || bold != curBold || wide != curWide || ul != curUl) {
          if (open) Close(curBold, curWide, curUl, curBg);
          sb.Append("<color=#").Append(fg.ToString("x6")).Append('>');
          if (bg >= 0) sb.Append("<mark=#").Append(bg.ToString("x6")).Append("66>");
          if (bold) sb.Append("<b>");
          if (ul) sb.Append("<u>");
          if (wide) sb.Append("<mspace=").Append((CellEm * 2).ToString(System.Globalization.CultureInfo.InvariantCulture)).Append("em>");
          curFg = fg; curBg = bg; curBold = bold; curWide = wide; curUl = ul; open = true;
        }
        int r = c.Rune == 0 ? ' ' : c.Rune;
        if (r == '<') sb.Append("<\u200B"); else if (r == ' ') sb.Append('\u00A0'); else if (r <= 0xFFFF) sb.Append((char)r); else sb.Append(char.ConvertFromUtf32(r));
      }
      if (open) Close(curBold, curWide, curUl, curBg);
      return sb.ToString();
    }
    void Close(bool bold, bool wide, bool ul, int bg) {
      if (wide) sb.Append("<mspace=").Append(CellEm.ToString(System.Globalization.CultureInfo.InvariantCulture)).Append("em>");
      if (ul) sb.Append("</u>"); if (bold) sb.Append("</b>"); if (bg >= 0) sb.Append("</mark>"); sb.Append("</color>");
    }
  }
}
