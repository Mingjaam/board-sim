// Curves and the shapes swept along them: the same constructions three.js uses
// (CatmullRomCurve3, QuadraticBezierCurve3, TubeGeometry), so cables lie exactly as in the web client.
using System;
using System.Collections.Generic;
using UnityEngine;

namespace BoardLab {
  public abstract class Curve3 {
    float[] lengths;
    public abstract Vector3 GetPoint(float t);

    float[] Lengths(int divisions = 200) {
      if (lengths != null) return lengths;
      var cache = new float[divisions + 1];
      Vector3 last = GetPoint(0); float sum = 0;
      for (int p = 1; p <= divisions; p++) { var cur = GetPoint((float)p / divisions); sum += Vector3.Distance(cur, last); cache[p] = sum; last = cur; }
      return lengths = cache;
    }
    public float Length => Lengths()[Lengths().Length - 1];

    float UtoT(float u) {
      var arc = Lengths(); int il = arc.Length;
      float target = u * arc[il - 1];
      int low = 0, high = il - 1, i;
      while (low <= high) {
        i = low + (high - low) / 2;
        float comparison = arc[i] - target;
        if (comparison < 0) low = i + 1; else if (comparison > 0) high = i - 1; else { high = i; break; }
      }
      i = Mathf.Max(0, high);
      if (Mathf.Approximately(arc[i], target) || i >= il - 1) return (float)i / (il - 1);
      float before = arc[i], after = arc[i + 1], seg = after - before;
      float frac = seg > 0 ? (target - before) / seg : 0;
      return (i + frac) / (il - 1);
    }
    /// Point at fraction `u` of the curve's length.
    public Vector3 GetPointAt(float u) => GetPoint(UtoT(Mathf.Clamp01(u)));
    public Vector3 GetTangent(float t) {
      const float delta = 0.0001f;
      float t1 = Mathf.Max(0, t - delta), t2 = Mathf.Min(1, t + delta);
      return (GetPoint(t2) - GetPoint(t1)).normalized;
    }
    public Vector3 GetTangentAt(float u) => GetTangent(UtoT(Mathf.Clamp01(u)));
    public Vector3[] GetPoints(int divisions) { var o = new Vector3[divisions + 1]; for (int d = 0; d <= divisions; d++) o[d] = GetPoint((float)d / divisions); return o; }
    public Vector3[] GetSpacedPoints(int divisions) { var o = new Vector3[divisions + 1]; for (int d = 0; d <= divisions; d++) o[d] = GetPointAt((float)d / divisions); return o; }
  }

  public sealed class QuadBezier : Curve3 {
    readonly Vector3 a, b, c;
    public QuadBezier(Vector3 a, Vector3 b, Vector3 c) { this.a = a; this.b = b; this.c = c; }
    public override Vector3 GetPoint(float t) { float k = 1 - t; return k * k * a + 2 * k * t * b + t * t * c; }
  }

  public sealed class CatmullRom : Curve3 {
    readonly Vector3[] pts; readonly bool centripetal; readonly float tension;
    public CatmullRom(IList<Vector3> points, bool centripetal, float tension = 0.5f) { pts = new Vector3[points.Count]; points.CopyTo(pts, 0); this.centripetal = centripetal; this.tension = tension; }

    struct Poly { public float c0, c1, c2, c3;
      public void Init(float x0, float x1, float t0, float t1) { c0 = x0; c1 = t0; c2 = -3 * x0 + 3 * x1 - 2 * t0 - t1; c3 = 2 * x0 - 2 * x1 + t0 + t1; }
      public void CatmullRom(float x0, float x1, float x2, float x3, float tension) { Init(x1, x2, tension * (x2 - x0), tension * (x3 - x1)); }
      public void NonUniform(float x0, float x1, float x2, float x3, float dt0, float dt1, float dt2) {
        float t1 = (x1 - x0) / dt0 - (x2 - x0) / (dt0 + dt1) + (x2 - x1) / dt1;
        float t2 = (x2 - x1) / dt1 - (x3 - x1) / (dt1 + dt2) + (x3 - x2) / dt2;
        t1 *= dt1; t2 *= dt1;
        Init(x1, x2, t1, t2);
      }
      public float Calc(float t) { float t2 = t * t; return c0 + c1 * t + c2 * t2 + c3 * t2 * t; }
    }

