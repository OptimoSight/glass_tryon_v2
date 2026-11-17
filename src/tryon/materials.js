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

/**
 * Temple tips fade out around the ear (they tuck behind the ear/hair in real life). Works in glasses-local z (cm, front = 0,
 * temples run to -z), so it follows the head size automatically. Pass a cloned material.
 */
/**
 * Temple arm path (idea from OptimoSight/glass_tryon: the arm runs straight back and sits just OUTSIDE the head, so it is never clipped).
 * The engine measures, for every depth behind the hinge, how wide the head is at arm height (face mesh + skull mask) and stores the arm's
 * required x in `tab` (glasses-local cm, one entry every `step` cm). The shader pushes each arm vertex out to that x, so the arm starts exactly
 * at the hinge and leaves the face along a smooth, nearly straight line.
 */
export const TEMPLE = { pts: Array.from({ length: 12 }, () => new THREE.Vector3()), knots: { value: new Float32Array(12) }, far: { value: new THREE.Vector2() } };
TEMPLE.ptsU = { value: TEMPLE.pts };
export function fadeTemple(m, hingeAbs = 6.5, armL = 13.3, hingeYZ = [0, 0]) {
  // Arm = a straight rod built from the hinge; the shader bends it along the ear-anchored path (hinge -> ear-top bend -> down behind the ear)
  // that the engine fills into TEMPLE.pts (glasses-local, +x side). Idea + numbers from OptimoSight/glass_tryon (glasses-manager.js / head-model.js).
  m.userData.hv = new THREE.Vector3(hingeAbs, hingeYZ[0], hingeYZ[1]); m.userData.hvU = { value: m.userData.hv }; m.userData.armL = { value: armL };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tP = TEMPLE.ptsU; sh.uniforms.tK = TEMPLE.knots; sh.uniforms.tH = m.userData.hvU; sh.uniforms.tL = m.userData.armL; sh.uniforms.tFar = TEMPLE.far;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
        uniform vec3 tP[12]; uniform float tK[12]; uniform vec3 tH; uniform float tL; uniform vec2 tFar; varying float vTU; varying float vFar;
        vec3 tPt(int i, int o) { i = clamp(i, 0, 5) + o; vec3 r = tP[0]; for (int j = 1; j < 12; j++) if (j == i) r = tP[j]; return r; }
        vec3 tCurve(float u, int o) {
          int i = 0; for (int j = 1; j < 5; j++) if (u > tK[j + o]) i = j;
          float f = clamp((u - tK[i + o]) / max(tK[i + 1 + o] - tK[i + o], 1e-4), 0.0, 1.0);
          vec3 p0 = tPt(i - 1, o), p1 = tPt(i, o), p2 = tPt(i + 1, o), p3 = tPt(i + 2, o);
          if (i == 0) p0 = p1 * 2.0 - p2; if (i == 4) p3 = p2 * 2.0 - p1;
          float f2 = f * f, f3 = f2 * f;
          return 0.5 * ((2.0 * p1) + (-p0 + p2) * f + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * f2 + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * f3);
        }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float tSg = position.x < 0.0 ? -1.0 : 1.0;
        float tU = clamp((tH.z - position.z) / tL, 0.0, 1.0);
        vec3 tC = tCurve(tU, position.x < 0.0 ? 6 : 0); vTU = tU; vFar = position.x < 0.0 ? tFar.y : tFar.x;
        transformed = vec3(tSg * tC.x + (position.x - tSg * tH.x), tC.y + (position.y - tH.y), tC.z);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n varying float vTU; varying float vFar;')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.a *= (1.0 - smoothstep(0.6, 0.9, vTU)) * (1.0 - vFar * smoothstep(0.02, 0.07, vTU)); if (gl_FragColor.a < 0.03) discard;');
  };
  m.transparent = true; m.depthWrite = true;
  m.customProgramCacheKey = () => 'temple-path-v9';
  return m;
}
