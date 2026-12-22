// Vt.cs - core of an xterm-compatible terminal emulator: screen model, escape-sequence parser, key encoding.
// No rendering and no UnityEngine dependency (plain .NET Standard 2.1 / C# 9), so it can be tested with the dotnet SDK.
using System;
using System.Collections.Generic;
using System.Text;

namespace BoardLab
{
    /// <summary>One character cell.</summary>
    public struct VtCell
    {
        /// <summary>Unicode code point; 0 = empty (draw as space); -1 = right half of a double-width character.</summary>
        public int Rune;
        /// <summary>Colours as 0xRRGGBB, or -1 = default foreground / default background.</summary>
        public int Fg, Bg;
        /// <summary>bit 0 bold, 1 dim, 2 italic, 3 underline, 4 inverse, 5 wide (left half), 6 strikethrough.</summary>
        public byte Flags;
    }

    public sealed class VtScreen
    {
        public const int FlagBold = 1, FlagDim = 2, FlagItalic = 4, FlagUnderline = 8, FlagInverse = 16, FlagWide = 32, FlagStrike = 64;

        // ------------------------------------------------------------------ state

        int cols, rows;
        VtCell[][] main, alt, cur;      // cur == main or alt
        bool altActive;
        VtCell[] blankLine;             // returned for out-of-range Line(y)

        // scrollback ring
        readonly int sbLimit;
        VtCell[][] sb;
        int sbHead, sbCount;

        // cursor + attributes
        int cx, cy;
        bool wrapPending;
        int fg = -1, bg = -1;
        byte flags;
        int top, bot;                   // scroll region, inclusive, 0-based
        bool[] tabs;

        // charsets: false = ASCII, true = DEC special graphics
        bool g0Gfx, g1Gfx, glIsG1;

        // modes
        bool insertMode, originMode, autoWrap = true, cursorVisible = true, appCursor, appKeypad, bracketedPaste, lnm;

        struct Saved
        {
            public bool Valid;
            public int X, Y, Fg, Bg;
            public byte Flags;
            public bool G0, G1, GlIsG1, Origin, WrapPending;
        }
        Saved savedMain, savedAlt;

        int lastRune;                   // for REP
        long version;
        string title = "";

        // parser
        enum St { Ground, Esc, Csi, Osc, OscEsc, Str, StrEsc }
        St state;
        int utfNeed, utfCp, utfLo, utfHi;
        byte escInter;
        const int MaxParams = 32;
        readonly int[] prm = new int[MaxParams];
        readonly bool[] prmSub = new bool[MaxParams];
        int nprm, curPrm;
        bool nextSub, csiBad;
        byte csiPrefix, csiInter;
        const int MaxOsc = 4096;
        readonly byte[] oscBuf = new byte[MaxOsc];
        int oscLen;

        // ------------------------------------------------------------------ public API

        public VtScreen(int cols, int rows, int scrollback = 5000)
        {
            this.cols = Math.Max(1, cols);
            this.rows = Math.Max(1, rows);
            sbLimit = Math.Max(0, scrollback);
            sb = new VtCell[sbLimit][];
            Init();
        }

        public int Cols { get { return cols; } }
        public int Rows { get { return rows; } }
        public int CursorX { get { return cx; } }
        public int CursorY { get { return cy; } }
        public bool CursorVisible { get { return cursorVisible; } }
        public int ScrollbackCount { get { return sbCount; } }
        public long Version { get { return version; } }
        public bool AppCursorKeys { get { return appCursor; } }
        public bool AppKeypad { get { return appKeypad; } }
        public bool BracketedPaste { get { return bracketedPaste; } }
        public bool AltScreen { get { return altActive; } }
        public string Title { get { return title; } }
        public event Action<byte[]> Reply;

        /// <summary>Line y: 0..Rows-1 = visible screen; negative = scrollback (-1 is the line just above the screen).
        /// Returns the internal array (length >= Cols); do not modify.</summary>
        public VtCell[] Line(int y)
        {
            if (y >= 0) return y < rows ? cur[y] : blankLine;
            int idx = sbCount + y;
            if (idx < 0) return blankLine;
            int slot = (sbHead + idx) % sbLimit;
            VtCell[] l = sb[slot];
            if (l.Length < cols) { l = FitLine(l, cols); sb[slot] = l; }
            return l;
        }

        public void Reset()
        {
            Init();
            version++;
        }

        public void Write(byte[] data, int offset, int count)
        {
            if (data == null || count <= 0) return;
            int end = offset + count;
            for (int i = offset; i < end; i++) Feed(data[i]);
            version++;
        }

        public void Resize(int newCols, int newRows)
        {
            newCols = Math.Max(1, newCols);
            newRows = Math.Max(1, newRows);
            if (newCols == cols && newRows == rows) return;

            int mainY = altActive ? savedMain.Y : cy;
            int altY = altActive ? cy : 0;
            main = ResizeBuf(main, true, ref mainY, newCols, newRows);
            alt = ResizeBuf(alt, false, ref altY, newCols, newRows);

            bool[] nt = new bool[newCols];
            for (int i = 0; i < newCols; i++) nt[i] = i < tabs.Length ? tabs[i] : (i % 8 == 0 && i > 0);
            tabs = nt;

            cols = newCols; rows = newRows;
            cur = altActive ? alt : main;
            if (altActive) { cy = altY; savedMain.Y = mainY; } else cy = mainY;
            cy = Clamp(cy, 0, rows - 1);
            cx = Clamp(cx, 0, cols - 1);
            wrapPending = false;
            ClampSaved(ref savedMain);
            ClampSaved(ref savedAlt);
            top = 0; bot = rows - 1;
            blankLine = NewLine(cols, -1);
            version++;
        }

        /// <summary>wcwidth-like: 0 for combining/zero-width, 2 for East Asian wide/fullwidth and common emoji, else 1.</summary>
        public static int CharWidth(int cp)
        {
            if (cp < 0x300) return 1;
            if (InTable(ZeroWidth, cp)) return 0;
            if (cp < 0x1100) return 1;
            return InTable(Wide, cp) ? 2 : 1;
        }

        // ------------------------------------------------------------------ init / buffers

        void Init()
        {
            main = NewBuf(cols, rows);
            alt = NewBuf(cols, rows);
            cur = main; altActive = false;
            blankLine = NewLine(cols, -1);
            for (int i = 0; i < sb.Length; i++) sb[i] = null;
            sbHead = 0; sbCount = 0;
            cx = 0; cy = 0; wrapPending = false;
            fg = -1; bg = -1; flags = 0;
            top = 0; bot = rows - 1;
            tabs = new bool[cols];
            for (int i = 8; i < cols; i += 8) tabs[i] = true;
            g0Gfx = false; g1Gfx = false; glIsG1 = false;
            insertMode = false; originMode = false; autoWrap = true; cursorVisible = true;
            appCursor = false; appKeypad = false; bracketedPaste = false; lnm = false;
            savedMain = new Saved(); savedAlt = new Saved();
            lastRune = 0;
            title = "";
            state = St.Ground; utfNeed = 0; oscLen = 0;
        }

