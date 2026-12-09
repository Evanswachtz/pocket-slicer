/* ============================================================
   Pocket Slicer engine: file reading, DICOM → NIfTI, the test
   phantom, segmentation helpers, surface mesh and STL writer.
   No React here; App.jsx calls these.
   ============================================================ */
import dicomParser from "dicom-parser";
import JSZip from "jszip";
import { ZipReader, BlobReader, Uint8ArrayWriter, configure } from "@zip.js/zip.js";
import { Decoder as LosslessDecoder } from "jpeg-lossless-decoder-js";

configure({ useWebWorkers: false });

export { JSZip };

/* ---------- NIfTI-1 writer (int16 or float32, sform) ---------- */
export function makeNifti(data, dims, pix, srow) {
  const buf = new ArrayBuffer(352 + data.byteLength), dv = new DataView(buf);
  dv.setInt32(0, 348, true);
  [3, dims[0], dims[1], dims[2], 1, 1, 1, 1].forEach((v, i) => dv.setInt16(40 + 2 * i, v, true));
  const f32 = data instanceof Float32Array;
  dv.setInt16(70, f32 ? 16 : 4, true); dv.setInt16(72, f32 ? 32 : 16, true);
  [1, pix[0], pix[1], pix[2], 1, 1, 1, 1].forEach((v, i) => dv.setFloat32(76 + 4 * i, v, true));
  dv.setFloat32(108, 352, true); dv.setFloat32(112, 1, true); dv.setFloat32(116, 0, true);
  dv.setUint8(123, 10); dv.setInt16(252, 0, true); dv.setInt16(254, 1, true);
  srow.forEach((row, r) => row.forEach((v, c) => dv.setFloat32(280 + 16 * r + 4 * c, v, true)));
  [0x6e, 0x2b, 0x31, 0].forEach((b, i) => dv.setUint8(344 + i, b));
  new (f32 ? Float32Array : Int16Array)(buf, 352).set(data);
  return buf;
}

/* Changes the slice spacing of a NIfTI-1 file we made, without copying the voxels. */
export async function respaceNifti(file, ratio) {
  const h = await file.slice(0, 352).arrayBuffer(), dv = new DataView(h);
  if (dv.getInt32(0, true) !== 348) throw new Error("Not a NIfTI-1 file.");
  dv.setFloat32(76 + 12, dv.getFloat32(76 + 12, true) * ratio, true);
  for (let r = 0; r < 3; r++) dv.setFloat32(280 + 16 * r + 8, dv.getFloat32(280 + 16 * r + 8, true) * ratio, true);
  return new File([h, file.slice(352)], file.name);
}

/* ---------- Synthetic test phantom (made up, not patient data) ---------- */
export function phantom() {
  const X = 168, Y = 168, Z = 150, d = new Int16Array(X * Y * Z);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) - 0.5;
  for (let k = 0; k < Z; k++) {
    const z = k - 75;
    for (let j = 0; j < Y; j++) {
      const y = j - 84;
      for (let i = 0; i < X; i++) {
        const x = i - 84;
        let v = -1000;
        const hz = z - 12, h = (x / 66) ** 2 + (y / 78) ** 2 + (hz / 72) ** 2;
        const face = (x / 56) ** 2 + ((y - 8) / 70) ** 2 + ((z + 40) / 42) ** 2;
        if (h < 1 || face < 1) v = 40;
        const inner = (x / 58) ** 2 + (y / 70) ** 2 + (hz / 64) ** 2;
        if (h < 0.93 && hz > -30) v = inner < 1 ? 32 : 1150 + 250 * Math.sin(i * 0.3) * Math.cos(k * 0.2);
        for (const sx of [-27, 27]) if ((x - sx) ** 2 + (y - 50) ** 2 + (z + 8) ** 2 < 180) v = -90;
        const ry = y - 8, rr = Math.hypot(x, ry);
        if (ry > 0 && z > -66 && z < -50 && rr > 34 && rr < 46) v = 1500; // lower jaw arch
        if (ry > 0 && z > -34 && z < -26 && rr < 46) v = 1300; // upper jaw plate
        if (ry > 2 && z >= -50 && z <= -34 && rr > 37 && rr < 45 && Math.sin(Math.atan2(ry, x) * 16) > -0.2) v = 2400; // teeth
        if (x ** 2 + (y + 36) ** 2 < 150 && z < -20 && (z + 200) % 14 > 2) v = 750; // spine
        if (x ** 2 + (y + 12) ** 2 < 60 && z < -18 && z > -75) v = -1000; // airway
        d[i + X * (j + Y * k)] = v + (v > -1000 ? rnd() * 40 : rnd() * 10);
      }
    }
  }
  return new File([makeNifti(d, [X, Y, Z], [1, 1, 1], [[1, 0, 0, -84], [0, 1, 0, -84], [0, 0, 1, -75]])], "phantom.nii");
}