    public override Vector3 GetPoint(float t) {
      int l = pts.Length;
      if (l == 1) return pts[0];
      float p = (l - 1) * t;
      int intPoint = Mathf.FloorToInt(p);
      float weight = p - intPoint;
      if (weight == 0 && intPoint == l - 1) { intPoint = l - 2; weight = 1; }
      Vector3 p0 = intPoint > 0 ? pts[(intPoint - 1) % l] : (pts[0] - pts[1]) + pts[0];
      Vector3 p1 = pts[intPoint % l], p2 = pts[(intPoint + 1) % l];
      Vector3 p3 = intPoint + 2 < l ? pts[(intPoint + 2) % l] : (pts[l - 1] - pts[l - 2]) + pts[l - 1];
      Poly px = default, py = default, pz = default;
      if (centripetal) {
        float dt0 = Mathf.Pow((p0 - p1).sqrMagnitude, 0.25f), dt1 = Mathf.Pow((p1 - p2).sqrMagnitude, 0.25f), dt2 = Mathf.Pow((p2 - p3).sqrMagnitude, 0.25f);
        if (dt1 < 1e-4f) dt1 = 1.0f;
        if (dt0 < 1e-4f) dt0 = dt1;
        if (dt2 < 1e-4f) dt2 = dt1;
        px.NonUniform(p0.x, p1.x, p2.x, p3.x, dt0, dt1, dt2); py.NonUniform(p0.y, p1.y, p2.y, p3.y, dt0, dt1, dt2); pz.NonUniform(p0.z, p1.z, p2.z, p3.z, dt0, dt1, dt2);
      } else {
        px.CatmullRom(p0.x, p1.x, p2.x, p3.x, tension); py.CatmullRom(p0.y, p1.y, p2.y, p3.y, tension); pz.CatmullRom(p0.z, p1.z, p2.z, p3.z, tension);
      }
      return new Vector3(px.Calc(weight), py.Calc(weight), pz.Calc(weight));
    }
  }

  public static class Shapes {
    /// A tube of radius `r` along `curve` (three.js TubeGeometry, open ends).
    public static void Tube(Mesh mesh, Curve3 curve, int tubular, float radius, int radial) {
      var T = new Vector3[tubular + 1]; var N = new Vector3[tubular + 1]; var B = new Vector3[tubular + 1];
      for (int i = 0; i <= tubular; i++) T[i] = curve.GetTangentAt((float)i / tubular);
      // Frenet frames by parallel transport, starting from the axis the first tangent is least aligned with.
      float min = float.MaxValue; var normal = Vector3.zero;
      float tx = Mathf.Abs(T[0].x), ty = Mathf.Abs(T[0].y), tz = Mathf.Abs(T[0].z);
      if (tx <= min) { min = tx; normal = new Vector3(1, 0, 0); }
      if (ty <= min) { min = ty; normal = new Vector3(0, 1, 0); }
      if (tz <= min) { normal = new Vector3(0, 0, 1); }
      var vec = Vector3.Cross(T[0], normal).normalized;
      N[0] = Vector3.Cross(T[0], vec); B[0] = Vector3.Cross(T[0], N[0]);
      for (int i = 1; i <= tubular; i++) {
        N[i] = N[i - 1];
        vec = Vector3.Cross(T[i - 1], T[i]);
        if (vec.magnitude > 1e-7f) {
          vec.Normalize();
          float theta = Mathf.Acos(Mathf.Clamp(Vector3.Dot(T[i - 1], T[i]), -1, 1));
          N[i] = Rotate(N[i], vec, theta);
        }
        B[i] = Vector3.Cross(T[i], N[i]);
      }
      int vn = (tubular + 1) * (radial + 1);
      var pos = new Vector3[vn]; var nrm = new Vector3[vn]; var uv = new Vector2[vn];
      for (int i = 0; i <= tubular; i++) {
        var P = curve.GetPointAt((float)i / tubular);
        for (int j = 0; j <= radial; j++) {
          float v = (float)j / radial * Mathf.PI * 2, sin = Mathf.Sin(v), cos = -Mathf.Cos(v);
          var n = (cos * N[i] + sin * B[i]).normalized;
          int k = i * (radial + 1) + j;
          nrm[k] = n; pos[k] = P + radius * n; uv[k] = new Vector2((float)i / tubular, (float)j / radial);
        }
      }
      var idx = new int[tubular * radial * 6]; int q = 0;
      for (int j = 1; j <= tubular; j++) for (int i = 1; i <= radial; i++) {
        int a = (radial + 1) * (j - 1) + (i - 1), b = (radial + 1) * j + (i - 1), c = (radial + 1) * j + i, d = (radial + 1) * (j - 1) + i;
        idx[q++] = a; idx[q++] = b; idx[q++] = d; idx[q++] = b; idx[q++] = c; idx[q++] = d;
      }
      Fill(mesh, pos, nrm, uv, idx);
    }
    static Vector3 Rotate(Vector3 v, Vector3 axis, float angle) {
      float c = Mathf.Cos(angle), s = Mathf.Sin(angle);
      return v * c + Vector3.Cross(axis, v) * s + axis * Vector3.Dot(axis, v) * (1 - c);
    }

