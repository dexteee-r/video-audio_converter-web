/* Motion design: LED dot field, source -> target "conversion flow", title
 * scramble and reveal-on-scroll. Canvas and CSSOM only (strict CSP friendly). */
import { calm } from "./core.js";

const rnd = (a, b) => a + Math.random() * (b - a);
const EMBERS = ["#ffd75e", "#ff8a2a", "#d9362b"];

function fitCanvas(canvas, width, height) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

/* ---------- background: a dot matrix with waves centred on the mascot ---------- */
export class DotField {
  constructor(canvas, anchor) {
    this.canvas = canvas;
    this.anchor = anchor;     // element the waves radiate from
    this.phase = 0;
    this.last = 0;
    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  resize() {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.ctx = fitCanvas(this.canvas, this.width, this.height);
    this.last = 0;
  }

  frame(t, busy) {
    const gap = 16;
    if (calm && this.last) return;                // draw once, no motion
    if (t - this.last < 1 / 30) return;           // 30 fps is plenty here
    this.phase += Math.min(0.1, t - this.last) * (busy ? 6 : 2);
    this.last = t;

    const r = this.anchor.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const { ctx } = this;
    ctx.clearRect(0, 0, this.width, this.height);
    for (let x = 8; x < this.width; x += gap) {
      for (let y = 8; y < this.height; y += gap) {
        const d = Math.hypot(x - cx, y - cy);
        const wave = Math.max(0, Math.sin(d * 0.028 - this.phase));
        ctx.globalAlpha = 0.05 + wave * wave * Math.exp(-d / 330) * 0.55;
        ctx.fillStyle = d < 230 ? EMBERS[0] : d < 430 ? EMBERS[1] : "#b9381f";
        ctx.fillRect(x, y, 2.3, 2.3);
      }
    }
    ctx.globalAlpha = 1;
  }
}

/* ---------- conversion flow ----------
 * The source label dissolves into sparks while the target label materialises
 * dot by dot; stacked LED bars underneath show the progress. */
export class Flow {
  constructor(canvas) {
    this.canvas = canvas;
    this.state = { src: "", dst: "", progress: 0, busy: false, done: false };
    this.sparks = [];
    this.cache = new Map();
    this.visible = false;
    this.width = 0;
    new IntersectionObserver(([entry]) => { this.visible = entry.isIntersecting; }).observe(canvas);
    new ResizeObserver(() => this.resize()).observe(canvas);
    document.fonts.ready.then(() => this.cache.clear());
  }

  resize() {
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    if (this.width) this.ctx = fitCanvas(this.canvas, this.width, this.height);
    this.cache.clear();
  }

  set(state) { Object.assign(this.state, state); }

  #textDots(text, w, h, font) {
    const key = `${text}|${w}|${font}`;
    if (!this.cache.has(key)) {
      const off = document.createElement("canvas");
      off.width = w; off.height = h;
      const c = off.getContext("2d");
      c.font = font; c.textAlign = "center"; c.textBaseline = "middle";
      c.fillText(text, w / 2, h / 2);
      const data = c.getImageData(0, 0, w, h).data, dots = [];
      for (let y = 0; y < h; y += 3) {
        for (let x = 0; x < w; x += 3) if (data[(y * w + x) * 4 + 3] > 110) dots.push([x, y]);
      }
      dots.sort(() => Math.random() - 0.5);
      this.cache.set(key, dots);
    }
    return this.cache.get(key);
  }

  frame(t) {
    if (!this.visible || this.width < 60) return;
    const { ctx, width, height } = this;
    const { src, dst, progress, busy, done } = this.state;
    ctx.clearRect(0, 0, width, height);

    const tile = Math.round(Math.min(106, width * 0.28)), th = height - 36;
    const font = `900 ${tile < 90 ? 24 : 32}px Doto, monospace`;
    ctx.strokeStyle = "#2c2925"; ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, tile, th); ctx.strokeRect(width - tile - 0.5, 0.5, tile, th);
    ctx.font = font; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = "#f5f1e8";
    ctx.globalAlpha = busy ? 1 - progress * 0.75 : src ? 1 : 0.3;
    ctx.fillText(src || "—", tile / 2, th / 2);

    // Sample a solid font: re-sampling Doto (already made of dots) garbles letters.
    const solid = `700 ${tile < 90 ? 22 : 30}px "JetBrains Mono", monospace`;
    const dots = dst ? this.#textDots(dst, tile, th, solid) : [];
    const shown = done ? dots.length : Math.floor(dots.length * (busy ? progress : 0));
    ctx.fillStyle = "#ffd75e";
    ctx.globalAlpha = 0.2;
    for (const [x, y] of dots) ctx.fillRect(width - tile + x, y, 2.6, 2.6);
    ctx.globalAlpha = 1;
    for (let i = 0; i < shown; i++) ctx.fillRect(width - tile + dots[i][0], dots[i][1], 3, 3);

    if (busy && !calm) {
      for (let i = 0; i < 4; i++) {
        this.sparks.push({ k: 0, v: rnd(0.008, 0.022), y: rnd(8, th - 8), bend: rnd(-22, 22), color: EMBERS[(Math.random() * 3) | 0] });
      }
    }
    this.sparks = this.sparks.filter((s) => s.k < 1);
    for (const s of this.sparks) {
      s.k += s.v;
      ctx.fillStyle = s.color;
      ctx.globalAlpha = Math.max(0, Math.min(1, Math.sin(s.k * Math.PI) * 0.8 + 0.2));
      ctx.fillRect(tile + (width - tile * 2) * s.k, s.y + Math.sin(s.k * Math.PI) * s.bend, 9, 2);
    }
    ctx.globalAlpha = 1;

    const top = th + 10, bars = height - top, columns = Math.floor(width / 8);
    const filled = done ? 1 : busy ? progress : 0;
    for (let i = 0; i < columns; i++) {
      const on = i / columns < filled;
      const wobble = busy && !calm ? t * 3 : 0;
      const h = bars * (0.45 + 0.55 * Math.abs(Math.sin(i * 0.23 + wobble) * Math.cos(i * 0.07)));
      [["#d9362b", 1], ["#ff8a2a", 0.62], ["#ffd75e", 0.28]].forEach(([color, k]) => {
        ctx.fillStyle = on ? color : "#262320";
        ctx.fillRect(i * 8, height - h * k, 5, h * k);
      });
    }
  }
}

/* ---------- text effects ---------- */
export function scramble(node, text) {
  const chars = "<>-_/[]{}=+*#01";
  clearInterval(node.scrambleTimer);
  if (calm) { node.textContent = text; return; }
  let frame = 0;
  node.scrambleTimer = setInterval(() => {
    frame++;
    node.textContent = [...text].map((c, i) => (i < frame / 2.4 ? c : chars[(Math.random() * chars.length) | 0])).join("");
    if (frame / 2.4 >= text.length) { clearInterval(node.scrambleTimer); node.textContent = text; }
  }, 34);
}

export function reveal(nodes) {
  nodes.forEach((node, i) => {
    const watcher = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setTimeout(() => node.classList.add("seen"), (i % 2) * 110);
      watcher.disconnect();
    }, { threshold: 0.15 });
    watcher.observe(node);
  });
}
