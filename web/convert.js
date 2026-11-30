/* "Convert a file" tab.
 *
 * Drop or pick files -> one row each, with its own output format and settings ->
 * the run button handles them ONE AT A TIME: upload the raw file to
 * /api/convert (with upload progress), follow the job, save the result.
 */
import {
  $, MAX_ITEMS, cancelJob, changed, el, errText, fmtBytes, followJob, option,
  saveFile, showNotice, t,
} from "./core.js";
import { Flow } from "./fx.js";

const LOSSLESS = ["wav", "flac"];
const QUALITY_FORMATS = ["jpg", "webp", "avif"];   // image targets with a quality slider
// Same labels as the engine's groups.
const CATEGORY_LABEL = {
  video: "conv.cat_video", audio: "conv.cat_audio", image: "conv.cat_image", document: "conv.cat_document",
};

let ui;
let health = null;             // health.convert from the API
let ttlMinutes = 30;
const items = [];
const run = { active: false, stop: false, total: 0, finished: 0, current: null };
export let flow;

/* ---------- rules ---------- */
function defaultChoice(ext, targets) {
  const pick = (group, format) => (targets[group]?.includes(format) ? { group, target: format } : null);
  return (
    (ext === "gif" && pick("video", "mp4")) ||
    (targets.video && pick("video", ext === "mp4" ? "webm" : "mp4")) ||
    (targets.audio && pick("audio", ext === "mp3" ? "wav" : "mp3")) ||
    (targets.image && pick("image", ext === "jpg" || ext === "jpeg" ? "webp" : "jpg")) ||
    pick("document", ext === "pdf" ? "docx" : "pdf") ||
    { group: Object.keys(targets)[0], target: Object.values(targets)[0][0] }
  );
}

const defaultSettings = () => ({
  quality: "balanced", resolution: 0, audio_bitrate: 192, sample_rate: 0, channels: 0,
  image_quality: 85, max_width: 0,
});

/* ---------- adding files ---------- */
export function addFiles(list) {
  showNotice(ui.notice, "");
  if (!health) { showNotice(ui.notice, errText("network")); return; }
  for (const file of list) {
    if (items.length >= MAX_ITEMS) { showNotice(ui.notice, t("err.too_many_items", { max: MAX_ITEMS })); break; }
    const dot = file.name.lastIndexOf(".");
    const ext = dot >= 0 ? file.name.slice(dot + 1).toLowerCase() : "";
    const entry = health.formats[ext];
    if (!entry) { showNotice(ui.notice, t("err.unsupported_file", { name: file.name })); continue; }

    let problem = "";
    if (!file.size) problem = "empty_file";
    else if (health.max_upload_mb && file.size > health.max_upload_mb * 1024 * 1024) problem = "file_too_large";
    else if (entry.category === "document" && !health.documents) problem = "libreoffice_missing";
    else if (["video", "audio"].includes(entry.category) && !health.ffmpeg) problem = "ffmpeg_missing";

    const item = {
      file, ext, category: entry.category, targets: entry.targets, ...defaultChoice(ext, entry.targets),
      settings: defaultSettings(), status: problem ? "invalid" : "ready", error: problem,
      progress: 0, jobId: null, filename: "", filesize: 0, expires: 0,
      open: false, removed: false, xhr: null, row: null,
    };
    items.push(item);
    mountRow(item);
  }
  render();
}

/* ---------- rows ---------- */
function mountRow(item) {
  const li = ui.template.content.firstElementChild.cloneNode(true);
  const q = (s) => li.querySelector(s);
  const r = item.row = {
    li, ext: q(".ext"), name: q(".title"), meta: q(".sub"), status: q(".status"), target: q(".target"),
    targetFmt: q(".target-fmt"), gear: q(".gear-btn"), save: q(".save-btn"), retry: q(".retry-btn"),
    rm: q(".rm-btn"), panel: q(".settings"), bar: q(".bar"),
  };
  li.style.setProperty("--i", items.length % 6);
  r.target.addEventListener("click", (e) => { e.stopPropagation(); openPicker(item); });
  r.gear.addEventListener("click", () => { item.open = !item.open; updateRow(item); });
  r.save.addEventListener("click", () => item.jobId && saveFile(item.jobId));
  r.retry.addEventListener("click", () => {
    if (run.active) return;
    item.status = "ready"; item.error = ""; item.progress = 0;
    updateRow(item); render();
  });
  r.rm.addEventListener("click", () => removeItem(item));
  ui.list.appendChild(li);
  renderSettings(item);
  updateRow(item);
}

function field(label, control) {
  const wrap = el("label", "field");
  wrap.append(el("span", "", label), control);
  return wrap;
}

