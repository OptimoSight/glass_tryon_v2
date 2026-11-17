// One Euro filter (Casiez et al. 2012): heavy smoothing when still (kills jitter),
// light smoothing when moving fast (kills lag). Vector + quaternion variants.
import * as THREE from 'three';

const alphaFor = (dt, fc) => 1 / (1 + 1 / (2 * Math.PI * fc) / dt);

export class OneEuroVec {
  constructor(dim, { minCutoff = 1, beta = 0, dCutoff = 1 } = {}) {
    this.dim = dim; this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff;
    this.reset();
  }
  reset() { this.x = null; this.dx = null; this.t = 0; }
  filter(v, t) {
    if (!this.x) { this.x = v.slice(); this.dx = new Array(this.dim).fill(0); this.t = t; return this.x.slice(); }
    const dt = Math.max(1e-3, t - this.t); this.t = t;
    const aD = alphaFor(dt, this.dCutoff);
    let s2 = 0;
    for (let i = 0; i < this.dim; i++) {
      const d = (v[i] - this.x[i]) / dt;
      this.dx[i] += aD * (d - this.dx[i]);
      s2 += this.dx[i] * this.dx[i];
    }
    // one shared cutoff from total speed => no direction-dependent lag
    const a = alphaFor(dt, this.minCutoff + this.beta * Math.sqrt(s2));
    for (let i = 0; i < this.dim; i++) this.x[i] += a * (v[i] - this.x[i]);
    return this.x.slice();
  }
}

export class OneEuroQuat {
  constructor({ minCutoff = 1, beta = 0, dCutoff = 1 } = {}) {
    this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff; this.reset();
  }
  reset() { this.q = null; this.w = 0; this.t = 0; }
  filter(q, t) {
    if (!this.q) { this.q = q.clone(); this.t = t; return this.q.clone(); }
    const dt = Math.max(1e-3, t - this.t); this.t = t;
    const angle = 2 * Math.acos(Math.min(1, Math.abs(this.q.dot(q))));
    this.w += alphaFor(dt, this.dCutoff) * (angle / dt - this.w);
    this.q.slerp(q, alphaFor(dt, this.minCutoff + this.beta * this.w));
    return this.q.clone();
  }
}

export const SMOOTHING = {
  // minCutoff (Hz) = stillness smoothing, beta = speed responsiveness. xy = sideways/vertical, z = depth (the noisiest axis)
  smooth:     { xy: { minCutoff: 0.5, beta: 0.7 }, z: { minCutoff: 0.15, beta: 0.1 }, rot: { minCutoff: 0.4, beta: 1.8 }, scale: { minCutoff: 0.08, beta: 0.02 } },
  balanced:   { xy: { minCutoff: 1.0, beta: 1.0 }, z: { minCutoff: 0.5, beta: 0.3 },  rot: { minCutoff: 0.95, beta: 2.6 }, scale: { minCutoff: 0.3, beta: 0.06 } },
  responsive: { xy: { minCutoff: 2.2, beta: 1.5 }, z: { minCutoff: 1.2, beta: 0.6 }, rot: { minCutoff: 2.5, beta: 4.5 }, scale: { minCutoff: 0.8, beta: 0.15 } },
};

/**
 * Filters a face pose {p,q,s}; rejects single-frame tracking pops.
 * The position is filtered at the *glasses anchor* (the point on the nose bridge), not at the head pivot: the glasses sit ~6 cm in
 * front of the pivot, so any rotation lag would otherwise swing them sideways and the pads would "swim" over the nose.
 */
export class PoseFilter {
  constructor(preset = 'balanced', anchor = new THREE.Vector3(0, 3, 6)) { this.anchor = anchor.clone(); this.setPreset(preset); }
  setPreset(name) {
    const c = SMOOTHING[name] || SMOOTHING.balanced;
    this.fxy = new OneEuroVec(2, c.xy); this.fz = new OneEuroVec(1, c.z); this.fq = new OneEuroQuat(c.rot); this.fs = new OneEuroVec(1, c.scale);
    this.last = null; this.rejects = 0;
  }
  reset() { this.fxy.reset(); this.fz.reset(); this.fq.reset(); this.fs.reset(); this.last = null; this.rejects = 0; }
  filter(p, q, s, t) {
    if (this.last) {
      const jump = p.distanceTo(this.last.p);
      const turn = 2 * Math.acos(Math.min(1, Math.abs(this.last.q.dot(q)))) * 57.2958;
      if ((jump > 3.5 || turn > 22) && this.rejects < 2) { this.rejects++; return this.last; }
    }
    this.rejects = 0;
    const raw = this.anchor.clone().multiplyScalar(s).applyQuaternion(q).add(p);   // anchor in camera space
    const xy = this.fxy.filter([raw.x, raw.y], t), z = this.fz.filter([raw.z], t)[0];
    const fq = this.fq.filter(q, t), fs = this.fs.filter([s], t)[0];
    const pivot = new THREE.Vector3(xy[0], xy[1], z).sub(this.anchor.clone().multiplyScalar(fs).applyQuaternion(fq));
    const out = { p: pivot, q: fq, s: fs };
    this.last = out;
    return out;
  }
}
