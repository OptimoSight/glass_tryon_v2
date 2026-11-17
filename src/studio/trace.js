// Photo -> frame geometry, entirely in the browser (no server, no ML model).
// Pipeline: background model -> mask -> lens holes (clear lenses) or erosion (tinted lenses) -> outline loops -> real-world scale.

const MAXW = 900;

export function toCanvas(bitmap, maxW = MAXW) {
  const s = Math.min(1, maxW / bitmap.width), w = Math.round(bitmap.width * s), h = Math.round(bitmap.height * s);
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true }); ctx.drawImage(bitmap, 0, 0, w, h);
  return { canvas, w, h, data: ctx.getImageData(0, 0, w, h).data };
}

/* ---------- background model (handles gradients / vignettes) ---------- */
function blur1D(a, n, ch, r) {
  const out = new Float32Array(a.length), win = 2 * r + 1;
  for (let c = 0; c < ch; c++) {
    let sum = 0; for (let i = -r; i <= r; i++) sum += a[Math.min(n - 1, Math.max(0, i)) * ch + c];
    for (let i = 0; i < n; i++) { out[i * ch + c] = sum / win; sum += a[Math.min(n - 1, i + r + 1) * ch + c] - a[Math.max(0, i - r) * ch + c]; }
  }
  return out;
}
function backgroundDistance(d, w, h) {
  const S = 4, top = new Float32Array(w * 3), bot = new Float32Array(w * 3), left = new Float32Array(h * 3), right = new Float32Array(h * 3);
  for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) { let t = 0, b = 0; for (let k = 0; k < S; k++) { t += d[(k * w + x) * 4 + c]; b += d[((h - 1 - k) * w + x) * 4 + c]; } top[x * 3 + c] = t / S; bot[x * 3 + c] = b / S; }
  for (let y = 0; y < h; y++) for (let c = 0; c < 3; c++) { let l = 0, r = 0; for (let k = 0; k < S; k++) { l += d[(y * w + k) * 4 + c]; r += d[(y * w + w - 1 - k) * 4 + c]; } left[y * 3 + c] = l / S; right[y * 3 + c] = r / S; }
  const T = blur1D(top, w, 3, w >> 3), B = blur1D(bot, w, 3, w >> 3), L = blur1D(left, h, 3, h >> 3), R = blur1D(right, h, 3, h >> 3);
  const dist = new Float32Array(w * h), bg = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) { const v = y / (h - 1);
    for (let x = 0; x < w; x++) { const u = x / (w - 1); let e = 0;
      for (let c = 0; c < 3; c++) { const b = 0.5 * (T[x * 3 + c] * (1 - v) + B[x * 3 + c] * v + L[y * 3 + c] * (1 - u) + R[y * 3 + c] * u); bg[(y * w + x) * 3 + c] = b; const df = d[(y * w + x) * 4 + c] - b; e += df * df; }
      dist[y * w + x] = Math.sqrt(e); } }
  return { dist, bg };
}
function otsu(dist) {
  const hist = new Float64Array(256); for (let i = 0; i < dist.length; i++) hist[Math.min(255, dist[i] | 0)]++;
  const total = dist.length; let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let wB = 0, sB = 0, best = 0, th = 0;
  for (let i = 0; i < 256; i++) { wB += hist[i]; if (!wB) continue; const wF = total - wB; if (!wF) break; sB += i * hist[i]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2; if (v > best) { best = v; th = i; } }
  return th;
}

