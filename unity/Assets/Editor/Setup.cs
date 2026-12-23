// Project set-up and build, run from the command line (no clicking in the editor needed):
//   Unity.exe -batchmode -quit -projectPath <unity> -executeMethod BoardLab.EditorTools.Setup.Run
//   Unity.exe -batchmode -quit -projectPath <unity> -executeMethod BoardLab.EditorTools.Setup.Build
// Run creates everything that must exist as an asset: render pipeline, template materials (so the
// shader variants the runtime needs are in the build), UI panel settings and the one scene.
using System;
using System.IO;
using System.Linq;
using System.Reflection;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using UnityEngine.UIElements;

namespace BoardLab.EditorTools {
  public static class Setup {
    const string Gen = "Assets/Generated", Res = "Assets/Resources";

    public static void Run() {
      try { DoRun(); } catch (Exception e) { Debug.LogError("SETUP FAILED " + e); EditorApplication.Exit(1); return; }
      Debug.Log("SETUP OK");
    }

    static void DoRun() {
      foreach (var d in new[] { Gen, Res, Res + "/Mat", Res + "/Ui", "Assets/Scenes" }) if (!AssetDatabase.IsValidFolder(d)) { Directory.CreateDirectory(d); }
      AssetDatabase.Refresh();

      PlayerSettings.colorSpace = ColorSpace.Linear;
      PlayerSettings.productName = "BoardLab";
      PlayerSettings.companyName = "BoardLab";
      PlayerSettings.runInBackground = true;
      PlayerSettings.fullScreenMode = FullScreenMode.Windowed;
      PlayerSettings.defaultScreenWidth = 1600; PlayerSettings.defaultScreenHeight = 900;
      PlayerSettings.resizableWindow = true;
      PlayerSettings.visibleInBackground = true;
      PlayerSettings.SetScriptingBackend(UnityEditor.Build.NamedBuildTarget.Standalone, ScriptingImplementation.Mono2x);
      PlayerSettings.SetApiCompatibilityLevel(UnityEditor.Build.NamedBuildTarget.Standalone, ApiCompatibilityLevel.NET_Standard);
      PlayerSettings.SplashScreen.showUnityLogo = false;

      // ---- render pipeline
      string rdPath = Gen + "/Renderer.asset", urpPath = Gen + "/Pipeline.asset";
      var rd = AssetDatabase.LoadAssetAtPath<UniversalRendererData>(rdPath);
      if (!rd) {
        rd = ScriptableObject.CreateInstance<UniversalRendererData>();
        AssetDatabase.CreateAsset(rd, rdPath);
        ResourceReloader.ReloadAllNullIn(rd, UniversalRenderPipelineAsset.packagePath);
        rd.postProcessData = (PostProcessData)typeof(PostProcessData).GetMethod("GetDefaultPostProcessData", BindingFlags.Static | BindingFlags.NonPublic | BindingFlags.Public).Invoke(null, null);
      }
      rd.renderingMode = RenderingMode.Forward;
      // Ambient occlusion (the web client's GTAO pass).
      if (!rd.rendererFeatures.Any(f => f && f.GetType().Name == "ScreenSpaceAmbientOcclusion")) {
        var t = typeof(UniversalRendererData).Assembly.GetType("UnityEngine.Rendering.Universal.ScreenSpaceAmbientOcclusion");
        if (t != null) {
          var f = (ScriptableRendererFeature)ScriptableObject.CreateInstance(t);
          f.name = "SSAO";
          AssetDatabase.AddObjectToAsset(f, rd);
          rd.rendererFeatures.Add(f);
          var so = new SerializedObject(f);
          Set(so, "m_Settings.Intensity", 1.1f); Set(so, "m_Settings.Radius", 0.07f); Set(so, "m_Settings.Falloff", 20f); Set(so, "m_Settings.DirectLightingStrength", 0.3f);
          so.ApplyModifiedPropertiesWithoutUndo();
          typeof(ScriptableRendererData).GetMethod("ValidateRendererFeatures", BindingFlags.Instance | BindingFlags.NonPublic)?.Invoke(rd, null);
        } else Debug.LogWarning("SETUP: no SSAO feature type in this URP");
      }
      EditorUtility.SetDirty(rd);

      var urp = AssetDatabase.LoadAssetAtPath<UniversalRenderPipelineAsset>(urpPath);
      if (!urp) { urp = UniversalRenderPipelineAsset.Create(rd); AssetDatabase.CreateAsset(urp, urpPath); }
      urp.supportsHDR = true;
      urp.msaaSampleCount = 4;
      urp.shadowDistance = 9f;
      urp.shadowCascadeCount = 1;
      urp.supportsCameraDepthTexture = true;
      urp.maxAdditionalLightsCount = 6;
      var uso = new SerializedObject(urp);
      Set(uso, "m_MainLightShadowmapResolution", 4096); Set(uso, "m_SoftShadowsSupported", true); Set(uso, "m_SoftShadowQuality", 3);
      Set(uso, "m_AdditionalLightsRenderingMode", 1); Set(uso, "m_AdditionalLightShadowsSupported", false);
      Set(uso, "m_ShadowDepthBias", 0.6f); Set(uso, "m_ShadowNormalBias", 0.5f);
      Set(uso, "m_ReflectionProbeBlending", false); Set(uso, "m_ReflectionProbeBoxProjection", false);
      uso.ApplyModifiedPropertiesWithoutUndo();
      EditorUtility.SetDirty(urp);
      GraphicsSettings.defaultRenderPipeline = urp;
      for (int i = 0; i < QualitySettings.names.Length; i++) { QualitySettings.SetQualityLevel(i, false); QualitySettings.renderPipeline = urp; QualitySettings.vSyncCount = 1; QualitySettings.antiAliasing = 4; QualitySettings.anisotropicFiltering = AnisotropicFiltering.ForceEnable; }

      // ---- template materials: one per shader variant the runtime copies
      var lit = Shader.Find("Universal Render Pipeline/Lit"); var unlit = Shader.Find("Universal Render Pipeline/Unlit");
      if (!lit || !unlit) throw new Exception("URP shaders not found");
      Mat("LitOpaque", lit, m => { Common(m); });
      Mat("LitCutout", lit, m => { Common(m); m.SetFloat("_AlphaClip", 1); m.EnableKeyword("_ALPHATEST_ON"); m.renderQueue = (int)RenderQueue.AlphaTest; m.SetOverrideTag("RenderType", "TransparentCutout"); });
      Mat("LitTrans", lit, m => { Common(m); Transparent(m); });
      Mat("Unlit", unlit, m => { });
      Mat("UnlitTrans", unlit, m => { Transparent(m); });
      // The room as seen from the desk, used as the sky for ambient light and reflections.
      Mat("Sky", Shader.Find("Skybox/Cubemap"), m => { });

      // ---- UI
      string tss = Gen + "/Runtime.tss";
      if (!File.Exists(tss)) { File.WriteAllText(tss, "@import url(\"unity-theme://default\");\n"); AssetDatabase.ImportAsset(tss); }
      string psPath = Res + "/Ui/Panel.asset";
      var ps = AssetDatabase.LoadAssetAtPath<PanelSettings>(psPath);
      if (!ps) { ps = ScriptableObject.CreateInstance<PanelSettings>(); AssetDatabase.CreateAsset(ps, psPath); }
      ps.themeStyleSheet = AssetDatabase.LoadAssetAtPath<ThemeStyleSheet>(tss);
      ps.scaleMode = PanelScaleMode.ConstantPixelSize;
      ps.clearColor = false;
      EditorUtility.SetDirty(ps);

      // ---- scene
      string scenePath = "Assets/Scenes/Main.unity";
      var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
      var app = new GameObject("App");
      var main = Type.GetType("BoardLab.Main, Assembly-CSharp");
      if (main == null) throw new Exception("BoardLab.Main not found");
      app.AddComponent(main);
      EditorSceneManager.SaveScene(scene, scenePath);
      EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(scenePath, true) };
      AssetDatabase.SaveAssets();
    }

