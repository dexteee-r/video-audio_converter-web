/* Shared helpers: API calls, formatting, preferences, job polling. */
import { I18n } from "./i18n.js";

export const t = (key, vars) => I18n.t(key, vars);
export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const POLL_MS = 800;
export const MAX_ITEMS = 20;

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function option(value, label) {
  const o = el("option", "", label);
  o.value = value;
  return o;
}

/* ---------- api ---------- */
export async function api(path, options) {
  let res;
  try {
    res = await fetch(path, options);
  } catch {
    throw { code: "network" };
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw { code: (data.detail && data.detail.code) || "internal_error" };
  return data;
}

export const post = (path, body) =>
  api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export function cancelJob(id) {
  if (id) fetch(`/api/jobs/${id}`, { method: "DELETE" }).catch(() => {});
}

/* Poll a job until it finishes. Resolves "done", "error" or "stopped". */
export async function followJob(id, shouldStop, onUpdate) {
  for (;;) {
    await sleep(POLL_MS);
    if (shouldStop()) return "stopped";
    const job = await api(`/api/jobs/${id}`);
    if (shouldStop()) return "stopped";
    onUpdate(job);
    if (job.state === "done" || job.state === "error") return job.state;
  }
}

export function saveFile(jobId) {
  const a = el("a");
  a.href = `/api/jobs/${jobId}/file`;
  a.download = "";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/* ---------- formatting ---------- */
export function errText(code, vars) {
  const key = `err.${code}`;
  const text = t(key, vars);
  return text === key ? t("err.unknown") : text;
}

export function fmtBytes(n) {
  if (!n) return "";
  const units = I18n.lang === "fr" ? ["o", "Ko", "Mo", "Go"] : ["B", "KB", "MB", "GB"];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(n >= 100 || i === 0 ? 0 : 1)} ${units[i]}`;
}

export function fmtClock(sec) {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const pad = (v) => String(v).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function showNotice(node, message) {
  node.textContent = message || "";
  node.classList.toggle("hidden", !message);
}

/* ---------- preferences (remembered in this browser) ---------- */
const PREFS_KEY = "ytc.prefs";
const DEFAULT_PREFS = {
  tab: "download", kind: "video", quality: 1080, videoFormat: "mp4",
  audioFormat: "mp3", bitrate: 192, subs: false, thumb: false,
};

function loadPrefs() {
  try { return { ...DEFAULT_PREFS, ...(JSON.parse(localStorage.getItem(PREFS_KEY)) || {}) }; }
  catch { return { ...DEFAULT_PREFS }; }
}

export const prefs = loadPrefs();

export function savePrefs() {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* storage blocked */ }
}

/* ---------- change notifications ---------- */
/* The queues call changed(); the page shell refreshes the mascot in response. */
const listeners = new Set();
export const onChange = (listener) => listeners.add(listener);
export const changed = () => listeners.forEach((listener) => listener());
