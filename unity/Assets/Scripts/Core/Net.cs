// Connections to the lab server.
//   WsLink  one WebSocket; its events are delivered on the main thread by WsLink.PumpAll() (called every frame)
//   LabNet  the control channel /ws: JSON commands with replies, and the lab's broadcasts (state, status, arm ...)
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace BoardLab {
  public sealed class WsLink {
    static readonly List<WsLink> all = new List<WsLink>();
    public static void PumpAll() { for (int i = all.Count - 1; i >= 0; i--) all[i].Pump(); }
    public static void CloseAll() { foreach (var l in all.ToArray()) l.Close(); }

    public readonly string Url;
    public Action OnOpen, OnClose;
    public Action<string> OnText;
    public Action<byte[]> OnBinary;
    public bool IsOpen { get; private set; }
    public bool Closed { get; private set; }
    /// Bytes handed to Send that have not left yet.
    public int Buffered => buffered;

    ClientWebSocket ws;
    readonly CancellationTokenSource stop = new CancellationTokenSource();
    readonly ConcurrentQueue<object> inbox = new ConcurrentQueue<object>();          // string | byte[] | Signal
    readonly ConcurrentQueue<ArraySegment<byte>> outText = new ConcurrentQueue<ArraySegment<byte>>();
    readonly ConcurrentQueue<(byte[] data, bool text)> outbox = new ConcurrentQueue<(byte[], bool)>();
    readonly SemaphoreSlim wake = new SemaphoreSlim(0);
    int buffered;
    enum Signal { Open, Close }

    public WsLink(string path) {
      Url = path.StartsWith("ws") ? path : $"ws://{Lab.Host}{path}";
      all.Add(this);
      Task.Run(Run);
    }

    async Task Run() {
      try {
        ws = new ClientWebSocket();
        ws.Options.KeepAliveInterval = TimeSpan.FromSeconds(20);
        await ws.ConnectAsync(new Uri(Url), stop.Token).ConfigureAwait(false);
        inbox.Enqueue(Signal.Open);
        var sender = Task.Run(SendLoop);
        var buf = new byte[1 << 16];
        var acc = new System.IO.MemoryStream();
        while (ws.State == WebSocketState.Open) {
          var r = await ws.ReceiveAsync(new ArraySegment<byte>(buf), stop.Token).ConfigureAwait(false);
          if (r.MessageType == WebSocketMessageType.Close) break;
          acc.Write(buf, 0, r.Count);
          if (!r.EndOfMessage) continue;
          var data = acc.ToArray(); acc.SetLength(0);
          if (r.MessageType == WebSocketMessageType.Text) inbox.Enqueue(Encoding.UTF8.GetString(data)); else inbox.Enqueue(data);
        }
      } catch (Exception) { /* closed, refused or cancelled: reported as a close */ }
      finally {
        try { ws?.Dispose(); } catch { }
        inbox.Enqueue(Signal.Close);
        wake.Release();
      }
    }

    async Task SendLoop() {
      try {
        while (ws.State == WebSocketState.Open) {
          await wake.WaitAsync(stop.Token).ConfigureAwait(false);
          while (outbox.TryDequeue(out var m)) {
            await ws.SendAsync(new ArraySegment<byte>(m.data), m.text ? WebSocketMessageType.Text : WebSocketMessageType.Binary, true, stop.Token).ConfigureAwait(false);
            Interlocked.Add(ref buffered, -m.data.Length);
          }
        }
      } catch (Exception) { try { ws.Abort(); } catch { } }
    }

    public void Send(string text) { if (!IsOpen) return; var b = Encoding.UTF8.GetBytes(text); Interlocked.Add(ref buffered, b.Length); outbox.Enqueue((b, true)); wake.Release(); }
    public void Send(byte[] data) { if (!IsOpen) return; Interlocked.Add(ref buffered, data.Length); outbox.Enqueue((data, false)); wake.Release(); }

    public void Close() {
      if (Closed) return;
      Closed = true; IsOpen = false;
      all.Remove(this);
      try { stop.Cancel(); } catch { }
      try { ws?.Abort(); } catch { }
    }

    void Pump() {
      while (inbox.TryDequeue(out var m)) {
        if (Closed) return;
        try {
          if (m is string s) OnText?.Invoke(s);
          else if (m is byte[] b) OnBinary?.Invoke(b);
          else if ((Signal)m == Signal.Open) { IsOpen = true; OnOpen?.Invoke(); }
          else { IsOpen = false; Closed = true; all.Remove(this); OnClose?.Invoke(); return; }
        } catch (Exception e) { Debug.LogException(e); }
      }
    }
  }

  public sealed class LabNet {
    static readonly HashSet<string> ReadOnly = new HashSet<string> { "viewer", "layoutList", "benchList", "sizes", "camshot" };
    readonly Dictionary<string, List<Action<JObject>>> handlers = new Dictionary<string, List<Action<JObject>>>();
    readonly Dictionary<int, TaskCompletionSource<JToken>> pending = new Dictionary<int, TaskCompletionSource<JToken>>();
    WsLink link;
    int rid;
    double retryAt = -1;
    public bool Viewer;
    public bool IsOpen => link != null && link.IsOpen;

    public void On(string type, Action<JObject> fn) {
      if (!handlers.TryGetValue(type, out var l)) handlers[type] = l = new List<Action<JObject>>();
      l.Add(fn);
    }
    void Emit(string type, JObject m) { if (handlers.TryGetValue(type, out var l)) foreach (var fn in l.ToArray()) { try { fn(m); } catch (Exception e) { Debug.LogException(e); } } }

    public void Connect() {
      link = new WsLink("/ws");
      link.OnOpen = () => { if (Viewer) link.Send("{\"op\":\"viewer\"}"); Emit("open", null); };
      link.OnClose = () => {
        foreach (var p in pending.Values) p.TrySetException(new Exception("서버와 연결이 끊겼습니다"));
        pending.Clear();
        Emit("close", null); retryAt = Lab.Now + 1500;
      };
      link.OnText = s => {
        JObject m;
        try { m = JObject.Parse(s); } catch { return; }
        var t = m["t"].S();
        if (t == "reply") {
          int id = m["rid"].I();
          if (pending.TryGetValue(id, out var p)) {
            pending.Remove(id);
            if (m["ok"].B()) p.TrySetResult(m["result"] ?? JValue.CreateNull()); else p.TrySetException(new Exception(m["error"].S("오류")));
          } else if (!m["ok"].B()) Emit("error", m);
          return;
        }
        Emit(t, m);
      };
    }

    /// Reconnects after the server went away. Call every frame.
    public void Tick() { if (retryAt > 0 && Lab.Now > retryAt) { retryAt = -1; Connect(); } }

    /// Send a command and wait for the server's answer.
    public Task<JToken> Send(string op, JObject args = null) {
      var tcs = new TaskCompletionSource<JToken>();
      if (Viewer && !ReadOnly.Contains(op)) { tcs.SetException(new Exception("보기 전용입니다")); return tcs.Task; }
      if (!IsOpen) { tcs.SetException(new Exception("서버에 연결되어 있지 않습니다")); return tcs.Task; }
      int id = ++rid;
      pending[id] = tcs;
      var m = args != null ? (JObject)args.DeepClone() : new JObject();
      m["op"] = op; m["rid"] = id;
      link.Send(m.ToString(Newtonsoft.Json.Formatting.None));
      return tcs.Task;
    }

    /// Fire-and-forget (high-rate messages such as input and drags).
    public void Post(string op, JObject args = null) {
      if (!IsOpen || (Viewer && !ReadOnly.Contains(op))) return;
      var m = args != null ? (JObject)args.DeepClone() : new JObject();
      m["op"] = op;
      link.Send(m.ToString(Newtonsoft.Json.Formatting.None));
    }
  }

  public static class TaskExt {
    /// Run a command; a failure goes to `fail` (normally a toast) instead of being lost.
    public static async void Then(this Task<JToken> task, Action<JToken> ok = null, Action<Exception> fail = null) {
      try { var r = await task; ok?.Invoke(r); }
      catch (Exception e) { if (fail != null) fail(e); else Debug.LogWarning(e.Message); }
    }
  }
}
