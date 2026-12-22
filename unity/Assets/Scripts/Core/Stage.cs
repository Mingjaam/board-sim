// The stage the bench stands on: camera, lights, post-processing and reflections.
// Values follow web/js/bench.js and web/models/room.js; light intensities are divided by pi
// because three.js lights are in physical units while Unity's Lambert term has no 1/pi.
using Newtonsoft.Json.Linq;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace BoardLab {
  public sealed class Stage {
    public Camera cam;
    public Light key;
    public Volume volume;
    public ReflectionProbe probe;
    Bloom bloom; ColorAdjustments grade;
    public bool shadowsDirty = true;

    public Stage() {
      var go = new GameObject("Camera");
      cam = go.AddComponent<Camera>();
      cam.fieldOfView = 40; cam.nearClipPlane = 0.005f; cam.farClipPlane = 40;
      cam.clearFlags = CameraClearFlags.SolidColor; cam.backgroundColor = Lab.Hex(0xd8cdbd);
      cam.allowHDR = true; cam.allowMSAA = true;
      go.AddComponent<AudioListener>();
      var data = cam.GetUniversalAdditionalCameraData();
      data.renderPostProcessing = true; data.renderShadows = true;
      go.transform.position = Lab.W(new Vector3(0, 0.85f, 1.05f));
      go.transform.LookAt(Lab.W(new Vector3(0, 0.04f, 0)));

      var vg = new GameObject("PostFx");
      volume = vg.AddComponent<Volume>(); volume.isGlobal = true;
      var p = volume.profile = ScriptableObject.CreateInstance<VolumeProfile>();
      var tone = p.Add<Tonemapping>(true); tone.mode.value = TonemappingMode.ACES;
      bloom = p.Add<Bloom>(true); bloom.intensity.value = 0.22f; bloom.threshold.value = 1.6f; bloom.scatter.value = 0.55f;
      grade = p.Add<ColorAdjustments>(true); grade.postExposure.value = Mathf.Log(0.92f / 0.6f, 2);      // three.js ACES divides the exposure by 0.6; the web client sets 0.92

      RenderSettings.fog = false;
      RenderSettings.ambientMode = AmbientMode.Trilight;
    }

    /// Lights exported with a model (the "lights" model, and the lamps inside the room).
    public void AddLights(ModelInstance m) {
      for (int i = 0; i < m.def.nodes.Length; i++) {
        var l = m.def.nodes[i].light; if (l == null) continue;
        var c = l["color"].V3(Vector3.one); var col = ModelLib.Enc(new Color(c.x, c.y, c.z));
        float inten = l["intensity"].F(1) / Mathf.PI;
        string kind = l["kind"].S();
        if (kind == "hemi") {
          var g = l["ground"].V3(Vector3.one); float k = l["intensity"].F(1);
          var sky = new Color(c.x * k, c.y * k, c.z * k); var ground = new Color(g.x * k, g.y * k, g.z * k);
          // The room's own bounce light (the web client's environment map) is folded into these three colours.
          RenderSettings.ambientSkyColor = ModelLib.Enc(sky * 1.75f); RenderSettings.ambientEquatorColor = ModelLib.Enc((sky + ground) * 0.5f * 1.65f); RenderSettings.ambientGroundColor = ModelLib.Enc(ground * 1.45f);
          continue;
        }
        var go = new GameObject("Light " + kind);
        var light = go.AddComponent<Light>();
        light.color = col; light.intensity = inten;
        if (kind == "dir") {
          var pos = Lab.Pos(m.nodes[i]); var target = l["target"].V3();
          go.transform.position = Lab.W(pos);
          go.transform.rotation = Quaternion.LookRotation((Lab.W(target) - Lab.W(pos)).normalized, Vector3.up);
          light.type = LightType.Directional;
          if (l["cast"].B()) { light.shadows = LightShadows.Soft; light.shadowStrength = 0.9f; key = light; light.shadowBias = 0.02f; light.shadowNormalBias = 0.3f; }
          else light.shadows = LightShadows.None;
        } else {
          go.transform.position = Lab.W(Lab.Pos(m.nodes[i]));
          light.type = LightType.Point; light.range = l["distance"].F(5); light.shadows = LightShadows.None;
          light.intensity = l["intensity"].F(1) / Mathf.PI * 1.4f;
        }
      }
    }

    /// Reflections come from the room itself: a picture of it taken from above the desk, in every direction.
    public void Reflect() {
      if (!probe) {
        var go = new GameObject("Reflections");
        go.transform.position = Lab.W(new Vector3(0, 0.75f, 0.9f));
        probe = go.AddComponent<ReflectionProbe>();
        probe.mode = ReflectionProbeMode.Realtime; probe.refreshMode = ReflectionProbeRefreshMode.ViaScripting; probe.timeSlicingMode = ReflectionProbeTimeSlicingMode.NoTimeSlicing;
        probe.resolution = 256; probe.hdr = true; probe.size = new Vector3(40, 40, 40); probe.nearClipPlane = 0.05f; probe.farClipPlane = 30;
        probe.clearFlags = ReflectionProbeClearFlags.SolidColor; probe.backgroundColor = Lab.Hex(0xd8cdbd); probe.intensity = 0.7f;
        probe.cullingMask = ~(1 << 5);
      }
      probe.RenderProbe();
    }

    string gfx = "auto"; int level;            // level: how far 'auto' has stepped down (0 full ... 3 lowest)
    float avg; int since; double warm = -1;
    ScriptableRendererFeature ssao;

    /// 'auto' | 'high' | 'low'
    public void SetGraphics(string mode) { gfx = mode; level = mode == "low" ? 3 : 0; avg = 0; since = 0; Apply(); }

    void Apply() {
      var urp = GraphicsSettings.currentRenderPipeline as UniversalRenderPipelineAsset;
      if (ssao == null && urp) {
        // The ambient-occlusion pass of the renderer in use.
        var data = typeof(UniversalRenderPipelineAsset).GetField("m_RendererDataList", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic)?.GetValue(urp) as ScriptableRendererData[];
        if (data != null && data.Length > 0 && data[0]) foreach (var f in data[0].rendererFeatures) if (f && f.GetType().Name == "ScreenSpaceAmbientOcclusion") ssao = f;
      }
      bloom.active = level < 1;
      if (ssao) ssao.SetActive(level < 2);
      if (urp) { urp.renderScale = gfx == "high" ? 1.25f : level >= 3 ? 0.8f : 1f; urp.msaaSampleCount = level >= 2 ? 2 : 4; }
      if (key) key.shadows = LightShadows.Soft;
    }

    /// Keep motion smooth: in 'auto', when frames take too long the costly effects go one at a time
    /// (glow, then ambient occlusion and multisampling, then resolution).
    public void Pace() {
      float dt = Time.unscaledDeltaTime * 1000;
      if (gfx != "auto" || dt <= 0 || dt > 250) return;
      // While the bench is still being built frames are slow for reasons that pass.
      if (warm < 0) warm = Lab.Now;
      if (Lab.Now - warm < 8000 || dt > 120) return;
      avg = avg > 0 ? avg * 0.9f + dt * 0.1f : dt;
      if (++since < 90) return;
      if (avg > 24 && level < 3) { level++; since = 0; avg = 0; Apply(); }
      else if (since > 600) since = 90;
    }
  }
}
