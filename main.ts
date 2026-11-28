// Squeeze screenshots into the smallest PNG. Node 22, no dependencies.
//
// The input is one screenshot of 1280x720, RGBA, held as a stored (uncompressed) PNG. This program
// decodes the pixels, then writes the same pixels back as the smallest PNG it can find among a fixed
// set of encodes: the colour type that carries every sample (RGBA, grey, grey and alpha, palette, RGB),
// each of a few row filters, and a few zlib settings. It keeps the smallest result. It reads no clock
// and no random source, so the same input always writes the same bytes (the harness runs it twice).
import { deflateSync, inflateSync } from 'node:zlib';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const IN = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const SIGNATURE = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

const CRC = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(b: Uint8Array, s = 0, e = b.length): number {
  let c = -1;
  for (let i = s; i < e; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out, 4, 8 + data.length));
  return out;
}

function pngOf(parts: [string, Uint8Array][]): Uint8Array {
  let size = 8;
  for (const [, d] of parts) size += 12 + d.length;
  const out = new Uint8Array(size);
  out.set(SIGNATURE, 0);
  let at = 8;
  for (const [t, d] of parts) {
    out.set(chunk(t, d), at);
    at += 12 + d.length;
  }
  return out;
}

function ihdr(w: number, h: number, ct: number): Uint8Array {
  const d = new Uint8Array(13);
  const v = new DataView(d.buffer);
  v.setUint32(0, w);
  v.setUint32(4, h);
  d[8] = 8; // bit depth
  d[9] = ct;
  d[10] = 0; // compression
  d[11] = 0; // filter method
  d[12] = 0; // no interlace
  return d;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

type Img = { w: number; h: number; rgba: Uint8Array };

/** Decode one of the accepted PNGs into straight RGBA (8 bits a channel). */
function decode(input: Uint8Array): Img {
  for (let i = 0; i < 8; i++) if (input[i] !== SIGNATURE[i]) throw new Error('bad signature');
  let at = 8;
  let w = 0;
  let h = 0;
  let ct = 6;
  let plte: Uint8Array | null = null;
  let trns: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  while (at + 12 <= input.length) {
    const len = (input[at] << 24) | (input[at + 1] << 16) | (input[at + 2] << 8) | input[at + 3];
    const type = String.fromCharCode(input[at + 4], input[at + 5], input[at + 6], input[at + 7]);
    const data = input.subarray(at + 8, at + 8 + len);
    if (type === 'IHDR') {
      w = (data[0] << 24) | (data[1] << 16) | (data[2] << 8) | data[3];
      h = (data[4] << 24) | (data[5] << 16) | (data[6] << 8) | data[7];
      ct = data[9];
    } else if (type === 'PLTE') plte = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    at += 12 + len;
  }
  if (!w || !h || !idat.length) throw new Error('truncated PNG');
  let total = 0;
  for (const d of idat) total += d.length;
  const z = new Uint8Array(total);
  let zp = 0;
  for (const d of idat) {
    z.set(d, zp);
    zp += d.length;
  }
  const raw = new Uint8Array(inflateSync(z));
  const bpp = CHANNELS[ct];
  const stride = w * bpp;
  const rgba = new Uint8Array(w * h * 4);
  let prev = new Uint8Array(stride);
  let rawPos = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[rawPos++];
    const cur = new Uint8Array(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let v = raw[rawPos + x];
      if (f === 1) v = (v + a) & 0xff;
      else if (f === 2) v = (v + b) & 0xff;
      else if (f === 3) v = (v + ((a + b) >> 1)) & 0xff;
      else if (f === 4) v = (v + paeth(a, b, c)) & 0xff;
      cur[x] = v;
    }
    rawPos += stride;
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const p = x * bpp;
      if (ct === 6) {
        rgba[o] = cur[p];
        rgba[o + 1] = cur[p + 1];
        rgba[o + 2] = cur[p + 2];
        rgba[o + 3] = cur[p + 3];
      } else if (ct === 2) {
        rgba[o] = cur[p];
        rgba[o + 1] = cur[p + 1];
        rgba[o + 2] = cur[p + 2];
        rgba[o + 3] = 255;
      } else if (ct === 0) {
        rgba[o] = rgba[o + 1] = rgba[o + 2] = cur[p];
        rgba[o + 3] = 255;
      } else if (ct === 4) {
        rgba[o] = rgba[o + 1] = rgba[o + 2] = cur[p];
        rgba[o + 3] = cur[p + 1];
      } else if (ct === 3 && plte) {
        const i = cur[p];
        rgba[o] = plte[i * 3];
        rgba[o + 1] = plte[i * 3 + 1];
        rgba[o + 2] = plte[i * 3 + 2];
        rgba[o + 3] = trns && i < trns.length ? trns[i] : 255;
      }
    }
    prev = cur;
  }
  return { w, h, rgba };
}

/** Filter every row of `samples` (bit depth 8, `bpp` bytes a pixel) with one PNG filter (0..4). */
function filterRows(samples: Uint8Array, w: number, h: number, bpp: number, mode: number): Uint8Array {
  const stride = w * bpp;
  const out = new Uint8Array((stride + 1) * h);
  const prev = new Uint8Array(stride);
  let outPos = 0;
  for (let y = 0; y < h; y++) {
    const base = y * stride;
    out[outPos++] = mode;
    for (let x = 0; x < stride; x++) {
      const raw = samples[base + x];
      const a = x >= bpp ? samples[base + x - bpp] : 0;
      const b = y > 0 ? prev[x] : 0;
      const c = y > 0 && x >= bpp ? prev[x - bpp] : 0;
      let pred = 0;
      if (mode === 1) pred = a;
      else if (mode === 2) pred = b;
      else if (mode === 3) pred = (a + b) >> 1;
      else if (mode === 4) pred = paeth(a, b, c);
      out[outPos + x] = (raw - pred) & 0xff;
    }
    outPos += stride;
    prev.set(samples.subarray(base, base + stride));
  }
  return out;
}

