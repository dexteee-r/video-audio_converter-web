/* Page shell: tabs, language, server status, the mascot's mood, ambient motion,
 * formats section, drag & drop and the PWA bits. The two queues live in
 * download.js and convert.js. */
import { I18n } from "./i18n.js";
import { $, $$, api, calm, el, onChange, prefs, savePrefs, t } from "./core.js";
import { Mascot } from "./mascot.js";
import { DotField, reveal, scramble } from "./fx.js";
import * as download from "./download.js";
import * as convert from "./convert.js";

// Mood -> what the mascot says (literal strings so the i18n tests see them).
const SPEECH = {
  idle: "mascot.idle", eat: "mascot.eat", thinking: "mascot.thinking",
  working: "mascot.working", done: "mascot.done", error: "mascot.error",
};
const QUEUES = { download, convert };

const mascot = new Mascot($("#mascot"));
const companion = new Mascot($("#companionCanvas"), { density: 4, interactive: false });
const field = new DotField($("#bg"), $("#mascot"));

let health = null;
let tab = prefs.tab === "convert" ? "convert" : "download";
let dragging = false;
let busy = false;

/* ---------- mascot ---------- */
function updateMood() {
  const view = QUEUES[tab].status();
  const running = [download.status(), convert.status()].find((s) => s.busy);
  busy = !!running;

  let mood = "idle";
  if (dragging) mood = "eat";
  else if (running) mood = "working";
  else if (view.thinking) mood = "thinking";
  else if (view.failed) mood = "error";
  else if (view.done && !view.ready) mood = "done";   // a success outranks a refused file
  else if (view.invalid) mood = "error";

  for (const m of [mascot, companion]) {
    m.progress = running ? running.progress : 0;
    m.setMood(mood);
  }
  const speech = t(SPEECH[mood], running?.step);
  if ($("#speech").textContent !== speech) $("#speech").textContent = speech;
}

/* ---------- tabs ---------- */
function setTab(next, { remember = true } = {}) {
  tab = next;
  $$("[role=tab]").forEach((b) => {
    const on = b.dataset.tab === tab;
    b.setAttribute("aria-selected", on);
    b.tabIndex = on ? 0 : -1;
  });
  $("#pane-download").classList.toggle("hidden", tab !== "download");
  $("#pane-convert").classList.toggle("hidden", tab !== "convert");
  if (remember) { prefs.tab = tab; savePrefs(); }
  updateMood();
}

/* ---------- server status ---------- */
function renderStatus() {
  const box = $("#status"), text = $("#statusText");
  if (!health) {
    box.className = "server down";
    text.textContent = t("status.down");
  } else {
    box.className = `server ${health.ffmpeg ? "ok" : "warn"}`;
    text.textContent = t(health.ffmpeg ? "status.ok" : "status.noffmpeg", { v: health.yt_dlp });
  }
  box.title = text.textContent;
}

/* ---------- formats section ---------- */
function outputsByGroup() {
  const groups = { video: new Set(), audio: new Set(), image: new Set(), document: new Set() };
  const inputs = { video: [], audio: [], image: [], document: [] };
  for (const [ext, entry] of Object.entries(health.convert.formats)) {
    inputs[entry.category].push(ext.toUpperCase());
    for (const [group, formats] of Object.entries(entry.targets)) formats.forEach((f) => groups[group].add(f));
  }
  return { groups, inputs };
}

function renderFormats() {
  if (!health) return;
  const { groups, inputs } = outputsByGroup();
  const titles = { video: "formats.video", audio: "formats.audio", image: "formats.image", document: "formats.document" };
  const grid = $("#formatGrid");
  const seen = grid.childElementCount > 0;
  grid.replaceChildren(...Object.entries(groups).map(([group, formats], i) => {
    const card = el("article", `fcard${seen ? " seen" : ""}`);
    const head = el("div", "fhead");
    head.append(el("span", "num", `0${i + 1}`), el("h3", "", t(titles[group])));
    const list = el("ul");
    formats.forEach((f) => list.append(el("li", "", f.toUpperCase())));
    card.append(head, list, el("p", "from", t("formats.from", { list: inputs[group].join(", ") })));
    return card;
  }));
  if (!seen) reveal($$(".fcard"));
  $("#statFormats").textContent = new Set(Object.values(groups).flatMap((s) => [...s])).size;
}