function selectControl(item, key, choices) {
  const select = el("select");
  select.append(...choices.map(([value, label]) => option(value, label)));
  select.value = String(item.settings[key]);
  select.addEventListener("change", () => {
    item.settings[key] = typeof defaultSettings()[key] === "number" ? Number(select.value) : select.value;
  });
  return select;
}

function renderSettings(item) {
  const panel = item.row.panel;
  const out = [];
  const { group, target } = item;
  const resolutions = () => field(t("set.resolution"), selectControl(item, "resolution",
    health.resolutions.map((h) => [h, h ? `${h}p` : t("set.original")])));
  const bitrate = () => field(t("set.audio_bitrate"), selectControl(item, "audio_bitrate",
    health.audio_bitrates.map((b) => [b, `${b} kb/s`])));

  if (group === "video") {
    out.push(resolutions());
    if (target !== "gif") {
      out.push(field(t("set.quality"), selectControl(item, "quality",
        [["high", t("set.high")], ["balanced", t("set.balanced")], ["small", t("set.small")]])), bitrate());
    }
  } else if (group === "audio") {
    if (!LOSSLESS.includes(target)) out.push(bitrate());
    if (target !== "opus") {
      out.push(field(t("set.sample_rate"), selectControl(item, "sample_rate",
        [[0, t("set.original")], [48000, "48 kHz"], [44100, "44,1 kHz"]])));
    }
    out.push(field(t("set.channels"), selectControl(item, "channels",
      [[0, t("set.original")], [2, t("set.stereo")], [1, t("set.mono")]])));
  } else if (group === "image") {
    if (QUALITY_FORMATS.includes(target)) {
      const range = el("input");
      Object.assign(range, { type: "range", min: 10, max: 100, step: 5, value: item.settings.image_quality });
      const wrap = field(t("set.image_quality", { v: item.settings.image_quality }), range);
      range.addEventListener("input", () => {
        item.settings.image_quality = Number(range.value);
        wrap.firstChild.textContent = t("set.image_quality", { v: range.value });
      });
      out.push(wrap);
    }
    const width = el("input");
    Object.assign(width, { type: "number", min: 1, max: 20000, placeholder: t("set.original") });
    width.value = item.settings.max_width || "";
    width.addEventListener("input", () => {
      item.settings.max_width = Math.max(0, Math.min(20000, Math.round(Number(width.value) || 0)));
    });
    out.push(field(t("set.max_width"), width));
  }
  panel.replaceChildren(...(out.length ? out : [el("p", "no-setting", t("set.none"))]));
}

function statusText(item) {
  switch (item.status) {
    case "ready": return "";
    case "queued": return t("item.queued");
    case "uploading": return `${t("conv.uploading")} · ${Math.floor(item.progress)} %`;
    case "processing": return item.progress > 0 ? `${t("conv.converting")} · ${Math.floor(item.progress)} %` : `${t("conv.converting")}…`;
    case "done": return t("item.done", { size: fmtBytes(item.filesize), min: Math.max(1, Math.ceil(item.expires / 60)) });
    default: return errText(item.error);
  }
}

function updateRow(item) {
  const r = item.row;
  const { status } = item;
  r.li.className = `row file st-${status}`;
  r.ext.textContent = item.ext.toUpperCase();
  r.name.textContent = item.file.name;
  r.name.title = item.file.name;
  r.meta.textContent = `${fmtBytes(item.file.size) || "0"} · ${t(CATEGORY_LABEL[item.category]).toLowerCase()}`;
  r.status.textContent = statusText(item);
  r.targetFmt.textContent = item.target.toUpperCase();

  const editable = status === "ready" || status === "failed";
  r.target.disabled = !editable;
  r.gear.classList.toggle("hidden", !editable);
  r.gear.setAttribute("aria-expanded", item.open);
  r.panel.classList.toggle("hidden", !(item.open && editable));
  r.save.classList.toggle("hidden", status !== "done");
  r.retry.classList.toggle("hidden", !(status === "failed" || status === "done"));
  for (const [button, key] of [[r.target, "conv.target"], [r.gear, "conv.settings"], [r.save, "item.save"],
    [r.retry, status === "done" ? "item.redo" : "item.retry"], [r.rm, "item.remove"]]) {
    button.title = t(key);
    button.setAttribute("aria-label", button === r.target ? `${t(key)} (${item.target.toUpperCase()})` : t(key));
  }
  const percent = status === "done" ? 100 : ["uploading", "processing"].includes(status) ? item.progress : 0;
  r.bar.style.transform = `scaleX(${percent / 100})`;
}

