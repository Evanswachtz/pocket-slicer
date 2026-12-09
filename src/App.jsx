import React, { useEffect, useRef, useState } from "react";
import {
  Eye, Ruler, Paintbrush, Download, FolderOpen, MoreHorizontal, Crosshair, SunMedium, Move, DraftingCompass,
  Eraser, Undo2, Trash2, Wand2, Box, RotateCw, Maximize2, Minimize2, FoldHorizontal, UnfoldHorizontal, Info,
  FlaskConical, X, ChevronRight, Check, Scissors, Layers, CircleOff,
} from "lucide-react";
import { Niivue, NVImage } from "@niivue/niivue";
import { readScan, phantom, keepLargest, buildMesh, stl, JSZip, crumb, lastCrumb, voxelBudget, respaceNifti } from "./engine.js";

/* ============================================================
   Pocket Slicer // a simplified 3D Slicer for phones
   Shell, theme, motion and Duo layouts adapted from My Bimax.
   Imaging: NiiVue (WebGL2). Files never leave the device.
   ============================================================ */

/* ---------------- Duo segments + theme/motion CSS (verbatim from My Bimax) ---------------- */
function readSegments() {
  try {
    const segs = (window.viewport && window.viewport.segments) || (window.getWindowSegments && window.getWindowSegments());
    if (segs && segs.length === 2) {
      const [a, b] = [...segs].sort((p, q) => p.x - q.x);
      if (Math.abs(a.y - b.y) < 2 && b.x > a.x) {
        return { seg: a.width, hinge: Math.max(0, b.x - (a.x + a.width)) };
      }
    }
  } catch { /* API unavailable */ }
  return null;
}

const UNFOLD_CSS = `
:root{color-scheme:dark;
  --bg:25 25 25;--card:44 44 44;--hover:56 56 56;--line:60 60 60;--chat:21 21 21;
  --ink:242 242 242;--ink2:214 214 214;--ink3:166 166 166;--mute:130 130 130;--faint:84 84 84;
  --acc:96 165 250;--good:52 211 153;--warn:251 191 36;--bad:248 113 113}
${["@media (prefers-color-scheme: light){:root:not([data-theme=dark])", ":root[data-theme=light]"].map((sel) => `${sel}{color-scheme:light;
  --bg:250 249 245;--card:255 255 255;--hover:242 240 233;--line:229 227 219;
  --ink:31 30 29;--ink2:56 55 52;--ink3:94 92 88;--mute:125 123 118;--faint:196 193 186;--chat:255 255 255;
  --acc:37 99 235;--good:5 150 105;--warn:202 138 4;--bad:220 38 38}${sel.startsWith("@media") ? "}" : ""}`).join("\n")}
*{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}
input,textarea,[contenteditable],.sel,.sel *{-webkit-user-select:text;user-select:text;-webkit-touch-callout:default}
img{-webkit-user-drag:none}
html,body{background:rgb(var(--bg));transition:background-color .4s ease;height:100%;overflow:hidden;overscroll-behavior:none}
.scroller{-webkit-overflow-scrolling:touch;overscroll-behavior-y:contain;scrollbar-width:none}.scroller::-webkit-scrollbar{display:none;width:0;height:0}
.thumb{position:fixed;width:2.5px;border-radius:3px;background:rgb(var(--ink)/.38);opacity:0;transition:opacity .35s ease;pointer-events:none;z-index:70}
.vclip{margin-right:-24px;padding-right:24px;clip-path:inset(0 24px 0 0)}
.hs{padding-bottom:22px!important;margin-bottom:-20px!important;clip-path:inset(-12px 0 20px 0)}.thumb.on{opacity:1;transition-duration:.1s}
::selection{background:rgb(var(--ink));color:rgb(var(--bg))}
input[type=date],input[type=datetime-local]{color-scheme:inherit;-webkit-appearance:none;appearance:none;display:block;min-width:0;max-width:100%}
input::-webkit-date-and-time-value{text-align:left;margin:0}
input::-webkit-datetime-edit{padding:0}
details>summary{list-style:none}details>summary::-webkit-details-marker{display:none}details>summary::before{content:'›';display:inline-block;margin-right:6px;transition:transform .2s}details[open]>summary::before{transform:rotate(90deg)}

/* ---- Unfold / fold: slow spring choreography (no splash) ---- */
:root{--spring:cubic-bezier(.32,.72,0,1);--spring-soft:cubic-bezier(.32,.72,0,1);--spring-u:cubic-bezier(.25,.8,.25,1);--spring-f:cubic-bezier(.25,.8,.25,1)}
@supports (animation-timing-function:linear(0,1)){:root{--spring:linear(0,0.0178,0.0645,0.1315,0.2113,0.2982,0.3873,0.4752,0.5591,0.6371,0.7082,0.7715,0.8269,0.8744,0.9144,0.9474,0.974,0.9949,1.0108,1.0224,1.0303,1.0353,1.0378,1.0384,1.0376,1.0356,1.033,1.0299,1.0265,1.0231,1.0197,1.0165,1.0136,1.0109,1.0085,1.0064,1.0046,1.0031,1.0019,1.0009,1.0001,0.9995,0.9991,0.9988,0.9986,0.9985,0.9985,0.9986,1);--spring-soft:linear(0,0.0305,0.1048,0.2025,0.3094,0.4162,0.5168,0.6078,0.6876,0.7557,0.8126,0.8592,0.8966,0.9262,0.949,0.9664,0.9792,0.9885,0.9951,0.9995,1.0023,1.004,1.0048,1.005,1.0049,1.0045,1.004,1.0035,1.003,1.0025,1.002,1.0016,1.0013,1.001,1.0007,1.0005,1);--spring-u:linear(0,0.014,0.0509,0.1039,0.1676,0.2377,0.3105,0.3836,0.4549,0.5229,0.5866,0.6455,0.6991,0.7473,0.7902,0.828,0.8609,0.8893,0.9136,0.9341,0.9512,0.9653,0.9769,0.9861,0.9935,0.9991,1.0034,1.0065,1.0086,1.01,1.0108,1.0111,1.011,1.0107,1.0101,1.0094,1.0087,1.0079,1.007,1.0062,1.0055,1.0048,1.0041,1.0035,1.0029,1.0024,1.002,1.0016,1.0013,1.001,1.0008,1.0006,1.0004,1.0003,1.0002,1.0001,1,1,0.9999,0.9999,1);--spring-f:linear(0,0.0184,0.0653,0.1303,0.2055,0.2852,0.3653,0.4427,0.5158,0.5832,0.6443,0.6991,0.7474,0.7897,0.8262,0.8576,0.8843,0.9068,0.9256,0.9412,0.9541,0.9646,0.9731,0.9799,0.9853,0.9896,0.9929,0.9954,0.9974,0.9988,0.9998,1.0005,1.001,1.0013,1.0015,1.0015,1.0015,1.0014,1.0014,1.0012,1.0011,1.001,1.0009,1.0008,1.0007,1.0006,1.0005,1.0004,1)}}
.unfold-run main{animation:stage 3.4s var(--spring-u) both;transform-origin:50% 40%}
@keyframes stage{from{transform:scale(.965)}to{transform:none}}
.unfold-run main>.tab-in>div>*{animation:uMove 3s var(--spring-u) both,uFade 1.7s cubic-bezier(.16,1,.3,1) both;will-change:transform,opacity}
.unfold-run main>.tab-in>div>*:nth-child(odd){transform-origin:100% 50%;--tx:64px;--ry:-12deg}
.unfold-run main>.tab-in>div>*:nth-child(even){transform-origin:0% 50%;--tx:-64px;--ry:12deg}
${[1,2,3,4,5,6,7,8].map((i)=>`.unfold-run main>.tab-in>div>*:nth-child(${i}){animation-delay:${(i-1)*140}ms}.fold-run main>.tab-in>div>*:nth-child(${i}){animation-delay:${(i-1)*110}ms}`).join("")}
@keyframes uMove{from{transform:perspective(1600px) translateX(var(--tx)) rotateY(var(--ry)) scale(.88)}to{transform:none}}
@keyframes uFade{0%{opacity:0}100%{opacity:1}}
.booting .tab-in,.booting .tab-in>div>*,.booting .pop-item,.booting .blob-x,.booting .blob-y{animation:none!important}
.relayout main,.relayout header{animation:relay .45s cubic-bezier(.2,.8,.2,1) both}
@keyframes relay{from{opacity:.0;transform:scale(.985)}to{opacity:1;transform:none}}
.unfold-run .backdrop-blur,.fold-run .backdrop-blur,.unfold-run .backdrop-blur-xl,.fold-run .backdrop-blur-xl{-webkit-backdrop-filter:none;backdrop-filter:none}
.unfold-run header,.fold-run header{animation:hdr .9s var(--spring-f) both}
@keyframes hdr{from{opacity:0;transform:translateY(-10px)}to{opacity:1;transform:none}}
.fold-run main{animation:stageF 2.6s var(--spring-f) both;transform-origin:50% 30%}
@keyframes stageF{from{transform:scale(1.04)}to{transform:none}}
.fold-run main>.tab-in>div>*{animation:fMove 2.4s var(--spring-f) both,uFade 1.4s cubic-bezier(.16,1,.3,1) both;will-change:transform,opacity}
@keyframes fMove{from{transform:scale(1.07) translateY(-10px)}to{transform:none}}
/* ---- Tabs, menu, sheet ---- */
.tab-in{animation:tabIn .6s var(--spring) both}
@keyframes tabIn{from{opacity:0;transform:translateX(calc(var(--dir,1) * 18px)) scale(.985)}to{opacity:1;transform:none}}
.tab-in>div>*{animation:tabCard .7s var(--spring) both}
${[1,2,3,4,5,6,7,8].map((i)=>`.tab-in>div>*:nth-child(${i}){animation-delay:${(i-1)*35}ms}`).join("")}
@keyframes tabCard{from{opacity:0;transform:translateY(14px) scale(.97)}to{opacity:1;transform:none}}
.ind{transition:transform .5s var(--spring-soft),opacity .3s}
.chat-sheet{--card:var(--chat)}
.ai-dock{bottom:0}.m-phone .ai-dock{bottom:calc(env(safe-area-inset-bottom) + 50px)}.m-portrait .ai-dock{bottom:calc(env(safe-area-inset-bottom) + 72px)}
.ind{transition:transform .55s var(--spring),opacity .3s}
.blob-y{animation:blobY .55s var(--spring) both}@keyframes blobY{0%{transform:scale(.86,1.28)}100%{transform:none}}
.blob-x{animation:blobX .55s var(--spring) both}@keyframes blobX{0%{transform:scale(1.5,1)}100%{transform:none}}
button,a{transition-timing-function:cubic-bezier(.34,1.56,.64,1)}
.done-pill{bottom:calc(env(safe-area-inset-bottom) + 16px)}.m-phone .done-pill,.m-portrait .done-pill{bottom:calc(env(safe-area-inset-bottom) + 84px)}
.jiggle{animation:jig .3s ease-in-out infinite alternate}@keyframes jig{from{rotate:-.35deg}to{rotate:.35deg}}
.jiggle-i{animation:jigI .26s ease-in-out infinite alternate}@keyframes jigI{from{rotate:-3deg}to{rotate:3deg}}
.editing .tab-in,.editing .tab-in>div>*{animation:none}
.scrubbing .tab-in{animation:scrubIn .32s cubic-bezier(.2,.9,.25,1) both!important}.scrubbing .tab-in>div>*{animation:scrubCard .38s cubic-bezier(.2,.9,.25,1) both!important;animation-delay:0s!important}
@keyframes scrubIn{from{opacity:.25;transform:translateX(calc(var(--dir,1) * 14px)) scale(.99);filter:blur(2px)}to{opacity:1;transform:none;filter:blur(0)}}@keyframes scrubCard{from{transform:translateY(6px)}to{transform:none}}
.scrubbing .ind{transition:transform .38s var(--spring)}
.cal-grid{animation:calIn .45s var(--spring-soft) both}@keyframes calIn{from{opacity:0;transform:translateX(calc(var(--cdir,0) * 24px))}to{opacity:1;transform:none}}
.pop{animation:popIn .5s var(--spring) both}
.pop.closing{animation:popOut .16s cubic-bezier(.4,0,1,1) both}
@keyframes popIn{from{opacity:0;transform:scale(.6);filter:blur(8px)}to{opacity:1;transform:none;filter:blur(0)}}
@keyframes popOut{to{opacity:0;transform:scale(.92)}}
.pop-item{animation:popItem .4s var(--spring-soft) both}
@keyframes popItem{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
.scrim{animation:bgIn .25s ease both}.scrim.closing{animation:bgOut .28s ease both}
@keyframes bgIn{from{opacity:0}to{opacity:1}}@keyframes bgOut{to{opacity:0}}
.sheet{animation:sheetUp .62s var(--spring) backwards}
.sheet.closing{animation:sheetDown .3s cubic-bezier(.4,0,1,1) both}
@keyframes sheetUp{from{transform:translateY(100%)}to{transform:none}}
@keyframes sheetDown{from{transform:translateY(var(--dy,0px))}to{transform:translateY(105%)}}
@media(min-width:700px){@keyframes sheetUp{from{transform:translateY(24px) scale(.96);opacity:0}to{transform:none;opacity:1}}@keyframes sheetDown{to{transform:translateY(16px) scale(.97);opacity:0}}}
.expand{display:grid;grid-template-rows:0fr;transition:grid-template-rows .45s var(--spring-soft)}.expand.open{grid-template-rows:1fr}.expand>div{overflow:hidden}
.shimmer{background:linear-gradient(90deg,rgb(var(--line)/.6) 25%,rgb(var(--line)) 50%,rgb(var(--line)/.6) 75%);background-size:200% 100%;animation:shim 1.1s linear infinite}@keyframes shim{from{background-position:200% 0}to{background-position:-200% 0}}
.chk-pop{animation:chk .35s var(--spring) both}@keyframes chk{from{transform:scale(.4)}to{transform:none}}

/* ---- Spanned across the Duo hinge: one column per screen ---- */
.spanned aside{display:none!important}
.spanned .lg\\:pl-60{padding-left:0!important}
.spanned nav.tabbar{display:grid!important;column-gap:var(--hinge)}
.spanned .rail{display:none!important}
.m-folded .scrim,.m-landscape .scrim{padding-right:max(0px, env(safe-area-inset-right))}.m-landscape .scrim{padding-right:max(12px, env(safe-area-inset-right))}
.spanned .avoid-strip{margin-right:0}
.m-folded .rail-pad,.m-landscape .rail-pad{padding-right:max(66px, env(safe-area-inset-right))!important}.m-folded .rail-mar,.m-landscape .rail-mar{margin-right:max(66px, env(safe-area-inset-right))}.m-folded .rail-mar main,.m-landscape .rail-mar main{padding-right:12px!important}.spanned .rail-pad{padding-right:12px!important}.spanned .rail-mar{margin-right:0}
.spanned main{padding:12px!important;max-width:none!important}
.spanned main>.tab-in>div{grid-template-columns:minmax(0,1fr) minmax(0,1fr)!important;column-gap:calc(var(--hinge) + 24px)!important}
.spanned main>.tab-in>div>*{grid-column:span 1!important}
@media (prefers-reduced-motion:reduce){.unfold-run *,.fold-run *,.sheet,.scrim,.pop,.pop-item,.tab-in,.tab-in *{animation:none!important}.ind{transition:none}}
`;

