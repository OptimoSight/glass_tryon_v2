// Parametric, real-scale (cm) eyewear. Local space: origin = centre of bridge, +z towards viewer,
// lens centres at y = 0, front plane at z = 0, temples run towards -z.
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeAcetate, makeMetal, makeLensMaterial, makePadMaterial } from './materials.js';

const V2 = THREE.Vector2, V3 = THREE.Vector3, TAU = Math.PI * 2, COUNT = 112;

export const STYLES = {
  wayfarer: { kind: 'acetate', w: 5.4, h: 4.1, n: 3.5, bridge: 1.7, bridgeY: 0.55, arch: 0.28, rim: [0.44, 0.34, 0.66], depth: 0.58, tilt: 0.1, wrap: 0.0095,
    morph(p, a, b) { p.x *= 1 + 0.11 * (p.y / b); p.y += 0.16 * b * Math.max(0, p.x / a) - 0.05 * b * Math.max(0, -p.x / a); }, templeH: [0.52, 0.3] },
  round: { kind: 'metal', w: 4.8, h: 4.8, n: 2, bridge: 1.9, bridgeY: 0.7, arch: 0.35, rim: [0.4, 0.4, 0.4], depth: 0.5, tilt: 0.09, wrap: 0.008, templeH: [0.4, 0.28] },
  aviator: { kind: 'metal', w: 5.9, h: 5.0, n: 2.1, bridge: 1.5, bridgeY: 0.9, arch: 0.3, rim: [0.4, 0.4, 0.4], depth: 0.5, tilt: 0.12, wrap: 0.012, double: true,
    morph(p, a, b) { const d = Math.max(0, -p.y / b); p.x *= 1 - 0.2 * d * d; p.y *= 1 + 0.06 * d; p.x += -0.12 * a * d * d; }, templeH: [0.3, 0.25] },
  cateye: { kind: 'acetate', w: 5.5, h: 4.2, n: 2.5, bridge: 1.6, bridgeY: 0.4, arch: 0.25, rim: [0.42, 0.3, 0.62], depth: 0.56, tilt: 0.1, wrap: 0.011,
    morph(p, a, b) { const o = Math.max(0, p.x / a); p.y += 0.42 * b * Math.pow(o, 1.6) * (p.y > -0.2 * b ? 1 : 0.4); p.y -= 0.08 * b * Math.max(0, -p.x / a); }, templeH: [0.46, 0.28] },
  rect: { kind: 'metal', w: 5.5, h: 3.7, n: 4.6, bridge: 1.8, bridgeY: 0.55, arch: 0.22, rim: [0.32, 0.32, 0.32], depth: 0.4, tilt: 0.1, wrap: 0.009,
    morph(p, a, b) { p.y += 0.04 * b * (p.x / a); }, templeH: [0.34, 0.24] },
};

/* ---------- helpers ---------- */
function superEllipse(a, b, n, count) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const th = (i / count) * TAU, c = Math.cos(th), s = Math.sin(th);
    const r = 1 / Math.pow(Math.pow(Math.abs(c) / a, n) + Math.pow(Math.abs(s) / b, n), 1 / n);
    out.push({ p: new V2(r * c, r * s), c, s });
  }
  return out;
}
const bend = (g, k) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) - k * p.getX(i) * p.getX(i)); return g; };
function planarUV(g) {
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) * 0.22 + p.getZ(i) * 0.12; uv[i * 2 + 1] = p.getY(i) * 0.22 + p.getZ(i) * 0.06; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}
const finish = (g, crease = Math.PI / 4) => { g = toCreasedNormals(g.index ? g.toNonIndexed() : g, crease); return planarUV(g); };
const mirrorX = (pts) => pts.map((q) => new V2(-q.x, q.y));

function roundedRectRing(rr = 0.7, seg = 4) {
  const out = [];
  [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]].forEach(([sx, sy, a0]) => {
    for (let i = 0; i <= seg; i++) { const a = (a0 + (i / seg) * 90) * Math.PI / 180; out.push([sx * (1 - rr) + rr * Math.cos(a), sy * (1 - rr) + rr * Math.sin(a)]); }
  });
  return out;
}
const RING = roundedRectRing(0.7, 4);

