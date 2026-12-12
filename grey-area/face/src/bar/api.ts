// api.ts - the face server's calls the control bar uses (grey-area/mac/face-server.py).
// With any other static server (or later the web version) /api/info doesn't answer, and the
// bar shows only what works without it.

const HEADERS = { "X-Grey-Area": "1" };

export interface Info {
  /** the face server is there at all (dropping sound files; a restart waits for it to go and come back) */
  audio: boolean;
  /** folders can be opened in Finder (macOS) */
  open: boolean;
  grid: boolean;
  arc: boolean;
  /** Grey Area can be restarted from the page (started by run-norns-mac.sh) */
  restart: boolean;
  /** this run's input (macOS's sound input) on or off, or null when there is no Mac audio to change */
  mic: "on" | "off" | null;
  /** the device GA_JACK_DEVICE names, used for input and output instead of Sound settings' input, or null */
  device: string | null;
  /** maiden's URL, or null when it isn't built */
  maiden: string | null;
  /** norns b can be started and stopped from the page (/api/norns; needs the run script) */
  norns: boolean;
}

export const NO_SERVER: Info = {
  audio: false,
  open: false,
  grid: false,
  arc: false,
  restart: false,
  mic: null,
  device: null,
  maiden: null,
  norns: false,
};

export async function getInfo(): Promise<Info> {
  try {
    const r = await fetch("/api/info", { headers: HEADERS, cache: "no-store" });
    if (!r.ok) return NO_SERVER;
    return { ...NO_SERVER, ...(await r.json()) };
  } catch {
    return NO_SERVER;
  }
}

/** a POST to the face server; resolves false when it didn't work */
export async function post(path: string): Promise<boolean> {
  try {
    const r = await fetch(path, { method: "POST", headers: HEADERS });
    return r.ok;
  } catch {
    return false;
  }
}