/* ---------- Memory budget ----------
   iOS kills a tab at roughly 1.5 GB. NiiVue keeps the volume on the CPU and the GPU plus a
   4-byte gradient texture for 3D, so we cap the voxel count and downsample bigger scans. */
export function voxelBudget(low = false) {
  if (typeof navigator === "undefined") return 192e6;
  const touch = navigator.maxTouchPoints > 0, small = Math.min(screen.width, screen.height) < 1100;
  const b = touch && small ? 32e6 : touch ? 64e6 : 192e6;
  return low ? b / 2.5 : b;
}

/* ---------- Crash notes: if iOS kills the tab, the next launch can say where it died ---------- */
const CRUMB = "pocket-slicer-crumb";
let crumbBase = {};
export function crumb(stage, extra) {
  try {
    if (stage === null) { localStorage.removeItem(CRUMB); crumbBase = {}; return; }
    if (extra) crumbBase = { ...crumbBase, ...extra };
    localStorage.setItem(CRUMB, JSON.stringify({ ...crumbBase, stage, t: Date.now() }));
  } catch { /* storage unavailable */ }
}
export function lastCrumb() {
  try { const c = JSON.parse(localStorage.getItem(CRUMB) || "null"); localStorage.removeItem(CRUMB); return c && Date.now() - c.t < 864e5 ? c : null; }
  catch { return null; }
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const factorFor = (n, budget) => (n > budget ? Math.ceil(Math.cbrt(n / budget) - 1e-9) : 1);

/* A source reads byte ranges without loading the whole file when it can. */
function fileSource(f) {
  return { name: f.name, size: f.size, read: (a, b) => f.slice(a, b).arrayBuffer(), all: () => f.arrayBuffer(), drop() {} };
}
function zipSource(e, outer, budget) {
  if (e.compressionMethod === 0 && !e.encrypted) {
    let start = null;
    const base = async () => { if (start === null) { const h = new DataView(await outer.slice(e.offset, e.offset + 30).arrayBuffer()); start = e.offset + 30 + h.getUint16(26, true) + h.getUint16(28, true); } return start; };
    return { name: e.filename, size: e.uncompressedSize, read: async (a, b) => { const o = await base(); return outer.slice(o + a, o + b).arrayBuffer(); }, all: async () => { const o = await base(); return outer.slice(o, o + e.uncompressedSize).arrayBuffer(); }, drop() {} };
  }
  if (e.uncompressedSize > 48e6) { // big compressed entry: never hold it whole, decompress it as a stream instead
    const open = () => { const ts = new TransformStream(); e.getData(ts.writable).catch(() => {}); return streamReader(ts.readable); };
    return { name: e.filename, size: e.uncompressedSize, streaming: true, open, drop() {} };
  }
  let cache = null;
  const all = async () => { const u = await e.getData(new Uint8ArrayWriter()); return u.byteOffset === 0 && u.byteLength === u.buffer.byteLength ? u.buffer : u.slice().buffer; };
  return { name: e.filename, size: e.uncompressedSize, all, read: async (a, b) => { if (!cache) cache = await all(); return cache.slice(a, b); }, drop() { cache = null; } };
}

/* Sequential reader over a ReadableStream: take(n) bytes, skip(n), or peek at the end. */
function streamReader(stream) {
  const rd = stream.getReader();
  let left = new Uint8Array(0), done = false;
  const fill = async () => { if (left.length || done) return; const r = await rd.read(); if (r.done) done = true; else left = r.value; };
  return {
    async take(n, soft = false) {
      const out = new Uint8Array(n); let w = 0;
      while (w < n) {
        await fill();
        if (!left.length) { if (soft) return out.subarray(0, w); throw new Error("The file ended early."); }
        const k = Math.min(n - w, left.length); out.set(left.subarray(0, k), w); w += k; left = left.subarray(k);
      }
      return out;
    },
    async skip(n) { while (n > 0) { await fill(); if (!left.length) return; const k = Math.min(n, left.length); left = left.subarray(k); n -= k; } },
    cancel() { try { rd.cancel(); } catch {} },
  };
}

/* ---------- DICOM: header pass, then slice-by-slice pixel pass ---------- */
const TS_OK = ["1.2.840.10008.1.2", "1.2.840.10008.1.2.1"];
const TS_CODEC = {
  "1.2.840.10008.1.2.4.90": "j2k", "1.2.840.10008.1.2.4.91": "j2k", "1.2.840.10008.1.2.4.201": "j2k", "1.2.840.10008.1.2.4.202": "j2k", "1.2.840.10008.1.2.4.203": "j2k",
  "1.2.840.10008.1.2.4.80": "jls", "1.2.840.10008.1.2.4.81": "jls",
  "1.2.840.10008.1.2.4.50": "jpeg8",
  "1.2.840.10008.1.2.4.57": "jll", "1.2.840.10008.1.2.4.70": "jll",
  "1.2.840.10008.1.2.5": "rle",
};
const CODEC_NAME = { j2k: "JPEG 2000", jls: "JPEG-LS", jpeg8: "JPEG", jll: "JPEG Lossless", rle: "RLE" };

/* Encapsulated pixel data: walk the items after (7FE0,0010) and map fragments to frames. */
async function fragments(src, buf, start, frames) {
  const view = buf ? new DataView(buf) : null;
  const head = async (pos) => (view && pos + 8 <= buf.byteLength ? view : new DataView(await src.read(pos, pos + 8)));
  const at = (dv, pos) => (dv === view ? pos : 0);
  let pos = start, bot = null, firstFrag = 0; const frags = [];
  for (let guard = 0; guard < 1e6 && pos + 8 <= src.size; guard++) {
    const dv = await head(pos), o = at(dv, pos);
    const g = dv.getUint16(o, true), el = dv.getUint16(o + 2, true), len = dv.getUint32(o + 4, true);
    if (g !== 0xfffe || el === 0xe0dd) break;
    if (el !== 0xe000) throw new Error("Unexpected data inside the compressed pixel data.");
    if (bot === null) {
      bot = [];
      if (len) { const b = view && pos + 8 + len <= buf.byteLength ? new DataView(buf, pos + 8, len) : new DataView(await src.read(pos + 8, pos + 8 + len)); for (let i = 0; i < len; i += 4) bot.push(b.getUint32(i, true)); }
      pos += 8 + len; firstFrag = pos; continue;
    }
    frags.push({ off: pos + 8, len, rel: pos - firstFrag });
    pos += 8 + len;
  }
  if (frags.length === frames) return frags.map((f) => [f]);
  if (frames === 1) return [frags];
  if (bot && bot.length === frames) return bot.map((b, i) => frags.filter((f) => f.rel >= b && (i + 1 === frames || f.rel < bot[i + 1])));
  throw new Error(`Can't match ${frags.length} compressed fragments to ${frames} frames.`);
}

/* Decoders load on first use from codecs/ (pure JavaScript builds, no WebAssembly). */
const CODEC_FILES = { j2k: ["openjpegjs_decode.js", "OpenJPEGJS", "J2KDecoder"], jls: ["charlsjs_decode.js", "CharLS", "JpegLSDecoder"], jpeg8: ["libjpegturbojs_decode.js", "libjpegturbojs_decode", "JPEGDecoder"] };
const codecs = {};
const loadScript = (url) => new Promise((res, rej) => { const el = document.createElement("script"); el.src = url; el.onload = res; el.onerror = () => rej(new Error("Could not load the " + url.split("/").pop() + " decoder.")); document.head.appendChild(el); });
function rleDecode(bytes, m, np) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), ns = dv.getUint32(0, true), bps = m.bits / 8, out = new Uint8Array(np * bps);
  for (let sg = 0; sg < ns; sg++) {
    const end = sg + 1 < ns ? dv.getUint32(8 + 4 * sg, true) : bytes.length, bi = bps - 1 - sg;
    let p = dv.getUint32(4 + 4 * sg, true), o = 0;
    while (p < end && o < np) {
      const n = (bytes[p++] << 24) >> 24;
      if (n >= 0) for (let k = 0; k <= n && o < np; k++) out[o++ * bps + bi] = bytes[p++];
      else if (n !== -128) { const v = bytes[p++]; for (let k = 0; k < 1 - n && o < np; k++) out[o++ * bps + bi] = v; }
    }
  }
  return out;
}
async function codec(kind) {
  if (codecs[kind]) return codecs[kind];
  if (kind === "rle") return (codecs[kind] = rleDecode);
  if (kind === "jll") return (codecs[kind] = (bytes, m) => { const out = new LosslessDecoder().decode(bytes.buffer, bytes.byteOffset, bytes.byteLength, m.bits <= 8 ? 1 : 2); return new Uint8Array(out.buffer, out.byteOffset, out.byteLength); });
  const [file, glob, cls] = CODEC_FILES[kind];
  if (!window[glob]) await loadScript("codecs/" + file);
  const M = await window[glob](), dec = new M[cls]();
  return (codecs[kind] = (bytes) => { dec.getEncodedBuffer(bytes.length).set(bytes); dec.decode(); return dec.getDecodedBuffer().slice(); });
}
const nums = (ds, tag) => { const s = ds && ds.string(tag); return s ? s.split("\\").map(Number) : null; };
const seqDs = (ds, seq, sub, idx) => {
  try { const it = ds.elements[seq].items[idx || 0].dataSet; return sub ? it.elements[sub].items[0].dataSet : it; }
  catch { return null; }
};
async function dicomHeader(src) {
  let len = src.size <= 16e6 ? src.size : 4e6;
  if (src.streaming) len = Math.min(src.size, 16e6);
  for (;;) {
    let buf;
    if (src.streaming) { const r = src.open(); buf = (await r.take(len, true)).buffer; r.cancel(); }
    else buf = len >= src.size ? await src.all() : await src.read(0, len);
    let ds;
    try { ds = dicomParser.parseDicom(new Uint8Array(buf), { untilTag: "x7fe00010" }); }
    catch (e) { if (len >= src.size || /DICM/.test(String(e)) || src.streaming) return null; len = Math.min(src.size, len * 4); continue; }
    const px = ds.elements.x7fe00010;
    if (!px) return null;
    const ts = (ds.string("x00020010") || "1.2.840.10008.1.2.1").trim();
    const kind = TS_OK.includes(ts) ? null : TS_CODEC[ts];
    if (!TS_OK.includes(ts) && !kind) return { compressed: true, ts };
    const sg = seqDs(ds, "x52009229"), rs = seqDs(sg, "x00289145"), pm = seqDs(sg, "x00289110");
    const frames = parseInt(ds.string("x00280008") || "1", 10) || 1;
    const ipps = [];
    for (let f = 0; f < frames; f++) ipps.push(frames > 1 ? nums(seqDs(ds, "x52009230", "x00209113", f), "x00200032") : nums(ds, "x00200032"));
    const frags = kind && !src.streaming ? await fragments(src, buf, px.dataOffset, frames) : null;
    return {
      src, frames, ipps, pxOff: px.dataOffset, kind, frags,
      uid: ds.string("x0020000e") || "one",
      rows: ds.uint16("x00280010"), cols: ds.uint16("x00280011"),
      bits: ds.uint16("x00280100") || 16, signed: ds.uint16("x00280103") === 1,
      slope: parseFloat(ds.string("x00281053") || rs?.string("x00281053") || "1") || 1,
      inter: parseFloat(ds.string("x00281052") || rs?.string("x00281052") || "0") || 0,
      iop: nums(ds, "x00200037") || nums(seqDs(sg, "x00209116"), "x00200037"),
      ps: nums(ds, "x00280030") || nums(pm, "x00280030"),
      ...(() => { const pf = seqDs(seqDs(ds, "x52009230"), "x00289110"), g = (t) => parseFloat(ds.string(t) || pm?.string(t) || pf?.string(t) || "0") || 0;
        return { sbs: g("x00180088"), thk: g("x00180050"), loc: parseFloat(ds.string("x00201041") || "NaN") }; })(),
      inst: parseInt(ds.string("x00200013") || "0", 10) || 0,
      label: (ds.string("x0008103e") || ds.string("x00080060") || "DICOM series").trim(),
    };
  }
}
/* Averages full-resolution frames into the downsampled volume; each output slice is written once all its frames arrived. */
function makeAcc(cols, rows, Z, F) {
  const ox = Math.ceil(cols / F), oy = Math.ceil(rows / F), oz = Math.ceil(Z / F), op = ox * oy;
  const vol = new Int16Array(op * oz), pending = new Map();
  const xi = new Int32Array(cols); for (let i = 0; i < cols; i++) xi[i] = (i / F) | 0;
  return {
    ox, oy, oz, vol,
    add(rank, p, m) {
      const kz = (rank / F) | 0, need = Math.min(F, Z - kz * F);
      let b = pending.get(kz);
      if (!b) { b = { acc: new Float32Array(op), cnt: new Uint16Array(op), n: 0 }; pending.set(kz, b); }
      const { acc, cnt } = b;
      for (let j = 0; j < rows; j++) {
        const row = ((j / F) | 0) * ox, base = j * cols;
        for (let i = 0; i < cols; i++) { const o = row + xi[i]; acc[o] += p[base + i] * m.slope + m.inter; cnt[o]++; }
      }
      if (++b.n === need) {
        for (let i = 0; i < op; i++) { const v = cnt[i] ? Math.round(acc[i] / cnt[i]) : 0; vol[kz * op + i] = v < -32768 ? -32768 : v > 32767 ? 32767 : v; }
        pending.delete(kz);
      }
    },
  };
}
async function toPixels(m, enc, np) {
  let raw;
  if (m.kind) {
    let out = (await codec(m.kind))(enc, m, np);
    if (out.byteOffset % 2) out = out.slice();
    raw = out.buffer.byteLength === out.byteLength ? out.buffer : out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
  } else raw = enc.byteOffset % 2 ? enc.slice().buffer : enc.buffer.slice(enc.byteOffset, enc.byteOffset + enc.byteLength);
  return m.bits === 8 ? new Uint8Array(raw, 0, np) : m.signed ? new Int16Array(raw, 0, np) : new Uint16Array(raw, 0, np);
}
/* Reads every frame of a streamed (compressed-zip) DICOM in file order. */
async function streamFrames(m, np, onFrame) {
  const r = m.src.open();
  try {
    await r.skip(m.pxOff);
    if (!m.kind) { const bytes = m.bits / 8; for (let f = 0; f < m.frames; f++) await onFrame(f, await r.take(np * bytes)); return; }
    let bot = null, frame = 0, rel = 0, parts = [];
    const emit = async () => { if (!parts.length) return; const tot = parts.reduce((t, q) => t + q.length, 0), enc = new Uint8Array(tot); let w = 0; for (const q of parts) { enc.set(q, w); w += q.length; } parts = []; await onFrame(frame++, enc); };
    for (;;) {
      const h = await r.take(8, true); if (h.length < 8) break;
      const dv = new DataView(h.buffer), g = dv.getUint16(0, true), el = dv.getUint16(2, true), len = dv.getUint32(4, true);
      if (g !== 0xfffe || el !== 0xe000) break;
      const data = await r.take(len);
      if (bot === null) { bot = []; const b = new DataView(data.buffer); for (let i = 0; i + 4 <= len; i += 4) bot.push(b.getUint32(i, true)); continue; }
      if (m.frames > 1 && parts.length && (bot.length === m.frames ? frame + 1 < m.frames && rel >= bot[frame + 1] : true)) await emit();
      parts.push(data); rel += 8 + len;
      if (frame >= m.frames) break;
    }
    await emit();
  } finally { r.cancel(); }
}
async function dicomVolume(metas, budget, progress) {
  const m0 = metas[0], rows = m0.rows, cols = m0.cols, np = rows * cols;
  const iop = m0.iop || [1, 0, 0, 0, 1, 0], ps = m0.ps || [1, 1];
  const r = iop.slice(0, 3), c = iop.slice(3, 6);
  const n = [r[1] * c[2] - r[2] * c[1], r[2] * c[0] - r[0] * c[2], r[0] * c[1] - r[1] * c[0]];
  const sl = [];
  for (const m of metas) {
    if (m.rows !== rows || m.cols !== cols) continue;
    for (let f = 0; f < m.frames; f++) {
      let ipp = m.ipps[f];
      let guessed = false;
      if (!ipp) {
        guessed = true;
        const k = m.frames === 1 && isFinite(m.loc) ? m.loc : (m.frames > 1 ? f : m.inst) * (m.sbs || m.thk || ps[0]);
        if (m.frames === 1 && isFinite(m.loc)) guessed = false;
        ipp = [n[0] * k, n[1] * k, n[2] * k];
      }
      sl.push({ m, f, ipp, guessed, d: ipp[0] * n[0] + ipp[1] * n[1] + ipp[2] * n[2] });
    }
  }
  sl.sort((a, b) => a.d - b.d);
  const Z = sl.length;
  // slice spacing: real positions first, then the spacing tags, else assume cubic voxels (normal for CBCT)
  let dz = 0, zsrc = "";
  if (Z > 1 && !sl[0].guessed && !sl[1].guessed) { dz = Math.abs(sl[Math.min(Z - 1, Math.floor(Z / 2) + 1)].d - sl[Math.floor(Z / 2)].d); zsrc = "slice positions"; }
  if (!(dz > 1e-4) && m0.sbs > 0) { dz = m0.sbs; zsrc = "Spacing Between Slices tag"; }
  if (!(dz > 1e-4) && m0.thk > 0) { dz = m0.thk; zsrc = "Slice Thickness tag"; }
  if (!(dz > 1e-4)) { dz = ps[0]; zsrc = "assumed equal to pixel size"; }
  const F = factorFor(np * Z, budget);
  crumb("reading slices", { series: `${cols}×${rows}×${Z}`, factor: F, codec: (m0.kind ? CODEC_NAME[m0.kind] : "uncompressed") + (m0.src.streaming ? ", streamed from zip" : "") });
  const acc = makeAcc(cols, rows, Z, F);
  let done = 0;
  const step = async () => { if (++done % 16 === 0) { const t = `Reading slice ${done} / ${Z}${F > 1 ? ` · ${F}× smaller` : ""}`; progress(t); crumb(t); await tick(); } };
  // streamed sources go frame by frame in file order; ranks say where each frame lands
  const ranks = new Map();
  sl.forEach((x, k) => { if (x.m.src.streaming) { if (!ranks.has(x.m)) ranks.set(x.m, new Int32Array(x.m.frames).fill(-1)); ranks.get(x.m)[x.f] = k; } });
  for (const [m, rk] of ranks) await streamFrames(m, np, async (f, enc) => { if (f < rk.length && rk[f] >= 0) acc.add(rk[f], await toPixels(m, enc, np), m); await step(); });
  let lastSrc = null;
  for (let k = 0; k < Z; k++) {
    const { m, f } = sl[k];
    if (m.src.streaming) continue;
    if (lastSrc && lastSrc !== m.src) lastSrc.drop();
    lastSrc = m.src;
    let enc;
    if (m.kind) {
      const parts = m.frags[f], tot = parts.reduce((t, q) => t + q.len, 0); enc = new Uint8Array(tot);
      let w = 0; for (const q of parts) { enc.set(new Uint8Array(await m.src.read(q.off, q.off + q.len)), w); w += q.len; }
    } else { const bytes = m.bits / 8, off = m.pxOff + f * np * bytes; enc = new Uint8Array(await m.src.read(off, off + np * bytes)); }
    acc.add(k, await toPixels(m, enc, np), m);
    await step();
  }
  lastSrc && lastSrc.drop();
  const { ox, oy, oz, vol } = acc;
  const dx = ps[1] * F, dy = ps[0] * F, dZ = dz * F, o = sl[0].ipp, h = (F - 1) / 2;
  const col = [[r[0] * dx, c[0] * dy, n[0] * dZ], [r[1] * dx, c[1] * dy, n[1] * dZ], [r[2] * dx, c[2] * dy, n[2] * dZ]];
  const orig = [0, 1, 2].map((a) => o[a] + h * (r[a] * ps[1] + c[a] * ps[0] + n[a] * dz));
  const lps = col.map((row, a) => [...row, orig[a]]);
  const srow = [lps[0].map((v) => -v), lps[1].map((v) => -v), lps[2]]; // LPS → RAS
  return { file: new File([makeNifti(vol, [ox, oy, oz], [dx, dy, dZ], srow)], "dicom-series.nii"), factor: F, full: [cols, rows, Z], z: { dz, src: zsrc, px: ps[0], tags: { positions: !sl[0].guessed, sbs: m0.sbs, thk: m0.thk } } };
}