        static VtCell[] NewLine(int n, int bgc)
        {
            VtCell[] l = new VtCell[n];
            Fill(l, 0, n, bgc);
            return l;
        }

        static VtCell[][] NewBuf(int c, int r)
        {
            VtCell[][] b = new VtCell[r][];
            for (int i = 0; i < r; i++) b[i] = NewLine(c, -1);
            return b;
        }

        static void Fill(VtCell[] line, int a, int b, int bgc)
        {
            VtCell c; c.Rune = 0; c.Fg = -1; c.Bg = bgc; c.Flags = 0;
            for (int i = a; i < b; i++) line[i] = c;
        }

        static VtCell[] FitLine(VtCell[] l, int n)
        {
            VtCell[] r = new VtCell[n];
            int keep = l == null ? 0 : Math.Min(l.Length, n);
            if (keep > 0) Array.Copy(l, r, keep);
            Fill(r, keep, n, -1);
            if (keep > 0 && l.Length > n && (r[n - 1].Flags & FlagWide) != 0)
            {
                r[n - 1].Rune = 0;
                r[n - 1].Flags = (byte)(r[n - 1].Flags & ~FlagWide);
            }
            return r;
        }

        static bool IsBlank(VtCell[] l)
        {
            for (int i = 0; i < l.Length; i++)
                if ((l[i].Rune != 0 && l[i].Rune != ' ') || l[i].Bg != -1) return false;
            return true;
        }

        VtCell[][] ResizeBuf(VtCell[][] buf, bool isMain, ref int y, int nc, int nr)
        {
            List<VtCell[]> list = new List<VtCell[]>(buf);
            y = Clamp(y, 0, list.Count - 1);
            // shrinking: first drop blank lines below the cursor, then push lines off the top
            while (list.Count > nr && list.Count - 1 > y && IsBlank(list[list.Count - 1])) list.RemoveAt(list.Count - 1);
            while (list.Count > nr)
            {
                if (y > 0)
                {
                    VtCell[] l = list[0];
                    list.RemoveAt(0);
                    if (isMain) SbPush(l);
                    y--;
                }
                else list.RemoveAt(list.Count - 1);
            }
            // growing: pull lines back out of scrollback, else add blank lines at the bottom
            while (list.Count < nr)
            {
                if (isMain && sbCount > 0) { list.Insert(0, SbPop()); y++; }
                else list.Add(null);
            }
            for (int i = 0; i < list.Count; i++)
                if (list[i] == null || list[i].Length != nc) list[i] = FitLine(list[i], nc);
            return list.ToArray();
        }

        void ClampSaved(ref Saved s)
        {
            s.X = Clamp(s.X, 0, cols - 1);
            s.Y = Clamp(s.Y, 0, rows - 1);
            s.WrapPending = false;
        }

        /// <summary>Appends to scrollback. Returns an array that may be recycled (the evicted line), or null.</summary>
        VtCell[] SbPush(VtCell[] l)
        {
            if (sbLimit == 0) return l;
            if (sbCount < sbLimit)
            {
                sb[(sbHead + sbCount) % sbLimit] = l;
                sbCount++;
                return null;
            }
            VtCell[] ev = sb[sbHead];
            sb[sbHead] = l;
            sbHead = (sbHead + 1) % sbLimit;
            return ev;
        }

        VtCell[] SbPop()
        {
            int slot = (sbHead + sbCount - 1) % sbLimit;
            VtCell[] l = sb[slot];
            sb[slot] = null;
            sbCount--;
            return l;
        }

        void ClearScrollback()
        {
            for (int i = 0; i < sb.Length; i++) sb[i] = null;
            sbHead = 0; sbCount = 0;
        }

        static int Clamp(int v, int lo, int hi) { return v < lo ? lo : (v > hi ? hi : v); }

        // ------------------------------------------------------------------ screen operations

        void ScrollUp(int t, int b, int n, bool save)
        {
            int h = b - t + 1;
            if (n > h) n = h;
            bool keep = save && !altActive && t == 0 && b == rows - 1 && sbLimit > 0;
            for (int k = 0; k < n; k++)
            {
                VtCell[] l = cur[t];
                if (b > t) Array.Copy(cur, t + 1, cur, t, b - t);
                if (keep)
                {
                    l = SbPush(l);
                    if (l == null || l.Length != cols) l = new VtCell[cols];
                }
                Fill(l, 0, cols, bg);
                cur[b] = l;
            }
        }

        void ScrollDown(int t, int b, int n)
        {
            int h = b - t + 1;
            if (n > h) n = h;
            for (int k = 0; k < n; k++)
            {
                VtCell[] l = cur[b];
                if (b > t) Array.Copy(cur, t, cur, t + 1, b - t);
                Fill(l, 0, cols, bg);
                cur[t] = l;
            }
        }

        void Index()
        {
            if (cy == bot) ScrollUp(top, bot, 1, true);
            else if (cy < rows - 1) cy++;
        }

        void ReverseIndex()
        {
            if (cy == top) ScrollDown(top, bot, 1);
            else if (cy > 0) cy--;
        }

        void LineFeed()
        {
            wrapPending = false;
            Index();
            if (lnm) cx = 0;
        }

        /// <summary>Erase [a,b) on a line with the current background, splitting wide pairs at the edges.</summary>
        void Erase(VtCell[] line, int a, int b)
        {
            if (a < 0) a = 0;
            if (b > cols) b = cols;
            if (a >= b) return;
            if (a > 0 && line[a].Rune == -1)
            {
                line[a - 1].Rune = 0;
                line[a - 1].Flags = (byte)(line[a - 1].Flags & ~FlagWide);
            }
            if (b < cols && line[b].Rune == -1) line[b].Rune = 0;
            Fill(line, a, b, bg);
        }

        /// <summary>After shifting cells: turn orphaned halves of wide characters into blanks.</summary>
        void Sanitize(VtCell[] line)
        {
            for (int i = 0; i < cols; i++)
            {
                if ((line[i].Flags & FlagWide) != 0)
                {
                    if (i + 1 >= cols || line[i + 1].Rune != -1)
                    {
                        line[i].Rune = 0;
                        line[i].Flags = (byte)(line[i].Flags & ~FlagWide);
                    }
                }
                else if (line[i].Rune == -1)
                {
                    if (i == 0 || (line[i - 1].Flags & FlagWide) == 0) line[i].Rune = 0;
                }
            }
        }