function removeItem(item) {
  item.removed = true;
  item.xhr?.abort();
  if (item.status === "processing") cancelJob(item.jobId);
  const i = items.indexOf(item);
  if (i >= 0) items.splice(i, 1);
  item.row.li.remove();
  closePicker();
  render();
}

/* ---------- format picker ---------- */
function closePicker() { ui.picker.classList.add("hidden"); }

function openPicker(item) {
  let group = item.group, query = "";
  const groups = Object.keys(item.targets);
  const grid = el("div", "picker-grid");
  const tabs = el("div", "picker-tabs");
  const search = el("input", "picker-search");
  search.type = "search";
  search.placeholder = t("conv.search");
  search.setAttribute("aria-label", t("conv.search"));

  const draw = () => {
    tabs.replaceChildren(...groups.map((g) => {
      const label = item.category === "video" && g === "audio" ? t("conv.extract") : t(CATEGORY_LABEL[g]);
      const b = el("button", "", label);
      b.type = "button";
      b.setAttribute("aria-pressed", !query && g === group);
      b.addEventListener("click", () => { group = g; query = ""; search.value = ""; draw(); });
      return b;
    }));
    const pool = query
      ? groups.flatMap((g) => item.targets[g].map((f) => [g, f])).filter(([, f]) => f.includes(query))
      : item.targets[group].map((f) => [group, f]);
    grid.replaceChildren(...(pool.length ? pool.map(([g, format]) => {
      const b = el("button", "", format.toUpperCase());
      b.type = "button";
      b.setAttribute("aria-pressed", g === item.group && format === item.target);
      b.addEventListener("click", () => {
        if (g !== item.group || format !== item.target) {
          Object.assign(item, { group: g, target: format, settings: defaultSettings() });
          renderSettings(item);
        }
        closePicker(); updateRow(item); render(); item.row.target.focus();
      });
      return b;
    }) : [el("p", "no-setting", t("conv.no_match"))]));
  };
  search.addEventListener("input", () => { query = search.value.trim().toLowerCase(); draw(); });

  ui.picker.replaceChildren(search, tabs, grid);
  draw();
  ui.picker.classList.remove("hidden");
  const anchor = item.row.target.getBoundingClientRect(), width = ui.picker.offsetWidth;
  ui.picker.style.left = `${Math.max(10, Math.min(anchor.right + window.scrollX - width, window.innerWidth - width - 10))}px`;
  ui.picker.style.top = `${anchor.bottom + window.scrollY + 8}px`;
  search.focus({ preventScroll: true });
}