/* ---------- NIfTI: stream it (gzip too) and downsample when it is over budget ---------- */
function byteReader(file) {
  let stream = file.stream();
  if (/\.gz$/i.test(file.name)) stream = stream.pipeThrough(new DecompressionStream("gzip"));
  return streamReader(stream);
}
const NII_TYPES = { 2: [Uint8Array, 1], 4: [Int16Array, 2], 8: [Int32Array, 4], 16: [Float32Array, 4], 64: [Float64Array, 8], 256: [Int8Array, 1], 512: [Uint16Array, 2], 768: [Uint32Array, 4] };
async function niftiVolume(file, budget, progress) {
  const br = byteReader(file);
  const h = await br.take(348), dv = new DataView(h.buffer);
  if (dv.getInt32(0, true) !== 348) { br.cancel(); return null; } // NIfTI-2 or big-endian: let NiiVue handle it
  const dim = [1, 2, 3].map((i) => dv.getInt16(40 + 2 * i, true)), dt = dv.getInt16(70, true);
  const pix = [1, 2, 3].map((i) => Math.abs(dv.getFloat32(76 + 4 * i, true)) || 1);
  const N = dim[0] * dim[1] * dim[2], T = NII_TYPES[dt];
  if (N <= budget || !T) { br.cancel(); return null; }
  const voxOff = Math.max(352, Math.round(dv.getFloat32(108, true)));
  let sl = dv.getFloat32(112, true), si = dv.getFloat32(116, true);
  if (!isFinite(sl) || sl === 0) { sl = 1; si = 0; } if (!isFinite(si)) si = 0;
  const sform = dv.getInt16(254, true) > 0;
  const S = sform ? [0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => dv.getFloat32(280 + 16 * r + 4 * c, true))) : [[pix[0], 0, 0, 0], [0, pix[1], 0, 0], [0, 0, pix[2], 0]];
  await br.take(voxOff - 348);
  const [X, Y, Z] = dim, F = factorFor(N, budget), ox = Math.ceil(X / F), oy = Math.ceil(Y / F), oz = Math.ceil(Z / F), op = ox * oy;
  const isFloat = dt === 16 || dt === 64;
  const vol = isFloat ? new Float32Array(op * oz) : new Int16Array(op * oz), acc = new Float32Array(op), cnt = new Uint16Array(op);
  const xi = new Int32Array(X); for (let i = 0; i < X; i++) xi[i] = (i / F) | 0;
  const flush = (kz) => { for (let i = 0; i < op; i++) { let v = cnt[i] ? acc[i] / cnt[i] : 0; if (!isFloat) { v = Math.round(v); v = v < -32768 ? -32768 : v > 32767 ? 32767 : v; } vol[kz * op + i] = v; } acc.fill(0); cnt.fill(0); };
  let cur = 0;
  for (let k = 0; k < Z; k++) {
    const kz = (k / F) | 0; if (kz !== cur) { flush(cur); cur = kz; }
    const p = new T[0]((await br.take(X * Y * T[1])).buffer);
    for (let j = 0; j < Y; j++) { const row = ((j / F) | 0) * ox, base = j * X; for (let i = 0; i < X; i++) { const o = row + xi[i]; acc[o] += p[base + i] * sl + si; cnt[o]++; } }
    if (k % 16 === 15) { const t = `Reading slice ${k + 1} / ${Z} · ${F}× smaller`; progress(t); crumb(t); await tick(); }
  }
  flush(cur); br.cancel();
  const srow = S.map((row) => [row[0] * F, row[1] * F, row[2] * F, row[3] + ((F - 1) / 2) * (row[0] + row[1] + row[2])]);
  const name = file.name.replace(/\.nii(\.gz)?$/i, "") + "-small.nii";
  return { file: new File([makeNifti(vol, [ox, oy, oz], pix.map((p) => p * F), srow)], name), factor: F, full: [X, Y, Z] };
}

