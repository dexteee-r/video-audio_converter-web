/* "Download a link" tab.
 *
 * Paste or share one or more URLs -> each becomes a row, analyzed with
 * /api/info -> global options (+ optional per-row clip) -> the run button
 * processes the rows ONE AT A TIME: POST /api/jobs, follow the job, save the file.
 */
import { I18n } from "./i18n.js";
import {
  $, MAX_ITEMS, api, cancelJob, changed, el, errText, fmtBytes, fmtClock, followJob,
  option, post, prefs, savePrefs, saveFile, showNotice, t,
} from "./core.js";
import { Flow } from "./fx.js";

const ANALYZE_CONCURRENCY = 2;
// A tiny public video (19 s) for the "try an example" button.
const SAMPLE_URL = "https://www.youtube.com/watch?v=jNQXAC9IVRw";

let ui;                       // DOM references, filled by init()
let health = null;
const items = [];
const run = { active: false, stop: false, total: 0, finished: 0, current: null };
let lossless = ["flac", "wav"];

/* ---------- helpers ---------- */
export function extractUrls(text) {
  const found = (text || "").match(/https?:\/\/[^\s<>"'`]+/gi) || [];
  // Trailing punctuation from chat messages ("…watch?v=x).") is not part of the URL.
  return [...new Set(found.map((u) => u.replace(/[.,;:!?)\]}>]+$/, "")))];
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
}

/* "90" | "1:30" | "1:02:03" | "1:30.5" -> seconds; null when empty; NaN when invalid */
function parseTime(raw) {
  const s = (raw || "").trim().replace(",", ".");
  if (!s) return null;
  if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d+)?$/.test(s)) return NaN;
  const parts = s.split(":").map(Number);
  if (parts.slice(1).some((p) => p >= 60)) return NaN;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

function clipRange(item) {
  const s = parseTime(item.clipStart), e = parseTime(item.clipEnd);
  if ((s == null || Number.isNaN(s) || s === 0) && (e == null || Number.isNaN(e))) return "";
  const from = s && !Number.isNaN(s) ? fmtClock(s) : "0:00";
  const to = e != null && !Number.isNaN(e) ? fmtClock(e) : "…";
  return `${from}–${to}`;
}

function validateClip(item) {
  const start = parseTime(item.clipStart), end = parseTime(item.clipEnd);
  let error = "";
  if (Number.isNaN(start) || Number.isNaN(end)) error = "clip.err_format";
  else if (start != null && end != null && end <= start) error = "clip.err_order";
  else if (start != null && item.info?.duration_seconds && start >= item.info.duration_seconds) error = "clip.err_range";
  item.clipError = error;
  renderClipError(item);
  return !error;
}

/* ---------- options ---------- */
function readOptions() {
  return {
    kind: ui.kindVideo.getAttribute("aria-pressed") === "true" ? "video" : "audio",
    quality: Number(ui.quality.value),
    videoFormat: ui.videoFormat.value || prefs.videoFormat,
    audioFormat: ui.audioFormat.value || prefs.audioFormat,
    bitrate: Number(ui.bitrate.value) || prefs.bitrate,   // selects are empty until /api/health answers
    subs: ui.subs.checked,
    thumb: ui.thumb.checked,
  };
}

function fillQuality() {
  const heights = (health ? health.options.qualities : [144, 240, 360, 480, 720, 1080, 1440, 2160]).slice().reverse();
  const current = ui.quality.value !== "" ? Number(ui.quality.value) : prefs.quality;
  ui.quality.replaceChildren(
    option(0, t("opt.quality_max")),
    ...heights.map((h) => option(h, h === 2160 ? "2160p (4K)" : `${h}p`)),
  );
  ui.quality.value = String(heights.includes(current) || current === 0 ? current : 1080);
}

function selectIfPresent(select, value) {
  if ([...select.options].some((o) => o.value === String(value))) select.value = String(value);
}

function setKind(kind) {
  const video = kind === "video";
  ui.kindVideo.setAttribute("aria-pressed", video);
  ui.kindAudio.setAttribute("aria-pressed", !video);
  ui.videoOpts.classList.toggle("hidden", !video);
  ui.audioOpts.classList.toggle("hidden", video);
}

