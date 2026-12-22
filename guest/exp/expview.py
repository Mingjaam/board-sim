#!/usr/bin/env python3
"""What an experiment is doing, as a window on the board's desktop.

The experiment writes /run/exp/view.json (whole file, renamed into place) and this draws it:

  {"title": "...", "sub": "...",
   "tiles":  [["label", "value", "state"], ...]     state: "" | "on" | "off" | "ok" | "bad" | "warn"
   "series": {"name (unit)": number, ...}           each update adds a point to that name's graph
   "image":  "/run/exp/cam.ppm"                     a picture (PPM or PNG), reloaded when it changes
   "code":   ["/path/file.py", line, "what it is doing"]}

  expview.py --geometry 1270x760+0+0 --panels image,tiles,plots      (default: tiles,plots)
  expview.py --geometry 640x760+1280+0 --panels code

Tk only (python3-tk): no other package is needed, and it also runs on Python 3.6.
"""
import collections, json, os, sys, time
import tkinter as tk
import tkinter.font as tkfont

VIEW = '/run/exp/view.json'
BG, PANEL, FG, DIM, ACCENT = '#11151b', '#1b222c', '#e6ebf2', '#8b96a6', '#4cc2ff'
STATE = {'on': '#1f7a3a', 'ok': '#1f7a3a', 'off': '#262e3a', 'bad': '#a12d2d', 'warn': '#9a6a12', '': '#222b37'}
LINES = ['#4cc2ff', '#ffb454', '#7ee787', '#ff7b9c', '#c297ff', '#f2e05c']


def arg(name, default):
    a = sys.argv
    return a[a.index(name) + 1] if name in a and a.index(name) + 1 < len(a) else default


