# Glass Try-On — Web AR virtual try-on for eyewear

Live camera try-on in the browser (Three.js + MediaPipe Face Landmarker). Runs 100 % on-device — no video leaves the phone/laptop.
Ships with 5 procedural frame styles (22 colourways), a GLB loader for real client frames, photo upload, photo/video capture + share,
camera selection, and an embed SDK for Shopify, WooCommerce, Drupal, Squarespace or any page.

## Run it
```bash
npm install
npm run fetch-model      # downloads face_landmarker.task into public/models (once, needs normal internet)
npm run dev              # http://localhost:5173  (camera works on localhost)
npm run build            # -> dist/v1 and dist/v2 (upload the edition you sell to any static host)
```
* Camera needs **HTTPS** everywhere except `localhost`. To test on a phone: `npx localtunnel --port 5173` (or deploy `dist/`).
* If `public/models/face_landmarker.task` is missing the app falls back to Google's hosted copy — fine for demos, self-host for clients.
* `?debug=1` shows delegate (GPU/CPU), fps and inference ms. `?mode=demo` shows the mannequin preview (no camera).


## Editions (one codebase, sold in tiers)
| Edition | Build | Contains |
|---|---|---|
| **v1** | `npm run build:v1` → `dist/v1` | Live try-on engine, built-in frames, GLB catalogue, embeds (Shopify / WooCommerce / Drupal / Squarespace) |
| **v2** | `npm run build:v2` → `dist/v2` | Everything in v1 **+ Frame Studio** (`generator.html`): photo → 3D frame → `.glb`, plus a browser-side frame library that feeds the try-on app |
| **v3** | *(next)* | v2 **+ CRM** (items, colourways, prices, publish to stores) replacing the browser library with a server API |

The edition is a build flag (`src/edition.js`), so a v1 client never receives Studio code. Dev: `npm run dev` runs everything; open `/generator.html`.

## Frame Studio (v2): photo → 3D glasses
Open `generator.html`, drop a **front photo** of the frame on a plain background. Everything runs in the browser (no server, no AI model, nothing uploaded):
1. Background model + threshold → frame mask; thin wire frames are auto-joined into one piece.
2. Lens detection — clear lenses = the enclosed holes; tinted lenses = found by colour difference vs the frame (falls back to a "rim thickness" estimate when frame and lens colours match).
3. Outlines are traced, smoothed, levelled (photo tilt removed) and scaled to **real millimetres** from what the client knows: *lens + bridge* (printed on the arm, e.g. `52□18-140`), or the total frame width (most exact).
4. The real outline is extruded (bevel, face-curve, pantoscopic tilt); metal frames get nose pads and thin profiles; temples are generated from the temple length; colour/finish and optional **photo texture** (tortoise etc.) are sampled from the photo.
5. Live preview on the mannequin (rotate slider), then **Save to library** (appears in the try-on app instantly, with thumbnail + price) or **Download .glb** (works with any v1 catalogue / embed).

Photo tips: whole frame visible with a margin, straight-on, even light, plain light background, frame in focus. Always enter the size numbers.
Limits (be upfront with clients): one front photo gives a **generic depth profile** (thickness/curvature are assumed, temples are generic), perspective-tilted or low-contrast photos (black frame on dark bg, glare) trace poorly — the tool warns, and sliders (*background sensitivity*, *rim thickness*) fix most cases. Highly sculpted frames still need a hand-modelled GLB.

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

## Latest behaviour changes
- Default tracking is **Extra smooth**.
- Phones: full-screen camera, zoom capped at ~1.15x so the face looks like a normal selfie.
- Photo + live: camera focal lengths and eye height are fitted to the detected face, so glasses auto-fit face size and sit on the eyes.
- **Skin glow** (toolbar sparkle button + slider): edge-preserving smoothing and brightening on skin only; glasses are not retouched.
- Temples no longer clipped by the head occluder; temple tips fade out behind the ear/hair.

## Update (stability + temples)
- Mobile camera always fills the whole screen (cover fit, centred); frames float at the bottom.
- Pose is filtered at the nose-bridge anchor (not the head pivot) with separate sideways/depth/rotation smoothing, so pads and bridge stay put and arms do not jerk.
- Temple arms draw before the face occluder, are hidden behind the head from the front, and end at the ear crease.
- Soft shadows are OFF by default (tick the box to enable).