function onOptionsChanged() {
  Object.assign(prefs, readOptions());
  savePrefs();
  ui.bitrateField.classList.toggle("hidden", lossless.includes(ui.audioFormat.value));
  items.forEach(updateRow);    // "ready" rows show the planned output
  render();
}

function plannedSummary(item) {
  const o = readOptions();
  const parts = [];
  if (o.kind === "video") {
    parts.push(`${o.videoFormat.toUpperCase()} · ${o.quality ? `${o.quality}p` : t("opt.quality_max").toLowerCase()}`);
  } else {
    parts.push(o.audioFormat.toUpperCase() + (lossless.includes(o.audioFormat) ? "" : ` · ${o.bitrate} kb/s`));
  }
  const range = clipRange(item);
  if (range) parts.push(t("item.clip_summary", { range }));
  return parts.join(" · ");
}

/* ---------- rows ---------- */
function newItem(url) {
  return {
    url, status: "analyzing", info: null, error: "", errorMeta: null, jobId: null, progress: 0, speed: null, eta: null,
    filename: "", filesize: 0, expires: 0, clipOpen: false, clipStart: "", clipEnd: "", clipError: "",
    removed: false, row: null,
  };
}

function mountRow(item) {
  const li = ui.template.content.firstElementChild.cloneNode(true);
  I18n.apply(li);
  const q = (s) => li.querySelector(s);
  const r = item.row = {
    li, img: q(".thumb img"), dur: q(".thumb-dur"), title: q(".title"), sub: q(".sub"), status: q(".status"),
    bar: q(".bar"), clip: q(".clip"), clipBtn: q(".clip-btn"), saveBtn: q(".save-btn"), retryBtn: q(".retry-btn"),
    rmBtn: q(".rm-btn"), clipStart: q(".clip-start"), clipEnd: q(".clip-end"), clipErr: q(".clip-err"),
  };
  li.style.setProperty("--i", items.length % 6);
  r.rmBtn.addEventListener("click", () => removeItem(item));
  r.saveBtn.addEventListener("click", () => item.jobId && saveFile(item.jobId));
  r.retryBtn.addEventListener("click", () => retryItem(item));
  r.clipBtn.addEventListener("click", () => {
    item.clipOpen = !item.clipOpen;
    updateRow(item);
    if (item.clipOpen) r.clipStart.focus();
  });
  const onClipInput = () => {
    item.clipStart = r.clipStart.value;
    item.clipEnd = r.clipEnd.value;
    validateClip(item);
    updateRow(item);
  };
  r.clipStart.addEventListener("input", onClipInput);
  r.clipEnd.addEventListener("input", onClipInput);
  ui.list.appendChild(li);
  updateRow(item);
}

function renderClipError(item) {
  if (item.row) item.row.clipErr.textContent = item.clipError ? t(item.clipError) : "";
}

function statusText(item) {
  switch (item.status) {
    case "analyzing": return t("item.analyzing");
    case "ready": return plannedSummary(item);
    case "queued": return t("item.queued");
    case "downloading": {
      const bits = [item.progress > 0 ? `${t("item.downloading")} · ${Math.floor(item.progress)} %` : `${t("item.downloading")}…`];
      if (item.speed) bits.push(`${fmtBytes(item.speed)}/s`);
      if (item.eta != null) bits.push(t("item.eta", { eta: fmtClock(item.eta) }));
      return bits.join(" · ");
    }
    case "processing": return t("item.processing");
    case "done": return t("item.done", { size: fmtBytes(item.filesize), min: Math.max(1, Math.ceil(item.expires / 60)) });
    default: return failureText(item);
  }
}

/* Some errors come with figures: say how big the file is and what the limit is. */
function failureText(item) {
  if (item.error !== "download_too_large") return errText(item.error);
  const { size_mb: size, limit_mb: limit } = item.errorMeta || {};
  const vars = { size: fmtBytes((size || 0) * 1048576), limit: fmtBytes((limit || 0) * 1048576) };
  return size ? t("err.download_too_large", vars) : t("err.download_over_limit", vars);
}

