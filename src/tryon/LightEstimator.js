// Reads a tiny downsample of the live video every ~120 ms and derives exposure, white balance and
// light direction so the glasses sit in the same lighting as the user's room.
import * as THREE from 'three';

export class LightEstimator {
  constructor() {
    this.c = document.createElement('canvas'); this.c.width = 32; this.c.height = 18;
    this.ctx = this.c.getContext('2d', { willReadFrequently: true });
    this.out = { env: 1, key: 1.6, color: new THREE.Color(1, 1, 1), dirX: 0, dirY: 0.8 };
    this._t = 0;
  }
  update(src, now) {
    if (now - this._t < 120) return false; this._t = now;
    try { this.ctx.drawImage(src, 0, 0, 32, 18); } catch { return false; }
    const d = this.ctx.getImageData(0, 0, 32, 18).data;
    let r = 0, g = 0, b = 0, n = 0, lL = 0, lR = 0, lT = 0, lB = 0, nh = 0, nv = 0;
    for (let y = 2; y < 16; y++) for (let x = 6; x < 26; x++) {
      const i = (y * 32 + x) * 4, R = d[i], G = d[i + 1], B = d[i + 2], L = 0.2126 * R + 0.7152 * G + 0.0722 * B;
      r += R; g += G; b += B; n++;
      if (x < 16) lL += L; else lR += L; if (y < 9) lT += L; else lB += L; nh++; nv++;
    }
    const mr = r / n / 255, mg = g / n / 255, mb = b / n / 255, lum = 0.2126 * mr + 0.7152 * mg + 0.0722 * mb;
    const tgtEnv = THREE.MathUtils.clamp(0.32 + lum * 1.35, 0.35, 1.45);
    const tgtKey = THREE.MathUtils.clamp(0.5 + lum * 2.6, 0.6, 2.6);
    const k = 0.25, o = this.out;
    o.env += (tgtEnv - o.env) * k; o.key += (tgtKey - o.key) * k;
    const m = Math.max(mr, mg, mb, 1e-3), tint = new THREE.Color(0.5 + 0.5 * (mr / m), 0.5 + 0.5 * (mg / m), 0.5 + 0.5 * (mb / m));
    o.color.lerp(tint, k);
    const dx = THREE.MathUtils.clamp(((lL - lR) / (lL + lR + 1)) * 6, -1, 1);   // brighter on image-left => light from -x
    const dy = THREE.MathUtils.clamp(0.7 + ((lT - lB) / (lT + lB + 1)) * 3, 0.2, 1.2);
    o.dirX += (-dx - o.dirX) * 0.15; o.dirY += (dy - o.dirY) * 0.15;
    return true;
  }
}
