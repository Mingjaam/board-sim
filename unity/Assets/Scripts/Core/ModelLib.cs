// Models exported from the web lab (tools/export-models.mjs): StreamingAssets/lab/models/<name>.json + .bin.gz.
// A ModelDef is the shared data of one kind of thing; Spawn() makes a copy of it in the scene.
// Node transforms, mesh data and the model's own description (ports, cables ...) are in lab space
// (see Lab.cs); nothing here converts coordinates.
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using Newtonsoft.Json.Linq;
using UnityEngine;
using UnityEngine.Rendering;

namespace BoardLab {
  public sealed class GeoData {
    public Vector3[] pos; public int[] idx; public Vector2[] uv;
    public Vector3 min, max;                 // local bounds
    public Mesh mesh;                        // only for shapes that are drawn
    public int[][] groups;                   // [start, count, material slot] when one mesh has several materials
  }

  public sealed class NodeDef {
    public int parent; public string name; public Vector3 p, s; public Quaternion q; public bool hidden;
    public JObject ud;                       // the node's own userData (part description, onColor ...)
    public int geo = -1; public int[] mats; public bool draw, pick, cast, recv; public int order;
    public JObject light;
  }

  public sealed class ModelDef {
    public string name;
    public JObject info, refs, matRefs;
    public Vector3 boxMin, boxMax;           // outer box at the origin, before any merging
    public float[] foot;                     // minX, maxX, minZ, maxZ of what stands on the desk, or null
    public NodeDef[] nodes; public GeoData[] geos; public Material[] materials; public JArray matDefs;
    public Vector3 Size => boxMax - boxMin;
  }

  /// One pickable shape of a spawned model.
  public sealed class PickPart {
    public Transform t; public GeoData geo; public int node; public JObject part;      // part: nearest { id, name, desc } up the tree
  }

  public sealed class ModelInstance {
    public ModelDef def; public GameObject go; public Transform root; public Transform[] nodes;
    public readonly List<PickPart> picks = new List<PickPart>();
    public Transform Ref(string key) { var r = def.refs?[key]; return r != null && r.Type == JTokenType.Integer ? nodes[(int)r] : null; }
    public Transform[] Refs(string key) {
      if (!(def.refs?[key] is JArray a)) return null;
      var o = new Transform[a.Count]; for (int i = 0; i < o.Length; i++) o[i] = nodes[(int)a[i]];
      return o;
    }
    public JObject Ud(Transform t) { int i = Array.IndexOf(nodes, t); return i >= 0 ? def.nodes[i].ud : null; }
    /// This instance's own copy of the material drawn by node `t` (so changing it does not change other copies).
    public Material Mat(Transform t) { var r = t ? t.GetComponent<MeshRenderer>() : null; return r ? r.material : null; }
    /// Every renderer in this copy that uses the model's material number `index`, switched to one private copy of it.
    public Material MatRef(string key) {
      var v = def.matRefs?[key]; if (v == null) return null;
      var shared = def.materials[(int)v]; Material own = null;
      foreach (var r in go.GetComponentsInChildren<MeshRenderer>(true)) {
        var ms = r.sharedMaterials; bool hit = false;
        for (int i = 0; i < ms.Length; i++) if (ms[i] == shared) { own = own ?? new Material(shared); ms[i] = own; hit = true; }
        if (hit) r.sharedMaterials = ms;
      }
      return own;
    }
  }

  public static class ModelLib {
    static readonly Dictionary<string, ModelDef> defs = new Dictionary<string, ModelDef>();
    static readonly Dictionary<string, Texture2D> textures = new Dictionary<string, Texture2D>();
    static Material litOpaque, litCutout, litTrans, unlit, unlitTrans;

    public static bool Has(string name) => defs.ContainsKey(name) || File.Exists(Path.Combine(Lab.DataDir, "models", name + ".json"));

    public static Texture2D Tex(string file, bool linear, bool repeat = false, int wrapS = 1001, int wrapT = 1001, bool nearest = false) {
      string key = file + (linear ? "|l" : "") + "|" + wrapS + "|" + wrapT + (nearest ? "|n" : "");
      if (textures.TryGetValue(key, out var t)) return t;
      string path = Path.Combine(Lab.DataDir, file);
      t = new Texture2D(2, 2, TextureFormat.RGBA32, !nearest, linear);
      try { t.LoadImage(File.ReadAllBytes(path), true); } catch (Exception e) { Debug.LogWarning($"texture {file}: {e.Message}"); }
      t.wrapModeU = Wrap(wrapS); t.wrapModeV = Wrap(wrapT);
      t.filterMode = nearest ? FilterMode.Point : FilterMode.Trilinear; t.anisoLevel = nearest ? 1 : 8;
      t.name = file;
      textures[key] = t;
      return t;
    }
    static TextureWrapMode Wrap(int three) => three == 1000 ? TextureWrapMode.Repeat : three == 1002 ? TextureWrapMode.Mirror : TextureWrapMode.Clamp;

