// Cables: where each one lies on the desk, the way round obstacles, tidy mode, radio links
// and the packets travelling along them. A line-by-line port of the routing in web/js/bench.js.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace BoardLab {
  public sealed class Obstacle { public string id; public Vector3[] poly, outer; public float cx, cz; }

  public sealed class Run {
    public Plug p; public Vector3 A, dA, B, dB, a1, a2, b1, b2, fa, fb;
    public float length, radius, floor; public int sign;
    public List<Vector3> pre = new List<Vector3>(), via, mids;
    public List<Obstacle> obs;
  }

  public sealed partial class Bench {
    const float GRID = 0.025f;
    static readonly Dictionary<string, int> CableColors = new Dictionary<string, int> { { "eth-cable", 0x2f6fd0 } };
    Material cableBase;
    GameObject wifiRoot; readonly List<LineRenderer> wifiLines = new List<LineRenderer>(); Material wifiMat;
    public Plug hl;
    public readonly List<Vector3> hlDots = new List<Vector3>(); public readonly List<float> hlDotSize = new List<float>();
    readonly List<(GameObject go, Curve3 curve, int dir, double t0)> pulses = new List<(GameObject, Curve3, int, double)>();
    Mesh pulseMesh; Material pulseA, pulseB;

    /// Footprints of everything standing on the desk, as polygons a cable must go around.
    List<Obstacle> Obstacles() {
      var o = new List<Obstacle>();
      foreach (var e in All) {
        if (e.foot == null || !e.group || e.kind == "selfplug" || e.kind == "cable") continue;
        if (e.obj["type"].S() == "block") continue;        // small things an arm carries about: cables do not dodge them
        if (Seated(e)) continue;                           // an adapter standing in the strip
        var f = e.foot; var g = e.group.localPosition; float yaw = Lab.YawOf(e.group.localRotation), c = Mathf.Cos(yaw), s = Mathf.Sin(yaw);
        Vector3[] Poly(float m) {
          var pts = new[] { new Vector2(f[0] - m, f[2] - m), new Vector2(f[1] + m, f[2] - m), new Vector2(f[1] + m, f[3] + m), new Vector2(f[0] - m, f[3] + m) };
          return pts.Select(q => new Vector3(g.x + q.x * c + q.y * s, 0, g.z - q.x * s + q.y * c)).ToArray();
        }
        o.Add(new Obstacle { id = e.id, poly = Poly(0.008f), outer = Poly(0.016f), cx = g.x, cz = g.z });
      }
      return o;
    }

    /// Waypoints the user has pinned this cable to.
    public List<Vector2> ViaOf(Plug p) {
      var l = new List<Vector2>();
      if (p.owner.Props["via"]?[p.cable] is JArray a) foreach (var v in a) if (v is JArray q && q.Count >= 2) l.Add(new Vector2(q[0].F(), q[1].F()));
      return l;
    }

    static int HashSign(string s) { int h = 0; foreach (char c in s) h = unchecked(h * 31 + c); return (h & 1) != 0 ? 1 : -1; }
    static float PathLength(IList<Vector3> pts) { float n = 0; for (int i = 1; i < pts.Count; i++) n += Vector3.Distance(pts[i], pts[i - 1]); return n; }
    static List<Vector3> Chain(Vector3 a, Vector3 b, IEnumerable<Vector3> mid, Vector3 c, Vector3 d) { var l = new List<Vector3> { a, b }; if (mid != null) l.AddRange(mid); l.Add(c); l.Add(d); return l; }

    /// Both ends of the cable that plug `p` draws, where each lands on the desk, and what is in its way.
    Run CableEnds(Plug p, List<Obstacle> obs) {
      Vector3 A, dA, B, dB; float length;
      var skip = new HashSet<string>();
      var pm = Lab.Mat(p.mesh);
      if (p.owner.kind == "cable") {
        if (p.cable != "a") return null;                   // one cable, drawn from end a to end b
        var q = p.owner.plugs[1]; var qm = Lab.Mat(q.mesh);
        A = pm.MultiplyPoint3x4(p.exit); dA = pm.MultiplyVector(new Vector3(0, 0, 1)).normalized;
        B = qm.MultiplyPoint3x4(q.exit); dB = qm.MultiplyVector(new Vector3(0, 0, 1)).normalized;
        length = p.owner.per["cable"]["length"].F(1);
      } else if (p.spec != null && p.hasExit) {
        CableOrigin(p, out A, out dA);
        B = pm.MultiplyPoint3x4(p.exit); dB = pm.MultiplyVector(new Vector3(0, 0, 1)).normalized;
        length = p.SpecLength;
      } else return null;
      float radius = p.flatWidth > 0 ? 0.0004f : p.radius, floor = radius + 0.0006f;
      // An adapter standing in a power strip: its lead must drop beside the strip, not through it.
      Entity seat = null;
      if (p.owner.bodyPlug != null) HostOf(p.owner.bodyPlug.key, out seat, out _);
      var run = new Run { p = p, A = A, dA = dA, B = B, dB = dB, length = length, radius = radius, floor = floor, sign = HashSign(p.key) };
      if (seat != null) {
        skip.Add(seat.id);
        var centre = seat.group.localPosition; var axis = seat.group.localRotation * new Vector3(1, 0, 0); float half = (seat.size.z > 0 ? seat.size.z : 0.06f) / 2;
        Landings(run, true, centre, axis, half);
      } else Landings(run, false, default, default, 0);
      // A cable cannot avoid something one of its ends is inside of (or lies on top of).
      run.obs = obs.Where(o => !skip.Contains(o.id) && !InPoly(run.a2, o.poly) && !InPoly(run.b2, o.poly)).ToList();
      var via = drag?.via == p ? drag.list : ViaOf(p);
      run.via = via.Count > 0 ? via.Select(v => new Vector3(v.x, floor, v.y)).ToList() : null;
      // Pinned points that the cable can no longer reach (an end was moved away) are ignored.
      if (run.via != null && PathLength(Chain(A, run.a2, run.via, run.b2, B)) > length * 1.12f && drag?.via != p) run.via = null;
      return run;
    }

    /// Where each end of a cable comes down onto the desk, and the points it passes on the way there.
    static void Landings(Run r, bool avoid, Vector3 centre, Vector3 axis, float half) {
      void End(Vector3 P, Vector3 d, Vector3 other, out Vector3 stub, out Vector3 land) {
        stub = P + d * 0.018f;
        var flat = new Vector3(d.x, 0, d.z);
        float reach = 0.03f + Lab.Clamp((P.y - r.floor) * 1.1f, 0, 0.09f);      // higher connectors land further out
        if (flat.sqrMagnitude < 0.05f) {
          // The cable leaves straight up or down: let it fall towards where it is going, clear of what it stands on.
          flat = new Vector3(other.x - P.x, 0, other.z - P.z);
          reach += 0.05f;
        }
        land = P + (flat.sqrMagnitude > 1e-6f ? flat.normalized : flat) * reach;
        Lab.ClampToDesk(ref land.x, ref land.z, 0.008f);
        land.y = r.floor;
      }
      End(r.A, r.dA, r.B, out r.a1, out r.a2);
      End(r.B, r.dB, r.A, out r.b1, out r.b2);
      if (avoid) {
        // Leave over whichever long side of the strip faces the destination.
        var side = new Vector3(-axis.z, 0, axis.x);
        if (Vector3.Dot(side, r.B - centre) < 0) side = -side;
        var onAxis = centre + axis * Vector3.Dot(r.A - centre, axis);
        var over = onAxis + side * (half + 0.018f); over.y = Mathf.Max(r.floor, r.A.y * 0.55f);
        r.a2 = onAxis + side * (half + 0.055f); r.a2.y = r.floor;
        r.pre.Add(over);
      }
      r.fa = FlatDir(r.dA, r.B, r.A).normalized; r.fb = FlatDir(r.dB, r.A, r.B).normalized;
    }

    /// Horizontal direction a cable end faces; falls back to "towards the other end".
    static Vector3 FlatDir(Vector3 d, Vector3 other, Vector3 P) {
      var f = new Vector3(d.x, 0, d.z);
      if (f.sqrMagnitude < 0.05f) f = new Vector3(other.x - P.x, 0, other.z - P.z);
      if (f.sqrMagnitude < 1e-8f) f = new Vector3(1, 0, 0);
      return f;
    }

    public static int ways, tubes;
    /// A number that changes when the ends of a cable, or any obstacle it could reach, move.
    static long WayKey(Run run) => WayKey(run, Reach(run, run.length), false);
    /// The part of the desk a cable's route can pass through: x0, x1, z0, z1.
    static Vector4 Reach(Run run, float m, bool via = false) {
      Vector3 a = run.a2, b = run.b2;
      float x0 = Mathf.Min(a.x, b.x), x1 = Mathf.Max(a.x, b.x), z0 = Mathf.Min(a.z, b.z), z1 = Mathf.Max(a.z, b.z);
      if (via && run.via != null) foreach (var v in run.via) { x0 = Mathf.Min(x0, v.x); x1 = Mathf.Max(x1, v.x); z0 = Mathf.Min(z0, v.z); z1 = Mathf.Max(z1, v.z); }
      return new Vector4(x0 - m, x1 + m, z0 - m, z1 + m);
    }
    static long WayKey(Run run, Vector4 reach, bool tidy) {
      long h = 1469598103934665603L;
      void N(float v) { h = unchecked((h ^ (long)Mathf.RoundToInt(v * 10000)) * 1099511628211L); }
      Vector3 a = run.a2, b = run.b2;
      float x0 = reach.x, x1 = reach.y, z0 = reach.z, z1 = reach.w;
      N(a.x); N(a.z); N(b.x); N(b.z); N(run.floor);
      if (tidy) { N(run.fa.x); N(run.fa.z); N(run.fb.x); N(run.fb.z); if (run.via != null) foreach (var v in run.via) { N(v.x); N(v.z); } N(run.via?.Count ?? -1); }
      foreach (var o in run.obs) {
        float ox0 = float.MaxValue, ox1 = float.MinValue, oz0 = float.MaxValue, oz1 = float.MinValue;
        foreach (var q in o.poly) { ox0 = Mathf.Min(ox0, q.x); ox1 = Mathf.Max(ox1, q.x); oz0 = Mathf.Min(oz0, q.z); oz1 = Mathf.Max(oz1, q.z); }
        if (ox1 < x0 || ox0 > x1 || oz1 < z0 || oz0 > z1) continue;
        foreach (var q in o.poly) { N(q.x); N(q.z); }
      }
      return h;
    }

    void DrawCable(Run run) {
      var p = run.p;
      if (run.mids == null) {
        if (run.via != null) run.mids = run.via;
        else {
          // Finding a way round obstacles is the costly part; it is found again only when an end or something within the cable's reach has moved.
          long wk = WayKey(run);
          if (p.way == null || p.wayKey != wk) { p.way = Detour(run.a2, run.b2, run.obs, 0).Select(c => new Vector3(c.x, run.floor, c.z)).ToList(); p.wayKey = wk; ways++; }
          run.mids = p.way;
        }
      }
      var sb = new StringBuilder();
      void K(Vector3 v) { sb.Append(v.x.ToString("F4")).Append(',').Append(v.y.ToString("F4")).Append(',').Append(v.z.ToString("F4")).Append('|'); }
      K(run.A); K(run.dA); K(run.B); K(run.dB); foreach (var m in run.mids) K(m);
      if (tidy) sb.Append("tidy");
      string key = sb.ToString();
      if (key == p.cableKey) return;
      p.cableKey = key; tubes++;
      var curve = p.curve = CableCurve(run, tidy);
      if (!p.cableGo) {
        p.cableGo = new GameObject("cable " + p.key);
        p.cableGo.transform.SetParent(Lab.Root, false);
        p.cableMesh = new Mesh { name = "cable" }; p.cableMesh.MarkDynamic();
        p.cableGo.AddComponent<MeshFilter>().sharedMesh = p.cableMesh;
        var r = p.cableGo.AddComponent<MeshRenderer>();
        int color = p.flatWidth > 0 ? 0xd8d2c4 : p.owner.per?["cable"]?["color"] != null ? p.owner.per["cable"]["color"].I() : CableColors.TryGetValue(p.owner.Role ?? "", out var cc) ? cc : 0x17181b;
        var mat = p.cableMat = ModelLib.Lit();
        mat.SetColor("_BaseColor", Lab.Hex(color)); mat.SetFloat("_Smoothness", 0.35f); mat.SetFloat("_Metallic", 0);
        if (p.flatWidth > 0) mat.SetFloat("_Cull", 0);
        r.sharedMaterial = mat;
      }
      if (p.flatWidth > 0) Shapes.Ribbon(p.cableMesh, curve, p.flatWidth); else Shapes.Tube(p.cableMesh, curve, tidy ? 220 : 120, p.radius, 8);
      if (hl == p) MarkCable(p);
    }

    /// A cable lying on the desk between two ends (see cableCurve in bench.js).
    static Curve3 CableCurve(Run run, bool tidy) {
      Vector3 A = run.A, B = run.B, a1 = run.a1, a2 = run.a2, b1 = run.b1, b2 = run.b2; float floor = run.floor;
      var pts = new List<Vector3> { A, a1 }; pts.AddRange(run.pre);
      if (tidy) { pts.Add(a2); pts.AddRange(run.mids); pts.Add(b2); pts.Add(b1); pts.Add(B); return RoundedPath(pts, 0.014f, floor); }
      float span = Vector3.Distance(a2, b2);
      if (run.mids.Count > 0) { pts.Add(a2); pts.AddRange(run.mids); pts.Add(b2); }
      else if (span > 0.02f) {
        float used = Vector3.Distance(A, a2) + Vector3.Distance(B, b2);
        float ratio = Lab.Clamp((run.length - used) / span, 1, 1.18f);
        float bow = span * Mathf.Sqrt(0.375f * (ratio - 1)) * run.sign;
        var side = -new Vector3(b2.z - a2.z, 0, a2.x - b2.x).normalized;
        // Slack bows to one side; if something stands there, bow the other way or lie straight.
        Vector3 Mid(float k) => Vector3.Lerp(a2, b2, 0.5f) + side * (bow * k);
        bool Blocked(float k) => run.obs.Any(o => ClipSeg(a2, Mid(k), o.poly, out _, out _) || ClipSeg(Mid(k), b2, o.poly, out _, out _));
        if (Blocked(1)) bow = Blocked(-1) ? 0 : -bow;
        pts.Add(a2);
        foreach (float t in new[] { 0.25f, 0.5f, 0.75f }) pts.Add(Vector3.Lerp(a2, b2, t) + side * (bow * 4 * t * (1 - t)));
        pts.Add(b2);
      } else {
        var mid = Vector3.Lerp(a1, b1, 0.5f); mid.y = Mathf.Max(floor, mid.y - 0.01f); pts.Add(mid);
      }
      pts.Add(b1); pts.Add(B);
      // Splines overshoot where the cable meets the desk; resample and keep it on top.
      var samples = new CatmullRom(pts, true).GetSpacedPoints(96);
      for (int i = 0; i < samples.Length; i++) samples[i].y = Mathf.Max(floor, samples[i].y);
      return new CatmullRom(samples, false, 0.5f);
    }

    // ------------------------------------------------- routing round obstacles
    static bool InPoly(Vector3 p, Vector3[] poly) {
      bool inside = false;
      for (int i = 0, j = poly.Length - 1; i < poly.Length; j = i++) {
        var a = poly[i]; var b = poly[j];
        if ((a.z > p.z) != (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) inside = !inside;
      }
      return inside;
    }

    /// Part of segment a-b that lies inside a convex polygon: t0..t1; false if it misses.
    static bool ClipSeg(Vector3 a, Vector3 b, Vector3[] poly, out float t0, out float t1) {
      float cx = 0, cz = 0;
      foreach (var p in poly) { cx += p.x / poly.Length; cz += p.z / poly.Length; }
      t0 = 0; t1 = 1;
      float dx = b.x - a.x, dz = b.z - a.z;
      for (int i = 0; i < poly.Length; i++) {
        var p = poly[i]; var q = poly[(i + 1) % poly.Length];
        float nx = q.z - p.z, nz = p.x - q.x;
        if (nx * (cx - p.x) + nz * (cz - p.z) > 0) { nx = -nx; nz = -nz; }      // make the normal point outwards
        float num = nx * (a.x - p.x) + nz * (a.z - p.z), den = nx * dx + nz * dz;
        if (Mathf.Abs(den) < 1e-12f) { if (num > 0) return false; continue; }
        float t = -num / den;
        if (den < 0) t0 = Mathf.Max(t0, t); else t1 = Mathf.Min(t1, t);
        if (t0 > t1) return false;
      }
      return t1 - t0 > 1e-4f;
    }
    static bool Hits(Vector3 a, Vector3 b, Vector3[] poly) => ClipSeg(a, b, poly, out _, out _);

    /// Corner points that take a straight run from a to b round whatever stands in between.
    static List<Vector3> Detour(Vector3 a, Vector3 b, List<Obstacle> obs, int depth) {
      Obstacle hit = null; float ht = float.PositiveInfinity;
      foreach (var o in obs) if (ClipSeg(a, b, o.poly, out float c0, out _) && c0 < ht) { ht = c0; hit = o; }
      if (hit == null || depth > 3) return new List<Vector3>();
      float dx = b.x - a.x, dz = b.z - a.z;
      var rest = obs.Where(o => o != hit).ToList();
      var sides = new[] { new List<Vector3>(), new List<Vector3>() };
      foreach (var c in hit.outer) sides[dx * (c.z - a.z) - dz * (c.x - a.x) > 0 ? 0 : 1].Add(c);
      var best = new List<Vector3>(); float bestLen = float.PositiveInfinity;
      foreach (var corners in sides) {
        if (corners.Count == 0) continue;
        corners.Sort((p, q) => ((p.x - q.x) * dx + (p.z - q.z) * dz).CompareTo(0f));
        var path = new List<Vector3>(); var prev = a; float len = 0;
        for (int ci = 0; ci <= corners.Count; ci++) {
          bool last = ci == corners.Count; var c = last ? b : corners[ci];
          path.AddRange(Detour(prev, c, rest, depth + 1));
          if (!last) { path.Add(c); var cl = Lab.ClampToDesk(c.x, c.z, 0.008f); if (Mathf.Sqrt((cl.x - c.x) * (cl.x - c.x) + (cl.y - c.z) * (cl.y - c.z)) > 1e-3f) len += 10; }      // would hang off the desk
          prev = c;
        }
        // Drop corners the cable does not need to touch.
        for (int i = 0; i < path.Count; i++) {
          var p = i > 0 ? path[i - 1] : a; var q = i + 1 < path.Count ? path[i + 1] : b;
          if (!obs.Any(o => Hits(p, q, o.poly))) { path.RemoveAt(i); i--; }
        }
        var full = new List<Vector3> { a }; full.AddRange(path); full.Add(b);
        len += PathLength(full);
        if (len < bestLen) { bestLen = len; best = path; }
      }
      return best;
    }

    /// Parameter (0..1) of the point on a curve nearest to `p`, looking along the desk.
    static float NearestT(Curve3 curve, Vector3 p) {
      float best = 0, bd = float.PositiveInfinity;
      for (int i = 0; i <= 80; i++) { var q = curve.GetPointAt(i / 80f); float d = (q.x - p.x) * (q.x - p.x) + (q.z - p.z) * (q.z - p.z); if (d < bd) { bd = d; best = i / 80f; } }
      return best;
    }

    // ------------------------------------------------------------- tidy mode
    static float SnapG(float v) => Mathf.Round(v / GRID) * GRID;

    List<string> tidyOrder = new List<string>();
    void PlanTidy(List<Run> runs) {
      var routed = new List<(Vector3, Vector3)>();
      float Man(Run r) => Mathf.Abs(r.a2.x - r.b2.x) + Mathf.Abs(r.a2.z - r.b2.z);
      // Planning every cable is slow, and most of the time nearly nothing has moved. A cable keeps the route it had
      // unless its own ends or the obstacles in its reach changed, or a cable placed before it now lies elsewhere within that reach.
      var ordered = runs.OrderBy(Man).ToList();
      var names = ordered.Select(r => r.p.key).ToList();
      bool all = !names.SequenceEqual(tidyOrder); tidyOrder = names;
      var changed = new List<Vector4>();
      void Mark(List<(Vector3, Vector3)> segs) { if (segs != null) foreach (var s in segs) changed.Add(new Vector4(Mathf.Min(s.Item1.x, s.Item2.x), Mathf.Max(s.Item1.x, s.Item2.x), Mathf.Min(s.Item1.z, s.Item2.z), Mathf.Max(s.Item1.z, s.Item2.z))); }
      foreach (var run in ordered) {
        var pl = run.p; var reach = Reach(run, 0.45f, true); long tk = WayKey(run, reach, true);
        bool redo = all || pl.tidy == null || pl.tidyKey != tk;
        if (!redo) foreach (var c in changed) if (!(c.y < reach.x || c.x > reach.y || c.w < reach.z || c.z > reach.w)) { redo = true; break; }
        if (!redo) { run.mids = pl.tidy.Select(p => new Vector3(p.x, run.floor, p.z)).ToList(); routed.AddRange(pl.tidySegs); continue; }
        ways++;
        var cands = run.via != null ? new List<List<Vector3>> { OrthoThrough(run) } : TidyCandidates(run);
        var best = cands[0]; float bestCost = float.PositiveInfinity;
        foreach (var c in cands) { float cost = TidyCost(run, c, routed); if (cost < bestCost) { bestCost = cost; best = c; } }
        // Two corners: the lane between them can slide sideways to lie next to, not on, another cable.
        if (run.via == null && best.Count == 2) {
          bool alongX = Mathf.Abs(best[0].x - best[1].x) < 1e-6f;
          foreach (int k in new[] { 1, -1, 2, -2, 3, -3 }) {
            if (!SegsOf(run, best).Any(s => routed.Any(r => Overlaps(s, r)))) break;
            var moved = best.Select(p => alongX ? new Vector3(p.x + k * 0.009f, p.y, p.z) : new Vector3(p.x, p.y, p.z + k * 0.009f)).ToList();
            float cost = TidyCost(run, moved, routed);
            if (cost < bestCost) { bestCost = cost; best = moved; }
          }
        }
        run.mids = best.Select(p => new Vector3(p.x, run.floor, p.z)).ToList();
        var segs = SegsOf(run, best);
        if (pl.tidySegs == null || !pl.tidySegs.SequenceEqual(segs)) { Mark(pl.tidySegs); Mark(segs); }
        pl.tidy = best; pl.tidySegs = segs; pl.tidyKey = tk;
        routed.AddRange(segs);
      }
    }

    static List<(Vector3, Vector3)> SegsOf(Run run, List<Vector3> mids) {
      var pts = new List<Vector3> { run.a2 }; pts.AddRange(mids); pts.Add(run.b2);
      var o = new List<(Vector3, Vector3)>();
      for (int i = 1; i < pts.Count; i++) if (Mathf.Sqrt(Sq(pts[i].x - pts[i - 1].x) + Sq(pts[i].z - pts[i - 1].z)) > 1e-4f) o.Add((pts[i - 1], pts[i]));
      return o;
    }
    static float Sq(float v) => v * v;

    static List<List<Vector3>> TidyCandidates(Run run) {
      Vector3 a = run.a2, b = run.b2; var o = new List<List<Vector3>>();
      if (Mathf.Abs(a.x - b.x) < 0.004f || Mathf.Abs(a.z - b.z) < 0.004f) o.Add(new List<Vector3>());
      o.Add(new List<Vector3> { new Vector3(b.x, 0, a.z) }); o.Add(new List<Vector3> { new Vector3(a.x, 0, b.z) });
      List<float> Lanes(bool x) {
        float av = x ? a.x : a.z, bv = x ? b.x : b.z, lo = Mathf.Min(av, bv), hi = Mathf.Max(av, bv);
        var set = new List<float> { SnapG((lo + hi) / 2), SnapG(lo - 0.04f), SnapG(hi + 0.04f) };
        foreach (var ob in run.obs) {
          var v = ob.poly.Select(p => x ? p.x : p.z).ToArray(); float mn = v.Min() - 0.015f, mx = v.Max() + 0.015f;
          foreach (float m in new[] { mn, mx }) if (m > lo - 0.4f && m < hi + 0.4f) set.Add(Mathf.Round(m * 1000) / 1000);
        }
        return set.Distinct().ToList();
      }
      foreach (float x in Lanes(true)) o.Add(new List<Vector3> { new Vector3(x, 0, a.z), new Vector3(x, 0, b.z) });
      foreach (float z in Lanes(false)) o.Add(new List<Vector3> { new Vector3(a.x, 0, z), new Vector3(b.x, 0, z) });
      return o;
    }

    /// Square-cornered path through the points a cable is pinned to.
    static List<Vector3> OrthoThrough(Run run) {
      var pts = new List<Vector3> { run.a2 }; pts.AddRange(run.via); pts.Add(run.b2);
      var o = new List<Vector3>();
      for (int i = 1; i < pts.Count; i++) {
        var p = pts[i - 1]; var q = pts[i];
        if (Mathf.Abs(p.x - q.x) > 0.004f && Mathf.Abs(p.z - q.z) > 0.004f) {
          var c1 = new Vector3(q.x, 0, p.z); var c2 = new Vector3(p.x, 0, q.z);
          int H(Vector3 c) => run.obs.Count(ob => Hits(p, c, ob.poly) || Hits(c, q, ob.poly));
          o.Add(H(c2) < H(c1) ? c2 : c1);
        }
        if (i < pts.Count - 1) o.Add(new Vector3(q.x, 0, q.z));
      }
      return o;
    }

    static float TidyCost(Run run, List<Vector3> mids, List<(Vector3, Vector3)> routed) {
      var segs = SegsOf(run, mids);
      if (segs.Count == 0) return 0;
      float cost = 0.05f * (segs.Count - 1);
      Vector2 D((Vector3, Vector3) s) { float n = Mathf.Sqrt(Sq(s.Item2.x - s.Item1.x) + Sq(s.Item2.z - s.Item1.z)); return new Vector2((s.Item2.x - s.Item1.x) / n, (s.Item2.z - s.Item1.z) / n); }
      // Setting off against the way the connector faces (or arriving that way) folds the cable back on itself.
      float Fold(float d) => d < -0.5f ? 0.8f : d < 0.5f ? 0.03f : 0;
      var f = D(segs[0]); var l = D(segs[segs.Count - 1]);
      cost += Fold(f.x * run.fa.x + f.y * run.fa.z) + Fold(-(l.x * run.fb.x + l.y * run.fb.z));
      foreach (var m in mids) { var c = Lab.ClampToDesk(m.x, m.z, 0.008f); if (Mathf.Sqrt(Sq(c.x - m.x) + Sq(c.y - m.z)) > 1e-3f) cost += 5; }
      foreach (var s in segs) {
        cost += Mathf.Sqrt(Sq(s.Item2.x - s.Item1.x) + Sq(s.Item2.z - s.Item1.z));
        foreach (var ob in run.obs) if (Hits(s.Item1, s.Item2, ob.poly)) cost += 3;
        foreach (var r in routed) cost += Crosses(s, r) ? 0.12f : Overlaps(s, r) ? 0.25f : 0;
      }
      return cost;
    }

    static bool Crosses((Vector3 a, Vector3 b) s, (Vector3 c, Vector3 d) r) {
      float O(Vector3 p, Vector3 q, Vector3 t) => Mathf.Sign((q.x - p.x) * (t.z - p.z) - (q.z - p.z) * (t.x - p.x)) * (Mathf.Approximately((q.x - p.x) * (t.z - p.z) - (q.z - p.z) * (t.x - p.x), 0) ? 0 : 1);
      return O(s.a, s.b, r.c) * O(s.a, s.b, r.d) < 0 && O(r.c, r.d, s.a) * O(r.c, r.d, s.b) < 0;
    }

    /// Two lanes lying on top of each other for more than a centimetre.
    static bool Overlaps((Vector3 a, Vector3 b) s, (Vector3 c, Vector3 d) r) {
      for (int k = 0; k < 2; k++) {
        float au = k == 0 ? s.a.x : s.a.z, bu = k == 0 ? s.b.x : s.b.z, cu = k == 0 ? r.c.x : r.c.z, du = k == 0 ? r.d.x : r.d.z;
        float av = k == 0 ? s.a.z : s.a.x, bv = k == 0 ? s.b.z : s.b.x, cv = k == 0 ? r.c.z : r.c.x, dv = k == 0 ? r.d.z : r.d.x;
        if (Mathf.Abs(av - bv) > 1e-4f || Mathf.Abs(cv - dv) > 1e-4f || Mathf.Abs(av - cv) > 0.006f) continue;
        return Mathf.Min(Mathf.Max(au, bu), Mathf.Max(cu, du)) - Mathf.Max(Mathf.Min(au, bu), Mathf.Min(cu, du)) > 0.01f;
      }
      return false;
    }

    /// A polyline with its corners rounded off, as a curve that stays above `floor`.
    static Curve3 RoundedPath(List<Vector3> pts, float r, float floor) {
      var P = new List<Vector3>();
      for (int i = 0; i < pts.Count; i++) if (i == 0 || Vector3.Distance(pts[i], P[P.Count - 1]) > 1e-4f) P.Add(pts[i]);
      var o = new List<Vector3> { P[0] };
      void Line(Vector3 from, Vector3 to) { int n = Mathf.Max(1, Mathf.RoundToInt(Vector3.Distance(from, to) / 0.006f)); for (int i = 1; i <= n; i++) o.Add(Vector3.Lerp(from, to, (float)i / n)); }
      var prev = P[0];
      for (int i = 1; i < P.Count - 1; i++) {
        var c = P[i]; float k = Mathf.Min(r, Mathf.Min(Vector3.Distance(c, P[i - 1]) / 2, Vector3.Distance(c, P[i + 1]) / 2));
        var inP = c + (P[i - 1] - c).normalized * k; var outP = c + (P[i + 1] - c).normalized * k;
        Line(prev, inP);
        for (int j = 1; j <= 6; j++) { float t = j / 6f, u = 1 - t; o.Add(inP * (u * u) + c * (2 * u * t) + outP * (t * t)); }
        prev = outP;
      }
      Line(prev, P[P.Count - 1]);
      for (int i = 0; i < o.Count; i++) { var v = o[i]; v.y = Mathf.Max(floor, v.y); o[i] = v; }
      return new CatmullRom(o, false, 0.5f);
    }

    // ------------------------------------------------------------ radio links
    /// A dashed arc from each board to the router whose Wi-Fi it has joined.
    void DrawWifi() {
      if (!wifiRoot) {
        wifiRoot = new GameObject("wifi"); wifiRoot.transform.SetParent(Lab.Root, false);
        wifiMat = ModelLib.Unlit(true);
        var tex = new Texture2D(8, 1, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Repeat, filterMode = FilterMode.Point };
        for (int i = 0; i < 8; i++) tex.SetPixel(i, 0, i < 5 ? Color.white : new Color(1, 1, 1, 0));
        tex.Apply();
        wifiMat.SetTexture("_BaseMap", tex); wifiMat.SetColor("_BaseColor", Lab.Hex(0x4cc2ff, 0.85f));
      }
      wifiCurves.Clear();
      int n = 0;
      foreach (var w in wifi) {
        if (!entities.TryGetValue(w["board"].S(), out var a) || !entities.TryGetValue(w["router"].S(), out var b) || !a.group || !b.group) continue;
        var A = a.group.localPosition; A.y = 0.03f; var B = b.group.localPosition; B.y = 0.05f;
        var mid = Vector3.Lerp(A, B, 0.5f); mid.y = 0.1f + Vector3.Distance(A, B) * 0.22f;
        var curve = new QuadBezier(A, mid, B);
        if (n >= wifiLines.Count) {
          var go = new GameObject("link"); go.transform.SetParent(wifiRoot.transform, false);
          var lr = go.AddComponent<LineRenderer>();
          lr.useWorldSpace = false; lr.sharedMaterial = wifiMat; lr.widthMultiplier = 0.0016f; lr.textureMode = LineTextureMode.Tile; lr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off; lr.alignment = LineAlignment.View;
          wifiLines.Add(lr);
        }
        var line = wifiLines[n++];
        var pts = curve.GetPoints(40);
        line.positionCount = pts.Length; line.SetPositions(pts);
        line.textureScale = new Vector2(1f / 0.034f * 0.0016f, 1);
        line.gameObject.SetActive(true);
        wifiCurves[w["board"].S()] = curve;
      }
      for (int i = n; i < wifiLines.Count; i++) wifiLines[i].gameObject.SetActive(false);
    }

    // -------------------------------------------------------------- highlight
    /// Light up one cable (and mark both of its ends), or none.
    void Highlight(Plug p) {
      if (p != null && p.owner.kind == "cable") p = p.owner.plugs[0];
      if (p != null && !p.cableGo) p = null;
      if (hl == p) return;
      if (hl != null && hl.cableMat) hl.cableMat.SetColor("_EmissionColor", Color.black);
      hl = p;
      hlDots.Clear(); hlDotSize.Clear();
      if (p == null) return;
      ModelLib.SetEmission(p.cableMat, Lab.Hex(0x1e90ff), 0.9f);
      MarkCable(p);
    }

    /// Dots at both ends of the highlighted cable and at each point it is pinned to.
    void MarkCable(Plug p) {
      hlDots.Clear(); hlDotSize.Clear();
      if (p.curve == null) return;
      hlDots.Add(p.curve.GetPointAt(0)); hlDotSize.Add(0.028f); hlDots.Add(p.curve.GetPointAt(1)); hlDotSize.Add(0.028f);
      var via = drag?.via == p ? drag.list : ViaOf(p);
      foreach (var v in via) { hlDots.Add(new Vector3(v.x, 0.004f, v.y)); hlDotSize.Add(0.02f); }
    }

    // --------------------------------------------------------------- traffic
    /// Show packets travelling along an Ethernet cable.
    public void Pulse(string cableId, int ab, int ba) {
      Curve3 curve = null;
      if (cableId.StartsWith("wifi:")) wifiCurves.TryGetValue(cableId.Substring(5), out curve);
      else if (entities.TryGetValue(cableId, out var e) && e.plugs.Count > 0) curve = e.plugs[0].curve;
      if (curve == null) return;
      if (!pulseMesh) {
        pulseMesh = Shapes.Sphere(0.0045f, 10, 8);
        pulseA = ModelLib.Unlit(); pulseA.SetColor("_BaseColor", Lab.Hex(0x7dffb0)); pulseB = ModelLib.Unlit(); pulseB.SetColor("_BaseColor", Lab.Hex(0xffd166));
      }
      void Spawn(int dir, int n) {
        for (int i = 0; i < Mathf.Min(n, 3); i++) {
          var go = new GameObject("pulse"); go.transform.SetParent(Lab.Root, false);
          go.AddComponent<MeshFilter>().sharedMesh = pulseMesh;
          var r = go.AddComponent<MeshRenderer>(); r.sharedMaterial = dir > 0 ? pulseA : pulseB; r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
          go.SetActive(false);
          pulses.Add((go, curve, dir, Lab.Now + i * 90));
        }
      }
      if (ab > 0) Spawn(1, ab);
      if (ba > 0) Spawn(-1, ba);
    }

    void AnimatePulses() {
      double now = Lab.Now;
      for (int i = pulses.Count - 1; i >= 0; i--) {
        var m = pulses[i]; float t = (float)((now - m.t0) / 600);
        if (t >= 1) { UnityEngine.Object.Destroy(m.go); pulses.RemoveAt(i); continue; }
        m.go.SetActive(t >= 0);
        if (t >= 0) m.go.transform.localPosition = m.curve.GetPointAt(m.dir > 0 ? t : 1 - t);
      }
    }

    /// Pin a cable to these desk points; an empty list lets it lie naturally.
    public System.Threading.Tasks.Task<JToken> SetVia(Plug plug, List<Vector2> list) {
      if (plug.owner.kind == "cable") plug = plug.owner.plugs[0];
      var o = plug.owner; var via = o.Props["via"] as JObject != null ? (JObject)o.Props["via"].DeepClone() : new JObject();
      bool had = o.Props["via"]?[plug.cable] != null;
      if (list.Count > 0) { var a = new JArray(); foreach (var v in list) a.Add(new JArray(Math.Round(v.x, 4), Math.Round(v.y, 4))); via[plug.cable] = a; } else via.Remove(plug.cable);
      if (list.Count == 0 && !had) return System.Threading.Tasks.Task.FromResult<JToken>(JValue.CreateNull());
      o.Props["via"] = via; plug.cableKey = null; dirty = true;
      return api.Send("prop", Lab.Obj("id", o.id, "key", "via", "value", via));
    }
  }
}