    static void Common(Material m) {
      m.EnableKeyword("_NORMALMAP"); m.EnableKeyword("_EMISSION");
      m.SetColor("_EmissionColor", Color.black);
      m.globalIlluminationFlags = MaterialGlobalIlluminationFlags.RealtimeEmissive;
    }
    static void Transparent(Material m) {
      m.SetFloat("_Surface", 1); m.SetFloat("_Blend", 0);
      m.SetFloat("_SrcBlend", (float)BlendMode.SrcAlpha); m.SetFloat("_DstBlend", (float)BlendMode.OneMinusSrcAlpha);
      m.SetFloat("_SrcBlendAlpha", (float)BlendMode.One); m.SetFloat("_DstBlendAlpha", (float)BlendMode.OneMinusSrcAlpha);
      m.SetFloat("_ZWrite", 0);
      m.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
      m.SetOverrideTag("RenderType", "Transparent");
      m.renderQueue = (int)RenderQueue.Transparent;
      m.SetShaderPassEnabled("DepthOnly", false); m.SetShaderPassEnabled("SHADOWCASTER", false);
    }
    static void Mat(string name, Shader shader, Action<Material> init) {
      if (!shader) { Debug.LogWarning("SETUP: shader missing for " + name); return; }
      string path = $"{Res}/Mat/{name}.mat";
      var m = AssetDatabase.LoadAssetAtPath<Material>(path);
      if (!m) { m = new Material(shader); AssetDatabase.CreateAsset(m, path); }
      m.shader = shader;
      init(m);
      EditorUtility.SetDirty(m);
    }
    static void Set(SerializedObject so, string prop, object v) {
      var p = so.FindProperty(prop);
      if (p == null) { Debug.LogWarning("SETUP: no property " + prop); return; }
      switch (v) { case float f: p.floatValue = f; break; case int i: p.intValue = i; break; case bool b: p.boolValue = b; break; }
    }

    public static void Build() {
      try {
        string dir = Environment.GetEnvironmentVariable("BOARDLAB_OUT") ?? Path.GetFullPath(Path.Combine(Application.dataPath, "..", "Build"));
        Directory.CreateDirectory(dir);
        var opts = new BuildPlayerOptions { scenes = new[] { "Assets/Scenes/Main.unity" }, locationPathName = Path.Combine(dir, "BoardLab.exe"), target = BuildTarget.StandaloneWindows64, options = BuildOptions.None };
        var report = BuildPipeline.BuildPlayer(opts);
        Debug.Log($"BUILD {report.summary.result} errors {report.summary.totalErrors} size {report.summary.totalSize / 1048576} MB -> {opts.locationPathName}");
        if (report.summary.result != UnityEditor.Build.Reporting.BuildResult.Succeeded) EditorApplication.Exit(1);
      } catch (Exception e) { Debug.LogError("BUILD FAILED " + e); EditorApplication.Exit(1); }
    }
  }
}