        void InsertCells(int n)
        {
            VtCell[] line = cur[cy];
            if (n > cols - cx) n = cols - cx;
            if (n <= 0) return;
            Array.Copy(line, cx, line, cx + n, cols - cx - n);
            Fill(line, cx, cx + n, bg);
            Sanitize(line);
        }

        void DeleteCells(int n)
        {
            VtCell[] line = cur[cy];
            if (n > cols - cx) n = cols - cx;
            if (n <= 0) return;
            Array.Copy(line, cx + n, line, cx, cols - cx - n);
            Fill(line, cols - n, cols, bg);
            Sanitize(line);
        }

        void EraseDisplay(int mode)
        {
            switch (mode)
            {
                case 0:
                    Erase(cur[cy], cx, cols);
                    for (int y = cy + 1; y < rows; y++) Fill(cur[y], 0, cols, bg);
                    break;
                case 1:
                    for (int y = 0; y < cy; y++) Fill(cur[y], 0, cols, bg);
                    Erase(cur[cy], 0, cx + 1);
                    break;
                case 2:
                    for (int y = 0; y < rows; y++) Fill(cur[y], 0, cols, bg);
                    break;
                case 3:
                    ClearScrollback();
                    return;
                default:
                    return;
            }
            wrapPending = false;
        }

        void EraseLine(int mode)
        {
            switch (mode)
            {
                case 0: Erase(cur[cy], cx, cols); break;
                case 1: Erase(cur[cy], 0, cx + 1); break;
                case 2: Fill(cur[cy], 0, cols, bg); break;
                default: return;
            }
            wrapPending = false;
        }

        void PrintCp(int cp)
        {
            if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) return;     // C1 controls / DEL: ignored
            if (cp >= 0x5f && cp <= 0x7e && (glIsG1 ? g1Gfx : g0Gfx)) cp = DecGfx[cp - 0x5f];
            int w = CharWidth(cp);
            if (w == 0) return;                                     // combining marks are dropped
            lastRune = cp;
            Put(cp, w);
        }

        void Put(int cp, int w)
        {
            if (wrapPending)
            {
                wrapPending = false;
                if (autoWrap) { cx = 0; Index(); }
            }
            if (w == 2 && cx > cols - 2)
            {
                if (cols < 2) return;
                if (autoWrap) { cx = 0; Index(); }
                else cx = cols - 2;
            }
            if (insertMode) InsertCells(w);
            VtCell[] line = cur[cy];
            if (line[cx].Rune == -1 && cx > 0)
            {
                line[cx - 1].Rune = 0;
                line[cx - 1].Flags = (byte)(line[cx - 1].Flags & ~FlagWide);
            }
            int last = cx + w - 1;
            if ((line[last].Flags & FlagWide) != 0 && last + 1 < cols) line[last + 1].Rune = 0;

            VtCell c; c.Rune = cp; c.Fg = fg; c.Bg = bg; c.Flags = flags;
            if (w == 2)
            {
                c.Flags = (byte)(flags | FlagWide);
                line[cx] = c;
                c.Rune = -1; c.Flags = flags;
                line[cx + 1] = c;
            }
            else line[cx] = c;

            cx += w;
            if (cx >= cols) { cx = cols - 1; wrapPending = autoWrap; }
        }

        void SetRow(int r)
        {
            if (originMode) cy = Clamp(r + top, top, bot);
            else cy = Clamp(r, 0, rows - 1);
            wrapPending = false;
        }

        void SetCol(int c)
        {
            cx = Clamp(c, 0, cols - 1);
            wrapPending = false;
        }

        void CursorUp(int n)
        {
            int lim = cy >= top ? top : 0;
            cy = Math.Max(lim, cy - n);
            wrapPending = false;
        }

        void CursorDown(int n)
        {
            int lim = cy <= bot ? bot : rows - 1;
            cy = Math.Min(lim, cy + n);
            wrapPending = false;
        }

        void Tab(int n)
        {
            for (; n > 0; n--)
            {
                int x = cx + 1;
                while (x < cols && !tabs[x]) x++;
                cx = Math.Min(x, cols - 1);
            }
        }

        void BackTab(int n)
        {
            wrapPending = false;
            for (; n > 0; n--)
            {
                int x = cx - 1;
                while (x > 0 && !tabs[x]) x--;
                cx = Math.Max(x, 0);
            }
        }

        void SaveCursor()
        {
            Saved s;
            s.Valid = true; s.X = cx; s.Y = cy; s.Fg = fg; s.Bg = bg; s.Flags = flags;
            s.G0 = g0Gfx; s.G1 = g1Gfx; s.GlIsG1 = glIsG1; s.Origin = originMode; s.WrapPending = wrapPending;
            if (altActive) savedAlt = s; else savedMain = s;
        }

        void RestoreCursor()
        {
            Saved s = altActive ? savedAlt : savedMain;
            if (!s.Valid)
            {
                cx = 0; cy = 0; fg = -1; bg = -1; flags = 0;
                g0Gfx = false; g1Gfx = false; glIsG1 = false; originMode = false; wrapPending = false;
                return;
            }
            cx = Clamp(s.X, 0, cols - 1); cy = Clamp(s.Y, 0, rows - 1);
            fg = s.Fg; bg = s.Bg; flags = s.Flags;
            g0Gfx = s.G0; g1Gfx = s.G1; glIsG1 = s.GlIsG1; originMode = s.Origin;
            wrapPending = s.WrapPending && cx == cols - 1;
        }

        void SwitchScreen(bool toAlt)
        {
            if (altActive == toAlt) return;
            altActive = toAlt;
            cur = toAlt ? alt : main;
            wrapPending = false;
        }

        void ClearActive()
        {
            for (int y = 0; y < rows; y++) Fill(cur[y], 0, cols, bg);
        }

        void SoftReset()
        {
            cursorVisible = true; originMode = false; insertMode = false; autoWrap = true;
            appCursor = false; appKeypad = false;
            top = 0; bot = rows - 1;
            fg = -1; bg = -1; flags = 0;
            g0Gfx = false; g1Gfx = false; glIsG1 = false;
            savedMain = new Saved(); savedAlt = new Saved();
            wrapPending = false;
        }

        void Send(string s)
        {
            Action<byte[]> h = Reply;
            if (h == null) return;
            byte[] b = new byte[s.Length];
            for (int i = 0; i < s.Length; i++) b[i] = (byte)s[i];
            h(b);
        }

