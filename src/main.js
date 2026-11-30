import './style.css';
import { TryOnEngine, FIT_DEFAULT, BEAUTY_DEFAULT } from './tryon/TryOnEngine.js';
import { CATALOG, swatchOf } from './tryon/catalog.js';
import { buildGlasses } from './tryon/glassesFactory.js';
import { NECKLACES, buildNecklace, disposeGroup } from './tryon/necklace.js';
import { makeThumbnailer } from './tryon/thumbnails.js';
import { has } from './edition.js';

const $ = (id) => document.getElementById(id);
const qs = new URLSearchParams(location.search);
const inFrame = qs.get('embed') === '1', embed = inFrame && qs.get('phone') !== '1';   // phone=1: the pop-up is full screen on a phone, so use the normal phone layout
if (embed) { document.body.classList.add('embed'); if (qs.get('ui') === 'none') document.body.classList.add('ui-none'); }
if (qs.get('theme')) document.documentElement.dataset.theme = qs.get('theme');

// A GLB passed by URL becomes a one-off catalogue entry (handy for client previews).
if (qs.get('glb')) CATALOG.unshift({ id: 'custom', name: qs.get('name') || 'Custom frame', glb: qs.get('glb'), fit: { scale: +(qs.get('scale') || 1), y: +(qs.get('y') || 0), z: +(qs.get('z') || 0) }, colors: [{ id: 'default', name: 'Default', swatch: '#222' }] });

const engine = new TryOnEngine({ container: $('stageInner'), base: import.meta.env.BASE_URL, onState }); engine.onHint = (m) => toast(m);
engine.onFit = (f) => { $('fitScale').value = f.scale; $('fitY').value = f.y; $('fitZ').value = f.z; };   // sliders follow the default of the source (photo / live)
window.__tryon = engine;
// phones: camera fills the screen, frame picker floats over the bottom
const mq = matchMedia('(max-width: 860px)'); const applyMq = () => { engine.setFitMode(mq.matches && !embed ? 'cover' : 'contain');
  const tb = $('toolbar'), phone = mq.matches && !embed;   // on phones the buttons sit inside the bottom sheet, never over the picture
  if (phone && !tb.classList.contains('in-sheet')) { $('panel').prepend(tb); tb.classList.add('in-sheet'); }
  else if (!phone && tb.classList.contains('in-sheet')) { $('stageInner').parentElement.appendChild(tb); tb.classList.remove('in-sheet'); } }; mq.addEventListener?.('change', applyMq); applyMq();
$('glow').value = BEAUTY_DEFAULT; $('fitScale').value = FIT_DEFAULT.scale; $('fitY').value = FIT_DEFAULT.y; $('fitZ').value = FIT_DEFAULT.z;
new ResizeObserver(() => { document.documentElement.style.setProperty('--sheet', $('panel').offsetHeight + 'px'); dispatchEvent(new Event('sheetchange')); }).observe($('panel'));
const thumb = (() => { try { return makeThumbnailer(); } catch { return null; } })();
const sel = { p: CATALOG.find((p) => p.id === qs.get('sku')) || CATALOG[0], c: 0 };
sel.c = Math.max(0, sel.p.colors.findIndex((c) => c.id === qs.get('color')));
const thumbs = new Map();