/** Sweep a (tapering) rounded-rect profile along a path; profile width along N, height along B. */
function sweep(points, { up = new V3(0, 1, 0), size = () => [0.2, 0.4], samples = 56, ring = RING }) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const M = ring.length, pos = [], idx = [];
  const frames = [];
  for (let s = 0; s <= samples; s++) {
    const t = s / samples, P = curve.getPoint(t), T = curve.getTangent(t).normalize();
    const N = new V3().crossVectors(up, T).normalize(), B = new V3().crossVectors(T, N).normalize(), [w, h] = size(t);
    frames.push({ P, T, N, B, w, h });
    ring.forEach(([u, v]) => { const q = P.clone().addScaledVector(N, u * w / 2).addScaledVector(B, v * h / 2); pos.push(q.x, q.y, q.z); });
  }
  for (let s = 0; s < samples; s++) for (let i = 0; i < M; i++) {
    const a = s * M + i, b = s * M + (i + 1) % M, c = (s + 1) * M + i, d = (s + 1) * M + (i + 1) % M; idx.push(a, b, c, b, d, c);
  }
  const cap = (f, flip) => {
    const c0 = pos.length / 3; pos.push(f.P.x, f.P.y, f.P.z);
    const r0 = pos.length / 3; ring.forEach(([u, v]) => { const q = f.P.clone().addScaledVector(f.N, u * f.w / 2).addScaledVector(f.B, v * f.h / 2); pos.push(q.x, q.y, q.z); });
    for (let i = 0; i < M; i++) { const a = r0 + i, b = r0 + (i + 1) % M; flip ? idx.push(c0, b, a) : idx.push(c0, a, b); }
  };
  cap(frames[0], true); cap(frames[samples], false);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return { geo: g, frames };
}

