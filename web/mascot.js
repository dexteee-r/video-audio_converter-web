/* The mascot: a little screen-headed robot drawn as a cloud of particles.
 *
 * A 32x32 character grid describes what it looks like in each mood; every grid
 * cell owns a few particles that spring towards it. Expressions are just colour
 * changes, so the cloud morphs smoothly. Moods: idle, eat, thinking, working,
 * done, error. */
import { calm } from "./core.js";

export const GRID = 32;

const PALETTE = {
  outline: "#8a2312", shade: "#b53119", screen: "#180b04", face: "#fff2c2",
  accent: "#ffd75e", dim: "#6d3c18", bits: ["#ffd75e", "#ff8a2a", "#d9362b"],
};
const BODY_TOP = [255, 223, 114], BODY_BOTTOM = [230, 67, 28];
const BODY_ROWS = Array.from({ length: GRID }, (_, y) => {
  const k = Math.max(0, Math.min(1, (y - 6) / 24));
  return `rgb(${BODY_TOP.map((v, i) => Math.round(v + (BODY_BOTTOM[i] - v) * k)).join(",")})`;
});
// Cell values: 1 outline, 2 body, 3 shade, 4 screen, 5 lit face, 6 accent, 7 dim.
const COLORS = [null, PALETTE.outline, null, PALETTE.shade, PALETTE.screen, PALETTE.face, PALETTE.accent, PALETTE.dim];

const rnd = (a, b) => a + Math.random() * (b - a);

export function makeGrid(mood, t, progress = 0) {
  const g = new Uint8Array(GRID * GRID);
  const set = (x, y, v) => { if (x >= 0 && x < GRID && y >= 0 && y < GRID) g[y * GRID + x] = v; };
  const rect = (x, y, w, h, v) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) set(x + i, y + j, v); };
  const pts = (list, v = 5) => list.forEach(([x, y]) => set(x, y, v));

  // antenna, side knobs, head, screen
  rect(15, 1, 3, 2, Math.floor(t * 2) % 2 || mood !== "idle" ? 6 : 2); rect(16, 3, 1, 3, 3);
  rect(4, 12, 2, 6, 3); rect(27, 12, 2, 6, 3); rect(5, 13, 1, 4, 2); rect(27, 13, 1, 4, 2);
  rect(6, 6, 21, 18, 1); rect(7, 7, 19, 16, 2); rect(7, 20, 19, 3, 3);
  pts([[6, 6], [26, 6], [6, 23], [26, 23]], 0); pts([[7, 7], [25, 7], [7, 22], [25, 22]], 1);
  rect(9, 9, 15, 10, 4); pts([[9, 9], [23, 9], [9, 18], [23, 18]], 2);
  pts([[10, 21], [12, 21]], 1); set(22, 21, 6);
  // neck, body, feet, arms
  rect(14, 24, 5, 1, 3); rect(10, 25, 13, 5, 1); rect(11, 25, 11, 4, 2); rect(11, 28, 11, 1, 3); rect(15, 26, 3, 2, 6);
  rect(11, 30, 4, 2, 3); rect(18, 30, 4, 2, 3);
  if (mood === "done") {
    [[9, 26], [8, 25], [7, 25], [6, 24], [5, 23], [4, 22], [4, 21], [3, 20], [3, 19]]
      .forEach(([x, y]) => { set(x, y, 3); set(32 - x, y, 3); });
  } else { rect(8, 26, 2, 3, 3); rect(23, 26, 2, 3, 3); }

  // face
  if (mood === "thinking") {
    const dx = Math.round(Math.sin(t * 5));
    rect(12 + dx, 11, 2, 3, 5); rect(19 + dx, 11, 2, 3, 5);
    const row = 10 + (Math.floor(t * 14) % 8);
    for (let x = 10; x < 23; x++) if (g[row * GRID + x] === 4) set(x, row, 7);
    rect(14, 16, 5, 1, 5);
  } else if (mood === "working") {
    rect(11, 12, 3, 1, 5); rect(19, 12, 3, 1, 5);
    rect(11, 15, 11, 2, 7); rect(11, 15, Math.max(1, Math.round(progress * 11)), 2, 5);
  } else if (mood === "eat") {
    const open = Math.floor(t * 5) % 2;
    rect(12, 11, 2, 2, 5); rect(19, 11, 2, 2, 5);
    rect(13, 14 + open, 7, 4 - open, 5); rect(14, 15 + open, 5, 2 - open, 4);
  } else if (mood === "done") {
    pts([[11, 13], [12, 12], [13, 13], [19, 13], [20, 12], [21, 13], [13, 15], [14, 16], [15, 16], [16, 16], [17, 16], [18, 16], [19, 15]]);
    pts([[11, 15], [21, 15]], 6);
  } else if (mood === "error") {
    pts([[11, 11], [13, 11], [12, 12], [11, 13], [13, 13], [19, 11], [21, 11], [20, 12], [19, 13], [21, 13],
      [12, 16], [13, 15], [14, 16], [15, 15], [16, 16], [17, 15], [18, 16], [19, 15], [20, 16]]);
  } else {
    if (t % 4 > 3.8) { rect(12, 13, 2, 1, 5); rect(19, 13, 2, 1, 5); }
    else { rect(12, 12, 2, 3, 5); rect(19, 12, 2, 3, 5); }
    rect(15, 16, 3, 1, 5);
  }
  return g;
}