/* Turns picked files (zip / dcm / nii) into one NIfTI File NiiVue can hold in memory. */
export async function readScan(list, progress, budget = voxelBudget()) {
  crumb("opening files", { files: list.map((f) => `${f.name} (${Math.round(f.size / 1048576)} MB)`).slice(0, 3).join(", ") + (list.length > 3 ? ` +${list.length - 3} more` : ""), budget: Math.round(budget / 1e6) + "M voxels" });
  const srcs = [];
  for (const f of list) {
    if (/\.zip$/i.test(f.name)) {
      progress("Opening zip…"); crumb("opening zip");
      const zr = new ZipReader(new BlobReader(f));
      for (const e of await zr.getEntries()) if (!e.directory && !/(^|\/)(__MACOSX|\.)/.test(e.filename)) srcs.push(zipSource(e, f, budget));
    } else srcs.push(fileSource(f));
  }
  crumb("scanning file headers", { entries: srcs.length, biggest: Math.round(Math.max(0, ...srcs.map((x) => x.size)) / 1048576) + " MB" });
  const niiSrc = srcs.find((s) => /\.nii(\.gz)?$/i.test(s.name));
  if (niiSrc) {
    const name = niiSrc.name.split("/").pop();
    if (niiSrc.streaming) throw new Error("Large NIfTI files inside a zip aren't supported yet. Pick the .nii or .nii.gz file itself.");
    const file = list.find((f) => f.name === niiSrc.name) || new File([await niiSrc.all()], name);
    progress("Reading NIfTI…");
    const small = await niftiVolume(file, budget, progress);
    return small ? { ...small, label: name } : { file, label: name, factor: 1 };
  }
  const series = {};
  let compressed = 0, i = 0;
  for (const s of srcs) {
    const m = await dicomHeader(s); s.drop();
    if (++i % 25 === 0) { progress(`Scanning files ${i} / ${srcs.length}`); crumb(`scanning headers ${i} / ${srcs.length}`); await tick(); }
    if (!m) continue;
    if (m.compressed) { compressed++; continue; }
    (series[m.uid] = series[m.uid] || []).push(m);
  }
  const best = Object.values(series).sort((a, b) => b.reduce((t, m) => t + m.frames, 0) - a.reduce((t, m) => t + m.frames, 0))[0];
  if (!best) throw new Error(compressed ? "These DICOM files use a compression Pocket Slicer can't decode yet (12-bit JPEG, deflate or big-endian)." : "No readable image files found.");
  const v = await dicomVolume(best, budget, progress);
  return { ...v, label: best[0].label };
}