        // ------------------------------------------------------------------ parser

        void Feed(byte b)
        {
            switch (state)
            {
                case St.Ground:
                    if (utfNeed > 0)
                    {
                        if (b >= utfLo && b <= utfHi)
                        {
                            utfCp = (utfCp << 6) | (b & 0x3f);
                            utfLo = 0x80; utfHi = 0xbf;
                            if (--utfNeed == 0) PrintCp(utfCp);
                            return;
                        }
                        utfNeed = 0;
                        PrintCp(0xFFFD);            // truncated sequence; then handle b afresh
                    }
                    if (b < 0x20) { Control(b); return; }
                    if (b < 0x7f) { PrintCp(b); return; }
                    if (b == 0x7f) return;
                    if (b >= 0xc2 && b <= 0xdf) { utfNeed = 1; utfCp = b & 0x1f; utfLo = 0x80; utfHi = 0xbf; }
                    else if (b >= 0xe0 && b <= 0xef)
                    {
                        utfNeed = 2; utfCp = b & 0x0f;
                        utfLo = b == 0xe0 ? 0xa0 : 0x80; utfHi = b == 0xed ? 0x9f : 0xbf;
                    }
                    else if (b >= 0xf0 && b <= 0xf4)
                    {
                        utfNeed = 3; utfCp = b & 0x07;
                        utfLo = b == 0xf0 ? 0x90 : 0x80; utfHi = b == 0xf4 ? 0x8f : 0xbf;
                    }
                    else PrintCp(0xFFFD);
                    return;

                case St.Esc:
                    if (b == 0x1b) { escInter = 0; return; }
                    if (b == 0x18 || b == 0x1a) { state = St.Ground; return; }
                    if (b < 0x20) { Control(b); return; }
                    if (b < 0x30) { if (escInter == 0) escInter = b; return; }
                    state = St.Ground;
                    if (b < 0x7f) EscDispatch(b);
                    return;

                case St.Csi:
                    if (b >= 0x30 && b <= 0x39)
                    {
                        if (curPrm < 0) curPrm = 0;
                        curPrm = curPrm * 10 + (b - 0x30);
                        if (curPrm > 65535) curPrm = 65535;
                        return;
                    }
                    if (b == 0x3b || b == 0x3a) { PushParam(); nextSub = b == 0x3a; return; }
                    if (b >= 0x40 && b <= 0x7e)
                    {
                        PushParam();
                        state = St.Ground;
                        if (!csiBad) CsiDispatch(b);
                        return;
                    }
                    if (b >= 0x3c && b <= 0x3f)
                    {
                        if (nprm == 0 && curPrm < 0 && csiPrefix == 0 && csiInter == 0) csiPrefix = b; else csiBad = true;
                        return;
                    }
                    if (b >= 0x20 && b <= 0x2f) { if (csiInter == 0) csiInter = b; else csiBad = true; return; }
                    if (b == 0x1b) { state = St.Esc; escInter = 0; return; }
                    if (b == 0x18 || b == 0x1a) { state = St.Ground; return; }
                    if (b < 0x20) { Control(b); return; }
                    return;                         // DEL and 8-bit bytes: ignored

                case St.Osc:
                    if (b == 0x07) { state = St.Ground; OscDispatch(); return; }
                    if (b == 0x1b) { state = St.OscEsc; return; }
                    if (b == 0x18 || b == 0x1a) { state = St.Ground; return; }
                    if (b < 0x20) return;
                    if (oscLen < MaxOsc) oscBuf[oscLen++] = b;
                    return;

                case St.OscEsc:
                    if (b == 0x5c) { state = St.Ground; OscDispatch(); return; }
                    state = St.Esc; escInter = 0;   // unterminated string: drop it, start a new escape
                    Feed(b);
                    return;

                case St.Str:
                    if (b == 0x07 || b == 0x18 || b == 0x1a) { state = St.Ground; return; }
                    if (b == 0x1b) state = St.StrEsc;
                    return;

                case St.StrEsc:
                    if (b == 0x5c) { state = St.Ground; return; }
                    state = St.Esc; escInter = 0;
                    Feed(b);
                    return;
            }
        }

        void PushParam()
        {
            if (nprm < MaxParams)
            {
                prm[nprm] = curPrm;
                prmSub[nprm] = nextSub;
                nprm++;
            }
            curPrm = -1;
            nextSub = false;
        }

        void Control(byte b)
        {
            switch (b)
            {
                case 0x08: wrapPending = false; if (cx > 0) cx--; break;
                case 0x09: Tab(1); break;
                case 0x0a: case 0x0b: case 0x0c: LineFeed(); break;
                case 0x0d: cx = 0; wrapPending = false; break;
                case 0x0e: glIsG1 = true; break;
                case 0x0f: glIsG1 = false; break;
                case 0x1b: state = St.Esc; escInter = 0; break;
                default: break;                     // BEL, NUL and the rest: nothing to do
            }
        }

        void EscDispatch(byte f)
        {
            if (escInter != 0)
            {
                switch (escInter)
                {
                    case 0x28: g0Gfx = f == 0x30; break;                        // ESC ( X
                    case 0x29: g1Gfx = f == 0x30; break;                        // ESC ) X
                    case 0x23:                                                  // ESC # 8  DECALN
                        if (f == 0x38)
                        {
                            for (int y = 0; y < rows; y++)
                            {
                                VtCell[] l = cur[y];
                                Fill(l, 0, cols, -1);
                                for (int x = 0; x < cols; x++) l[x].Rune = 'E';
                            }
                            top = 0; bot = rows - 1; cx = 0; cy = 0; wrapPending = false;
                        }
                        break;
                    default: break;
                }
                return;
            }
            switch (f)
            {
                case 0x5b:                                                      // [  CSI
                    state = St.Csi; nprm = 0; curPrm = -1; nextSub = false; csiBad = false; csiPrefix = 0; csiInter = 0;
                    break;
                case 0x5d: state = St.Osc; oscLen = 0; break;                   // ]  OSC
                case 0x50: case 0x5f: case 0x5e: case 0x58: state = St.Str; break; // P _ ^ X : DCS APC PM SOS
                case 0x37: SaveCursor(); break;                                 // 7  DECSC
                case 0x38: RestoreCursor(); break;                              // 8  DECRC
                case 0x44: wrapPending = false; Index(); break;                 // D  IND
                case 0x45: wrapPending = false; cx = 0; Index(); break;         // E  NEL
                case 0x48: tabs[cx] = true; break;                              // H  HTS
                case 0x4d: wrapPending = false; ReverseIndex(); break;          // M  RI
                case 0x63: Init(); break;                                       // c  RIS
                case 0x3d: appKeypad = true; break;                             // =  DECKPAM
                case 0x3e: appKeypad = false; break;                            // >  DECKPNM
                default: break;
            }
        }