function lensGeometry(poly, { rings = 7, bulge = 0.24 } = {}) {
  const N = poly.length, pos = [], idx = [];
  for (let k = 0; k <= rings; k++) { const f = k / rings; for (let i = 0; i < N; i++) pos.push(poly[i].x * f, poly[i].y * f, bulge * (1 - f * f)); }
  for (let k = 0; k < rings; k++) for (let i = 0; i < N; i++) {
    const a = k * N + i, b = k * N + (i + 1) % N, c = (k + 1) * N + i, d = (k + 1) * N + (i + 1) % N; idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

/* ---------- main builder ---------- */
export function buildGlasses({ style = 'wayfarer', kind, frame = {}, lens = {} } = {}) {
  const S = STYLES[style] || STYLES.wayfarer; kind = kind || S.kind;
  const metal = kind === 'metal';
  const a = S.w / 2, b = S.h / 2, D = S.depth, cx = S.bridge / 2 + a;
  const bevel = metal ? 0.02 : 0.07;

  const frameMat = metal ? makeMetal({ color: frame.color || '#d4af37', roughness: frame.roughness ?? 0.2 })
    : frame.crystal ? makeLensMaterial({ color: frame.color || '#dfe9ef', opacity: 0.5, roughness: 0.05 })
    : makeAcetate({ color: frame.color || '#101011', pattern: frame.pattern });
  const lensMat = makeLensMaterial({ color: lens.color || '#ffffff', opacity: lens.opacity ?? 0.08, mirror: lens.mirror || 0 });
  const padMat = makePadMaterial();

  const root = new THREE.Group(), front = new THREE.Group(); front.rotation.x = S.tilt; root.add(front);
  const add = (parent, geo, mat, { shadow = true, order = 0, name } = {}) => {
    const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.renderOrder = order; if (name) m.name = name; parent.add(m); return m;
  };

  // outline of the right lens (outer = +x), rim thickness varies around the lens
  const base = superEllipse(a, b, S.n, COUNT).map((o) => { const p = o.p.clone(); S.morph?.(p, a, b); return { ...o, p }; });
  const thick = (o) => { const [side, bottom, top] = S.rim; return side * o.c * o.c + (o.s > 0 ? top : bottom) * o.s * o.s; };
  const outer = base.map((o) => o.p);
  const inner = base.map((o) => o.p.clone().multiplyScalar(Math.max(0.3, 1 - (metal ? 0.05 : thick(o)) / o.p.length())));

  for (const side of [1, -1]) {
    const flip = (pts) => (side === 1 ? pts : mirrorX(pts)), off = side * cx;
    const place = (g) => { g.translate(off, 0, 0); return g; };
    // lens
    const lensPoly = flip(inner).map((q) => q.clone().multiplyScalar(1.05));
    const lg = place(lensGeometry(lensPoly)); lg.translate(0, 0, -D * 0.5); bend(lg, S.wrap); lg.computeVertexNormals();
    add(front, lg, lensMat, { shadow: false, order: 10, name: 'lens' });
    // rim
    if (metal) {
      const pts = flip(inner).map((q) => new V3(q.x + off, q.y, -D * 0.5)).map((v) => v.setZ(v.z - S.wrap * v.x * v.x));
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true, 'centripetal'), COUNT * 2, S.rimR ?? 0.055, 10, true);
      add(front, planarUV(tube), frameMat);
    } else {
      const shape = new THREE.Shape(flip(outer)); shape.holes.push(new THREE.Path(flip(inner)));
      const eg = new THREE.ExtrudeGeometry(shape, { depth: D, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 4, curveSegments: 1, steps: 1 });
      eg.translate(off, 0, -(D + bevel)); bend(eg, S.wrap);
      add(front, finish(eg), frameMat);
    }
  }

  // bridge
  const bx = S.bridge / 2 + (metal ? 0.0 : 0.18), by = S.bridgeY, bz = -D * 0.5;
  const bridgePts = [-1, -0.5, 0, 0.5, 1].map((t, i) => new V3(t * bx, by + S.arch * (1 - t * t), bz - S.wrap * (t * bx) ** 2));
  const bsz = metal ? [0.11, 0.11] : [D * 0.92, 0.5];
  const br = sweep(bridgePts, { up: new V3(0, 1, 0), size: (t) => (metal ? bsz : [bsz[0], 0.5 - 0.06 * Math.sin(t * Math.PI)]), samples: 28, ring: metal ? roundedRectRing(1, 4) : RING });
  add(front, planarUV(br.geo), frameMat);
  if (S.double) { // aviator double bridge
    const p2 = bridgePts.map((v) => v.clone().add(new V3(0, -0.55, 0)));
    p2[0].x *= 1.06; p2[4].x *= 1.06;
    add(front, planarUV(sweep(p2, { size: () => [0.1, 0.1], samples: 24, ring: roundedRectRing(1, 4) }).geo), frameMat);
  }

  // nose pads (metal frames)
  if (metal) {
    for (const s of [1, -1]) {
      const arm = sweep([new V3(s * (S.bridge / 2 + 0.02), -0.2, -D * 0.5), new V3(s * (S.bridge / 2 - 0.15), -0.75, -D * 0.5 - 0.45), new V3(s * (S.bridge / 2 - 0.4), -1.25, -D * 0.5 - 0.85)],
        { size: () => [0.07, 0.07], samples: 12, ring: roundedRectRing(1, 4) });
      add(front, planarUV(arm.geo), frameMat);
      const pad = new THREE.SphereGeometry(0.32, 20, 14); pad.scale(0.55, 1.15, 0.5);
      const pm = add(front, pad, padMat); pm.position.set(s * (S.bridge / 2 - 0.5), -1.35, -D * 0.5 - 0.95); pm.rotation.set(0, s * 0.35, s * -0.12);
    }
  }

  // temples (parented to root, start at the hinge after the pantoscopic tilt)
  const hi = Math.round((metal ? 18 : 24) / 360 * COUNT), hp = outer[hi];
  const hinge = new V3(cx + hp.x + (metal ? 0.06 : 0.05), hp.y * (metal ? 0.9 : 0.75), -D * 0.5);
  hinge.z -= S.wrap * hinge.x * hinge.x; hinge.applyEuler(front.rotation);
  const flare = S.flare ?? 1.25, [hF, hB] = S.templeH;
  for (const s of [1, -1]) {
    const H = new V3(s * hinge.x, hinge.y, hinge.z), f = s * flare;
    const pts = [H.clone(), H.clone().add(new V3(f * 0.05, -0.01, -1.4)), H.clone().add(new V3(f * 0.35, -0.1, -4.6)), H.clone().add(new V3(f * 0.8, -0.38, -8.4)),
      H.clone().add(new V3(f * 1.0, -0.95, -11.3)), H.clone().add(new V3(f * 0.95, -2.2, -13.3))];
    const tw = metal ? [0.1, 0.1] : [0.2, 0];
    const t = sweep(pts, { up: new V3(0, 1, 0), samples: 72, ring: metal ? roundedRectRing(1, 4) : RING,
      size: (u) => metal ? [0.1 + 0.025 * u, hF + (hB - hF) * u * 0.5 + (u > 0.85 ? 0.08 : 0)] : [0.2 - 0.02 * u, hF + (hB - hF) * Math.min(1, u * 1.2)] });
    add(root, planarUV(t.geo), frameMat, { name: 'temple' });
  }

  root.userData = { width: 2 * (cx + a + 0.5), style, kind };
  root.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
  return root;
}
