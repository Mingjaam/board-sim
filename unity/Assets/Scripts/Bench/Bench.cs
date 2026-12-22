// The 3D workbench (web/js/bench.js): builds a model for every lab object, places plugs and
// cables, and keeps the scene in step with the server's state. Input is in BenchInput.cs,
// cable routing in BenchCables.cs. All positions here are lab space (see Lab.cs).
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace BoardLab {
  public sealed class Port {
    public string id, type, label, desc; public Vector3 pos, dir, up;
  }
  public struct Pose { public Vector3 pos, dir, up; }

  public sealed class Plug {
    public string key, cable, type; public Entity owner;
    public ModelInstance model; public Transform mesh;        // null for an adapter body
    public JObject spec;                                      // the captive cable this plug is on (origin, dir, length)
    public float lift, radius = 0.002f, flatWidth;
    public bool hasExit, body; public Vector3 exit;
    public Vector3 pos, dir;                                  // body plugs: where the mains pins are on the body
    public GameObject cableGo; public Mesh cableMesh; public Material cableMat; public string cableKey = ""; public Curve3 curve;
    public long tidyKey; public List<Vector3> tidy; public List<(Vector3, Vector3)> tidySegs;
    public long wayKey; public List<Vector3> way;             // the way round obstacles found last time, and what it was found for
    public float SpecLength => spec["length"].F(1);
    public Vector3 SpecOrigin => spec["origin"].V3();
  }

  public sealed class Entity {
    public string id, type, kind;                              // kind: board | peripheral | selfplug | cable
    public JObject obj, board, per;
    public ModelInstance model; public Transform group;
    public List<Port> ports = new List<Port>(); public List<Plug> plugs = new List<Plug>();
    public Plug bodyPlug; public float[] foot; public float radius = 0.02f;
    public Vector3 size;
    // Things the page logic keeps per object.
    public bool? ledOn; public bool armShown; public float angle = float.NaN; public bool? pcOn; public Material ledMat;
    public JObject Props => obj["props"] as JObject ?? (JObject)(obj["props"] = new JObject());
    public string Role => per?["role"].S();
    public string Title => board != null ? board["short"].S() : per?["title"].S(type);
    public Vector3 Pos { get { var p = obj["pos"] as JArray; return p == null ? Vector3.zero : new Vector3(p[0].F(), p.Count > 1 ? p[1].F() : 0, p.Count > 2 ? p[2].F() : 0); } }
    public float RotY { get => obj["rotY"].F(); set => obj["rotY"] = value; }
    public void SetPos(float x, float z) { obj["pos"] = new JArray(x, 0f, z); }
  }

  public struct Conn { public string obj, port; }

  public interface IBenchApi {
    Task<JToken> Send(string op, JObject args = null);
    void Post(string op, JObject args = null);
    void Toast(string msg, bool bad = false);
    void OnSelect(Entity e);
    void OnHover(string title, string desc, string extra, float x, float y);     // title null = nothing under the pointer
    void OnHint(string text);
    void OnContext(Hit h, float x, float y);
    void OnActivate(Entity e, Hit h);
    void OnProgress(int n, int of);
    void OnReady();
  }

  public sealed partial class Bench {
    public static readonly int[] PinOfLine = { 7, 11, 12, 13, 15, 16, 18, 22 };      // header pin of each GPIO line (same table as the server)
    public readonly JObject catalog; public readonly IBenchApi api; public readonly Stage stage; public readonly Rig rig;
    public readonly Dictionary<string, Entity> entities = new Dictionary<string, Entity>();
    public readonly List<string> order = new List<string>();                         // entity ids in the order the server lists them
    public readonly Dictionary<string, Plug> plugs = new Dictionary<string, Plug>();
    public Dictionary<string, Conn> conns = new Dictionary<string, Conn>();
    public readonly Dictionary<string, JObject> status = new Dictionary<string, JObject>();
    public Entity selected; public readonly HashSet<Entity> sel = new HashSet<Entity>();
    public JArray wifi = new JArray();
    public readonly Dictionary<string, Curve3> wifiCurves = new Dictionary<string, Curve3>();
    public readonly List<Action<double>> frameHooks = new List<Action<double>>();
    public bool dirty, ready, tidy;
    Assembly asm; Assembly Asm => asm = asm ?? new Assembly(this);
    int news; readonly Dictionary<string, (int n, JObject st)> newsOf = new Dictionary<string, (int, JObject)>();
    /// A report from the server about one board.
    public void StatusNews(string id, JObject st) { newsOf[id] = (++news, st); SetStatus(id, st); }
    public JObject plugInfo;
    public ModelInstance memo, room;
    public Camera Cam => stage.cam;
    Task applying = Task.CompletedTask;
    bool shadowWant; double shadowAt;
    bool layoutWant; double layoutAt;
    public static double layoutMs; public static int layoutN; public static double[] phase = new double[6];

    public Bench(JObject catalog, IBenchApi api, Stage stage) {
      this.catalog = catalog; this.api = api; this.stage = stage;
      rig = new Rig(stage.cam);
      room = ModelLib.Spawn("room", Lab.Root);
      stage.AddLights(room);
      stage.AddLights(ModelLib.Spawn("lights", Lab.Root));

      // Sticky note with the login for each board's OS image; it can be dragged anywhere on the desks.
      memo = ModelLib.Spawn("memo", Lab.Root);
      float mx = -0.3f, mz = 0.5f;
      try { var at = JArray.Parse(Lab.Get("lab.memo", "[]")); if (at.Count == 2) { mx = at[0].F(); mz = at[1].F(); Lab.ClampToDesk(ref mx, ref mz, 0.06f); } } catch { }
      memo.root.localPosition = new Vector3(mx, 0, mz); memo.root.localRotation = Lab.RotY(0.12f);
      InitMarks();
      try { plugInfo = (JObject)JObject.Parse(System.IO.File.ReadAllText(System.IO.Path.Combine(Lab.DataDir, "plugs.json")))["info"]; } catch { plugInfo = new JObject(); }
    }

    public JObject BoardDef(string type) => catalog["boards"]?[type] as JObject;
    public JObject PerDef(string type) => catalog["peripherals"]?[type] as JObject;
    public IEnumerable<Entity> All => order.Where(entities.ContainsKey).Select(id => entities[id]);

    // ----------------------------------------------------------------- frame
    public void Frame() {
      double t = Lab.Now;
      stage.Pace();
      rig.Update();
      // Things that move by themselves (blocks an arm pushes) re-route the cables a few times a second, not on every report.
      if (layoutWant && t - layoutAt > 300) { layoutWant = false; dirty = true; }
      if (Asm.Before()) dirty = true;
      Layout();
      if (Asm.After()) dirty = true;
      AnimatePulses();
      foreach (var fn in frameHooks.ToArray()) { try { fn(t); } catch (Exception e) { Debug.LogException(e); } }
      PlaceRing();
      if (shadowWant && (drag != null || t - shadowAt > 80)) { shadowWant = false; shadowAt = t; }
    }
    /// Something moved: redraw the shadows soon. (Unity redraws them every frame; kept so the calling code reads like the web client.)
    public void ShadowSoon() { shadowWant = true; }
    /// Something moved by itself: lay the cables out again soon.
    public void LayoutSoon() { layoutWant = true; }

    // -------------------------------------------------------------- entities
    /// Put a model where its object says. A block that has tipped over carries its full orientation (`quat`).
    public static void PlaceObject(Transform group, JObject o) {
      var p = o["pos"] as JArray; float x = p[0].F(), y = p.Count > 1 ? p[1].F() : 0, z = p.Count > 2 ? p[2].F() : 0;
      if (o["type"].S() == "paper") {
        // In the printer's tray it lies on the tray's slope; stuck to something upright it carries its full orientation.
        group.localPosition = new Vector3(x, y, z);
        group.localRotation = o["quat"] is JArray pq && pq.Count == 4 ? new Quaternion(pq[0].F(), pq[1].F(), pq[2].F(), pq[3].F())
          : (o["props"]?["at"]).Has() ? Lab.RotY(o["rotY"].F()) * Quaternion.AngleAxis(-0.0964f * Mathf.Rad2Deg, Vector3.right) : Lab.RotY(o["rotY"].F());
        return;
      }
      if (o["quat"] is JArray qa && qa.Count == 4) {
        float h = (o["props"]?["size"]).F(0.03f) / 2;
        var q = new Quaternion(qa[0].F(), qa[1].F(), qa[2].F(), qa[3].F());
        group.localRotation = q;
        group.localPosition = new Vector3(x, y + h, z) - q * new Vector3(0, h, 0);
      } else { group.localPosition = new Vector3(x, y, z); group.localRotation = Lab.RotY(o["rotY"].F()); }
    }

    /// Server state -> scene. Calls are serialised because building is spread over frames.
    public Task ApplyState(JObject state) {
      var prev = applying;
      return applying = Chain(prev, state, news);      // reports that come while this state is still being built are newer than it
    }
    async Task Chain(Task prev, JObject state, int since) {
      try { await prev; } catch { }
      try { await Apply(state, since); } catch (Exception e) { Debug.LogException(e); }
    }

    async Task Apply(JObject state, int since) {
      var objects = state["objects"] as JObject ?? new JObject();
      int fresh = objects.Properties().Count(p => !entities.ContainsKey(p.Name)), built = 0;
      double breath = Lab.Now; bool stepwise = Asm.Wants(fresh);
      order.Clear();
      foreach (var p in objects.Properties()) {
        var o = (JObject)p.Value; string id = p.Name;
        order.Add(id);
        if (!entities.ContainsKey(id)) {
          Create(o);
          if (stepwise) Asm.Hide(entities[id]);
          api.OnProgress(++built, fresh);
          // Building is heavy work: let the picture draw and the pointer answer between objects.
          if (Lab.Now - breath > 24) { await Task.Yield(); breath = Lab.Now; }
        }
        var e = entities[id];
        e.obj = o;
        if (e.group && drag?.entity != e && drag?.rotate != e) PlaceObject(e.group, o);
        if (e.type == "placard" && e.model != null) Placard.Paint(e);
        if (e.type == "custom") Custom.Paint(e);
        if (e.Role == "power-strip") SetLed(e, IsOff(o) ? 0 : 1.6f);
      }
      foreach (var e in entities.Values.ToArray()) if (objects[e.id] == null) Dispose(e);
      var c = new Dictionary<string, Conn>();
      if (state["conns"] is JObject cj) foreach (var p in cj.Properties()) c[p.Name] = new Conn { obj = p.Value["obj"].S(), port = p.Value["port"].S() };
      var moved = Asm.Changed(conns, c);
      conns = c;
      Asm.Plan(moved);
      if (state["status"] is JObject sj) foreach (var p in sj.Properties()) SetStatus(p.Name, newsOf.TryGetValue(p.Name, out var nw) && nw.n > since ? nw.st : (JObject)p.Value);
      dirty = true;
      if (!ready) {
        ready = true;
        Layout();
        await Task.Yield();
        stage.Reflect();
        api.OnReady();
      }
      if (selected != null && !entities.ContainsKey(selected.id)) Select(null);
      else if (selected != null) api.OnSelect(selected);
    }

    void Create(JObject o) {
      string type = o["type"].S(), id = o["id"].S();
      var board = BoardDef(type); var per = PerDef(type);
      var e = new Entity { id = id, type = type, obj = o, board = board, per = per, kind = board != null ? "board" : "peripheral" };
      string selfPlug = per?["selfPlug"].S(null);
      try {
        if (ModelLib.Has(type)) e.model = ModelLib.Spawn(type, Lab.Root);
      } catch (Exception err) { Debug.LogError($"model for {type} failed: {err}"); }
      if (e.model != null) {
        e.group = e.model.root;
        if (e.model.def.info["selfPlug"].Has()) selfPlug = e.model.def.info["selfPlug"].S();
        if (selfPlug == null) e.foot = e.model.def.foot;
        var sz = e.model.def.info["size"]; if (sz is JObject so) e.size = new Vector3(so["x"].F(), so["y"].F(), so["z"].F());
        ApplyProps(e);
      }

      if (selfPlug != null) {
        // The object is itself a plug (microSD card, USB stick).
        if (e.model == null) { e.model = ModelLib.Spawn("plug_" + selfPlug, Lab.Root); e.group = e.model.root; }
        e.kind = "selfplug";
        AddPlug(e, "self", selfPlug, e.model, null);
      } else if (per?["cable"] is JObject cab) {
        e.kind = "cable";
        foreach (var end in new[] { "a", "b" }) AddPlug(e, end, cab["plug"].S(), ModelLib.Spawn("plug_" + cab["plug"].S(), Lab.Root), null);
      } else if (e.model != null) {
        if (e.model.def.info["ports"] is JArray pa) foreach (JObject p in pa) e.ports.Add(new Port { id = p["id"].S(), type = p["type"].S(), label = p["label"].S(p["id"].S()), desc = p["desc"].S(), pos = p["pos"].V3(), dir = p["dir"].V3(new Vector3(0, 0, 1)), up = p["up"].V3(Vector3.up) });
        if (e.model.def.info["cables"] is JArray ca) foreach (JObject c in ca) AddPlug(e, c["id"].S(), c["plugType"].S(), ModelLib.Spawn("plug_" + c["plugType"].S(), Lab.Root), c);
        // A wall-wart adapter: its body is the mains plug.
        if (e.model.def.info["acPlug"] is JObject ac) {
          e.bodyPlug = new Plug { key = id + ":ac", owner = e, cable = "ac", type = "ac", body = true, pos = ac["pos"].V3(), dir = ac["dir"].V3().normalized };
          plugs[e.bodyPlug.key] = e.bodyPlug;
        }
      } else {
        // No model for this type: a grey box stands in.
        var go = GameObject.CreatePrimitive(PrimitiveType.Cube); UnityEngine.Object.Destroy(go.GetComponent<Collider>());
        var holder = new GameObject(type).transform; holder.SetParent(Lab.Root, false);
        go.transform.SetParent(holder, false); go.transform.localScale = new Vector3(0.08f, 0.02f, 0.06f); go.transform.localPosition = new Vector3(0, 0.01f, 0);
        go.GetComponent<MeshRenderer>().sharedMaterial = ModelLib.Lit();
        e.group = holder;
      }
      if (e.group) {
        PlaceObject(e.group, o);
        var s = e.model != null ? e.model.def.Size : new Vector3(0.08f, 0.02f, 0.06f);
        e.radius = Mathf.Sqrt(s.x * s.x + s.z * s.z) / 2;
      }
      entities[id] = e;
    }

    /// Settings that change how a model looks: block colour and size, the text on a name plate.
    void ApplyProps(Entity e) {
      var props = e.Props;
      if (e.type == "block") {
        var colors = new Dictionary<string, int> { { "red", 0xd9423a }, { "blue", 0x2f6fd0 }, { "green", 0x3a9a4c }, { "yellow", 0xe8b522 } };
        int c = colors.TryGetValue(props["color"].S("red"), out var v) ? v : 0xd9423a;
        foreach (var r in e.group.GetComponentsInChildren<MeshRenderer>()) r.material.SetColor("_BaseColor", Lab.Hex(c));
        float s = props["size"].F(0.03f) / 0.03f;
        if (Mathf.Abs(s - 1) > 1e-3f) e.group.localScale = Vector3.one * s;
        e.size = Vector3.one * props["size"].F(0.03f);
      }
      if (e.type == "placard") Placard.Paint(e);
      if (e.type == "paper") Paper.Paint(e);
      if (e.type == "custom") Custom.Paint(e);
    }

    void AddPlug(Entity e, string cable, string type, ModelInstance model, JObject spec) {
      string key = e.id + ":" + cable;
      var info = model.def.info;
      var p = new Plug { key = key, owner = e, cable = cable, type = type, model = model, mesh = model.root, spec = spec, lift = -model.def.boxMin.y, radius = info["cableRadius"].F(0.002f) };
      if (info["cableExit"] is JArray ex) { p.hasExit = true; p.exit = ex.V3(); }
      if (info["flat"] is JObject fl) p.flatWidth = fl["width"].F();
      e.plugs.Add(p);
      plugs[key] = p;
    }

    void Dispose(Entity e) {
      if (hl != null && e.plugs.Contains(hl)) Highlight(null);
      sel.Remove(e);
      foreach (var p in e.plugs) {
        if (p.mesh && p.mesh != e.group) UnityEngine.Object.Destroy(p.mesh.gameObject);
        if (p.cableGo) { UnityEngine.Object.Destroy(p.cableGo); UnityEngine.Object.Destroy(p.cableMesh); }
        plugs.Remove(p.key);
      }
      if (e.bodyPlug != null) plugs.Remove(e.bodyPlug.key);
      if (e.group) UnityEngine.Object.Destroy(e.group.gameObject);
      entities.Remove(e.id);
      if (hoverEnt == e) hoverEnt = null;
    }

    /// Brightness of an object's indicator light (its model's `led`): the emissive colour the model was built with, times `intensity`.
    public void SetLed(Entity e, float intensity, int colorHex = -1) {
      var t = e.model?.Ref("led"); if (!t) return;
      var r = t.GetComponent<MeshRenderer>(); if (!r) return;
      if (!e.ledMat) e.ledMat = r.material;
      Color c;
      if (colorHex >= 0) c = Lab.Hex(colorHex);
      else {
        int node = Array.IndexOf(e.model.nodes, t); var md = (JObject)e.model.def.matDefs[e.model.def.nodes[node].mats[0]];
        var v = md["emissive"].V3(Vector3.zero); c = ModelLib.Enc(new Color(v.x, v.y, v.z));
      }
      ModelLib.SetEmission(e.ledMat, c, intensity);
    }

    public void SetStatus(string id, JObject st) {
      status[id] = st;
      if (entities.TryGetValue(id, out var e) && e.board != null) SetLed(e, st["state"].S("off") != "off" ? 2.5f : 0);
      if (selected != null && selected.id == id) api.OnSelect(selected);
    }
    /// A power strip whose switch is off (`on` is only stored once it has been switched).
    public static bool IsOff(JObject o) { var on = o["props"]?["on"]; return on != null && on.Type == JTokenType.Boolean && !(bool)on; }
    public string StateOf(string id) => status.TryGetValue(id, out var s) ? s["state"].S("off") : "off";

    // ---------------------------------------------------------------- layout
    /// Lab-space pose of a port. For the shared 40-pin header, `key` (a plug) picks that plug's own place along it.
    public Pose PortPose(Entity e, Port port, string key = null) {
      var m = Lab.Mat(e.group);
      var pose = new Pose { pos = m.MultiplyPoint3x4(port.pos), dir = m.MultiplyVector(port.dir).normalized, up = m.MultiplyVector(port.up).normalized };
      if (key != null && port.type == "gpio40") {
        // Each lead sits at its own header pin (20 columns on a 2.54 mm pitch); leads without a pin spread out.
        var pr = plugs.TryGetValue(key, out var pl) ? pl.owner.Props : new JObject();
        int pin = pr["pin"].Has() ? pr["pin"].I() : pr["pins"]?["trig"] != null ? pr["pins"]["trig"].I() : pr["line"].Has() ? PinOfLine[Mathf.Clamp(pr["line"].I(), 0, 7)] : 0;
        float off;
        if (pin > 0) off = (((pin - 1) >> 1) - 9.5f) * 0.00254f;
        else {
          var all = conns.Where(kv => kv.Value.obj == e.id && kv.Value.port == port.id).Select(kv => kv.Key).ToList();
          if (!all.Contains(key)) all.Add(key);
          all.Sort(string.CompareOrdinal);
          off = (all.IndexOf(key) - 3.5f) * 0.00508f;
        }
        pose.pos += Vector3.Cross(pose.up, pose.dir).normalized * off;
      }
      return pose;
    }

    public string Occupant(string objId, string portId) {
      foreach (var kv in conns) if (kv.Value.obj == objId && kv.Value.port == portId) return kv.Key;
      return null;
    }

    /// Port a plug is currently in.
    public bool HostOf(string key, out Entity host, out Port port) {
      host = null; port = null;
      if (key == null || !conns.TryGetValue(key, out var c) || !entities.TryGetValue(c.obj, out host)) return false;
      port = host.ports.Find(x => x.id == c.port);
      return port != null;
    }
    public Entity HostEntity(string key) => HostOf(key, out var h, out _) ? h : null;
    public bool Seated(Entity e) => e.bodyPlug != null && HostOf(e.bodyPlug.key, out _, out _);

    public void SetTidy(bool on) {
      tidy = on; grid.SetActive(on);
      foreach (var p in plugs.Values) p.cableKey = null;
      dirty = true;
    }

    /// Turn boards, hubs, switches and routers (in quarter turns) so their connectors face what they are
    /// wired to: fewer cables then have to double back or cross. Nothing is moved here.
    public List<(Entity e, float rotY, float from)> PlanOrient() {
      var o = new List<(Entity, float, float)>();
      foreach (var e in All) {
        string role = e.Role;
        if (!e.group || !(e.board != null || role == "usb-hub" || role == "usb-display" || role == "switch" || role == "router")) continue;
        // Every connector in use: its outward direction (local) and where its cable goes.
        var links = new List<(Vector3 dir, Vector3 pos, Vector3 peer)>();
        foreach (var kv in conns) {
          if (kv.Value.obj != e.id) continue;
          var port = e.ports.Find(x => x.id == kv.Value.port);
          if (port == null || !plugs.TryGetValue(kv.Key, out var plug) || Mathf.Sqrt(port.dir.x * port.dir.x + port.dir.z * port.dir.z) < 0.5f) continue;
          var ow = plug.owner;
          if (ow.kind == "cable") links.Add((port.dir, port.pos, ow.plugs.Find(x => x != plug).mesh.localPosition));
          else if (ow.kind != "selfplug" && ow.group) links.Add((port.dir, port.pos, ow.group.localPosition));
        }
        foreach (var pl in e.plugs) {
          if (pl.spec == null || !HostOf(pl.key, out var h, out var hp)) continue;
          var org = pl.SpecOrigin;
          links.Add((pl.spec["dir"] is JArray ? pl.spec["dir"].V3() : new Vector3(org.x, 0, org.z), org, PortPose(h, hp, pl.key).pos));
        }
        if (links.Count == 0) continue;
        float cur = e.RotY; var at = e.group.localPosition;
        float Cost(float yaw) {
          float c = Mathf.Cos(yaw), s = Mathf.Sin(yaw), sum = 0;
          foreach (var l in links) {
            float dx = l.dir.x * c + l.dir.z * s, dz = -l.dir.x * s + l.dir.z * c, n = Mathf.Sqrt(dx * dx + dz * dz); if (n == 0) n = 1;
            float px = at.x + l.pos.x * c + l.pos.z * s, pz = at.z - l.pos.x * s + l.pos.z * c;
            float tx = l.peer.x - px, tz = l.peer.z - pz, tn = Mathf.Sqrt(tx * tx + tz * tz); if (tn == 0) tn = 1;
            sum += 1 - (dx * tx + dz * tz) / (n * tn);        // 0 facing its peer, 2 facing away
          }
          return sum;
        }
        float best = cur, bestCost = Cost(cur) - 0.25f;         // only turn when it clearly helps
        float baseYaw = Mathf.Round(cur / (Mathf.PI / 2)) * (Mathf.PI / 2);
        for (int q = 0; q < 4; q++) { float yaw = (baseYaw + q * Mathf.PI / 2) % (Mathf.PI * 2), c = Cost(yaw); if (c < bestCost - 1e-6f) { bestCost = c; best = yaw; } }
        if (Mathf.Abs(best - cur) > 0.01f) o.Add((e, best, cur));
      }
      return o;
    }

    public void SetWifi(JArray list) { wifi = list ?? new JArray(); dirty = true; }

    /// Where an unplugged plug lies on the desk: x, z, yaw.
    public Vector3 RestOf(Plug p) {
      var o = p.owner; var pos = o.Pos;
      if (p.cable == "self") return new Vector3(pos.x, pos.z, o.RotY);
      if (o.Props["rest"]?[p.cable] is JArray saved && saved.Count >= 3) {
        var r = new Vector3(saved[0].F(), saved[1].F(), saved[2].F());
        return o.kind == "cable" ? Reach(p, r) : r;
      }
      if (o.kind == "cable") return Reach(p, new Vector3(pos.x + (p.cable == "a" ? -0.1f : 0.1f), pos.z, p.cable == "a" ? Mathf.PI / 2 : -Mathf.PI / 2));
      CableOrigin(p, out var origin, out var dir);
      int i = o.plugs.IndexOf(p);
      var flat = new Vector3(dir.x, 0, dir.z);
      if (flat.sqrMagnitude < 0.01f) flat = new Vector3(0, 0, 1);
      flat.Normalize();
      var side = new Vector3(-flat.z, 0, flat.x);
      var at = origin + flat * 0.13f + side * ((i - (o.plugs.Count - 1) / 2f) * 0.04f);
      var c = Lab.ClampToDesk(at.x, at.z);
      return new Vector3(c.x, c.y, Mathf.Atan2(-flat.x, -flat.z));
    }

    /// A loose cable end cannot lie further from the other end than the cable is long.
    Vector3 Reach(Plug p, Vector3 rest) {
      var q = p.owner.plugs.Find(x => x != p); var o = p.owner;
      float ax, az;
      if (HostOf(q.key, out var h, out var port)) { var at = PortPose(h, port, q.key).pos; ax = at.x; az = at.z; }
      else if (p.cable == "b") {
        if (o.Props["rest"]?["a"] is JArray ra && ra.Count >= 2) { ax = ra[0].F(); az = ra[1].F(); } else { ax = o.Pos.x - 0.1f; az = o.Pos.z; }
      } else return rest;
      float max = o.per["cable"]["length"].F(1) * 0.9f, dx = rest.x - ax, dz = rest.y - az, d = Mathf.Sqrt(dx * dx + dz * dz);
      if (d <= max) return rest;
      var c = Lab.ClampToDesk(ax + dx / d * max, az + dz / d * max, 0.01f);
      return new Vector3(c.x, c.y, rest.z);
    }

    /// Where a captive cable leaves its device, and the outward direction.
    public void CableOrigin(Plug p, out Vector3 pos, out Vector3 dir) {
      var m = Lab.Mat(p.owner.group);
      var local = p.SpecOrigin;
      pos = m.MultiplyPoint3x4(local);
      var o = p.spec["dir"] is JArray ? p.spec["dir"].V3() : new Vector3(local.x, 0, local.z);
      if (o.sqrMagnitude < 1e-8f) o = new Vector3(0, 0, -1);
      dir = m.MultiplyVector(o.normalized).normalized;
    }

    /// Pose of an adapter body seated in a mains socket.
    void SeatBody(Entity e, Pose pose) {
      var b = e.bodyPlug;
      var zL = -b.dir;
      var yL = Mathf.Abs(zL.y) > 0.9f ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
      var xL = Vector3.Cross(yL, zL).normalized; yL = Vector3.Cross(zL, xL);
      var zW = pose.dir.normalized;
      var xW = Vector3.Cross(pose.up, zW).normalized;
      var yW = Vector3.Cross(zW, xW);
      // R = basis(world) * basis(local)^T
      var R = Lab.Basis(xW, yW, zW) * Quaternion.Inverse(Lab.Basis(xL, yL, zL));
      e.group.localRotation = R;
      e.group.localPosition = pose.pos - R * b.pos;
    }

    /// Orient a plug (insertion along -Z, up +Y) so it sits in a port.
    static void PoseAt(Transform mesh, Vector3 pos, Vector3 dir, Vector3 up) {
      var z = dir.normalized; var x = Vector3.Cross(up, z).normalized; var y = Vector3.Cross(z, x);
      mesh.localRotation = Lab.Basis(x, y, z); mesh.localPosition = pos;
    }

    /// Put a plug (or an adapter's body) where it is when it is in nothing.
    public void LoosePose(Plug p) {
      if (p.body) { var e = p.owner; e.group.localPosition = new Vector3(e.Pos.x, 0, e.Pos.z); e.group.localRotation = Lab.RotY(e.RotY); return; }
      var r = RestOf(p);
      p.mesh.localPosition = new Vector3(r.x, p.lift, r.y);
      p.mesh.localRotation = Lab.RotY(r.z);
    }

    void PlacePlug(Plug p) {
      if (p.body) {
        var e = p.owner;
        if (drag?.entity == e) return;
        if (HostOf(p.key, out var h, out var port)) SeatBody(e, PortPose(h, port)); else LoosePose(p);
        Asm.Tween(p);
        return;
      }
      if (drag?.plug == p) return;            // being carried: the drag handler places it
      if (HostOf(p.key, out var host, out var hp)) { var pose = PortPose(host, hp, p.key); PoseAt(p.mesh, pose.pos, pose.dir, pose.up); } else LoosePose(p);
      Asm.Tween(p);
    }

    public void Layout() {
      if (!dirty && drag == null) return;
      dirty = false; layoutAt = Lab.Now;
      var sw = System.Diagnostics.Stopwatch.StartNew();
      try { LayoutNow(); } finally { layoutMs += sw.Elapsed.TotalMilliseconds; layoutN++; }
    }
    void LayoutNow() {
      ShadowSoon();
      // Bodies first: a seated adapter moves the origin of its own cable.
      foreach (var id in order) if (entities.TryGetValue(id, out var e) && e.bodyPlug != null) PlacePlug(e.bodyPlug);
      var sw = System.Diagnostics.Stopwatch.StartNew(); int ph = 0;
      void Lap() { phase[ph++] += sw.Elapsed.TotalMilliseconds; sw.Restart(); }
      foreach (var id in order) if (entities.TryGetValue(id, out var e)) foreach (var p in e.plugs) PlacePlug(p);
      Lap();
      var obs = Obstacles();
      Lap();
      var runs = new List<Run>();
      foreach (var id in order) if (entities.TryGetValue(id, out var e)) foreach (var p in e.plugs) { var run = CableEnds(p, obs); if (run != null) runs.Add(run); }
      Lap();
      if (tidy) PlanTidy(runs);
      foreach (var run in runs) DrawCable(run);
      Lap();
      DrawWifi();
      Lap();
    }

    // ------------------------------------------------------------- selection
    /// Select one object, or with `add` put it in / take it out of the current selection.
    public void Select(Entity entity, bool add = false) {
      if (entity == null) Disarm();
      if (!add) sel.Clear();
      if (entity != null) {
        if (add && sel.Contains(entity)) { sel.Remove(entity); entity = sel.LastOrDefault(); }
        else sel.Add(entity);
      }
      selected = entity;
      api.OnSelect(entity);
    }

    /// Turn the selected object by `deg` degrees.
    public void RotateSelected(float deg = 90) {
      var e = selected;
      if (e == null || !e.group || e.kind == "selfplug" || e.kind == "cable" || HostOf(e.id + ":ac", out _, out _)) return;
      SetRot(e, e.RotY + deg * Mathf.PI / 180);
      api.Post("move", MoveArgs(e));
    }
    public static JObject MoveArgs(Entity e) => Lab.Obj("id", e.id, "pos", e.obj["pos"], "rotY", e.RotY);

    // ---------------------------------------------------------------- camera
    public void View(string name) {
      var t = new Vector3(0, 0.04f, 0);
      if (name == "top") rig.FlyTo(new Vector3(0, 1.9f, 0.02f), t);
      else if (name == "front") rig.FlyTo(new Vector3(0, 0.25f, 1.6f), t);
      else rig.FlyTo(new Vector3(0, 0.85f, 1.05f), t);
    }

    /// Lab-space box around an object as it stands now.
    public Bounds BoxOf(Transform t) {
      var b = new Bounds(); bool any = false;
      foreach (var r in t.GetComponentsInChildren<MeshRenderer>()) {
        var wb = r.bounds; var c = Lab.W(wb.center);
        var lb = new Bounds(c, wb.size);
        if (!any) { b = lb; any = true; } else b.Encapsulate(lb);
      }
      if (!any) b = new Bounds(Lab.Pos(t), Vector3.one * 0.05f);
      return b;
    }

    /// Frame one object, keeping the current viewing direction.
    public void Focus(Entity e) {
      if (e == null || !e.group) return;
      var box = BoxOf(e.group); var c = box.center; var s = box.size;
      float d = Mathf.Max(s.x, Mathf.Max(s.y, s.z)) * 1.9f + 0.08f;
      var dir = (rig.position - rig.target).normalized;
      rig.FlyTo(c + dir * d, c);
    }

    /// Put the camera square in front of a screen so it fills the view.
    public void FaceScreen(Entity e) {
      var screen = e.model?.Ref("screen");
      if (!screen) { Focus(e); return; }
      var m = Lab.Mat(screen);
      var c = m.MultiplyPoint3x4(Vector3.zero);
      var n = m.MultiplyVector(new Vector3(0, 0, 1)).normalized;
      var s = BoxOf(screen).size;
      float h = Mathf.Max(s.y, Mathf.Sqrt(s.x * s.x + s.z * s.z) / Cam.aspect);
      float d = (h / 2) / Mathf.Tan(Cam.fieldOfView * Mathf.PI / 360) * 1.12f;
      rig.FlyTo(c + n * d, c);
    }
  }
}
