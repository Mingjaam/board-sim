// View-only VNC (RFB 3.3/3.7/3.8) client over a WebSocket.
// No UnityEngine dependency: .NET Standard 2.1, C# 9.
//
// Encodings: ZRLE (16), Hextile (5), CopyRect (1), Raw (0), DesktopSize (-223), LastRect (-224).
// The framebuffer is kept as B,G,R,A bytes (A = 255) with the BOTTOM row first, i.e. exactly what
// Unity's Texture2D.LoadRawTextureData expects for TextureFormat.BGRA32.
using System;
using System.Diagnostics;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace BoardLab
{
    public sealed class RfbClient : IDisposable
    {
        public const int EncRaw = 0;
        public const int EncCopyRect = 1;
        public const int EncHextile = 5;
        public const int EncZrle = 16;
        public const int EncDesktopSize = -223;
        public const int EncLastRect = -224;

        const int MinRequestIntervalMs = 30;
        const int ConnectTimeoutMs = 10000;
        const int MaxZrleChunk = 64 * 1024 * 1024;

        readonly Uri _uri;
        readonly object _lock = new object();
        readonly CancellationTokenSource _cts = new CancellationTokenSource();
        readonly ClientWebSocket _ws = new ClientWebSocket();
        readonly Stopwatch _clock = Stopwatch.StartNew();
        Task _task;
        int _started;

        volatile bool _connected;
        volatile bool _closed;
        volatile bool _disposed;
        volatile string _error;
        volatile string _serverName;
        volatile int _width;
        volatile int _height;

        // Framebuffer (guarded by _lock). Written only by the background task.
        byte[] _fb = new byte[0];
        int _fbW, _fbH;
        bool _dirty;

        // Receive buffer (background task only).
        byte[] _rb = new byte[256 * 1024];
        int _rpos, _rend;

        // Decoder scratch (background task only).
        readonly byte[] _tile = new byte[64 * 64 * 4];
        readonly byte[] _ztmp = new byte[64 * 64 * 3];
        readonly byte[] _pal = new byte[128 * 4];
        RfbInflater _inflater;
        long _lastRequestMs = -1000;

        // Statistics.
        long _bytesReceived;
        long _updateCount;
        readonly long[] _rectCounts = new long[6];   // raw, copyrect, hextile, zrle, desktopsize, lastrect
        readonly long[] _zrleTiles = new long[5];    // raw, solid, packed palette, plain RLE, palette RLE

        int[] _encodings = { EncZrle, EncHextile, EncCopyRect, EncRaw, EncDesktopSize, EncLastRect };

        public RfbClient(Uri uri)
        {
            if (uri == null) throw new ArgumentNullException("uri");
            _uri = uri;
        }

        /// <summary>True after ServerInit, until the socket closes.</summary>
        public bool Connected { get { return _connected; } }
        /// <summary>True once the connection has ended for any reason (it never reconnects by itself).</summary>
        public bool Closed { get { return _closed; } }
        /// <summary>Last error text or null.</summary>
        public string Error { get { return _error; } }
        /// <summary>Current framebuffer size (0 before ServerInit).</summary>
        public int Width { get { return _width; } }
        public int Height { get { return _height; } }

        // ---- Extras (not required by callers) ----
        /// <summary>Desktop name from ServerInit, or null.</summary>
        public string ServerName { get { return _serverName; } }
        /// <summary>Total bytes of RFB stream received.</summary>
        public long BytesReceived { get { return Interlocked.Read(ref _bytesReceived); } }
        /// <summary>Number of completely decoded FramebufferUpdate messages.</summary>
        public long UpdateCount { get { return Interlocked.Read(ref _updateCount); } }
        /// <summary>Encoding list sent in SetEncodings, in preference order. Set before Start() to override.</summary>
        public int[] Encodings
        {
            get { return (int[])_encodings.Clone(); }
            set { if (value != null) _encodings = (int[])value.Clone(); }
        }
        /// <summary>Rectangle and ZRLE tile counters, for diagnostics.</summary>
        public string DebugStats
        {
            get
            {
                return "rects raw=" + Interlocked.Read(ref _rectCounts[0]) + " copyrect=" + Interlocked.Read(ref _rectCounts[1]) +
                       " hextile=" + Interlocked.Read(ref _rectCounts[2]) + " zrle=" + Interlocked.Read(ref _rectCounts[3]) +
                       " desktopsize=" + Interlocked.Read(ref _rectCounts[4]) + " lastrect=" + Interlocked.Read(ref _rectCounts[5]) +
                       "; zrle tiles raw=" + Interlocked.Read(ref _zrleTiles[0]) + " solid=" + Interlocked.Read(ref _zrleTiles[1]) +
                       " packed=" + Interlocked.Read(ref _zrleTiles[2]) + " rle=" + Interlocked.Read(ref _zrleTiles[3]) +
                       " palrle=" + Interlocked.Read(ref _zrleTiles[4]);
            }
        }

        /// <summary>Starts the background task; returns at once.</summary>
        public void Start()
        {
            if (_disposed) return;
            if (Interlocked.Exchange(ref _started, 1) != 0) return;
            _task = Task.Run(new Func<Task>(RunAsync));
        }

        /// <summary>
        /// Main-thread call. If the picture (or its size) changed since the previous successful call, copies the whole
        /// framebuffer into <paramref name="buffer"/> (reallocated when its length != w*h*4) and returns true.
        /// Layout: B,G,R,A per pixel, A = 255, bottom row first.
        /// </summary>
        public bool TryCopy(ref byte[] buffer, out int w, out int h)
        {
            lock (_lock)
            {
                w = _fbW;
                h = _fbH;
                int n = w * h * 4;
                if (!_dirty || n == 0) return false;
                if (buffer == null || buffer.Length != n) buffer = new byte[n];
                Buffer.BlockCopy(_fb, 0, buffer, 0, n);
                _dirty = false;
                return true;
            }
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            _connected = false;
            try { _cts.Cancel(); } catch (Exception) { }
            try { _ws.Abort(); } catch (Exception) { }
            if (Volatile.Read(ref _started) == 0)
            {
                try { _ws.Dispose(); } catch (Exception) { }
            }
            _closed = true;
        }

        // ------------------------------------------------------------------ main task

        async Task RunAsync()
        {
            CancellationToken ct = _cts.Token;
            try
            {
                using (CancellationTokenSource connectCts = CancellationTokenSource.CreateLinkedTokenSource(ct))
                {
                    connectCts.CancelAfter(ConnectTimeoutMs);
                    try
                    {
                        await _ws.ConnectAsync(_uri, connectCts.Token).ConfigureAwait(false);
                    }
                    catch (OperationCanceledException)
                    {
                        if (ct.IsCancellationRequested) throw;
                        throw new Exception("connect timed out");
                    }
                }

                await HandshakeAsync(ct).ConfigureAwait(false);
                _connected = true;

                // SetPixelFormat: 32 bpp, depth 24, little-endian, true colour, R<<16 G<<8 B<<0 => bytes B,G,R,X.
                await SendAsync(new byte[]
                {
                    0, 0, 0, 0,
                    32, 24, 0, 1,
                    0, 255, 0, 255, 0, 255,
                    16, 8, 0,
                    0, 0, 0
                }, ct).ConfigureAwait(false);

                int[] encs = _encodings;
                byte[] se = new byte[4 + 4 * encs.Length];
                se[0] = 2;
                se[2] = (byte)(encs.Length >> 8);
                se[3] = (byte)encs.Length;
                for (int i = 0; i < encs.Length; i++)
                {
                    int e = encs[i];
                    se[4 + i * 4] = (byte)(e >> 24);
                    se[5 + i * 4] = (byte)(e >> 16);
                    se[6 + i * 4] = (byte)(e >> 8);
                    se[7 + i * 4] = (byte)e;
                }
                await SendAsync(se, ct).ConfigureAwait(false);

                await SendUpdateRequestAsync(false, ct).ConfigureAwait(false);

                while (true)
                {
                    if (_rend - _rpos < 1) await FillAsync(1, ct).ConfigureAwait(false);
                    int type = _rb[_rpos++];
                    switch (type)
                    {
                        case 0:
                        {
                            bool resized = await ReadFramebufferUpdateAsync(ct).ConfigureAwait(false);
                            Interlocked.Increment(ref _updateCount);
                            await SendUpdateRequestAsync(!resized, ct).ConfigureAwait(false);
                            break;
                        }
                        case 1: // SetColourMapEntries: skip
                        {
                            await FillAsync(5, ct).ConfigureAwait(false);
                            _rpos += 3;
                            int n = U16();
                            await SkipAsync((long)n * 6, ct).ConfigureAwait(false);
                            break;
                        }
                        case 2: // Bell
                            break;
                        case 3: // ServerCutText: skip
                        {
                            await FillAsync(7, ct).ConfigureAwait(false);
                            _rpos += 3;
                            uint n = U32();
                            await SkipAsync(n, ct).ConfigureAwait(false);
                            break;
                        }
                        default:
                            throw new Exception("unknown RFB server message type " + type);
                    }
                }
            }
            catch (Exception e)
            {
                if (!_disposed)
                {
                    string msg = e.Message;
                    if (e.InnerException != null && !string.IsNullOrEmpty(e.InnerException.Message)) msg += " (" + e.InnerException.Message + ")";
                    if (string.IsNullOrEmpty(msg)) msg = e.GetType().Name;
                    _error = msg;
                }
            }
            finally
            {
                _connected = false;
                _closed = true;
                try { _ws.Abort(); } catch (Exception) { }
                try { _ws.Dispose(); } catch (Exception) { }
            }
        }

        async Task HandshakeAsync(CancellationToken ct)
        {
            await FillAsync(12, ct).ConfigureAwait(false);
            string ver = Encoding.ASCII.GetString(_rb, _rpos, 12);
            _rpos += 12;
            int major, minor;
            if (!ver.StartsWith("RFB ", StringComparison.Ordinal) ||
                !int.TryParse(ver.Substring(4, 3), out major) || !int.TryParse(ver.Substring(8, 3), out minor))
                throw new Exception("not an RFB server (bad version string)");
            int v = (major > 3 || minor >= 8) ? 8 : (minor == 7 ? 7 : 3);
            await SendAsync(Encoding.ASCII.GetBytes("RFB 003.00" + v + "\n"), ct).ConfigureAwait(false);

            if (v == 3)
            {
                await FillAsync(4, ct).ConfigureAwait(false);
                uint sec = U32();
                if (sec == 0) throw new Exception("server refused connection: " + await ReadReasonAsync(ct).ConfigureAwait(false));
                if (sec != 1) throw new Exception("server requires authentication (security type " + sec + ")");
            }
            else
            {
                await FillAsync(1, ct).ConfigureAwait(false);
                int n = _rb[_rpos++];
                if (n == 0) throw new Exception("server refused connection: " + await ReadReasonAsync(ct).ConfigureAwait(false));
                await FillAsync(n, ct).ConfigureAwait(false);
                bool none = false;
                for (int i = 0; i < n; i++) if (_rb[_rpos + i] == 1) none = true;
                _rpos += n;
                if (!none) throw new Exception("server requires authentication (security type None not offered)");
                await SendAsync(new byte[] { 1 }, ct).ConfigureAwait(false);
            }

            if (v == 8)
            {
                await FillAsync(4, ct).ConfigureAwait(false);
                uint res = U32();
                if (res != 0) throw new Exception("security handshake failed: " + await ReadReasonAsync(ct).ConfigureAwait(false));
            }

            await SendAsync(new byte[] { 1 }, ct).ConfigureAwait(false); // ClientInit, shared = 1

            await FillAsync(24, ct).ConfigureAwait(false);
            int w = U16();
            int h = U16();
            _rpos += 16; // server pixel format (we set our own)
            uint nameLen = U32();
            if (nameLen > 1024 * 1024) throw new Exception("bad ServerInit (name length " + nameLen + ")");
            await FillAsync((int)nameLen, ct).ConfigureAwait(false);
            _serverName = Encoding.UTF8.GetString(_rb, _rpos, (int)nameLen);
            _rpos += (int)nameLen;
            Resize(w, h);
        }

        async Task<string> ReadReasonAsync(CancellationToken ct)
        {
            try
            {
                await FillAsync(4, ct).ConfigureAwait(false);
                uint len = U32();
                if (len > 4096) return "(no reason)";
                await FillAsync((int)len, ct).ConfigureAwait(false);
                string s = Encoding.UTF8.GetString(_rb, _rpos, (int)len);
                _rpos += (int)len;
                return s;
            }
            catch (OperationCanceledException) { throw; }
            catch (Exception) { return "(no reason)"; }
        }

        async Task SendUpdateRequestAsync(bool incremental, CancellationToken ct)
        {
            long wait = MinRequestIntervalMs - (_clock.ElapsedMilliseconds - _lastRequestMs);
            if (wait > 0) await Task.Delay((int)wait, ct).ConfigureAwait(false);
            _lastRequestMs = _clock.ElapsedMilliseconds;
            int w = _fbW, h = _fbH;
            await SendAsync(new byte[]
            {
                3, (byte)(incremental ? 1 : 0),
                0, 0, 0, 0,
                (byte)(w >> 8), (byte)w, (byte)(h >> 8), (byte)h
            }, ct).ConfigureAwait(false);
        }

        // ------------------------------------------------------------------ FramebufferUpdate

        /// <returns>true when the update contained a DesktopSize rectangle.</returns>
        async Task<bool> ReadFramebufferUpdateAsync(CancellationToken ct)
        {
            bool resized = false;
            await FillAsync(3, ct).ConfigureAwait(false);
            _rpos += 1;
            int nrects = U16();
            for (int i = 0; i < nrects; i++)
            {
                if (_rend - _rpos < 12) await FillAsync(12, ct).ConfigureAwait(false);
                int x = U16();
                int y = U16();
                int w = U16();
                int h = U16();
                int enc = (int)U32();
                if (enc == EncLastRect)
                {
                    Interlocked.Increment(ref _rectCounts[5]);
                    break;
                }
                switch (enc)
                {
                    case EncRaw:
                        Interlocked.Increment(ref _rectCounts[0]);
                        await ReadRawAsync(x, y, w, h, ct).ConfigureAwait(false);
                        break;
                    case EncCopyRect:
                    {
                        Interlocked.Increment(ref _rectCounts[1]);
                        await FillAsync(4, ct).ConfigureAwait(false);
                        int sx = U16();
                        int sy = U16();
                        CopyRect(sx, sy, x, y, w, h);
                        break;
                    }
                    case EncHextile:
                        Interlocked.Increment(ref _rectCounts[2]);
                        await ReadHextileAsync(x, y, w, h, ct).ConfigureAwait(false);
                        break;
                    case EncZrle:
                    {
                        Interlocked.Increment(ref _rectCounts[3]);
                        await FillAsync(4, ct).ConfigureAwait(false);
                        uint len = U32();
                        if (len > MaxZrleChunk) throw new Exception("ZRLE chunk too large (" + len + ")");
                        await FillAsync((int)len, ct).ConfigureAwait(false);
                        DecodeZrle(x, y, w, h, (int)len);
                        break;
                    }
                    case EncDesktopSize:
                        Interlocked.Increment(ref _rectCounts[4]);
                        Resize(w, h);
                        resized = true;
                        break;
                    default:
                        throw new Exception("unsupported RFB encoding " + enc);
                }
            }
            return resized;
        }

        void Resize(int w, int h)
        {
            if (w < 0) w = 0;
            if (h < 0) h = 0;
            byte[] fb = new byte[w * h * 4];
            for (int i = 3; i < fb.Length; i += 4) fb[i] = 255;
            lock (_lock)
            {
                _fb = fb;
                _fbW = w;
                _fbH = h;
                _dirty = true;
            }
            _width = w;
            _height = h;
        }

        /// <summary>Copies a top-down BGRA block (stride sw*4) into the bottom-up framebuffer, clipped.</summary>
        void Blit(byte[] src, int srcOff, int sw, int sh, int dx, int dy)
        {
            int fw = _fbW, fh = _fbH;
            if (dx < 0 || dy < 0 || dx >= fw || dy >= fh) return;
            int cw = Math.Min(sw, fw - dx);
            int ch = Math.Min(sh, fh - dy);
            if (cw <= 0 || ch <= 0) return;
            lock (_lock)
            {
                byte[] fb = _fb;
                for (int r = 0; r < ch; r++)
                    Buffer.BlockCopy(src, srcOff + r * sw * 4, fb, ((fh - 1 - (dy + r)) * fw + dx) * 4, cw * 4);
                _dirty = true;
            }
        }

        async Task ReadRawAsync(int x, int y, int w, int h, CancellationToken ct)
        {
            if (w == 0 || h == 0) return;
            int rowBytes = w * 4;
            for (int r = 0; r < h; r++)
            {
                if (_rend - _rpos < rowBytes) await FillAsync(rowBytes, ct).ConfigureAwait(false);
                byte[] rb = _rb;
                int p = _rpos;
                for (int i = 3; i < rowBytes; i += 4) rb[p + i] = 255;
                Blit(rb, p, w, 1, x, y + r);
                _rpos += rowBytes;
            }
        }

        void CopyRect(int sx, int sy, int dx, int dy, int w, int h)
        {
            int fw = _fbW, fh = _fbH;
            // Clip so that both source and destination stay inside the framebuffer.
            if (sx >= fw || dx >= fw || sy >= fh || dy >= fh) return;
            w = Math.Min(w, Math.Min(fw - sx, fw - dx));
            h = Math.Min(h, Math.Min(fh - sy, fh - dy));
            if (w <= 0 || h <= 0) return;
            lock (_lock)
            {
                byte[] fb = _fb;
                int n = w * 4;
                if (dy > sy)
                {
                    for (int r = h - 1; r >= 0; r--)
                        Buffer.BlockCopy(fb, ((fh - 1 - (sy + r)) * fw + sx) * 4, fb, ((fh - 1 - (dy + r)) * fw + dx) * 4, n);
                }
                else
                {
                    // Buffer.BlockCopy handles overlap inside one row like memmove.
                    for (int r = 0; r < h; r++)
                        Buffer.BlockCopy(fb, ((fh - 1 - (sy + r)) * fw + sx) * 4, fb, ((fh - 1 - (dy + r)) * fw + dx) * 4, n);
                }
                _dirty = true;
            }
        }

        async Task ReadHextileAsync(int rx, int ry, int rw, int rh, CancellationToken ct)
        {
            byte[] t = _tile;
            byte b0 = 0, b1 = 0, b2 = 0;   // background
            byte f0 = 0, f1 = 0, f2 = 0;   // foreground
            for (int ty = 0; ty < rh; ty += 16)
            {
                int th = Math.Min(16, rh - ty);
                for (int tx = 0; tx < rw; tx += 16)
                {
                    int tw = Math.Min(16, rw - tx);
                    int npix = tw * th;
                    if (_rend - _rpos < 1) await FillAsync(1, ct).ConfigureAwait(false);
                    int sub = _rb[_rpos++];
                    if ((sub & 1) != 0)
                    {
                        // Raw tile
                        int nb = npix * 4;
                        if (_rend - _rpos < nb) await FillAsync(nb, ct).ConfigureAwait(false);
                        Buffer.BlockCopy(_rb, _rpos, t, 0, nb);
                        _rpos += nb;
                        for (int i = 3; i < nb; i += 4) t[i] = 255;
                        Blit(t, 0, tw, th, rx + tx, ry + ty);
                        continue;
                    }
                    if ((sub & 2) != 0)
                    {
                        if (_rend - _rpos < 4) await FillAsync(4, ct).ConfigureAwait(false);
                        b0 = _rb[_rpos]; b1 = _rb[_rpos + 1]; b2 = _rb[_rpos + 2];
                        _rpos += 4;
                    }
                    if ((sub & 4) != 0)
                    {
                        if (_rend - _rpos < 4) await FillAsync(4, ct).ConfigureAwait(false);
                        f0 = _rb[_rpos]; f1 = _rb[_rpos + 1]; f2 = _rb[_rpos + 2];
                        _rpos += 4;
                    }
                    for (int i = 0, o = 0; i < npix; i++, o += 4)
                    {
                        t[o] = b0; t[o + 1] = b1; t[o + 2] = b2; t[o + 3] = 255;
                    }
                    if ((sub & 8) != 0)
                    {
                        if (_rend - _rpos < 1) await FillAsync(1, ct).ConfigureAwait(false);
                        int n = _rb[_rpos++];
                        bool coloured = (sub & 16) != 0;
                        int need = n * (coloured ? 6 : 2);
                        if (_rend - _rpos < need) await FillAsync(need, ct).ConfigureAwait(false);
                        byte[] rb = _rb;
                        int p = _rpos;
                        for (int s = 0; s < n; s++)
                        {
                            if (coloured)
                            {
                                f0 = rb[p]; f1 = rb[p + 1]; f2 = rb[p + 2];
                                p += 4;
                            }
                            int xy = rb[p++];
                            int wh = rb[p++];
                            int x0 = xy >> 4, y0 = xy & 15;
                            int x1 = Math.Min(tw, x0 + (wh >> 4) + 1);
                            int y1 = Math.Min(th, y0 + (wh & 15) + 1);
                            for (int yy = y0; yy < y1; yy++)
                            {
                                int o = (yy * tw + x0) * 4;
                                for (int xx = x0; xx < x1; xx++, o += 4)
                                {
                                    t[o] = f0; t[o + 1] = f1; t[o + 2] = f2;
                                }
                            }
                        }
                        _rpos = p;
                    }
                    Blit(t, 0, tw, th, rx + tx, ry + ty);
                }
            }
        }

        /// <summary>Decodes one ZRLE rectangle whose compressed bytes are _rb[_rpos .. _rpos+len).</summary>
        void DecodeZrle(int rx, int ry, int rw, int rh, int len)
        {
            if (_inflater == null) _inflater = new RfbInflater();
            RfbInflater z = _inflater;
            z.AddInput(_rb, _rpos, len);
            _rpos += len;
            byte[] t = _tile;
            byte[] tmp = _ztmp;
            byte[] pal = _pal;
            for (int ty = 0; ty < rh; ty += 64)
            {
                int th = Math.Min(64, rh - ty);
                for (int tx = 0; tx < rw; tx += 64)
                {
                    int tw = Math.Min(64, rw - tx);
                    int npix = tw * th;
                    int sub = z.ReadByte();
                    if (sub == 0)
                    {
                        // raw CPIXELs
                        Interlocked.Increment(ref _zrleTiles[0]);
                        z.Read(tmp, 0, npix * 3);
                        for (int i = 0, s = 0, o = 0; i < npix; i++, s += 3, o += 4)
                        {
                            t[o] = tmp[s]; t[o + 1] = tmp[s + 1]; t[o + 2] = tmp[s + 2]; t[o + 3] = 255;
                        }
                    }
                    else if (sub == 1)
                    {
                        // solid
                        Interlocked.Increment(ref _zrleTiles[1]);
                        z.Read(tmp, 0, 3);
                        byte c0 = tmp[0], c1 = tmp[1], c2 = tmp[2];
                        for (int i = 0, o = 0; i < npix; i++, o += 4)
                        {
                            t[o] = c0; t[o + 1] = c1; t[o + 2] = c2; t[o + 3] = 255;
                        }
                    }
                    else if (sub <= 16)
                    {
                        // packed palette
                        Interlocked.Increment(ref _zrleTiles[2]);
                        ReadPalette(z, sub);
                        int bits = sub == 2 ? 1 : (sub <= 4 ? 2 : 4);
                        int mask = (1 << bits) - 1;
                        int rowBytes = (tw * bits + 7) >> 3;
                        z.Read(tmp, 0, rowBytes * th);
                        int o = 0;
                        for (int yy = 0; yy < th; yy++)
                        {
                            int rowOff = yy * rowBytes;
                            for (int xx = 0; xx < tw; xx++, o += 4)
                            {
                                int bitPos = xx * bits;
                                int idx = (tmp[rowOff + (bitPos >> 3)] >> (8 - bits - (bitPos & 7))) & mask;
                                if (idx >= sub) throw new Exception("ZRLE: palette index out of range");
                                int pi = idx * 4;
                                t[o] = pal[pi]; t[o + 1] = pal[pi + 1]; t[o + 2] = pal[pi + 2]; t[o + 3] = 255;
                            }
                        }
                    }
                    else if (sub == 128)
                    {
                        // plain RLE
                        Interlocked.Increment(ref _zrleTiles[3]);
                        int i = 0;
                        while (i < npix)
                        {
                            z.Read(tmp, 0, 3);
                            byte c0 = tmp[0], c1 = tmp[1], c2 = tmp[2];
                            int run = ReadRun(z);
                            if (run > npix - i) throw new Exception("ZRLE: run too long");
                            for (int o = i * 4, e = (i + run) * 4; o < e; o += 4)
                            {
                                t[o] = c0; t[o + 1] = c1; t[o + 2] = c2; t[o + 3] = 255;
                            }
                            i += run;
                        }
                    }
                    else if (sub >= 130)
                    {
                        // palette RLE
                        Interlocked.Increment(ref _zrleTiles[4]);
                        int psize = sub - 128;
                        ReadPalette(z, psize);
                        int i = 0;
                        while (i < npix)
                        {
                            int b = z.ReadByte();
                            int run = 1;
                            if ((b & 128) != 0) run = ReadRun(z);
                            int idx = b & 127;
                            if (idx >= psize) throw new Exception("ZRLE: palette index out of range");
                            if (run > npix - i) throw new Exception("ZRLE: run too long");
                            int pi = idx * 4;
                            byte c0 = pal[pi], c1 = pal[pi + 1], c2 = pal[pi + 2];
                            for (int o = i * 4, e = (i + run) * 4; o < e; o += 4)
                            {
                                t[o] = c0; t[o + 1] = c1; t[o + 2] = c2; t[o + 3] = 255;
                            }
                            i += run;
                        }
                    }
                    else
                    {
                        throw new Exception("ZRLE: bad tile type " + sub);
                    }
                    Blit(t, 0, tw, th, rx + tx, ry + ty);
                }
            }
        }

        void ReadPalette(RfbInflater z, int count)
        {
            byte[] tmp = _ztmp;
            byte[] pal = _pal;
            z.Read(tmp, 0, count * 3);
            for (int i = 0, s = 0, o = 0; i < count; i++, s += 3, o += 4)
            {
                pal[o] = tmp[s]; pal[o + 1] = tmp[s + 1]; pal[o + 2] = tmp[s + 2];
            }
        }

        static int ReadRun(RfbInflater z)
        {
            int run = 1;
            int b;
            do
            {
                b = z.ReadByte();
                run += b;
                if (run > 64 * 64) throw new Exception("ZRLE: run too long");
            } while (b == 255);
            return run;
        }

        // ------------------------------------------------------------------ byte stream over WebSocket

        int U16()
        {
            int v = (_rb[_rpos] << 8) | _rb[_rpos + 1];
            _rpos += 2;
            return v;
        }

        uint U32()
        {
            uint v = ((uint)_rb[_rpos] << 24) | ((uint)_rb[_rpos + 1] << 16) | ((uint)_rb[_rpos + 2] << 8) | _rb[_rpos + 3];
            _rpos += 4;
            return v;
        }

        /// <summary>Makes sure at least n unread bytes are in _rb starting at _rpos ("ReadExact" without the copy).</summary>
        async Task FillAsync(int n, CancellationToken ct)
        {
            int avail = _rend - _rpos;
            if (avail >= n) return;
            if (n < 0) throw new Exception("bad length");
            if (_rpos > 0)
            {
                if (avail > 0) Buffer.BlockCopy(_rb, _rpos, _rb, 0, avail);
                _rpos = 0;
                _rend = avail;
            }
            if (n > _rb.Length)
            {
                byte[] nb = new byte[Math.Max(n, _rb.Length * 2)];
                Buffer.BlockCopy(_rb, 0, nb, 0, _rend);
                _rb = nb;
            }
            while (_rend < n)
            {
                WebSocketReceiveResult r = await _ws.ReceiveAsync(new ArraySegment<byte>(_rb, _rend, _rb.Length - _rend), ct).ConfigureAwait(false);
                if (r.MessageType == WebSocketMessageType.Close) throw new Exception("connection closed by server");
                _rend += r.Count;
                Interlocked.Add(ref _bytesReceived, r.Count);
            }
        }

        async Task SkipAsync(long n, CancellationToken ct)
        {
            while (n > 0)
            {
                int chunk = (int)Math.Min(n, 65536);
                await FillAsync(chunk, ct).ConfigureAwait(false);
                _rpos += chunk;
                n -= chunk;
            }
        }

        Task SendAsync(byte[] data, CancellationToken ct)
        {
            return _ws.SendAsync(new ArraySegment<byte>(data), WebSocketMessageType.Binary, true, ct);
        }
    }

    /// <summary>
    /// Minimal pull-style zlib/deflate decompressor that keeps its state (32 KiB window, bit buffer, current block)
    /// between calls, as needed for ZRLE where one zlib stream spans all rectangles of a connection.
    /// </summary>
    internal sealed class RfbInflater
    {
        const int WindowSize = 32768;
        const int WindowMask = WindowSize - 1;

        const int StHeader = 0, StBlock = 1, StStored = 2, StHuffman = 3, StDone = 4;

        static readonly short[] LenBase = { 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258 };
        static readonly short[] LenExtra = { 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0 };
        static readonly short[] DistBase = { 1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577 };
        static readonly short[] DistExtra = { 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13 };
        static readonly byte[] ClOrder = { 16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15 };

        readonly byte[] _win = new byte[WindowSize];
        int _wpos;
        long _total;

        byte[] _in = new byte[4096];
        int _ipos, _iend;
        uint _bitBuf;
        int _bitCnt;

        int _state = StHeader;
        bool _last;
        int _storedLeft;
        int _copyLen, _copyDist;

        readonly short[] _lCount = new short[16], _lSym = new short[288];
        readonly short[] _dCount = new short[16], _dSym = new short[32];
        readonly short[] _cCount = new short[16], _cSym = new short[19];
        readonly int[] _lengths = new int[320];
        readonly int[] _offs = new int[16];
        readonly byte[] _one = new byte[1];

        /// <summary>Appends compressed bytes (kept together with any not yet consumed input).</summary>
        public void AddInput(byte[] src, int off, int len)
        {
            int left = _iend - _ipos;
            if (_in.Length < left + len)
            {
                byte[] nb = new byte[Math.Max(left + len, _in.Length * 2)];
                if (left > 0) Buffer.BlockCopy(_in, _ipos, nb, 0, left);
                _in = nb;
            }
            else if (left > 0 && _ipos > 0)
            {
                Buffer.BlockCopy(_in, _ipos, _in, 0, left);
            }
            _ipos = 0;
            _iend = left;
            Buffer.BlockCopy(src, off, _in, _iend, len);
            _iend += len;
        }

        public int ReadByte()
        {
            Read(_one, 0, 1);
            return _one[0];
        }

        /// <summary>Produces exactly n decompressed bytes; throws when the input runs out first.</summary>
        public void Read(byte[] dst, int off, int n)
        {
            byte[] win = _win;
            while (n > 0)
            {
                if (_copyLen > 0)
                {
                    int wp = _wpos, dist = _copyDist, k = Math.Min(_copyLen, n);
                    _copyLen -= k;
                    n -= k;
                    _total += k;
                    while (k-- > 0)
                    {
                        byte b = win[(wp - dist) & WindowMask];
                        win[wp] = b;
                        wp = (wp + 1) & WindowMask;
                        dst[off++] = b;
                    }
                    _wpos = wp;
                    continue;
                }
                switch (_state)
                {
                    case StHeader:
                    {
                        int cmf = Bits(8);
                        int flg = Bits(8);
                        if ((cmf & 15) != 8 || ((cmf << 8) | flg) % 31 != 0 || (flg & 32) != 0)
                            throw new Exception("zlib: bad stream header");
                        _state = StBlock;
                        break;
                    }
                    case StBlock:
                    {
                        if (_last) { _state = StDone; break; }
                        _last = Bits(1) != 0;
                        int type = Bits(2);
                        if (type == 0)
                        {
                            int drop = _bitCnt & 7;
                            _bitBuf >>= drop;
                            _bitCnt -= drop;
                            int len = Bits(16);
                            int nlen = Bits(16);
                            if ((len ^ 0xFFFF) != nlen) throw new Exception("zlib: bad stored block");
                            _storedLeft = len;
                            _state = len > 0 ? StStored : StBlock;
                        }
                        else if (type == 1)
                        {
                            BuildFixed();
                            _state = StHuffman;
                        }
                        else if (type == 2)
                        {
                            BuildDynamic();
                            _state = StHuffman;
                        }
                        else
                        {
                            throw new Exception("zlib: bad block type");
                        }
                        break;
                    }
                    case StStored:
                    {
                        byte b = (byte)Bits(8);
                        win[_wpos] = b;
                        _wpos = (_wpos + 1) & WindowMask;
                        dst[off++] = b;
                        n--;
                        _total++;
                        if (--_storedLeft == 0) _state = StBlock;
                        break;
                    }
                    case StHuffman:
                    {
                        int sym = Decode(_lCount, _lSym);
                        if (sym < 256)
                        {
                            win[_wpos] = (byte)sym;
                            _wpos = (_wpos + 1) & WindowMask;
                            dst[off++] = (byte)sym;
                            n--;
                            _total++;
                        }
                        else if (sym == 256)
                        {
                            _state = StBlock;
                        }
                        else
                        {
                            sym -= 257;
                            if (sym >= 29) throw new Exception("zlib: bad length code");
                            int len = LenBase[sym] + Bits(LenExtra[sym]);
                            int ds = Decode(_dCount, _dSym);
                            if (ds >= 30) throw new Exception("zlib: bad distance code");
                            int dist = DistBase[ds] + Bits(DistExtra[ds]);
                            if (dist > _total || dist > WindowSize) throw new Exception("zlib: distance too far back");
                            _copyLen = len;
                            _copyDist = dist;
                        }
                        break;
                    }
                    default:
                        throw new Exception("zlib: read past end of stream");
                }
            }
        }

        int Bits(int n)
        {
            if (n == 0) return 0;
            while (_bitCnt < n)
            {
                if (_ipos >= _iend) throw new Exception("zlib: unexpected end of data");
                _bitBuf |= (uint)_in[_ipos++] << _bitCnt;
                _bitCnt += 8;
            }
            int v = (int)(_bitBuf & ((1u << n) - 1));
            _bitBuf >>= n;
            _bitCnt -= n;
            return v;
        }

        int Decode(short[] count, short[] symbol)
        {
            int code = 0, first = 0, index = 0;
            for (int len = 1; len <= 15; len++)
            {
                if (_bitCnt == 0)
                {
                    if (_ipos >= _iend) throw new Exception("zlib: unexpected end of data");
                    _bitBuf = _in[_ipos++];
                    _bitCnt = 8;
                }
                code |= (int)(_bitBuf & 1);
                _bitBuf >>= 1;
                _bitCnt--;
                int c = count[len];
                if (code - c < first) return symbol[index + (code - first)];
                index += c;
                first += c;
                first <<= 1;
                code <<= 1;
            }
            throw new Exception("zlib: invalid Huffman code");
        }

        void Construct(short[] count, short[] symbol, int[] lengths, int off, int n)
        {
            for (int i = 0; i < 16; i++) count[i] = 0;
            for (int i = 0; i < n; i++) count[lengths[off + i]]++;
            int left = 1;
            for (int len = 1; len <= 15; len++)
            {
                left <<= 1;
                left -= count[len];
                if (left < 0) throw new Exception("zlib: over-subscribed Huffman code");
            }
            int[] offs = _offs;
            offs[1] = 0;
            for (int len = 1; len < 15; len++) offs[len + 1] = offs[len] + count[len];
            for (int i = 0; i < n; i++)
            {
                int l = lengths[off + i];
                if (l != 0) symbol[offs[l]++] = (short)i;
            }
            count[0] = 0;
        }

        void BuildFixed()
        {
            int[] l = _lengths;
            int i = 0;
            for (; i < 144; i++) l[i] = 8;
            for (; i < 256; i++) l[i] = 9;
            for (; i < 280; i++) l[i] = 7;
            for (; i < 288; i++) l[i] = 8;
            Construct(_lCount, _lSym, l, 0, 288);
            for (i = 0; i < 30; i++) l[i] = 5;
            Construct(_dCount, _dSym, l, 0, 30);
        }

        void BuildDynamic()
        {
            int nlen = Bits(5) + 257;
            int ndist = Bits(5) + 1;
            int ncode = Bits(4) + 4;
            if (nlen > 286 || ndist > 30) throw new Exception("zlib: bad dynamic block header");
            int[] l = _lengths;
            for (int i = 0; i < 19; i++) l[i] = 0;
            for (int i = 0; i < ncode; i++) l[ClOrder[i]] = Bits(3);
            Construct(_cCount, _cSym, l, 0, 19);
            int idx = 0;
            while (idx < nlen + ndist)
            {
                int sym = Decode(_cCount, _cSym);
                if (sym < 16)
                {
                    l[idx++] = sym;
                }
                else
                {
                    int val = 0, rep;
                    if (sym == 16)
                    {
                        if (idx == 0) throw new Exception("zlib: bad code lengths");
                        val = l[idx - 1];
                        rep = 3 + Bits(2);
                    }
                    else if (sym == 17) rep = 3 + Bits(3);
                    else rep = 11 + Bits(7);
                    if (idx + rep > nlen + ndist) throw new Exception("zlib: bad code lengths");
                    while (rep-- > 0) l[idx++] = val;
                }
            }
            if (l[256] == 0) throw new Exception("zlib: missing end-of-block code");
            Construct(_lCount, _lSym, l, 0, nlen);
            Construct(_dCount, _dSym, l, nlen, ndist);
        }
    }
}