/* ---------- catalogue UI ---------- */
let cat = 'glasses', nk = NECKLACES[0];
const NK_OPT = { rot: [0.05, 0, 0], pos: [0, 0, 0], z: 62, look: -1.5 };
const items = () => (cat === 'glasses' ? CATALOG : NECKLACES), cur = () => (cat === 'glasses' ? sel.p : nk);
const fitOf = { glasses: null, necklace: { scale: 1, y: 0, z: 0 } };
function thumbFor(p, ci) {
  if (p.thumb) return p.thumb;
  if (cat === 'necklace') { if (!thumb) return ''; const k = 'n:' + p.id; if (thumbs.has(k)) return thumbs.get(k); const g = buildNecklace(p.id), u = thumb(g, NK_OPT); disposeGroup(g); thumbs.set(k, u); return u; }
  if (!thumb || p.glb) return '';
  const k = p.id + ':' + ci; if (thumbs.has(k)) return thumbs.get(k);
  const c = p.colors[ci], g = buildGlasses({ style: p.style, kind: c.kind, frame: c.frame, lens: c.lens }), u = thumb(g);
  g.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose?.(); } }); thumbs.set(k, u); return u;
}
function renderCards() {
  $('count').textContent = items().length + (cat === 'glasses' ? ' styles' : ' designs');
  $('cards').innerHTML = '';
  items().forEach((p) => {
    const b = document.createElement('button'); b.className = 'card'; b.role = 'option'; b.dataset.id = p.id;
    b.innerHTML = `<img alt="" width="360" height="180"><div class="n"></div><div class="p"></div>`;
    b.querySelector('.n').textContent = p.name; b.querySelector('.p').textContent = p.price || '';
    b.onclick = () => (cat === 'glasses' ? select(p, p === sel.p ? sel.c : 0) : selectNeck(p)); $('cards').appendChild(b);
    if (p.fromLibrary) { // frames saved from the Frame Studio can be removed again
      const x = document.createElement('span'); x.className = 'del'; x.textContent = '✕'; x.title = 'Remove this frame'; x.setAttribute('role', 'button');
      x.onclick = async (ev) => { ev.stopPropagation(); if (!confirm('Remove "' + p.name + '" from this browser?')) return; const { deleteFrame } = await import('./studio/library.js'); await deleteFrame(p.id.replace(/^lib-/, ''));
        const i = CATALOG.indexOf(p); if (i >= 0) CATALOG.splice(i, 1); if (sel.p === p) { sel.p = CATALOG[0]; sel.c = 0; select(sel.p, 0); } renderCards(); renderSwatches(); };
      b.appendChild(x);
    }
  });
  refreshCards();
}
function refreshCards() {
  document.querySelectorAll('.card').forEach((el) => {
    const p = items().find((x) => x.id === el.dataset.id), ci = p === sel.p ? sel.c : 0;
    el.setAttribute('aria-selected', p === cur()); const img = el.querySelector('img'); const u = thumbFor(p, ci); if (u) img.src = u; else img.style.visibility = 'hidden';
  });
}
function renderSwatches() {
  const box = $('swatches'); box.innerHTML = '';
  sel.p.colors.forEach((c, i) => {
    const b = document.createElement('button'); b.className = 'sw'; b.role = 'radio'; b.title = c.name; b.setAttribute('aria-label', c.name); b.setAttribute('aria-checked', i === sel.c);
    b.style.background = swatchOf(c); b.onclick = () => select(sel.p, i); box.appendChild(b);
  });
  $('colorName').textContent = sel.p.colors[sel.c].name;
}
function selectNeck(p) { nk = p; engine.setNecklace(p.id); refreshCards(); post('tryon:selected', { sku: p.id }); }
const GR = Object.fromEntries(['fitScale', 'fitY', 'fitZ'].map((id) => [id, [$(id).min, $(id).max]])), sliders = { scale: 'fitScale', y: 'fitY', z: 'fitZ' }, saved = { glasses: null, necklace: { scale: 1, y: 0, z: 0 } };
function setCat(c) {
  if (c === cat) return;
  saved[cat] = { scale: +$('fitScale').value, y: +$('fitY').value, z: +$('fitZ').value }; cat = c;
  const n = c === 'necklace';
  $('catGlasses').classList.toggle('on', !n); $('catNeck').classList.toggle('on', n); $('catGlasses').setAttribute('aria-selected', !n); $('catNeck').setAttribute('aria-selected', n);
  $('panelTitle').textContent = n ? 'Necklaces' : 'Frames'; $('colorGroup').hidden = n;
  const v = saved[c] || FIT_DEFAULT; $('fitScale').value = v.scale; $('fitY').value = v.y; $('fitZ').value = v.z;
  const R = n ? { fitScale: [0.7, 1.5], fitY: [-3, 3], fitZ: [-3, 3] } : GR;
  for (const id in R) { $(id).min = R[id][0]; $(id).max = R[id][1]; }
  for (const [id, k] of [['fitScale', 'scale'], ['fitY', 'y'], ['fitZ', 'z']]) $(id).value = v[k];
  engine.setCategory(c); if (n) { engine.initPose().catch(() => toast('Body tracker unavailable — using the face to place the necklace.')); engine.setNecklace(nk.id); engine.setNeckFit(v); }
  renderCards();
}
$('catGlasses').onclick = () => setCat('glasses'); $('catNeck').onclick = () => setCat('necklace');
async function select(p, ci = 0) {
  sel.p = p; sel.c = ci; renderSwatches(); refreshCards();
  try { await engine.setGlasses(p, p.colors[ci]); } catch (e) { console.error(e); toast('Could not load that frame.'); }
  post('tryon:selected', { sku: p.id, color: p.colors[ci].id });
}