function buildMarquee() {
  const strip = ["MOV", "MP4", "WAV", "MP3", "HEIC", "JPG", "DOCX", "PDF", "MKV", "FLAC", "WEBP", "AVIF", "OGG", "ODT"];
  const nodes = [...strip, ...strip].flatMap((format, i) => [format, el("em", "", i % 2 ? "×" : "»")]);
  $("#marquee").replaceChildren(...nodes);
}

/* ---------- language ---------- */
function writeTitle() {
  $$(".hero-title span").forEach((span) => scramble(span, t(span.dataset.i18nScramble)));
  $(".hero-title").setAttribute("aria-label", `${t("hero.title1")}. ${t("hero.title2")}.`);
}

function setLanguage(lang) {
  I18n.setLang(lang);
  writeTitle();
  renderStatus();
  renderFormats();
  download.relabel();
  convert.relabel();
  updateMood();
}

/* ---------- drag & drop (anywhere on the page) ---------- */
function setupDrop() {
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  const stop = () => {
    dragging = false;
    $("#drop").classList.remove("over");
    updateMood();
  };
  window.addEventListener("dragover", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (!dragging) {
      dragging = true;
      if (tab !== "convert") setTab("convert");
      $("#drop").classList.add("over");
      updateMood();
    }
  });
  window.addEventListener("dragleave", (e) => { if (!e.relatedTarget) stop(); });
  window.addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    const files = [...e.dataTransfer.files];
    stop();
    convert.addFiles(files);
    $("#machine").scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "nearest" });
  });
}

/* ---------- PWA: install button, service worker, share target ---------- */
function setupPwa() {
  const button = $("#installBtn");
  let prompt = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    prompt = e;
    button.classList.remove("hidden");
  });
  button.addEventListener("click", async () => {
    if (!prompt) return;
    prompt.prompt();
    await prompt.userChoice.catch(() => {});
    prompt = null;
    button.classList.add("hidden");
  });
  window.addEventListener("appinstalled", () => button.classList.add("hidden"));
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
}

/* "Share to ytconverter" from another app lands here as ?url=…&text=…&title=… */
function consumeSharedLinks() {
  const query = new URLSearchParams(location.search);
  const keys = ["url", "text", "title"];
  const shared = [...new Set(keys.flatMap((k) => download.extractUrls(query.get(k) || "")))];
  if (keys.some((k) => query.has(k))) history.replaceState(null, "", location.pathname);
  if (shared.length) { setTab("download", { remember: false }); download.addUrls(shared); }
}

/* ---------- boot ---------- */
function loop(previous) {
  const t0 = performance.now() / 1000;
  const steps = Math.max(1, Math.min(3, Math.round((t0 - previous) * 60)));
  field.frame(t0, busy);
  mascot.frame(t0, steps);
  if (!$("#companion").classList.contains("away")) companion.frame(t0, steps);
  download.flow.frame(t0);
  convert.flow.frame(t0);
  requestAnimationFrame(() => loop(t0));
}

I18n.apply();
download.init();
convert.init();
onChange(updateMood);
buildMarquee();
writeTitle();
setupDrop();
setupPwa();
setTab(location.hash === "#convert" ? "convert" : location.hash === "#download" ? "download" : tab, { remember: false });

$$("[role=tab]").forEach((b) => {
  b.addEventListener("click", () => setTab(b.dataset.tab));
  b.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    setTab(tab === "download" ? "convert" : "download");
    $(`[role=tab][data-tab=${tab}]`).focus();
  });
});
$$("[data-go]").forEach((a) => a.addEventListener("click", (e) => {
  e.preventDefault();
  if (a.dataset.go !== "formats") setTab(a.dataset.go);
  $(a.dataset.go === "formats" ? "#formats" : "#machine").scrollIntoView({ behavior: calm ? "auto" : "smooth" });
}));
$$("[data-lang]").forEach((b) => b.addEventListener("click", () => setLanguage(b.dataset.lang)));

window.addEventListener("hashchange", () => {
  if (location.hash === "#convert" || location.hash === "#download") setTab(location.hash.slice(1));
});

// A small companion mascot follows once the big one has scrolled away.
new IntersectionObserver(([entry]) => {
  $("#companion").classList.toggle("away", entry.isIntersecting);
  if (!entry.isIntersecting) companion.resize();
}).observe($("#mascot"));
$("#companion").addEventListener("click", () => window.scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" }));

api("/api/health")
  .then((data) => { health = data; })
  .catch(() => { health = null; })
  .finally(() => {
    renderStatus();
    renderFormats();
    download.setHealth(health);
    convert.setHealth(health);
    consumeSharedLinks();
  });

requestAnimationFrame(() => loop(performance.now() / 1000));