function updateRow(item) {
  const r = item.row;
  if (!r) return;
  const { info, status } = item;
  r.li.className = `row link st-${status}`;
  r.title.textContent = info ? info.title : hostOf(item.url);
  r.title.title = info ? info.title : item.url;
  r.sub.textContent = info ? [info.uploader, info.site].filter(Boolean).join(" · ") : item.url;
  if (info?.thumbnail) {
    if (r.img.getAttribute("src") !== info.thumbnail) r.img.src = info.thumbnail;
  } else r.img.removeAttribute("src");
  r.dur.textContent = info ? info.duration : "";
  r.status.textContent = statusText(item);
  r.status.title = item.filename || "";
  const percent = status === "done" ? 100 : status === "processing" ? 99 : status === "downloading" ? item.progress : 0;
  r.bar.style.transform = `scaleX(${percent / 100})`;

  const idle = status === "ready" || status === "failed";
  r.clipBtn.classList.toggle("hidden", !(idle && info));
  r.clipBtn.classList.toggle("on", !!clipRange(item));
  r.clipBtn.setAttribute("aria-expanded", item.clipOpen);
  r.saveBtn.classList.toggle("hidden", status !== "done");
  r.retryBtn.classList.toggle("hidden", !["failed", "invalid", "done"].includes(status));
  const retryLabel = t(status === "done" ? "item.redo" : "item.retry");
  r.retryBtn.title = retryLabel;
  r.retryBtn.setAttribute("aria-label", retryLabel);
  r.clip.classList.toggle("hidden", !(item.clipOpen && idle && info));
  renderClipError(item);
}

function setStatus(item, status) {
  item.status = status;
  updateRow(item);
  render();
}

/* ---------- adding links ---------- */
export function addUrls(urls) {
  showNotice(ui.notice, "");
  if (!urls.length) { showNotice(ui.notice, t("err.no_url")); return; }
  const fresh = urls.filter((u) => !items.some((i) => i.url === u));
  const room = MAX_ITEMS - items.length;
  if (fresh.length > room) showNotice(ui.notice, t("err.too_many_items", { max: MAX_ITEMS }));
  for (const url of fresh.slice(0, Math.max(room, 0))) {
    const item = newItem(url);
    items.push(item);
    mountRow(item);
    enqueueAnalyze(item);
  }
  render();
}

const analyzeQueue = [];
let analyzing = 0;
function enqueueAnalyze(item) {
  analyzeQueue.push(item);
  pumpAnalyze();
}
function pumpAnalyze() {
  while (analyzing < ANALYZE_CONCURRENCY && analyzeQueue.length) {
    const item = analyzeQueue.shift();
    if (item.removed) continue;
    analyzing++;
    analyzeItem(item).finally(() => { analyzing--; pumpAnalyze(); });
  }
}
async function analyzeItem(item) {
  try {
    const info = await post("/api/info", { url: item.url });
    if (item.removed) return;
    item.info = info;
    item.error = "";
    setStatus(item, "ready");
  } catch (e) {
    if (item.removed) return;
    item.error = e.code;
    setStatus(item, "invalid");
  }
}

function retryItem(item) {
  if (run.active && item.status === "done") return;
  item.error = "";
  if (item.info) setStatus(item, "ready");
  else { setStatus(item, "analyzing"); enqueueAnalyze(item); }
}

function removeItem(item) {
  item.removed = true;
  if (["downloading", "processing"].includes(item.status)) cancelJob(item.jobId);
  const i = items.indexOf(item);
  if (i >= 0) items.splice(i, 1);
  item.row.li.remove();
  render();
}

/* ---------- running ---------- */
function buildRequest(item, o) {
  const req = { url: item.url, kind: o.kind, subtitles: o.subs, thumbnail: o.thumb };
  if (o.subs) req.sub_langs = I18n.lang === "fr" ? ["fr", "en"] : ["en"];
  if (o.kind === "video") { req.quality = o.quality; req.format = o.videoFormat; }
  else { req.format = o.audioFormat; req.bitrate = o.bitrate; }
  const start = parseTime(item.clipStart), end = parseTime(item.clipEnd);
  if (start) req.clip_start = start;                 // 0 / empty = from the beginning
  if (end != null && !Number.isNaN(end)) req.clip_end = end;
  return req;
}

