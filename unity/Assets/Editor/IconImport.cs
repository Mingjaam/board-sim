// Import settings of the interface icons (unity/tools/export-icons.mjs): smooth at any size, no dark rims.
using UnityEditor;

namespace BoardLab.EditorTools {
  public sealed class IconImport : AssetPostprocessor {
    void OnPreprocessTexture() {
      if (!assetPath.StartsWith("Assets/Resources/Ui/icons/")) return;
      var t = (TextureImporter)assetImporter;
      t.textureType = TextureImporterType.Default; t.alphaIsTransparency = true; t.mipmapEnabled = true; t.npotScale = TextureImporterNPOTScale.None;
      t.wrapMode = UnityEngine.TextureWrapMode.Clamp; t.textureCompression = TextureImporterCompression.Uncompressed;
    }
  }
}
