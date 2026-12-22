// Shared helpers.
//
// Coordinates: the lab server and the web client work in a right-handed space (x right, y up,
// z toward the viewer, metres). Unity is left-handed. Everything from the lab lives under one
// root object scaled (1, 1, -1): below that root every position, rotation and matrix has the
// very same numbers as in the web client ("lab space"), so the bench logic is the same arithmetic.
// Only the camera and the lights are placed in Unity's world space; W() converts between the two.
using System;
using System.Collections.Generic;
using System.Globalization;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace BoardLab {
  public static class Lab {
    public static Transform Root;                 // the mirror root; children are in lab space
    public static string Host = "100.126.218.43:8088";
    public static string DataDir => System.IO.Path.Combine(Application.streamingAssetsPath, "lab");

    /// Lab space <-> Unity world space (the same operation both ways).
    public static Vector3 W(Vector3 v) => new Vector3(v.x, v.y, -v.z);

    /// Matrix taking a node's local coordinates to lab space.
    public static Matrix4x4 Mat(Transform t) {
      var m = t.localToWorldMatrix;
      m.m20 = -m.m20; m.m21 = -m.m21; m.m22 = -m.m22; m.m23 = -m.m23;
      return m;
    }
    /// Matrix taking lab space to a node's local coordinates.
    public static Matrix4x4 Inv(Transform t) {
      var m = t.worldToLocalMatrix;
      m.m02 = -m.m02; m.m12 = -m.m12; m.m22 = -m.m22; m.m32 = -m.m32;
      return m;
    }
    public static Vector3 Point(Transform t, Vector3 local) => Mat(t).MultiplyPoint3x4(local);
    public static Vector3 Dir(Transform t, Vector3 local) => Mat(t).MultiplyVector(local).normalized;
    public static Vector3 Pos(Transform t) { var p = t.position; return new Vector3(p.x, p.y, -p.z); }

    /// Rotation whose matrix has these columns (the same numbers three.js's makeBasis + setFromRotationMatrix give).
    public static Quaternion Basis(Vector3 x, Vector3 y, Vector3 z) {
      float m11 = x.x, m12 = y.x, m13 = z.x, m21 = x.y, m22 = y.y, m23 = z.y, m31 = x.z, m32 = y.z, m33 = z.z;
      float trace = m11 + m22 + m33, s;
      if (trace > 0) { s = 0.5f / Mathf.Sqrt(trace + 1f); return new Quaternion((m32 - m23) * s, (m13 - m31) * s, (m21 - m12) * s, 0.25f / s); }
      if (m11 > m22 && m11 > m33) { s = 2f * Mathf.Sqrt(1f + m11 - m22 - m33); return new Quaternion(0.25f * s, (m12 + m21) / s, (m13 + m31) / s, (m32 - m23) / s); }
      if (m22 > m33) { s = 2f * Mathf.Sqrt(1f + m22 - m11 - m33); return new Quaternion((m12 + m21) / s, 0.25f * s, (m23 + m32) / s, (m13 - m31) / s); }
      s = 2f * Mathf.Sqrt(1f + m33 - m11 - m22); return new Quaternion((m13 + m31) / s, (m23 + m32) / s, 0.25f * s, (m21 - m12) / s);
    }
    /// A turn about the vertical axis by `rad` (three.js rotation.y).
    public static Quaternion RotY(float rad) => new Quaternion(0, Mathf.Sin(rad / 2), 0, Mathf.Cos(rad / 2));
    public static Quaternion RotX(float rad) => new Quaternion(Mathf.Sin(rad / 2), 0, 0, Mathf.Cos(rad / 2));
    public static Quaternion RotZ(float rad) => new Quaternion(0, 0, Mathf.Sin(rad / 2), Mathf.Cos(rad / 2));
    /// The vertical turn of a rotation that is only about Y.
    public static float YawOf(Quaternion q) => 2f * Mathf.Atan2(q.y, q.w);

    public static float Clamp(float n, float lo, float hi) => Mathf.Min(hi, Mathf.Max(lo, n));

    // ---- desks (the same rectangles as server/catalog.js and web/models/room.js) ----
    public static readonly float[][] Desks = {
      new[] { -1.3f, 1.3f, -0.65f, 0.65f },    // main: minX, maxX, minZ, maxZ
      new[] { 1.3f, 2.4f, -0.65f, 1.75f },     // side
      new[] { -2.4f, -1.3f, -0.65f, 1.75f },   // left (robot arm desk)
    };
    /// Nearest point that is on a desk, `margin` inside its edge.
    public static void ClampToDesk(ref float x, ref float z, float margin = 0.04f) {
      float best = float.MaxValue, bx = x, bz = z;
      foreach (var d in Desks) {
        // Edges shared with a neighbouring desk need no margin.
        float minX = d[0] + (Mathf.Abs(d[0] - (-2.4f)) < 1e-4f ? margin : 0), maxX = d[1] - (Mathf.Abs(d[1] - 2.4f) < 1e-4f ? margin : 0);
        float minZ = d[2] + margin, maxZ = d[3] - margin;
        float cx = Clamp(x, minX, maxX), cz = Clamp(z, minZ, maxZ);
        float dist = (cx - x) * (cx - x) + (cz - z) * (cz - z);
        if (dist < best) { best = dist; bx = cx; bz = cz; }
      }
      x = bx; z = bz;
    }
    public static Vector2 ClampToDesk(float x, float z, float margin = 0.04f) { ClampToDesk(ref x, ref z, margin); return new Vector2(x, z); }

    // ---- JSON ----
    public static float F(this JToken t, float def = 0) {
      if (t == null) return def;
      switch (t.Type) { case JTokenType.Float: case JTokenType.Integer: return (float)t; case JTokenType.Boolean: return (bool)t ? 1 : 0;
        case JTokenType.String: return float.TryParse((string)t, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) ? v : def; default: return def; }
    }
    public static int I(this JToken t, int def = 0) => t == null || (t.Type != JTokenType.Integer && t.Type != JTokenType.Float) ? def : (int)Math.Round((double)t);
    public static string S(this JToken t, string def = "") => t == null || t.Type == JTokenType.Null ? def : t.Type == JTokenType.String ? (string)t : t.ToString();
    public static bool B(this JToken t, bool def = false) => t == null || t.Type == JTokenType.Null ? def : t.Type == JTokenType.Boolean ? (bool)t : t.Type == JTokenType.Integer ? (int)t != 0 : t.Type == JTokenType.String ? ((string)t).Length > 0 : true;
    public static bool Has(this JToken t) => t != null && t.Type != JTokenType.Null && t.Type != JTokenType.Undefined;
    public static Vector3 V3(this JToken t) { var a = t as JArray; return a == null || a.Count < 3 ? Vector3.zero : new Vector3(a[0].F(), a[1].F(), a[2].F()); }
    public static Vector3 V3(this JToken t, Vector3 def) { var a = t as JArray; return a == null || a.Count < 3 ? def : new Vector3(a[0].F(), a[1].F(), a[2].F()); }
    public static JArray Arr(Vector3 v) => new JArray(v.x, v.y, v.z);
    public static JObject Obj(params object[] kv) { var o = new JObject(); for (int i = 0; i + 1 < kv.Length; i += 2) o[(string)kv[i]] = kv[i + 1] == null ? JValue.CreateNull() : JToken.FromObject(kv[i + 1]); return o; }

    public static Color Hex(int rgb, float a = 1) => new Color(((rgb >> 16) & 255) / 255f, ((rgb >> 8) & 255) / 255f, (rgb & 255) / 255f, a);
    public static string Fmt(float v, int digits = 4) => Math.Round(v, digits).ToString(CultureInfo.InvariantCulture);
    public static double Now => Time.realtimeSinceStartupAsDouble * 1000.0;      // milliseconds, like performance.now()

    // ---- small persistent settings (the web client's localStorage) ----
    public static string Get(string key, string def = null) => PlayerPrefs.HasKey(key) ? PlayerPrefs.GetString(key) : def;
    public static void Set(string key, string value) { if (value == null) PlayerPrefs.DeleteKey(key); else PlayerPrefs.SetString(key, value); PlayerPrefs.Save(); }
  }
}