async function runAll() {
  if (run.active) return;
  const targets = items.filter((i) => i.status === "ready" || i.status === "failed");
  if (!targets.length) return;
  let ok = true;
  for (const item of targets) if (!validateClip(item)) { ok = false; item.clipOpen = true; updateRow(item); }
  if (!ok) { showNotice(ui.notice, t("clip.fix")); return; }
  showNotice(ui.notice, "");

  const options = readOptions();              // snapshot: later changes affect later runs only
  Object.assign(run, { active: true, stop: false, total: targets.length, finished: 0, current: null });
  targets.forEach((i) => { i.error = ""; i.progress = 0; setStatus(i, "queued"); });

  for (const item of targets) {
    if (run.stop) break;
    if (!item.removed) { run.current = item; await processItem(item, options); }
    run.finished++;
    render();
  }
  items.forEach((i) => { if (i.status === "queued") setStatus(i, "ready"); });
  Object.assign(run, { active: false, current: null });
  render();
}

function applyJob(item, job) {
  item.progress = job.progress || 0;
  item.speed = job.speed;
  item.eta = job.eta;
  if (job.state === "processing") item.status = "processing";
  else if (job.state === "done") {
    item.status = "done";
    item.filename = job.filename; item.filesize = job.filesize; item.expires = job.expires_in || 0;
  } else if (job.state === "error") {
    item.status = "failed"; item.error = job.error || "internal_error"; item.errorMeta = job.error_meta;
  }
  else item.status = "downloading";
  updateRow(item);
  render();
}

async function processItem(item, options) {
  item.progress = 0; item.speed = null; item.eta = null;
  setStatus(item, "downloading");
  try {
    item.jobId = (await post("/api/jobs", buildRequest(item, options))).id;
    const outcome = await followJob(item.jobId, () => item.removed || run.stop, (job) => applyJob(item, job));
    if (outcome === "done") saveFile(item.jobId);
    if (outcome === "stopped") {
      cancelJob(item.jobId);
      if (!item.removed) setStatus(item, "ready");
    }
  } catch (e) {
    if (item.removed) return;
    item.error = e.code;
    setStatus(item, "failed");
    if (e.code === "rate_limited") run.stop = true;       // hammering won't help
  }
}

function runProgress() {
  if (!run.active) return 0;
  const cur = run.current;
  const part = !cur ? 0 : cur.status === "done" ? 1 : cur.status === "processing" ? 0.99 : cur.progress / 100;
  return Math.min((run.finished + part) / Math.max(run.total, 1), 1);
}

/* ---------- global view ---------- */
export function status() {
  return {
    busy: run.active,
    progress: runProgress(),
    step: { i: Math.min(run.finished + 1, run.total), n: run.total },
    thinking: items.some((i) => i.status === "analyzing"),
    failed: items.some((i) => i.status === "failed"),
    invalid: items.some((i) => i.status === "invalid"),   // link that cannot be analyzed
    done: items.some((i) => i.status === "done"),
    ready: items.some((i) => i.status === "ready"),
  };
}

function render() {
  const ready = items.filter((i) => i.status === "ready" || i.status === "failed").length;
  const waiting = items.some((i) => i.status === "analyzing");
  const anyDone = items.some((i) => i.status === "done");
  const progress = runProgress();

  ui.list.classList.toggle("hidden", items.length === 0);
  ui.example.classList.toggle("hidden", items.length > 0);
  ui.clear.classList.toggle("hidden", !(items.length || run.active));
  ui.clear.textContent = t(run.active ? "run.stop" : "run.clear");
  ui.hint.textContent = "";

  const b = ui.run;
  b.className = "cta big";
  b.disabled = false;
  if (run.active) {
    b.classList.add("busy");
    b.disabled = true;
    b.textContent = t("run.running", { p: Math.round(progress * 100) });
  } else if (ready) {
    b.textContent = ready > 1 ? t("run.many", { n: ready }) : t("run.one");
    if (ready > 1) ui.hint.textContent = t("run.multi_hint");
  } else {
    b.disabled = true;
    b.textContent = waiting ? t("run.analyzing") : anyDone ? t("run.done") : items.length ? t("run.one") : t("run.empty");
    if (anyDone && !waiting) b.classList.add("done");
    if (!items.length) ui.hint.textContent = t("dl.hint");
  }

  const o = readOptions();
  flow.set({
    src: items.length ? "URL" : "",
    dst: (o.kind === "video" ? o.videoFormat : o.audioFormat).toUpperCase(),
    progress, busy: run.active, done: !run.active && anyDone && !ready,
  });
  changed();
}