    /// A picture that is not part of a model (StreamingAssets/lab/<file>).
    public static Texture2D Picture(string file) => Tex(file, false);

    static void Templates() {
      if (litOpaque) return;
      litOpaque = Resources.Load<Material>("Mat/LitOpaque"); litCutout = Resources.Load<Material>("Mat/LitCutout"); litTrans = Resources.Load<Material>("Mat/LitTrans");
      unlit = Resources.Load<Material>("Mat/Unlit"); unlitTrans = Resources.Load<Material>("Mat/UnlitTrans");
    }
    public static Material Unlit(bool transparent = false) { Templates(); return new Material(transparent ? unlitTrans : unlit); }
    public static Material Lit(bool transparent = false) { Templates(); return new Material(transparent ? litTrans : litOpaque); }

    static Color Lin(JToken c, float a = 1) { var v = c.V3(Vector3.one); return new Color(v.x, v.y, v.z, a); }
    /// A linear colour as the value Unity's material properties expect (they hold sRGB-encoded colours).
    public static Color Enc(Color lin) => new Color(Mathf.LinearToGammaSpace(Mathf.Max(0, lin.r)), Mathf.LinearToGammaSpace(Mathf.Max(0, lin.g)), Mathf.LinearToGammaSpace(Mathf.Max(0, lin.b)), lin.a);

    static Material MakeMaterial(JObject m, JArray texs, string model) {
      Templates();
      bool basic = m["type"].S() == "basic", trans = m["transparent"].B(), cut = !trans && m["alphaTest"].F() > 0;
      float opacity = m["opacity"].F(1);
      var mat = new Material(basic ? (trans ? unlitTrans : unlit) : trans ? litTrans : cut ? litCutout : litOpaque) { name = model };
      var col = Lin(m["color"], trans ? opacity : 1);
      mat.SetColor("_BaseColor", Enc(col));
      Texture2D T(string key, bool linear) {
        int i = m[key].I(-1); if (i < 0) return null;
        var t = (JObject)texs[i];
        return Tex("tex/" + t["file"].S(), linear, false, t["wrapS"].I(1001), t["wrapT"].I(1001), t["nearest"].B());
      }
      void Tile(string prop, string key) {
        int i = m[key].I(-1); if (i < 0) return;
        var t = (JObject)texs[i]; var r = t["repeat"] as JArray; var o = t["offset"] as JArray;
        mat.SetTextureScale(prop, new Vector2(r[0].F(1), r[1].F(1))); mat.SetTextureOffset(prop, new Vector2(o[0].F(), o[1].F()));
      }
      var map = T("map", false);
      if (map) { mat.SetTexture("_BaseMap", map); Tile("_BaseMap", "map"); }
      int side = m["side"].I();
      mat.SetFloat("_Cull", side == 2 ? (float)CullMode.Off : side == 1 ? (float)CullMode.Front : (float)CullMode.Back);
      if (cut) mat.SetFloat("_Cutoff", m["alphaTest"].F());
      if (trans) {
        if (m["additive"].B()) { mat.SetFloat("_SrcBlend", (float)BlendMode.SrcAlpha); mat.SetFloat("_DstBlend", (float)BlendMode.One); mat.SetFloat("_Blend", 2); }
        mat.SetFloat("_ZWrite", 0);
        mat.renderQueue = 3000;
      }
      if (!m["depthTest"].B(true)) { mat.SetFloat("_ZTest", (float)CompareFunction.Always); mat.renderQueue = 4000; }
      if (!basic) {
        float rough = m["roughness"].F(0.5f), cc = m["clearcoat"].F();
        // A clear coat is a second, smooth layer; one layer here, so the surface is made a little smoother instead.
        if (cc > 0) rough = Mathf.Lerp(rough, Mathf.Min(rough, m["clearcoatRoughness"].F() + 0.12f), 0.55f * cc);
        mat.SetFloat("_Smoothness", 1 - rough);
        mat.SetFloat("_Metallic", m["metalness"].F());
        var nm = T("normalMap", true);
        if (nm) { mat.SetTexture("_BumpMap", nm); mat.SetFloat("_BumpScale", m["normalScale"].F(1)); }
        var em = Lin(m["emissive"]); float ei = m["emissiveIntensity"].F(1);
        mat.SetColor("_EmissionColor", Enc(new Color(em.r * ei, em.g * ei, em.b * ei)));
        var emap = T("emissiveMap", false);
        if (emap) mat.SetTexture("_EmissionMap", emap);
        mat.globalIlluminationFlags = MaterialGlobalIlluminationFlags.RealtimeEmissive;
      }
      return mat;
    }

