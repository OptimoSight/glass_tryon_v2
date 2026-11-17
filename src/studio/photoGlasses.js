// Builds a THREE.Group from traced geometry (cm). Same conventions/materials as the procedural frames.
import * as THREE from 'three';
import { bend, finish, planarUV, lensGeometry, addNosePads, addTemples } from '../tryon/glassesFactory.js';
import { makeAcetate, makeMetal, makeLensMaterial, makePadMaterial } from '../tryon/materials.js';

const V2 = THREE.Vector2;
const toHex = (rgb) => '#' + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

/** Fill background pixels with the nearest frame colour so texture edges don't bleed white. */
function frameTexture(an, maxSize = 1024) {
  const { img, plate } = an, { w, h, data } = img, out = new Uint8ClampedArray(w * h * 4), have = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) { if (plate[i]) { have[i] = 1; out.set(data.subarray(i * 4, i * 4 + 4), i * 4); out[i * 4 + 3] = 255; } }
  for (let pass = 0; pass < 14; pass++) { const nh = have.slice();
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (have[i]) continue;
      for (const j of [i - 1, i + 1, i - w, i + w]) if (have[j]) { out.set(out.subarray(j * 4, j * 4 + 4), i * 4); nh[i] = 1; break; } }
    have.set(nh); }
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(new ImageData(out, w, h), 0, 0);
  const s = Math.min(1, maxSize / Math.max(w, h)), c2 = document.createElement('canvas'); c2.width = Math.round(w * s); c2.height = Math.round(h * s); c2.getContext('2d').drawImage(c, 0, 0, c2.width, c2.height);
  const t = new THREE.CanvasTexture(c2); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.userData.mimeType = 'image/jpeg'; return t;
}

/**
 * @param an   result of analyze()   @param tr result of finalize()
 * @param o    { name, kind?, lens?:'auto'|'clear'|'tinted'|'mirror', texture?:'auto'|'on'|'off', templeMm?, depthMm? }
 */