/* ---- Pocket Slicer layout on top of the My Bimax shell ---- */
const SLICER_CSS = `
.work{display:flex;flex-direction:column;flex:1;min-height:0}
.vcol{flex:0 0 auto;display:flex;flex-direction:column;padding:10px 12px 0;padding-left:max(12px,env(safe-area-inset-left))}
.vbox{position:relative;height:min(48dvh,560px);border-radius:22px;overflow:hidden;background:#000;border:1px solid rgb(var(--line));touch-action:none}
.m-portrait .vbox{height:min(52dvh,640px)}
.vbox canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
.tools{position:relative;flex:1;min-height:0;overflow:clip}
.m-landscape .work,.m-desktop .work,.spanned .work{flex-direction:row}
.m-landscape .vcol,.m-desktop .vcol,.spanned .vcol{flex:1 1 auto;padding-bottom:12px}
.m-landscape .vbox,.m-desktop .vbox,.spanned .vbox{height:auto;flex:1}
.m-landscape .tools{flex:0 0 340px}.m-desktop .tools{flex:0 0 400px;border-left:1px solid rgb(var(--line))}
.spanned .work{column-gap:var(--hinge)}.spanned .vcol{flex:0 0 var(--seg)}.spanned .tools{flex:1 1 0}
.spanned main>.tab-in>div{grid-template-columns:minmax(0,1fr)!important}
.m-folded .vcol{padding-right:0}
input[type=range].rng{-webkit-appearance:none;appearance:none;width:100%;height:36px;background:none;touch-action:pan-y}
.rng::-webkit-slider-runnable-track{height:4px;border-radius:4px;background:linear-gradient(to right,rgb(var(--ink)) var(--p,50%),rgb(var(--line)) var(--p,50%))}
.rng::-moz-range-track{height:4px;border-radius:4px;background:linear-gradient(to right,rgb(var(--ink)) var(--p,50%),rgb(var(--line)) var(--p,50%))}
.rng::-webkit-slider-thumb{-webkit-appearance:none;width:26px;height:26px;margin-top:-11px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.35),0 0 0 .5px rgba(0,0,0,.08)}
.rng::-moz-range-thumb{width:26px;height:26px;border:0;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.35)}
.rng:focus-visible{outline:2px solid rgb(var(--acc));outline-offset:2px;border-radius:8px}
.busy-pill{animation:popIn .4s var(--spring) both}
`;

