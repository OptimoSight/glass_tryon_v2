import * as THREE from 'three';

function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

let _tortoise;
export function tortoiseTexture() {
  if (_tortoise) return _tortoise;
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d'), r = rng(7);
  x.fillStyle = '#b86a1c'; x.fillRect(0, 0, S, S);
  const blot = (col, n, rmin, rmax, a) => { for (let i = 0; i < n; i++) {
    const px = r() * S, py = r() * S, rad = rmin + r() * (rmax - rmin);
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      const g = x.createRadialGradient(px + ox, py + oy, 0, px + ox, py + oy, rad);
      g.addColorStop(0, col + a + ')'); g.addColorStop(1, col + '0)'); x.fillStyle = g; x.fillRect(px + ox - rad, py + oy - rad, rad * 2, rad * 2);
    } } };
  blot('rgba(232,170,60,', 40, 30, 80, 0.55);
  blot('rgba(70,28,8,', 55, 14, 55, 0.85);
  blot('rgba(30,12,4,', 22, 8, 30, 0.9);
  blot('rgba(240,200,110,', 18, 6, 18, 0.5);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return (_tortoise = t);
}

export function makeAcetate({ color = '#111111', pattern = null, roughness = 0.3 } = {}) {
  const m = new THREE.MeshPhysicalMaterial({ color, roughness, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, ior: 1.5, envMapIntensity: 1 });
  if (pattern === 'tortoise') { m.map = tortoiseTexture(); m.color.set('#ffffff'); m.roughness = 0.26; }
  return m;
}

export function makeMetal({ color = '#d4af37', roughness = 0.2 } = {}) {
  return new THREE.MeshPhysicalMaterial({ color, metalness: 1, roughness, envMapIntensity: 1.25, clearcoat: 0.2, clearcoatRoughness: 0.1 });
}

export function makePadMaterial() {
  return new THREE.MeshPhysicalMaterial({ color: '#e9e4dc', roughness: 0.25, transmission: 0, transparent: false, clearcoat: 0.6 });
}

/**
 * Lens: light is *absorbed* (tint) but reflections are *added* on top, so a nearly clear lens still shows
 * crisp highlights. Implemented with a small fragment patch (see below).
 */
export function makeLensMaterial({ color = '#ffffff', opacity = 0.1, mirror = 0, roughness = 0.015 } = {}) {
  const m = new THREE.MeshPhysicalMaterial({
    color, roughness, metalness: mirror, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false,
    clearcoat: 0, ior: 1.52, envMapIntensity: mirror ? 1.2 : 0.8,
    iridescence: mirror ? 0.2 : 0.25, iridescenceIOR: 1.35, iridescenceThicknessRange: [120, 420], // anti-reflective coating sheen
  });
  // Light model: transmitted = (1-coverage)*background, reflected/tinted light = coverage*colour.
  // Reflections *raise coverage* (instead of being added) so blending stays correct even though three blends after the sRGB
  // transform — an additive term there would wash the whole lens out into a milky haze.
  m.onBeforeCompile = (sh) => {
    const from = 'vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;';
    if (!sh.fragmentShader.includes(from)) { console.warn('lens shader patch not applied (three.js changed?)'); return; }
    sh.fragmentShader = sh.fragmentShader.replace(from, `
      float lensSpec = max(max(totalSpecular.r, totalSpecular.g), totalSpecular.b);
      float lensCover = clamp(diffuseColor.a + lensSpec, 0.0, 1.0);
      vec3 outgoingLight = (totalDiffuse * diffuseColor.a + totalSpecular + totalEmissiveRadiance) / max(lensCover, 1e-4);
      diffuseColor.a = lensCover;`);
  };
  m.customProgramCacheKey = () => 'lens-cover-v2';
  return m;
}