export function buildFromTrace(an, tr, o = {}) {
  const info = tr.info, kind = o.kind && o.kind !== 'auto' ? o.kind : info.kind, metal = kind === 'metal';
  const rim = Math.max(0.06, tr.rimCm), D = o.depthMm ? o.depthMm / 10 : metal ? Math.min(0.22, Math.max(0.12, rim * 1.6)) : Math.min(0.65, Math.max(0.4, rim * 1.3));
  const bevel = Math.min(0.07, rim * 0.22), wrap = 0.01, tilt = 0.1;

  // ---- frame material
  const useTex = o.texture === 'on' || (o.texture !== 'off' && !metal && info.chromaStd > 16);
  let frameMat, templeMat;
  // The try-on lighting adds gloss + environment light on top of what the photo already shows, so the same colour comes out ~1.5x brighter and washed out.
  // Calibrated (measured on test frames): scale the albedo down and keep the clear-coat low so the 3D frame renders in the photo's colour.
  const CAL = o.calibrate === false ? 1 : 0.6, hex = o.color || toHex(info.frameRgb);
  const tone = (m, k) => { if (!m.map) m.color.multiplyScalar(k); else m.color.setScalar(k); return m; };
  const soften = (m) => { m.clearcoat = 0.3; m.clearcoatRoughness = 0.18; m.roughness = 0.38; m.envMapIntensity = 0.75; return m; };
  if (metal) { frameMat = templeMat = makeMetal({ color: hex, roughness: 0.28 }); tone(frameMat, 0.85); frameMat.envMapIntensity = 1; }
  else { frameMat = soften(makeAcetate({ color: hex })); templeMat = soften(makeAcetate({ color: hex })); tone(templeMat, CAL);
    if (useTex) { frameMat.map = frameTexture(an); frameMat.color.set('#ffffff'); } tone(frameMat, CAL); }
  frameMat.name = 'frame'; templeMat.name = metal ? 'frame' : 'temple';

  // ---- lens material
  const dark = 1 - info.lensLum / Math.max(1, info.bgLum), mode = o.lens || 'auto';
  let lens;
  if (mode === 'mirror') lens = { color: toHex(info.lensRgb), opacity: 0.88, mirror: 1 };
  else if (mode === 'clear' || (mode === 'auto' && info.mode === 'clear' && dark < 0.06)) lens = { color: '#f2f6f8', opacity: 0.07 };
  else { const a = info.mode === 'clear' ? Math.min(0.6, Math.max(0.12, dark * 1.3)) : Math.min(0.88, Math.max(0.4, dark * 0.95 + 0.25)); lens = { color: toHex(info.lensRgb.map((v) => v * 0.9)), opacity: +a.toFixed(2) }; }
  const lensMat = makeLensMaterial(lens); lensMat.name = 'lens';

  const root = new THREE.Group(), front = new THREE.Group(); front.rotation.x = tilt; root.add(front); root.name = o.name || 'frame';

  // ---- front plate (frame ring + bridge + whatever else is in the photo), extruded from the real outline
  const shape = new THREE.Shape(tr.outer.map(([x, y]) => new V2(x, y)));
  tr.holes.forEach((hp) => shape.holes.push(new THREE.Path(hp.map(([x, y]) => new V2(x, y)))));
  const eg = new THREE.ExtrudeGeometry(shape, { depth: D, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 3, curveSegments: 1, steps: 1 });
  eg.translate(0, 0, -(D + bevel)); bend(eg, wrap);
  let pg = finish(eg);
  if (useTex && !metal) { const p = pg.attributes.position, uv = new Float32Array(p.count * 2), { w, h } = an.img;
    for (let i = 0; i < p.count; i++) { const [px, py] = tr.toPx(p.getX(i), p.getY(i)); uv[i * 2] = px / w; uv[i * 2 + 1] = 1 - py / h; } pg.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }
  const plate = new THREE.Mesh(pg, frameMat); plate.castShadow = true; plate.name = 'front'; front.add(plate);

  // ---- lenses (slightly larger than the opening so they sit in the groove)
  tr.lens.forEach((lp, i) => {
    const c = lp.reduce((s, q) => [s[0] + q[0] / lp.length, s[1] + q[1] / lp.length], [0, 0]);
    // order by angle around the centre so the polar grid is clean
    const poly = lp.map(([x, y]) => new V2((x - c[0]) * 1.02, (y - c[1]) * 1.02)).sort((a, b) => Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x));
    const g = lensGeometry(poly, { bulge: 0.22 }); g.translate(c[0], c[1], -D * 0.5); bend(g, wrap); g.computeVertexNormals();
    const m = new THREE.Mesh(g, lensMat); m.renderOrder = 10; m.name = 'lens'; front.add(m);
  });

  // ---- nose pads (metal) and temples
  if (metal) addNosePads(front, Math.max(1.2, Math.min(2.4, tr.bridgeCm)), D, frameMat, makePadMaterial());
  const hinge = new THREE.Vector3(tr.hinge.x * 1.0, tr.hinge.y * 0.85, -D * 0.5); hinge.z -= wrap * hinge.x * hinge.x; hinge.applyEuler(front.rotation);
  const hF = metal ? Math.max(0.26, Math.min(0.4, rim * 1.2)) : Math.max(0.3, Math.min(0.6, rim * 1.0));
  addTemples(root, hinge, { metal, templeH: [hF, metal ? 0.25 : hF * 0.6], flare: 1.25, mat: templeMat, length: o.templeMm ? o.templeMm / 10 : 13.5 });
  root.traverse((n) => { if (n.isMesh) n.frustumCulled = false; });
  root.userData = { source: 'photo', kind, widthCm: +tr.widthCm.toFixed(2), scaleBasis: tr.basis, lens, textured: useTex };
  return root;
}
