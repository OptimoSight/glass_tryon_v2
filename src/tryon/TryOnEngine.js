import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { PoseFilter } from './OneEuro.js';
import { LightEstimator } from './LightEstimator.js';
import { loadFaceData, buildFaceGeometry, buildCraniumGeometry } from './faceData.js';
import { buildGlasses } from './glassesFactory.js';
import { makeLensMaterial } from './materials.js';

const REMOTE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
// MediaPipe's face-geometry pipeline assumes this camera; using it makes the 3D overlay line up with the image.
const MP_FOV = 63, DEFAULT_ANCHOR = new THREE.Vector3(0, 3.0, 6.05);

export class TryOnEngine {
  /**
   * @param {{container:HTMLElement, base?:string, onState?:(s:object)=>void}} o
   */
  constructor({ container, base = './', onState = () => {} }) {
    this.container = container; this.base = base; this.onState = onState;
    this.mode = 'idle'; this.mirror = true; this.aspect = 4 / 3; this.smoothing = 'balanced';
    this.fit = { scale: 0.97, y: 0, z: 0 }; this.stats = { fps: 0, infer: 0 };
    this._lastVT = -1; this._lastTs = 0; this._dirty = true; this._lost = 0; this._fpsAcc = 0; this._fpsN = 0; this._lastFrame = performance.now();
    this.poseFilter = new PoseFilter(this.smoothing); this.light = new LightEstimator();
    this._glbCache = new Map(); this._current = null;
    this._initThree();
    this._ro = new ResizeObserver(() => this.resize()); this._ro.observe(container);
    this._raf = requestAnimationFrame(this._loop);
  }

  /* ---------------- three.js scene ---------------- */
  _initThree() {
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.VSMShadowMap;
    this.canvas = r.domElement; this.canvas.className = 'tryon-canvas'; this.container.appendChild(this.canvas);

    const scene = this.scene = new THREE.Scene(); scene.background = new THREE.Color('#1a1c22');
    const pm = new THREE.PMREMGenerator(r); scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; pm.dispose();
    this.camera = new THREE.PerspectiveCamera(MP_FOV, this.aspect, 1, 1000);

    this.key = new THREE.DirectionalLight('#ffffff', 1.8); this.key.castShadow = true;
    const sc = this.key.shadow; sc.mapSize.set(1024, 1024); sc.camera.left = -11; sc.camera.right = 11; sc.camera.top = 9; sc.camera.bottom = -9; sc.camera.near = 1; sc.camera.far = 80;
    sc.bias = -0.0005; sc.normalBias = 0.03; sc.radius = 7; sc.blurSamples = 16;
    scene.add(this.key, this.key.target);

    // rig follows the face (canonical face space, cm)
    const rig = this.rig = new THREE.Group(); rig.visible = false; scene.add(rig);
    this.fitGroup = new THREE.Group(); rig.add(this.fitGroup);
    this._applyFit();
    this._wantOccluder = true;
    this._loadFaceData();
  }

