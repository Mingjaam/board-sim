// Pointer gestures on the bench (web/js/bench.js, "input"): move, rotate, plug in, unplug,
// pin a cable, rubber-band selection, hover descriptions. The UI layer (Ui.cs) feeds the
// events of the 3D view here with window coordinates (x from the left, y from the top).
using System;
using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace BoardLab {
  public struct Ptr { public Vector2 pos; public int button; public bool shift, ctrl, alt; public int buttons; public int id; }

  /// What is under the pointer.
  public sealed class Hit {
    public Entity entity; public Plug plug, line; public bool rotate; public JObject part; public Vector3 point; public Transform obj; public Vector2 uv; public bool hasUv; public float t;
  }
  public sealed class Candidate { public Entity entity; public Port port; public Pose pose; }

  public sealed class DragState {
    public Entity entity, rotate; public Plug plug, via;
    public bool moved, wasConnected; public Candidate target; public List<Candidate> candidates;
    public List<Vector2> list; public int idx; public Vector3 grab;            // pinning a cable
    public float a0, r0;                                                         // rotating
    public Vector3 start, offset; public List<(Entity en, Vector3 start)> group;  // moving
    public Vector3? rest;
  }

  public sealed partial class Bench {
    const float SNAP_PX = 52, DRAG_LIFT = 0.025f;
    public DragState drag;
    public Entity hoverEnt;
    public List<Candidate> markers = new List<Candidate>(); public Candidate markerHot; public bool markersBright;
    public (Plug plug, List<Candidate> candidates)? armed;
    public Vector2? box; public Vector2 boxNow;       // rubber band, window coordinates
    Vector2? downAt, rightAt; bool pendingDeselect, memoDragging; Vector3 memoOffset;
    double lastMove;
    public Func<Ptr, bool> capture;                  // the page may take pointer events first (control mode, hand on the arm)
    public string cursor = "";

    Transform ring, ringTorus, ringKnob, hoverMark, selRoot; GameObject grid;
    readonly List<Transform> selMarks = new List<Transform>();
    Mesh selMesh; Material selMat, hoverMat;
    GeoData ringTorusGeo, ringKnobGeo;

    void InitMarks() {
      // Rotation handle shown around the selected object.
      var blue = ModelLib.Unlit(true); blue.SetColor("_BaseColor", Lab.Hex(0x4cc2ff, 0.55f)); Overlay(blue);
      var solid = ModelLib.Unlit(true); solid.SetColor("_BaseColor", Lab.Hex(0x4cc2ff, 1)); Overlay(solid);
      ring = new GameObject("ring").transform; ring.SetParent(Lab.Root, false);
      var tm = Shapes.Torus(1, 0.012f, 8, 72); var km = Shapes.Sphere(0.07f, 20, 14);
      ringTorus = MarkObj("torus", ring, tm, blue); ringTorus.localRotation = Lab.RotX(Mathf.PI / 2);
      ringKnob = MarkObj("knob", ring, km, solid); ringKnob.localPosition = new Vector3(0, 0, 1);
      ringTorusGeo = GeoOf(tm); ringKnobGeo = GeoOf(km);
      ring.gameObject.SetActive(false);
      selMesh = Shapes.Torus(1, 0.03f, 6, 48);
      selMat = ModelLib.Unlit(true); selMat.SetColor("_BaseColor", Lab.Hex(0x4cc2ff, 0.5f)); Overlay(selMat);
      hoverMat = ModelLib.Unlit(true); hoverMat.SetColor("_BaseColor", new Color(1, 1, 1, 0.35f)); Overlay(hoverMat);
      selRoot = new GameObject("selection").transform; selRoot.SetParent(Lab.Root, false);
      hoverMark = MarkObj("hover", Lab.Root, selMesh, hoverMat); hoverMark.localRotation = Lab.RotX(Mathf.PI / 2); hoverMark.gameObject.SetActive(false);

      // Tidy mode: a faint grid over the desk tops.
      var v = new List<Vector3>(); float step = GRID * 2;
      foreach (var d in Lab.Desks) {
        for (float x = Mathf.Ceil(d[0] / step) * step; x <= d[1] + 1e-6f; x += step) { v.Add(new Vector3(x, 0.0012f, d[2])); v.Add(new Vector3(x, 0.0012f, d[3])); }
        for (float z = Mathf.Ceil(d[2] / step) * step; z <= d[3] + 1e-6f; z += step) { v.Add(new Vector3(d[0], 0.0012f, z)); v.Add(new Vector3(d[1], 0.0012f, z)); }
      }
      var gm = new Mesh { indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
      gm.SetVertices(v); gm.SetIndices(Enumerable.Range(0, v.Count).ToArray(), MeshTopology.Lines, 0);
      var gmat = ModelLib.Unlit(true); gmat.SetColor("_BaseColor", Lab.Hex(0x4cc2ff, 0.09f));
      grid = MarkObj("grid", Lab.Root, gm, gmat).gameObject; grid.SetActive(false);
    }
    internal static void Overlay(Material m) { m.SetFloat("_ZTest", (float)UnityEngine.Rendering.CompareFunction.Always); m.renderQueue = 4000; }
    static Transform MarkObj(string name, Transform parent, Mesh mesh, Material mat) {
      var go = new GameObject(name); go.transform.SetParent(parent, false); go.layer = 5;        // layer 5: helpers, hidden from the bench's own cameras
      go.AddComponent<MeshFilter>().sharedMesh = mesh;
      var r = go.AddComponent<MeshRenderer>(); r.sharedMaterial = mat; r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off; r.receiveShadows = false;
      return go.transform;
    }
    static GeoData GeoOf(Mesh m) { var g = new GeoData { pos = m.vertices, idx = m.triangles }; g.min = m.bounds.min; g.max = m.bounds.max; return g; }

    void PlaceRing() {
      // Thin rings under everything selected besides the main object.
      var extra = sel.Where(x => x != selected && x.group).ToList();
      while (selMarks.Count > extra.Count) { UnityEngine.Object.Destroy(selMarks[selMarks.Count - 1].gameObject); selMarks.RemoveAt(selMarks.Count - 1); }
      while (selMarks.Count < extra.Count) { var m = MarkObj("sel", selRoot, selMesh, selMat); m.localRotation = Lab.RotX(Mathf.PI / 2); selMarks.Add(m); }
      for (int i = 0; i < extra.Count; i++) { var g = extra[i].group.localPosition; selMarks[i].localPosition = new Vector3(g.x, 0.004f, g.z); selMarks[i].localScale = Vector3.one * (extra[i].radius + 0.02f); }
      var hv = hoverEnt;
      bool showH = hv != null && hv.group && drag == null && !sel.Contains(hv) && hv.kind != "cable" && entities.ContainsKey(hv.id);
      hoverMark.gameObject.SetActive(showH);
      if (showH) { var g = hv.group.localPosition; hoverMark.localPosition = new Vector3(g.x, 0.003f, g.z); hoverMark.localScale = Vector3.one * (hv.radius + 0.014f); }
      var e = selected;
      bool show = e != null && e.group && e.kind != "selfplug" && e.kind != "cable" && !HostOf(e.id + ":ac", out _, out _) && drag?.plug == null;
      ring.gameObject.SetActive(show);
      if (!show) return;
      float r = e.radius + 0.025f; var gp = e.group.localPosition;
      ring.localPosition = new Vector3(gp.x, 0.004f, gp.z);
      ring.localRotation = Lab.RotY(Lab.YawOf(e.group.localRotation));
      ring.localScale = Vector3.one * r;
      // Keep the handle a comfortable thickness on screen whatever the zoom.
      float k = Lab.Clamp(Vector3.Distance(rig.position, ring.localPosition) * 0.16f / r, 0.35f, 3);
      ringTorus.localScale = new Vector3(1, 1, k); ringKnob.localScale = Vector3.one * k;
    }

    // ------------------------------------------------------------------ pick
    static bool RayBox(Vector3 o, Vector3 d, Vector3 mn, Vector3 mx, float pad, float tMax) {
      float t0 = 0, t1 = tMax;
      for (int a = 0; a < 3; a++) {
        float inv = 1f / d[a], near = (mn[a] - pad - o[a]) * inv, far = (mx[a] + pad - o[a]) * inv;
        if (float.IsNaN(near) || float.IsNaN(far)) { if (o[a] < mn[a] - pad || o[a] > mx[a] + pad) return false; continue; }
        if (near > far) { float s = near; near = far; far = s; }
        if (near > t0) t0 = near; if (far < t1) t1 = far;
        if (t0 > t1) return false;
      }
      return true;
    }

    /// Nearest triangle of `geo` (placed by `t`) hit by the lab-space ray; t is the distance along the ray in units of |dir|.
    static bool RayGeo(Transform t, GeoData geo, Vector3 origin, Vector3 dir, ref float best, out Vector2 uv, out bool hasUv) {
      uv = default; hasUv = false;
      var inv = Lab.Inv(t);
      Vector3 o = inv.MultiplyPoint3x4(origin), d = inv.MultiplyVector(dir);
      if (!RayBox(o, d, geo.min, geo.max, 1e-5f, best)) return false;
      bool hit = false; var pos = geo.pos; var idx = geo.idx;
      for (int i = 0; i + 2 < idx.Length; i += 3) {
        Vector3 a = pos[idx[i]], e1 = pos[idx[i + 1]] - a, e2 = pos[idx[i + 2]] - a;
        var pv = Vector3.Cross(d, e2); float det = Vector3.Dot(e1, pv);
        if (det > -1e-14f && det < 1e-14f) continue;
        float id = 1f / det; var tv = o - a; float u = Vector3.Dot(tv, pv) * id;
        if (u < 0 || u > 1) continue;
        var qv = Vector3.Cross(tv, e1); float v = Vector3.Dot(d, qv) * id;
        if (v < 0 || u + v > 1) continue;
        float tt = Vector3.Dot(e2, qv) * id;
        if (tt <= 1e-6f || tt >= best) continue;
        best = tt; hit = true;
        if (geo.uv != null) { uv = geo.uv[idx[i]] * (1 - u - v) + geo.uv[idx[i + 1]] * u + geo.uv[idx[i + 2]] * v; hasUv = true; }
      }
      return hit;
    }

    static bool RaySphere(Vector3 o, Vector3 d, Vector3 c, float r, ref float best) {
      var oc = o - c; float a = Vector3.Dot(d, d), b = 2 * Vector3.Dot(oc, d), cc = Vector3.Dot(oc, oc) - r * r, disc = b * b - 4 * a * cc;
      if (disc < 0) return false;
      float t = (-b - Mathf.Sqrt(disc)) / (2 * a);
      if (t <= 0 || t >= best) return false;
      best = t; return true;
    }

    bool RayModel(ModelInstance m, Vector3 origin, Vector3 dir, ref float best, out PickPart part, out Vector2 uv, out bool hasUv) {
      part = null; uv = default; hasUv = false;
      if (m == null || !m.go.activeInHierarchy) return false;
      // The whole model's box first (its bounds move with it; drawn parts cover every pickable one).
      bool hit = false;
      foreach (var p in m.picks) {
        if (!p.t.gameObject.activeInHierarchy) continue;
        if (RayGeo(p.t, p.geo, origin, dir, ref best, out var u2, out var h2)) { hit = true; part = p; uv = u2; hasUv = h2; }
      }
      return hit;
    }

    public Hit Pick(Vector2 at) {
      rig.Ray(at, out var origin, out var dir);
      float best = float.MaxValue, lineBest = float.MaxValue, seenBest = float.MaxValue; Hit h = null, onLine = null, seen = null;
      var near = new List<(Plug p, Vector3 c, float t)>();      // connectors whose grab area is under the pointer
      // The rotation handle wins over whatever is behind it.
      if (ring.gameObject.activeSelf && selected != null) {
        float rb = float.MaxValue;
        bool r1 = RayGeo(ringTorus, ringTorusGeo, origin, dir, ref rb, out _, out _), r2 = RayGeo(ringKnob, ringKnobGeo, origin, dir, ref rb, out _, out _);
        if (r1 || r2) return new Hit { entity = selected, rotate = true, point = origin + dir * rb, t = rb };
      }
      if (RayModel(memo, origin, dir, ref best, out var mp, out _, out _)) h = new Hit { part = mp.part, point = origin + dir * best, t = best };
      foreach (var e in entities.Values) {
        if (e.group && e.model != null) {
          var b = BoundsCache(e);
          if (RayBox(origin, dir, b.min, b.max, 0.02f, e.kind == "selfplug" ? seenBest : best)) {
            if (e.kind == "selfplug") {
              if (RayModel(e.model, origin, dir, ref seenBest, out var sp, out var su, out var sh)) seen = new Hit { entity = e, plug = e.plugs[0], part = sp.part, point = origin + dir * seenBest, obj = sp.t, uv = su, hasUv = sh, t = seenBest };
            } else if (RayModel(e.model, origin, dir, ref best, out var part, out var uv, out var hasUv)) h = new Hit { entity = e, part = part.part, point = origin + dir * best, obj = part.t, uv = uv, hasUv = hasUv, t = best };
          }
        }
        foreach (var p in e.plugs) {
          if (p.mesh && p.mesh != e.group) {
            // Plugs are a few millimetres across: an invisible, finger-sized grab area goes with each.
            var c = Lab.Mat(p.mesh).MultiplyPoint3x4(new Vector3(0, 0, 0.008f));
            float g = float.MaxValue;
            if (RaySphere(origin, dir, c, 0.015f, ref g)) near.Add((p, c, g));
            if (RayModel(p.model, origin, dir, ref seenBest, out _, out _, out _)) seen = new Hit { entity = e, plug = p, point = origin + dir * seenBest, t = seenBest };
          }
          if (p.cableGo && p.curve != null && RayCable(p, origin, dir, ref lineBest)) onLine = new Hit { entity = e, line = p, point = origin + dir * lineBest, t = lineBest };
        }
        if (e.kind == "selfplug" && e.group) {
          var c = Lab.Mat(e.group).MultiplyPoint3x4(new Vector3(0, 0, 0.008f));
          float g = float.MaxValue;
          if (RaySphere(origin, dir, c, 0.015f, ref g)) near.Add((e.plugs[0], c, g));
        }
      }
      // The grab areas of neighbouring connectors overlap: the one that is seen there wins, then the one nearest to the pointer.
      if (seen != null && seen.t < best) h = seen;
      else {
        float bd = float.MaxValue, solid = best;
        foreach (var n in near) {
          if (n.t >= solid) continue;
          float d = Vector2.Distance(rig.Project(n.c, out _), at);
          if (d < bd) { bd = d; h = new Hit { entity = n.p.owner, plug = n.p, point = origin + dir * n.t, t = n.t }; }
        }
      }
      if (onLine == null || h != null && h.t <= onLine.t) return h;
      return EndInstead(onLine, h, at) ?? onLine;
    }

    const float END_NEAR = 0.03f, END_PX = 22;      // this close to its end (metres, or screen pixels when zoomed out) a cable is held by its connector

    /// The pointer is on a cable. A connector is small and cables lie over it, so it wins over the cable when it is
    /// right behind it (`under`), or when the cable was hit close to its own end. Null: it is the cable that is meant.
    Hit EndInstead(Hit on, Hit under, Vector2 at) {
      var line = on.line; var own = line.owner; var point = on.point; bool loose = own.kind == "cable";
      foreach (var v in ViaOf(loose ? own.plugs[0] : line)) if (Vector2.Distance(v, new Vector2(point.x, point.z)) < 0.015f) return null;      // a spot it is pinned to: that is what gets dragged
      if (under?.plug != null) return under;
      float length = loose ? own.per["cable"]["length"].F(1) : line.SpecLength, bd = float.MaxValue; Hit best = null;
      void End(Vector3 p, Plug plug) {
        float d = Vector3.Distance(p, point), px = Vector2.Distance(rig.Project(p, out bool front), at);
        if ((d < END_NEAR || front && px < END_PX && d < Mathf.Min(0.12f, length * 0.2f)) && d < bd) { bd = d; best = new Hit { entity = own, plug = plug, point = point, t = on.t }; }
      }
      foreach (var p in loose ? own.plugs : new List<Plug> { line }) if (p.mesh) End(Lab.Mat(p.mesh).MultiplyPoint3x4(new Vector3(0, 0, 0.008f)), p);
      // An adapter in a socket is pulled out by its body: the start of its lead counts as that.
      if (!loose && own.bodyPlug != null && Seated(own)) End(line.curve.GetPointAt(0), null);
      return best;
    }

    readonly Dictionary<Entity, (Bounds b, Vector3 p, Quaternion q, int frame)> boundsCache = new Dictionary<Entity, (Bounds, Vector3, Quaternion, int)>();
    Bounds BoundsCache(Entity e) {
      var lp = e.group.localPosition; var lq = e.group.localRotation;
      bool moving = e.type == "piper_arm";
      if (!moving && boundsCache.TryGetValue(e, out var c) && c.p == lp && c.q == lq) return c.b;
      var b = BoxOf(e.group);
      boundsCache[e] = (b, lp, lq, Time.frameCount);
      return b;
    }

    /// A cable is a thin tube: it is picked as a chain of short capsules along its curve.
    static bool RayCable(Plug p, Vector3 origin, Vector3 dir, ref float best) {
      const int n = 48; float r = Mathf.Max(p.radius, 0.0025f) * 1.6f;
      var dn = dir.normalized; bool hit = false;
      var prev = p.curve.GetPointAt(0);
      for (int i = 1; i <= n; i++) {
        var cur = p.curve.GetPointAt((float)i / n);
        // Closest approach between the ray and the segment prev-cur.
        Vector3 u = cur - prev, w = origin - prev;
        float a = Vector3.Dot(dn, dn), b = Vector3.Dot(dn, u), c = Vector3.Dot(u, u), d = Vector3.Dot(dn, w), e2 = Vector3.Dot(u, w), den = a * c - b * b;
        float s, t;
        if (den < 1e-12f) { s = 0; t = c > 0 ? e2 / c : 0; } else { s = (b * e2 - c * d) / den; t = (a * e2 - b * d) / den; }
        t = Mathf.Clamp01(t); s = Vector3.Dot(prev + u * t - origin, dn);
        if (s > 0) {
          float dist = Vector3.Distance(origin + dn * s, prev + u * t), ts = s / dir.magnitude;
          if (dist < r && ts < best) { best = ts; hit = true; }
        }
        prev = cur;
      }
      return hit;
    }

    /// Point on the desk surface (or a plane `y` above it) under a window position.
    public bool DeskPoint(Vector2 at, out Vector3 p, float y = 0) {
      rig.Ray(at, out var o, out var d);
      p = default;
      if (Mathf.Abs(d.y) < 1e-9f) return false;
      float t = (y - o.y) / d.y;
      if (t < 0) return false;
      p = o + d * t; return true;
    }

    // ----------------------------------------------------------------- input
    public void PointerLeave() { hoverEnt = null; api.OnHover(null, null, null, 0, 0); }

    public void Wheel(Ptr e, float deltaY) {
      // While carrying an object, the wheel turns it instead of zooming.
      var en = drag?.entity;
      if (en != null) { SetRot(en, en.RotY + Mathf.Sign(deltaY) * (e.shift ? 1 : 7.5f) * Mathf.PI / 180); return; }
      var pivot = DeskPoint(e.pos, out var p) ? p : rig.target;
      rig.Wheel(deltaY, pivot);
    }

    public void DoubleClick(Ptr e) {
      var h = Pick(e.pos);
      Disarm();
      if (h?.entity == null) {
        // Empty desk: bring that spot to the centre of the view.
        if (DeskPoint(e.pos, out var p) && Vector3.Distance(p, rig.target) < 5) rig.FlyTo(rig.position + (p - rig.target), p, 400);
        return;
      }
      if (h.rotate) return;
      if (h.line != null) { SetVia(h.line, new List<Vector2>()); return; }      // a cable: let it lie naturally again
      // A plug that is in a port (or an adapter in a socket): pull it out.
      string key = h.plug != null ? h.plug.key : h.entity.bodyPlug?.key;
      if (key != null && conns.ContainsKey(key) && (h.plug != null || h.entity.Role == "power")) {
        var c = new Dictionary<string, Conn>(conns); c.Remove(key); conns = c; dirty = true;
        api.Send("disconnect", Lab.Obj("plug", key)).Then(null, err => api.Toast(err.Message, true));
        return;
      }
      api.OnActivate(h.entity, h);
    }

    /// After a plain click on a plug: show where it fits and let the next click pick a port.
    void Arm(Plug plug) {
      if (plug == null) return;
      var cands = Candidates(plug);
      if (cands.Count == 0) return;
      armed = (plug, cands);
      ShowMarkers(cands, true); markersBright = true;
      api.OnHint("꽂을 곳(파란 원)을 클릭하세요 · 끌어서 꽂아도 됩니다 · Esc 취소");
    }
    public void Disarm() {
      if (armed == null) return;
      armed = null; markers = new List<Candidate>(); markersBright = false;
      api.OnHint("");
    }

    public void Down(Ptr e) {
      if (capture != null && capture(e)) return;
      if (e.button == 2) { rightAt = e.pos; rig.Down(e.pos, 2, false); return; }
      if (e.button == 1) { rig.Down(e.pos, 1, false); return; }
      if (e.button != 0) return;
      if (e.ctrl) { box = e.pos; boxNow = e.pos; downAt = e.pos; return; }      // Ctrl+drag: rubber-band selection
      if (e.shift) {                                                             // Shift+click adds to / removes from the selection; Shift+drag on the desk pans
        var hs = Pick(e.pos);
        if (hs?.entity != null && !hs.rotate) Select(hs.entity, true); else rig.Down(e.pos, 0, true);
        downAt = null; pendingDeselect = false;
        return;
      }
      if (armed != null) {
        var a = armed.Value; var t = Nearest(a.candidates, e.pos, 70);
        Disarm();
        if (t != null) {
          Connect(a.plug.key, t);
          api.Send("connect", Lab.Obj("plug", a.plug.key, "obj", t.entity.id, "port", t.port.id)).Then(null, err => api.Toast(err.Message, true));
          downAt = null; pendingDeselect = false;
          return;
        }
      }
      var h = Pick(e.pos);
      downAt = e.pos;
      if (h != null && h.entity == null && h.part?["id"].S() == "memo") {      // the login note: slide it across the desk
        memoDragging = true; memoOffset = DeskPoint(e.pos, out var mp) ? memo.root.localPosition - mp : Vector3.zero;
        pendingDeselect = false; rig.StopFly();
        return;
      }
      if (h?.entity == null) { pendingDeselect = true; rig.Down(e.pos, 0, false); return; }
      pendingDeselect = false;
      Highlight(null);
      rig.StopFly();
      api.OnHover(null, null, null, 0, 0);
      if (h.line != null) {
        // A cable grabbed along its length: dragging pins that spot of the cable to the desk.
        var line = h.line.owner.kind == "cable" ? h.line.owner.plugs[0] : h.line;
        Select(h.entity);
        drag = new DragState { via = line, list = ViaOf(line), idx = -1, grab = h.point };
      } else if (h.rotate) {
        var en = h.entity; var p = DeskPoint(e.pos, out var dp) ? dp : h.point; var g = en.group.localPosition;
        drag = new DragState { rotate = en, a0 = Mathf.Atan2(p.x - g.x, p.z - g.z), r0 = en.RotY };
      } else if (h.plug != null) {
        Select(h.entity);
        drag = new DragState { plug = h.plug, wasConnected = conns.ContainsKey(h.plug.key) };
      } else {
        bool got = DeskPoint(e.pos, out var p);
        var en = h.entity; bool seated = Seated(en);
        // Dragging one of several selected objects moves them all.
        bool Loose(Entity x) => x.group && x.kind != "cable" && !Seated(x) && !conns.ContainsKey(x.id + ":self");
        var group = sel.Contains(en) && sel.Count > 1 && !seated ? sel.Where(x => x != en && Loose(x)).Select(x => (x, x.group.localPosition)).ToList() : new List<(Entity, Vector3)>();
        if (group.Count == 0) Select(en);
        drag = new DragState { entity = en, wasConnected = seated, group = group, start = en.group.localPosition, offset = got && !seated ? en.group.localPosition - p : Vector3.zero };
      }
    }

    void Connect(string key, Candidate t) { conns = new Dictionary<string, Conn>(conns) { [key] = new Conn { obj = t.entity.id, port = t.port.id } }; dirty = true; }

    void SetRot(Entity en, float rot) {
      float two = Mathf.PI * 2;
      en.RotY = ((rot % two) + two) % two;
      en.group.localRotation = Lab.RotY(en.RotY);
      dirty = true;
      ThrottledMove(en);
    }

    public void Move(Ptr e) {
      if (capture != null && capture(e)) return;
      if (memoDragging) {
        if (DeskPoint(e.pos, out var mp)) { var c = Lab.ClampToDesk(mp.x + memoOffset.x, mp.z + memoOffset.z, 0.06f); memo.root.localPosition = new Vector3(c.x, 0, c.y); ShadowSoon(); }
        return;
      }
      if (box != null) { boxNow = e.pos; return; }
      var d = drag;
      if (d == null) { if (rig.Dragging) rig.Move(e.pos); else if (e.buttons == 0) Hover(e); return; }
      if (!d.moved && downAt != null && Vector2.Distance(e.pos, downAt.Value) < 4) return;
      d.moved = true;
      if (d.via != null) {
        if (!DeskPoint(e.pos, out var p)) return;
        var line = d.via; var c = Lab.ClampToDesk(p.x, p.z, 0.012f);
        if (d.idx < 0) {
          // Take hold of a pin that is already near the grab point, or add one in the right place along the cable.
          d.idx = d.list.FindIndex(v => Mathf.Sqrt(Sq(v.x - d.grab.x) + Sq(v.y - d.grab.z)) < 0.03f);
          if (d.idx < 0) {
            float t = NearestT(line.curve, d.grab);
            d.idx = d.list.Count(v => NearestT(line.curve, new Vector3(v.x, 0, v.y)) < t);
            d.list.Insert(d.idx, c);
          }
        }
        var prev = d.list[d.idx];
        d.list[d.idx] = tidy ? new Vector2(Mathf.Round(c.x / GRID) * GRID, Mathf.Round(c.y / GRID) * GRID) : c;
        var run = CableEnds(line, new List<Obstacle>());
        bool tooLong = run != null && run.via != null && PathLength(Chain(run.A, run.a2, run.via, run.b2, run.B)) > run.length;
        if (tooLong) d.list[d.idx] = prev;
        api.OnHint(tooLong ? "케이블 길이가 모자라 더 당길 수 없습니다" : "놓으면 선이 그 자리를 지나갑니다 · 선을 더블클릭하면 원래대로");
        return;
      }
      if (d.rotate != null) {
        var en = d.rotate;
        if (!DeskPoint(e.pos, out var p)) return;
        var g = en.group.localPosition;
        float rot = d.r0 + Mathf.Atan2(p.x - g.x, p.z - g.z) - d.a0;
        if (e.shift) rot = Mathf.Round(rot / (Mathf.PI / 12)) * (Mathf.PI / 12);
        SetRot(en, rot);
        api.OnHint($"{Mathf.RoundToInt(en.RotY * 180 / Mathf.PI)}°  (Shift: 15° 단위)");
        return;
      }
      if (d.entity != null) {
        var en = d.entity;
        // An adapter body looks for a mains socket the same way a plug looks for a port.
        if (en.bodyPlug != null) {
          if (d.candidates == null) { d.candidates = Candidates(en.bodyPlug); ShowMarkers(d.candidates, true); }
          d.target = Nearest(d.candidates, e.pos);
          markerHot = d.target;
          if (d.target != null) {
            var pose = d.target.pose; pose.pos += pose.dir * 0.02f;
            SeatBody(en, pose);
            api.OnHint("놓으면 멀티탭에 꽂힙니다");
            return;
          }
          en.group.localRotation = Lab.RotY(en.RotY);
          api.OnHint(d.candidates.Count > 0 ? "멀티탭 콘센트(파란 원) 가까이에 놓으면 꽂힙니다" : "");
        }
        if (!DeskPoint(e.pos, out var p)) return;
        p += d.offset;
        if (tidy) { p.x = Mathf.Round(p.x / GRID) * GRID; p.z = Mathf.Round(p.z / GRID) * GRID; }
        // A device cannot be pulled further from a port than its own plugged-in cable reaches.
        foreach (var pl in en.plugs) {
          if (pl.spec == null || !HostOf(pl.key, out var h, out var port)) continue;
          var at = PortPose(h, port, pl.key).pos; float max = pl.SpecLength * 0.95f;
          float dx = p.x - at.x, dz = p.z - at.z, dd = Mathf.Sqrt(dx * dx + dz * dz);
          if (dd > max) { p.x = at.x + dx / dd * max; p.z = at.z + dz / dd * max; }
        }
        Lab.ClampToDesk(ref p.x, ref p.z); p.y = 0;
        if (en.type == "paper") { en.obj.Remove("quat"); (en.obj["props"] as Newtonsoft.Json.Linq.JObject)?.Remove("at"); en.group.localRotation = Lab.RotY(en.RotY); }      // taken from the tray or off the wall
        en.group.localPosition = p;
        en.SetPos(p.x, p.z);
        foreach (var g in d.group) {
          var c = Lab.ClampToDesk(g.start.x + p.x - d.start.x, g.start.z + p.z - d.start.z);
          g.en.group.localPosition = new Vector3(c.x, g.en.group.localPosition.y, c.y); g.en.SetPos(c.x, c.y);
        }
        if (!d.wasConnected) ThrottledMove(en);
        return;
      }
      // Carrying a plug.
      var plug = d.plug;
      if (d.candidates == null) { d.candidates = Candidates(plug); ShowMarkers(d.candidates, false); }
      var best = d.target = Nearest(d.candidates, e.pos);
      markerHot = best;
      if (best != null) {
        // Hover just outside the port so the user sees what will happen.
        PoseAt(plug.mesh, best.pose.pos + best.pose.dir * 0.012f, best.pose.dir, best.pose.up);
      } else {
        if (!DeskPoint(e.pos, out var p, DRAG_LIFT)) return;
        Vector3? owner = null;
        if (plug.spec != null) {                                  // a captive cable only reaches so far
          CableOrigin(plug, out var o, out _); owner = o; o.y = p.y;
          var off = p - o; float max = plug.SpecLength * 0.92f;
          if (off.magnitude > max) p = o + off.normalized * max;
        }
        if (plug.owner.kind == "cable") {                         // ...and so does a loose cable, from its other end
          var o = plug.owner.plugs.Find(x => x != plug).mesh.localPosition; owner = o; float max = plug.owner.per["cable"]["length"].F(1) * 0.92f;
          float dx = p.x - o.x, dz = p.z - o.z, dd = Mathf.Sqrt(dx * dx + dz * dz);
          if (dd > max) { p.x = o.x + dx / dd * max; p.z = o.z + dz / dd * max; }
        }
        Lab.ClampToDesk(ref p.x, ref p.z, 0.01f);
        plug.mesh.localPosition = p;
        float yaw = owner != null ? Mathf.Atan2(owner.Value.x - p.x, owner.Value.z - p.z) : Lab.YawOf(plug.mesh.localRotation);
        plug.mesh.localRotation = Lab.RotY(yaw);
        d.rest = new Vector3(p.x, p.z, yaw);
      }
      api.OnHint(best != null ? $"놓으면 {best.entity.Title}의 {best.port.label}에 꽂힙니다" : d.candidates.Count > 0 ? "맞는 포트(파란 원) 가까이에 놓으면 꽂힙니다" : "이 플러그가 맞는 빈 포트가 없습니다");
    }

    Candidate Nearest(List<Candidate> cands, Vector2 at, float within = SNAP_PX) {
      Candidate best = null; float bestPx = within;
      foreach (var c in cands) {
        var s = rig.Project(c.pose.pos, out bool front);
        if (!front) continue;
        float px = Vector2.Distance(s, at);
        if (px < bestPx) { bestPx = px; best = c; }
      }
      return best;
    }

    public async void Up(Ptr e) {
      if (capture != null && capture(e)) return;
      if (memoDragging) {
        memoDragging = false;
        var mp = memo.root.localPosition; Lab.Set("lab.memo", $"[{Lab.Fmt(mp.x)},{Lab.Fmt(mp.z)}]");
        return;
      }
      bool wasOrbit = rig.Dragging;
      rig.Up();
      if (e.button == 2) {
        var at = rightAt; rightAt = null;
        if (at != null && Vector2.Distance(e.pos, at.Value) < 5) api.OnContext(Pick(e.pos), e.pos.x, e.pos.y);
        return;
      }
      if (e.button != 0) return;
      if (box != null) {
        var b0 = box.Value; box = null;
        float L = Mathf.Min(b0.x, e.pos.x), R = Mathf.Max(b0.x, e.pos.x), T = Mathf.Min(b0.y, e.pos.y), B = Mathf.Max(b0.y, e.pos.y);
        if (R - L < 5 && B - T < 5) return;
        var inside = new List<Entity>();
        foreach (var en in All) {
          if (!en.group) continue;
          var s = rig.Project(en.group.localPosition, out bool front);
          if (front && s.x >= L && s.x <= R && s.y >= T && s.y <= B) inside.Add(en);
        }
        sel.Clear(); foreach (var en in inside) sel.Add(en);
        selected = inside.FirstOrDefault();
        api.OnSelect(selected);
        return;
      }
      var d = drag;
      if (d == null) { if (pendingDeselect && downAt != null && Vector2.Distance(e.pos, downAt.Value) < 4) Select(null); return; }
      drag = null;
      dirty = true;
      markers = new List<Candidate>(); markerHot = null; markersBright = false;
      api.OnHint("");
      if (!d.moved) {
        // A click, not a drag: offer click-to-connect for a loose plug or a loose adapter.
        if (d.via != null) return;
        if (d.plug != null && !d.wasConnected) Arm(d.plug);
        else if (d.entity?.bodyPlug != null && !d.wasConnected) Arm(d.entity.bodyPlug);
        return;
      }
      try {
        if (d.via != null) await SetVia(d.via, d.list);
        else if (d.rotate != null) await api.Send("move", MoveArgs(d.rotate));
        else if (d.entity != null) {
          var en = d.entity; string key = en.bodyPlug?.key;
          if (d.target != null) {
            Connect(key, d.target);
            await api.Send("connect", Lab.Obj("plug", key, "obj", d.target.entity.id, "port", d.target.port.id));
          } else {
            await api.Send("move", MoveArgs(en));
            foreach (var g in d.group) await api.Send("move", MoveArgs(g.en));
            if (d.wasConnected) { var c = new Dictionary<string, Conn>(conns); c.Remove(key); conns = c; await api.Send("disconnect", Lab.Obj("plug", key)); }
          }
        } else if (d.target != null) {
          Connect(d.plug.key, d.target);                              // optimistic
          await api.Send("connect", Lab.Obj("plug", d.plug.key, "obj", d.target.entity.id, "port", d.target.port.id));
        } else {
          if (d.rest != null) await SaveRest(d.plug, d.rest.Value);
          if (d.wasConnected) await api.Send("disconnect", Lab.Obj("plug", d.plug.key));
        }
      } catch (Exception err) { api.Toast(err.Message, true); }
    }

    System.Threading.Tasks.Task<JToken> SaveRest(Plug plug, Vector3 rest) {
      var o = plug.owner;
      if (plug.cable == "self") { o.SetPos(rest.x, rest.y); o.RotY = rest.z; return api.Send("move", MoveArgs(o)); }
      var r = o.Props["rest"] is JObject ro ? (JObject)ro.DeepClone() : new JObject();
      r[plug.cable] = new JArray(rest.x, rest.y, rest.z);
      o.Props["rest"] = r;
      return api.Send("prop", Lab.Obj("id", o.id, "key", "rest", "value", r));
    }

    void ThrottledMove(Entity entity) {
      double now = Lab.Now;
      if (now - lastMove < 80) return;
      lastMove = now;
      api.Post("move", MoveArgs(entity));
    }

    /// Free ports this plug fits, with their poses.
    public List<Candidate> Candidates(Plug plug) {
      var o = new List<Candidate>();
      // The far end of a loose cable is held where it is plugged in.
      bool tethered = false; Vector3 other = default; float reach = 0;
      if (plug.owner.kind == "cable") {
        var q = plug.owner.plugs.Find(x => x != plug);
        if (HostOf(q.key, out var hq, out var pq)) { tethered = true; other = PortPose(hq, pq, q.key).pos; reach = plug.owner.per["cable"]["length"].F(1) * 0.97f; }
      }
      foreach (var en in All) {
        if (en == plug.owner) continue;
        foreach (var port in en.ports) {
          bool shared = port.type == "gpio40";               // the pin header takes several jumper leads
          if (port.type != plug.type && !(shared && plug.type == "dupont")) continue;
          string occ = Occupant(en.id, port.id);
          if (occ != null && occ != plug.key && !shared) continue;
          var pose = PortPose(en, port, plug.key);
          if (tethered && Vector3.Distance(pose.pos, other) > reach) continue;      // the cable does not reach that far
          o.Add(new Candidate { entity = en, port = port, pose = pose });
        }
      }
      return o;
    }

    void ShowMarkers(List<Candidate> cands, bool quiet) {
      markers = cands; markerHot = null; markersBright = false;
      if (cands.Count == 0 && !quiet) api.Toast("이 플러그가 맞는 빈 포트가 책상 위에 없습니다");
    }

    void Hover(Ptr e) {
      var h = Pick(e.pos);
      Highlight(h?.line ?? (h?.plug != null && h.plug.mesh != h.entity.group ? h.plug : null));
      hoverEnt = h?.entity != null && h.line == null && !h.rotate ? h.entity : null;
      float x = e.pos.x, y = e.pos.y;
      if (h == null) { api.OnHover(null, null, null, 0, 0); cursor = ""; return; }
      if (h.line != null) {
        var ends = (h.entity.kind == "cable" ? h.entity.plugs : new List<Plug> { h.line }).Select(p => HostOf(p.key, out var hh, out var hp) ? $"{hh.Title} · {hp.label}" : "안 꽂힘").ToList();
        cursor = "pointer";
        api.OnHover(h.entity.per?["title"].S(h.entity.id), h.entity.kind == "cable" ? $"{ends[0]}  ↔  {ends[1]}" : $"→ {ends[0]}", "선을 끌면 지나가는 자리를 옮깁니다", x, y);
        return;
      }
      if (h.entity == null) { cursor = ""; api.OnHover(h.part?["name"].S(), h.part?["desc"].S(), null, x, y); return; }
      cursor = "grab";
      if (h.rotate) { api.OnHover("회전 손잡이", "끌어서 자유롭게 돌립니다. Shift를 누르면 15° 단위로 맞춰집니다.", null, x, y); return; }
      var en = h.entity;
      if (h.plug == null && en.ports.Count > 0) {
        // Pointing at (or right next to) a connector opening?
        Port near = null; float best = 0.007f;
        foreach (var port in en.ports) { float dist = Vector3.Distance(PortPose(en, port).pos, h.point); if (dist < best) { best = dist; near = port; } }
        if (near != null) {
          string occ = Occupant(en.id, near.id); var who = occ != null && plugs.TryGetValue(occ, out var op) ? op.owner : null;
          api.OnHover($"{near.label} 포트", near.desc, who != null ? $"꽂혀 있음: {who.per?["title"].S(who.id)}" : "비어 있음", x, y);
          return;
        }
      }
      if (h.plug != null && h.plug.mesh != en.group) {
        api.OnHover($"{en.per?["title"].S(en.id)} 플러그 ({h.plug.type})", plugInfo?[h.plug.type]?["desc"].S() ?? "", conns.ContainsKey(h.plug.key) ? "끌어내면 뽑힙니다" : "끌어서 맞는 포트에 꽂으세요", x, y);
        return;
      }
      if (h.part != null) { api.OnHover(h.part["name"].S(), h.part["desc"].S(), en.Title, x, y); return; }
      api.OnHover(en.board != null ? en.board["title"].S() : en.per?["title"].S(en.id), en.model?.def.info["desc"].S() ?? "", null, x, y);
    }
  }
}