/* ---------- connected components ---------- */
function label(bin, w, h) {
  const lab = new Int32Array(w * h), areas = [0], bbox = [null], cen = [null], touches = [false]; let n = 0; const stack = new Int32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (!bin[i] || lab[i]) continue; n++; let sp = 0; stack[sp++] = i; lab[i] = n;
    let a = 0, x0 = w, y0 = h, x1 = 0, y1 = 0, sx = 0, sy = 0, tb = false;
    while (sp) { const p = stack[--sp], x = p % w, y = (p / w) | 0; a++; sx += x; sy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (x === 0 || y === 0 || x === w - 1 || y === h - 1) tb = true;
      if (x > 0 && bin[p - 1] && !lab[p - 1]) { lab[p - 1] = n; stack[sp++] = p - 1; } if (x < w - 1 && bin[p + 1] && !lab[p + 1]) { lab[p + 1] = n; stack[sp++] = p + 1; }
      if (y > 0 && bin[p - w] && !lab[p - w]) { lab[p - w] = n; stack[sp++] = p - w; } if (y < h - 1 && bin[p + w] && !lab[p + w]) { lab[p + w] = n; stack[sp++] = p + w; } }
    areas.push(a); bbox.push([x0, y0, x1, y1]); cen.push([sx / a, sy / a]); touches.push(tb);
  }
  return { lab, n, areas, bbox, cen, touches };
}

/* ---------- distance transform (chamfer 3-4) ---------- */
function distanceTransform(bin, w, h) {
  const INF = 1e9, d = new Float32Array(w * h); for (let i = 0; i < d.length; i++) d[i] = bin[i] ? INF : 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!d[i]) continue; let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + 3); if (y > 0) { v = Math.min(v, d[i - w] + 3); if (x > 0) v = Math.min(v, d[i - w - 1] + 4); if (x < w - 1) v = Math.min(v, d[i - w + 1] + 4); } d[i] = v; }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (!d[i]) continue; let v = d[i];
    if (x < w - 1) v = Math.min(v, d[i + 1] + 3); if (y < h - 1) { v = Math.min(v, d[i + w] + 3); if (x < w - 1) v = Math.min(v, d[i + w + 1] + 4); if (x > 0) v = Math.min(v, d[i + w - 1] + 4); } d[i] = v; }
  for (let i = 0; i < d.length; i++) d[i] /= 3; return d; // ~pixels
}


/** Morphological closing (dilate then erode by r px) using the distance transform. */
function closeMask(m, w, h, r) {
  const inv = new Uint8Array(w * h); for (let i = 0; i < inv.length; i++) inv[i] = m[i] ? 0 : 1;
  const dI = distanceTransform(inv, w, h), dil = new Uint8Array(w * h); for (let i = 0; i < dil.length; i++) dil[i] = m[i] || dI[i] <= r ? 1 : 0;
  const dD = distanceTransform(dil, w, h), out = new Uint8Array(w * h); for (let i = 0; i < out.length; i++) out[i] = m[i] || dD[i] > r ? 1 : 0;
  return out;
}

/* ---------- boundary loops (pixel-edge tracing) ---------- */
function traceLoops(bin, w, h) {
  const W = w + 1, next = new Map();
  const add = (a, b) => { const l = next.get(a); l ? l.push(b) : next.set(a, [b]); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (!bin[y * w + x]) continue;
    if (y === 0 || !bin[(y - 1) * w + x]) add(y * W + x, y * W + x + 1);
    if (x === w - 1 || !bin[y * w + x + 1]) add(y * W + x + 1, (y + 1) * W + x + 1);
    if (y === h - 1 || !bin[(y + 1) * w + x]) add((y + 1) * W + x + 1, (y + 1) * W + x);
    if (x === 0 || !bin[y * w + x - 1]) add((y + 1) * W + x, y * W + x); }
  const loops = [];
  for (const [start] of next) {
    while (next.get(start)?.length) {
      const pts = []; let cur = start, prevDir = null;
      for (let guard = 0; guard < 4e6; guard++) {
        const outs = next.get(cur); if (!outs || !outs.length) break;
        let k = 0; if (outs.length > 1 && prevDir) { // prefer the right-most turn so diagonal pixels stay separate
          const cx = cur % W, cy = (cur / W) | 0; let bestS = -9;
          outs.forEach((o, i) => { const dx = (o % W) - cx, dy = ((o / W) | 0) - cy, sc = prevDir[0] * dy - prevDir[1] * dx; /* cross: >0 = right turn */ if (sc > bestS) { bestS = sc; k = i; } }); }
        const nx = outs.splice(k, 1)[0], cx = cur % W, cy = (cur / W) | 0, dx = (nx % W) - cx, dy = ((nx / W) | 0) - cy;
        if (!prevDir || prevDir[0] !== dx || prevDir[1] !== dy) pts.push([cx, cy]); prevDir = [dx, dy]; cur = nx; if (cur === start) break;
      }
      if (pts.length > 3) loops.push(pts);
    }
  }
  return loops;
}
const area = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; a += x1 * y2 - x2 * y1; } return a / 2; };
const perim = (p) => { let L = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; L += Math.hypot(b[0] - a[0], b[1] - a[1]); } return L; };

