import * as THREE from 'three';

/**
 * Necklaces, modelled on real jewellery photography (thin gold chain that hugs the neck, rises along its sides and disappears behind it,
 * hangs in a V on the chest; faceted emerald pendants with diamond halos).
 * Units: centimetres. Frame: origin = sternal notch (base of the throat), +X right, +Y up, +Z towards the camera.
 */
export const NECKLACES = [
  { id: 'halo', name: 'Emerald Halo', price: '$149', colors: [{ id: 'gold', name: 'Gold', swatch: '#e3b23c' }] },
  { id: 'baguette', name: 'Baguette Halo', price: '$329', colors: [{ id: 'gold', name: 'Gold', swatch: '#e3b23c' }] },
  { id: 'cabochon', name: 'Cabochon Emerald', price: '$119', colors: [{ id: 'gold', name: 'Gold', swatch: '#e3b23c' }] },
  { id: 'solitaire', name: 'Emerald Solitaire', price: '$189', colors: [{ id: 'gold', name: 'Gold', swatch: '#e3b23c' }] },
  { id: 'pearl_strand', name: 'Pearl Strand', price: '$189', colors: [{ id: 'pearl', name: 'Pearl', swatch: '#f6f3ee' }] },
];

// Neck: cylinder radius 5.3 cm, axis 3.6 cm above and 5.1 cm behind the notch. Used as a depth-only occluder.
export const NECK = { radius: 5.3, height: 22, axis: [0, 3.6, -5.1] };