        int P(int i, int def) { return i < nprm && prm[i] > 0 ? prm[i] : def; }
        int P0(int i) { return i < nprm && prm[i] > 0 ? prm[i] : 0; }

        void CsiDispatch(byte fb)
        {
            char f = (char)fb;
            if (csiInter != 0)
            {
                if (csiInter == 0x21 && f == 'p' && csiPrefix == 0) SoftReset();            // DECSTR
                else if (csiInter == 0x24 && f == 'p' && csiPrefix == 0x3f)                 // DECRQM
                {
                    int m = P0(0);
                    Send("\u001b[?" + m + ";" + DecModeState(m) + "$y");
                }
                return;                                                                     // DECSCUSR etc.: ignored
            }
            if (csiPrefix == 0x3f)
            {
                switch (f)
                {
                    case 'h': for (int i = 0; i < nprm; i++) SetDecMode(P0(i), true); break;
                    case 'l': for (int i = 0; i < nprm; i++) SetDecMode(P0(i), false); break;
                    case 'J': EraseDisplay(P0(0)); break;
                    case 'K': EraseLine(P0(0)); break;
                    case 'n':
                        if (P0(0) == 6) Send("\u001b[?" + (cy + 1 - (originMode ? top : 0)) + ";" + (cx + 1) + "R");
                        break;
                }
                return;
            }
            if (csiPrefix == 0x3e)
            {
                if (f == 'c' && P0(0) == 0) Send("\u001b[>0;276;0c");
                return;
            }
            if (csiPrefix != 0) return;

            switch (f)
            {
                case 'A': CursorUp(P(0, 1)); break;
                case 'B': case 'e': CursorDown(P(0, 1)); break;
                case 'C': case 'a': SetCol(Math.Min(cols - 1, cx + P(0, 1))); break;
                case 'D': SetCol(Math.Max(0, cx - P(0, 1))); break;
                case 'E': CursorDown(P(0, 1)); cx = 0; break;
                case 'F': CursorUp(P(0, 1)); cx = 0; break;
                case 'G': case '`': SetCol(P(0, 1) - 1); break;
                case 'd': SetRow(P(0, 1) - 1); break;
                case 'H': case 'f': SetRow(P(0, 1) - 1); SetCol(P(1, 1) - 1); break;
                case 'I': Tab(P(0, 1)); break;
                case 'Z': BackTab(P(0, 1)); break;
                case 'J': EraseDisplay(P0(0)); break;
                case 'K': EraseLine(P0(0)); break;
                case 'L':
                    if (cy >= top && cy <= bot) { ScrollDown(cy, bot, P(0, 1)); cx = 0; wrapPending = false; }
                    break;
                case 'M':
                    if (cy >= top && cy <= bot) { ScrollUp(cy, bot, P(0, 1), false); cx = 0; wrapPending = false; }
                    break;
                case '@': wrapPending = false; InsertCells(P(0, 1)); break;
                case 'P': wrapPending = false; DeleteCells(P(0, 1)); break;
                case 'X': wrapPending = false; Erase(cur[cy], cx, Math.Min(cols, cx + P(0, 1))); break;
                case 'S': ScrollUp(top, bot, P(0, 1), true); break;
                case 'T': if (nprm <= 1) ScrollDown(top, bot, P(0, 1)); break;
                case 'b':
                    if (lastRune != 0)
                    {
                        int n = Math.Min(P(0, 1), cols * rows);
                        int w = CharWidth(lastRune);
                        for (int i = 0; i < n; i++) Put(lastRune, w);
                    }
                    break;
                case 'c': if (P0(0) == 0) Send("\u001b[?1;2c"); break;
                case 'n':
                    if (P0(0) == 5) Send("\u001b[0n");
                    else if (P0(0) == 6) Send("\u001b[" + (cy + 1 - (originMode ? top : 0)) + ";" + (cx + 1) + "R");
                    break;
                case 'g':
                    if (P0(0) == 0) tabs[cx] = false;
                    else if (P0(0) == 3) for (int i = 0; i < cols; i++) tabs[i] = false;
                    break;
                case 'h': for (int i = 0; i < nprm; i++) SetAnsiMode(P0(i), true); break;
                case 'l': for (int i = 0; i < nprm; i++) SetAnsiMode(P0(i), false); break;
                case 'm': Sgr(); break;
                case 'r':
                    {
                        int t = P(0, 1), b = Math.Min(P(1, rows), rows);
                        if (t < b)
                        {
                            top = t - 1; bot = b - 1;
                            cx = 0; cy = originMode ? top : 0; wrapPending = false;
                        }
                    }
                    break;
                case 's': if (nprm == 1 && prm[0] < 0) SaveCursor(); break;
                case 'u': if (nprm == 1 && prm[0] < 0) RestoreCursor(); break;
                default: break;                     // 't' window ops, 'q', and anything unknown: ignored
            }
        }

        void SetAnsiMode(int m, bool on)
        {
            if (m == 4) insertMode = on;
            else if (m == 20) lnm = on;
        }

        int DecModeState(int m)
        {
            switch (m)
            {
                case 1: return appCursor ? 1 : 2;
                case 6: return originMode ? 1 : 2;
                case 7: return autoWrap ? 1 : 2;
                case 25: return cursorVisible ? 1 : 2;
                case 47: case 1047: case 1049: return altActive ? 1 : 2;
                case 2004: return bracketedPaste ? 1 : 2;
                default: return 0;
            }
        }

        void SetDecMode(int m, bool on)
        {
            switch (m)
            {
                case 1: appCursor = on; break;
                case 6: originMode = on; cx = 0; cy = on ? top : 0; wrapPending = false; break;
                case 7: autoWrap = on; if (!on) wrapPending = false; break;
                case 25: cursorVisible = on; break;
                case 66: appKeypad = on; break;
                case 47: SwitchScreen(on); break;
                case 1047:
                    if (on) SwitchScreen(true);
                    else if (altActive) { ClearActive(); SwitchScreen(false); }
                    break;
                case 1048: if (on) SaveCursor(); else RestoreCursor(); break;
                case 1049:
                    if (on)
                    {
                        if (!altActive) SaveCursor();
                        SwitchScreen(true);
                        ClearActive();
                    }
                    else
                    {
                        SwitchScreen(false);
                        RestoreCursor();
                    }
                    break;
                case 2004: bracketedPaste = on; break;
                default: break;                     // ?12 blink, mouse modes ?1000-?1006, ?2026 ...: accepted, ignored
            }
        }