/* ---------- Segmentation helpers (operate on NiiVue's RAS drawing bitmap) ---------- */
function flood(bm, seed, from, to, X, Y, n, q) {
  const Q = q.length;
  let h = 0, t = 0, cnt = 0;
  bm[seed] = to; q[t++] = seed;
  const XY = X * Y;
  while (h !== t) {
    const i = q[h]; h = (h + 1) % Q; cnt++;
    const x = i % X, y = ((i / X) | 0) % Y;
    const nb = [x > 0 ? i - 1 : -1, x < X - 1 ? i + 1 : -1, y > 0 ? i - X : -1, y < Y - 1 ? i + X : -1, i - XY, i + XY];
    for (const j of nb) if (j >= 0 && j < n && bm[j] === from) { bm[j] = to; q[t] = j; t = (t + 1) % Q; if (t === h) return cnt; }
  }
  return cnt;
}
export function keepLargest(bm, dims) {
  const X = dims[1], Y = dims[2], n = bm.length, q = new Int32Array(Math.min(n, 8e6));
  let best = -1, bestN = 0, pieces = 0;
  for (let i = 0; i < n; i++) if (bm[i] === 1) { pieces++; const c = flood(bm, i, 1, 2, X, Y, n, q); if (c > bestN) { bestN = c; best = i; } }
  if (best >= 0) flood(bm, best, 2, 3, X, Y, n, q);
  for (let i = 0; i < n; i++) bm[i] = bm[i] === 3 ? 1 : 0;
  return pieces;
}