## Update (selfie fit, temples, tested with a real model)
- Phones: canvas is the whole screen; the camera picture keeps its own framing (max ~6% zoom) and any leftover space is a soft mirrored/blurred extension. No face zoom.
- Glasses sit slightly lower and closer (FIT_DEFAULT y -0.45, z -0.75).
- Temple arms: the arm on the camera's side is never sliced by the head occluders; the far arm is hidden behind the head; facing the camera both hide. Arms end at the ear crease.
- Glasses keep their last pose for 0.6 s if tracking blinks (face very close / partly out of frame) instead of vanishing.
- Focal self-calibration is bounded to 0.8-1.4x of MediaPipe's assumed camera.

## Update (full screen, temple arms in live view)
- Phones: live AND still pictures always fill the whole screen (cover fit). Stills are panned so the face stays in view.
- Live arms: only the visible length is drawn. Facing the camera: tiny stub at the hinge; the arm on the camera's side grows as the head turns; the far arm stays a stub.
- Fixed: the near/far arm ordering was not being applied to the built-in catalogue glasses (only to Studio previews).
- Stills: glasses sit 0.5 cm further forward than live.
- "Extra smooth" is stronger again.

## Update (temple arms ported from OptimoSight/glass_tryon)
- Head depth-mask is now the reference's boxy skull super-ellipsoid + two ear ellipsoids (narrower than the arms, so the near arm is never clipped; the far arm hides behind the head; the earpiece hides behind the ear).
- Arms are widened by the shader to sit just outside the head (half temple width 127<->356 + 0.2 cm), then bend down behind the ear: visible from the front as thin lines beside the face, full length from the side. Same for live and stills.
- Removed my earlier near/far ordering, arm-length cutting and photo flare hacks.
- Built-in GLB arms (named temple/arm) get the same treatment; arms baked into other GLBs are not re-pathed.

## Update (arm hinge, straight arm, ear tip)
- The engine measures head width at arm height for every depth (face mesh + skull mask) and the arm shader pushes each arm out to exactly that clearance. The arm therefore starts at the hinge and leaves the face along one straight line (no curve, no gap).
- The earpiece drop is much smaller (0.85 cm instead of 2.2 cm), so the tip stays at the top of the ear instead of coming out of the middle of it.

## Necklaces (added)

Switch **Glasses | Necklaces** in the panel. Two designs ported from the reference repo (Emerald Pendant, Pearl Strand).

**Why it stays put:** the reference anchored the necklace to the *head* pose, so any head movement dragged it. Here it is anchored to the *body*:
- PoseLandmarker shoulders (11/12) give the notch position, body roll and distance (from shoulder width). Head movement does not affect them.
- If shoulders are out of frame (close selfie) it falls back to the chin from the face landmarks.
- Heavy One-Euro filtering (`NeckTracker.js`), plus a depth-only neck cylinder so the back of the chain hides behind the neck.
- Tunables: `SHOULDER_CM`, `K_UP`, `K_CHIN` in `NeckTracker.js`. Size/Height/Depth sliders adjust the necklace in this mode.