/* ---------- running ---------- */
function upload(item) {
  return new Promise((resolve, reject) => {
    const query = new URLSearchParams({ name: item.file.name, target: item.target, ...item.settings });
    const xhr = item.xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/convert?${query}`);
    xhr.responseType = "json";
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (e) => {
      if (!e.lengthComputable) return;
      item.progress = (e.loaded / e.total) * 100;
      updateRow(item); render();
    };
    xhr.onload = () => (xhr.status < 300
      ? resolve(xhr.response)
      : reject({ code: xhr.response?.detail?.code || "internal_error" }));
    xhr.onerror = () => reject({ code: "network" });
    xhr.onabort = () => reject({ code: "cancelled" });
    xhr.send(item.file);
  });
}

function applyJob(item, job) {
  if (job.state === "done") {
    Object.assign(item, { status: "done", filename: job.filename, filesize: job.filesize, expires: job.expires_in || 0 });
  } else if (job.state === "error") {
    Object.assign(item, { status: "failed", error: job.error || "internal_error" });
  } else {
    item.status = "processing";
    item.progress = job.progress || 0;
  }
  updateRow(item);
  render();
}

async function processItem(item) {
  Object.assign(item, { status: "uploading", progress: 0, jobId: null, open: false });
  updateRow(item); render();
  try {
    item.jobId = (await upload(item)).id;
    item.xhr = null;
    Object.assign(item, { status: "processing", progress: 0 });
    updateRow(item); render();
    const outcome = await followJob(item.jobId, () => item.removed || run.stop, (job) => applyJob(item, job));
    if (outcome === "done") saveFile(item.jobId);
    if (outcome === "stopped") {
      cancelJob(item.jobId);
      if (!item.removed) { item.status = "ready"; updateRow(item); }
    }
  } catch (e) {
    item.xhr = null;
    if (item.removed) return;
    if (e.code === "cancelled") item.status = "ready";
    else Object.assign(item, { status: "failed", error: e.code });
    updateRow(item);
    if (e.code === "rate_limited") run.stop = true;
  }
}

async function runAll() {
  if (run.active) return;
  const targets = items.filter((i) => i.status === "ready" || i.status === "failed");
  if (!targets.length) return;
  closePicker();
  showNotice(ui.notice, "");
  Object.assign(run, { active: true, stop: false, total: targets.length, finished: 0, current: null });
  targets.forEach((i) => { i.status = "queued"; i.error = ""; updateRow(i); });
  render();
  for (const item of targets) {
    if (run.stop) break;
    if (!item.removed) { run.current = item; await processItem(item); }
    run.finished++;
    render();
  }
  items.forEach((i) => { if (i.status === "queued") { i.status = "ready"; updateRow(i); } });
  Object.assign(run, { active: false, current: null });
  render();
}

/* Upload counts for the first 30% of an item, conversion for the rest. */
function runProgress() {
  if (!run.active) return 0;
  const cur = run.current;
  let part = 0;
  if (cur?.status === "uploading") part = (cur.progress / 100) * 0.3;
  else if (cur?.status === "processing") part = 0.3 + (cur.progress / 100) * 0.7;
  else if (cur?.status === "done") part = 1;
  return Math.min((run.finished + part) / Math.max(run.total, 1), 1);
}

/* ---------- global view ---------- */
export function status() {
  return {
    busy: run.active,
    progress: runProgress(),
    step: { i: Math.min(run.finished + 1, run.total), n: run.total },
    thinking: false,
    failed: items.some((i) => i.status === "failed"),
    invalid: items.some((i) => i.status === "invalid"),   // refused before any work
    done: items.some((i) => i.status === "done"),
    ready: items.some((i) => i.status === "ready"),
  };
}

function render() {
  const ready = items.filter((i) => i.status === "ready" || i.status === "failed").length;
  const anyDone = items.some((i) => i.status === "done");
  const progress = runProgress();

  ui.list.classList.toggle("hidden", items.length === 0);
  ui.clear.classList.toggle("hidden", !(items.length || run.active));
  ui.clear.textContent = t(run.active ? "run.stop" : "run.clear");

  const b = ui.run;
  b.className = "cta big";
  b.disabled = false;
  if (run.active) {
    b.classList.add("busy");
    b.disabled = true;
    b.textContent = t("run.running", { p: Math.round(progress * 100) });
  } else if (ready) {
    b.textContent = ready > 1 ? t("conv.run_many", { n: ready }) : t("conv.run_one");
  } else {
    b.disabled = true;
    b.textContent = anyDone ? t("run.done") : items.length ? t("conv.run_one") : t("conv.run_empty");
    if (anyDone) b.classList.add("done");
  }
  ui.hint.textContent = t("conv.privacy", { min: ttlMinutes });

  // Illustrate the current file, else the next one, else the last that actually ran.
  const shown = run.current || items.find((i) => i.status === "ready")
    || [...items].reverse().find((i) => i.status !== "invalid");
  flow.set({
    src: shown ? shown.ext.toUpperCase() : "",
    dst: shown ? shown.target.toUpperCase() : "",
    progress, busy: run.active, done: !run.active && anyDone && !ready,
  });
  changed();
}

function renderDropHint() {
  if (!health) return;
  const max = health.max_upload_mb;      // 0 = no limit
  ui.dropHint.textContent = max ? t("conv.drop_hint", { max }) : t("conv.drop_hint_free");
  ui.docNotice.classList.toggle("hidden", health.documents);
}

export function setHealth(data) {
  if (!data) return;
  health = data.convert;
  ttlMinutes = Math.round(data.limits.job_ttl_seconds / 60);
  ui.input.accept = Object.keys(health.formats).map((ext) => `.${ext}`).join(",");
  renderDropHint();
  render();
}

export function relabel() {
  closePicker();
  items.forEach((i) => { renderSettings(i); updateRow(i); });
  renderDropHint();
  render();
}

export function init() {
  ui = {
    drop: $("#drop"), pick: $("#pickBtn"), input: $("#fileInput"), dropHint: $("#dropHint"),
    docNotice: $("#docNotice"), notice: $("#convNotice"), list: $("#convItems"), template: $("#fileTpl"),
    run: $("#convRun"), clear: $("#convClear"), hint: $("#convHint"), picker: $("#picker"),
  };
  flow = new Flow($("#convFlow"));

  ui.pick.addEventListener("click", () => ui.input.click());
  ui.input.addEventListener("change", () => { addFiles([...ui.input.files]); ui.input.value = ""; });
  ui.run.addEventListener("click", runAll);
  ui.clear.addEventListener("click", () => {
    if (run.active) { run.stop = true; run.current?.xhr?.abort(); }
    else { [...items].forEach(removeItem); showNotice(ui.notice, ""); }
  });
  ui.picker.addEventListener("click", (e) => e.stopPropagation());
  document.addEventListener("click", closePicker);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePicker(); });
  window.addEventListener("resize", closePicker);
  render();
}
