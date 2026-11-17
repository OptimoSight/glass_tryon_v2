import * as THREE from 'three';
import { OneEuroVec } from './OneEuro.js';

/**
 * Where is the sternal notch (the necklace anchor)?
 *
 * The reference repo derived it from the HEAD pose, so every nod or turn of the head dragged the necklace around. Here it is tied to the BODY:
 *  - Pose landmarks (shoulders 11/12) give the notch position, the body's tilt (roll) and, from the shoulder width, the distance to the camera.
 *    None of that depends on the head, so moving the head does not move the necklace.
 *  - With no shoulders in view (close selfies) it falls back to the chin, from the face landmarks, with the same heavy smoothing.
 *  - Everything is low-pass filtered (One Euro, very low cut-off), so the necklace only follows real body movement.
 */
export const SHOULDER_CM = 35;   // average shoulder (biacromial) width; the necklace is sized relative to the person's own shoulders anyway
const K_UP = 0.07;               // notch sits this fraction of the shoulder width above the line through the two shoulder landmarks
const K_CHIN = 0.56;             // fallback: notch is this fraction of the face length below the chin

export class NeckTracker {
  constructor() {
    this.fp = new OneEuroVec(2, { minCutoff: 0.35, beta: 0.7 });    // notch position in the video (NDC)
    this.fd = new OneEuroVec(1, { minCutoff: 0.2, beta: 0.15 });    // distance (cm)
    this.fr = new OneEuroVec(1, { minCutoff: 0.3, beta: 0.5 });     // body roll
    this.fy = new OneEuroVec(1, { minCutoff: 0.15, beta: 0.2 });    // body yaw
    this.out = null; this.source = 'none';
  }
  reset() { this.fp.reset(); this.fd.reset(); this.fr.reset(); this.fy.reset(); this.out = null; }

  /**
   * @param {object} a
   * @param {Array} a.pose        PoseLandmarker landmarks (normalised image coords) or undefined
   * @param {Array} a.face        FaceLandmarker landmarks or undefined
   * @param {{fx:number,fy:number}} a.proj focal lengths in the video's own NDC
   * @param {number} a.faceDepth  distance of the head from the camera (cm), used only when no shoulders are visible
   * @param {number} a.headYaw    head yaw (rad)
   * @param {number} a.t          seconds
   */
  update({ pose, face, proj, faceDepth, headYaw, t }) {
    const { fx, fy } = proj, N = (p) => [2 * p.x - 1, 1 - 2 * p.y];
    let nx, ny, d, roll, src;
    const L = pose?.[11], R = pose?.[12], vis = (p) => (p.visibility ?? 1) > 0.45 && p.x > 0 && p.x < 1 && p.y > 0 && p.y < 0.98;
    if (L && R && vis(L) && vis(R)) {
      let a = N(L), b = N(R); if (a[0] > b[0]) [a, b] = [b, a];
      const dx = (b[0] - a[0]) / fx, dy = (b[1] - a[1]) / fy, w = Math.hypot(dx, dy);          // shoulder line, camera-plane units per cm of depth
      if (w < 1e-3) return this.out;
      d = SHOULDER_CM / w; roll = Math.atan2(dy, dx);
      const up = [-dy / w, dx / w]; if (up[1] < 0) { up[0] = -up[0]; up[1] = -up[1]; }          // unit vector, 'up' across the shoulder line (camera plane)
      nx = (a[0] + b[0]) / 2 + up[0] * K_UP * w * fx; ny = (a[1] + b[1]) / 2 + up[1] * K_UP * w * fy; src = 'shoulders';
    } else if (face && face.length > 400) {
      const chin = N(face[152]), top = N(face[10]);
      const dx = (chin[0] - top[0]) / fx, dy = (chin[1] - top[1]) / fy, len = Math.hypot(dx, dy); if (len < 1e-4) return this.out;
      nx = chin[0] + (dx / len) * K_CHIN * len * fx; ny = chin[1] + (dy / len) * K_CHIN * len * fy;
      d = faceDepth; roll = 0; src = 'face';
    } else return this.out;

    this.source = src;
    const p = this.fp.filter([nx, ny], t), dd = this.fd.filter([d], t)[0], rr = this.fr.filter([roll], t)[0], yy = this.fy.filter([headYaw * 0.3], t)[0];
    this.out = { nx: p[0], ny: p[1], d: dd, roll: rr, yaw: yy, source: src };
    return this.out;
  }

  /** Notch position / orientation in camera space from the filtered estimate. */
  static place(o, proj, outPos, outQuat) {
    outPos.set((o.nx / proj.fx) * o.d, (o.ny / proj.fy) * o.d, -o.d);
    outQuat.setFromEuler(new THREE.Euler(0, o.yaw, o.roll, 'YXZ'));
  }
}