/* ---------------- materials ---------------- */
let mats;
function materials() {
  if (mats) return mats;
  const metal = (color, rough, env) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 1.0, envMapIntensity: env });
  mats = {
    gold: metal(0xe8b43a, 0.14, 1.9),
    whiteGold: metal(0xe9e7e2, 0.1, 1.8),
    diamond: new THREE.MeshStandardMaterial({ color: 0xf6f8ff, metalness: 0.9, roughness: 0.02, flatShading: true, envMapIntensity: 3.4 }),
    emerald: new THREE.MeshPhysicalMaterial({ color: 0x04593a, roughness: 0.04, metalness: 0.1, clearcoat: 1.0, clearcoatRoughness: 0.02, flatShading: true, envMapIntensity: 1.7, ior: 1.57, specularIntensity: 1 }),
    cabochon: new THREE.MeshPhysicalMaterial({ color: 0x066b43, roughness: 0.07, metalness: 0.1, clearcoat: 1.0, clearcoatRoughness: 0.03, envMapIntensity: 1.6 }),
    whitePearl: new THREE.MeshPhysicalMaterial({ color: 0xf6f3ee, roughness: 0.22, metalness: 0.08, clearcoat: 1.0, clearcoatRoughness: 0.08, sheen: 0.8, sheenColor: new THREE.Color(0xfde2e4), sheenRoughness: 0.3, envMapIntensity: 1.3 }),
    shadow: new THREE.MeshBasicMaterial({ color: 0x1b0d06, transparent: true, opacity: 0.1, depthWrite: false }),
  };
  return mats;
}
let shadowTex;
function softDisc() {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(20,8,2,0.55)'); g.addColorStop(0.55, 'rgba(20,8,2,0.22)'); g.addColorStop(1, 'rgba(20,8,2,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  shadowTex = new THREE.CanvasTexture(c); return shadowTex;
}

/* ---------------- chain path ---------------- */
/** yf = height of the lowest point of the chain (where the pendant hangs). The path follows the neck, rises along its sides and goes behind it. */
function curve(yf = -6.2) {
  const V = THREE.Vector3, zf = 2.0 - 0.22 * (yf + 6.2), rc = 5.42, ring = (deg, y) => { const t = (deg * Math.PI) / 180; return [rc * Math.sin(t), y, -5.1 + rc * Math.cos(t)]; };
  // straight-ish V from the pendant up to the sides of the neck, then once round the neck (hugging it; the far half is hidden by the neck occluder)
  const right = [
    [0, yf, zf], [1.5, yf + 3.2, zf - 0.9], [3.0, yf + 7.0, -0.5], [4.4, yf + 10.3, -1.9], ring(74, yf + 12.8), ring(90, yf + 13.2),
    ring(118, 6.9), ring(148, 7.1), [0, 7.2, -10.55],
  ];
  const pts = right.map((p) => new V(p[0], p[1], p[2])), left = right.slice(1, -1).reverse().map((p) => new V(-p[0], p[1], p[2]));
  return new THREE.CatmullRomCurve3([...pts, ...left], true, 'centripetal');
}
function pearlCurve() {
  const V = THREE.Vector3;
  return new THREE.CatmullRomCurve3([
    new V(0.0, 7.2, -10.6), new V(-3.8, 6.6, -9.4), new V(-5.9, 4.6, -6.6), new V(-6.1, 2.2, -3.4), new V(-5.2, 0.1, -0.7), new V(-3.3, -2.6, 0.9), new V(-1.4, -4.7, 1.7),
    new V(0.0, -5.4, 1.9), new V(1.4, -4.7, 1.7), new V(3.3, -2.6, 0.9), new V(5.2, 0.1, -0.7), new V(6.1, 2.2, -3.4), new V(5.9, 4.6, -6.6), new V(3.8, 6.6, -9.4),
  ], true, 'centripetal');
}

const add = (parent, geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.renderOrder = 4; m.frustumCulled = false; parent.add(m); return m; };

/** A real chain: elongated links, every second one turned 90 degrees (cable chain), or round beads. */
function chain(group, cv, M, { type = 'cable', R = 0.062, tube = 0.032, pitch = 0.13 } = {}) {
  const L = cv.getLength(), n = Math.floor(L / pitch);
  const geo = type === 'ball' ? new THREE.SphereGeometry(R, 10, 8) : new THREE.TorusGeometry(R, tube, 6, 12).scale(1.7, 1, 1);
  const im = new THREE.InstancedMesh(geo, M.gold, n), m4 = new THREE.Matrix4(), T = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), ref = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const u = i / n, p = cv.getPointAt(u); cv.getTangentAt(u, T).normalize();
    ref.set(0, 0, 0); const ax = Math.abs(T.x) < Math.abs(T.y) ? (Math.abs(T.x) < Math.abs(T.z) ? 'x' : 'z') : (Math.abs(T.y) < Math.abs(T.z) ? 'y' : 'z'); ref[ax] = 1;
    A.crossVectors(T, ref).normalize(); B.crossVectors(T, A).normalize();
    if (i % 2) m4.makeBasis(T, A, B); else m4.makeBasis(T, B, A);
    m4.setPosition(p); im.setMatrixAt(i, m4);
  }
  im.instanceMatrix.needsUpdate = true; im.renderOrder = 4; im.frustumCulled = false; group.add(im);
  return im;
}