/** Uniform resample + gaussian smoothing of a closed polyline. */
function smoothLoop(p, step = 2.2, sigma = 2.2, minN = 48, maxN = 420) {
  const L = perim(p), n = Math.min(maxN, Math.max(minN, Math.round(L / step))), out = [], seg = [];
  let acc = 0; const cum = [0]; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; acc += Math.hypot(b[0] - a[0], b[1] - a[1]); cum.push(acc); }
  let j = 0; for (let i = 0; i < n; i++) { const t = (i / n) * acc; while (cum[j + 1] < t) j++; const a = p[j], b = p[(j + 1) % p.length], f = (t - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]); out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); }
  const sp = acc / n, r = Math.max(1, Math.ceil((3 * sigma) / sp)), wts = []; let ws = 0; for (let k = -r; k <= r; k++) { const v = Math.exp(-0.5 * (k * sp / sigma) ** 2); wts.push(v); ws += v; }
  return out.map((_, i) => { let x = 0, y = 0; for (let k = -r; k <= r; k++) { const q = out[(i + k + n * 4) % n], v = wts[k + r] / ws; x += q[0] * v; y += q[1] * v; } return [x, y]; });
}
const resample = (p, n) => { const L = perim(p), cum = [0]; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const out = []; let j = 0; for (let i = 0; i < n; i++) { const t = (i / n) * L; while (cum[j + 1] < t) j++; const a = p[j], b = p[(j + 1) % p.length], f = (t - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]); out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); } return out; };
const centroid = (p) => { let x = 0, y = 0; p.forEach((q) => { x += q[0]; y += q[1]; }); return [x / p.length, y / p.length]; };
const bboxOf = (p) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; p.forEach(([x, y]) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }); return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 }; };
const median = (a) => { const s = Array.from(a).sort((x, y) => x - y); return s[(s.length - 1) >> 1] ?? 0; };

/* ======================= main analysis ======================= */
/**
 * @param {{canvas,w,h,data}} img from toCanvas()
 * @param {{sensitivity?:number, kind?:'auto'|'acetate'|'metal', rimPct?:number, lensMode?:'auto'|'clear'|'solid'}} o
 */
