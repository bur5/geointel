// Zoom and pan of a map: wheel, pinch, drag, double click, buttons. Works on numbers only; the map
// decides what to draw. Screen point = world point × scale + shift.
export interface View { s: number; x: number; y: number }
export interface Stage { width: number; height: number; /** world size in its own units */ worldWidth: number; worldHeight: number }

const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** How far one can zoom in, relative to the world view. */
export const MAX_ZOOM = 14;
const ease = (t: number) => 1 - (1 - t) ** 3;

export class Navigator {
  view: View = { s: 1, x: 0, y: 0 };
  /** Scale at which the whole world fits. */
  home = 1;
  private stage: Stage = { width: 1, height: 1, worldWidth: 1, worldHeight: 1 };
  private frame = 0;
  private flight: { from: View; to: View; start: number; time: number } | undefined;
  private wheel: { s: number; last: number } | undefined;
  /** The place the wheel holds on to: a point of the screen and the point of the world under it. */
  private hold: { px: number; py: number; wx: number; wy: number; last: number } | undefined;
  private glide: { vx: number; vy: number; last: number } | undefined;
  private settle = 0;

  /** `draw` runs at most once per frame; `settled` when the movement is over. */
  constructor(private draw: () => void, private settled: () => void) {}

  get zoom() { return this.view.s / this.home; }
  get atHome() { return this.zoom < 1.01; }

  resize(stage: Stage, padding: number) {
    const first = this.stage.width === 1;
    const before = first ? undefined : { zoom: this.zoom, at: this.toWorld(this.stage.width / 2, this.stage.height / 2) };
    this.stage = stage;
    this.home = Math.min((stage.width - padding * 2) / stage.worldWidth, (stage.height - padding * 2) / stage.worldHeight);
    if (before && before.zoom > 1.01) this.set(this.centred(before.at, before.zoom)); else this.set(this.world());
  }
  world(): View { return this.centred([this.stage.worldWidth / 2, this.stage.worldHeight / 2], 1); }
  centred([wx, wy]: [number, number], zoom: number): View {
    const s = this.home * Math.max(1, Math.min(MAX_ZOOM, zoom));
    return { s, x: this.stage.width / 2 - wx * s, y: this.stage.height / 2 - wy * s };
  }
  toWorld(px: number, py: number): [number, number] { return [(px - this.view.x) / this.view.s, (py - this.view.y) / this.view.s]; }

  /** Keeps the world in sight: it fills the window, or sits in the middle when it is smaller. */
  private clamp(v: View): View {
    const s = Math.max(this.home, Math.min(this.home * MAX_ZOOM, v.s));
    const axis = (shift: number, size: number, world: number) => {
      const span = world * s, slack = Math.min(48, size * 0.08, Math.max(0, span - size) / 2); // grows from nothing, so nothing jumps
      return span <= size ? (size - span) / 2 : Math.max(size - span - slack, Math.min(slack, shift));
    };
    return { s, x: axis(v.x, this.stage.width, this.stage.worldWidth), y: axis(v.y, this.stage.height, this.stage.worldHeight) };
  }
  private set(v: View) { this.view = this.clamp(v); this.request(); }
  private request() {
    window.clearTimeout(this.settle);
    this.settle = window.setTimeout(() => this.settled(), 140);
    this.frame ||= requestAnimationFrame((now) => this.tick(now));
  }
  private tick(now: number) {
    this.frame = 0;
    if (this.flight) {
      const { from, to, start, time } = this.flight;
      const t = Math.min(1, Math.max(0, (now - start) / time));
      this.view = t >= 1 ? to : between(from, to, ease(t));
      if (t >= 1) this.flight = undefined; else this.request();
    } else if (this.wheel && this.hold) {
      const w = this.wheel;
      const share = 1 - Math.exp(-Math.min(64, Math.max(4, now - w.last)) / 55);
      w.last = now;
      const s = Math.abs(Math.log(w.s / this.view.s)) < 0.004 ? w.s : this.view.s * (w.s / this.view.s) ** share;
      this.view = this.held(s);
      if (s === w.s) this.wheel = undefined; else this.request();
    } else if (this.glide) {
      const g = this.glide, dt = Math.min(48, now - g.last);
      g.last = now;
      const before = this.view;
      this.view = this.clamp({ s: before.s, x: before.x + g.vx * dt, y: before.y + g.vy * dt });
      g.vx *= Math.exp(-dt / 120); g.vy *= Math.exp(-dt / 120);
      if (Math.hypot(g.vx, g.vy) < 0.02 || (before.x === this.view.x && before.y === this.view.y)) this.glide = undefined; else this.request();
    }
    this.draw();
  }
  stop() { this.flight = undefined; this.wheel = undefined; this.glide = undefined; this.hold = undefined; }

  /** Smooth move to a view; at once when the visitor asked for less motion. */
  fly(to: View, time = 320) {
    this.stop();
    const target = this.clamp(to);
    if (reduced()) { this.set(target); return; }
    this.flight = { from: this.view, to: target, start: performance.now(), time };
    this.request();
  }
  zoomBy(factor: number, px = this.stage.width / 2, py = this.stage.height / 2) {
    const base = this.flight?.to ?? this.view;
    this.fly(about(base, base.s * factor, px, py), 260);
  }
  panBy(dx: number, dy: number) { this.stop(); this.set({ s: this.view.s, x: this.view.x + dx, y: this.view.y + dy }); }
  wheelBy(delta: number, px: number, py: number) {
    this.flight = undefined; this.glide = undefined;
    const from = this.wheel?.s ?? this.view.s;
    const s = Math.max(this.home, Math.min(this.home * MAX_ZOOM, from * Math.exp(-delta)));
    // The place under the pointer stays under it for the whole turn, even if the edge of the world
    // pushed it aside for a moment.
    const now = performance.now(), h = this.hold;
    if (h && now - h.last < 700 && Math.hypot(px - h.px, py - h.py) < 3) h.last = now;
    else { const [wx, wy] = this.toWorld(px, py); this.hold = { px, py, wx, wy, last: now }; }
    if (reduced()) { this.set(this.held(s)); return; }
    this.wheel = { s, last: this.wheel?.last ?? now - 16 };
    this.request();
  }
  private held(s: number): View { const h = this.hold!; return this.clamp({ s, x: h.px - h.wx * s, y: h.py - h.wy * s }); }
  /** Two fingers: `ratio` against the view the gesture started from. */
  pinch(from: View, ratio: number, fx: number, fy: number, px: number, py: number) {
    const s = from.s * ratio;
    this.set({ s, x: px - ((fx - from.x) / from.s) * s, y: py - ((fy - from.y) / from.s) * s });
  }
  throwBy(vx: number, vy: number) {
    if (reduced() || Math.hypot(vx, vy) < 0.15) return;
    this.glide = { vx, vy, last: performance.now() };
    this.request();
  }
  /** Moves at once, without a flight. */
  jump(to: View) { this.stop(); this.set(to); }
}

const about = (v: View, s: number, px: number, py: number): View => ({ s, x: px - ((px - v.x) / v.s) * s, y: py - ((py - v.y) / v.s) * s });
/** Between two views: a straight pan, or a zoom about the one point that stays in place. */
function between(a: View, b: View, t: number): View {
  if (Math.abs(b.s / a.s - 1) < 1e-3) return { s: b.s, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  const s = a.s * (b.s / a.s) ** t;
  const px = (b.x * a.s - a.x * b.s) / (a.s - b.s), py = (b.y * a.s - a.y * b.s) / (a.s - b.s);
  return about(a, s, px, py);
}