/* ---------- Surface nets mesh + Taubin smoothing ---------- */
export function buildMesh(bm, dims, pix, ds, iters) {
  const X = dims[1], Y = dims[2], Z = dims[3];
  const nx = Math.ceil(X / ds) + 2, ny = Math.ceil(Y / ds) + 2, nz = Math.ceil(Z / ds) + 2;
  const m = new Uint8Array(nx * ny * nz), half = (ds * ds * ds) / 2;
  if (ds === 1) {
    for (let z = 0; z < Z; z++) for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++)
      if (bm[x + X * (y + Y * z)]) m[x + 1 + nx * (y + 1 + ny * (z + 1))] = 1;
  } else {
    const acc = new Uint16Array(nx * ny * nz);
    for (let z = 0; z < Z; z++) for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++)
      if (bm[x + X * (y + Y * z)]) acc[((x / ds) | 0) + 1 + nx * (((y / ds) | 0) + 1 + ny * (((z / ds) | 0) + 1))]++;
    for (let i = 0; i < acc.length; i++) m[i] = acc[i] >= half ? 1 : 0;
  }
  const cid = new Int32Array(nx * ny * nz).fill(-1);
  let vs = new Float32Array(1 << 18), nv3 = 0;
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const co = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1];
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    const i = x + nx * (y + ny * z);
    let mask = 0;
    for (let c = 0; c < 8; c++) if (m[i + co[c]]) mask |= 1 << c;
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, k = 0;
    for (const [a, b] of E) if (((mask >> a) & 1) !== ((mask >> b) & 1)) {
      sx += ((a & 1) + (b & 1)) / 2; sy += (((a >> 1) & 1) + ((b >> 1) & 1)) / 2; sz += (((a >> 2) & 1) + ((b >> 2) & 1)) / 2; k++;
    }
    if (nv3 + 3 > vs.length) { const t = new Float32Array(vs.length * 2); t.set(vs); vs = t; }
    cid[i] = nv3 / 3; vs[nv3++] = x + sx / k; vs[nv3++] = y + sy / k; vs[nv3++] = z + sz / k;
  }
  let tr = new Uint32Array(1 << 18), nt = 0;
  const st = [1, nx, nx * ny];
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const i = x + nx * (y + ny * z);
    if (cid[i] < 0) continue;
    for (let dd = 0; dd < 3; dd++) {
      const a = m[i], b = m[i + st[dd]];
      if (a === b) continue;
      const su = st[(dd + 1) % 3], sv = st[(dd + 2) % 3], q = [cid[i], cid[i - su], cid[i - su - sv], cid[i - sv]];
      if (q.some((t) => t < 0)) continue;
      if (nt + 6 > tr.length) { const t = new Uint32Array(tr.length * 2); t.set(tr); tr = t; }
      if (a) { tr[nt++] = q[0]; tr[nt++] = q[1]; tr[nt++] = q[2]; tr[nt++] = q[0]; tr[nt++] = q[2]; tr[nt++] = q[3]; }
      else { tr[nt++] = q[0]; tr[nt++] = q[2]; tr[nt++] = q[1]; tr[nt++] = q[0]; tr[nt++] = q[3]; tr[nt++] = q[2]; }
    }
  }
  const V = nv3 / 3, P = vs.subarray(0, nv3);
  tr = tr.subarray(0, nt);
  const deg = new Uint16Array(V);
  for (let t = 0; t < nt; t++) deg[tr[t]] += 2;
  const sum = new Float32Array(nv3);
  for (let it = 0; it < iters * 2; it++) {
    const lam = it % 2 ? -0.53 : 0.5;
    sum.fill(0);
    for (let t = 0; t < nt; t += 3) for (let e = 0; e < 3; e++) {
      const a = tr[t + e], b = tr[t + ((e + 1) % 3)];
      for (let c = 0; c < 3; c++) { sum[a * 3 + c] += P[b * 3 + c]; sum[b * 3 + c] += P[a * 3 + c]; }
    }
    for (let j = 0; j < V; j++) if (deg[j]) for (let c = 0; c < 3; c++) {
      const o = P[j * 3 + c]; P[j * 3 + c] = o + lam * (sum[j * 3 + c] / deg[j] - o);
    }
  }
  const sc = [pix[1] * ds, pix[2] * ds, pix[3] * ds];
  for (let j = 0; j < V; j++) for (let c = 0; c < 3; c++) P[j * 3 + c] = (P[j * 3 + c] - 0.5) * sc[c] - 0.5 * pix[c + 1];
  return { P, tr, nt: nt / 3 };
}

export function stl({ P, tr, nt }) {
  const buf = new ArrayBuffer(84 + nt * 50), dv = new DataView(buf);
  const head = "Pocket Slicer segmentation (mm)";
  for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i));
  dv.setUint32(80, nt, true);
  for (let t = 0; t < nt; t++) {
    const o = 84 + t * 50, a = tr[t * 3] * 3, b = tr[t * 3 + 1] * 3, c = tr[t * 3 + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const wx = P[c] - P[a], wy = P[c + 1] - P[a + 1], wz = P[c + 2] - P[a + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, l = Math.hypot(nx, ny, nz) || 1;
    dv.setFloat32(o, nx / l, true); dv.setFloat32(o + 4, ny / l, true); dv.setFloat32(o + 8, nz / l, true);
    [a, b, c].forEach((v, k) => {
      dv.setFloat32(o + 12 + k * 12, P[v], true); dv.setFloat32(o + 16 + k * 12, P[v + 1], true); dv.setFloat32(o + 20 + k * 12, P[v + 2], true);
    });
  }
  return buf;
}
