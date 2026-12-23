// The text on an experiment name plate (web/models/placard.js draws it on a canvas; here it is
// laid out with UI Toolkit into a texture, so Korean text uses the same fonts as the rest of the app).
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UIElements;

namespace BoardLab {
  public static class Placard {
    sealed class Face { public UIDocument doc; public RenderTexture rt; public Label title, sub; public string key; }
    static readonly Dictionary<string, Face> faces = new Dictionary<string, Face>();

    public static void Paint(Entity e) {
      string text = e.Props["text"].S("실험"), sub = e.Props["sub"].S();
      if (text.Length == 0) text = "실험";
      if (!faces.TryGetValue(e.id, out var f) || !f.doc) {
        f = new Face();
        f.rt = new RenderTexture(800, 280, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB) { name = "placard", useMipMap = true, autoGenerateMips = true, anisoLevel = 8 };
        var go = new GameObject("placard " + e.id);
        var ps = Object.Instantiate(Resources.Load<PanelSettings>("Ui/Panel"));
        ps.targetTexture = f.rt; ps.scaleMode = PanelScaleMode.ConstantPixelSize; ps.scale = 1; ps.clearColor = true; ps.colorClearValue = Lab.Hex(0x16324f);
        f.doc = go.AddComponent<UIDocument>(); f.doc.panelSettings = ps;
        var root = f.doc.rootVisualElement; root.style.flexDirection = FlexDirection.Row; root.style.width = 800; root.style.height = 280; root.style.backgroundColor = Lab.Hex(0x16324f);
        if (Ui.Font != null) root.style.unityFontDefinition = new StyleFontDefinition(FontDefinition.FromSDFFont(Ui.Font));
        var bar = new VisualElement(); bar.style.width = 14; bar.style.backgroundColor = Lab.Hex(0x4cc2ff); root.Add(bar);
        var col = new VisualElement(); col.style.flexGrow = 1; col.style.justifyContent = Justify.Center; col.style.paddingLeft = 30; col.style.overflow = Overflow.Hidden; root.Add(col);
        f.title = new Label(); f.title.style.color = Color.white; f.title.style.fontSize = 92; f.title.style.unityFontStyleAndWeight = FontStyle.Bold; f.title.style.whiteSpace = WhiteSpace.NoWrap; col.Add(f.title);
        f.sub = new Label(); f.sub.style.color = Lab.Hex(0xbcd6ea); f.sub.style.fontSize = 46; f.sub.style.whiteSpace = WhiteSpace.NoWrap; col.Add(f.sub);
        faces[e.id] = f;
        // The face is the one drawn part of the model that carries a picture.
        var def = e.model.def;
        for (int i = 0; i < def.nodes.Length; i++) {
          var n = def.nodes[i]; if (!n.draw || n.mats == null || n.mats[0] < 0) continue;
          if (((Newtonsoft.Json.Linq.JObject)def.matDefs[n.mats[0]])["map"].I(-1) < 0) continue;
          var r = e.model.nodes[i].GetComponent<MeshRenderer>(); if (!r) continue;
          var m = r.material; m.SetTexture("_BaseMap", f.rt);
        }
      }
      string key = text + "\n" + sub;
      if (f.key == key) return;
      f.key = key; f.title.text = text; f.sub.text = sub;
      // Long names are set smaller so they fit the plate (730 wide), as on the web.
      float Fit(string t, float size) { float w = 0; foreach (char c in t) w += c >= 0x1100 ? 0.95f : c == ' ' ? 0.3f : 0.6f; return Mathf.Min(size, 730 / Mathf.Max(1, w)); }
      f.title.style.fontSize = Fit(text, 92) * (text.Length > 7 ? 0.84f : 1);      // the bold face is wider
      f.sub.style.fontSize = Fit(sub, 46);
      f.sub.style.display = sub.Length > 0 ? DisplayStyle.Flex : DisplayStyle.None;
    }
  }
}
