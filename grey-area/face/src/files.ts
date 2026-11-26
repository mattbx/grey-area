// files.ts - get sound files in from the face window.
//
// Drop sound files anywhere on the window and they are saved into your folder's audio/,
// where norns' file browsers (TAPE, scripts) find them. While files are dragged over the
// window a frame shows where they go, and a toast at the bottom right says how it went; the
// control bar's React code draws both (src/bar/drop-notice.tsx) from what this file reports
// through onFiles. (Opening folders in Finder is in the control bar too.)
// It goes through the run script's face server (grey-area/mac/face-server.py, /api/...).
// Served by any other static server (or, later, in the web version), /api/info doesn't answer
// and none of this happens: the face itself never depends on it. Dropping never sends norns
// events, so the norns stays exact.

const HDR = { "X-Grey-Area": "1" };
const SOUND = /\.(wav|wave|aif|aiff|flac|ogg)$/i;
// softcut and TAPE read files at their own rate, without converting (as on the device)
const RATE = 48000;
// an upload that hasn't answered by then has stalled: say so rather than spin for ever
const UPLOAD_TIMEOUT_MS = 60_000;

/** what the page says about a drop: files dragged over the window, or how adding them went */
export type FilesEvent =
  | { kind: "drag"; on: boolean }
  | {
      kind: "notice";
      /** one per drop: a later notice with the same id replaces the earlier one */
      id: number;
      /** "wait" while adding, "ok" all added, "warn" added with something to check,
       * "error" nothing added */
      state: "wait" | "ok" | "warn" | "error";
      title: string;
      /** the file names, or what to check */
      detail: string;
    };

type Listener = (e: FilesEvent) => void;
const listeners = new Set<Listener>();

/** calls back with each drag and notice; returns an unsubscribe */
export function onFiles(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

function emit(e: FilesEvent) {
  for (const l of listeners) l(e);
}

async function api(path: string, init: RequestInit = {}) {
  const r = await fetch(path, { ...init, headers: { ...HDR, ...(init.headers || {}) } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `${r.status}`);
  return body;
}

/** the name a file was saved under ("audio/kick 2.wav" -> "kick 2.wav") */
const base = (path: string) => path.split("/").pop() || path;

/** the first few of a list, then how many more */
const some = (items: string[], sep: string) =>
  (items.length <= 3 ? items : [...items.slice(0, 2), `${items.length - 2} more`]).join(sep);

let drops = 0;

async function add(files: File[]) {
  const id = ++drops;
  const say = (state: "wait" | "ok" | "warn" | "error", title: string, detail: string) =>
    emit({ kind: "notice", id, state, title, detail });
  const sounds = files.filter((f) => SOUND.test(f.name));
  const skipped = files.filter((f) => !SOUND.test(f.name));
  if (sounds.length === 0) {
    say("error", "Not added", "Sound files only (wav, aiff, flac, ogg)");
    return;
  }
  const added: string[] = [];
  const checks: string[] = [];
  for (const [i, f] of sounds.entries()) {
    say("wait", sounds.length === 1 ? "Adding" : `Adding ${i + 1} of ${sounds.length}`, f.name);
    try {
      const res = await api(`/api/audio?name=${encodeURIComponent(f.name)}`, {
        method: "POST",
        body: f,
        signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
      });
      const name = base(res.saved);
      added.push(name);
      if (res.rate && res.rate !== RATE) checks.push(`${name}: ${res.rate / 1000} kHz, may play off-speed; use 48 kHz`);
    } catch (err) {
      const e = err as Error;
      checks.push(`${f.name}: ${e.name === "TimeoutError" ? "no answer" : e.message}`);
    }
  }
  if (skipped.length === 1) checks.push(`${skipped[0].name} isn't a sound file`);
  else if (skipped.length > 1) checks.push(`${skipped.length} files aren't sound files`);

  if (added.length === 0) {
    say("error", "Not added", some(checks, " · "));
    return;
  }
  const title =
    added.length < files.length
      ? `Added ${added.length} of ${files.length} to audio`
      : added.length === 1
        ? "Added to audio"
        : `Added ${added.length} files to audio`;
  if (checks.length) say("warn", title, some(checks, " · "));
  else say("ok", title, some(added, ", "));
}

function setupDrop() {
  let depth = 0;
  const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  window.addEventListener("dragenter", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (depth++ === 0) emit({ kind: "drag", on: true });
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
      emit({ kind: "drag", on: false });
    }
  });
  window.addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    emit({ kind: "drag", on: false });
    add([...(e.dataTransfer?.files || [])]).catch((err) => console.error("grey-area face: drop:", err));
  });
}

api("/api/info")
  .then((info) => {
    if (info.audio) setupDrop();
  })
  .catch(() => { /* a plain static server: no dropping */ });
