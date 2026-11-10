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
export function buildCraniumGeometry() {
  const g = new THREE.SphereGeometry(1, 56, 40);
  g.scale(8.15, 10.4, 8.6);
  g.translate(0, 1.6, -5.3);
  return g;
}
