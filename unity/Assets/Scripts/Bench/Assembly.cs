// Things that arrive on the bench are put there one after another (web/js/assemble.js): each part comes
// down onto the desk, then its plugs travel to their ports and go in. The server's state is already final;
// this is only how it is shown.
using System;
using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace BoardLab {
  public sealed class Assembly {
    const float DROP = 440, PLUG = 820, NEXT_PART = 300, NEXT_PLUG = 480;      // ms
    const int MOST = 26;                                                       // more than this at once is a saved layout being opened: shown at once
    sealed class Part { public Entity e; public double t0 = double.PositiveInfinity; public float y; public bool landed; }
    public sealed class Move { public Plug p; public bool from; public Vector3 pos; public Quaternion rot; public double t0; public float len; }
    sealed class Ring { public GameObject go; public Material mat; public float size; public double t0; }

    readonly Bench b; readonly Dictionary<string, Part> parts = new Dictionary<string, Part>(); readonly Dictionary<string, Move> moves = new Dictionary<string, Move>();
    readonly List<Ring> rings = new List<Ring>(); double cursor, now; Mesh thin, thick;
    public Assembly(Bench bench) { b = bench; }
    public bool Active => parts.Count > 0 || moves.Count > 0;
    public bool Wants(int n) => b.ready && n > 0 && n <= MOST;

    public void Hide(Entity e) { if (e.type != "block" && e.type != "paper") { parts[e.id] = new Part { e = e }; Show(e.group ? e.group.gameObject : null, false); foreach (var p in e.plugs) if (p.mesh) Show(p.mesh.gameObject, false); } }

    /// Plugs whose connection is about to change, with where they are now.
    public List<Move> Changed(Dictionary<string, Conn> was, Dictionary<string, Conn> isNow) {
      var o = new List<Move>(); if (!b.ready) return o;
      foreach (var kv in b.plugs) {
        bool had = was.TryGetValue(kv.Key, out var x), has = isNow.TryGetValue(kv.Key, out var y);
        if (had == has && x.obj == y.obj && x.port == y.port) continue;
        var t = kv.Value.body ? kv.Value.owner.group : kv.Value.mesh; bool fresh = parts.ContainsKey(kv.Value.owner.id);
        if (!t || (fresh && !has)) continue;
        o.Add(new Move { p = kv.Value, from = !fresh, pos = t.localPosition, rot = t.localRotation });
      }
      if (o.Count > MOST * 2) o.Clear();
      return o;
    }

    public void Plan(List<Move> changed) {
      now = Lab.Now; var fresh = parts.Values.Where(x => double.IsInfinity(x.t0)).ToList(); var waiting = new HashSet<string>(fresh.Select(x => x.e.id));
      if (fresh.Count == 0 && changed.Count == 0) return;
      double t = Math.Max(now + 60, cursor); var left = changed.ToList();
      float k = Mathf.Min(1, 11000 / Mathf.Max(1, fresh.Count * NEXT_PART + left.Count * NEXT_PLUG));
      void Connect() {
        left = left.Where(c => {
          string host = b.conns.TryGetValue(c.p.key, out var cn) ? cn.obj : null;
          if (waiting.Contains(c.p.owner.id) || (host != null && waiting.Contains(host))) return true;
          c.t0 = t + 140 * k; c.len = PLUG * Mathf.Max(0.6f, k); moves[c.p.key] = c; t += NEXT_PLUG * k;
          return false;
        }).ToList();
      }
      Connect();
      foreach (var f in fresh) { f.t0 = t; t += NEXT_PART * k; waiting.Remove(f.e.id); Connect(); }
      cursor = t;
      if (fresh.Count > 1) Watch(fresh.Select(f => f.e.Pos).ToList());
    }

    /// Bring the place into view if it is not (or is too far away to see what happens).
    void Watch(List<Vector3> at) {
      if (b.drag != null || !b.rig.enabled) return;
      Vector3 lo = at[0], hi = at[0]; foreach (var p in at) { lo = Vector3.Min(lo, p); hi = Vector3.Max(hi, p); }
      lo.y = hi.y = 0; var c = (lo + hi) / 2; float r = Mathf.Max(0.22f, (hi - lo).magnitude / 2);
      var s = b.rig.Project(c, out bool front); float sx = s.x / Screen.width * 2 - 1, sy = s.y / Screen.height * 2 - 1;
      if (front && Mathf.Abs(sx) < 0.6f && Mathf.Abs(sy) < 0.6f && Vector3.Distance(b.rig.position, c) < r * 5 + 0.6f) return;
      b.rig.FlyTo(c + new Vector3(0, r * 1.5f + 0.28f, r * 1.9f + 0.36f), c, 800);
    }

    void Finish() { cursor = 0; foreach (var x in parts.Values) if (!double.IsInfinity(x.t0)) x.t0 = -1e9; foreach (var x in moves.Values) x.t0 = -1e9; }

    /// Start of a frame: parts on their way down. True while something is moving.
    public bool Before() {
      now = Lab.Now; Rings();
      if (!Active) return false;
      if (b.drag != null) Finish();
      foreach (var kv in parts.ToArray()) {
        var x = kv.Value; var e = x.e;
        if (!b.entities.TryGetValue(kv.Key, out var cur) || cur != e) { parts.Remove(kv.Key); continue; }
        double u = now - x.t0; float f = (float)Math.Max(-1, Math.Min(u, 1e6));
        x.y = u < 0 ? 0 : f < DROP ? 0.17f * (1 - f / DROP * (f / DROP)) : f < DROP + 150 ? 0.012f * Mathf.Sin((f - DROP) / 150 * Mathf.PI) : 0;
        if (u >= DROP && !x.landed) { x.landed = true; if (e.group && u < 2000 && e.kind != "selfplug") AddRing(new Vector3(e.group.localPosition.x, 0.0015f + BaseY(e), e.group.localPosition.z), Vector3.up, Mathf.Clamp(e.radius * 1.05f, 0.03f, 0.085f), false); }
        if (Own(e)) { var p = e.group.localPosition; p.y = BaseY(e) + x.y; e.group.localPosition = p; }
      }
      return true;
    }
    static bool Own(Entity e) => e.group && e.bodyPlug == null && e.kind != "selfplug";
    static float BaseY(Entity e) => e.obj["pos"] is JArray p && p.Count > 1 ? p[1].F() : 0;
    static float Soft(float x) => x * x * (3 - 2 * x);

    /// `p` has just been put where it belongs: if it is still on its way there, move it back along its path.
    public void Tween(Plug p) {
      if (!Active) return;
      parts.TryGetValue(p.owner.id, out var drop); var o = p.body ? p.owner.group : p.mesh; if (!o) return;
      if (moves.TryGetValue(p.key, out var x)) {
        float u = Mathf.Clamp01((float)((now - x.t0) / x.len)); bool host = b.HostOf(p.key, out var h, out var port);
        var end = o.localPosition; var endQ = o.localRotation;
        if (!x.from) { b.LoosePose(p); x.from = true; x.pos = o.localPosition; x.rot = o.localRotation; }
        if (Vector3.Distance(x.pos, end) < 0.05f && drop == null) { moves.Remove(p.key); o.localPosition = end; o.localRotation = endQ; return; }      // already there (put in by hand)
        var dir = host ? b.PortPose(h, port, p.key).dir.normalized : Vector3.up; var near = end + dir * (host ? 0.034f : 0.02f);
        float a = Soft(Mathf.Clamp01(u / 0.74f)), z = Mathf.Clamp01((u - 0.74f) / 0.26f);
        o.localPosition = z > 0 ? Vector3.Lerp(near, end, z * z) : Vector3.Lerp(x.pos, near, a) + Vector3.up * (Mathf.Sin(a * Mathf.PI) * (0.03f + Vector3.Distance(x.pos, near) * 0.22f));
        o.localRotation = Quaternion.Slerp(x.rot, endQ, Soft(Mathf.Clamp01(u / 0.6f)));
        if (u >= 1) { moves.Remove(p.key); if (host && now - x.t0 < 3000) AddRing(end + dir * 0.004f, dir, 0.02f, true); }
      }
      if (drop != null && drop.y != 0) o.localPosition += Vector3.up * drop.y;
    }

    /// After the cables are drawn: what has not come yet is not seen. True when a part has just finished.
    public bool After() {
      bool done = false;
      foreach (var kv in parts.ToArray()) {
        var e = kv.Value.e; bool on = now >= kv.Value.t0, wait = false;
        Show(e.group ? e.group.gameObject : null, on);
        foreach (var p in e.plugs) {
          // A sensor's thin lead is brought when it is its turn, instead of trailing after the sensor.
          bool later = moves.TryGetValue(p.key, out var m) && now < m.t0; wait |= later;
          bool show = on && !(p.spec != null && p.SpecLength < 0.5f && later);
          if (p.mesh) Show(p.mesh.gameObject, show); Show(p.cableGo, show);
        }
        if (now > kv.Value.t0 + DROP + 160 && !wait) { parts.Remove(kv.Key); done = true; if (Own(e)) { var q = e.group.localPosition; q.y = BaseY(e); e.group.localPosition = q; } }
      }
      return done;
    }
    static void Show(GameObject go, bool on) { if (go && go.activeSelf != on) go.SetActive(on); }

    static Mesh RingMesh(float inner) {
      const int N = 64; var v = new Vector3[N * 2]; var tr = new List<int>();
      for (int i = 0; i < N; i++) { float a = i * Mathf.PI * 2 / N; var d = new Vector3(Mathf.Cos(a), Mathf.Sin(a), 0); v[i * 2] = d * inner; v[i * 2 + 1] = d; int j = (i + 1) % N; int[] q = { i * 2, i * 2 + 1, j * 2 + 1, i * 2, j * 2 + 1, j * 2 }; tr.AddRange(q); tr.AddRange(q.Reverse()); }
      return new Mesh { name = "ring", vertices = v, triangles = tr.ToArray(), bounds = new Bounds(Vector3.zero, Vector3.one * 2) };
    }
    void AddRing(Vector3 at, Vector3 dir, float size, bool plug) {
      thin = thin ? thin : RingMesh(0.94f); thick = thick ? thick : RingMesh(0.86f);
      var go = new GameObject("arrived"); go.transform.SetParent(Lab.Root, false); go.transform.localPosition = at; go.transform.localRotation = Quaternion.FromToRotation(Vector3.forward, dir); go.transform.localScale = Vector3.one * size * 0.4f;
      go.AddComponent<MeshFilter>().sharedMesh = plug ? thick : thin; var r = go.AddComponent<MeshRenderer>(); r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
      var mat = ModelLib.Unlit(true); r.sharedMaterial = mat; if (plug) Bench.Overlay(mat);
      rings.Add(new Ring { go = go, mat = mat, size = size, t0 = now });
    }
    void Rings() {
      for (int i = rings.Count - 1; i >= 0; i--) {
        var r = rings[i]; float u = (float)((now - r.t0) / 520);
        if (u >= 1) { UnityEngine.Object.Destroy(r.go); UnityEngine.Object.Destroy(r.mat); rings.RemoveAt(i); continue; }
        r.go.transform.localScale = Vector3.one * r.size * (0.4f + 0.9f * (1 - Mathf.Pow(1 - u, 3))); r.mat.SetColor("_BaseColor", Lab.Hex(0x4cc2ff, 0.9f * Mathf.Pow(1 - u, 1.5f)));
      }
    }
  }
}
