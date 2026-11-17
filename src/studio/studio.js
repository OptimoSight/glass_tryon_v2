import '../style.css';
import { TryOnEngine } from '../tryon/TryOnEngine.js';
import { makeThumbnailer } from '../tryon/thumbnails.js';
import { toCanvas, analyze, finalize } from './trace.js';
import { buildFromTrace } from './photoGlasses.js';
import { exportGLB } from './exportGlb.js';
import { saveFrame } from './library.js';
import { has } from '../edition.js';

const $ = (id) => document.getElementById(id);
if (!has.studio) { document.body.innerHTML = '<p style="padding:40px;font:16px system-ui">Frame Studio is part of the v2 edition.</p>'; throw new Error('studio disabled in this edition'); }

const engine = new TryOnEngine({ container: $('stageInner'), base: import.meta.env.BASE_URL });
engine.startDemo(); engine.setLightForStudio?.();
const S = { bitmap: null, img: null, an: null, tr: null, savedId: null, color: null };
window.__studio = S; window.__engine = engine;

/* ---------- input ---------- */
const drop = $('drop');
['dragenter', 'dragover'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => { const f = e.dataTransfer.files[0]; if (f) loadFile(f); });
$('file').onchange = (e) => { if (e.target.files[0]) loadFile(e.target.files[0]); };
async function loadFile(file) { S.bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); S.img = toCanvas(S.bitmap); S.savedId = null; $('fName').value = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 40) || 'New frame'; run(); }
window.__loadBitmap = async (bmp, name) => { S.bitmap = bmp; S.img = toCanvas(bmp); if (name) $('fName').value = name; await run(); };

/* ---------- pipeline ---------- */
const opts = () => ({ sensitivity: +$('fSens').value, rimPct: +$('fRim').value, kind: $('fKind').value, lensMode: 'auto' });
const meas = () => ({ lensWidthMm: +$('fLens').value || 0, bridgeMm: +$('fBridge').value || 0, frameWidthMm: +$('fFrame').value || 0 });
const bopts = () => ({ name: $('fName').value, kind: $('fKind').value, lens: $('fLensType').value, texture: $('fTex').value, color: S.color, templeMm: +$('fTemple').value || 0 });
let timer; const later = () => { clearTimeout(timer); timer = setTimeout(run, 250); };
$('fColor').addEventListener('input', (e) => { S.color = e.target.value; later(); });
$('fColorAuto').onclick = () => { S.color = null; later(); };
['fSens', 'fRim', 'fKind', 'fLensType', 'fTex', 'fLens', 'fBridge', 'fTemple', 'fFrame'].forEach((id) => $(id).addEventListener('input', later));

async function run() {
  if (!S.img) return; const msgs = [];
  try {
    await new Promise((r) => setTimeout(r, 20));
    S.an = analyze(S.img, { ...opts(), warn: (m) => msgs.push(['w', m]) });
    S.tr = finalize(S.an, meas()); S.tr.warn.forEach((m) => msgs.push(['w', m]));
    const g = buildFromTrace(S.an, S.tr, bopts()); engine.setGlassesGroup(g, {});
    $('empty').hidden = true; $('rotBar').hidden = false; ['btnSave', 'btnGlb'].forEach((id) => ($('btnSave').disabled = $('btnGlb').disabled = false));
    if (!S.color) $('fColor').value = '#' + S.an.info.frameRgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
    const i = S.an.info; $('modeBadge').textContent = `${S.tr.widthCm * 10 | 0} mm · ${g.userData.kind} · ${i.mode === 'clear' ? 'clear lenses' : 'tinted lenses'}`;
    msgs.unshift(['', `Scale from ${S.tr.basis}. Detected ${g.userData.kind} frame, ${i.mode === 'clear' ? 'clear' : 'tinted'} lenses${g.userData.textured ? ', photo texture' : ''}.`]);
    drawViz();
  } catch (e) { console.error(e); msgs.push(['e', e.message || String(e)]); $('btnSave').disabled = $('btnGlb').disabled = true; }
  $('msgs').innerHTML = msgs.map(([c, t]) => `<div class="${c}"></div>`).join(''); [...$('msgs').children].forEach((el, i) => (el.textContent = msgs[i][1]));
}

function drawViz() {
  const { img, plate, outer, holes } = S.an, c = $('viz'); c.hidden = false; c.width = img.w; c.height = img.h; const x = c.getContext('2d');
  x.drawImage(img.canvas, 0, 0); const id = x.getImageData(0, 0, img.w, img.h);
  for (let i = 0; i < plate.length; i++) if (plate[i]) { id.data[i * 4] = id.data[i * 4] * 0.55 + 20; id.data[i * 4 + 1] = id.data[i * 4 + 1] * 0.55 + 110; id.data[i * 4 + 2] = id.data[i * 4 + 2] * 0.55 + 60; }
  x.putImageData(id, 0, 0);
  const path = (p, col) => { x.beginPath(); p.forEach(([a, b], k) => (k ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath(); x.strokeStyle = col; x.lineWidth = 2; x.stroke(); };
  path(outer, '#0b8f4d'); holes.forEach((h) => path(h, '#1f6fe5'));
}

/* ---------- pose slider ---------- */
$('rot').oninput = (e) => engine.setDemoPose((+e.target.value * Math.PI) / 180, 0.03, 0);
$('rotAuto').onclick = () => { $('rot').value = 0; engine.setDemoPose(0, 0, 0, true); };

/* ---------- output ---------- */
const slug = (s) => (s || 'frame').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'frame';
async function freshGroup() { return buildFromTrace(S.an, S.tr, bopts()); }
$('btnGlb').onclick = async () => {
  const blob = await exportGLB(await freshGroup()), a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = slug($('fName').value) + '.glb'; a.click();
  const entry = { id: slug($('fName').value), name: $('fName').value, glb: 'models/' + a.download, price: $('fPrice').value || undefined, fit: { y: 0, z: 0, scale: 1 }, colors: [{ id: 'default', name: 'Default', swatch: '#222' }] };
  console.info('catalogue entry for src/tryon/catalog.js:', JSON.stringify(entry));
};
$('btnSave').onclick = async () => {
  const g = await freshGroup(), blob = await exportGLB(g); let thumb = ''; try { thumb = makeThumbnailer()(await freshGroup()); } catch {}
  const id = S.savedId || slug($('fName').value) + '-' + Date.now().toString(36); S.savedId = id; const rgb = S.an.info.frameRgb.map(Math.round);
  await saveFrame({ id, name: $('fName').value, price: $('fPrice').value, glb: blob, thumb, fit: { y: 0, z: 0, scale: 1 }, swatch: `rgb(${rgb.join(',')})`, meta: g.userData });
  const a = $('btnLive'); a.href = 'index.html?lib=' + id; a.hidden = false; $('btnSave').textContent = 'Saved ✓'; setTimeout(() => ($('btnSave').textContent = 'Save to library'), 1800);
};