/** One colour-type representation of the image: samples to filter/squeeze and the chunks that name it. */
type Rep = { tag: string; ct: number; bpp: number; samples: Uint8Array; plte: Uint8Array | null; trns: Uint8Array | null };

/** zlib settings tried on the winning representation. */
const PARAMS: { level: number; memLevel?: number; strategy?: number }[] = [{ level: 9 }];
const MODES = [0, 2, 4];

function pngFrom(filtered: Uint8Array, w: number, h: number, rep: Rep, p: (typeof PARAMS)[number]): Uint8Array {
  const comp = deflateSync(filtered, p);
  const parts: [string, Uint8Array][] = [['IHDR', ihdr(w, h, rep.ct)]];
  if (rep.plte) parts.push(['PLTE', rep.plte]);
  if (rep.trns) parts.push(['tRNS', rep.trns]);
  parts.push(['IDAT', new Uint8Array(comp)]);
  parts.push(['IEND', new Uint8Array(0)]);
  return pngOf(parts);
}

/** The image's distinct RGBA values in first-appearance order, or null when it holds more than 256. */
function paletteKeys(rgba: Uint8Array, n: number): number[] | null {
  const seen = new Set<number>();
  const keys: number[] = [];
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const key = ((rgba[o] << 24) | (rgba[o + 1] << 16) | (rgba[o + 2] << 8) | rgba[o + 3]) >>> 0;
    if (!seen.has(key)) {
      if (keys.length >= 256) return null;
      seen.add(key);
      keys.push(key);
    }
  }
  return keys;
}

/** Encode one image to the smallest PNG among a bounded set of candidates. Work is fixed, not timed. */
function encode(img: Img): Uint8Array {
  const { w, h, rgba } = img;
  const n = w * h;
  let opaque = true;
  let grey = true;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    if (rgba[o + 3] !== 255) opaque = false;
    if (rgba[o] !== rgba[o + 1] || rgba[o] !== rgba[o + 2]) grey = false;
    if (!opaque && !grey) break;
  }

  const reps: Rep[] = [];
  reps.push({ tag: 'rgba', ct: 6, bpp: 4, samples: rgba, plte: null, trns: null });

  if (grey) {
    // grey (type 0) or grey and alpha (type 4): keeping the values ordered helps gradients filter well.
    const ct = opaque ? 0 : 4;
    const bpp = opaque ? 1 : 2;
    const samples = new Uint8Array(n * bpp);
    for (let i = 0; i < n; i++) {
      samples[i * bpp] = rgba[i * 4];
      if (!opaque) samples[i * bpp + 1] = rgba[i * 4 + 3];
    }
    reps.push({ tag: 'grey' + ct, ct, bpp, samples, plte: null, trns: null });
  }

  const keys = grey ? null : paletteKeys(rgba, n);
  if (keys) {
    // palette (type 3): one index byte replaces four samples on drawn screens
    const rank = new Map<number, number>();
    for (let i = 0; i < keys.length; i++) rank.set(keys[i], i);
    const idx = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      idx[i] = rank.get(((rgba[o] << 24) | (rgba[o + 1] << 16) | (rgba[o + 2] << 8) | rgba[o + 3]) >>> 0)!;
    }
    const k = keys.length;
    const plte = new Uint8Array(k * 3);
    const alphas = new Uint8Array(k);
    for (let i = 0; i < k; i++) {
      const v = keys[i];
      plte[i * 3] = (v >>> 24) & 0xff;
      plte[i * 3 + 1] = (v >>> 16) & 0xff;
      plte[i * 3 + 2] = (v >>> 8) & 0xff;
      alphas[i] = v & 0xff;
    }
    let last = -1;
    for (let i = 0; i < k; i++) if (alphas[i] !== 255) last = i;
    reps.push({ tag: 'pal', ct: 3, bpp: 1, samples: idx, plte, trns: last >= 0 ? alphas.subarray(0, last + 1) : null });
  } else if (opaque && !grey) {
    // RGB (type 2): drop the constant alpha channel
    const samples = new Uint8Array(n * 3);
    for (let i = 0; i < n; i++) {
      samples[i * 3] = rgba[i * 4];
      samples[i * 3 + 1] = rgba[i * 4 + 1];
      samples[i * 3 + 2] = rgba[i * 4 + 2];
    }
    reps.push({ tag: 'rgb', ct: 2, bpp: 3, samples, plte: null, trns: null });
  }

  let best: { png: Uint8Array; filtered: Uint8Array; rep: Rep } | null = null;
  for (const rep of reps) {
    for (const mode of MODES) {
      const filtered = filterRows(rep.samples, w, h, rep.bpp, mode);
      const png = pngFrom(filtered, w, h, rep, PARAMS[0]);
      if (!best || png.length < best.png.length) best = { png, filtered, rep };
    }
  }
  for (let i = 1; i < PARAMS.length; i++) {
    const png = pngFrom(best!.filtered, w, h, best!.rep, PARAMS[i]);
    if (png.length < best!.png.length) best = { png, filtered: best!.filtered, rep: best!.rep };
  }
  process.stderr.write(`  ${best!.rep.tag} ${best!.png.length}B\n`);
  return best!.png;
}

for (const id of readdirSync(IN).sort()) {
  const img = decode(new Uint8Array(readFileSync(join(IN, id, 'image.png'))));
  const png = encode(img);
  mkdirSync(join(OUT, id), { recursive: true });
  writeFileSync(join(OUT, id, 'image.png'), png);
}