// files.ts - get sound files in from the face window.
//
// Drop sound files anywhere on the window and they are saved into your folder's audio/,
// where norns' file browsers (TAPE, scripts) find them; a line under the face says how it
// went, and shows only then. (Opening folders in Finder is in the control bar, src/bar/.)
// It goes through the run script's face server (grey-area/mac/face-server.py, /api/...).
// Served by any other static server (or, later, in the web version), /api/info doesn't answer
// and none of this happens: the face itself never depends on it. Dropping never sends norns
// events, so the norns stays exact.

import { statusLine } from "./live-text";

const bar = document.getElementById("files") as HTMLElement;
const note = document.getElementById("files-note") as HTMLElement;
// announced once per change, and shimmering while files are being added (live-text.ts)
const noteText = statusLine("files", note, document.getElementById("files-text") as HTMLElement);
const HDR = { "X-Grey-Area": "1" };
const SOUND = /\.(wav|wave|aif|aiff|flac|ogg)$/i;
// softcut and TAPE read files at their own rate, without converting (as on the device)
const RATE = 48000;

/** the line shows while there is something to say, or while files are dragged over */
function show() {
  bar.hidden = !note.textContent && !document.body.classList.contains("dropping");
}

function say(text: string, state = "") {
  noteText(text, state);
  show();
}

async function api(path: string, init: RequestInit = {}) {
  const r = await fetch(path, { ...init, headers: { ...HDR, ...(init.headers || {}) } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `${r.status}`);
  return body;
}

async function upload(file: File) {
  const res = await api(`/api/audio?name=${encodeURIComponent(file.name)}`, { method: "POST", body: file });
  let text = `added ${res.saved}`;
  if (res.rate && res.rate !== RATE) {
    text += ` (${res.rate / 1000} kHz: softcut scripts play it at the wrong speed; 48 kHz is safe)`;
  }
  return { text, warn: !!(res.rate && res.rate !== RATE) };
}

function setupDrop() {
  let depth = 0;
  const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  window.addEventListener("dragenter", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (depth++ === 0) {
      document.body.classList.add("dropping");
      show();
    }
  });
  window.addEventListener("dragover", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  });
  window.addEventListener("dragleave", (e) => {
    if (!hasFiles(e)) return;
    if (--depth <= 0) {
      depth = 0;
      document.body.classList.remove("dropping");
      show();
    }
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
        lines.push(`couldn't add ${f.name}: ${(err as Error).message}`);
        warn = true;
      }
    }
    if (skipped) lines.push(`${skipped} not a sound file, left out`);
    say(lines.join(" · "), warn ? "warn" : "ok");
  });
}

api("/api/info")
  .then((info) => {
    if (info.audio) setupDrop();
  })
  .catch(() => { /* a plain static server: no dropping */ });