export function analyze(img, o = {}) {
  const { w, h, data } = img, sens = o.sensitivity ?? 1, kindOpt = o.kind || 'auto';
  const { dist, bg } = backgroundDistance(data, w, h);
  const ot = otsu(dist), thr = Math.min(60, Math.max(16, 0.45 * ot * sens));
  let mask = new Uint8Array(w * h); for (let i = 0; i < mask.length; i++) mask[i] = dist[i] > thr ? 1 : 0;
  // Bridge hairline gaps (thin wire bridges/hinges) and grow the closing radius until the frame is one piece.
  const base = mask, rStep = Math.max(2, Math.round(w * 0.006)), rMax = Math.round(w * 0.035); let r = Math.max(2, Math.round(w * 0.007)), cc, keep, maxA, kept;
  for (;;) {
    mask = closeMask(base, w, h, r); cc = label(mask, w, h); if (cc.n === 0) throw new Error('No glasses found. Use a plain, evenly lit background.');
    maxA = Math.max(...cc.areas.slice(1)); keep = new Uint8Array(cc.n + 1); kept = 0; for (let k = 1; k <= cc.n; k++) { keep[k] = cc.areas[k] >= 0.02 * maxA ? 1 : 0; kept += keep[k]; }
    if (kept <= 1 || r >= rMax) break; r = Math.min(rMax, r + rStep);
  }
  if (kept > 1) o.warn?.('The frame looks split into separate pieces in the photo (thin or washed-out bridge). Re-shoot with more contrast, or raise Background sensitivity.');
  for (let i = 0; i < mask.length; i++) mask[i] = keep[cc.lab[i]] ? 1 : 0;
  let x0 = w, y0 = h, x1 = 0, y1 = 0; for (let k = 1; k <= cc.n; k++) if (keep[k]) { const b = cc.bbox[k]; x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]); }
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, bArea = bw * bh;
  if (bw < w * 0.25) throw new Error('Glasses look too small in the photo — crop closer.');
  if (x0 < 2 || y0 < 2 || x1 > w - 3 || y1 > h - 3) o.warn?.('The glasses touch the photo edge — leave a margin around them.');

  // holes: background-coloured regions enclosed by the frame
  const inv = new Uint8Array(w * h); for (let i = 0; i < inv.length; i++) inv[i] = mask[i] ? 0 : 1;
  const hc = label(inv, w, h), holes = [];
  for (let k = 1; k <= hc.n; k++) { if (hc.touches[k]) continue; const a = hc.areas[k];
    if (a < 0.02 * bArea) { for (let i = 0; i < inv.length; i++) if (hc.lab[i] === k) mask[i] = 1; /* highlight/dust inside the frame: fill */ } else if (a >= 0.03 * bArea) holes.push(k); }
  holes.sort((a, b) => hc.areas[b] - hc.areas[a]);
  let mode = o.lensMode || 'auto', lensIds = null;
  if (mode !== 'solid' && holes.length >= 2) {
    const a = holes[0], b = holes[1], dx = Math.abs(hc.cen[a][0] - hc.cen[b][0]);
    if (hc.areas[b] / hc.areas[a] > 0.45 && dx > 0.15 * bw) { lensIds = [a, b]; mode = 'clear'; }
  }
  const info = { thr: +thr.toFixed(1), otsu: ot, mode: 'clear' };
  let lensMasks, rimPx;
  if (lensIds) {
    lensMasks = lensIds.map((id) => { const m = new Uint8Array(w * h); for (let i = 0; i < m.length; i++) m[i] = hc.lab[i] === id ? 1 : 0; return m; });
  } else { // tinted / filled lenses: shrink the mask by the rim thickness; what remains are the lenses
    info.mode = 'solid';
    const dtm = distanceTransform(mask, w, h);
    const metalGuess = kindOpt === 'metal'; const pct = (o.rimPct ?? (metalGuess ? 3.5 : 10)) / 100; rimPx = Math.max(2, pct * bh);
    const er = new Uint8Array(w * h); for (let i = 0; i < er.length; i++) er[i] = dtm[i] > rimPx ? 1 : 0;
    const ec = label(er, w, h); const ids = []; for (let k = 1; k <= ec.n; k++) if (ec.areas[k] >= 0.03 * bArea) ids.push(k); ids.sort((a, b) => ec.areas[b] - ec.areas[a]);
    if (!ids.length) throw new Error('Could not find the lenses. Try a lower "Rim thickness".');
    const mk = (pred) => { const m = new Uint8Array(w * h); for (let i = 0; i < m.length; i++) m[i] = pred(i) ? 1 : 0; return m; };
    if (ids.length === 1) { const cx = ec.cen[ids[0]][0]; lensMasks = [mk((i) => ec.lab[i] === ids[0] && i % w < cx), mk((i) => ec.lab[i] === ids[0] && i % w >= cx)]; }
    else lensMasks = ids.slice(0, 2).map((id) => mk((i) => ec.lab[i] === id));
    // Colour refinement: where frame and lens differ in colour, the true lens edge is where the colour changes — no guessing needed.
    try {
      const med3 = (m) => { const a = [[], [], []]; for (let i = 0; i < m.length; i++) if (m[i]) for (let c = 0; c < 3; c++) a[c].push(data[i * 4 + c]); return a.map(median); };
      const edge = new Uint8Array(w * h); for (let i = 0; i < edge.length; i++) edge[i] = mask[i] && dtm[i] <= 2.5 ? 1 : 0;
      const frameC = med3(edge), coreC = lensMasks.map(med3), dd = (i, c) => Math.hypot(data[i * 4] - c[0], data[i * 4 + 1] - c[1], data[i * 4 + 2] - c[2]);
      const sep = Math.min(...coreC.map((c) => Math.hypot(c[0] - frameC[0], c[1] - frameC[1], c[2] - frameC[2])));
      if (sep > 55) {
        const grown = lensMasks.map((core, k) => { const cand = new Uint8Array(w * h); for (let i = 0; i < cand.length; i++) cand[i] = mask[i] && (core[i] || dd(i, coreC[k]) < dd(i, frameC)) ? 1 : 0;
          const lc = label(cand, w, h); let best = 0, bn = 0; const cnt = new Int32Array(lc.n + 1); for (let i = 0; i < core.length; i++) if (core[i]) cnt[lc.lab[i]]++; for (let q = 1; q <= lc.n; q++) if (cnt[q] > bn) { bn = cnt[q]; best = q; }
          const out = new Uint8Array(w * h); for (let i = 0; i < out.length; i++) out[i] = lc.lab[i] === best ? 1 : 0;
          const invl = new Uint8Array(w * h); for (let i = 0; i < invl.length; i++) invl[i] = out[i] ? 0 : 1; const hl = label(invl, w, h); for (let q = 1; q <= hl.n; q++) if (!hl.touches[q] && hl.areas[q] < 0.05 * bArea) for (let i = 0; i < out.length; i++) if (hl.lab[i] === q) out[i] = 1; // highlights
          return out; });
        const ok = grown.every((g, k) => { let a = 0, b = 0; for (let i = 0; i < g.length; i++) { a += g[i]; b += lensMasks[k][i]; } return a >= b && a < 2.2 * b; });
        if (ok) { lensMasks = grown; rimPx = 0; info.lensBy = 'colour'; }
      }
    } catch (e) { console.warn('colour lens refinement skipped', e); }
  }
  // plate = frame pixels with the lens regions cut out
  const plate = new Uint8Array(w * h); for (let i = 0; i < plate.length; i++) plate[i] = mask[i] && !lensMasks[0][i] && !lensMasks[1][i] ? 1 : 0;

  // loops
  const loops = traceLoops(plate, w, h).map((p) => ({ p, a: area(p) }));
  loops.sort((a, b) => Math.abs(b.a) - Math.abs(a.a)); const outer = loops[0], sgn = Math.sign(outer.a);
  const outerPts = smoothLoop(outer.p);
  const lensLoops = lensMasks.map((m) => { const ls = traceLoops(m, w, h).map((p) => ({ p, a: Math.abs(area(p)) })).sort((a, b) => b.a - a.a)[0]; return smoothLoop(ls.p, 2.2, 2.2, 64, 160); });
  const holeLoops = lensLoops.sort((a, b) => centroid(a)[0] - centroid(b)[0]);
  // plate holes = the lens loops; extra small hole loops (rare) are ignored

  // rim thickness estimate from the plate
  const dtp = distanceTransform(plate, w, h); const vals = []; for (let i = 0; i < dtp.length; i++) if (plate[i] && dtp[i] > 1.5) vals.push(dtp[i]);
  vals.sort((a, b) => a - b); const rimHalf = vals.length ? vals[Math.floor(vals.length * 0.9)] : 3, rimThickPx = 2 * rimHalf;

  // colours
  const frameRgb = [0, 0, 0], samp = [[], [], []]; let lumList = [];
  for (let i = 0; i < plate.length; i++) if (plate[i] && dtp[i] >= Math.min(2, rimHalf * 0.5)) { for (let c = 0; c < 3; c++) samp[c].push(data[i * 4 + c]); lumList.push(0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]); }
  for (let c = 0; c < 3; c++) frameRgb[c] = median(samp[c]);
  let cs1 = 0, cs2 = 0, cm1 = 0, cm2 = 0, cn = 0; const c1l = [], c2l = [];
  for (let i = 0; i < plate.length; i++) if (plate[i] && dtp[i] >= Math.min(2, rimHalf * 0.5)) { const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2]; c1l.push(r - b); c2l.push(g - (r + b) / 2); cm1 += r - b; cm2 += g - (r + b) / 2; cn++; }
  cm1 /= Math.max(1, cn); cm2 /= Math.max(1, cn); for (let k = 0; k < cn; k++) { cs1 += (c1l[k] - cm1) ** 2; cs2 += (c2l[k] - cm2) ** 2; }
  const chromaStd = Math.sqrt((cs1 + cs2) / Math.max(1, cn));
  const lumMean = lumList.reduce((s, v) => s + v, 0) / Math.max(1, lumList.length), lumStd = Math.sqrt(lumList.reduce((s, v) => s + (v - lumMean) ** 2, 0) / Math.max(1, lumList.length));
  const sat = (Math.max(...frameRgb) - Math.min(...frameRgb)) / (Math.max(...frameRgb) + 1);

  let lensRgb = [0, 0, 0], lensLum = 0, bgLum = 0, n = 0; const bgRgb = [0, 0, 0];
  lensMasks.forEach((m) => { for (let i = 0; i < m.length; i++) if (m[i]) { for (let c = 0; c < 3; c++) { lensRgb[c] += data[i * 4 + c]; bgRgb[c] += bg[i * 3 + c]; } n++; } });
  lensRgb = lensRgb.map((v) => v / n); const bgm = bgRgb.map((v) => v / n);
  lensLum = 0.2126 * lensRgb[0] + 0.7152 * lensRgb[1] + 0.0722 * lensRgb[2]; bgLum = 0.2126 * bgm[0] + 0.7152 * bgm[1] + 0.0722 * bgm[2];

  const rimRatio = rimThickPx / Math.max(1, bboxOf(holeLoops[0]).w);
  const kind = kindOpt !== 'auto' ? kindOpt : (rimRatio < 0.045 || (info.mode === 'clear' && rimRatio < 0.07) ? 'metal' : (sat > 0.35 && lumStd < 30 && rimRatio < 0.09 ? 'metal' : 'acetate'));
  Object.assign(info, { frameRgb, chromaStd: +chromaStd.toFixed(1), lumStd: +lumStd.toFixed(1), sat: +sat.toFixed(2), rimRatio: +rimRatio.toFixed(3), kind, lensRgb, bgRgb: bgm, lensLum, bgLum });
  return { img, mask, plate, lensMasks, outer: outerPts, holes: holeLoops, bbox: { x0, y0, x1, y1, w: bw, h: bh }, rimPx: info.mode === 'solid' ? rimPx : null, rimThickPx, info, sgn };
}