/* ---------------- Small UI atoms (from My Bimax) ---------------- */
const Card = ({ title, icon: Icon, right, children, className = "" }) => (
  <section className={`min-w-0 [overflow-wrap:anywhere] bg-[rgb(var(--card))] border border-[rgb(var(--line))] rounded-2xl p-4 ${className}`}>
    {(title || right) && (
      <header className="flex items-center justify-between gap-3 mb-2">
        <h2 className="flex items-center gap-2 text-[13px] font-semibold text-[rgb(var(--ink2))]">
          {Icon && <Icon size={16} className="text-[rgb(var(--mute))] shrink-0" />}
          {title}
        </h2>
        {right}
      </header>
    )}
    {children}
  </section>
);
const Btn = ({ children, onClick, variant = "ghost", on = false, className = "", ...p }) => {
  const v = on ? "bg-[rgb(var(--ink))] text-[rgb(var(--bg))] font-semibold border border-[rgb(var(--ink))]" : {
    ghost: "border border-[rgb(var(--line))] text-[rgb(var(--ink2))] hover:bg-[rgb(var(--hover))]",
    primary: "bg-[rgb(var(--ink))] text-[rgb(var(--bg))] hover:opacity-85 font-semibold",
    danger: "border border-[rgb(var(--line))] text-[rgb(var(--bad))] hover:bg-[rgb(var(--bad)/0.08)]",
  }[variant];
  return (
    <button onClick={onClick} aria-pressed={on || undefined} className={`min-h-[44px] px-3 rounded-xl text-sm inline-flex items-center justify-center gap-2 transition-[background-color,color,transform,opacity] duration-200 active:scale-[0.97] disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--acc))] ${v} ${className}`} {...p}>
      {children}
    </button>
  );
};
const Stat = ({ label, value, unit }) => (
  <div className="min-w-0">
    <div className="text-[12px] text-[rgb(var(--mute))]">{label}</div>
    <div className="font-mono text-2xl text-[rgb(var(--ink))] tabular-nums whitespace-nowrap">{value}{unit && <span className="text-sm text-[rgb(var(--mute))] ml-1">{unit}</span>}</div>
  </div>
);
const Row = ({ icon: Icon, label, sub, onClick, right }) => (
  <button onClick={onClick} className="w-full min-h-[52px] flex items-center gap-3 px-4 text-left active:bg-[rgb(var(--hover))] hover:bg-[rgb(var(--hover))] transition-colors text-[rgb(var(--ink))]">
    <Icon size={18} className="text-[rgb(var(--ink3))]" />
    <span className="flex-1 min-w-0"><span className="block text-[15px]">{label}</span>{sub && <span className="block text-[12px] text-[rgb(var(--mute))]">{sub}</span>}</span>
    {right ?? <ChevronRight size={16} className="text-[rgb(var(--faint))]" />}
  </button>
);
const Group = ({ title, children }) => (
  <div className="mt-4">
    {title && <div className="px-1 mb-1.5 text-[12px] text-[rgb(var(--mute))]">{title}</div>}
    <div className="rounded-2xl bg-[rgb(var(--bg))] border border-[rgb(var(--line))] overflow-hidden divide-y divide-[rgb(var(--line))]">{children}</div>
  </div>
);
const Slider = ({ label, value, min, max, step = 1, onChange, out }) => {
  const p = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <label className="grid grid-cols-[4.6rem_minmax(0,1fr)_3.8rem] items-center gap-3 min-h-[44px]">
      <span className="text-[13px] text-[rgb(var(--mute))]">{label}</span>
      <input type="range" className="rng" min={min} max={max} step={step} value={value} style={{ "--p": p + "%" }} onChange={(e) => onChange(+e.target.value)} />
      <span className="font-mono text-[13px] tabular-nums text-right text-[rgb(var(--ink2))] whitespace-nowrap">{out ?? value}</span>
    </label>
  );
};
/* Segmented control with the My Bimax sliding indicator */
const Seg = ({ items, value, onChange, className = "" }) => {
  const i = Math.max(0, items.findIndex((x) => x[0] === value));
  return (
    <div className={`relative grid p-1 rounded-full bg-[rgb(var(--card))] border border-[rgb(var(--line))] ${className}`} style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0,1fr))` }}>
      <div className="ind absolute top-1 bottom-1 left-1 rounded-full bg-[rgb(var(--ink))]" style={{ width: `calc(${100 / items.length}% - ${8 / items.length}px)`, transform: `translateX(${i * 100}%)` }} />
      {items.map(([k, l]) => (
        <button key={k} onClick={() => onChange(k)} aria-pressed={value === k} className={`relative h-9 rounded-full text-[13px] font-medium transition-colors duration-300 ${value === k ? "text-[rgb(var(--bg))]" : "text-[rgb(var(--ink3))]"}`}>{l}</button>
      ))}
    </div>
  );
};
const Logo = ({ className = "" }) => (
  <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
    <path d="M4 20 16 26l12-6-12-6z" fill="rgb(var(--ink)/.25)" />
    <path d="M4 15 16 21l12-6-12-6z" fill="rgb(var(--ink)/.55)" />
    <path d="M4 10 16 16l12-6L16 4z" fill="rgb(var(--ink))" />
    <circle cx="16" cy="10" r="2.4" fill="#ff5a3c" />
  </svg>
);

const PRESETS = [["auto", "Auto", null], ["bone", "Bone", [-600, 1400]], ["soft", "Soft tissue", [-160, 240]], ["brain", "Brain", [0, 80]], ["lung", "Lung", [-1350, 150]]];
const TOUCH = [[8, "Navigate", Crosshair], [9, "Brightness", SunMedium], [2, "Distance", Ruler], [7, "Angle", DraftingCompass], [3, "Pan", Move]];
const DETAIL = ["Full", "½", "⅓", "¼"];
const inArtifact = () => typeof window !== "undefined" && !!(window.claude && window.claude.use);

/* ============================================================ */

export default function PocketSlicer() {
  const [tab, setTab] = useState("view");
  const [tabDir, setTabDir] = useState(1);
  /* ---------------- Layout mode, Duo span, fold/unfold (from My Bimax) ---------------- */
  const calcMode = () => {
    if (typeof window === "undefined") return "phone";
    const w = window.innerWidth, h = window.innerHeight;
    if (w >= 1025) return "desktop";
    if (w < 450) return "phone";
    if (w >= 500 && h > w) return "portrait";   // Duo unfolded, portrait
    if (w >= 700) return "landscape";           // Duo unfolded, landscape
    return "folded";                            // Duo folded
  };
  const [mode, setMode] = useState(calcMode);
  const [navKey, setNavKey] = useState(0);
  const [boot, setBoot] = useState(true);
  useEffect(() => { const t = setTimeout(() => setBoot(false), 900); return () => clearTimeout(t); }, []);
  const [relayout, setRelayout] = useState(0);
  const prevMode = useRef(null);
  useEffect(() => { const op = (m) => m === "landscape" || m === "portrait" || m === "desktop"; if (prevMode.current && prevMode.current !== mode && op(prevMode.current) === op(mode)) setRelayout(Date.now()); prevMode.current = mode; }, [mode]);
  useEffect(() => { if (!relayout) return; const t = setTimeout(() => setRelayout(0), 500); return () => clearTimeout(t); }, [relayout]);
  useEffect(() => { let t, lastW = window.innerWidth; const g = () => { clearTimeout(t); t = setTimeout(() => { if (window.innerWidth === lastW) { setMode(calcMode()); return; } lastW = window.innerWidth; try { window.scrollTo(0, 0); } catch {} setMode(calcMode()); setNavKey((k) => k + 1); }, 260); }; window.addEventListener("resize", g); window.addEventListener("orientationchange", g); window.visualViewport?.addEventListener?.("resize", g); return () => { clearTimeout(t); window.removeEventListener("resize", g); window.removeEventListener("orientationchange", g); window.visualViewport?.removeEventListener?.("resize", g); }; }, []);
  useEffect(() => { const f = () => setMode(calcMode()); window.addEventListener("resize", f); window.addEventListener("orientationchange", f); return () => { window.removeEventListener("resize", f); window.removeEventListener("orientationchange", f); }; }, []);
  const hasSidebar = mode === "desktop";
  const [span, setSpan] = useState(() => (typeof window !== "undefined" ? readSegments() : null));
  const [anim, setAnim] = useState(null);
  const modeRef = useRef(null);
  const playAnim = (type) => {
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    setAnim({ type, key: Date.now() });
  };
  useEffect(() => { if (!anim) return; const t = setTimeout(() => setAnim(null), anim.type === "unfold" ? 4400 : 3400); return () => clearTimeout(t); }, [anim]);
  useEffect(() => {
    const openNow = () => { const m = calcMode(); return readSegments() || m === "landscape" || m === "portrait" || m === "desktop" ? "open" : "closed"; };
    let quietUntil = 0, settle;
    const check = () => {
      setSpan(readSegments());
      if (document.hidden) return;
      const m = openNow();
      if (modeRef.current && modeRef.current !== m) {
        clearTimeout(settle);
        settle = setTimeout(() => { const again = openNow(); if (again === m && Date.now() > quietUntil && !document.hidden) playAnim(m === "open" ? "unfold" : "fold"); modeRef.current = again; }, 180);
        return;
      }
      modeRef.current = m;
    };
    check();
    const onVis = () => { if (!document.hidden) { quietUntil = Date.now() + 1500; modeRef.current = openNow(); } };
    document.addEventListener("visibilitychange", onVis); window.addEventListener("pageshow", onVis);
    let raf; const onResize = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(check); };
    window.addEventListener("resize", onResize); window.viewport?.addEventListener?.("segmentchange", onResize);
    return () => { window.removeEventListener("resize", onResize); window.viewport?.removeEventListener?.("segmentchange", onResize); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("pageshow", onVis); cancelAnimationFrame(raf); clearTimeout(settle); };
  }, []);

  /* ---------------- Custom scroll thumb + scroll lock (from My Bimax) ---------------- */
  const scrollerRef = useRef(null), thumbRef = useRef(null), thumbTimer = useRef(null);
  const onScrollThumb = (e) => {
    const sc = e?.currentTarget || scrollerRef.current, th = thumbRef.current; if (!sc || !th) return;
    const { scrollTop, scrollHeight, clientHeight } = sc;
    if (scrollHeight <= clientHeight + 2) { th.classList.remove("on"); return; }
    const r = (sc.parentElement || sc).getBoundingClientRect(), h = 36;
    const p = Math.min(1, Math.max(0, scrollTop / (scrollHeight - clientHeight)));
    th.style.height = h + "px"; th.style.top = r.top + 6 + p * (clientHeight - h - 12) + "px"; th.style.left = r.right - 5 + "px";
    th.classList.add("on"); clearTimeout(thumbTimer.current); thumbTimer.current = setTimeout(() => th.classList.remove("on"), 700);
  };
  useEffect(() => {
    const block = (e) => { if (!e.target.closest?.(".scroller, .sheet, .pop, .vbox")) e.preventDefault(); };
    document.addEventListener("touchmove", block, { passive: false });
    return () => document.removeEventListener("touchmove", block);
  }, []);

  /* ---------------- Tabs ---------------- */
  const NAV = [
    { id: "view", label: "View", icon: Eye },
    { id: "measure", label: "Measure", icon: Ruler },
    { id: "segment", label: "Segment", icon: Paintbrush },
    { id: "export", label: "Export", icon: Download },
  ];
  const TAB_ORDER = NAV.map((n) => n.id);
  const go = (id) => {
    if (id === tab) return;
    setTabDir(TAB_ORDER.indexOf(id) > TAB_ORDER.indexOf(tab) ? 1 : -1);
    setTab(id);
    try { scrollerRef.current?.scrollTo({ top: 0 }); } catch {}
  };

  /* ---------------- Full screen ---------------- */
  const fsEnabled = typeof document !== "undefined" && !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  const [isFs, setIsFs] = useState(false);
  useEffect(() => {
    const on = () => setIsFs(!!(document.fullscreenElement || document.webkitFullscreenElement));
    document.addEventListener("fullscreenchange", on); document.addEventListener("webkitfullscreenchange", on);
    return () => { document.removeEventListener("fullscreenchange", on); document.removeEventListener("webkitfullscreenchange", on); };
  }, []);
  const toggleFs = async () => {
    try {
      if (document.fullscreenElement || document.webkitFullscreenElement) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else { const el = document.documentElement; await (el.requestFullscreen || el.webkitRequestFullscreen).call(el); }
    } catch { /* refused */ }
  };

  /* ---------------- Menu + bottom sheet (from My Bimax) ---------------- */
  const [sheet, setSheet] = useState(false);
  const [dragY, setDragY] = useState(0);
  const drag = useRef(null);
  const [menu, setMenu] = useState(null);
  const openSheet = () => { setDragY(0); setSheet("open"); };
  const closeSheet = () => { setSheet((v) => (v ? "closing" : v)); setTimeout(() => { setSheet(false); setDragY(0); }, 300); };
  const openMenu = (e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu((m) => (m && !m.closing ? null : { rect: { top: r.top, left: r.left, right: r.right, bottom: r.bottom }, closing: false })); };
  const closeMenu = (then) => { setMenu((m) => (m ? { ...m, closing: true } : m)); setTimeout(() => { setMenu(null); then && then(); }, 150); };
  useEffect(() => { const k = (e) => { if (e.key === "Escape") { if (menu) closeMenu(); else if (sheet) closeSheet(); } }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); });
  const onDragStart = (e) => { drag.current = { y: e.clientY, t: Date.now() }; e.currentTarget.setPointerCapture?.(e.pointerId); };
  const onDragMove = (e) => { if (!drag.current) return; const d = e.clientY - drag.current.y; setDragY(d > 0 ? d : d / 6); };
  const onDragEnd = (e) => { if (!drag.current) return; const d = e.clientY - drag.current.y, v = d / Math.max(1, Date.now() - drag.current.t); drag.current = null; if (d > 110 || v > 0.6) closeSheet(); else setDragY(0); };
  const pickFiles = () => fileRef.current?.click();

  /* ---------------- Hold-and-slide tab scrubbing (from My Bimax) ---------------- */
  const [scrub, setScrub] = useState(null);
  const scrubRef = useRef(null), suppressClick = useRef(false);
  const scrubIndex = (kind, el, e) => {
    const items = [...el.querySelectorAll("[data-tab]")];
    let best = 0, bd = Infinity;
    items.forEach((b, i) => { const r = b.getBoundingClientRect(); const d = kind === "rail" ? Math.abs(e.clientY - (r.top + r.height / 2)) : Math.abs(e.clientX - (r.left + r.width / 2)); if (d < bd) { bd = d; best = i; } });
    return best;
  };
  const scrubTo = (kind, el, e) => { const id = NAV[Math.max(0, Math.min(NAV.length - 1, scrubIndex(kind, el, e)))]?.id; if (id && id !== scrubRef.current.last) { scrubRef.current.last = id; go(id); } };
  const scrubHandlers = (kind) => ({
    onPointerDown: (e) => {
      if (e.button > 0) return;
      const el = e.currentTarget, pid = e.pointerId;
      const start = (ev) => { const st = scrubRef.current; if (!st || st.active) return; st.active = true; setScrub(kind); try { el.setPointerCapture(pid); } catch {} try { navigator.vibrate?.(8); } catch {} scrubTo(kind, el, ev); };
      scrubRef.current = { kind, el, pid, x: e.clientX, y: e.clientY, active: false, last: tab, start, timer: setTimeout(() => start(e), 280) };
    },
    onPointerMove: (e) => {
      const st = scrubRef.current; if (!st || st.pid !== e.pointerId) return;
      if (!st.active) { const d = kind === "bar" ? Math.abs(e.clientX - st.x) : Math.abs(e.clientY - st.y); if (d > 10) { clearTimeout(st.timer); st.start(e); } return; }
      scrubTo(kind, st.el, e);
    },
    onPointerUp: () => { const st = scrubRef.current; if (!st) return; clearTimeout(st.timer); if (st.active) { suppressClick.current = true; setTimeout(() => (suppressClick.current = false), 50); } scrubRef.current = null; setScrub(null); },
    onPointerCancel: () => { const st = scrubRef.current; if (st) clearTimeout(st.timer); scrubRef.current = null; setScrub(null); },
    onClickCapture: (e) => { if (suppressClick.current) { e.preventDefault(); e.stopPropagation(); } },
    onContextMenu: (e) => e.preventDefault(),
  });


  /* ---------------- Imaging state ---------------- */
  const cvRef = useRef(null), boxRef = useRef(null), nvRef = useRef(null), rasRef = useRef(null), fileRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [scan, setScan] = useState(null); // { label, dims, pix, min, max, isHU }
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [readout, setReadout] = useState("");
  const [view, setView] = useState(0);
  const [win, setWin] = useState({ lo: -600, hi: 1400, preset: "bone" });
  const [slicePos, setSlicePos] = useState(500);
  const [clip, setClip] = useState(0);
  const [clipAz, setClipAz] = useState(270);
  const [touch, setTouch] = useState(8);
  const [pen, setPen] = useState("off");
  const [penSize, setPenSize] = useState(3);
  const [thr, setThr] = useState([300, 3000]);
  const [seg, setSeg] = useState({ vox: 0, ml: 0 });
  const [segMsg, setSegMsg] = useState("");
  const [meshOpt, setMeshOpt] = useState({ ds: 2, sm: 4 });
  const [expMsg, setExpMsg] = useState("");
  const [lastCrash] = useState(() => lastCrumb());
  const [lowMem, setLowMemState] = useState(() => { try { return localStorage.getItem("pocket-slicer-lowmem") === "1" || !!lastCrash; } catch { return !!lastCrash; } });
  const setLowMem = (v) => { setLowMemState(v); try { localStorage.setItem("pocket-slicer-lowmem", v ? "1" : "0"); } catch {} };
  useEffect(() => { if (lastCrash) setLowMem(true); }, []);
  const tick = () => new Promise((r) => setTimeout(r, 30));
  const nv = () => nvRef.current;

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const n = new Niivue({ backColor: [0, 0, 0, 1], show3Dcrosshair: true, isColorbar: false, dragAndDropEnabled: false,
          multiplanarLayout: 2, multiplanarShowRender: 1, loadingText: "", crosshairColor: [1, 0.35, 0.24, 0.9], crosshairWidth: 1,
          isOrientCube: false, clipPlaneColor: [0, 0, 0, 0] });
        await n.attachToCanvas(cvRef.current);
        if (!alive) return;
        n.setSliceType(0);
        n.onLocationChange = (d) => setReadout(d.string || "");
        n.onDrawingChanged = () => setTimeout(stats, 0);
        nvRef.current = n; setReady(true);
      } catch (e) { setErr("This browser can't start the 3D viewer (WebGL2 needed)."); }
    })();
    const ro = typeof ResizeObserver !== "undefined" && new ResizeObserver(() => { try { nvRef.current?.resizeListener(); } catch {} });
    ro && boxRef.current && ro.observe(boxRef.current);
    return () => { alive = false; ro && ro.disconnect(); };
  }, []);

  const stats = () => {
    const n = nv(), bm = n && n.drawBitmap;
    if (!bm || !n.volumes.length) return;
    let c = 0; for (let i = 0; i < bm.length; i++) if (bm[i]) c++;
    const p = n.volumes[0].pixDimsRAS;
    setSeg({ vox: c, ml: (c * p[1] * p[2] * p[3]) / 1000 });
  };

  const fileRef2 = useRef(null);
  const [dzIn, setDzIn] = useState("");
  async function show(file, label, factor = 1, full = null, z = null) {
    fileRef2.current = file;
    const n = nv(); if (!n) return;
    setBusy("Loading volume…"); setErr(""); await tick();
    try {
      for (const v of [...n.volumes]) n.removeVolume(v);
      if (n.drawBitmap) n.closeDrawing();
      rasRef.current = null;
      crumb("building the viewer");
      const img = await NVImage.loadFromFile({ file, name: file.name });
      crumb("sending the volume to the GPU");
      n.addVolume(img);
      const v = n.volumes[0];
      const sl = isFinite(v.hdr.scl_slope) && v.hdr.scl_slope !== 0 ? v.hdr.scl_slope : 1, si = isFinite(v.hdr.scl_inter) ? v.hdr.scl_inter : 0;
      let mn = Infinity, mx = -Infinity; const im = v.img;
      for (let i = 0; i < im.length; i++) { const x = im[i]; if (x < mn) mn = x; if (x > mx) mx = x; }
      const a0 = mn * sl + si, a1 = mx * sl + si, lo = Math.floor(Math.min(a0, a1)), hi = Math.ceil(Math.max(a0, a1));
      const isHU = lo < -500 && lo > -4000 && hi > 200;
      setScan({ label, dims: v.dimsRAS.slice(1, 4), pix: v.pixDimsRAS.slice(1, 4), min: lo, max: hi, isHU, factor, full, z, gz: /\.gz$/i.test(file.name) });
      setDzIn(z ? String(+z.dz.toFixed(3)) : "");
      setThr([isHU ? 300 : Math.round(lo + (hi - lo) / 2), hi]);
      setWin(isHU ? { lo: -600, hi: 1400, preset: "bone" } : { lo: v.robust_min, hi: v.robust_max, preset: "auto" });
      n.createEmptyDrawing(); n.drawAddUndoBitmap();
      setSeg({ vox: 0, ml: 0 }); setSegMsg(""); setExpMsg("");
      setTimeout(() => crumb(null), 1500);
    } catch (e) { crumb(null); setErr("Could not open: " + (e.message || e)); }
    setBusy("");
  }
  async function openFiles(list) {
    if (!ready) return;
    setBusy("Reading files…"); setErr(""); await tick();
    try { const r = await readScan(list, setBusy, voxelBudget(lowMem)); await show(r.file, r.label, r.factor, r.full, r.z); }
    catch (e) { crumb(null); setBusy(""); setErr(e.message || String(e)); }
  }
  async function loadPhantom() { if (!ready) return; setBusy("Generating test phantom…"); await tick(); await show(phantom(), "Test phantom"); }

  /* ---- push UI state into NiiVue ---- */
  useEffect(() => { const n = nv(), v = n?.volumes[0]; if (!v) return; v.cal_min = win.lo; v.cal_max = win.hi; n.updateGLVolume(); }, [win, scan]);
  useEffect(() => {
    const n = nv(); if (!n) return; n.setSliceType(view);
    const ax = view === 1 ? 1 : view === 2 ? 0 : 2; setSlicePos(Math.round(n.scene.crosshairPos[ax] * 1000));
  }, [view, ready]);
  useEffect(() => {
    const n = nv(); if (!n) return;
    n.opts.dragMode = touch;
    n.opts.mouseEventConfig = { leftButton: { primary: touch }, rightButton: 3, centerButton: 3 };
    n.opts.touchEventConfig = { singleTouch: touch, doubleTouch: 3 };
  }, [touch, ready]);
  useEffect(() => {
    const n = nv(); if (!n) return;
    if (pen === "off" || !scan) { n.setDrawingEnabled(false); return; }
    n.opts.penSize = penSize; n.setPenValue(+pen, false); n.setDrawingEnabled(true);
    if (view > 3) setView(0);
  }, [pen, penSize, scan, ready]);
  useEffect(() => { const n = nv(); if (!n) return; n.setClipPlane(clip ? [0.5 - clip / 100, clipAz, 0] : [2, 0, 0]); }, [clip, clipAz, ready]);
  const moveSlice = (val) => {
    setSlicePos(val); const n = nv(); if (!n?.volumes.length) return;
    const ax = view === 1 ? 1 : view === 2 ? 0 : 2;
    n.scene.crosshairPos[ax] = Math.min(0.999, Math.max(0.001, val / 1000)); n.drawScene(); n.createOnLocationChange?.();
  };

  /* ---- slice spacing fix ---- */
  async function respace(newDz) {
    const z = scan?.z, f = fileRef2.current;
    if (!z || !f || !(newDz > 0) || Math.abs(newDz - z.dz) < 1e-6) return;
    setBusy("Re-spacing slices…");
    try { const nf = await respaceNifti(f, newDz / z.dz); await show(nf, scan.label, scan.factor, scan.full, { ...z, dz: newDz, src: "set by you" }); }
    catch (e) { setBusy(""); setErr(e.message || String(e)); }
  }

  /* ---- segmentation ---- */
  async function threshold() {
    const n = nv(); if (!n?.volumes.length) return;
    setBusy("Thresholding…"); await tick();
    if (!rasRef.current) { const v = n.volumes[0], s = v.hdr.scl_slope, b = v.hdr.scl_inter; rasRef.current = { a: v.img2RAS(), s: isFinite(s) && s !== 0 ? s : 1, b: isFinite(b) ? b : 0 }; }
    const { a, s, b } = rasRef.current, bm = n.drawBitmap, [lo, hi] = thr;
    for (let i = 0; i < bm.length; i++) { const x = a[i] * s + b; bm[i] = x >= lo && x <= hi ? 1 : 0; }
    n.drawAddUndoBitmap(); n.refreshDrawing(true); stats(); setSegMsg(""); setBusy("");
  }
  async function largest() {
    const n = nv(); if (!n?.drawBitmap) return;
    setBusy("Finding the largest piece…"); await tick();
    const pieces = keepLargest(n.drawBitmap, n.volumes[0].dimsRAS);
    n.drawAddUndoBitmap(); n.refreshDrawing(true); stats(); setBusy("");
    setSegMsg(pieces ? `Kept 1 of ${pieces.toLocaleString("en")} pieces.` : "Nothing segmented yet.");
  }
  const undo = () => { const n = nv(); if (n?.drawBitmap) { n.drawUndo(); setTimeout(stats, 0); } };
  const clearSeg = () => { const n = nv(); if (!n?.drawBitmap) return; n.drawBitmap.fill(0); n.drawAddUndoBitmap(); n.refreshDrawing(true); stats(); setSegMsg(""); };

  /* ---- export ---- */
  async function saveFile(filename, blob) {
    if (inArtifact()) {
      const d = await window.claude.use("downloads");
      if (!d) throw { code: "unavailable" };
      return d.save({ filename, data: blob });
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  async function exportMesh() {
    const n = nv(); setExpMsg("");
    if (!n?.drawBitmap || !seg.vox) { setExpMsg("Segment something first, in the Segment tab."); return; }
    setBusy("Building surface…"); await tick();
    let blob, name, tris;
    try {
      const v = n.volumes[0], mesh = buildMesh(n.drawBitmap, v.dimsRAS, v.pixDimsRAS, meshOpt.ds, meshOpt.sm);
      tris = mesh.nt;
      setBusy(`Writing ${tris.toLocaleString("en")} triangles…`); await tick();
      const buf = stl(mesh);
      if (inArtifact()) { // the artifact viewer saves .zip but not .stl
        const zip = new JSZip(); zip.file("segmentation.stl", buf);
        blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 4 } }); name = "segmentation-stl.zip";
      } else { blob = new Blob([buf], { type: "model/stl" }); name = "segmentation.stl"; }
    } catch (e) { setBusy(""); setExpMsg("Mesh failed: " + (e.message || e) + ". Try a lower detail."); return; }
    setBusy("");
    try { await saveFile(name, blob); setExpMsg(`Saved ${tris.toLocaleString("en")} triangles (${(blob.size / 1048576).toFixed(1)} MB).`); }
    catch (e) { setExpMsg(e?.code === "declined" ? "Save cancelled." : e?.code === "host_unavailable" ? "This app can't save files. Open the page in a browser." : e?.code === "unavailable" ? "Saving isn't available in this view." : "Could not save: " + (e?.message || e?.code || e)); }
  }

  /* ================= Tabs ================= */
  const L = scan ? `${scan.dims.join("×")} · ${scan.pix.map((p) => p.toFixed(2)).join("×")} mm${scan.factor > 1 ? ` · ${scan.factor}× smaller` : ""}` : "";
  const level = Math.round((win.lo + win.hi) / 2), width = Math.max(1, Math.round(win.hi - win.lo));
  const setLW = (lv, wd) => setWin({ lo: lv - wd / 2, hi: lv + wd / 2, preset: "" });
  const rMin = scan ? scan.min : -1000, rMax = scan ? scan.max : 3000;
  const off = !scan;

  const ViewTab = (
    <div className="grid gap-3">
      <Card title="Window" icon={SunMedium}>
        <div className="flex flex-wrap gap-2 mb-1">
          {PRESETS.map(([k, l, w]) => (
            <Btn key={k} on={win.preset === k} disabled={off || (w && !scan?.isHU)} onClick={() => { const v = nv()?.volumes[0]; setWin(w ? { lo: w[0], hi: w[1], preset: k } : { lo: v.robust_min, hi: v.robust_max, preset: "auto" }); }}>{l}</Btn>
          ))}
        </div>
        <Slider label="Level" min={rMin} max={rMax} value={level} onChange={(lv) => setLW(lv, width)} />
        <Slider label="Width" min={1} max={Math.max(2, rMax - rMin)} value={width} onChange={(wd) => setLW(level, wd)} />
      </Card>
      {scan?.z && (
        <Card title="Proportions" icon={Ruler} right={scan.z.dz / scan.z.px > 1.5 || scan.z.src.startsWith("assumed") ? <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[rgb(var(--warn)/0.15)] text-[rgb(var(--warn))]">check</span> : null}>
          <p className="text-[13px] text-[rgb(var(--ink3))] mb-2">Slices are <span className="font-mono text-[rgb(var(--ink))]">{+scan.z.dz.toFixed(3)} mm</span> apart ({scan.z.src}); pixels are <span className="font-mono text-[rgb(var(--ink))]">{+scan.z.px.toFixed(3)} mm</span>. If the scan looks stretched or squashed, fix it here.</p>
          <div className="flex flex-wrap gap-2 items-center">
            <Btn on={Math.abs(scan.z.dz - scan.z.px) < 1e-4} onClick={() => respace(scan.z.px)}>Cubic voxels ({+scan.z.px.toFixed(3)} mm)</Btn>
            <label className="flex items-center gap-2">
              <input inputMode="decimal" value={dzIn} onChange={(e) => setDzIn(e.target.value.replace(",", "."))} className="w-[5.5rem] min-h-[44px] rounded-xl bg-[rgb(var(--bg))] border border-[rgb(var(--line))] px-3 font-mono text-base text-[rgb(var(--ink))] focus:outline-none focus:border-[rgb(var(--ink3))]" aria-label="Slice spacing in mm" />
              <span className="text-[13px] text-[rgb(var(--mute))]">mm</span>
            </label>
            <Btn onClick={() => respace(parseFloat(dzIn))} disabled={!(parseFloat(dzIn) > 0)}>Apply</Btn>
          </div>
        </Card>
      )}
      <Card title="Slice" icon={Layers}>
        <Slider label="Position" min={0} max={1000} value={slicePos} onChange={moveSlice} out={Math.round(slicePos / 10) + "%"} />
        <p className="text-[12px] text-[rgb(var(--mute))]">Moves through the {view === 1 ? "coronal" : view === 2 ? "sagittal" : "axial"} slices.</p>
      </Card>
      <Card title="3D view" icon={Box}>
        <Slider label="Cut away" min={0} max={100} value={clip} onChange={setClip} out={clip ? clip + "%" : "off"} />
        <div className="flex flex-wrap gap-2 mt-1">
          <Btn disabled={off} onClick={() => { setClipAz((a) => (a + 90) % 360); if (!clip) setClip(40); setView(4); }}><Scissors size={16} />Rotate cut</Btn>
          <Btn disabled={off} onClick={() => { setClip(0); nv()?.setRenderAzimuthElevation(110, 15); nv()?.setPan2Dxyzmm([0, 0, 0, 1]); }}><RotateCw size={16} />Reset view</Btn>
        </div>
      </Card>
    </div>
  );
  const MeasureTab = (
    <div className="grid gap-3">
      <Card title="One finger does" icon={Crosshair}>
        <div className="grid grid-cols-2 gap-2">
          {TOUCH.map(([m, l, Ic]) => <Btn key={m} on={touch === m} onClick={() => { setPen("off"); setTouch(m); }} className="justify-start"><Ic size={16} />{l}</Btn>)}
        </div>
        <p className="mt-3 text-[12px] text-[rgb(var(--mute))]">Distance: drag across a slice. Angle: drag the first arm, then tap where the second ends. Two fingers pinch to zoom.</p>
      </Card>
      <Btn variant="danger" disabled={off} onClick={() => { const n = nv(); n.clearAllMeasurements ? n.clearAllMeasurements() : (n.clearMeasurements(), n.clearAngles()); n.drawScene(); }}><Trash2 size={16} />Clear measurements</Btn>
    </div>
  );
  const SegmentTab = (
    <div className="grid gap-3">
      <Card className="!p-4"><div className="flex gap-8"><Stat label="Segmented" value={seg.ml < 10 ? seg.ml.toFixed(2) : seg.ml.toFixed(1)} unit="mL" /><Stat label="Voxels" value={seg.vox.toLocaleString("en")} /></div></Card>
      <Card title="Threshold" icon={Wand2}>
        <Slider label="Min" min={rMin} max={rMax} value={thr[0]} onChange={(x) => setThr([x, Math.max(x, thr[1])])} />
        <Slider label="Max" min={rMin} max={rMax} value={thr[1]} onChange={(x) => setThr([Math.min(x, thr[0]), x])} />
        <div className="flex flex-wrap gap-2 mt-1">
          <Btn variant="primary" disabled={off} onClick={threshold}>Apply threshold</Btn>
          <Btn disabled={off} onClick={largest}>Keep largest piece</Btn>
        </div>
      </Card>
      <Card title="Paint" icon={Paintbrush}>
        <div className="grid grid-cols-3 gap-2 mb-1">
          {[["off", "Off", CircleOff], ["1", "Paint", Paintbrush], ["0", "Erase", Eraser]].map(([k, l, Ic]) => <Btn key={k} on={pen === k} disabled={off && k !== "off"} onClick={() => setPen(k)}><Ic size={16} />{l}</Btn>)}
        </div>
        <Slider label="Brush" min={1} max={15} value={penSize} onChange={setPenSize} out={penSize + " vx"} />
      </Card>
      <div className="flex flex-wrap gap-2">
        <Btn disabled={off} onClick={undo}><Undo2 size={16} />Undo</Btn>
        <Btn variant="danger" disabled={off} onClick={clearSeg}><Trash2 size={16} />Clear all</Btn>
      </div>
      {segMsg && <p className="text-[13px] text-[rgb(var(--ink3))] px-1">{segMsg}</p>}
    </div>
  );
  const ExportTab = (
    <div className="grid gap-3">
      <Card title="Surface mesh (STL)" icon={Box}>
        <Slider label="Detail" min={1} max={4} value={5 - meshOpt.ds} onChange={(x) => setMeshOpt((o) => ({ ...o, ds: 5 - x }))} out={DETAIL[meshOpt.ds - 1]} />
        <Slider label="Smoothing" min={0} max={10} value={meshOpt.sm} onChange={(x) => setMeshOpt((o) => ({ ...o, sm: x }))} />
        <Btn variant="primary" className="w-full mt-2" disabled={off} onClick={exportMesh}><Download size={16} />Build & save STL</Btn>
        <p className="mt-3 text-[12px] text-[rgb(var(--mute))]">Built from the current segmentation, in millimetres. More detail means more triangles and memory; use ½ or ⅓ for large scans.{inArtifact() ? " Here it is saved inside a .zip." : ""}</p>
        {expMsg && <p className="mt-2 text-[13px] text-[rgb(var(--ink2))]">{expMsg}</p>}
      </Card>
    </div>
  );

  /* ================= Menu, sheet and chrome ================= */
  const menuPos = (() => {
    if (!menu) return {};
    const W = window.innerWidth, H = window.innerHeight, r = menu.rect, M = 12;
    let sat = 0;
    try { const pr = document.createElement("div"); pr.style.cssText = "position:fixed;top:0;height:env(safe-area-inset-top);visibility:hidden"; document.body.appendChild(pr); sat = pr.offsetHeight; pr.remove(); } catch {}
    const leftSide = r.left < W / 2;
    const h = leftSide ? { left: r.right + 10 } : (r.top > H - 110 ? { right: Math.max(10, W - r.right) } : { right: W - r.left + 10 });
    const maxHeight = `calc(100dvh - ${sat + M}px - env(safe-area-inset-bottom) - ${M}px)`;
    if (r.top > H - 110) return { ...h, bottom: H - r.top + 10, maxHeight, transformOrigin: `bottom ${leftSide ? "left" : "right"}` };
    if (!leftSide && r.bottom < 140) return { right: Math.max(10, W - r.right), top: r.bottom + 8, maxHeight, transformOrigin: "top right" };
    if ((r.top + r.bottom) / 2 < H / 2) return { ...h, top: Math.max(sat + 8, r.top), maxHeight, transformOrigin: `top ${leftSide ? "left" : "right"}` };
    return { ...h, bottom: Math.max(M, H - r.bottom), maxHeight, transformOrigin: `bottom ${leftSide ? "left" : "right"}` };
  })();
  const MENU_ITEMS = [
    { icon: FolderOpen, label: "Open scan", sub: "DICOM .zip, .dcm or NIfTI", run: pickFiles },
    { icon: FlaskConical, label: "Load test phantom", sub: "A made-up head volume to try things on", run: loadPhantom },
    { icon: Info, label: "Scan & help", sub: scan ? scan.label : "What Pocket Slicer can open", run: openSheet },
    ...(fsEnabled ? [{ icon: isFs ? Minimize2 : Maximize2, label: isFs ? "Exit full screen" : "Full screen", run: toggleFs }] : []),
    { icon: UnfoldHorizontal, label: "Preview unfold", run: () => playAnim("unfold") },
    { icon: FoldHorizontal, label: "Preview fold", run: () => playAnim("fold") },
  ];
  const Menu = menu && (
    <div className="fixed inset-0 z-50" onClick={() => closeMenu()}>
      <div role="menu" className={`pop ${menu.closing ? "closing" : ""} fixed min-w-[244px] overflow-y-auto overscroll-contain p-1.5 rounded-2xl bg-[rgb(var(--card)/0.92)] backdrop-blur-xl border border-[rgb(var(--line))] shadow-[0_16px_48px_rgba(0,0,0,0.35)]`} style={menuPos} onClick={(e) => e.stopPropagation()}>
        {MENU_ITEMS.map((it, i) => (
          <button key={it.label} role="menuitem" onClick={() => closeMenu(it.run)} className="pop-item w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl text-left hover:bg-[rgb(var(--hover))] active:bg-[rgb(var(--hover))] active:scale-[0.98] transition-transform" style={{ animationDelay: `${40 + i * 30}ms` }}>
            <it.icon size={18} className="text-[rgb(var(--ink3))] shrink-0" />
            <span className="min-w-0"><span className="block text-[15px] text-[rgb(var(--ink))]">{it.label}</span>{it.sub && <span className="block text-[12px] text-[rgb(var(--mute))] truncate max-w-[220px]">{it.sub}</span>}</span>
          </button>
        ))}
      </div>
    </div>
  );
  const Sheet = sheet && (
    <div className={`scrim ${sheet === "closing" ? "closing" : ""} fixed inset-0 z-50 bg-black/50 flex items-end md:items-center justify-center md:p-3`} onClick={closeSheet}>
      <div role="dialog" aria-label="Scan and help" className={`sheet avoid-strip min-w-0 ${sheet === "closing" ? "closing" : ""} bg-[rgb(var(--card))] border border-[rgb(var(--line))] rounded-t-[28px] md:rounded-[24px] w-full max-w-md max-h-[88dvh] flex flex-col [overflow:clip]`}
        style={{ paddingBottom: "max(18px, env(safe-area-inset-bottom))", "--dy": `${Math.max(0, dragY)}px`, ...(sheet === "open" && dragY ? { transform: `translateY(${dragY}px)`, transition: "none" } : sheet === "open" ? { transition: "transform .45s cubic-bezier(.32,.72,0,1)" } : {}) }}
        onClick={(e) => e.stopPropagation()}>
        <div onScroll={onScrollThumb} className="vclip flex-1 min-h-0 overflow-y-auto overscroll-contain flex flex-col">
          <div className="sticky top-0 z-10 bg-[rgb(var(--card))] px-4 pt-2 pb-2 cursor-grab touch-none select-none" onPointerDown={onDragStart} onPointerMove={onDragMove} onPointerUp={onDragEnd} onPointerCancel={onDragEnd}>
            <div className="mx-auto mb-2 h-[5px] w-10 rounded-full bg-[rgb(var(--faint))] md:hidden" />
            <div className="flex items-center justify-between">
              <h2 className="text-[17px] font-semibold text-[rgb(var(--ink))]">Scan & help</h2>
              <button onPointerDown={(e) => e.stopPropagation()} onClick={closeSheet} aria-label="Close" className="w-9 h-9 rounded-full bg-[rgb(var(--hover))] flex items-center justify-center text-[rgb(var(--ink3))] active:scale-90 transition-transform"><X size={16} /></button>
            </div>
          </div>
          <div className="px-4 pb-4">
            {scan ? (
              <div className="rounded-2xl bg-[rgb(var(--bg))] border border-[rgb(var(--line))] p-4 grid grid-cols-2 gap-4">
                <div className="col-span-2 min-w-0"><div className="text-[12px] text-[rgb(var(--mute))]">Series</div><div className="text-[15px] truncate">{scan.label}</div></div>
                <Stat label="Size" value={scan.dims.join("×")} />
                <Stat label="Voxel" value={scan.pix.map((p) => p.toFixed(2)).join("×")} unit="mm" />
                <Stat label="Range" value={`${scan.min}…${scan.max}`} />
                <Stat label="Units" value={scan.isHU ? "HU" : "raw"} />
                {scan.factor > 1 && <p className="col-span-2 text-[12px] text-[rgb(var(--mute))]">Original {scan.full.join("×")} was averaged down {scan.factor}× per axis so it fits in this device's memory.</p>}
              </div>
            ) : <p className="text-[13px] text-[rgb(var(--mute))]">No scan open yet.</p>}
            <Group title="Open">
              <Row icon={FolderOpen} label="Open scan" sub="Zip a DICOM folder in Files, then pick the .zip" onClick={() => { closeSheet(); setTimeout(pickFiles, 320); }} />
              <Row icon={FlaskConical} label="Load test phantom" onClick={() => { closeSheet(); loadPhantom(); }} />
            </Group>
            <Group title="Memory">
              <Row icon={Layers} label="Low-memory mode" sub={`Shrinks scans to about ${Math.round(voxelBudget(true) / 1e6)} M voxels instead of ${Math.round(voxelBudget(false) / 1e6)} M`} onClick={() => setLowMem(!lowMem)} right={<span className={`w-11 h-7 rounded-full p-0.5 transition-colors ${lowMem ? "bg-[rgb(var(--ink))]" : "bg-[rgb(var(--line))]"}`}><span className={`block w-6 h-6 rounded-full bg-[rgb(var(--bg))] shadow transition-transform ${lowMem ? "translate-x-4" : ""}`} /></span>} />
            </Group>
            <div className="mt-4 text-[13px] leading-relaxed text-[rgb(var(--ink3))] space-y-2 sel">
              <p>Reads DICOM (single files or a whole series, uncompressed, JPEG 2000, JPEG-LS, JPEG Lossless, baseline JPEG and RLE) plus NIfTI (.nii, .nii.gz). Big scans are shrunk to fit memory.</p>
              <p>Everything runs on this device. Nothing is uploaded.</p>
              <p>For viewing and learning only. Not a medical device and not for diagnosis.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  const VIEWS = { view: ViewTab, measure: MeasureTab, segment: SegmentTab, export: ExportTab };
  const TITLES = { view: "View", measure: "Measure", segment: "Segment", export: "Export" };
  const idx = TAB_ORDER.indexOf(tab);
  const VIEW_ITEMS = [[0, "Axial"], [1, "Coronal"], [2, "Sagittal"], [4, "3D"], [3, "Grid"]];

  return (
    <div
      className={`fixed inset-0 overflow-hidden bg-[rgb(var(--bg))] text-[rgb(var(--ink))] ${boot ? "booting" : ""} ${relayout && !anim ? "relayout" : ""} ${scrub ? "scrubbing" : ""} m-${mode} ${span ? "spanned" : ""} ${anim ? (anim.type === "unfold" ? "unfold-run" : "fold-run") : ""}`}
      style={{ fontFamily: "Inter, system-ui, sans-serif", "--hinge": `${span ? span.hinge : 0}px`, "--seg": `${span ? span.seg : 0}px` }}
    >
      <style>{UNFOLD_CSS + SLICER_CSS}</style>
      <input ref={fileRef} type="file" multiple className="hidden" onChange={(e) => { const f = [...(e.target.files || [])]; e.target.value = ""; if (f.length) openFiles(f); }} />

      {/* ===== Sidebar: desktop ===== */}
      {hasSidebar && (
        <aside className="flex fixed inset-y-0 left-0 z-30 flex-col border-r border-[rgb(var(--line))] bg-[rgb(var(--bg))] px-3" style={{ width: 240, paddingTop: "max(20px, calc(env(safe-area-inset-top) + 10px))", paddingBottom: "max(16px, env(safe-area-inset-bottom))", paddingLeft: "max(12px, env(safe-area-inset-left))" }}>
          <div className="flex items-center gap-2.5 px-2"><Logo className="h-8 w-8" /><div className="text-[19px] font-semibold tracking-tight">Pocket Slicer</div></div>
          <div className="px-2 font-mono text-[11px] text-[rgb(var(--mute))] mt-1 mb-5 truncate">{scan ? scan.label : "No scan open"}</div>
          <nav className="space-y-1">
            {NAV.map((n) => (
              <button key={n.id} data-tab onClick={() => go(n.id)} className={`w-full min-h-[48px] flex items-center gap-3.5 px-3 rounded-2xl text-[15px] transition-colors ${tab === n.id ? "bg-[rgb(var(--card))] text-[rgb(var(--ink))]" : "text-[rgb(var(--ink2))] hover:bg-[rgb(var(--hover))]"}`}>
                <n.icon size={20} className="shrink-0" /> <span className="truncate">{n.label}</span>
              </button>
            ))}
          </nav>
          <div className="mt-auto flex items-center gap-2 pt-3">
            <button onClick={openMenu} aria-label="More" className="w-12 h-12 rounded-full bg-[rgb(var(--card))] border border-[rgb(var(--line))] flex items-center justify-center text-[rgb(var(--ink2))] active:scale-90 transition-transform"><MoreHorizontal size={20} /></button>
            <button onClick={pickFiles} aria-label="Open scan" className="ml-auto w-12 h-12 rounded-full bg-[rgb(var(--ink))] text-[rgb(var(--bg))] flex items-center justify-center shadow-md active:scale-90 transition-transform"><FolderOpen size={20} /></button>
          </div>
        </aside>
      )}

      <div className="h-[100dvh] flex flex-col" style={{ paddingLeft: hasSidebar ? 240 : 0 }}>
        <header className="rail-pad shrink-0 relative z-30 bg-[rgb(var(--bg)/0.9)] backdrop-blur border-b border-[rgb(var(--line))] py-2 flex items-center gap-3" style={{ paddingTop: mode === "folded" || mode === "landscape" ? "14px" : "max(14px, calc(env(safe-area-inset-top) + 4px))", paddingBottom: "10px", paddingLeft: "max(20px, calc(env(safe-area-inset-left) + 8px))", paddingRight: "max(16px, env(safe-area-inset-right))" }}>
          <div className="min-w-0 flex-1">
            <div className={`${hasSidebar ? "hidden" : "flex"} items-center gap-1.5 text-[12px] leading-5 text-[rgb(var(--mute))] min-w-0`}><Logo className="h-[18px] w-[18px] shrink-0" /><span className="font-semibold text-[rgb(var(--ink))] shrink-0">Pocket Slicer</span>{scan && mode !== "portrait" && <span className="font-mono truncate">· {L}</span>}</div>
            <h1 className="text-[17px] leading-6 font-semibold truncate">{TITLES[tab]}{hasSidebar && scan && <span className="ml-2 font-mono text-[12px] font-normal text-[rgb(var(--mute))]">{L}</span>}</h1>
          </div>
        </header>

        <div className="rail-mar work">
          <div className="vcol">
            <div ref={boxRef} className="vbox">
              <canvas ref={cvRef} />
              {scan && readout && <div className="absolute left-3 top-2.5 right-3 font-mono text-[11px] text-white/85 truncate pointer-events-none [text-shadow:0_1px_2px_#000]">{readout}</div>}
              {!scan && (
                <div className="absolute inset-0 grid place-content-center text-center gap-3 p-6 text-[#f2f2f2] bg-[radial-gradient(ellipse_at_50%_40%,#262626,#000_70%)]">
                  <Logo className="h-12 w-12 mx-auto [--ink:242_242_242]" />
                  <h2 className="text-[22px] font-semibold leading-tight">Open a scan to start</h2>
                  <p className="text-[14px] text-white/55 max-w-[32ch] mx-auto">DICOM as a .zip, single .dcm files, or NIfTI. Everything stays on this device.</p>
                  <div className="flex gap-2 justify-center flex-wrap">
                    <button onClick={pickFiles} disabled={!ready} className="min-h-[44px] px-4 rounded-xl bg-white text-black font-semibold text-sm inline-flex items-center gap-2 active:scale-95 transition-transform disabled:opacity-40"><FolderOpen size={16} />Open files</button>
                    <button onClick={loadPhantom} disabled={!ready} className="min-h-[44px] px-4 rounded-xl border border-white/20 text-white text-sm inline-flex items-center gap-2 active:scale-95 transition-transform disabled:opacity-40"><FlaskConical size={16} />Test phantom</button>
                  </div>
                  {err && <p className="text-[13px] text-[#f87171] max-w-[34ch] mx-auto">{err}</p>}
                  {lastCrash && !err && (
                    <div className="sel mx-auto max-w-[36ch] rounded-2xl border border-white/15 bg-white/5 px-3 py-2.5 text-left text-[12px] leading-relaxed text-white/75">
                      <div className="font-semibold text-white">Last time the app closed while {lastCrash.stage}.</div>
                      {lastCrash.files && <div className="font-mono text-[11px] break-all">{lastCrash.files}</div>}
                      {(lastCrash.series || lastCrash.codec) && <div className="font-mono text-[11px]">{[lastCrash.series, lastCrash.codec, lastCrash.factor > 1 && `${lastCrash.factor}× smaller`, lastCrash.entries && `${lastCrash.entries} files, biggest ${lastCrash.biggest}`, lastCrash.budget].filter(Boolean).join(" · ")}</div>}
                      <div className="mt-1">Low-memory mode is on now. Try again.</div>
                    </div>
                  )}
                </div>
              )}
              {scan && err && <div className="absolute left-3 right-3 top-9 rounded-xl bg-black/75 text-[#f87171] text-[13px] px-3 py-2">{err}</div>}
              {busy && <div className="busy-pill absolute left-1/2 -translate-x-1/2 bottom-3 rounded-full bg-black/80 backdrop-blur text-white text-[13px] px-4 py-2 whitespace-nowrap">{busy}</div>}
            </div>
            <Seg className="my-2.5" items={VIEW_ITEMS} value={view} onChange={setView} />
          </div>

          <div className="tools">
            <div ref={scrollerRef} onScroll={onScrollThumb} className="scroller absolute top-0 bottom-0 left-0 -right-6 pr-6 overflow-y-auto overflow-x-hidden">
              <main className={`p-3 md:p-4 ${mode === "phone" ? "pb-20" : mode === "portrait" ? "pb-28" : "pb-6"}`} style={{ paddingLeft: "max(12px, env(safe-area-inset-left))", paddingRight: "max(12px, env(safe-area-inset-right))" }}>
                <div key={tab} className="tab-in" style={{ "--dir": tabDir }}>{VIEWS[tab]}</div>
              </main>
            </div>
          </div>
        </div>
      </div>

      {/* ===== Phones: classic bottom bar ===== */}
      {mode === "phone" && (
        <nav {...scrubHandlers("bar")} className="tabbar touch-none select-none [-webkit-touch-callout:none] fixed bottom-0 inset-x-0 z-40 bg-[rgb(var(--card)/0.96)] backdrop-blur border-t border-[rgb(var(--line))] grid" style={{ paddingBottom: "env(safe-area-inset-bottom)", gridTemplateColumns: `repeat(${NAV.length + 2}, minmax(0, 1fr))` }}>
          <div className="ind absolute top-1 bottom-1 left-0 px-1 pointer-events-none" style={{ width: `${100 / (NAV.length + 2)}%`, transform: `translateX(${idx * 100}%)` }}><div className={`w-full h-full rounded-2xl bg-[rgb(var(--ink)/0.08)] transition-[opacity,transform] duration-300 ${scrub === "bar" ? "opacity-100 scale-100" : "opacity-0 scale-75"}`} /></div>
          <div className="ind absolute top-0 left-0 h-[2px] flex justify-center pointer-events-none" style={{ width: `${100 / (NAV.length + 2)}%`, transform: `translateX(${idx * 100}%)` }}><div key={tab} className="blob-x h-full w-8 rounded-full bg-[rgb(var(--ink))]" /></div>
          {NAV.map((n) => (
            <button key={n.id} data-tab onClick={() => go(n.id)} className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0 text-[10px] transition-[color,transform] duration-300 ${scrub === "bar" && tab === n.id ? "scale-[1.15] -translate-y-0.5" : "active:scale-90"} ${tab === n.id ? "text-[rgb(var(--ink))]" : "text-[rgb(var(--mute))]"}`}>
              <n.icon size={18} /> <span className="truncate max-w-full px-0.5">{n.label}</span>
            </button>
          ))}
          <button onClick={pickFiles} className="min-h-[48px] flex flex-col items-center justify-center gap-0 text-[10px] text-[rgb(var(--acc))] active:scale-90 transition-transform" aria-label="Open scan"><FolderOpen size={18} /> Open</button>
          <button onClick={openMenu} className="min-h-[48px] flex flex-col items-center justify-center gap-0 text-[10px] text-[rgb(var(--mute))]" aria-label="More"><MoreHorizontal size={18} /> More</button>
        </nav>
      )}

      {/* ===== Duo unfolded portrait: centred icon tab bar at the bottom ===== */}
      {mode === "portrait" && (
        <nav key={"pb" + navKey} {...scrubHandlers("bar")} className="touch-none select-none [-webkit-touch-callout:none] fixed z-40 left-1/2 -translate-x-1/2 flex items-center p-1 rounded-[26px] bg-[rgb(var(--card)/0.96)] backdrop-blur-xl border border-[rgb(var(--line))] shadow-[0_8px_30px_rgba(0,0,0,0.3)]" style={{ bottom: "max(14px, calc(env(safe-area-inset-bottom) + 6px))" }} aria-label="Sections">
          <div className="ind absolute top-1 left-1 w-[64px] h-[48px] pointer-events-none" style={{ transform: `translateX(${idx * 64}px)` }}><div key={tab} className={`blob-x w-full h-full rounded-[22px] bg-[rgb(var(--hover))] ${scrub === "bar" ? "scale-110" : ""}`} /></div>
          {NAV.map((n) => (
            <button key={n.id} data-tab onClick={() => go(n.id)} aria-label={n.label} title={n.label} className={`relative w-[64px] h-[48px] rounded-[22px] flex items-center justify-center transition-[color,transform] duration-300 ${scrub === "bar" && tab === n.id ? "scale-[1.15]" : "active:scale-90"} ${tab === n.id ? "text-[rgb(var(--ink))]" : "text-[rgb(var(--mute))]"}`}><n.icon size={22} /></button>
          ))}
        </nav>
      )}

      {/* ===== Action pill (Open + More): right edge when folded / landscape, top-centre in portrait ===== */}
      {(mode === "folded" || mode === "landscape" || mode === "portrait") && (
        <div key={"ap" + navKey} className={`fixed z-40 flex ${mode === "portrait" ? "flex-row left-1/2 -translate-x-1/2" : "flex-col"} items-center gap-[2px] p-[2px] rounded-full bg-[rgb(var(--card)/0.96)] backdrop-blur-xl border border-[rgb(var(--line))] shadow-[0_8px_30px_rgba(0,0,0,0.25)]`}
          style={mode === "portrait" ? { top: "max(10px, calc(env(safe-area-inset-top) + 6px))" } : { right: "max(8px, calc(env(safe-area-inset-right) - 60px))", top: mode === "landscape" ? "96px" : "172px" }}>
          <button onClick={pickFiles} aria-label="Open scan" title="Open scan" className="w-[44px] h-[44px] rounded-full flex items-center justify-center text-[rgb(var(--acc))] active:scale-90 transition-transform"><FolderOpen size={21} /></button>
          <button onClick={openMenu} aria-label="More" title="More" className="w-[44px] h-[44px] rounded-full flex items-center justify-center text-[rgb(var(--ink3))] active:scale-90 transition-transform"><MoreHorizontal size={21} /></button>
        </div>
      )}

      {/* ===== Duo folded / landscape: vertical tab pill on the right ===== */}
      {(mode === "folded" || mode === "landscape") && (
        <nav key={"rl" + navKey} {...scrubHandlers("rail")} className={`rail touch-none select-none [-webkit-touch-callout:none] flex fixed z-40 transition-transform duration-300 ${scrub === "rail" ? "scale-[1.04]" : ""} flex-col items-center gap-[2px] p-[2px] rounded-full bg-[rgb(var(--card)/0.96)] backdrop-blur-xl border border-[rgb(var(--line))] shadow-[0_8px_30px_rgba(0,0,0,0.25)]`} style={{ right: "max(8px, calc(env(safe-area-inset-right) - 60px))", bottom: "max(16px, calc(env(safe-area-inset-bottom) + 8px))" }} aria-label="Sections">
          <div className="ind absolute left-[2px] top-[2px] w-[44px] h-[44px] pointer-events-none" style={{ transform: `translateY(${idx * 46}px)` }}><div key={tab} className={`blob-y w-full h-full rounded-full bg-[rgb(var(--ink))] transition-transform duration-300 ${scrub === "rail" ? "scale-[1.18] shadow-[0_6px_20px_rgba(0,0,0,0.35)]" : ""}`} /></div>
          {NAV.map((n) => (
            <button key={n.id} data-tab onClick={() => go(n.id)} aria-label={n.label} title={n.label} className={`relative w-[44px] h-[44px] rounded-full flex items-center justify-center transition-[color,transform] duration-300 ${scrub === "rail" && tab === n.id ? "scale-[1.18]" : "active:scale-90"} ${tab === n.id ? "text-[rgb(var(--bg))]" : "text-[rgb(var(--ink3))] hover:text-[rgb(var(--ink))]"}`}><n.icon size={21} /></button>
          ))}
        </nav>
      )}
      <div ref={thumbRef} className="thumb" aria-hidden="true" />
      {Sheet}
      {Menu}
    </div>
  );

}
