// The viewer's camera (three.js OrbitControls as bench.js sets it up, plus the eased wheel zoom,
// fly-to moves and WASD travel). Position and target are lab space; the Unity camera is placed
// from them every frame.
using UnityEngine;

namespace BoardLab {
  public sealed class Rig {
    public readonly Camera cam;
    public Vector3 position = new Vector3(0, 0.85f, 1.05f), target = new Vector3(0, 0.04f, 0);
    public bool enabled = true;
    public float minDistance = 0.03f, maxDistance = 4.2f, maxPolar = Mathf.PI / 2 - 0.01f, damping = 0.14f;
    float dTheta, dPhi; Vector3 panOffset;
    int mode;                         // 0 none, 1 rotate, 2 pan
    Vector2 last;
    // fly
    bool flying; Vector3 p0, t0, p1, t1; double flyStart, flyMs;
    // zoom
    bool zooming; Vector3 zoomPivot; float zoomPending;
    public Vector3 velocity;          // WASD travel (m/s)

    public Rig(Camera cam) { this.cam = cam; Place(); }

    public void FlyTo(Vector3 pos, Vector3 tgt, double ms = 550) {
      if (ms <= 0) { position = pos; target = tgt; flying = false; return; }
      p0 = position; t0 = target; p1 = pos; t1 = tgt; flyStart = Lab.Now; flyMs = ms; flying = true;
    }
    public void StopFly() { flying = false; }
    public bool Dragging => mode != 0;

    /// button: 0 left, 1 middle, 2 right.
    public void Down(Vector2 at, int button, bool shift) {
      if (!enabled) return;
      mode = button == 0 && !shift ? 1 : 2; last = at;
    }
    public void Move(Vector2 at) {
      if (mode == 0) return;
      if (!enabled) { last = at; return; }
      var d = at - last; last = at;
      float h = Screen.height;
      if (mode == 1) { dTheta -= 2 * Mathf.PI * d.x / h; dPhi -= 2 * Mathf.PI * d.y / h; }
      else {
        // Pan in the screen plane, at the speed of the point being looked at.
        var off = position - target; float dist = off.magnitude * Mathf.Tan(cam.fieldOfView / 2 * Mathf.PI / 180);
        var fwd = (target - position).normalized; var right = Vector3.Cross(fwd, Vector3.up).normalized; var up = Vector3.Cross(right, fwd);
        panOffset += right * (-2 * d.x * dist / h) + up * (2 * d.y * dist / h);
      }
    }
    public void Up() { mode = 0; }

    public void Wheel(float deltaY, Vector3 pivot) {
      flying = false;
      if (Vector3.Distance(pivot, target) > 3) pivot = target;
      float amount = Mathf.Clamp(deltaY, -240, 240) * 0.0016f;
      zoomPivot = pivot; zoomPending = (zooming ? zoomPending : 0) + amount; zooming = true;
    }

    public void Update() {
      // fly
      if (flying) {
        float k = Mathf.Clamp01((float)((Lab.Now - flyStart) / flyMs)), e = k * k * (3 - 2 * k);
        position = Vector3.Lerp(p0, p1, e); target = Vector3.Lerp(t0, t1, e);
        if (k >= 1) flying = false;
      }
      // zoom, eased over a few frames and centred on the point under the pointer
      if (zooming) {
        if (Mathf.Abs(zoomPending) < 0.0005f) zooming = false;
        else {
          float step = zoomPending * 0.22f; zoomPending -= step;
          float f = Mathf.Exp(step), dist = Vector3.Distance(position, target) * f;
          if (dist < minDistance || dist > maxDistance) zooming = false;
          else {
            position = (position - zoomPivot) * f + zoomPivot; target = (target - zoomPivot) * f + zoomPivot;
            if (position.y < 0.02f) position.y = 0.02f;
            target.y = Mathf.Max(0, target.y);
          }
        }
      }
      // orbit (with damping)
      var off = position - target;
      float radius = off.magnitude;
      float theta = Mathf.Atan2(off.x, off.z), phi = Mathf.Acos(Mathf.Clamp(off.y / Mathf.Max(radius, 1e-9f), -1, 1));
      theta += dTheta * damping; phi += dPhi * damping;
      phi = Mathf.Clamp(phi, 1e-4f, maxPolar);
      radius = Mathf.Clamp(radius, minDistance, maxDistance);
      target += panOffset * damping;
      float s = Mathf.Sin(phi) * radius;
      position = target + new Vector3(s * Mathf.Sin(theta), Mathf.Cos(phi) * radius, s * Mathf.Cos(theta));
      dTheta *= 1 - damping; dPhi *= 1 - damping; panOffset *= 1 - damping;
      if (Mathf.Abs(dTheta) < 1e-6f) dTheta = 0; if (Mathf.Abs(dPhi) < 1e-6f) dPhi = 0;
      Place();
    }

    void Place() {
      // Depth precision follows the viewing distance (see bench.js _frame).
      float near = Lab.Clamp(Vector3.Distance(position, target) * 0.03f, 0.005f, 0.06f);
      if (Mathf.Abs(near - cam.nearClipPlane) > cam.nearClipPlane * 0.1f) cam.nearClipPlane = near;
      var wp = Lab.W(position); var wt = Lab.W(target);
      cam.transform.position = wp;
      var f = wt - wp;
      if (f.sqrMagnitude > 1e-12f) cam.transform.rotation = Quaternion.LookRotation(f.normalized, Mathf.Abs(Vector3.Dot(f.normalized, Vector3.up)) > 0.9999f ? Vector3.forward : Vector3.up);
    }

    /// Ray through a point of the window (x from the left, y from the top), in lab space.
    public void Ray(Vector2 at, out Vector3 origin, out Vector3 dir) {
      var r = cam.ScreenPointToRay(new Vector3(at.x, Screen.height - at.y, 0));
      origin = Lab.W(r.origin); dir = Lab.W(r.direction);
    }
    /// Where a lab-space point is in the window (x from the left, y from the top); `front` is false behind the camera.
    public Vector2 Project(Vector3 p, out bool front) {
      var s = cam.WorldToScreenPoint(Lab.W(p));
      front = s.z > 0 && s.z < cam.farClipPlane;
      return new Vector2(s.x, Screen.height - s.y);
    }
    public Vector3 Forward => Lab.W(cam.transform.forward);
  }
}