export let flow;

export function setHealth(data) {
  health = data;
  if (!data) return;
  lossless = data.options.lossless_audio;
  ui.videoFormat.replaceChildren(...data.options.video_formats.map((f) => option(f, f.toUpperCase())));
  ui.audioFormat.replaceChildren(...data.options.audio_formats.map((f) => option(f, f.toUpperCase())));
  ui.bitrate.replaceChildren(...data.options.audio_bitrates.map((b) => option(b, `${b} kb/s`)));
  fillQuality();
  selectIfPresent(ui.videoFormat, prefs.videoFormat);
  selectIfPresent(ui.audioFormat, prefs.audioFormat);
  selectIfPresent(ui.bitrate, prefs.bitrate);
  ui.bitrateField.classList.toggle("hidden", lossless.includes(ui.audioFormat.value));
  items.forEach(updateRow);
  render();
}

export function relabel() {
  fillQuality();
  items.forEach((i) => { I18n.apply(i.row.li); updateRow(i); });
  render();
}

export function init() {
  ui = {
    form: $("#dlForm"), url: $("#urlInput"), paste: $("#pasteBtn"), notice: $("#dlNotice"),
    kindVideo: $("#kindVideo"), kindAudio: $("#kindAudio"), videoOpts: $("#videoOpts"), audioOpts: $("#audioOpts"),
    quality: $("#quality"), videoFormat: $("#videoFormat"), audioFormat: $("#audioFormat"), bitrate: $("#bitrate"),
    bitrateField: $("#bitrateField"), subs: $("#optSubs"), thumb: $("#optThumb"),
    list: $("#dlItems"), template: $("#linkTpl"), example: $("#dlExample"), exampleBtn: $("#exampleBtn"),
    run: $("#dlRun"), clear: $("#dlClear"), hint: $("#dlHint"),
  };
  flow = new Flow($("#dlFlow"));

  ui.form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = ui.url.value.trim();
    if (!text) { ui.url.focus(); return; }
    let urls = extractUrls(text);
    // Be forgiving with a bare "youtube.com/watch?v=…" typed by hand.
    if (!urls.length && /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(text)) urls = [`https://${text}`];
    if (!urls.length) { showNotice(ui.notice, t("err.no_url")); return; }
    addUrls(urls);
    ui.url.value = "";
  });
  ui.url.addEventListener("paste", (e) => {
    const urls = extractUrls(e.clipboardData.getData("text"));
    if (!urls.length) return;                 // not a link: let the browser paste normally
    e.preventDefault();
    addUrls(urls);
    ui.url.value = "";
  });
  ui.paste.addEventListener("click", async () => {
    try { addUrls(extractUrls(await navigator.clipboard.readText())); }
    catch { ui.url.focus(); }                 // clipboard blocked: paste by hand
  });
  ui.exampleBtn.addEventListener("click", () => addUrls([SAMPLE_URL]));
  ui.kindVideo.addEventListener("click", () => { setKind("video"); onOptionsChanged(); });
  ui.kindAudio.addEventListener("click", () => { setKind("audio"); onOptionsChanged(); });
  [ui.quality, ui.videoFormat, ui.audioFormat, ui.bitrate, ui.subs, ui.thumb]
    .forEach((c) => c.addEventListener("change", onOptionsChanged));
  ui.run.addEventListener("click", runAll);
  ui.clear.addEventListener("click", () => {
    if (run.active) run.stop = true;
    else { [...items].forEach(removeItem); showNotice(ui.notice, ""); }
  });

  setKind(prefs.kind);
  fillQuality();
  ui.quality.value = String(prefs.quality);
  ui.subs.checked = !!prefs.subs;
  ui.thumb.checked = !!prefs.thumb;
  render();
}
