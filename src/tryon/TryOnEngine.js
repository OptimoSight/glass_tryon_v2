import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FaceLandmarker, PoseLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { PoseFilter } from './OneEuro.js';
import { LightEstimator } from './LightEstimator.js';
import { loadFaceData, buildFaceGeometry, buildHeadOccluders } from './faceData.js';
import { buildGlasses } from './glassesFactory.js';
import { makeLensMaterial, fadeTemple, TEMPLE } from './materials.js';
import { buildNecklace, disposeGroup, NECK } from './necklace.js';
import { NeckTracker } from './NeckTracker.js';

const REMOTE_POSE = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const REMOTE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
// MediaPipe's face-geometry pipeline assumes this camera; using it makes the 3D overlay line up with the image.
const MP_FOV = 63, DEFAULT_ANCHOR = new THREE.Vector3(0, 3.0, 6.05);
/** Default fit (cm / scale) — tuned from live-camera feedback: a bit smaller, lower and closer to the face than the raw anchor. */
// Default fit of the glasses (Size / Height / Depth sliders). Different for a still photo and for the live camera - edit the numbers here.
export const FIT_PHOTO = { scale: 0.93, y: -0.30, z: -0.70 };   // still picture
export const FIT_LIVE = { scale: 1.05, y: -0.25, z: -0.70 };     // live camera
export const FIT_LIVE_MOBILE = { scale: 0.93, y: -0.30, z: -0.50 }; // live camera on a PHONE (more negative y = glasses sit lower; tune this one only)
const isPhone = () => innerWidth <= 860 && !!matchMedia?.('(pointer: coarse)').matches;
export const FIT_DEFAULT = FIT_LIVE;
// Phones, live camera: 'whole' = show the camera's WHOLE picture (no zoom / no crop) with a blurred copy filling the rest of the screen; 'cover' = crop to fill the screen (zooms in).
export const MOBILE_LIVE = 'cover';
// Ear anchors, head-local cm (origin between the pupils, +x right, +y up, +z to camera) - from OptimoSight/glass_tryon head-model.js
const EAR = { tragion: [7.0, -1.8, -9.6], earTop: [0.2, 2.4, -0.9], REF_W: 15.3, bendDrop: 0.8, bendBack: 1.4, sag: 0.022, clearance: 0.25 };
const EYE_C = [0, 2.7, 4.3];   // head-local origin in canonical face space
export const BEAUTY_DEFAULT = 0.6; // skin glow: smoothing + brightening on the video only (never on the glasses)
// Telephoto look: the assumed selfie lens (63 deg) exaggerates perspective, so arms that run 13 cm back converge hard and slope down into the middle of the ear.
// Studio / catalogue photos (and real try-on sites) look like a longer lens. Placing the head TELE times further away with a TELE times longer focal length keeps the
// glasses exactly the same size and position at the bridge but cuts the perspective, so the arms run level and end on the ear fold.
const TELE = 1.0;
const PHOTO_Z = 0.5; // stills: glasses sit a little further forward than on the live view
const PUPIL_Z = 4.3; // face-space depth of the pupils (cm), used to measure each person's eye height

export class TryOnEngine {
  /**
   * @param {{container:HTMLElement, base?:string, onState?:(s:object)=>void}} o
   */
  constructor({ container, base = './', onState = () => {} }) {
    this.container = container; this.base = base; this.onState = onState;
    this.mode = 'idle'; this.mirror = true; this.aspect = 4 / 3; this.smoothing = 'smooth'; this.beauty = BEAUTY_DEFAULT; this.anchorY = null;
    this.fit = { ...FIT_LIVE }; this.fitMode = 'contain'; this.stats = { fps: 0, infer: 0 };
    this._lastVT = -1; this._lastTs = 0; this._dirty = true; this._lost = 0; this._fpsAcc = 0; this._fpsN = 0; this._lastFrame = performance.now();
    this.poseFilter = new PoseFilter(this.smoothing, DEFAULT_ANCHOR); this.light = new LightEstimator();
    this._glbCache = new Map(); this._current = null;
    this._initThree();
    this._ro = new ResizeObserver(() => this.resize()); this._ro.observe(container); addEventListener('sheetchange', () => this.resize());
    this._raf = requestAnimationFrame(this._loop);
  }