/* ---------- engine state -> UI ---------- */
function setStatus(txt, cls) { const s = $('status'); s.hidden = !txt; s.className = 'status ' + (cls || ''); $('statusText').textContent = txt || ''; }
function onState(s) {
  const busy = s.status === 'loading';
  $('busy').hidden = !busy; if (busy) $('busyText').textContent = s.message || 'Loading…';
  if (s.status === 'error') { $('startCard').hidden = false; $('toolbar').hidden = true; const e = $('errMsg'); e.hidden = false; e.textContent = s.message; setStatus('', ''); }
  if (s.status === 'live') { $('startCard').hidden = true; $('errMsg').hidden = true; $('toolbar').hidden = false; $('camSelect').hidden = !!s.photo; setStatus(s.photo ? 'Photo' : 'Camera on', 'ok'); if (!s.photo) fillCameras(s.camera); }
  if (s.status === 'tracking') { setStatus('Tracking', 'ok'); $('searching').hidden = true; }
  if (s.status === 'searching') { setStatus('Searching…', 'warn'); $('searching').hidden = false; }
  if (s.status === 'noface') { $('searching').hidden = false; $('searching').textContent = s.message; }
  if (s.status === 'demo') { $('startCard').hidden = true; $('toolbar').hidden = false; $('camSelect').hidden = true; setStatus('Model preview', 'warn'); }
  post('tryon:state', { status: s.status });
}
async function fillCameras(activeLabel) {
  const cams = await engine.listCameras(), s = $('camSelect'); s.innerHTML = '';
  cams.forEach((d, i) => { const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || 'Camera ' + (i + 1); if (d.label && d.label === activeLabel) o.selected = true; s.appendChild(o); });
  s.hidden = cams.length < 2;
}

/* ---------- controls ---------- */
$('btnStart').onclick = () => start();
async function start(deviceId) { $('errMsg').hidden = true; try { await engine.startCamera(deviceId); await select(sel.p, sel.c); } catch (e) { console.warn(e); } }
$('btnDemo').onclick = async () => { await engine.initTracker().catch(() => {}); engine.startDemo(); };
$('photoInput').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { await select(sel.p, sel.c); await engine.loadPhoto(f); } catch (err) { console.error(err); onState({ status: 'error', message: 'Could not read that photo.' }); } e.target.value = ''; };
$('camSelect').onchange = (e) => start(e.target.value);
const setF = (k) => (e) => (cat === 'glasses' ? engine.setFit.bind(engine) : engine.setNeckFit.bind(engine))({ [k]: +e.target.value });
$('fitScale').oninput = setF('scale'); $('fitY').oninput = setF('y'); $('fitZ').oninput = setF('z');
const setGlow = (v) => { engine.setBeauty(v); $('glow').value = v; $('btnGlow').classList.toggle('on', v > 0); };
$('glow').oninput = (e) => setGlow(+e.target.value); setGlow(BEAUTY_DEFAULT);
$('btnGlow').onclick = () => { const L = [0, 0.35, 0.6, 0.85], i = L.findIndex((x) => Math.abs(x - engine.beauty) < 0.05); setGlow(L[(i + 1) % L.length]); toast('Skin glow: ' + ['off', 'light', 'medium', 'strong'][(i + 1) % L.length]); };
$('smoothing').onchange = (e) => engine.setSmoothing(e.target.value);
$('shadows').onchange = (e) => engine.setShadows(e.target.checked);
$('btnFull').onclick = () => { const el = $('stage'); document.fullscreenElement ? document.exitFullscreen() : (el.requestFullscreen?.() || el.webkitRequestFullscreen?.()); };