    /// What MakeMaterial did with emissive, for code that changes a light's glow later: colour (sRGB hex) times intensity.
    public static void SetEmission(Material mat, Color srgb, float intensity) {
      if (!mat) return;
      var lin = srgb.linear;
      mat.SetColor("_EmissionColor", Enc(new Color(lin.r * intensity, lin.g * intensity, lin.b * intensity)));
    }

    public static ModelDef Load(string name) {
      if (defs.TryGetValue(name, out var d)) return d;
      string dir = Path.Combine(Lab.DataDir, "models");
      var j = JObject.Parse(File.ReadAllText(Path.Combine(dir, name + ".json")));
      byte[] bin;
      using (var fs = File.OpenRead(Path.Combine(dir, name + ".bin.gz")))
      using (var gz = new GZipStream(fs, CompressionMode.Decompress))
      using (var ms = new MemoryStream()) { gz.CopyTo(ms); bin = ms.ToArray(); }

      d = new ModelDef { name = name, info = (JObject)j["info"], refs = j["refs"] as JObject, matRefs = j["matRefs"] as JObject, matDefs = (JArray)j["materials"] };
      d.boxMin = j["box"]["min"].V3(); d.boxMax = j["box"]["max"].V3();
      if (j["foot"] is JObject f) d.foot = new[] { f["minX"].F(), f["maxX"].F(), f["minZ"].F(), f["maxZ"].F() };

      var texs = (JArray)j["textures"];
      d.materials = new Material[d.matDefs.Count];
      for (int i = 0; i < d.materials.Length; i++) d.materials[i] = MakeMaterial((JObject)d.matDefs[i], texs, name);

      var ga = (JArray)j["geos"];
      d.geos = new GeoData[ga.Count];
      var drawn = new bool[ga.Count];
      var na = (JArray)j["nodes"];
      foreach (var n in na) if (n["mesh"] is JObject mm && mm["draw"].B()) drawn[mm["geo"].I()] = true;
      for (int i = 0; i < d.geos.Length; i++) d.geos[i] = ReadGeo((JObject)ga[i], bin, drawn[i], name);

      d.nodes = new NodeDef[na.Count];
      for (int i = 0; i < d.nodes.Length; i++) {
        var n = (JObject)na[i]; var q = (JArray)n["q"];
        var nd = new NodeDef { parent = n["parent"].I(-1), name = n["name"].S(), p = n["p"].V3(), s = n["s"].V3(Vector3.one), q = new Quaternion(q[0].F(), q[1].F(), q[2].F(), q[3].F(1)), hidden = n["hidden"].B(), ud = n["ud"] as JObject, light = n["light"] as JObject };
        if (n["mesh"] is JObject m) {
          nd.geo = m["geo"].I(); nd.draw = m["draw"].B(); nd.pick = m["pick"].B(); nd.cast = m["cast"].B(); nd.recv = m["recv"].B(); nd.order = m["order"].I();
          var ma = (JArray)m["mats"]; nd.mats = new int[ma.Count]; for (int k = 0; k < nd.mats.Length; k++) nd.mats[k] = ma[k].I(-1);
          if (nd.mats.Length > 0 && nd.mats[0] >= 0 && !((JObject)d.matDefs[nd.mats[0]])["visible"].B(true)) nd.draw = false;
        }
        d.nodes[i] = nd;
      }
      defs[name] = d;
      return d;
    }

