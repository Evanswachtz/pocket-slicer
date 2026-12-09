# Pocket Slicer

A simplified, mobile-first take on [3D Slicer](https://www.slicer.org/): open a CT/CBCT/MR scan on your phone, look through it, measure, segment and export a 3D-printable mesh. Everything runs in the browser; files never leave the device.

Layout, theme, motion and the Surface Duo layouts (bottom bar, portrait pill, folded/landscape rail, desktop sidebar, hold-and-slide tab scrubbing, fold/unfold animation) come from [My Bimax](https://github.com/Evanswachtz/my-bimax).

Open the GitHub Pages link in Safari → Share → **Add to Home Screen** for a full-screen app with its own icon.

## What it does

| Tab | Tools |
|---|---|
| **View** | Axial / coronal / sagittal / 3D / grid views, window presets (bone, soft tissue, brain, lung), level & width, slice slider, 3D cut-away |
| **Measure** | One-finger mode: navigate, brightness drag, distance, angle, pan; pinch to zoom |
| **Segment** | HU threshold, keep largest connected piece, paint / erase brush, undo, live volume in mL |
| **Export** | Surface-nets mesh with Taubin smoothing → binary STL in millimetres |

**Opens:** DICOM — uncompressed, JPEG 2000 / HTJ2K, JPEG-LS, JPEG Lossless, baseline JPEG and RLE (a zipped series folder, or single/multi-frame `.dcm`), NIfTI (`.nii`, `.nii.gz`), plus a built-in synthetic test phantom.

**Big scans:** files are read slice by slice (zip entries one at a time, NIfTI streamed, gzip included), and anything over the memory budget is averaged down 2×/3× per axis: ~32 M voxels on phones, 64 M on tablets, 192 M on desktop. The header shows "2× smaller" when that happened. If iOS still kills the tab, the next launch shows where it stopped and turns on low-memory mode (budget ÷ 2.5). Decoders (`docs/codecs/`, pure JS, no WebAssembly) load only when a compressed file needs them.

**Not yet:** 12-bit lossy JPEG, deflated or big-endian DICOM, registration, AI segmentation, multiple segments.

Not a medical device. For viewing and learning only.

## Build

```bash
npm install
npm run build   # tailwind + esbuild, then inline into docs/index.html
```

`docs/` is the ready-to-host app (GitHub Pages serves it: Settings → Pages → Deploy from a branch → `main` / `/docs`) (`index.html`, `version.json`, `manifest.json`, icons). Each build bumps the version so an installed copy reloads itself.

## Code map

| Path | What it is |
|---|---|
| `src/App.jsx` | Shell from My Bimax (theme, motion, `calcMode()`, Duo segments, tab bars, menu, sheet) + the four tool tabs and the NiiVue viewer |
| `src/engine.js` | DICOM → NIfTI, test phantom, largest-component filter, surface-nets mesher, STL writer |
| `scripts/template.html` | Page shell with home-screen meta and the auto-updater |
| `scripts/inline.py` | Inlines the built CSS/JS into `docs/index.html`, bumps the version, copies `public/` |

Built on [NiiVue](https://github.com/niivue/niivue) (WebGL2 volume rendering), [dicom-parser](https://github.com/cornerstonejs/dicomParser) and [JSZip](https://stuk.github.io/jszip/).
