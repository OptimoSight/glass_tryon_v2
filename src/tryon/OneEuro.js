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
  // minCutoff (Hz) = stillness smoothing, beta = speed responsiveness
  smooth:     { pos: { minCutoff: 0.55, beta: 0.45 }, rot: { minCutoff: 0.8, beta: 2.2 }, scale: { minCutoff: 0.25, beta: 0.05 } },
  balanced:   { pos: { minCutoff: 0.65, beta: 0.55 }, rot: { minCutoff: 0.95, beta: 2.6 }, scale: { minCutoff: 0.3, beta: 0.06 } },
  responsive: { pos: { minCutoff: 1.8,  beta: 1.2  }, rot: { minCutoff: 2.5, beta: 4.5 }, scale: { minCutoff: 0.8,  beta: 0.15 } },
};

/** Filters a face pose {p:Vector3,q:Quaternion,s:number}; rejects single-frame tracking pops. */
export class PoseFilter {
  constructor(preset = 'balanced') { this.setPreset(preset); }
  setPreset(name) {
    const c = SMOOTHING[name] || SMOOTHING.balanced;
    this.fp = new OneEuroVec(3, c.pos); this.fq = new OneEuroQuat(c.rot); this.fs = new OneEuroVec(1, c.scale);
    this.last = null; this.rejects = 0;
  }
  reset() { this.fp.reset(); this.fq.reset(); this.fs.reset(); this.last = null; this.rejects = 0; }
  filter(p, q, s, t) {
    if (this.last) {
      const jump = p.distanceTo(this.last.p);
      const turn = 2 * Math.acos(Math.min(1, Math.abs(this.last.q.dot(q)))) * 57.2958;
      if ((jump > 3.5 || turn > 22) && this.rejects < 2) { this.rejects++; return this.last; }
    }
    this.rejects = 0;
    const fp = this.fp.filter([p.x, p.y, p.z], t);
    const out = { p: new THREE.Vector3(fp[0], fp[1], fp[2]), q: this.fq.filter(q, t), s: this.fs.filter([s], t)[0] };
    this.last = out;
    return out;
  }
}