    static GeoData ReadGeo(JObject g, byte[] bin, bool draw, string name) {
      var o = new GeoData();
      int n = g["count"].I();
      float[] Floats(string key, int per) {
        if (!(g[key] is JArray a)) return null;
        var f = new float[a[1].I()]; Buffer.BlockCopy(bin, a[0].I(), f, 0, f.Length * 4); return f;
      }
      var p = Floats("pos", 3);
      o.pos = new Vector3[n];
      var mn = new Vector3(float.MaxValue, float.MaxValue, float.MaxValue); var mx = -mn;
      for (int i = 0; i < n; i++) { var v = new Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); o.pos[i] = v; mn = Vector3.Min(mn, v); mx = Vector3.Max(mx, v); }
      o.min = mn; o.max = mx;
      var u = Floats("uv", 2);
      if (u != null) { o.uv = new Vector2[n]; for (int i = 0; i < n; i++) o.uv[i] = new Vector2(u[i * 2], u[i * 2 + 1]); }
      if (g["idx"] is JArray ia) { o.idx = new int[ia[1].I()]; Buffer.BlockCopy(bin, ia[0].I(), o.idx, 0, o.idx.Length * 4); }
      else { o.idx = new int[n]; for (int i = 0; i < n; i++) o.idx[i] = i; }
      if (g["groups"] is JArray gr) { o.groups = new int[gr.Count][]; for (int i = 0; i < gr.Count; i++) o.groups[i] = new[] { gr[i][0].I(), gr[i][1].I(), gr[i][2].I() }; }
      if (!draw) return o;

      var mesh = new Mesh { name = name };
      if (n > 65000) mesh.indexFormat = IndexFormat.UInt32;
      mesh.vertices = o.pos;
      var nr = Floats("nrm", 3);
      if (nr != null) { var N = new Vector3[n]; for (int i = 0; i < n; i++) N[i] = new Vector3(nr[i * 3], nr[i * 3 + 1], nr[i * 3 + 2]); mesh.normals = N; }
      if (o.uv != null) mesh.uv = o.uv;
      if (o.groups != null) {
        int slots = 0; foreach (var x in o.groups) slots = Mathf.Max(slots, x[2] + 1);
        mesh.subMeshCount = slots;
        for (int s = 0; s < slots; s++) {
          var list = new List<int>();
          foreach (var x in o.groups) if (x[2] == s) for (int k = 0; k < x[1]; k++) list.Add(o.idx[x[0] + k]);
          mesh.SetTriangles(list, s);
        }
      } else mesh.triangles = o.idx;
      if (nr == null) mesh.RecalculateNormals();
      if (o.uv != null) mesh.RecalculateTangents();
      mesh.RecalculateBounds();
      mesh.UploadMeshData(false);
      o.mesh = mesh;
      return o;
    }

    /// A copy of model `name` under `parent` (normally Lab.Root).
    public static ModelInstance Spawn(string name, Transform parent, bool lights = false) {
      var d = Load(name);
      var inst = new ModelInstance { def = d, nodes = new Transform[d.nodes.Length] };
      var parts = new JObject[d.nodes.Length];
      for (int i = 0; i < d.nodes.Length; i++) {
        var n = d.nodes[i];
        var go = new GameObject(string.IsNullOrEmpty(n.name) ? (i == 0 ? name : "n" + i) : n.name);
        var t = go.transform;
        t.SetParent(n.parent < 0 ? parent : inst.nodes[n.parent], false);
        t.localPosition = n.p; t.localRotation = n.q; t.localScale = n.s;
        inst.nodes[i] = t;
        parts[i] = n.ud?["part"] as JObject ?? (i == 0 ? d.info?["part"] as JObject : null) ?? (n.parent >= 0 ? parts[n.parent] : null);
        if (n.hidden) go.SetActive(false);
        if (n.geo < 0) continue;
        var geo = d.geos[n.geo];
        if (n.draw && geo.mesh) {
          go.AddComponent<MeshFilter>().sharedMesh = geo.mesh;
          var r = go.AddComponent<MeshRenderer>();
          var ms = new Material[Mathf.Max(1, geo.mesh.subMeshCount)];
          for (int k = 0; k < ms.Length; k++) { int mi = n.mats[Mathf.Min(k, n.mats.Length - 1)]; ms[k] = mi >= 0 ? d.materials[mi] : null; }
          r.sharedMaterials = ms;
          r.shadowCastingMode = n.cast ? ShadowCastingMode.On : ShadowCastingMode.Off;
          r.receiveShadows = n.recv;
          if (n.order != 0) r.sortingOrder = n.order;
        }
        if (n.pick) inst.picks.Add(new PickPart { t = t, geo = geo, node = i, part = parts[i] });
      }
      inst.root = inst.nodes[0]; inst.go = inst.root.gameObject;
      return inst;
    }
  }
}