/* ---------------- gem geometry ---------------- */
/** counter-clockwise octagon (corner-cut rectangle) */
function oct(w, h, c) {
  const x = w / 2, y = h / 2;
  return [[x - c, y], [-x + c, y], [-x, y - c], [-x, -y + c], [-x + c, -y], [x - c, -y], [x, -y + c], [x, y - c]].map((p) => [p[0], p[1]]).reverse().reverse();
}
/** stack of loops (bottom to top) -> closed faceted solid; flat-shaded */
function loft(layers) {
  const pos = [], tri = (a, b, c) => pos.push(...a, ...b, ...c), n = layers[0].pts.length, P = (l, i) => [layers[l].pts[i % n][0], layers[l].pts[i % n][1], layers[l].z];
  for (let l = 0; l < layers.length - 1; l++) for (let i = 0; i < n; i++) { const a = P(l, i), b = P(l, i + 1), c = P(l + 1, i + 1), d = P(l + 1, i); tri(a, b, d); tri(b, c, d); }
  const ctr = (l) => { const s = layers[l].pts.reduce((q, p) => [q[0] + p[0] / n, q[1] + p[1] / n], [0, 0]); return [s[0], s[1], layers[l].z]; };
  const top = layers.length - 1, ct = ctr(top), cb = ctr(0);
  for (let i = 0; i < n; i++) { tri(ct, P(top, i), P(top, i + 1)); tri(cb, P(0, i + 1), P(0, i)); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
}
/** emerald (step) cut, table facing +Z */
function emeraldCut(w, h) {
  const t = Math.min(w, h), c = 0.24 * t, s = (k) => oct(w * k, h * k, c * k);
  return loft([
    { pts: oct(w * 0.3, h * 0.3, c * 0.3), z: -0.55 * t }, { pts: s(0.62), z: -0.28 * t }, { pts: s(1), z: 0 }, { pts: s(0.93), z: 0.07 * t }, { pts: s(0.74), z: 0.16 * t }, { pts: s(0.55), z: 0.22 * t },
  ]);
}
/** frame between two octagons, extruded along Z */
function ring(w, h, c, wall, depth, z = 0) {
  const sh = new THREE.Shape(), o = oct(w, h, c), i = oct(w - 2 * wall, h - 2 * wall, Math.max(0.02, c - wall)), hole = new THREE.Path();
  o.forEach((p, k) => (k ? sh.lineTo(p[0], p[1]) : sh.moveTo(p[0], p[1]))); i.forEach((p, k) => (k ? hole.lineTo(p[0], p[1]) : hole.moveTo(p[0], p[1]))); sh.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 }); g.translate(0, 0, z); return g;
}
function slab(w, h, c, depth, z = 0) {
  const sh = new THREE.Shape(); oct(w, h, c).forEach((p, k) => (k ? sh.lineTo(p[0], p[1]) : sh.moveTo(p[0], p[1])));
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 }); g.translate(0, 0, z); return g;
}
/** n evenly spaced points (with outward angle) along an octagon outline */
function along(pts, n) {
  const seg = pts.map((p, i) => { const q = pts[(i + 1) % pts.length]; return { a: p, b: q, len: Math.hypot(q[0] - p[0], q[1] - p[1]) }; }), total = seg.reduce((s, e) => s + e.len, 0), out = [];
  for (let k = 0; k < n; k++) {
    let d = ((k + 0.5) / n) * total, e = 0; while (d > seg[e].len) { d -= seg[e].len; e++; }
    const s = seg[e], u = d / s.len, dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1];
    out.push({ x: s.a[0] + dx * u, y: s.a[1] + dy * u, ang: Math.atan2(dy, dx) });
  }
  return out;
}
const diamondGeo = (r) => new THREE.IcosahedronGeometry(r, 0).scale(1, 1, 0.8);

/* ---------------- pendants (group origin = top of the pendant, where it meets the chain) ---------------- */
function bail(p, M, y = 0, mat = M.gold) {
  const t = add(p, new THREE.TorusGeometry(0.12, 0.03, 8, 16), mat, 0, y, 0); t.rotation.y = Math.PI / 2; return t;
}
function haloDiamonds(p, M, w, h, c, n, r, z) {
  const pts = along(oct(w, h, c), n), g = diamondGeo(r), im = new THREE.InstancedMesh(g, M.diamond, n), m = new THREE.Matrix4();
  pts.forEach((q, i) => { m.makeRotationZ(i * 0.9); m.setPosition(q.x, q.y, z); im.setMatrixAt(i, m); }); im.renderOrder = 4; im.frustumCulled = false; p.add(im); return im;
}

