// Printed guides and made-up things (web/js/print.js, web/models/paper.js, web/models/custom.js).
// The pages are drawn by an open web page and kept on the server; here a sheet shows its first page,
// a double click opens the whole guide as a PDF, and the printer offers what can be printed.
using System;
using System.Collections.Generic;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace BoardLab {
  public static class Paper {
    static readonly Dictionary<string, Texture2D> pages = new Dictionary<string, Texture2D>();

    /// Page 1 on the top sheet.
    public static async void Paint(Entity e) {
      string doc = e.Props["doc"].S(); var t = e.model?.Ref("sheet"); var m = e.model?.Mat(t);
      if (m == null || doc.Length == 0) return;
      try {
        if (!pages.TryGetValue(doc, out var tex)) {
          var data = await Main.Http.GetByteArrayAsync($"http://{Lab.Host}/api/doc/{Uri.EscapeDataString(doc)}/1.jpg");
          if (!pages.TryGetValue(doc, out tex)) {
            tex = new Texture2D(2, 2, TextureFormat.RGBA32, true) { name = "guide " + doc, anisoLevel = 8, filterMode = FilterMode.Trilinear, wrapMode = TextureWrapMode.Clamp };
            tex.LoadImage(data, true); pages[doc] = tex;
          }
        }
        if (m) m.SetTexture("_BaseMap", tex);
      } catch (Exception err) { Debug.LogWarning($"guide {doc}: {err.Message}"); }
    }
  }

  public static class Custom {
    static readonly Dictionary<string, (string key, GameObject go)> made = new Dictionary<string, (string, GameObject)>();

    /// Builds the shapes listed in the object's `parts`; the exported stand-in is hidden.
    public static void Paint(Entity e) {
      if (!(e.Props["parts"] is JArray parts) || !e.group) return;
      string key = parts.ToString(Newtonsoft.Json.Formatting.None);
      if (made.TryGetValue(e.id, out var old) && old.go) { if (old.key == key) return; UnityEngine.Object.Destroy(old.go); }
      else foreach (var r in e.group.GetComponentsInChildren<MeshRenderer>()) r.enabled = false;
      var root = new GameObject("shapes"); root.transform.SetParent(e.group, false); made[e.id] = (key, root);
      foreach (JObject p in parts) {
        string s = p["shape"].S();
        PrimitiveType kind; float ky = 1;
        if (s == "box") kind = PrimitiveType.Cube;
        else if (s == "cylinder") { kind = PrimitiveType.Cylinder; ky = 0.5f; }      // Unity's cylinder and capsule are 2 high
        else if (s == "sphere") kind = PrimitiveType.Sphere;
        else if (s == "capsule") { kind = PrimitiveType.Capsule; ky = 0.5f; }
        else continue;
        var go = GameObject.CreatePrimitive(kind); UnityEngine.Object.Destroy(go.GetComponent<Collider>());
        go.transform.SetParent(root.transform, false);
        var size = p["size"].V3(); go.transform.localScale = new Vector3(size.x, size.y * ky, size.z); go.transform.localPosition = p["pos"].V3();
        // three.js turns by its X, then Y, then Z axis; Unity's Euler() uses another order.
        if (p["rot"] is JArray) { var r = p["rot"].V3(); go.transform.localRotation = Quaternion.AngleAxis(r.x, Vector3.right) * Quaternion.AngleAxis(r.y, Vector3.up) * Quaternion.AngleAxis(r.z, Vector3.forward); }
        float clear = p["clear"].F(); var mat = ModelLib.Lit(clear > 0);
        ColorUtility.TryParseHtmlString(p["color"].S("#9aa1a9"), out var c); c.a = 1 - clear * 0.9f;
        mat.SetColor("_BaseColor", c); mat.SetFloat("_Metallic", p["metal"].F()); mat.SetFloat("_Smoothness", 1 - p["rough"].F(0.55f));
        if (p["glow"].F() > 0) { mat.EnableKeyword("_EMISSION"); mat.SetColor("_EmissionColor", c * p["glow"].F()); }
        go.GetComponent<MeshRenderer>().sharedMaterial = mat;
      }
    }
  }

  public sealed partial class Main {
    public static System.Net.Http.HttpClient Http => http;

    /// What can be printed, as a menu next to the pointer.
    async void PrintMenu(Entity printer, string board = null) {
      try {
        if (board != null) { Print(board, null); return; }
        var r = await net.Send("guides"); var items = new List<(string, string, Action)>();
        foreach (var t in r["targets"] as JArray ?? new JArray()) { string id = t["id"].S(); items.Add(("인쇄: " + t["title"].S(), t["sub"].S(), () => Print(id, printer?.id))); }
        if (items.Count == 0) { ui.Toast("책상에 보드가 없습니다. 부품 선반의 \"실험 세트\"를 먼저 놓으세요"); return; }
        ui.Menu(items, Screen.width / 2f - 140, Screen.height * 0.3f);
      } catch (Exception e) { Fail(e); }
    }
    async void Print(string board, string printer) {
      try {
        ui.Toast("가이드를 만드는 중입니다…");
        var a = Lab.Obj("board", board); if (printer != null) a["printer"] = printer;
        var r = await net.Send("print", a); ui.Toast($"\"{r["title"].S()}\" 가이드 {r["pages"].I()}장이 나왔습니다. 더블클릭하면 PDF로 열립니다");
      } catch (Exception e) { Fail(e); }
    }
    static void OpenGuide(Entity e, bool save = false) => Application.OpenURL($"http://{Lab.Host}/api/doc/{Uri.EscapeDataString(e.Props["doc"].S())}.pdf{(save ? "?save=1" : "")}");
  }
}
