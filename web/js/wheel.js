// Laptop touchpad or mouse wheel? Both arrive as `wheel` events, but they mean different things.
// Measured in Chrome on a Mac (2026-12-27): a pinch is a run of ctrlKey events with fractional deltaY
// (55-115 in all per pinch); a two-finger swipe is a run of integer deltas 1-190 with deltaX mixed in,
// followed by seconds of momentum (one quick swipe: 48 events, 255 px). A mouse wheel gives deltaY only.
// So a touchpad swipe should slide the view and a pinch zoom it, and anything that used to act once per
// wheel event (turning a carried object, scrolling a board's screen) must count pixels instead.

const KEY = 'lab.input', MODES = ['auto', 'pad', 'mouse'];

export const input = {
  mode: MODES.includes(localStorage.getItem(KEY)) ? localStorage.getItem(KEY) : 'auto',
  seen: false,                     // auto: a touchpad gesture has turned up in this page
  last: 0,
  lone: 0,                         // wheel events in a row that each came alone (a touchpad sends them 8-16 ms apart)
  set(mode) { this.mode = MODES.includes(mode) ? mode : 'auto'; localStorage.setItem(KEY, this.mode); this.seen = false; },
  /** True when this wheel event comes from a touchpad (call it for every wheel event: auto mode learns from them). */
  pad(e) {
    const now = performance.now(), gap = now - this.last, quiet = gap > 400;
    this.last = now;
    this.lone = gap > 100 && e.deltaX === 0 && !e.ctrlKey && Number.isInteger(e.deltaY) ? this.lone + 1 : 0;
    if (this.mode !== 'auto') return this.mode === 'pad';
    // Shift+wheel on a mouse also gives deltaX, so it proves nothing.
    if (!e.shiftKey && (e.deltaX !== 0 || (e.ctrlKey && !Number.isInteger(e.deltaY)))) this.seen = true;
    // A lone big whole-number step after a pause, or two lone steps in a row, is a mouse wheel (a swipe starts with
    // 1-10 px and then keeps coming every few ms).
    else if ((quiet && this.lone && Math.abs(e.deltaY) >= 50) || this.lone >= 2) this.seen = false;
    if (e.deltaMode !== 0) this.seen = false;                 // lines or pages: a wheel
    return this.seen;
  },
};

/**
 * Turns wheel events into whole steps: one per event from a mouse wheel, one per `size` px from a touchpad.
 * `axis` 'y' reads deltaY; 'any' reads whichever of deltaX / deltaY is bigger.
 */
export function wheelStepper(size, axis = 'y') {
  let acc = 0, last = 0;
  return e => {
    const d = axis === 'any' && Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (!input.pad(e)) return Math.sign(d);
    const now = performance.now();
    if (now - last > 300) acc = 0;
    last = now;
    acc += d;
    const n = Math.trunc(acc / size);
    acc -= n * size;
    return n;
  };
}
