# Glass Try-On — Web AR virtual try-on for eyewear

Live camera try-on in the browser (Three.js + MediaPipe Face Landmarker). Runs 100 % on-device — no video leaves the phone/laptop.
Ships with 5 procedural frame styles (22 colourways), a GLB loader for real client frames, photo upload, photo/video capture + share,
camera selection, and an embed SDK for Shopify, WooCommerce, Drupal, Squarespace or any page.

## Run it
```bash
npm install
npm run fetch-model      # downloads face_landmarker.task into public/models (once, needs normal internet)
npm run dev              # http://localhost:5173  (camera works on localhost)
npm run build            # -> dist/   (upload this folder to any static host)
```
* Camera needs **HTTPS** everywhere except `localhost`. To test on a phone: `npx localtunnel --port 5173` (or deploy `dist/`).
* If `public/models/face_landmarker.task` is missing the app falls back to Google's hosted copy — fine for demos, self-host for clients.
* `?debug=1` shows delegate (GPU/CPU), fps and inference ms. `?mode=demo` shows the mannequin preview (no camera).

## Why it looks real, and stays still
| Problem | What this project does |
|---|---|
| **Jitter** | Pose (position, rotation, scale) goes through a **One Euro filter** — heavy smoothing when still, light when moving — plus single-frame outlier rejection (tracking "pops"). Presets: *Extra smooth / Balanced / Fast* (UI selector). In a simulated 30 fps test with tracker noise, *Balanced* cut frame-to-frame jitter ~4× (0.52 → 0.13 cm, 1.6° → 0.46°) with no added error while moving. |
| **Glasses lag the face** | The video frame is drawn **inside the same WebGL canvas** and detection runs synchronously on that exact frame, so overlay and image can never be out of sync. |
| **Temples floating in front of the head** | Invisible **depth-only face mesh** (MediaPipe's canonical mesh) + a skull ellipsoid: the far temple disappears behind the face when the head turns. |
| **"Sticker" look** | **Soft contact shadows** on the skin (shadow-catcher on the face mesh), PBR materials (clear-coated acetate, brushed metal, tortoise texture), **real-scale frames** with face-form wrap and pantoscopic tilt, nose pads. |
| **Fake-looking lenses** | Lens = tint (absorbs) + reflections (add) with AR-coating sheen; mirror/gradient lens options. Custom shader patch keeps clear lenses clear. |
| **Wrong lighting** | **Light estimation from the live video** every ~120 ms: exposure, white balance and key-light direction follow the room. |
| **Misalignment on odd cameras** | **Self-calibration**: the canonical face is projected through the pose matrix and compared with detected landmarks; FOV is corrected if it disagrees (tested: recovers a deliberately wrong FOV). Matrix layout is also auto-checked. |
| **Camera quirks** | Constraint fallbacks (no hard min fps/size), front/back camera mirroring, camera picker, portrait phones, permission-denied messaging. |

Tuning knobs: `src/tryon/OneEuro.js` (`SMOOTHING`), `DEFAULT_ANCHOR` in `TryOnEngine.js` (where frames sit on the nose), `STYLES` in `glassesFactory.js`.

## Adding a client's frames (the paid part of the gig)
Model each frame in Blender from photos/blueprints, export **GLB**:
* Units **centimetres**, real size. Origin = **centre of the bridge, on the front plane**; front faces **+Z**, temples run to **−Z**, **+Y** up.
* Lens material named `lens` (or `glass`) — it is automatically replaced by the realistic lens shader; set its base colour to the tint and alpha to the darkness.
* Keep ≤ 30–50 k triangles, textures ≤ 2048 px, one material per part (frame / metal / lens). Fix per-model fit in the catalogue entry: `fit: { y, z, scale }`.
* Add to `src/tryon/catalog.js` (example is commented in the file), or pass `?glb=https://…/frame.glb&name=…&scale=1` for a one-off preview link.

## Integrations (`integrations/`)
All of them use `public/embed.js` (copied into `dist/`). Host `dist/` on HTTPS, then:
* **Any page / Squarespace** — `integrations/squarespace/code-block.html` (button + pop-up, or plain iframe). Demo: `dist/embed-demo.html`.
* **WooCommerce / WordPress** — `integrations/woocommerce/glass-tryon/` (plugin): copy `dist/` to its `app/` folder (or set the *App URL* in Settings → General), shortcode `[glass_tryon sku="aviator"]`, per-product GLB/style fields in the product's General tab, button after *Add to cart*.
* **Shopify** — `integrations/shopify/extensions/glass-tryon/` (theme app extension block). Product metafields `custom.tryon_glb` (file) / `custom.tryon_style`. Deploy with Shopify CLI (`shopify app deploy`).
* **Drupal** — `integrations/drupal/glass_tryon/` (block plugin). Put `dist/` in `/libraries/glass-tryon/`.
* **JS API** — `GlassesTryOn.open({sku,color,glb})`, `GlassesTryOn.mount(el, opts)` → `{select, capture, on}`; or raw `postMessage` (`tryon:select`, `tryon:capture`).

## Status — what was and wasn't verified
Verified (headless Chromium): rendering, occlusion at several head angles, materials/lighting, UI desktop+mobile, camera start with a fake device, constraint fallback, error states, face lost/reacquire, FOV self-calibration, capture, jitter numbers (simulation).
**Not verified here:** a real face through the real MediaPipe model — the build sandbox could not download `face_landmarker.task`. First thing to do on your machine: `npm run fetch-model && npm run dev?debug=1`, check the glasses sit on the nose and the HUD shows ~30 fps; if the vertical position is off, nudge `DEFAULT_ANCHOR` or use the Height/Depth sliders. The 5 built-in styles are procedural placeholders — client frames should be GLB scans/models.

## Roadmap (same engine)
* **Earrings** — anchor at the ear lobes in face space (x≈±7.7, y≈−1.5, z≈−3 cm) using the same rig + cranium occluder; add hair occlusion with MediaPipe ImageSegmenter.
* **Necklaces** — add PoseLandmarker (shoulders) + chin/neck anchor; occlude with a neck cylinder.
* Snapchat Lens Studio variant for clients who want a lens instead of Web AR.

Licences: three.js (MIT), MediaPipe Tasks + model (Apache-2.0).
