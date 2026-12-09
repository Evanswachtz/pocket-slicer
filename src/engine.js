/* ============================================================
   Pocket Slicer engine: file reading, DICOM → NIfTI, the test
   phantom, segmentation helpers, surface mesh and STL writer.
   No React here; App.jsx calls these.
   ============================================================ */
import dicomParser from "dicom-parser";
import JSZip from "jszip";

export { JSZip };

/* ---------- NIfTI-1 writer (int16, sform) ---------- */
export function makeNifti(data, dims, pix, srow) {
  const buf = new ArrayBuffer(352 + data.byteLength), dv = new DataView(buf);
  dv.setInt32(0, 348, true);
  [3, dims[0], dims[1], dims[2], 1, 1, 1, 1].forEach((v, i) => dv.setInt16(40 + 2 * i, v, true));
  dv.setInt16(70, 4, true); dv.setInt16(72, 16, true);
  [1, pix[0], pix[1], pix[2], 1, 1, 1, 1].forEach((v, i) => dv.setFloat32(76 + 4 * i, v, true));
  dv.setFloat32(108, 352, true); dv.setFloat32(112, 1, true); dv.setFloat32(116, 0, true);
  dv.setUint8(123, 10); dv.setInt16(252, 0, true); dv.setInt16(254, 1, true);
  srow.forEach((row, r) => row.forEach((v, c) => dv.setFloat32(280 + 16 * r + 4 * c, v, true)));
  [0x6e, 0x2b, 0x31, 0].forEach((b, i) => dv.setUint8(344 + i, b));
  new Int16Array(buf, 352).set(data);
  return buf;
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

/* ---------- DICOM → NIfTI ---------- */
const TS_OK = ["1.2.840.10008.1.2", "1.2.840.10008.1.2.1", "1.2.840.10008.1.2.2"];
const nums = (ds, tag) => { const s = ds && ds.string(tag); return s ? s.split("\\").map(Number) : null; };
const seqDs = (ds, seq, sub, idx) => {
  try { const it = ds.elements[seq].items[idx || 0].dataSet; return sub ? it.elements[sub].items[0].dataSet : it; }
  catch { return null; }
};
function parseDicom(buf) {
  let ds;
  try { ds = dicomParser.parseDicom(new Uint8Array(buf)); } catch { return null; }
  if (!ds.elements.x7fe00010) return null;
  const ts = (ds.string("x00020010") || "1.2.840.10008.1.2.1").trim();
  if (!TS_OK.includes(ts)) return { compressed: true };
  return ds;
}
function pixels(ds, frame, n) {
  const el = ds.elements.x7fe00010, bits = ds.uint16("x00280100") || 16, signed = ds.uint16("x00280103") === 1;
  const bytes = bits / 8, off = ds.byteArray.byteOffset + el.dataOffset + frame * n * bytes;
  const raw = ds.byteArray.buffer.slice(off, off + n * bytes);
  return bits === 8 ? new Uint8Array(raw) : signed ? new Int16Array(raw) : new Uint16Array(raw);
}
function dicomToNifti(dsList) {
  const sh = dsList[0], sharedG = seqDs(sh, "x52009229");
  const iop = nums(sh, "x00200037") || nums(seqDs(sharedG, "x00209116"), "x00200037") || [1, 0, 0, 0, 1, 0];
  const ps = nums(sh, "x00280030") || nums(seqDs(sharedG, "x00289110"), "x00280030") || [1, 1];
  const r = iop.slice(0, 3), c = iop.slice(3, 6);
  const n = [r[1] * c[2] - r[2] * c[1], r[2] * c[0] - r[0] * c[2], r[0] * c[1] - r[1] * c[0]];
  const rows = sh.uint16("x00280010"), cols = sh.uint16("x00280011"), np = rows * cols;
  const slices = [];
  for (const ds of dsList) {
    if (ds.uint16("x00280010") !== rows || ds.uint16("x00280011") !== cols) continue;
    const frames = parseInt(ds.string("x00280008") || "1", 10) || 1;
    const rs = seqDs(sharedG, "x00289145");
    const slope = parseFloat(ds.string("x00281053") || rs?.string("x00281053") || "1") || 1;
    const inter = parseFloat(ds.string("x00281052") || rs?.string("x00281052") || "0") || 0;
    for (let f = 0; f < frames; f++) {
      let ipp = frames > 1 ? nums(seqDs(ds, "x52009230", "x00209113", f), "x00200032") : nums(ds, "x00200032");
      if (!ipp) {
        const dz = parseFloat(ds.string("x00180088") || ds.string("x00180050") || seqDs(sharedG, "x00289110")?.string("x00180050") || "1") || 1;
        const k = frames > 1 ? f : parseInt(ds.string("x00200013") || "0", 10);
        ipp = [n[0] * k * dz, n[1] * k * dz, n[2] * k * dz];
      }
      slices.push({ ds, f, slope, inter, ipp, d: ipp[0] * n[0] + ipp[1] * n[1] + ipp[2] * n[2] });
    }
  }
  slices.sort((a, b) => a.d - b.d);
  const Z = slices.length;
  let dz = Z > 1 ? Math.abs(slices[1].d - slices[0].d) : 1;
  if (!(dz > 1e-4)) dz = 1;
  const vol = new Int16Array(np * Z);
  slices.forEach((s, k) => {
    const p = pixels(s.ds, s.f, np);
    for (let i = 0; i < np; i++) {
      const v = Math.round(p[i] * s.slope + s.inter);
      vol[k * np + i] = v < -32768 ? -32768 : v > 32767 ? 32767 : v;
    }
  });
  const dx = ps[1], dy = ps[0], o = slices[0].ipp;
  const lps = [
    [r[0] * dx, c[0] * dy, n[0] * dz, o[0]],
    [r[1] * dx, c[1] * dy, n[1] * dz, o[1]],
    [r[2] * dx, c[2] * dy, n[2] * dz, o[2]],
  ];
  const srow = [lps[0].map((v) => -v), lps[1].map((v) => -v), lps[2]]; // LPS → RAS
  return new File([makeNifti(vol, [cols, rows, Z], [dx, dy, dz], srow)], "dicom-series.nii");
}

const tick = () => new Promise((r) => setTimeout(r, 30));

/* Turns picked files (zip / dcm / nii) into one NIfTI File plus a label. */
export async function readScan(list, progress) {
  const entries = [];
  for (const f of list) {
    if (/\.zip$/i.test(f.name)) {
      const zip = await JSZip.loadAsync(f);
      const files = Object.values(zip.files).filter((e) => !e.dir && !/(^|\/)(__MACOSX|\.)/.test(e.name));
      let i = 0;
      for (const e of files) {
        if (++i % 40 === 0) { progress(`Unzipping ${i} / ${files.length}`); await tick(); }
        entries.push({ name: e.name, buf: await e.async("arraybuffer") });
      }
    } else entries.push({ name: f.name, file: f });
  }
  const nii = entries.find((e) => /\.nii(\.gz)?$/i.test(e.name));
  if (nii) {
    const name = nii.name.split("/").pop();
    return { file: nii.file || new File([nii.buf], name), label: name };
  }
  progress("Parsing DICOM…"); await tick();
  const series = {};
  let compressed = 0, i = 0;
  for (const e of entries) {
    const ds = parseDicom(e.buf || (await e.file.arrayBuffer()));
    if (++i % 50 === 0) { progress(`Parsing DICOM ${i} / ${entries.length}`); await tick(); }
    if (!ds) continue;
    if (ds.compressed) { compressed++; continue; }
    const uid = ds.string("x0020000e") || "one";
    (series[uid] = series[uid] || []).push(ds);
  }
  const best = Object.values(series).sort((a, b) => b.length - a.length)[0];
  if (!best) throw new Error(compressed ? "These DICOM files use compressed pixel data, which Pocket Slicer can't decode yet." : "No readable image files found.");
  progress(`Building volume from ${best.length} file${best.length > 1 ? "s" : ""}…`); await tick();
  const label = (best[0].string("x0008103e") || best[0].string("x00080060") || "DICOM series").trim();
  return { file: dicomToNifti(best), label };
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