  async _loadFaceData() {
    try {
      const data = await loadFaceData(this.base + 'canonical-face.json');
      this.canon = data.v; const faceGeo = buildFaceGeometry(data), cranGeo = buildCraniumGeometry();
      const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
      this.skin = new THREE.MeshStandardMaterial({ color: '#c9a58f', roughness: 0.62, metalness: 0, envMapIntensity: 0.7 });
      const shadowMat = new THREE.ShadowMaterial({ opacity: 0.22, transparent: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      this.occluders = [];
      for (const g of [faceGeo, cranGeo]) {
        const o = new THREE.Mesh(g, depthOnly); o.renderOrder = -10; o.frustumCulled = false;
        const s = new THREE.Mesh(g, shadowMat); s.renderOrder = -5; s.receiveShadow = true; s.frustumCulled = false;
        this.rig.add(o, s); this.occluders.push(o);
      }
      this._depthOnly = depthOnly; this._shadowMat = shadowMat; this._setMannequin(this.mode === 'demo');
    } catch (e) { console.warn('occluder unavailable', e); }
  }
  _setMannequin(on) { this.occluders?.forEach((o) => { o.material = on ? this.skin : this._depthOnly; o.renderOrder = on ? -10 : -10; }); this._dirty = true; }

  /* ---------------- sizing ---------------- */
  resize() {
    const cw = this.container.clientWidth, ch = this.container.clientHeight; if (!cw || !ch) return;
    const ar = this.aspect; let w = cw, h = cw / ar; if (h > ch) { h = ch; w = ch * ar; }
    w = Math.floor(w); h = Math.floor(h);
    const pr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2.4e6 / (w * h)));
    this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false);
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
    this.canvas.style.transform = this.mirror ? 'scaleX(-1)' : 'none';
    this.camera.aspect = ar; this.camera.updateProjectionMatrix(); this._dirty = true;
  }
  _setAspect(ar) { this.aspect = ar; this.resize(); }

  /* ---------------- landmarker ---------------- */
  async initTracker() {
    if (this.landmarker) return;
    this.onState({ status: 'loading', message: 'Loading face tracker…' });
    const fileset = await FilesetResolver.forVisionTasks(this.base + 'wasm');
    let lastErr;
    for (const delegate of ['GPU', 'CPU']) for (const url of [this.base + 'models/face_landmarker.task', REMOTE_MODEL]) {
      try {
        this.landmarker = await FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: url, delegate }, runningMode: 'VIDEO', numFaces: 1,
          outputFacialTransformationMatrixes: true, outputFaceBlendshapes: false,
          minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
        });
        this.delegate = delegate; this._runningMode = 'VIDEO'; return;
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('Face tracker failed to load');
  }
  async _setRunningMode(m) { if (this._runningMode !== m) { await this.landmarker.setOptions({ runningMode: m }); this._runningMode = m; } }

  /* ---------------- sources ---------------- */
  async listCameras() { try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'); } catch { return []; } }

  async startCamera(deviceId) {
    this._stopSources();
    try { await this.initTracker(); } catch (e) { this.onState({ status: 'error', code: 'model', message: 'Could not load the face tracker. Check your connection and try again.' }); throw e; }
    await this._setRunningMode('VIDEO');
    this.onState({ status: 'loading', message: 'Starting camera…' });
    const portrait = innerHeight > innerWidth;
    const size = portrait ? { width: { ideal: 720 }, height: { ideal: 1280 } } : { width: { ideal: 1280 }, height: { ideal: 720 } };
    const dev = deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'user' };
    // Preferred -> relaxed -> bare. Never *require* a frame rate/size: many webcams cap at 15-30 fps or 640x480.
    const attempts = [{ ...size, frameRate: { ideal: 60 }, ...dev }, { ...size, ...dev }, dev, {}];
    let stream, lastErr;
    for (const video of attempts) {
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video }); break; } catch (e) { lastErr = e; if (e.name === 'NotAllowedError' || e.name === 'SecurityError' || e.name === 'NotFoundError') break; }
    }
    if (!stream) {
      const e = lastErr || new Error('no stream'), denied = e.name === 'NotAllowedError' || e.name === 'SecurityError';
      this.onState({ status: 'error', code: denied ? 'denied' : 'nocam', message: denied ? 'Camera access was blocked. Allow the camera in your browser to try frames on live.' : 'No camera was found on this device.' });
      throw e;
    }
    const v = this.video = document.createElement('video'); v.playsInline = true; v.muted = true; v.srcObject = stream; this.stream = stream;
    await v.play();
    await new Promise((res) => (v.videoWidth ? res() : v.addEventListener('loadedmetadata', res, { once: true })));
    const st = stream.getVideoTracks()[0].getSettings();
    this.mirror = st.facingMode ? st.facingMode === 'user' : true;
    this.videoTex = new THREE.VideoTexture(v); this.videoTex.colorSpace = THREE.SRGBColorSpace; this.videoTex.minFilter = THREE.LinearFilter; this.videoTex.generateMipmaps = false;
    this.scene.background = this.videoTex; this._setMannequin(false);
    this.mode = 'camera'; this.poseFilter.reset(); this.rig.visible = false; this._lastVT = -1; this._calDone = false; this._calS = null;
    this._setAspect(v.videoWidth / v.videoHeight);
    this.onState({ status: 'live', camera: stream.getVideoTracks()[0].label, settings: st, delegate: this.delegate });
    return st;
  }

  async loadPhoto(file) {
    this._stopSources();
    await this.initTracker(); await this._setRunningMode('IMAGE');
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const tex = new THREE.Texture(bmp); tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
    this.scene.background = tex; this.photoTex = tex; this.mirror = false; this.mode = 'photo'; this.rig.visible = false; this._setMannequin(false);
    this._setAspect(bmp.width / bmp.height);
    const res = this.landmarker.detect(bmp);
    const m = res.facialTransformationMatrixes?.[0];
    if (m) { this._applyRawPose(this._orient(m.data)); this.rig.visible = true; this._setLight({ env: 1.0, key: 1.5, color: new THREE.Color(1, 1, 1), dirX: -0.2, dirY: 0.8 }); this.onState({ status: 'live', photo: true }); }
    else this.onState({ status: 'noface', message: 'No face found in that photo. Try a front-facing picture with good light.' });
    this._dirty = true;
  }

  startDemo() {
    this._stopSources(); this.camera.fov = MP_FOV; this.camera.updateProjectionMatrix(); this.mode = 'demo'; this.mirror = false; this.scene.background = new THREE.Color('#20232b');
    this._setAspect(4 / 3); this._setMannequin(true); this.rig.visible = true; this._demoT0 = performance.now();
    this._setLight({ env: 1.0, key: 2.0, color: new THREE.Color(1, 0.97, 0.93), dirX: 0.25, dirY: 0.9 });
    this.onState({ status: 'demo' });
  }
  setDemoPose(yaw, pitch, roll = 0, auto = false) { this._demoManual = auto ? null : { yaw, pitch, roll }; this._dirty = true; }

  _stopSources() {
    this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null;
    if (this.video) { this.video.srcObject = null; this.video = null; }
    this.videoTex?.dispose(); this.videoTex = null; this.photoTex?.dispose(); this.photoTex = null;
    this.scene.background = new THREE.Color('#1a1c22'); this.mode = 'idle'; this.rig.visible = false;
  }

  /* ---------------- pose ---------------- */
  _applyRawPose(data) {
    const m = new THREE.Matrix4().fromArray(data), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    m.decompose(p, q, s); this.rig.position.copy(p); this.rig.quaternion.copy(q); this.rig.scale.setScalar((s.x + s.y + s.z) / 3);
  }
  _detect() {
    const ts = Math.max(this._lastTs + 1, Math.round(performance.now())); this._lastTs = ts;
    const t0 = performance.now(); let res;
    try { res = this.landmarker.detectForVideo(this.video, ts); } catch (e) { return; }
    this.stats.infer += (performance.now() - t0 - this.stats.infer) * 0.1;
    const mat = res.facialTransformationMatrixes?.[0];
    const t = ts / 1000;
    if (mat) {
      if (this._lost > 0.2) { this.poseFilter.reset(); this._hadFace = false; }
      this._lost = 0; this._lastSeen = t;
      const m = new THREE.Matrix4().fromArray(this._orient(mat.data)), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
      m.decompose(p, q, s);
      if (!this._calDone) this._calibrate(m, res.faceLandmarks?.[0]);
      const f = this.poseFilter.filter(p, q, (s.x + s.y + s.z) / 3, t);
      this.rig.position.copy(f.p); this.rig.quaternion.copy(f.q); this.rig.scale.setScalar(f.s); this.rig.visible = true;
      if (!this._hadFace) { this._hadFace = true; this.onState({ status: 'tracking' }); }
    } else {
      this._lost = t - (this._lastSeen ?? t);
      if (this._lost > 0.25 && this.rig.visible) { this.rig.visible = false; this._hadFace = false; this.onState({ status: 'searching' }); }
    }
  }


  /** Matrix layout guard: pose must put the face in front of the camera (-z). Transpose if the data arrives row-major. */
  _orient(d) {
    if (this._layout === undefined) this._layout = d[14] < 0 ? 'col' : (d[11] < 0 ? 'row' : 'col');
    if (this._layout === 'col') return d;
    const o = new Array(16); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[c * 4 + r] = d[r * 4 + c]; return o;
  }

  /**
   * Self-calibration. The pose matrix assumes a specific virtual camera; if our FOV differs, the glasses drift/scale
   * wrongly. Project the canonical face through the matrix and compare with the detected landmarks; keep the FOV that fits best.
   */
  _calibrate(M, lm) {
    if (!lm || !this.canon) return;
    const IDX = [33, 263, 168, 1, 152, 10, 234, 454, 61, 291, 133, 362], pts = IDX.map((i) => new THREE.Vector3(...this.canon[i]).applyMatrix4(M));
    const err = (fov) => { const tf = Math.tan(THREE.MathUtils.degToRad(fov) / 2); let e = 0;
      pts.forEach((P, k) => { const u = (P.x / (-P.z * tf * this.aspect) + 1) / 2, v = (1 - P.y / (-P.z * tf)) / 2; e += Math.hypot(u - lm[IDX[k]].x, v - lm[IDX[k]].y); }); return e / pts.length; };
    let best = MP_FOV, be = Infinity; for (let f = 35; f <= 95; f += 1) { const e = err(f); if (e < be) { be = e; best = f; } }
    (this._calS ||= []).push({ best, gain: err(MP_FOV) - be, e63: err(MP_FOV) });
    if (this._calS.length >= 15) {
      const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
      const fov = med(this._calS.map((c) => c.best)), e63 = med(this._calS.map((c) => c.e63)), gain = med(this._calS.map((c) => c.gain));
      this.calibration = { fov, assumed: MP_FOV, err63: +e63.toFixed(4) };
      if (Math.abs(fov - MP_FOV) > 4 && gain > 0.25 * e63) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); this.calibration.applied = true; }
      this._calDone = true; this._calS = null;
    }
  }

  /* ---------------- glasses ---------------- */
  async setGlasses(entry, color) {
    const token = (this._token = (this._token || 0) + 1);
    let g, fit = { ...(entry.fit || {}) };
    if (entry.glb) g = await this._loadGLB(entry.glb, color);
    else g = buildGlasses({ style: entry.style, kind: color?.kind, frame: color?.frame, lens: color?.lens });
    if (token !== this._token) return g;
    if (this._current) { this.fitGroup.remove(this._current); this._dispose(this._current); }
    this._current = g; this.fitGroup.add(g); this._baseFit = fit; this._applyFit(); this._dirty = true; return g;
  }
  async _loadGLB(url, color) {
    let gltf = this._glbCache.get(url);
    if (!gltf) { gltf = await new GLTFLoader().loadAsync(url); this._glbCache.set(url, gltf); }
    const g = gltf.scene.clone(true);
    g.traverse((o) => { if (!o.isMesh) return; o.castShadow = true; o.frustumCulled = false;
      const n = (o.material?.name || o.name || '').toLowerCase();
      if (n.includes('lens') || n.includes('glass')) { const c = o.material.color || new THREE.Color('#fff'); o.material = makeLensMaterial({ color: '#' + c.getHexString(), opacity: o.material.opacity < 1 ? o.material.opacity : 0.1 }); o.castShadow = false; o.renderOrder = 10; }
      else if (o.material) o.material.envMapIntensity = 1.2; });
    return g;
  }
  _dispose(g) { g.traverse((o) => { if (o.isMesh) { o.geometry?.dispose(); (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m?.dispose?.()); } }); }
  setFit(f) { Object.assign(this.fit, f); this._applyFit(); this._dirty = true; }
  _applyFit() {
    const b = this._baseFit || {}, s = this.fit.scale * (b.scale ?? 1);
    this.fitGroup.position.set(DEFAULT_ANCHOR.x, DEFAULT_ANCHOR.y + this.fit.y + (b.y || 0), DEFAULT_ANCHOR.z + this.fit.z + (b.z || 0)); this.fitGroup.scale.setScalar(s);
  }
  setSmoothing(name) { this.smoothing = name; this.poseFilter.setPreset(name); }
  setShadows(on) { if (this._shadowMat) { this._shadowMat.visible = on; } this.key.castShadow = on; this._dirty = true; }

  /* ---------------- lighting ---------------- */
  _setLight(l) { this._lightState = l; this._applyLight(l); }
  _applyLight(l) {
    this.scene.environmentIntensity = l.env; this.key.intensity = l.key; this.key.color.copy(l.color);
    const o = this.rig.position, d = new THREE.Vector3(l.dirX * 0.6, l.dirY * 0.65, 1).normalize();
    this.key.position.copy(o).addScaledVector(d, 40); this.key.target.position.copy(o); this.key.target.updateMatrixWorld();
    if (this._shadowMat) this._shadowMat.opacity = THREE.MathUtils.clamp(0.1 + 0.07 * l.key, 0.14, 0.3);
  }

  /* ---------------- loop ---------------- */
  _loop = (now) => {
    this._raf = requestAnimationFrame(this._loop);
    let draw = this._dirty;
    if (this.mode === 'camera' && this.video && this.video.readyState >= 2 && this.video.currentTime !== this._lastVT) {
      this._lastVT = this.video.currentTime; this._detect();
      this.light.update(this.video, now); this._lightState = this.light.out; draw = true;
      this._fpsN++; if (now - this._lastFrame > 1000) { this.stats.fps = this._fpsN * 1000 / (now - this._lastFrame); this._fpsN = 0; this._lastFrame = now; }
    } else if (this.mode === 'demo') {
      const t = (now - (this._demoT0 || now)) / 1000, m = this._demoManual;
      const yaw = m ? m.yaw : Math.sin(t * 0.7) * 0.55, pitch = m ? m.pitch : Math.sin(t * 0.5 + 1) * 0.12, roll = m ? m.roll : Math.sin(t * 0.9) * 0.05;
      this.rig.position.set(0, -1.5, -31); this.rig.quaternion.setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ')); this.rig.scale.setScalar(1); draw = true;
    }
    if (draw) { if (this._lightState) this._applyLight(this._lightState); this._render(); this._dirty = false; }
  };
  _render() {
    this.renderer.render(this.scene, this.camera);
    if (this._rec) this._drawRec();
  }

  /* ---------------- capture / record ---------------- */
  _compose(target) {
    const c = target || document.createElement('canvas'), w = this.canvas.width, h = this.canvas.height;
    if (c.width !== w) { c.width = w; c.height = h; }
    const x = c.getContext('2d'); x.save(); if (this.mirror) { x.translate(w, 0); x.scale(-1, 1); } x.drawImage(this.canvas, 0, 0); x.restore(); return c;
  }
  async capture(type = 'image/jpeg') {
    this._render(); const c = this._compose();
    return new Promise((res) => c.toBlob(res, type, 0.93));
  }
  startRecording() {
    if (this._rec) return; const c = this._recCanvas = document.createElement('canvas'); this._compose(c);
    const mime = ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => window.MediaRecorder?.isTypeSupported(m));
    const rec = new MediaRecorder(c.captureStream(30), { mimeType: mime, videoBitsPerSecond: 6e6 }); const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    this._recDone = new Promise((res) => (rec.onstop = () => res(new Blob(chunks, { type: mime.split(';')[0] })))); rec.start(250); this._rec = rec;
  }
  _drawRec() { this._compose(this._recCanvas); }
  async stopRecording() { if (!this._rec) return null; this._rec.stop(); const b = await this._recDone; this._rec = null; return b; }

  dispose() { cancelAnimationFrame(this._raf); this._ro.disconnect(); this._stopSources(); this.landmarker?.close(); this.renderer.dispose(); this.canvas.remove(); }
}