        static int Byte255(int v) { return v < 0 ? 0 : (v > 255 ? 255 : v); }

        void Sgr()
        {
            for (int i = 0; i < nprm; i++)
            {
                if (prmSub[i]) continue;            // sub-parameters are consumed by their owner
                int p = prm[i] < 0 ? 0 : prm[i];
                int nsub = 0;
                while (i + 1 + nsub < nprm && prmSub[i + 1 + nsub]) nsub++;

                if (p >= 30 && p <= 37) { fg = (int)Pal[p - 30]; continue; }
                if (p >= 40 && p <= 47) { bg = (int)Pal[p - 40]; continue; }
                if (p >= 90 && p <= 97) { fg = (int)Pal[p - 90 + 8]; continue; }
                if (p >= 100 && p <= 107) { bg = (int)Pal[p - 100 + 8]; continue; }
                switch (p)
                {
                    case 0: fg = -1; bg = -1; flags = 0; break;
                    case 1: flags |= FlagBold; break;
                    case 2: flags |= FlagDim; break;
                    case 3: flags |= FlagItalic; break;
                    case 4:
                        if (nsub > 0 && prm[i + 1] == 0) flags = (byte)(flags & ~FlagUnderline);
                        else flags |= FlagUnderline;
                        break;
                    case 7: flags |= FlagInverse; break;
                    case 9: flags |= FlagStrike; break;
                    case 21: flags |= FlagUnderline; break;
                    case 22: flags = (byte)(flags & ~(FlagBold | FlagDim)); break;
                    case 23: flags = (byte)(flags & ~FlagItalic); break;
                    case 24: flags = (byte)(flags & ~FlagUnderline); break;
                    case 27: flags = (byte)(flags & ~FlagInverse); break;
                    case 29: flags = (byte)(flags & ~FlagStrike); break;
                    case 39: fg = -1; break;
                    case 49: bg = -1; break;
                    case 38:
                    case 48:
                    case 58:
                        {
                            int color = -2;
                            if (nsub > 0)
                            {
                                int mode = prm[i + 1];
                                if (mode == 5 && nsub >= 2) color = (int)Pal[Byte255(prm[i + 2])];
                                else if (mode == 2 && nsub >= 5)        // 38:2:<colourspace>:r:g:b
                                    color = (Byte255(prm[i + 3]) << 16) | (Byte255(prm[i + 4]) << 8) | Byte255(prm[i + 5]);
                                else if (mode == 2 && nsub == 4)        // 38:2:r:g:b
                                    color = (Byte255(prm[i + 2]) << 16) | (Byte255(prm[i + 3]) << 8) | Byte255(prm[i + 4]);
                            }
                            else if (i + 1 < nprm)
                            {
                                int mode = prm[i + 1];
                                if (mode == 5)
                                {
                                    if (i + 2 < nprm) color = (int)Pal[Byte255(prm[i + 2])];
                                    i += 2;
                                }
                                else if (mode == 2)
                                {
                                    if (i + 4 < nprm)
                                        color = (Byte255(prm[i + 2]) << 16) | (Byte255(prm[i + 3]) << 8) | Byte255(prm[i + 4]);
                                    i += 4;
                                }
                                else i += 1;
                            }
                            if (color != -2)
                            {
                                if (p == 38) fg = color;
                                else if (p == 48) bg = color;
                            }
                        }
                        break;
                    default: break;                 // blink, conceal, fonts, ...: ignored
                }
            }
        }

        void OscDispatch()
        {
            int semi = -1, num = 0;
            for (int i = 0; i < oscLen; i++)
            {
                byte b = oscBuf[i];
                if (b == 0x3b) { semi = i; break; }
                if (b < 0x30 || b > 0x39 || i > 5) return;
                num = num * 10 + (b - 0x30);
            }
            if (semi <= 0) return;
            if (num == 0 || num == 1 || num == 2)
                title = Encoding.UTF8.GetString(oscBuf, semi + 1, oscLen - semi - 1);
        }

        // ------------------------------------------------------------------ keyboard

        static readonly byte[] NoBytes = new byte[0];

        static byte[] Ascii(string s)
        {
            byte[] b = new byte[s.Length];
            for (int i = 0; i < s.Length; i++) b[i] = (byte)s[i];
            return b;
        }

        static byte[] AltPrefix(bool alt, string s) { return Ascii(alt ? "\u001b" + s : s); }

        byte[] CursorKey(char final, int mod)
        {
            if (mod == 1) return Ascii((appCursor ? "\u001bO" : "\u001b[") + final);
            return Ascii("\u001b[1;" + mod + final);
        }

        static byte[] TildeKey(int n, int mod)
        {
            if (mod == 1) return Ascii("\u001b[" + n + "~");
            return Ascii("\u001b[" + n + ";" + mod + "~");
        }

        static byte[] Pf(char final, int mod)
        {
            if (mod == 1) return Ascii("\u001bO" + final);
            return Ascii("\u001b[1;" + mod + final);
        }