class View(object):
    def __init__(self):
        self.geom = arg('--geometry', '1000x600+0+0')
        self.panels = arg('--panels', 'tiles,plots').split(',')
        self.root = r = tk.Tk()
        r.title(arg('--title', 'Experiment'))
        r.geometry(self.geom)
        r.configure(bg=BG)
        self.w, self.h = [int(v) for v in self.geom.split('+')[0].split('x')]
        fam = 'NanumGothic' if 'NanumGothic' in tkfont.families() else 'DejaVu Sans'
        self.f_title, self.f_sub = (fam, 15, 'bold'), (fam, 10)
        self.f_key, self.f_val, self.f_small, self.f_mid = (fam, 9), (fam, 14, 'bold'), (fam, 8), (fam, 11, 'bold')
        self.mono = ('DejaVu Sans Mono', 9)
        self.mtime = self.img_mtime = 0
        self.hist = collections.OrderedDict()
        self.tile_w = []
        self.code_at = None
        self.photo = None

        head = tk.Frame(r, bg=BG); head.pack(fill='x', padx=10, pady=(8, 4))
        self.title = tk.Label(head, text='', bg=BG, fg=FG, font=self.f_title, anchor='w'); self.title.pack(side='left')
        self.clock = tk.Label(head, text='', bg=BG, fg=DIM, font=self.f_sub); self.clock.pack(side='right')
        self.sub = tk.Label(r, text='waiting for the experiment ...', bg=BG, fg=ACCENT, font=self.f_sub, anchor='w', justify='left'); self.sub.pack(fill='x', padx=10)
        body = tk.Frame(r, bg=BG); body.pack(fill='both', expand=True, padx=8, pady=6)

        self.img = self.tiles = self.plots = self.code = None
        if 'code' in self.panels:
            self.code_name = tk.Label(body, text='', bg=PANEL, fg=DIM, font=self.f_sub, anchor='w'); self.code_name.pack(fill='x')
            self.code = tk.Text(body, bg='#0d1117', fg='#c9d1d9', font=self.mono, wrap='none', bd=0, highlightthickness=0, padx=6, pady=4)
            self.code.pack(fill='both', expand=True)
            self.code.tag_configure('no', foreground='#4b5563')
            self.code.tag_configure('now', background='#3a2f0b', foreground='#ffe08a')
            self.code.tag_configure('kw', foreground='#ff7b72')
            self.code.tag_configure('cm', foreground='#6e7b8b')
            self.code.tag_configure('df', foreground='#d2a8ff')
        else:
            wide = self.w >= 1000
            left = tk.Frame(body, bg=BG); left.pack(side='left' if wide else 'top', fill='both', expand=not ('image' in self.panels and wide))
            right = tk.Frame(body, bg=BG) if wide and 'image' in self.panels else left
            if right is not left:
                right.pack(side='left', fill='both', expand=True, padx=(8, 0))
            if 'image' in self.panels:
                self.img = tk.Label(left, bg='#000000', bd=0, text='no picture yet', fg=DIM, font=self.f_sub); self.img.pack(anchor='nw')
            if 'tiles' in self.panels:
                self.tiles = tk.Frame(right, bg=BG); self.tiles.pack(fill='x', pady=(0 if right is not left or 'image' not in self.panels else 6, 6))
            if 'plots' in self.panels:
                self.plots = tk.Canvas(right if wide else left, bg=PANEL, bd=0, highlightthickness=0, height=10); self.plots.pack(fill='both', expand=True)
                self.plots.bind('<Configure>', lambda e: self.draw_plots())
        self.tick()
        self.tick_image()

    # ---- the pieces -----------------------------------------------------------------
    def set_tiles(self, tiles):
        if self.tiles is None:
            return
        cols = max(1, min(len(tiles), int(self.tiles.winfo_width() if self.tiles.winfo_width() > 50 else self.w) // (200 if self.img is not None else 160))) if tiles else 1
        if len(self.tile_w) != len(tiles) or getattr(self, 'tile_cols', 0) != cols:
            for f, _k, _v in self.tile_w:
                f.destroy()
            self.tile_w, self.tile_cols = [], cols
            for i in range(len(tiles)):
                f = tk.Frame(self.tiles, bg=STATE[''], padx=8, pady=5)
                f.grid(row=i // cols, column=i % cols, sticky='nsew', padx=3, pady=3)
                k = tk.Label(f, text='', bg=STATE[''], fg='#b8c2d0', font=self.f_key, anchor='w'); k.pack(fill='x')
                v = tk.Label(f, text='', bg=STATE[''], fg=FG, font=self.f_val, anchor='w'); v.pack(fill='x')
                self.tile_w.append((f, k, v))
            for c in range(16):         # (columns of an earlier, wider layout must give their space back)
                self.tiles.grid_columnconfigure(c, weight=1 if c < cols else 0, uniform='t' if c < cols else '')
        for (f, k, v), t in zip(self.tile_w, tiles):
            t = list(t) + ['', '', '']
            col = STATE.get(t[2] or '', STATE[''])
            text = str(t[1])
            v.configure(text=text, bg=col, font=self.f_val if len(text) <= 13 else self.f_mid if len(text) <= 22 else self.f_key)
            k.configure(text=str(t[0]), bg=col); f.configure(bg=col)

    def add_points(self, series):
        for name, val in series.items():
            if name not in self.hist:
                self.hist[name] = collections.deque(maxlen=150)
            if isinstance(val, (int, float)):
                self.hist[name].append(float(val))
        for name in list(self.hist):
            if name not in series:
                del self.hist[name]
        self.draw_plots()

    def draw_plots(self):
        c = self.plots
        if c is None:
            return
        c.delete('all')
        W, H = c.winfo_width(), c.winfo_height()
        names = [n for n in self.hist if self.hist[n]]
        if not names or W < 80 or H < 40:
            return
        cols = 2 if len(names) > 3 and W > 700 else 1
        rows = (len(names) + cols - 1) // cols
        cw, ch = W / cols, H / rows
        for i, name in enumerate(names):
            x0, y0 = (i % cols) * cw + 10, (i // cols) * ch + 8
            x1, y1 = x0 + cw - 20, y0 + ch - 16
            v = list(self.hist[name]); lo, hi = min(v), max(v)
            if hi - lo < 1e-9:
                lo, hi = lo - 0.5, hi + 0.5
            pad = (hi - lo) * 0.12; lo, hi = lo - pad, hi + pad
            col = LINES[i % len(LINES)]
            c.create_rectangle(x0, y0, x1, y1, outline='#2b3542')
            c.create_text(x0 + 6, y0 + 4, text=name, anchor='nw', fill=col, font=self.f_key)
            c.create_text(x1 - 6, y0 + 4, text='%.4g' % v[-1], anchor='ne', fill=FG, font=self.f_val)
            c.create_text(x1 - 6, y1 - 3, text='%.3g .. %.3g' % (min(v), max(v)), anchor='se', fill=DIM, font=self.f_small)
            if len(v) > 1:
                n = self.hist[name].maxlen
                pts = []
                for j, val in enumerate(v):
                    pts += [x0 + 4 + (x1 - x0 - 8) * (n - len(v) + j) / (n - 1.0), y1 - 4 - (y1 - y0 - 30) * (val - lo) / (hi - lo)]
                c.create_line(*pts, fill=col, width=2)

    def set_image(self, path):
        if self.img is None or not path:
            return
        try:
            m = os.stat(path).st_mtime
            if m == self.img_mtime:
                return
            photo = tk.PhotoImage(file=path)
        except (OSError, tk.TclError):
            return
        self.img_mtime, self.photo = m, photo
        self.img.configure(image=photo, text='')

    def set_code(self, code):
        if self.code is None or not code:
            return
        path, line = code[0], int(code[1])
        t = self.code
        if self.code_at is None or self.code_at[0] != path:
            try:
                with open(path) as f:
                    src = f.read().split('\n')
            except OSError:
                return
            t.configure(state='normal'); t.delete('1.0', 'end')
            for i, s in enumerate(src):
                t.insert('end', '%4d  ' % (i + 1), 'no')
                st = s.strip()
                tag = 'cm' if st.startswith('#') else 'df' if st.startswith(('def ', 'class ')) else ''
                t.insert('end', s + '\n', tag)
            t.configure(state='disabled')
        t.tag_remove('now', '1.0', 'end')
        t.tag_add('now', '%d.0' % line, '%d.0' % (line + 1))
        t.see('%d.0' % max(1, line - 8)); t.see('%d.0' % (line + 12)); t.see('%d.0' % line)
        self.code_at = (path, line)
        self.code_name.configure(text='  %s : %d    %s' % (path, line, code[2] if len(code) > 2 else ''))

    # ---- the loop -------------------------------------------------------------------
    def tick(self):
        self.clock.configure(text=time.strftime('%H:%M:%S'))
        try:
            m = os.stat(VIEW).st_mtime
            if m != self.mtime:
                with open(VIEW) as f:
                    d = json.load(f)
                self.mtime = m
                self.title.configure(text=d.get('title', ''))
                self.sub.configure(text='' if self.code is not None else d.get('sub', ''))
                self.set_tiles(d.get('tiles') or [])
                if self.plots is not None:
                    self.add_points(d.get('series') or {})
                self.set_code(d.get('code'))
                self.image = d.get('image')
        except (OSError, ValueError):
            pass
        self.root.after(400, self.tick)

    def tick_image(self):
        """The picture is looked at more often than the rest: a camera view should move, not step."""
        self.set_image(getattr(self, 'image', None))
        self.root.after(110, self.tick_image)


View().root.mainloop()
