/*! Glass Try-On embed SDK — drop-in for Shopify, WooCommerce, Drupal, Squarespace, or any HTML page.
 *  <script src="https://YOUR-HOST/tryon/embed.js" defer></script>
 *  <button data-tryon-sku="aviator" data-tryon-color="gold-g15">Try on</button>
 *  <div data-tryon-inline data-tryon-glb="https://cdn.example.com/frame.glb" style="height:520px"></div>
 */
(function (w, d) {
  var script = d.currentScript || d.querySelector('script[src*="embed.js"]');
  var BASE = new URL('.', script.src).href;
  function url(o) {
    var q = new URLSearchParams({ embed: '1' });
    ['sku', 'color', 'glb', 'name', 'scale', 'y', 'z', 'theme', 'ui', 'phone'].forEach(function (k) { if (o[k] != null && o[k] !== '') q.set(k, o[k]); });
    if (o.autostart !== false) q.set('autostart', '1');
    return (o.base || BASE) + 'index.html?' + q.toString();
  }
  function frame(o) {
    var f = d.createElement('iframe');
    f.src = url(o); f.title = 'Virtual try-on'; f.allow = 'camera; fullscreen; autoplay'; f.loading = 'lazy';
    f.style.cssText = 'border:0;width:100%;height:100%;display:block;background:#15161a;border-radius:' + (o.phone ? '0' : (o.radius == null ? '12px' : o.radius));
    return f;
  }
  function controller(f) {
    var listeners = {}, pending = [];
    w.addEventListener('message', function (e) {
      if (e.source !== f.contentWindow || !e.data || e.data.source !== 'glass-tryon') return;
      (listeners[e.data.type] || []).forEach(function (fn) { fn(e.data); });
      if (e.data.type === 'tryon:captured') { pending.splice(0).forEach(function (r) { r(e.data.dataUrl); }); }
    });
    var send = function (m) { f.contentWindow && f.contentWindow.postMessage(m, '*'); };
    return {
      select: function (sku, color) { send({ type: 'tryon:select', sku: sku, color: color }); },
      selectGlb: function (glb, name, fit) { send({ type: 'tryon:select', glb: glb, name: name, fit: fit }); },
      capture: function () { return new Promise(function (r) { pending.push(r); send({ type: 'tryon:capture' }); }); },
      on: function (type, fn) { (listeners['tryon:' + type] = listeners['tryon:' + type] || []).push(fn); },
      iframe: f,
    };
  }
  var TryOn = {
    mount: function (el, o) { o = o || {}; el.innerHTML = ''; var f = frame(o); el.appendChild(f); return controller(f); },
    open: function (o) {
      o = o || {}; var ph = w.matchMedia && w.matchMedia('(max-width: 640px)').matches; if (ph) o.phone = '1';
      var ov = d.createElement('div');
      ov.style.cssText = 'position:fixed;top:0;left:0;width:' + (ph ? '100vw' : '100%') + ';height:100%;z-index:2147483000;background:rgba(10,10,14,.72);display:flex;align-items:center;justify-content:center;padding:' + (ph ? '0' : 'max(12px,env(safe-area-inset-top)) 12px') + '';
      var box = d.createElement('div'); box.style.cssText = ph ? 'position:relative;width:100%;height:100%;overflow:hidden;background:#000' : 'position:relative;width:min(1080px,100%);height:min(760px,100%);border-radius:16px;overflow:hidden;box-shadow:0 30px 80px rgba(0,0,0,.5)';
      var x = d.createElement('button'); x.textContent = '×'; x.setAttribute('aria-label', 'Close try-on');
      x.style.cssText = 'position:absolute;top:' + (ph ? 'calc(env(safe-area-inset-top) + 10px)' : '10px') + ';right:10px;z-index:2;width:36px;height:36px;border-radius:50%;border:0;background:rgba(0,0,0,.55);color:#fff;font-size:22px;line-height:1;cursor:pointer';
      var f = frame(o); box.appendChild(f); box.appendChild(x); ov.appendChild(box); d.body.appendChild(ov);
      var close = function () { ov.remove(); d.removeEventListener('keydown', esc); }, esc = function (e) { if (e.key === 'Escape') close(); };
      x.onclick = close; ov.addEventListener('click', function (e) { if (e.target === ov) close(); }); d.addEventListener('keydown', esc);
      return controller(f);
    },
    auto: function () {
      d.querySelectorAll('[data-tryon-sku],[data-tryon-glb],[data-tryon-inline]').forEach(function (el) {
        if (el.__tryon) return; el.__tryon = 1;
        var ds = el.dataset, o = { sku: ds.tryonSku, color: ds.tryonColor, glb: ds.tryonGlb, name: ds.tryonName, scale: ds.tryonScale, theme: ds.tryonTheme, base: ds.tryonBase };
        if (el.hasAttribute('data-tryon-inline')) { if (!el.style.height) el.style.height = '520px'; TryOn.mount(el, o); }
        else el.addEventListener('click', function (e) { e.preventDefault(); TryOn.open(o); });
      });
    },
  };
  w.GlassesTryOn = TryOn;
  d.readyState === 'loading' ? d.addEventListener('DOMContentLoaded', TryOn.auto) : TryOn.auto();
})(window, document);