function halo(g, M, yf) {
  const p = new THREE.Group(); p.position.set(0, yf - 0.05, 2.0); g.add(p);
  bail(p, M, -0.02);
  const cy = -1.15; bail(p, M, 0.0);
  const body = new THREE.Group(); body.position.set(0, cy, 0); p.add(body);
  add(body, slab(1.5, 1.85, 0.4, 0.08, -0.12), M.gold);                                  // backplate
  add(body, ring(1.52, 1.87, 0.42, 0.12, 0.1, -0.06), M.whiteGold);                      // halo bed
  haloDiamonds(body, M, 1.33, 1.68, 0.36, 26, 0.058, 0.07);
  add(body, ring(1.04, 1.34, 0.26, 0.09, 0.12, -0.02), M.gold);                          // bezel
  add(body, emeraldCut(0.9, 1.2), M.emerald, 0, 0, 0.0);
  p.rotation.x = -0.22; return p;
}
function baguette(g, M, yf) {
  const p = new THREE.Group(); p.position.set(0, yf - 0.05, 2.0); g.add(p);
  bail(p, M, 0.0); add(p, new THREE.CylinderGeometry(0.1, 0.16, 0.3, 10), M.gold, 0, -0.2, 0);
  const body = new THREE.Group(); body.position.set(0, -1.6, 0); p.add(body);
  add(body, slab(2.4, 2.4, 0.7, 0.08, -0.12), M.gold);
  const bag = new THREE.BoxGeometry(0.1, 0.3, 0.1), pts = along(oct(1.72, 1.72, 0.52), 16), im = new THREE.InstancedMesh(bag, M.diamond, 16), m = new THREE.Matrix4(), q = new THREE.Quaternion();
  pts.forEach((s, i) => { q.setFromEuler(new THREE.Euler(0, 0, s.ang)); m.compose(new THREE.Vector3(s.x, s.y, 0.02), q, new THREE.Vector3(1, 1, 1)); im.setMatrixAt(i, m); }); im.renderOrder = 4; im.frustumCulled = false; body.add(im);
  add(body, ring(1.98, 1.98, 0.6, 0.06, 0.08, -0.04), M.whiteGold); haloDiamonds(body, M, 2.32, 2.32, 0.7, 44, 0.05, 0.05);
  add(body, ring(1.38, 1.38, 0.38, 0.09, 0.12, -0.02), M.gold);
  add(body, emeraldCut(1.18, 1.18), M.emerald, 0, 0, 0.0);
  p.scale.setScalar(0.82); p.rotation.x = -0.2; return p;
}
function cabochon(g, M, yf) {
  const p = new THREE.Group(); p.position.set(0, yf + 0.02, 2.2); g.add(p);     // sits in-line with the chain
  const stone = new THREE.SphereGeometry(0.5, 36, 24), v = stone.attributes.position, e = 0.7;
  for (let i = 0; i < v.count; i++) { const x = v.getX(i), y = v.getY(i); v.setX(i, Math.sign(x) * Math.pow(Math.abs(x), e) * 0.98); v.setY(i, Math.sign(y) * Math.pow(Math.abs(y), e) * 0.98); }
  stone.scale(1, 1, 0.55); stone.computeVertexNormals();
  add(p, stone, M.cabochon, 0, 0, 0.0);
  const rr = new THREE.Shape(), s = 0.57, k = 0.18; rr.moveTo(-s + k, -s); rr.lineTo(s - k, -s); rr.quadraticCurveTo(s, -s, s, -s + k); rr.lineTo(s, s - k); rr.quadraticCurveTo(s, s, s - k, s); rr.lineTo(-s + k, s); rr.quadraticCurveTo(-s, s, -s, s - k); rr.lineTo(-s, -s + k); rr.quadraticCurveTo(-s, -s, -s + k, -s);
  const hole = new THREE.Path(), t = 0.47; hole.moveTo(-t + k, -t); hole.lineTo(t - k, -t); hole.quadraticCurveTo(t, -t, t, -t + k); hole.lineTo(t, t - k); hole.quadraticCurveTo(t, t, t - k, t); hole.lineTo(-t + k, t); hole.quadraticCurveTo(-t, t, -t, t - k); hole.lineTo(-t, -t + k); hole.quadraticCurveTo(-t, -t, -t + k, -t); rr.holes.push(hole);
  const bz = new THREE.ExtrudeGeometry(rr, { depth: 0.12, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.025, bevelSegments: 2 }); bz.translate(0, 0, -0.1);
  add(p, bz, M.gold); add(p, new THREE.CylinderGeometry(0.5, 0.52, 0.1, 4).rotateX(Math.PI / 2).rotateZ(Math.PI / 4).scale(1, 1, 1), M.gold, 0, 0, -0.14).visible = false;
  p.rotation.x = -0.1; return p;
}
function solitaire(g, M, yf) {
  const p = new THREE.Group(); p.position.set(0, yf - 0.05, 2.0); g.add(p);
  bail(p, M, 0, M.gold);
  add(p, new THREE.TorusGeometry(0.27, 0.06, 10, 28), M.gold, 0, -0.38, 0); add(p, diamondGeo(0.2), M.diamond, 0, -0.38, 0.04);
  const body = new THREE.Group(); body.position.set(0, -1.8, 0); p.add(body);
  add(body, ring(1.3, 1.72, 0.34, 0.12, 0.14, -0.06), M.gold);
  add(body, emeraldCut(1.1, 1.5), M.emerald, 0, 0, 0.0);
  add(body, new THREE.CylinderGeometry(0.09, 0.09, 0.2, 8), M.gold, 0, 0.86, 0);
  p.rotation.x = -0.22; return p;
}