        /// <summary>Bytes for a key press (xterm conventions). key = a key name, or null/"" when ch is given.</summary>
        public byte[] EncodeKey(string key, int ch, bool ctrl, bool alt, bool shift)
        {
            int mod = 1 + (shift ? 1 : 0) + (alt ? 2 : 0) + (ctrl ? 4 : 0);
            if (!string.IsNullOrEmpty(key))
            {
                switch (key)
                {
                    case "Enter": return AltPrefix(alt, "\r");
                    case "Backspace": return AltPrefix(alt, ctrl ? "\b" : "\u007f");
                    case "Tab": return shift ? Ascii("\u001b[Z") : AltPrefix(alt, "\t");
                    case "Escape": return AltPrefix(alt, "\u001b");
                    case "Up": return CursorKey('A', mod);
                    case "Down": return CursorKey('B', mod);
                    case "Right": return CursorKey('C', mod);
                    case "Left": return CursorKey('D', mod);
                    case "Home": return CursorKey('H', mod);
                    case "End": return CursorKey('F', mod);
                    case "Insert": return TildeKey(2, mod);
                    case "Delete": return TildeKey(3, mod);
                    case "PageUp": return TildeKey(5, mod);
                    case "PageDown": return TildeKey(6, mod);
                    case "F1": return Pf('P', mod);
                    case "F2": return Pf('Q', mod);
                    case "F3": return Pf('R', mod);
                    case "F4": return Pf('S', mod);
                    case "F5": return TildeKey(15, mod);
                    case "F6": return TildeKey(17, mod);
                    case "F7": return TildeKey(18, mod);
                    case "F8": return TildeKey(19, mod);
                    case "F9": return TildeKey(20, mod);
                    case "F10": return TildeKey(21, mod);
                    case "F11": return TildeKey(23, mod);
                    case "F12": return TildeKey(24, mod);
                }
                if (ch <= 0) return NoBytes;        // unknown key name without a character
            }

            int c = ch;
            bool ok = c > 0;
            if (ctrl)
            {
                if (c >= 'a' && c <= 'z') c -= 0x60;
                else if (c >= '@' && c <= '_') c -= 0x40;
                else if (c == ' ' || c == '2') { c = 0; ok = true; }
                else if (c >= '3' && c <= '7') c = 0x1b + (c - '3');
                else if (c == '8' || c == '?') c = 0x7f;
                else if (c == '/') c = 0x1f;
                if (c == 0) ok = true;
            }
            if (!ok || c > 0x10FFFF || (c >= 0xD800 && c <= 0xDFFF)) return NoBytes;

            byte[] buf = new byte[5];
            int n = 0;
            if (alt) buf[n++] = 0x1b;
            if (c < 0x80) buf[n++] = (byte)c;
            else if (c < 0x800)
            {
                buf[n++] = (byte)(0xc0 | (c >> 6));
                buf[n++] = (byte)(0x80 | (c & 0x3f));
            }
            else if (c < 0x10000)
            {
                buf[n++] = (byte)(0xe0 | (c >> 12));
                buf[n++] = (byte)(0x80 | ((c >> 6) & 0x3f));
                buf[n++] = (byte)(0x80 | (c & 0x3f));
            }
            else
            {
                buf[n++] = (byte)(0xf0 | (c >> 18));
                buf[n++] = (byte)(0x80 | ((c >> 12) & 0x3f));
                buf[n++] = (byte)(0x80 | ((c >> 6) & 0x3f));
                buf[n++] = (byte)(0x80 | (c & 0x3f));
            }
            byte[] r = new byte[n];
            Array.Copy(buf, r, n);
            return r;
        }

        /// <summary>Bytes for pasted text: newlines become CR; wrapped in ESC[200~ / ESC[201~ when BracketedPaste.</summary>
        public byte[] EncodePaste(string text)
        {
            if (text == null) text = "";
            text = text.Replace("\r\n", "\r").Replace('\n', '\r');
            if (!bracketedPaste) return Encoding.UTF8.GetBytes(text);
            text = text.Replace("\u001b[201~", "");     // the paste must not be able to end the bracket itself
            return Encoding.UTF8.GetBytes("\u001b[200~" + text + "\u001b[201~");
        }

        // ------------------------------------------------------------------ tables

        static readonly uint[] Pal = BuildPalette();

        /// <summary>The xterm 256-colour table as 0xRRGGBB (first 16: a dark-theme set).</summary>
        public static uint[] Palette256 { get { return Pal; } }

        static uint[] BuildPalette()
        {
            uint[] p = new uint[256];
            uint[] basic =
            {
                0x1b1d23, 0xe06c75, 0x98c379, 0xe5c07b, 0x61afef, 0xc678dd, 0x56b6c2, 0xc8ccd4,
                0x5c6370, 0xff7b86, 0xb5e890, 0xffd68a, 0x82c4ff, 0xe29bf7, 0x7fdbe6, 0xffffff
            };
            for (int i = 0; i < 16; i++) p[i] = basic[i];
            int[] lv = { 0, 95, 135, 175, 215, 255 };
            for (int i = 0; i < 216; i++)
                p[16 + i] = (uint)((lv[i / 36] << 16) | (lv[(i / 6) % 6] << 8) | lv[i % 6]);
            for (int i = 0; i < 24; i++)
            {
                int v = 8 + 10 * i;
                p[232 + i] = (uint)((v << 16) | (v << 8) | v);
            }
            return p;
        }

        // DEC special graphics, for 0x5f..0x7e
        static readonly int[] DecGfx =
        {
            0x0020,
            0x25C6, 0x2592, 0x2409, 0x240C, 0x240D, 0x240A, 0x00B0, 0x00B1, 0x2424, 0x240B, 0x2518, 0x2510, 0x250C, 0x2514, 0x253C, 0x23BA,
            0x23BB, 0x2500, 0x23BC, 0x23BD, 0x251C, 0x2524, 0x2534, 0x252C, 0x2502, 0x2264, 0x2265, 0x03C0, 0x2260, 0x00A3, 0x00B7
        };

        static bool InTable(int[] t, int cp)
        {
            int lo = 0, hi = t.Length / 2 - 1;
            if (cp < t[0] || cp > t[t.Length - 1]) return false;
            while (lo <= hi)
            {
                int mid = (lo + hi) >> 1;
                if (cp < t[mid * 2]) hi = mid - 1;
                else if (cp > t[mid * 2 + 1]) lo = mid + 1;
                else return true;
            }
            return false;
        }

