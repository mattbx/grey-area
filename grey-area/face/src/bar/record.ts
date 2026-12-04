// record.ts - records the screen as an animated GIF or a video, framed like a screenshot (the
// screen in its glass margin, or the whole norns: frame.ts), and saves it when stopped. Plain
// TypeScript: the control bar only starts and stops it.
//
// GIF: every frame the screen draws is kept (as palette indices, 8 KB each) with its time, and
// the GIF is made when the recording stops (gif.ts), so it plays at the script's own frame
// rate, up to 50 frames a second. Video: the browser's MediaRecorder records a canvas the
// screen is drawn into, MP4 where the browser can (Chrome, Safari), else WebM (Firefox).

import { onScreenFrame, screenCanvas, screenPixels } from "@/face";
import { W, H } from "@/light";
import { encodeGif, gifTiming, indexFrame, type IndexedFrame } from "./gif";
import { canvasFor, download, drawScreen, layout, SCALE, type FrameKind, type Layout } from "./frame";

/** a recording stops by itself after this long: a GIF grows by a few hundred KB a second */
export const MAX_MS = 30_000;

export type RecordFormat = "gif" | "video";

export interface VideoType {
  mime: string;
  ext: "mp4" | "webm";
  label: "MP4" | "WebM";
}

// H.264 in MP4 first: QuickTime, GitHub and most editors play it
const VIDEO_TYPES: VideoType[] = [
  { mime: "video/mp4;codecs=avc1.42E01F", ext: "mp4", label: "MP4" },
  { mime: "video/mp4;codecs=avc1", ext: "mp4", label: "MP4" },
  { mime: "video/mp4", ext: "mp4", label: "MP4" },
  { mime: "video/webm;codecs=vp9", ext: "webm", label: "WebM" },
  { mime: "video/webm", ext: "webm", label: "WebM" },
];

/** the video this browser can record, or null if it can't record a canvas at all */
export function videoType(): VideoType | null {
  if (typeof MediaRecorder === "undefined" || !("captureStream" in HTMLCanvasElement.prototype)) return null;
  return VIDEO_TYPES.find((t) => MediaRecorder.isTypeSupported(t.mime)) ?? null;
}

export interface Recording {
  format: RecordFormat;
  /** performance.now() when it started */
  started: number;
  /** stops, makes the file and hands it to the browser to save */
  stop(): Promise<void>;
}

function recordGif(l: Layout): Recording {
  const started = performance.now();
  const times: number[] = [];
  const frames: IndexedFrame[] = [];
  // the screen sends a frame only when it changes, so the first is what it shows now (black
  // before the first frame); a frame the same as the one before only lengthens it
  const prev = new Uint8ClampedArray(W * H * 4);
  const add = (rgba: Uint8ClampedArray, t: number) => {
    times.push(t);
    frames.push(indexFrame(rgba));
    prev.set(rgba);
  };
  add(screenPixels() ?? prev, 0);
  const off = onScreenFrame((rgba) => {
    const t = performance.now() - started;
    if (t > MAX_MS) return;
    for (let i = 0; i < rgba.length; i++) {
      if (rgba[i] !== prev[i]) {
        add(rgba, t);
        return;
      }
    }
  });
  return {
    format: "gif",
    started,
    async stop() {
      off();
      const end = Math.min(performance.now() - started, MAX_MS);
      const back = canvasFor(l).getContext("2d", { willReadFrequently: true });
      if (!back) return;
      const bg = back.getImageData(0, 0, l.w, l.h).data;
      const bytes = await encodeGif(frames, gifTiming(times, end), W, H, SCALE, l, bg);
      download(new Blob([bytes], { type: "image/gif" }), "gif");
    },
  };
}

function recordVideo(type: VideoType, screen: HTMLCanvasElement, l: Layout): Recording {
  const started = performance.now();
  // the black skin's sizes are even (550 x 284, the norns 1260 x 824), as H.264 needs
  const out = canvasFor(l);
  // the background never changes and the screen covers its own place, so only it is drawn
  const draw = () => drawScreen(out, screen, l);
  draw();
  // the stream takes a frame each time the canvas is drawn. A still screen draws nothing, so
  // it is drawn again now and then too: otherwise the video's last frame would end where the
  // screen last changed, not where the recording stopped
  const off = onScreenFrame(draw);
  const beat = setInterval(draw, 200);
  const stream = out.captureStream();
  // a high rate for a small picture keeps the pixels sharp: at most 30 MB for 30 s, far less
  // while the screen is still
  const rec = new MediaRecorder(stream, { mimeType: type.mime, videoBitsPerSecond: 8_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
  rec.start(1000);
  return {
    format: "video",
    started,
    stop() {
      off();
      clearInterval(beat);
      draw();
      return new Promise<void>((resolve) => {
        rec.onstop = () => {
          for (const t of stream.getTracks()) t.stop();
          if (chunks.length) download(new Blob(chunks, { type: type.mime.split(";")[0] }), type.ext);
          resolve();
        };
        rec.stop();
      });
    },
  };
}

/** starts recording; null if there is no screen yet, or the browser can't record video */
export async function startRecording(format: RecordFormat, kind: FrameKind): Promise<Recording | null> {
  const screen = screenCanvas();
  if (!screen) return null;
  const l = await layout(kind);
  if (format === "gif") return recordGif(l);
  const type = videoType();
  return type ? recordVideo(type, screen, l) : null;
}