let lastBlob = null;
function toast(msg, blob) {
  if (blob) return showResult(blob);
  const t = $('toast'); t.hidden = false; t.innerHTML = '';
  const s = document.createElement('span'); s.textContent = msg; s.style.padding = '4px 8px'; t.appendChild(s);
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 3500);
}
/** Full-screen preview of a photo / recorded video with a close (✕) button, Save and Share. */
function showResult(blob) {
  closeResult(); const url = URL.createObjectURL(blob), isVid = blob.type.startsWith('video');
  const r = document.createElement('div'); r.className = 'result'; r.id = 'result';
  const m = document.createElement(isVid ? 'video' : 'img'); m.src = url;
  if (isVid) { m.muted = true; m.loop = true; m.autoplay = true; m.playsInline = true; m.setAttribute('playsinline', ''); m.controls = true; m.play?.().catch(() => {}); }
  const x = document.createElement('button'); x.className = 'x'; x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.textContent = '✕'; x.onclick = closeResult;
  const bar = document.createElement('div'); bar.className = 'bar';
  const a = document.createElement('a'); a.className = 'btn'; a.href = url; a.download = 'tryon-' + Date.now() + (isVid ? (blob.type.includes('mp4') ? '.mp4' : '.webm') : '.jpg'); a.textContent = 'Save'; bar.appendChild(a);
  if (navigator.canShare?.({ files: [new File([blob], a.download, { type: blob.type })] })) { const s = document.createElement('button'); s.className = 'btn'; s.type = 'button'; s.textContent = 'Share'; s.onclick = share; bar.appendChild(s); }
  const c = document.createElement('button'); c.className = 'btn'; c.type = 'button'; c.textContent = 'Close'; c.style.background = 'rgba(255,255,255,.18)'; c.style.color = '#fff'; c.onclick = closeResult; bar.appendChild(c);
  r.append(m, x, bar); document.body.appendChild(r); r._url = url;
}
function closeResult() { const r = $('result'); if (r) { try { URL.revokeObjectURL(r._url); } catch {} r.remove(); } }
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeResult(); });
const adjToggle = (on) => { const pn = $('panel'); if (on) { pn.style.height = pn.offsetHeight + 'px'; pn.style.overflowY = 'auto'; } else { pn.style.height = ''; pn.style.overflowY = ''; } document.body.classList.toggle('adj-open', on); };
$('btnAdj').onclick = () => adjToggle(!document.body.classList.contains('adj-open'));
$('adjX').onclick = (e) => { e.preventDefault(); e.stopPropagation(); adjToggle(false); };
async function share() {
  if (!lastBlob) return; const ext = lastBlob.type.includes('video') ? 'mp4' : 'jpg', f = new File([lastBlob], 'tryon.' + ext, { type: lastBlob.type });
  try { if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f], title: 'My try-on' }); else toast('Sharing isn’t supported here — use Save.'); } catch {}
}
$('btnShot').onclick = async () => { lastBlob = await engine.capture(); toast('', lastBlob); post('tryon:photo', { size: lastBlob.size }); };
$('btnShare').onclick = async () => { if (!lastBlob) lastBlob = await engine.capture(); share(); };
let recording = false;
$('btnRecord').onclick = async () => {
  const b = $('btnRecord');
  if (!recording) { try { engine.startRecording(); recording = true; b.classList.add('rec'); } catch { toast('Video recording isn’t supported in this browser.'); } }
  else { recording = false; b.classList.remove('rec'); lastBlob = await engine.stopRecording(); if (lastBlob) toast('', lastBlob); }
};

/* ---------- debug HUD (?debug=1) ---------- */
if (qs.get('debug') === '1') { const h = $('hud'); h.hidden = false; setInterval(() => { h.textContent = `${engine.mode} · ${engine.delegate || '-'} · ${engine.stats.fps.toFixed(0)} fps · infer ${engine.stats.infer.toFixed(1)} ms`; }, 500); }

/* ---------- postMessage API for host pages ---------- */
function post(type, data = {}) { if (window.parent !== window) window.parent.postMessage({ source: 'glass-tryon', type, ...data }, '*'); }
window.addEventListener('message', async (e) => {
  const d = e.data; if (!d || typeof d !== 'object' || !String(d.type).startsWith('tryon:')) return;
  if (d.type === 'tryon:select') { const p = CATALOG.find((x) => x.id === d.sku) || (d.glb && { id: 'ext', name: d.name || 'Frame', glb: d.glb, fit: d.fit, colors: [{ id: 'default', name: 'Default', swatch: '#222' }] }); if (p) { if (!CATALOG.includes(p)) CATALOG.unshift(p); renderCards(); select(p, Math.max(0, p.colors.findIndex((c) => c.id === d.color))); } }
  if (d.type === 'tryon:start') start();
  if (d.type === 'tryon:capture') { const b = await engine.capture(); const r = new FileReader(); r.onload = () => e.source?.postMessage({ source: 'glass-tryon', type: 'tryon:captured', dataUrl: r.result }, e.origin === 'null' ? '*' : e.origin); r.readAsDataURL(b); }
});

/* ---------- boot ---------- */
(async () => {
  if (has.studio) { // v2+: frames made in the Frame Studio live in the browser library
    try { const { libraryCatalog } = await import('./studio/library.js'); const lib = await libraryCatalog(); CATALOG.push(...lib);   // library frames go AFTER the built-in ones and are never auto-selected
      const want = qs.get('lib') && lib.find((p) => p.id === 'lib-' + qs.get('lib')); if (want) { sel.p = want; sel.c = 0; } } catch (e) { console.warn('library unavailable', e); }
    if (!inFrame) { const a = $('studioLink'); a.hidden = false; }
  }
  renderCards(); renderSwatches(); select(sel.p, sel.c);
})();
if (qs.get('mode') === 'demo') engine.startDemo(); else if (qs.get('autostart') === '1') start();
post('tryon:ready', { styles: CATALOG.map((p) => p.id) });