/* ---------- geometry guards ---------- */
function pip([x, y], poly) { let ins = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins; } return ins; }
function edgeDist([x, y], poly) { let m = 1e9; for (let i = 0; i < poly.length; i++) { const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length], dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); m = Math.min(m, Math.hypot(x - ax - t * dx, y - ay - t * dy)); } return m; }
/** Triangulation needs every hole strictly inside the outline; smoothing can push thin-rim openings across it. */
function holesInside(outer, holes, margin) {
  return holes.map((h) => { const c = h.reduce((s, q) => [s[0] + q[0] / h.length, s[1] + q[1] / h.length], [0, 0]); let cur = h;
    for (let k = 0; k < 40; k++) { if (!cur.some((p) => !pip(p, outer) || edgeDist(p, outer) < margin)) break; cur = cur.map(([x, y]) => [c[0] + (x - c[0]) * 0.99, c[1] + (y - c[1]) * 0.99]); } return cur; });
}

/* ======================= to real-world geometry (cm, y up) ======================= */
export function finalize(an, m = {}) {
  const { holes, outer, info } = an, grow = info.mode === 'solid' ? an.rimPx : 0;
  // grow eroded lens loops back to the real lens edge
  const growLoop = (p) => { const c = centroid(p); return p.map(([x, y]) => { const dx = x - c[0], dy = y - c[1], L = Math.hypot(dx, dy) || 1; return [x + (dx / L) * grow, y + (dy / L) * grow]; }); };
  const lens = holes.map((p) => (grow ? growLoop(p) : p));
  // level the photo: line through the two lens centres
  const c1 = centroid(lens[0]), c2 = centroid(lens[1]), ang = Math.atan2(c2[1] - c1[1], c2[0] - c1[0]), mid = [(c1[0] + c2[0]) / 2, (c1[1] + c2[1]) / 2];
  const rot = (p) => { const dx = p[0] - mid[0], dy = p[1] - mid[1], ca = Math.cos(-ang), sa = Math.sin(-ang); return [dx * ca - dy * sa, dx * sa + dy * ca]; };
  const L2 = lens.map((p) => p.map(rot)), O2 = outer.map(rot), H2 = holes.map((p) => p.map(rot));
  const lb = L2.map(bboxOf), ob = bboxOf(O2);
  // pixel -> cm scale from the numbers the client knows (frame width > lens width > default 14 cm)
  let cmPerPx, basis;
  if (m.frameWidthMm) { cmPerPx = m.frameWidthMm / 10 / ob.w; basis = 'frame width'; }
  else if (m.lensWidthMm && m.bridgeMm) { cmPerPx = (m.lensWidthMm + m.bridgeMm) / 10 / Math.hypot(c2[0] - c1[0], c2[1] - c1[1]); basis = 'lens + bridge (centre distance)'; }
  else if (m.lensWidthMm) { cmPerPx = m.lensWidthMm / 10 / ((lb[0].w + lb[1].w) / 2 * 1.02 + (grow ? 0 : 2 * an.rimThickPx)); basis = 'lens width'; }
  else { cmPerPx = 14 / ob.w; basis = 'default 140 mm frame width'; }
  const gapPx = Math.min(lb[1].x0 - lb[0].x1, 1e9);
  const lensCy = (centroid(L2[0])[1] + centroid(L2[1])[1]) / 2;
  const W = ([x, y]) => [x * cmPerPx, -(y - lensCy) * cmPerPx];
  const toPx = (X, Y) => { const rx = X / cmPerPx, ry = -Y / cmPerPx + lensCy, ca = Math.cos(ang), sa = Math.sin(ang); return [rx * ca - ry * sa + mid[0], rx * sa + ry * ca + mid[1]]; };
  const outerW = O2.map(W), lensW = L2.map((p) => p.map(W)); const holeW = holesInside(outerW, H2.map((p) => p.map(W)), 0.03);
  // hinge: outer-most plate point in the upper part of the lens
  const lensH = (lb[0].h + lb[1].h) / 2 * cmPerPx; let hinge = [0, 0]; outerW.forEach(([x, y]) => { if (y > 0.05 * lensH && y < 0.5 * lensH && Math.abs(x) > Math.abs(hinge[0])) hinge = [x, y]; });
  const warn = [];
  if (m.bridgeMm) { const meas = (gapPx - (grow ? 0 : 2 * an.rimThickPx)) * cmPerPx * 10; if (Math.abs(meas - m.bridgeMm) > 0.35 * m.bridgeMm + 3) warn.push(`Photo bridge gap ≈ ${meas.toFixed(0)} mm vs ${m.bridgeMm} mm entered — check the numbers or photo angle.`); }
  const widthCm = ob.w * cmPerPx; if (widthCm < 10 || widthCm > 17) warn.push(`Frame width ${(widthCm * 10).toFixed(0)} mm looks unusual — check lens/frame width.`);
  return { outer: outerW, holes: holeW, lens: lensW, hinge: { x: Math.abs(hinge[0]), y: hinge[1] }, widthCm, lensHcm: lensH, rimCm: an.rimThickPx * cmPerPx, bridgeCm: gapPx * cmPerPx, cmPerPx, basis, toPx, tilt: ang, warn, info };
}
