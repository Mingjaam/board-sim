// Webcam feeds (web/js/camera.js). For every camera plugged into a running board, take a picture
// (the bench rendered from that camera's lens, or this PC's real webcam when the camera's `real`
// setting is on) and send JPEG frames to the server, where they leave a virtual UVC device and
// arrive in the guest as /dev/video0. Only one client per camera is asked to send (the server decides).
using System;
using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json.Linq;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace BoardLab {
  public sealed class CameraFeeds {
    sealed class Feed { public WsLink ws; public JObject mode = new JObject(); public double last, cost; public bool busy, closed; public RenderTexture rt; public Texture2D tex; public double retry; }
    const float MAX_FPS = 15, DRAWN_FPS = 8, SHARE = 0.12f;
    readonly Main main; Bench bench => main.bench;
    readonly Dictionary<string, Feed> feeds = new Dictionary<string, Feed>();
    readonly Camera cam;
    WebCamTexture real; public bool realTried; public string realError;
    RenderTexture previewRt;

    public CameraFeeds(Main main) {
      this.main = main;
      var go = new GameObject("BenchCamera");
      cam = go.AddComponent<Camera>(); cam.enabled = false;
      cam.nearClipPlane = 0.03f; cam.farClipPlane = 30; cam.clearFlags = CameraClearFlags.SolidColor; cam.backgroundColor = Lab.Hex(0xd8cdbd);
      cam.cullingMask = ~(1 << 5);             // editor-only helpers must not appear in the picture
      cam.allowHDR = false; cam.allowMSAA = false;
      var data = cam.GetUniversalAdditionalCameraData(); data.renderPostProcessing = false; data.renderShadows = true;
      main.bench.frameHooks.Add(t => Update(t));
    }

    /// Board this camera is plugged into, if it is up.
    Entity Host(Entity e, int depth = 0) {
      foreach (var p in e.plugs) {
        if (!bench.conns.TryGetValue(p.key, out var c) || !bench.entities.TryGetValue(c.obj, out var host)) continue;
        if (host.board != null && bench.StateOf(host.id) == "running") return host;
        if (host.Role == "usb-hub" && depth < 4) { var b = Host(host, depth + 1); if (b != null) return b; }      // through a USB hub
      }
      return null;
    }
    static bool IsCam(Entity e) => (e.Role == "usb-camera" || e.Role == "csi-camera") && e.per["view"].S() != "server" && e.model?.def.info["camera"] is JObject;

    void Update(double t) {
      var live = new HashSet<string>();
      foreach (var e in bench.entities.Values) {
        if (!IsCam(e) || Host(e) == null) continue;
        live.Add(e.id);
        if (!feeds.TryGetValue(e.id, out var f)) { f = new Feed(); feeds[e.id] = f; Open(e.id, f); }
        if (f.ws.Closed && !f.closed) { if (f.retry == 0) f.retry = t + 1500; else if (t > f.retry) { f.retry = 0; Open(e.id, f); } continue; }
        var m = f.mode;
        if (!m["streaming"].B() || f.busy || !f.ws.IsOpen || f.ws.Buffered > 1000000) continue;
        bool drawn = !(e.Props["real"].B() && real != null && real.isPlaying && real.width > 16);
        double gap = Math.Max(1000.0 / Math.Min(drawn ? DRAWN_FPS : MAX_FPS, m["fps"].F(MAX_FPS) > 0 ? m["fps"].F(MAX_FPS) : MAX_FPS), drawn ? f.cost / SHARE : 0);
        if (t - f.last < gap) continue;
        f.last = t;
        Capture(e, f);
      }
      foreach (var id in feeds.Keys.ToArray()) if (!live.Contains(id)) { var f = feeds[id]; f.closed = true; f.ws.Close(); if (f.rt) f.rt.Release(); feeds.Remove(id); }
    }

    void Open(string id, Feed f) {
      f.ws = new WsLink("/cam/" + id);
      f.ws.OnText = s => { try { f.mode = JObject.Parse(s); } catch { } };
    }

    /// This PC's real webcam, opened the first time a camera on the bench is set to use it.
    WebCamTexture RealVideo() {
      if (real != null && real.isPlaying && real.width > 16) return real;
      if (realTried) return null;
      realTried = true;
      try {
        if (WebCamTexture.devices.Length == 0) { realError = "이 PC에서 웹캠을 찾지 못했습니다."; return null; }
        real = new WebCamTexture(640, 480, 30); real.Play(); realError = null;
      } catch (Exception err) { realError = "웹캠을 열 수 없습니다: " + err.Message; }
      return null;
    }

    /// Draw what camera `e` sees into `rt`.
    void Render(Entity e, RenderTexture rt) {
      var spec = (JObject)e.model.def.info["camera"];
      var realTex = e.Props["real"].B() ? RealVideo() : null;
      if (realTex != null) {
        // The real webcam's picture, cropped to fill the frame the board asked for.
        float vw = realTex.width, vh = realTex.height, k = Mathf.Max(rt.width / vw, rt.height / vh);
        var scale = new Vector2(rt.width / k / vw, rt.height / k / vh); var offset = new Vector2((1 - scale.x) / 2, (1 - scale.y) / 2);
        if (realTex.videoVerticallyMirrored) { scale.y = -scale.y; offset.y = 1 - offset.y; }
        Graphics.Blit(realTex, rt, scale, offset);
        return;
      }
      var m = Lab.Mat(e.group);
      var pos = m.MultiplyPoint3x4(spec["pos"].V3()); var dir = m.MultiplyVector(spec["dir"].V3(new Vector3(0, 0, 1))).normalized;
      float w = rt.width, h = rt.height, fovH = spec["fovDeg"].F();
      cam.fieldOfView = fovH > 0 ? 2 * Mathf.Atan(Mathf.Tan(fovH * Mathf.PI / 360) / (w / h)) * 180 / Mathf.PI : 45;      // fovDeg is horizontal
      cam.aspect = w / h;
      cam.transform.position = Lab.W(pos);
      var wd = Lab.W(dir);
      cam.transform.rotation = Quaternion.LookRotation(wd, Mathf.Abs(wd.y) > 0.999f ? Vector3.forward : Vector3.up);
      cam.targetTexture = rt;
      cam.Render();
      cam.targetTexture = null;
    }

    static RenderTexture Target(ref RenderTexture rt, int w, int h) {
      if (rt && (rt.width != w || rt.height != h)) { rt.Release(); UnityEngine.Object.Destroy(rt); rt = null; }
      if (!rt) { rt = new RenderTexture(w, h, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB) { antiAliasing = 1, name = "cam" }; rt.Create(); }
      return rt;
    }

    /// What this camera sees right now (for the info card).
    public Texture Preview(Entity e, int w = 320, int h = 240) {
      if (!IsCam(e) && !(e.model?.def.info["camera"] is JObject)) return null;
      try { Render(e, Target(ref previewRt, w, h)); } catch (Exception err) { Debug.LogWarning(err.Message); return null; }
      return previewRt;
    }

    void Capture(Entity e, Feed f) {
      f.busy = true;
      int w = Mathf.Clamp(f.mode["w"].I(640), 16, 1920), h = Mathf.Clamp(f.mode["h"].I(480), 16, 1080);
      double t0 = Lab.Now;
      try { Render(e, Target(ref f.rt, w, h)); } catch (Exception err) { Debug.LogWarning(err.Message); f.busy = false; return; }
      double spent = Lab.Now - t0;
      f.cost = f.cost > 0 ? f.cost * 0.8 + spent * 0.2 : spent;
      AsyncGPUReadback.Request(f.rt, 0, TextureFormat.RGBA32, req => {
        f.busy = false;
        if (req.hasError || f.closed || !f.ws.IsOpen) return;
        try {
          if (!f.tex || f.tex.width != w || f.tex.height != h) { if (f.tex) UnityEngine.Object.Destroy(f.tex); f.tex = new Texture2D(w, h, TextureFormat.RGBA32, false, false); }
          f.tex.LoadRawTextureData(req.GetData<byte>());
          f.ws.Send(f.tex.EncodeToJPG(75));
        } catch (Exception err) { Debug.LogWarning("camera frame: " + err.Message); }
      });
    }
  }
}