function pearls(group, M, cv) {
  const pts = cv.getSpacedPoints(52); pts.pop();
  const sizes = [0.3, 0.34, 0.38, 0.42, 0.46], geos = sizes.map((r) => new THREE.SphereGeometry(r, 20, 14));
  pts.forEach((pt) => { const w = Math.max(0, Math.min(1, (-pt.y + 2) / 7.6)), k = Math.min(sizes.length - 1, Math.round(w * (sizes.length - 1))); add(group, geos[k], M.whitePearl, pt.x, pt.y, pt.z); });
}

/** Soft contact shadow under the chain and pendant (shown when "Soft shadows on skin" is ticked). */
function shadows(g, M, cv, pend) {
  const s = new THREE.Group(); s.userData.isShadow = true; s.visible = false;
  for (const [r, o] of [[0.1, 0.12], [0.2, 0.06]]) { const m = new THREE.Mesh(new THREE.TubeGeometry(cv, 200, r, 6, true), M.shadow.clone()); m.material.opacity = o; m.position.set(0.04, -0.12, -0.14); m.renderOrder = 3; m.frustumCulled = false; s.add(m); }
  if (pend) { const d = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.8), new THREE.MeshBasicMaterial({ map: softDisc(), transparent: true, depthWrite: false })); d.position.copy(pend.position).add(new THREE.Vector3(0.12, -1.3, -0.2)); d.rotation.x = pend.rotation.x; d.renderOrder = 3; d.frustumCulled = false; s.add(d); }
  g.add(s);
}

const DESIGNS = {
  halo: { yf: -6.4, chain: { type: 'cable' }, pend: halo },
  baguette: { yf: -6.9, chain: { type: 'ball', R: 0.065, pitch: 0.13 }, pend: baguette },
  cabochon: { yf: -5.4, chain: { type: 'cable' }, pend: cabochon },
  solitaire: { yf: -6.2, chain: { type: 'cable' }, pend: solitaire },
};

/** @returns {THREE.Group} a necklace in the notch frame */
export function buildNecklace(id) {
  const g = new THREE.Group(), M = materials();
  if (id === 'pearl_strand') { const cv = pearlCurve(); pearls(g, M, cv); shadows(g, M, cv, null); return g; }
  const d = DESIGNS[id] || DESIGNS.halo, cv = curve(d.yf);
  chain(g, cv, M, d.chain); const pend = d.pend(g, M, d.yf); shadows(g, M, cv, pend);
  return g;
}

export function disposeGroup(g) { g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.userData?.own) o.material.dispose?.(); }); }
