// gifenc ships no types: just the part gif.ts uses (https://github.com/mattdesl/gifenc)
declare module "gifenc" {
  interface FrameOptions {
    palette?: [number, number, number][];
    colorDepth?: number;
    /** in ms; written as hundredths of a second */
    delay?: number;
    /** 0 loops forever, -1 plays once */
    repeat?: number;
  }
  interface Encoder {
    writeFrame(index: Uint8Array, width: number, height: number, opts?: FrameOptions): void;
    finish(): void;
    bytes(): Uint8Array;
    /** the bytes so far, not copied: writing into it changes the GIF */
    bytesView(): Uint8Array;
  }
  export function quantize(rgba: Uint8Array | Uint8ClampedArray, maxColors: number): [number, number, number][];
  export function applyPalette(rgba: Uint8Array | Uint8ClampedArray, palette: [number, number, number][]): Uint8Array;
  export function GIFEncoder(opts?: { initialCapacity?: number; auto?: boolean }): Encoder;
}