    /// Flat flex cable following a curve.
    public static void Ribbon(Mesh mesh, Curve3 curve, float width) {
      const int n = 64;
      var pos = new Vector3[(n + 1) * 2]; var idx = new int[n * 6];
      var side = new Vector3(1, 0, 0);
      for (int i = 0; i <= n; i++) {
        var p = curve.GetPointAt((float)i / n); var t = curve.GetTangentAt((float)i / n);
        var s = Vector3.Cross(t, Vector3.up);
        if (s.sqrMagnitude > 0.05f) { s.Normalize(); if (Vector3.Dot(s, side) < 0) s = -s; side = s; }
        pos[i * 2] = p + side * (width / 2); pos[i * 2 + 1] = p - side * (width / 2);
        if (i < n) { int a = i * 2, k = i * 6; idx[k] = a; idx[k + 1] = a + 1; idx[k + 2] = a + 2; idx[k + 3] = a + 1; idx[k + 4] = a + 3; idx[k + 5] = a + 2; }
      }
      mesh.Clear(); mesh.vertices = pos; mesh.triangles = idx; mesh.RecalculateNormals(); mesh.RecalculateBounds();
    }

    static void Fill(Mesh mesh, Vector3[] pos, Vector3[] nrm, Vector2[] uv, int[] idx) {
      mesh.Clear();
      if (pos.Length > 65000) mesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
      mesh.vertices = pos; mesh.normals = nrm; mesh.uv = uv; mesh.triangles = idx; mesh.RecalculateBounds();
    }

    /// Ring in the XY plane (three.js TorusGeometry).
    public static Mesh Torus(float radius, float tube, int radialSegments, int tubularSegments) {
      int vn = (radialSegments + 1) * (tubularSegments + 1);
      var pos = new Vector3[vn]; var nrm = new Vector3[vn]; var uv = new Vector2[vn];
      for (int j = 0; j <= radialSegments; j++) for (int i = 0; i <= tubularSegments; i++) {
        float u = (float)i / tubularSegments * Mathf.PI * 2, v = (float)j / radialSegments * Mathf.PI * 2;
        int k = j * (tubularSegments + 1) + i;
        pos[k] = new Vector3((radius + tube * Mathf.Cos(v)) * Mathf.Cos(u), (radius + tube * Mathf.Cos(v)) * Mathf.Sin(u), tube * Mathf.Sin(v));
        nrm[k] = (pos[k] - new Vector3(radius * Mathf.Cos(u), radius * Mathf.Sin(u), 0)).normalized;
        uv[k] = new Vector2((float)i / tubularSegments, (float)j / radialSegments);
      }
      var idx = new int[radialSegments * tubularSegments * 6]; int q = 0;
      for (int j = 1; j <= radialSegments; j++) for (int i = 1; i <= tubularSegments; i++) {
        int a = (tubularSegments + 1) * j + i - 1, b = (tubularSegments + 1) * (j - 1) + i - 1, c = (tubularSegments + 1) * (j - 1) + i, d = (tubularSegments + 1) * j + i;
        idx[q++] = a; idx[q++] = b; idx[q++] = d; idx[q++] = b; idx[q++] = c; idx[q++] = d;
      }
      var m = new Mesh(); Fill(m, pos, nrm, uv, idx); return m;
    }

    public static Mesh Sphere(float radius, int w = 16, int h = 12) {
      int vn = (w + 1) * (h + 1);
      var pos = new Vector3[vn]; var nrm = new Vector3[vn]; var uv = new Vector2[vn];
      for (int iy = 0; iy <= h; iy++) for (int ix = 0; ix <= w; ix++) {
        float u = (float)ix / w, v = (float)iy / h; int k = iy * (w + 1) + ix;
        var n = new Vector3(-Mathf.Cos(u * Mathf.PI * 2) * Mathf.Sin(v * Mathf.PI), Mathf.Cos(v * Mathf.PI), Mathf.Sin(u * Mathf.PI * 2) * Mathf.Sin(v * Mathf.PI));
        nrm[k] = n; pos[k] = n * radius; uv[k] = new Vector2(u, 1 - v);
      }
      var idx = new List<int>();
      for (int iy = 0; iy < h; iy++) for (int ix = 0; ix < w; ix++) {
        int a = iy * (w + 1) + ix + 1, b = iy * (w + 1) + ix, c = (iy + 1) * (w + 1) + ix, d = (iy + 1) * (w + 1) + ix + 1;
        if (iy != 0) { idx.Add(a); idx.Add(b); idx.Add(d); }
        if (iy != h - 1) { idx.Add(b); idx.Add(c); idx.Add(d); }
      }
      var m = new Mesh(); Fill(m, pos, nrm, uv, idx.ToArray()); return m;
    }
  }
}