  /* ---------------- three.js scene ---------------- */
  _initThree() {
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.VSMShadowMap; this.shadows = false;
    this.canvas = r.domElement; this.canvas.className = 'tryon-canvas'; this.container.appendChild(this.canvas);

    const scene = this.scene = new THREE.Scene(); scene.background = new THREE.Color('#1a1c22');
    const pm = new THREE.PMREMGenerator(r); scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; pm.dispose();
    this.camera = new THREE.PerspectiveCamera(MP_FOV, this.aspect, 1, 1000);

    this.key = new THREE.DirectionalLight('#ffffff', 1.8); this.key.castShadow = false;
    const sc = this.key.shadow; sc.mapSize.set(1024, 1024); sc.camera.left = -11; sc.camera.right = 11; sc.camera.top = 9; sc.camera.bottom = -9; sc.camera.near = 1; sc.camera.far = 80;
    sc.bias = -0.0005; sc.normalBias = 0.03; sc.radius = 7; sc.blurSamples = 16;
    scene.add(this.key, this.key.target);

    // Video backdrop as a full-screen quad so we can retouch skin (smooth + brighten) before the glasses are drawn on top.
    this.backdrop = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { rect: { value: new THREE.Vector2(1, 1) }, off: { value: new THREE.Vector2(0, 0) }, map: { value: null }, texel: { value: new THREE.Vector2(1 / 1280, 1 / 720) }, amount: { value: this.beauty }, radius: { value: 1.5 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.9999, 1.0); }',
      fragmentShader: `uniform sampler2D map; uniform vec2 texel; uniform float amount; uniform float radius; uniform vec2 rect; uniform vec2 off; varying vec2 vUv;
        vec3 ycc(vec3 c){ float y = dot(c, vec3(.299,.587,.114)); return vec3(y, .564*(c.b-y), .713*(c.r-y)); }
        float skin(vec3 c){ vec3 q = ycc(c); float m = smoothstep(-.21,-.15,q.y)*(1.-smoothstep(-.03,.01,q.y))*smoothstep(.01,.05,q.z)*(1.-smoothstep(.17,.23,q.z)); return m*smoothstep(.12,.30,q.x); }
        void main(){
          vec2 uv = (vUv - .5 - off) / rect + .5;
          if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) {   // outside the picture (screen is taller/wider than the camera frame): soft blurred extension, never zoom the face
            vec2 q = 1. - abs(1. - mod(uv, 2.)); vec3 f = vec3(0.);   // mirror the picture outward, then blur
            for (int i = 0; i < 12; i++) { float a = float(i)*2.39996, r = sqrt((float(i)+.5)/12.)*.06; f += texture2D(map, clamp(q + vec2(cos(a), sin(a))*r*2.5, 0., 1.)).rgb; }
            gl_FragColor = vec4(f/12.*.5, 1.); return;
          }
          vec3 c = texture2D(map, uv).rgb; float m = skin(c);
          if (amount <= 0.001 || m <= 0.001) { gl_FragColor = vec4(c, 1.); return; }
          vec3 acc = c; float ws = 1.;
          for (int i = 0; i < 12; i++) { float a = float(i)*2.39996, r = sqrt((float(i)+.5)/12.)*radius; vec3 s = texture2D(map, uv + vec2(cos(a), sin(a))*r*texel).rgb; vec3 d = s - c; float w = exp(-dot(d,d)*60.); acc += s*w; ws += w; }
          vec3 sm = acc/ws, b = mix(c, sm, m*amount*.85) + (c - sm)*.18*m*amount;   // edge-preserving smoothing, keep a little pore detail
          b = pow(max(b, vec3(0.)), vec3(1. - .22*amount*m));                       // lift mid-tones on skin
          b += .06*amount*m*(1. - b);
          b *= mix(vec3(1.), vec3(1.03, 1.0, .985), m*amount);                      // faint warmth
          gl_FragColor = vec4(clamp(b, 0., 1.), 1.);
        }`,
      depthTest: false, depthWrite: false, toneMapped: false }));
    this.backdrop.frustumCulled = false; this.backdrop.renderOrder = -100; this.backdrop.visible = false; scene.add(this.backdrop);

    // rig follows the face (canonical face space, cm)
    const rig = this.rig = new THREE.Group(); rig.visible = false; scene.add(rig);
    this.fitGroup = new THREE.Group(); rig.add(this.fitGroup);
    // Necklace: lives in camera space, anchored to the BODY (see NeckTracker), with a depth-only neck so the back half of the chain hides behind it.
    this.category = 'glasses'; this.necklaceId = 'halo'; this.neckFit = { scale: 1, y: 0, z: 0 }; this.neckTracker = new NeckTracker();
    const neck = this.neck = new THREE.Group(); neck.visible = false; scene.add(neck);
    this.neckBody = new THREE.Group(); neck.add(this.neckBody);
    const nm = new THREE.Mesh(new THREE.CylinderGeometry(NECK.radius, NECK.radius, NECK.height, 36), new THREE.MeshBasicMaterial({ colorWrite: false }));
    nm.position.set(...NECK.axis); nm.renderOrder = -10; nm.frustumCulled = false; neck.add(nm);
    this._applyFit();
    this._wantOccluder = true;
    this._loadFaceData();
  }

  async _loadFaceData() {
    try {
      const data = await loadFaceData(this.base + 'canonical-face.json');
      this.canon = data.v; const faceGeo = buildFaceGeometry(data), headGeos = buildHeadOccluders();
      this._headWidth(data.v);   // how wide the head is at arm height, per depth
      this._applyFit();
      const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
      this.skin = new THREE.MeshStandardMaterial({ color: '#c9a58f', roughness: 0.62, metalness: 0, envMapIntensity: 0.7 });
      const shadowMat = new THREE.ShadowMaterial({ opacity: 0.22, transparent: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      this.occluders = [];
      for (const g of [faceGeo, ...headGeos]) {   // face mesh + skull + ears: all depth-only, drawn before the glasses
        const o = new THREE.Mesh(g, depthOnly); const ro = -10; o.renderOrder = ro; o.frustumCulled = false; o.userData.ro = ro;
        const s = new THREE.Mesh(g, shadowMat); s.renderOrder = -5; s.receiveShadow = true; s.frustumCulled = false;
        this.rig.add(o, s); this.occluders.push(o);
      }
      this._depthOnly = depthOnly; this._shadowMat = shadowMat; shadowMat.visible = this.shadows; this._setMannequin(this.mode === 'demo');
    } catch (e) { console.warn('occluder unavailable', e); }
  }
  /** Blurred copy of the camera behind the (un-cropped) live picture, so the phone screen is still filled without zooming. */
  _fillShow(on) {
    if (on && this.stream) {
      if (!this._fill) { const v = this._fill = document.createElement('video'); v.muted = true; v.playsInline = true; v.autoplay = true; v.setAttribute('aria-hidden', 'true'); v.srcObject = this.stream; v.play?.().catch(() => {});
        Object.assign(v.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'cover', filter: 'blur(26px) brightness(0.82) saturate(1.1)', pointerEvents: 'none' }); this.container.insertBefore(v, this.container.firstChild); }
      this._fill.style.transform = 'scale(1.2)' + (this.mirror ? ' scaleX(-1)' : ''); this._fill.style.display = 'block';
    } else if (this._fill) this._fill.style.display = 'none';
  }
  _setMannequin(on) { this.occluders?.forEach((o) => { o.material = on ? this.skin : this._depthOnly; o.renderOrder = o.userData.ro; }); this._dirty = true; }

  /* ---------------- sizing ---------------- */
  resize() {
    const cw = this.container.clientWidth, ch = this.container.clientHeight; if (!cw || !ch) return;
    const ar = this.aspect; let w = cw, h = cw / ar;
    const whole = this.fitMode === 'cover' && this.mode === 'camera' && MOBILE_LIVE === 'whole';
    this._fillShow(whole);
    if (this.fitMode === 'cover' && !whole) {
      // Phones: the picture (live or still) ALWAYS fills the whole screen. Stills are panned so the face stays in view; live stays centred.
      // Live camera: size the picture to the part of the screen ABOVE the bottom sheet (so it is not zoomed in), top-aligned; the sheet hides the rest.
      const live = this.mode === 'camera', sheet = live ? (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sheet')) || 0) : 0;
      const vw = Math.max(cw, (ch - sheet) * ar), vh = vw / ar; let px = 0, py = live ? (vh - ch) / 2 : 0;
      if (this.mode === 'photo' && this._faceC) {
        const L = Math.min(0, Math.max(cw - vw, cw / 2 - this._faceC.x * vw)), T = Math.min(0, Math.max(ch - vh, ch * (this.category === "necklace" ? 0.27 : 0.4) - this._faceC.y * vh));
        px = L + vw / 2 - cw / 2; py = T + vh / 2 - ch / 2;
      }
      this._rect = { vw, vh, cw, ch, px, py }; w = cw; h = ch;
    } else { this._rect = null; if (h > ch) { h = ch; w = ch * ar; } }
    w = Math.floor(w); h = Math.floor(h);
    const pr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2.4e6 / (w * h)));
    this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false);
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
    this.canvas.style.position = 'absolute'; this.canvas.style.left = '50%'; this.canvas.style.top = '50%';
    this.canvas.style.transform = 'translate(-50%,-50%)' + (this.mirror ? ' scaleX(-1)' : '');
    this.backdrop.material.uniforms.rect.value.set(this._rect ? this._rect.vw / cw : 1, this._rect ? this._rect.vh / ch : 1);
    this.backdrop.material.uniforms.off.value.set(this._rect ? this._rect.px / cw : 0, this._rect ? -this._rect.py / ch : 0);
    this._applyProjection(); this._dirty = true;
  }
  /** Projection = MediaPipe's assumed camera, replaced by the focal lengths fitted from the detected face (see _fitFocal). */
  _applyProjection() {
    this.camera.aspect = this.aspect; this.camera.updateProjectionMatrix();
    const e = this.camera.projectionMatrix.elements, r = this._rect;   // r: the camera picture sits inside a bigger (full-screen) canvas
    if (this._focal) { e[0] = this._focal.fx; e[5] = this._focal.fy; }
    this._vidProj = { fx: e[0], fy: e[5] };   // focal lengths in the *video's* own NDC (landmarks live there)
    if (this.mode === 'photo' || this.mode === 'camera') { e[0] *= TELE; e[5] *= TELE; }
    if (r) { e[0] *= r.vw / r.cw; e[5] *= r.vh / r.ch; e[8] = -2 * r.px / r.cw; e[9] = 2 * r.py / r.ch; }
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
  }
  setBeauty(v) { this.beauty = v; this.backdrop.material.uniforms.amount.value = v; this._dirty = true; }
  _setBackdrop(tex, w, h) {
    const u = this.backdrop.material.uniforms; u.map.value = tex; u.texel.value.set(1 / w, 1 / h); u.radius.value = 1.5 * Math.max(1, Math.max(w, h) / 1280); this.backdrop.visible = true; this.scene.background = new THREE.Color('#000');
  }
  setFitMode(m) { if (this.fitMode !== m) { this.fitMode = m; this.resize(); } }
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
    const size = portrait ? ({ width: { ideal: 1080 }, height: { ideal: 1440 }, aspectRatio: { ideal: 0.75 } }) : { width: { ideal: 1280 }, height: { ideal: 720 } };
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
    try { const tr = stream.getVideoTracks()[0], caps = tr.getCapabilities?.(); if (caps?.zoom) await tr.applyConstraints({ advanced: [{ zoom: caps.zoom.min }] }); } catch { /* not supported: fine */ }
    const st = stream.getVideoTracks()[0].getSettings();
    this.mirror = st.facingMode ? st.facingMode === 'user' : true;
    this.videoTex = new THREE.VideoTexture(v); this.videoTex.colorSpace = THREE.NoColorSpace; this.videoTex.minFilter = THREE.LinearFilter; this.videoTex.generateMipmaps = false; // raw sRGB values: the backdrop shader works (and outputs) in display space
    this._setBackdrop(this.videoTex, v.videoWidth, v.videoHeight); this._setMannequin(false); this._focal = null; this.anchorY = null; this._setFitDefault('live');
    this.mode = 'camera'; this._faceC = null; this.poseFilter.reset(); this.rig.visible = false; this._lastVT = -1; this._calDone = false; this._calS = null; this.calibration = null;
    this._setAspect(v.videoWidth / v.videoHeight);
    this.onState({ status: 'live', camera: stream.getVideoTracks()[0].label, settings: st, delegate: this.delegate });
    return st;
  }

  async loadPhoto(file) {
    this._stopSources();
    await this.initTracker(); await this._setRunningMode('IMAGE');
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    // Draw into a canvas first: three.js cannot flip an ImageBitmap texture (flipY is ignored), which made photos appear upside-down.
    const sc = Math.min(1, 2048 / Math.max(bmp.width, bmp.height)), cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * sc); cv.height = Math.round(bmp.height * sc);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height); bmp.close?.();
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.NoColorSpace; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.anisotropy = 4;
    this._setBackdrop(tex, cv.width, cv.height); this.photoTex = tex; this.mirror = false; this.mode = 'photo'; this._setFitDefault('photo'); this.rig.visible = false; this._setMannequin(false); this._focal = null; this.anchorY = null; this.calibration = null; this._faceC = null;
    this._setAspect(cv.width / cv.height);
    this._photoCanvas = cv; this._nk = 0; this._manual = null; this._hinted = false; this._poseRes = null; this.neckTracker.reset(); this._neckInit = false;
    const res = this.landmarker.detect(cv); this._lm = res.faceLandmarks?.[0];
    const m = res.facialTransformationMatrixes?.[0];
    if (m) {
      this._applyRawPose(this._orient(m.data)); const lm = res.faceLandmarks?.[0], M = this.rig.matrix.clone().compose(this.rig.position, this.rig.quaternion, this.rig.scale);
      if (lm) { let x0 = 1, x1 = 0, y0 = 1, y1 = 0; for (const q of lm) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); } this._faceC = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }; this.resize(); }
      this._calibrateFocal(M, lm, true); this._updateAnchor(M, lm, true); this.rig.position.z *= TELE;   // fit the camera + eye height to *this* face, so the glasses match its size and position
      this.rig.visible = true; this._setLight({ env: 1.0, key: 1.5, color: new THREE.Color(1, 1, 1), dirX: -0.2, dirY: 0.8 }); this.onState({ status: 'live', photo: true }); }
    else if (this.category !== 'necklace') this.onState({ status: 'noface', message: 'No face found in that photo. Try a front-facing picture with good light.' });
    else this.onState({ status: 'live', photo: true });
    if (this.category === 'necklace') await this._poseOnPhoto();
    this._dirty = true;
  }

  startDemo() {
    this._stopSources(); this.backdrop.visible = false; this._focal = null; this.anchorY = null; this._applyProjection(); this._applyFit(); this.mode = 'demo'; this.mirror = false; this.scene.background = new THREE.Color('#20232b');
    this._setAspect(4 / 3); this._setMannequin(true); this.rig.visible = true; this._demoT0 = performance.now();
    this._setLight({ env: 1.0, key: 2.0, color: new THREE.Color(1, 0.97, 0.93), dirX: 0.25, dirY: 0.9 });
    this.onState({ status: 'demo' });
  }
  setDemoPose(yaw, pitch, roll = 0, auto = false) { this._demoManual = auto ? null : { yaw, pitch, roll }; this._dirty = true; }

  _stopSources() {
    if (this._fill) { this._fill.srcObject = null; this._fill.remove(); this._fill = null; }
    this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null;
    if (this.video) { this.video.srcObject = null; this.video = null; }
    this.videoTex?.dispose(); this.videoTex = null; this.photoTex?.dispose(); this.photoTex = null;
    this.backdrop.visible = false; this.scene.background = new THREE.Color('#1a1c22'); this.mode = 'idle'; this.rig.visible = false; this.neck.visible = false; this._poseRes = null; this._neckInit = false; this.neckTracker.reset();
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
      if (this._lost > 0.6) { this.poseFilter.reset(); this._hadFace = false; }
      this._lost = 0; this._lastSeen = t;
      const m = new THREE.Matrix4().fromArray(this._orient(mat.data)), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
      m.decompose(p, q, s);
      const lm = this._lm = res.faceLandmarks?.[0]; if (!this._calDone) this._calibrateFocal(m, lm, false); this._updateAnchor(m, lm, false);
      const f = this.poseFilter.filter(p, q, (s.x + s.y + s.z) / 3, t);
      this.rig.position.copy(f.p); this.rig.position.z *= TELE; this.rig.quaternion.copy(f.q); this.rig.scale.setScalar(f.s); this.rig.visible = true;
      if (!this._hadFace) { this._hadFace = true; this.onState({ status: 'tracking' }); }
    } else {
      this._lost = t - (this._lastSeen ?? t);
      if (this._lost > 0.6 && this.rig.visible) { this.rig.visible = false; this._hadFace = false; this.onState({ status: 'searching' }); }
    }
  }


  /** Matrix layout guard: pose must put the face in front of the camera (-z). Transpose if the data arrives row-major. */
  _orient(d) {
    if (this._layout === undefined) this._layout = d[14] < 0 ? 'col' : (d[11] < 0 ? 'row' : 'col');
    if (this._layout === 'col') return d;
    const o = new Array(16); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[c * 4 + r] = d[r * 4 + c]; return o;
  }

  /**
   * Self-calibration. MediaPipe's pose assumes some virtual camera; if ours differs, the glasses come out the wrong size or
   * position (typical on phone photos). Project the canonical face through the pose and least-squares fit the focal lengths so it
   * lands on the detected landmarks. Photos: one shot. Live: median of 20 frames.
   */
  _calibrateFocal(M, lm, once) {
    if (!lm || lm.length < 468 || !this.canon) return;
    let sxx = 0, sxy = 0, syy = 0, syo = 0; const v = new THREE.Vector3();
    for (let i = 0; i < 468; i++) { v.set(...this.canon[i]).applyMatrix4(M); if (v.z > -1) continue; const ax = v.x / -v.z, ay = v.y / -v.z, ox = lm[i].x * 2 - 1, oy = 1 - lm[i].y * 2; sxx += ax * ax; sxy += ax * ox; syy += ay * ay; syo += ay * oy; }
    if (!sxx || !syy) return;
    const fx = sxy / sxx, fy = syo / syy, d = new THREE.PerspectiveCamera(MP_FOV, this.aspect, 1, 1000).projectionMatrix.elements, ok = fx / d[0] > 0.8 && fx / d[0] < 1.4 && fy / d[5] > 0.8 && fy / d[5] < 1.4;
    if (!ok) { if (once) this._calDone = true; return; }
    const apply = (f) => { this._focal = f; this._applyProjection(); this.calibration = { fx: +f.fx.toFixed(3), fy: +f.fy.toFixed(3), fovEq: +(2 * Math.atan(1 / f.fy) * 180 / Math.PI).toFixed(1), assumed: MP_FOV }; this._dirty = true; };
    if (once) { apply({ fx, fy }); this._calDone = true; return; }
    const S = (this._calS ||= []); S.push({ fx, fy });
    if (S.length >= 20) { const med = (k) => S.map((c) => c[k]).sort((a, b) => a - b)[S.length >> 1]; apply({ fx: med('fx'), fy: med('fy') }); this._calDone = true; this._calS = null; }
  }

  /** Lens centres follow the person's actual eye height: intersect the pupil rays with the pupil plane in face space. */
  _updateAnchor(M, lm, once) {
    if (!lm || lm.length < 478) return;
    const e = [this._vidProj.fx, 0, 0, 0, 0, this._vidProj.fy], inv = M.clone().invert(), o = new THREE.Vector3().applyMatrix4(inv), ys = [];
    for (const i of [468, 473]) { const d = new THREE.Vector3((lm[i].x * 2 - 1) / e[0], (1 - lm[i].y * 2) / e[5], -1).applyMatrix4(inv).sub(o); const t = (PUPIL_Z - o.z) / d.z; if (!(t > 0)) return; ys.push(o.y + t * d.y); }
    const y = THREE.MathUtils.clamp((ys[0] + ys[1]) / 2, 2.2, 3.8);
    this.anchorY = once || this.anchorY == null ? y : this.anchorY + (Math.abs(y - this.anchorY) < 0.04 ? 0 : (y - this.anchorY) * 0.02); this._applyFit();
  }

  /* ---------------- glasses ---------------- */
  /* ---------------- necklace ---------------- */
  setCategory(c) {
    if (c === 'necklace') this._bindManual();
    this.category = c; this.fitGroup.visible = c === 'glasses'; this.neck.visible = false; this.neckTracker.reset(); this._neckInit = false; this._poseRes = null;
    if (c === 'necklace') { this.setNecklace(this.necklaceId); if (this.mode === 'photo') this._poseOnPhoto().catch((e) => console.warn(e)); }
    this.resize?.(); this._dirty = true;
  }
  setNecklace(id) {
    this.necklaceId = id; while (this.neckBody.children.length) { const c = this.neckBody.children[0]; this.neckBody.remove(c); disposeGroup(c); }
    this.neckBody.add(buildNecklace(id)); this.neckBody.traverse((o) => { if (o.userData?.isShadow) o.visible = !!this.shadows; }); this._dirty = true;
  }
  /** Neck size from the face (neck is ~0.72 of the face width), so the chain wraps the person's actual neck. */
  _neckK(o) {
    const lm = this._lm, p = this._vidProj;
    if (!lm || lm.length < 455 || !p || o.source === 'manual') return (this._nk ||= 1);
    const a = lm[234], b = lm[454], dx = b.x - a.x, dy = (b.y - a.y) / this.aspect, dz = b.z - a.z, w = 2 * Math.hypot(dx, dy, dz);   // face width in NDC
    const r = 0.36 * (w / p.fx) * o.d, k = THREE.MathUtils.clamp(r / NECK.radius, 0.85, 1.3);
    this._nk = this._nk ? this._nk + (k - this._nk) * 0.05 : k; return this._nk;
  }
  _bindManual() {
    if (this._mb) return; this._mb = true; const el = this.renderer.domElement, P = new Map();
    const ok = () => this.category === 'necklace' && this.neckSource === 'manual' && this.mode === 'photo' && this._manual;
    const span = () => { const q = [...P.values()]; return Math.hypot(q[0].x - q[1].x, q[0].y - q[1].y); };
    el.addEventListener('pointerdown', (e) => { if (!ok()) return; el.setPointerCapture?.(e.pointerId); P.set(e.pointerId, { x: e.clientX, y: e.clientY }); this._pd = P.size === 2 ? span() : 0; });
    el.addEventListener('pointermove', (e) => {
      if (!P.has(e.pointerId) || !ok()) return; const q = P.get(e.pointerId), r = this._rect, m = this._manual;
      if (P.size === 1) { m.nx += (2 * (e.clientX - q.x)) / (r?.vw || el.clientWidth); m.ny -= (2 * (e.clientY - q.y)) / (r?.vh || el.clientHeight); }
      q.x = e.clientX; q.y = e.clientY; if (P.size === 2) { const d = span(); if (this._pd) m.k = THREE.MathUtils.clamp(m.k * (d / this._pd), 0.4, 3); this._pd = d; }
      this._updateNeck(performance.now() / 1000, true);
    });
    const up = (e) => { P.delete(e.pointerId); this._pd = 0; }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => { if (!ok()) return; e.preventDefault(); this._manual.k = THREE.MathUtils.clamp(this._manual.k * Math.exp(-e.deltaY * 0.0015), 0.4, 3); this._updateNeck(performance.now() / 1000, true); }, { passive: false });
    el.style.touchAction = 'none';
  }
  setNeckFit(f) { Object.assign(this.neckFit, f); this._updateNeck(performance.now() / 1000, true); this._dirty = true; }
  async initPose() {
    if (this.pose) return; if (this._poseP) return this._poseP;
    return (this._poseP = (async () => {
      this.onState({ status: 'loading', message: 'Loading body tracker…' });
      const fileset = await FilesetResolver.forVisionTasks(this.base + 'wasm'); let lastErr;
      for (const delegate of ['GPU', 'CPU']) for (const url of [this.base + 'models/pose_landmarker_lite.task', REMOTE_POSE]) {
        try { this.pose = await PoseLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: url, delegate }, runningMode: 'VIDEO', numPoses: 1 }); this._poseMode = 'VIDEO'; this.onState({ status: 'loaded' }); return; } catch (e) { lastErr = e; }
      }
      this._poseP = null; throw lastErr || new Error('Body tracker failed to load');
    })());
  }
  async _poseOnPhoto() {
    await this.initPose(); if (this._poseMode !== 'IMAGE') { await this.pose.setOptions({ runningMode: 'IMAGE' }); this._poseMode = 'IMAGE'; }
    const r = this.pose.detect(this._photoCanvas); this._poseRes = r.landmarks?.[0]; this.neckTracker.reset(); this._neckInit = false;
    this._updateNeck(0, true); this._dirty = true;
  }
  /** Live: run the body tracker ~15x/s (it is heavier than the face tracker); the necklace is filtered and eased between runs. */
  _neckStep(now) {
    if (!this.pose) { if (!this._poseP && !this._poseFail) this.initPose().catch((e) => { this._poseFail = true; console.warn(e); }); }
    else if (!this._poseBusy && now - (this._poseT || 0) > 66) {
      this._poseT = now;
      try {
        if (this._poseMode !== 'VIDEO') { this.pose.setOptions({ runningMode: 'VIDEO' }); this._poseMode = 'VIDEO'; }
        const ts = Math.max((this._poseTs || 0) + 1, Math.round(performance.now())); this._poseTs = ts;
        const r = this.pose.detectForVideo(this.video, ts); this._poseRes = r.landmarks?.[0]; this._poseSeen = now;
      } catch (e) { /* keep last */ }
    }
    this._updateNeck(now / 1000, false);
  }
  _updateNeck(t, force) {
    if (this.category !== 'necklace' || !this._vidProj) return;
    const yaw = new THREE.Euler().setFromQuaternion(this.rig.quaternion, 'YXZ').y;
    const stale = this.mode !== 'photo' && performance.now() - (this._poseSeen || 0) > 1500, pts = this._poseRes && !stale ? this._poseRes : null;
    const o = this._noTrack ? null : this.neckTracker.update({ pose: pts, face: this._lm, proj: this._vidProj, faceDepth: -this.rig.position.z / TELE, headYaw: yaw, t });
    let o2 = o;
    if (!o2) {   // neither shoulders nor a face were found (e.g. a cropped product photo): place by hand — drag to move, scroll / pinch to resize
      if (this.mode !== 'photo') { this.neck.visible = false; return; }
      const m = (this._manual ||= { nx: 0, ny: -0.12, k: 1 }), d = (11 * this._vidProj.fx) / (0.55 * m.k);
      o2 = { nx: m.nx, ny: m.ny, d, roll: 0, yaw: 0, source: 'manual' }; if (!this._hinted) { this._hinted = true; this.onHint?.('Drag the necklace to position it, scroll or pinch to resize.'); }
    }
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(); NeckTracker.place(o2, this._vidProj, pos, q);
    const f = this.neckFit; pos.y += f.y; pos.z += f.z;
    const dt = Math.min(0.1, Math.max(0.001, t - (this._neckT || t))); this._neckT = t;
    const k = this._neckInit && !force ? 1 - Math.exp(-dt / 0.06) : 1; this._neckInit = true;
    this.neck.position.lerp(pos, k); this.neck.quaternion.slerp(q, k); this.neck.scale.setScalar(f.scale * this._neckK(o2));
    this.neck.visible = true; this.neckSource = o2.source; this._dirty = true;
  }

  async setGlasses(entry, color) {
    const token = (this._token = (this._token || 0) + 1);
    let g, fit = { ...(entry.fit || {}) };
    if (entry.glb) g = await this._loadGLB(entry.glb, color);
    else g = buildGlasses({ style: entry.style, kind: color?.kind, frame: color?.frame, lens: color?.lens });
    if (token !== this._token) return g;
    if (this._current) { this.fitGroup.remove(this._current); this._dispose(this._current); }
    this._current = g; this.fitGroup.add(g); this._baseFit = fit; this._applyFit(); this._dirty = true; return g;
  }
  /** Put an already-built THREE.Group on the face (used by the Frame Studio preview). */
  setGlassesGroup(g, fit = {}) {
    this._token = (this._token || 0) + 1;
    if (this._current) { this.fitGroup.remove(this._current); this._dispose(this._current); }
    this._current = g; this.fitGroup.add(g); this._baseFit = fit; this._applyFit(); this._dirty = true;
  }
  /** x-distance of a temple mesh's hinge end (the vertices nearest the front) from the centre line. */
  _hingeAbs(geo) {
    const p = geo.attributes.position; let zmax = -1e9; for (let i = 0; i < p.count; i++) zmax = Math.max(zmax, p.getZ(i));
    let sum = 0, n = 0; for (let i = 0; i < p.count; i++) if (p.getZ(i) > zmax - 1.0) { sum += Math.abs(p.getX(i)); n++; }
    return n ? sum / n : 6.5;
  }
  async _loadGLB(url, color) {
    let gltf = this._glbCache.get(url);
    if (!gltf) { gltf = await new GLTFLoader().loadAsync(url); this._glbCache.set(url, gltf); }
    const g = gltf.scene.clone(true);
    g.traverse((o) => { if (!o.isMesh) return; o.castShadow = true; o.frustumCulled = false;
      const n = (o.material?.name || o.name || '').toLowerCase();
      if (n.includes('lens') || n.includes('glass')) { const c = o.material.color || new THREE.Color('#fff'); o.material = makeLensMaterial({ color: '#' + c.getHexString(), opacity: o.material.opacity < 1 ? o.material.opacity : 0.1 }); o.castShadow = false; o.renderOrder = 10; }
      else if (/temple|arm/.test(n) && o.material) { o.material = fadeTemple(o.material.clone(), this._hingeAbs(o.geometry), (o.geometry.computeBoundingBox(), Math.max(8, o.geometry.boundingBox.max.z - o.geometry.boundingBox.min.z)), [(o.geometry.boundingBox.min.y + o.geometry.boundingBox.max.y) / 2, o.geometry.boundingBox.max.z]); o.material.envMapIntensity = 1.2; }
      else if (o.material) o.material.envMapIntensity = 1.2; });
    return g;
  }
  _dispose(g) { g.traverse((o) => { if (o.isMesh) { o.geometry?.dispose(); (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m?.dispose?.()); } }); }
  /** Reset Size/Height/Depth to the default of the current source ('photo' | 'live') and tell the UI. */
  _setFitDefault(kind) { this.fit = { ...(kind === 'photo' ? FIT_PHOTO : isPhone() ? FIT_LIVE_MOBILE : FIT_LIVE) }; if (this.category !== 'necklace') this.onFit?.({ ...this.fit }); this._applyFit(); }
  setFit(f) { Object.assign(this.fit, f); this._applyFit(); this._dirty = true; }
  _applyFit() {
    const b = this._baseFit || {}, s = this.fit.scale * (b.scale ?? 1);
    this.fitGroup.position.set(DEFAULT_ANCHOR.x, (this.anchorY ?? DEFAULT_ANCHOR.y) + this.fit.y + (b.y || 0), DEFAULT_ANCHOR.z + this.fit.z + (b.z || 0) + (this.mode === 'photo' ? PHOTO_Z : 0)); this.fitGroup.scale.setScalar(s);
    this._updateArms();
  }
  /** Half-width of the face mesh at arm height for z = 8 ... -8 (step 0.25), from the canonical face vertices. */
  _headWidth(v) {
    this._W = new Float32Array(65);
    for (let k = 0; k < 65; k++) { const z = 8 - k * 0.25; let m = 0; for (const p of v) if (Math.abs(p[1] - 3.2) < 1.3 && Math.abs(p[2] - z) < 0.6) m = Math.max(m, Math.abs(p[0])); this._W[k] = m; }
  }
  /**
   * Temple path, ported from OptimoSight/glass_tryon: hinge -> bend point fixed on the ear top -> earpiece that drops behind the ear.
   * All anchors live in the HEAD frame, so Size / Height / Depth only change the angle of the arm, never where it ends (on the ear fold).
   */
  _updateArms() {
    const mesh = this._templeMesh(); if (!mesh) return;
    const hv = mesh.material.userData.hv, s = this.fitGroup.scale.x, fp = this.fitGroup.position;
    let w = EAR.REF_W; if (this.canon) { const a = this.canon[234], b = this.canon[454]; if (a && b) w = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }
    const fs = Math.min(1.14, Math.max(0.88, w / EAR.REF_W));
    const tz = EAR.tragion[2] * fs, top = EAR.tragion[1] * fs + EAR.earTop[1] * fs;
    const h = new THREE.Vector3(fp.x + hv.x * s, fp.y + hv.y * s, fp.z + hv.z * s);
    const bz = EYE_C[2] + tz + 1.7 * fs, by = EYE_C[1] + top + 0.35;
    // which arm is on the far side of the head? Its path is pulled INSIDE the head so the face / skull hides it (it must never look like it comes from the eye)
    const q = this.rig.quaternion, zv = (sx) => new THREE.Vector3(sx * 7.7, 0, -5).applyQuaternion(q).z;
    const d = zv(1) - zv(-1);   // < 0: the +x arm is farther from the camera
    const key = [s, fp.x, fp.y, fp.z, hv.x, hv.y, hv.z, fs, Math.round(d * 40)].map((v) => +v.toFixed ? +v.toFixed(3) : v).join();
    if (key === this._armKey) return; this._armKey = key;
    [1, -1].forEach((sd, k) => {
      const far = THREE.MathUtils.clamp(-d * sd / 3.2, 0, 1), inset = far * far * (3 - 2 * far);
      let bx = Math.min(9.0, Math.max(h.x, this._skullHalf(bz) + EAR.clearance));
      // ONE straight line hinge -> ear top (no kink in the middle). If the head would poke through it, the ear end moves out, never the middle.
      for (let it = 0; it < 40; it++) {
        let worst = 0;
        for (let u = 0.1; u <= 1; u += 0.05) { const z = h.z + (bz - h.z) * u, x = h.x + (bx - h.x) * u; worst = Math.max(worst, this._headHalf(z) + EAR.clearance - x); }
        if (worst < 0.02 || bx > 11) break; bx += worst + 0.05;
      }
      TEMPLE.far.value.setComponent(k, inset);
      bx = bx * (1 - inset) + (this._skullHalf(bz) - 1.6) * inset;
      const hx = h.x * (1 - inset) + Math.min(h.x, this._headHalf(h.z) - 0.2) * inset;
      const L = (t) => new THREE.Vector3(hx + (bx - hx) * t, h.y + (by - h.y) * t, h.z + (bz - h.z) * t);
      const R = [new THREE.Vector3(h.x, h.y, h.z), L(0.27), L(0.62), L(1),
        new THREE.Vector3(bx - 0.1, by - EAR.bendDrop * 0.45, bz - EAR.bendBack * 0.55),
        new THREE.Vector3(bx - 0.2, by - EAR.bendDrop, bz - EAR.bendBack)];
      const cum = [0]; for (let i = 1; i < 6; i++) cum.push(cum[i - 1] + R[i].distanceTo(R[i - 1]));
      for (let i = 0; i < 6; i++) { TEMPLE.pts[k * 6 + i].set((R[i].x - fp.x) / s, (R[i].y - fp.y) / s, (R[i].z - fp.z) / s); TEMPLE.knots.value[k * 6 + i] = cum[i] / cum[5]; }
      TEMPLE.pts[k * 6].set(hv.x, hv.y, hv.z);
    });
    this._dirty = true;
  }
  _templeMesh() { let m = null; this._current?.traverse((o) => { if (!m && o.isMesh && o.material?.userData?.hv) m = o; }); return m; }
  /** Half-width of the head (face mesh at arm height + skull) at canonical depth z. */
  _headHalf(z) { const k = Math.min(64, Math.max(0, Math.round((8 - z) / 0.25))); return Math.max(this._W ? this._W[k] : 0, this._skullHalf(z)); }
  _skullHalf(z) { const a = 7.45, c = 9.6, cz = 4.3 - 11.4, zp = Math.abs(z - cz); const ex = 0.55; return zp < c ? a * Math.pow(1 - Math.pow(zp / c, 2 / ex), ex / 2) : 0; }
  setSmoothing(name) { this.smoothing = name; this.poseFilter.setPreset(name); }
  setShadows(on) { this.shadows = on; this.neckBody?.traverse((o) => { if (o.userData?.isShadow) o.visible = on; }); if (this._shadowMat) { this._shadowMat.visible = on; } this.key.castShadow = on; this._dirty = true; }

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
      this._lastVT = this.video.currentTime; this._detect(); if (this.category === 'necklace') this._neckStep(now);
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
    if (this.category === 'glasses') this._updateArms();
    this.renderer.render(this.scene, this.camera);
    if (this._rec) this._drawRec();
  }

  /* ---------------- capture / record ---------------- */
  _compose(target) {
    // Phones: the canvas is taller than the camera picture (a blurred filler sits under the bottom sheet) - saved photos/videos keep only the real picture.
    const r = this._rect, keep = this.mode === 'camera' && r && r.vh < r.ch ? r.vh / r.ch : 1;
    const c = target || document.createElement('canvas'), w = this.canvas.width, sh = Math.round(this.canvas.height * keep) & ~1, h = sh;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const x = c.getContext('2d'); x.save(); if (this.mirror) { x.translate(w, 0); x.scale(-1, 1); } x.drawImage(this.canvas, 0, 0, w, sh, 0, 0, w, h); x.restore(); return c;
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