        // sorted [first,last] pairs
        static readonly int[] ZeroWidth =
        {
            0x0300, 0x036F, 0x0483, 0x0489, 0x0591, 0x05BD, 0x05BF, 0x05BF, 0x05C1, 0x05C2, 0x05C4, 0x05C5, 0x05C7, 0x05C7,
            0x0610, 0x061A, 0x064B, 0x065F, 0x0670, 0x0670, 0x06D6, 0x06DC, 0x06DF, 0x06E4, 0x06E7, 0x06E8, 0x06EA, 0x06ED,
            0x0711, 0x0711, 0x0730, 0x074A, 0x07A6, 0x07B0, 0x07EB, 0x07F3, 0x0816, 0x0819, 0x081B, 0x0823, 0x0825, 0x0827,
            0x0829, 0x082D, 0x0859, 0x085B, 0x08D3, 0x08E1, 0x08E3, 0x0902, 0x093A, 0x093A, 0x093C, 0x093C, 0x0941, 0x0948,
            0x094D, 0x094D, 0x0951, 0x0957, 0x0962, 0x0963, 0x0981, 0x0981, 0x09BC, 0x09BC, 0x09C1, 0x09C4, 0x09CD, 0x09CD,
            0x0A01, 0x0A02, 0x0A3C, 0x0A3C, 0x0A41, 0x0A42, 0x0A47, 0x0A48, 0x0A4B, 0x0A4D, 0x0A70, 0x0A71, 0x0A81, 0x0A82,
            0x0ABC, 0x0ABC, 0x0AC1, 0x0AC5, 0x0AC7, 0x0AC8, 0x0ACD, 0x0ACD, 0x0B01, 0x0B01, 0x0B3C, 0x0B3C, 0x0B3F, 0x0B3F,
            0x0B41, 0x0B44, 0x0B4D, 0x0B4D, 0x0B82, 0x0B82, 0x0BC0, 0x0BC0, 0x0BCD, 0x0BCD, 0x0C3E, 0x0C40, 0x0C46, 0x0C48,
            0x0C4A, 0x0C4D, 0x0CBC, 0x0CBC, 0x0CCC, 0x0CCD, 0x0D41, 0x0D44, 0x0D4D, 0x0D4D, 0x0DCA, 0x0DCA, 0x0DD2, 0x0DD4,
            0x0DD6, 0x0DD6, 0x0E31, 0x0E31, 0x0E34, 0x0E3A, 0x0E47, 0x0E4E, 0x0EB1, 0x0EB1, 0x0EB4, 0x0EBC, 0x0EC8, 0x0ECD,
            0x0F18, 0x0F19, 0x0F35, 0x0F35, 0x0F37, 0x0F37, 0x0F39, 0x0F39, 0x0F71, 0x0F7E, 0x0F80, 0x0F84, 0x0F86, 0x0F87,
            0x0F8D, 0x0FBC, 0x0FC6, 0x0FC6, 0x102D, 0x1030, 0x1032, 0x1037, 0x1039, 0x103A, 0x103D, 0x103E, 0x1058, 0x1059,
            0x1160, 0x11FF, 0x135D, 0x135F, 0x1712, 0x1714, 0x1732, 0x1734, 0x1752, 0x1753, 0x1772, 0x1773, 0x17B4, 0x17B5,
            0x17B7, 0x17BD, 0x17C6, 0x17C6, 0x17C9, 0x17D3, 0x17DD, 0x17DD, 0x180B, 0x180E, 0x18A9, 0x18A9, 0x1920, 0x1922,
            0x1927, 0x1928, 0x1932, 0x1932, 0x1939, 0x193B, 0x1A17, 0x1A18, 0x1A56, 0x1A56, 0x1A58, 0x1A5E, 0x1A60, 0x1A60,
            0x1A62, 0x1A62, 0x1A65, 0x1A6C, 0x1A73, 0x1A7F, 0x1AB0, 0x1AFF, 0x1B00, 0x1B03, 0x1B34, 0x1B34, 0x1B36, 0x1B3A,
            0x1B3C, 0x1B3C, 0x1B42, 0x1B42, 0x1B6B, 0x1B73, 0x1DC0, 0x1DFF, 0x200B, 0x200F, 0x2028, 0x202E, 0x2060, 0x2064,
            0x2066, 0x206F, 0x20D0, 0x20F0, 0x2CEF, 0x2CF1, 0x2D7F, 0x2D7F, 0x2DE0, 0x2DFF, 0x302A, 0x302D, 0x3099, 0x309A,
            0xA66F, 0xA672, 0xA674, 0xA67D, 0xA69E, 0xA69F, 0xA6F0, 0xA6F1, 0xA802, 0xA802, 0xA806, 0xA806, 0xA80B, 0xA80B,
            0xA825, 0xA826, 0xA8C4, 0xA8C5, 0xA8E0, 0xA8F1, 0xA926, 0xA92D, 0xA947, 0xA951, 0xA980, 0xA982, 0xA9B3, 0xA9B3,
            0xA9B6, 0xA9B9, 0xA9BC, 0xA9BC, 0xAA29, 0xAA2E, 0xAA31, 0xAA32, 0xAA35, 0xAA36, 0xAA43, 0xAA43, 0xAA4C, 0xAA4C,
            0xAAB0, 0xAAB0, 0xAAB2, 0xAAB4, 0xAAB7, 0xAAB8, 0xAABE, 0xAABF, 0xAAC1, 0xAAC1, 0xABE5, 0xABE5, 0xABE8, 0xABE8,
            0xABED, 0xABED, 0xD7B0, 0xD7FF, 0xFB1E, 0xFB1E, 0xFE00, 0xFE0F, 0xFE20, 0xFE2F, 0xFEFF, 0xFEFF, 0xFFF9, 0xFFFB,
            0x101FD, 0x101FD, 0x10A01, 0x10A0F, 0x10A38, 0x10A3F, 0x1D167, 0x1D169, 0x1D173, 0x1D182, 0x1D185, 0x1D18B,
            0x1D1AA, 0x1D1AD, 0x1D242, 0x1D244, 0xE0001, 0xE007F, 0xE0100, 0xE01EF
        };

        static readonly int[] Wide =
        {
            0x1100, 0x115F, 0x231A, 0x231B, 0x2329, 0x232A, 0x23E9, 0x23EC, 0x23F0, 0x23F0, 0x23F3, 0x23F3, 0x25FD, 0x25FE,
            0x2614, 0x2615, 0x2648, 0x2653, 0x267F, 0x267F, 0x2693, 0x2693, 0x26A1, 0x26A1, 0x26AA, 0x26AB, 0x26BD, 0x26BE,
            0x26C4, 0x26C5, 0x26CE, 0x26CE, 0x26D4, 0x26D4, 0x26EA, 0x26EA, 0x26F2, 0x26F3, 0x26F5, 0x26F5, 0x26FA, 0x26FA,
            0x26FD, 0x26FD, 0x2705, 0x2705, 0x270A, 0x270B, 0x2728, 0x2728, 0x274C, 0x274C, 0x274E, 0x274E, 0x2753, 0x2755,
            0x2757, 0x2757, 0x2795, 0x2797, 0x27B0, 0x27B0, 0x27BF, 0x27BF, 0x2B1B, 0x2B1C, 0x2B50, 0x2B50, 0x2B55, 0x2B55,
            0x2E80, 0x303E, 0x3041, 0x33FF, 0x3400, 0x4DBF, 0x4E00, 0x9FFF, 0xA000, 0xA4CF, 0xA960, 0xA97F, 0xAC00, 0xD7A3,
            0xF900, 0xFAFF, 0xFE10, 0xFE19, 0xFE30, 0xFE6F, 0xFF00, 0xFF60, 0xFFE0, 0xFFE6,
            0x16FE0, 0x16FFF, 0x17000, 0x18CFF, 0x1B000, 0x1B2FF, 0x1F004, 0x1F004, 0x1F0CF, 0x1F0CF, 0x1F18E, 0x1F18E,
            0x1F191, 0x1F19A, 0x1F200, 0x1F202, 0x1F210, 0x1F23B, 0x1F240, 0x1F248, 0x1F250, 0x1F251, 0x1F260, 0x1F265,
            0x1F300, 0x1F64F, 0x1F680, 0x1F6FF, 0x1F7E0, 0x1F7EB, 0x1F90C, 0x1F9FF, 0x1FA70, 0x1FAFF, 0x20000, 0x3FFFD
        };
    }
}
