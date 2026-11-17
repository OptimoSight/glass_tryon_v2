// Occluder geometry built from MediaPipe's canonical face mesh (units: cm, same space as the pose matrix).
import * as THREE from 'three';

export async function loadFaceData(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('canonical-face.json missing');
  return r.json();
}

export function buildFaceGeometry(data, inset = 0.12) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(data.v.flat(), 3));
  let idx = data.f.flat();
  g.setIndex(idx);
  g.computeVertexNormals();
  // make sure triangles face outwards
  const p = g.attributes.position, n = g.attributes.normal; let s = 0;
  for (let i = 0; i < p.count; i++) s += n.getX(i) * p.getX(i) + n.getY(i) * (p.getY(i) - 0) + n.getZ(i) * (p.getZ(i) - 2);
  if (s < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } g.setIndex(idx); g.computeVertexNormals(); }
  // inset a little so nose pads / bridge can rest *on* the skin instead of z-fighting with it
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) - n.getX(i) * inset, p.getY(i) - n.getY(i) * inset, p.getZ(i) - n.getZ(i) * inset);
  g.computeVertexNormals();
  return g;
}

/** Back/sides of the skull so temples vanish behind the head when it turns. */
/**
 * Head depth-mask for the temple arms, ported from OptimoSight/glass_tryon (HeadModel.SKULL / PINNA, face-occluder.js).
 * Their coordinates are relative to the eye line; ours are canonical face space, so everything is shifted by EYE.
 * - SKULL: boxy super-ellipsoid, a little NARROWER than the arms (7.45 vs ~8 cm half-width): the near arm is never clipped, the far arm
 *   still disappears behind the head. Its nose-side tip is recessed so it can never swallow the pads / bridge.
 * - PINNAE: ellipsoids where the ears are; the earpiece that drops behind the ear disappears behind them, like in a profile photo.
 */
const EYE = [0, 2.7, 4.3];
const SKULL = { a: 7.45, b: 12.2, c: 9.6, center: [0, -0.6, -11.4], eLat: 1.0, eLon: 0.55 };
const PINNA = { tragion: [7.0, -1.8, -9.6], offset: [0.6, 1.6, -1.2], radii: [1.5, 3.4, 2.4] };

function superellipsoid(a, b, c, eLat, eLon, nLon = 32, nLat = 24) {
  const sp = (w, e) => Math.sign(w) * Math.pow(Math.abs(w), e), pos = [], idx = [];
  for (let i = 0; i <= nLat; i++) {
    const phi = -Math.PI / 2 + (Math.PI * i) / nLat, cp = sp(Math.cos(phi), eLat), sn = sp(Math.sin(phi), eLat);
    for (let j = 0; j <= nLon; j++) { const th = -Math.PI + (2 * Math.PI * j) / nLon; pos.push(a * cp * sp(Math.cos(th), eLon), b * sn, c * cp * sp(Math.sin(th), eLon)); }
  }
  const row = nLon + 1;
  for (let i = 0; i < nLat; i++) for (let j = 0; j < nLon; j++) { const q = i * row + j; idx.push(q, q + row, q + 1, q + 1, q + row, q + row + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

/** @returns {THREE.BufferGeometry[]} skull + left/right ear masks, in face space */
export function buildHeadOccluders() {
  const skull = superellipsoid(SKULL.a, SKULL.b, SKULL.c, SKULL.eLat, SKULL.eLon).translate(EYE[0] + SKULL.center[0], EYE[1] + SKULL.center[1], EYE[2] + SKULL.center[2]);
  const ears = [-1, 1].map((side) => new THREE.SphereGeometry(1, 16, 12).scale(...PINNA.radii).translate(
    EYE[0] + side * (PINNA.tragion[0] + PINNA.offset[0]), EYE[1] + PINNA.tragion[1] + PINNA.offset[1], EYE[2] + PINNA.tragion[2] + PINNA.offset[2]));
  return [skull, ...ears];
}