export class Mascot {
  /** @param density particles per grid cell */
  constructor(canvas, { density = 7, interactive = true } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.mood = "idle";
    this.progress = 0;
    this.size = 0;
    this.visible = true;
    this.bits = [];
    this.lastBit = 0;
    this.mouse = { x: -999, y: -999 };
    this.particles = this.#build(density);

    new IntersectionObserver(([entry]) => { this.visible = entry.isIntersecting; }).observe(canvas);
    new ResizeObserver(() => this.resize()).observe(canvas);
    if (interactive) {
      canvas.addEventListener("pointermove", (e) => {
        const r = canvas.getBoundingClientRect();
        this.mouse.x = e.clientX - r.left;
        this.mouse.y = e.clientY - r.top;
      });
      canvas.addEventListener("pointerleave", () => { this.mouse.x = this.mouse.y = -999; });
      canvas.addEventListener("click", () => { this.#kick(16); this.#spawn(60, true); });
    }
  }

  #build(density) {
    const used = new Uint8Array(GRID * GRID);
    for (const mood of ["idle", "eat", "thinking", "working", "done", "error"]) {
      for (const t of [0, 0.6, 3.9]) makeGrid(mood, t, 1).forEach((v, i) => { if (v) used[i] = 1; });
    }
    const list = [];
    used.forEach((u, cell) => {
      if (!u) return;
      for (let k = 0; k < density; k++) {
        list.push({ cell, jx: Math.random(), jy: Math.random(), x: rnd(0, 360), y: rnd(0, 360),
          vx: 0, vy: 0, a: 0, phase: rnd(0, 6.3), color: PALETTE.outline });
      }
    });
    return list;
  }

  resize() {
    const size = this.canvas.clientWidth;
    if (!size) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.size = size;
    this.canvas.width = this.canvas.height = Math.round(size * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  setMood(mood) {
    if (mood === this.mood) return;
    this.mood = mood;
    if (calm) return;
    this.#kick(mood === "done" ? 13 : 5);
    if (mood === "done") this.#spawn(90, true);
  }

  #kick(power) {
    for (const p of this.particles) { p.vx += rnd(-power, power); p.vy += rnd(-power, power); }
  }

  #spawn(count, burst) {
    const s = this.size;
    for (let i = 0; i < count; i++) {
      this.bits.push({ x: s / 2 + rnd(-30, 30), y: burst ? s * 0.42 : s * 0.12,
        vx: rnd(-1, 1) * (burst ? 8 : 1.2), vy: burst ? rnd(-9, 2) : rnd(-3.4, -1.2),
        life: 1, r: rnd(1.4, 3.6), color: PALETTE.bits[(Math.random() * 3) | 0] });
    }
  }

  /** Draw one frame. `steps` = elapsed 60 Hz physics steps. */
  frame(t, steps = 1) {
    if (!this.visible || !this.size) return;
    const { ctx, size, mouse, mood } = this;
    const grid = makeGrid(mood, t, this.progress);
    const s = size / 36, off = (size - s * GRID) / 2, dot = Math.max(1.5, s * 0.3), reach = size * 0.17;
    ctx.clearRect(0, 0, size, size);

    for (const p of this.particles) {
      const v = grid[p.cell], cx = p.cell % GRID, cy = (p.cell / GRID) | 0;
      let tx = off + (cx + p.jx * 0.82) * s;
      let ty = off + (cy + p.jy * 0.82) * s + (calm ? 0 : Math.sin(t * 1.7 + cx * 0.35) * s * 0.22);
      if (!v) { tx += Math.cos(p.phase * 3 + t * 0.4) * s * 2.6; ty += Math.sin(p.phase * 5 + t * 0.3) * s * 2.6; }
      else if (!calm && cy < 9 && p.phase < 1.1) ty -= Math.max(0, Math.sin(t * 1.3 + p.phase * 7) - 0.86) * s * 24;

      if (calm) { p.x = tx; p.y = ty; p.vx = p.vy = 0; p.a = v ? (v === 4 ? 0.5 : 1) : 0; }
      else {
        for (let k = 0; k < steps; k++) {
          p.vx += (tx - p.x) * 0.075; p.vy += (ty - p.y) * 0.075;
          if (mood === "thinking") { p.vx -= (p.y - size / 2) * 0.0022; p.vy += (p.x - size / 2) * 0.0022; }
          if (mood === "working" && Math.random() < 0.004) p.vy -= rnd(7, 19);     // particles rain upwards
          if (mood === "error" && Math.random() < 0.03) p.vx += rnd(-6, 6);
          const dx = p.x - mouse.x, dy = p.y - mouse.y, d = Math.hypot(dx, dy);
          if (d < reach && d > 0.01) { const f = (1 - d / reach) * 4.2; p.vx += (dx / d) * f; p.vy += (dy / d) * f; }
          p.vx *= 0.74; p.vy *= 0.74; p.x += p.vx; p.y += p.vy;
          p.a += ((v ? (v === 4 ? 0.5 : 1) : 0.06) - p.a) * 0.12;
        }
      }
      if (v) p.color = v === 2 ? BODY_ROWS[cy] : COLORS[v];
      ctx.globalAlpha = Math.max(0, Math.min(1, p.a));
      ctx.fillStyle = p.color;
      const speed = Math.abs(p.vy);
      if (speed > 2.6) ctx.fillRect(p.x, p.y, 1.3, Math.min(34, speed * 3.2));      // vertical streaks
      else ctx.fillRect(p.x, p.y, dot, dot);
    }

    if (mood === "working" && !calm && t - this.lastBit > 0.08) { this.#spawn(2, false); this.lastBit = t; }
    this.bits = this.bits.filter((b) => b.life > 0);
    for (const b of this.bits) {
      b.x += b.vx * steps; b.y += b.vy * steps; b.vy += 0.09 * steps; b.life -= 0.014 * steps;
      ctx.globalAlpha = Math.max(0, b.life);
      ctx.fillStyle = b.color;
      ctx.fillRect(b.x, b.y, b.r, b.r);
    }
    ctx.globalAlpha = 1;
  }
}
