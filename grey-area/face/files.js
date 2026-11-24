// @ts-check
// files.js - get sound files in and folders open from the face window.
//
// Drop sound files anywhere on the window and they are saved into your folder's audio/,
// where norns' file browsers (TAPE, scripts) find them. The footer's links open your
// folder, audio and tapes in Finder. Both go through the run script's face server
// (grey-area/mac/face-server.py, /api/...). Served by any other static server (or, later,
// in the web version), /api/info doesn't answer and none of this shows: the face itself
// never depends on it. These controls never send norns events, so the norns stays exact.

const bar = /** @type {HTMLElement} */ (document.getElementById("files"));
const note = /** @type {HTMLElement} */ (document.getElementById("files-note"));
const HDR = { "X-Grey-Area": "1" };
const SOUND = /\.(wav|wave|aif|aiff|flac|ogg)$/i;
// softcut and TAPE read files at their own rate, without converting (as on the device)
const RATE = 48000;

function say(/** @type {string} */ text, /** @type {string} */ state = "") {
  note.textContent = text;
  note.dataset.state = state;
}

async function api(/** @type {string} */ path, /** @type {RequestInit} */ init = {}) {
  const r = await fetch(path, { ...init, headers: { ...HDR, ...(init.headers || {}) } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `${r.status}`);
  return body;
}

async function upload(/** @type {File} */ file) {
  const res = await api(`/api/audio?name=${encodeURIComponent(file.name)}`, { method: "POST", body: file });
  let text = `added ${res.saved}`;
  if (res.rate && res.rate !== RATE) {
    text += ` (${res.rate / 1000} kHz: softcut scripts play it at the wrong speed; 48 kHz is safe)`;
  }
  return { text, warn: !!(res.rate && res.rate !== RATE) };
}

function setupDrop() {
  let depth = 0;
  const hasFiles = (/** @type {DragEvent} */ e) => !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  window.addEventListener("dragenter", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (depth++ === 0) document.body.classList.add("dropping");
  });
  window.addEventListener("dragover", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  });
  window.addEventListener("dragleave", (e) => {
    if (!hasFiles(e)) return;
    if (--depth <= 0) { depth = 0; document.body.classList.remove("dropping"); }
  });
  window.addEventListener("drop", async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    document.body.classList.remove("dropping");
    const files = [...(e.dataTransfer?.files || [])];
    const sounds = files.filter((f) => SOUND.test(f.name));
    const skipped = files.length - sounds.length;
    if (sounds.length === 0) {
      say("only sound files (wav, aiff, flac, ogg) go in audio/", "error");
      return;
    }
    const lines = [];
    let warn = false;
    for (const [i, f] of sounds.entries()) {
      say(`adding ${f.name} (${i + 1} of ${sounds.length})...`, "wait");
      try {
        const r = await upload(f);
        lines.push(r.text);
        warn = warn || r.warn;
      } catch (err) {
        lines.push(`couldn't add ${f.name}: ${/** @type {Error} */ (err).message}`);
        warn = true;
      }
    }
    if (skipped) lines.push(`${skipped} not a sound file, left out`);
    say(lines.join(" · "), warn ? "warn" : "ok");
  });
}

function setupLinks(/** @type {boolean} */ canOpen) {
  // only the Mac can open a Finder window; elsewhere the links aren't shown
  /** @type {HTMLElement} */ (document.getElementById("files-open")).hidden = !canOpen;
  if (!canOpen) return;
  for (const a of bar.querySelectorAll("[data-open]")) {
    const el = /** @type {HTMLElement} */ (a);
    el.addEventListener("click", async (e) => {
      e.preventDefault();
      try {
        await api(`/api/open?what=${el.dataset.open}`, { method: "POST" });
        say("");
      } catch (err) {
        say(`couldn't open it: ${/** @type {Error} */ (err).message}`, "error");
      }
    });
  }
}

api("/api/info")
  .then((info) => {
    bar.hidden = false;
    setupLinks(!!info.open);
    if (info.audio) setupDrop();
  })
  .catch(() => { /* a plain static server: no files bar */ });