Body model: put `pose_landmarker_lite.task` in `public/models/` (optional; falls back to Google's CDN, like the face model).
Not yet tested on a real phone with live movement.

### Necklace realism update
Five designs modelled on real jewellery photos: Emerald Halo, Baguette Halo, Cabochon Emerald, Emerald Solitaire, Pearl Strand.
- Real chain (instanced cable links / ball beads), V-shaped drape that hugs the neck, rises along its sides and goes behind it.
- Faceted emerald-cut stones, diamond halos, bezels and bails.
- Soft contact shadow under chain/pendant follows the "Soft shadows on skin" tick-box (off by default).
- Photos with no face or shoulders (cropped product shots): drag to place, scroll / pinch to resize.

### Temple arms: straight rod
Arms are now one dead-straight rod from the hinge to the ear. A single linear splay (computed per face from the head width and skull) keeps them clear of the head; no bends or hook. Necklaces are paused (tab hidden; code kept in `necklace.js` / `NeckTracker.js`).

### Fit update
- Default size is now 1.0 (was 0.92).
- New frame **Bold Wide-Arm** (wide acetate temple arms).
- Arm tips are pinned to the ear fold: Size / Height / Depth move the frame and the arm pivots at the hinge (shader `tR` / `tOff`, reference fit `TIP_REF` in `TryOnEngine.js`).

### Arm tips on the ear fold (perspective fix)
The assumed 63 degree selfie lens exaggerated perspective: arms running 13 cm back converged and sloped into the middle of the ear. Now the head is placed `TELE` (2.2) times further away with a `TELE` times longer focal length (`TryOnEngine.js`): same glasses size/position at the bridge, much less perspective, so arms run level and end on the top ear fold (live and still). Arms are also dead level (no downward tilt).

### Ear fold (second pass)
The pinna (ear) depth masks sat ~1 cm forward of real ears and cut the arm off part-way across the ear, and the arm ran at pupil height. Pinna masks removed (skull mask kept); arms are 14.8 cm, rise 0.7 cm toward the ear top, and end at the rear of the ear fold.

## Temple arm = ear-anchored path (ported from OptimoSight/glass_tryon)
The arm is a straight rod that the shader bends along a 6-point path: hinge -> eased points -> **bend point on the ear top** -> earpiece dropping behind the ear.
Ear anchors (tragion / ear top, scaled by face width, 234<->454) live in the head frame, so Size / Height / Depth only tilt the arm; the tip stays on the ear fold.
A clearance pass keeps the path outside the face/skull; tragion-relative pinna masks hide the earpiece behind the ear. See `_updateArms()` in `TryOnEngine.js` and `fadeTemple()` in `materials.js`.

### Arm tip + far arm
The arm tip fades out over its last ~25% so it tucks behind the ear instead of ending as a visible stub. The arm on the far side of the head (from the pose yaw) is pulled inside the skull/face, so it is hidden when the face turns and never appears to come from the eye.

Arm length: ends ~1.2 cm in front of the previous anchor and ~0.3 cm higher, fade starts at 60% of the arm, so the tip finishes above the ear front instead of crossing mid-ear.

### Side-view fixes
- Telephoto trick (TELE) removed: it made the frame's perspective differ from the real camera, so the far lens/bridge drifted away from the face when the head turned. Arms no longer need it because their path is anchored in the head frame.
- Far-side arm fades out completely (not just pulled inside the head), so it can never show through the far lens or look like it comes from the eye.
- Fit & quality sliders (Size/Height/Depth) were broken by an unbound `engine.setFit` call in `main.js`; fixed.

## Catalogue + Frame Studio updates
- 6 new built-in frames: Club Browline, Heritage Panto, Scholar Round, Geo Octagon, Diva Oversized, Slim Oval (12 total).
- Frames saved from the Frame Studio now sit after the built-in ones, are never auto-selected, and have a ✕ button to remove them from the browser library.
- Photo→3D colour calibration: albedo is scaled (0.6 linear) and clear-coat reduced so the 3D frame renders in the photo's colour (measured within ~8% on test frames). New "Frame colour" picker (+ "Auto from photo") in the Studio to correct it by hand.

## Default fit: still photo vs live camera
Edit the two objects at the top of `src/tryon/TryOnEngine.js`:
```js
export const FIT_PHOTO = { scale: 1.0, y: -0.40, z: -0.70 };   // still picture
export const FIT_LIVE  = { scale: 1.0, y:  0.30, z: -0.70 };   // live camera
```
The engine applies the right one whenever a photo is loaded or the camera starts, and the Size/Height/Depth sliders follow it. Live camera also resets any hardware zoom to the widest selfie view.

## Phones, live camera: no zoom
`MOBILE_LIVE = 'whole'` (top of `TryOnEngine.js`): the camera's whole 3:4 picture is shown un-cropped, mirrored like the selfie camera, and a blurred copy of the same camera fills the rest of the screen. Set it to `'cover'` to go back to cropping the picture to fill the screen (zooms in).

## Phones: clean picture
The camera / photo fills the whole screen. Nothing floats over it: brand + status are hidden, and the toolbar (glow, record, shutter, share) sits inside the bottom frame sheet. `MOBILE_LIVE = 'cover'`: the camera is requested at its full 3:4 view and sized to the area above the bottom sheet (no zoom), with a blurred filler under the sheet; `'whole'` is the un-cropped blurred-fill variant. Phone-only live fit defaults live in `FIT_LIVE_MOBILE` (desktop uses `FIT_LIVE`).

## Demo shop (for gig videos / client demos)
`public/demo-shop/index.html` is a small fake store ("Demo Optics") whose **Try on virtually** buttons use the real embed script (`../embed.js`).
After `npm run build` + deploy it lives at `https://YOUR-HOST/demo-shop/`. Record it on your phone: tap a product's Try on virtually -> the
live try-on opens full screen -> close (x) -> Add to cart. On phones (<=640px) `embed.js` now opens the pop-up full screen with the normal phone layout (`phone=1`).
