/*!
 * Liquid Glass refraction (vanilla JS port of liquid-glass.directive.ts from
 * https://github.com/stormaref/LiquidGlassSkill).
 *
 * The refraction field is a port of the fragment shader in liquid-glass-js
 * (https://github.com/dashersw/liquid-glass-js) - Copyright (c) 2025 Armagan
 * Amcalar, MIT. Permission is hereby granted, free of charge, to any person
 * obtaining a copy of that software to deal in it without restriction,
 * provided this notice travels with it; it is provided "as is", without
 * warranty of any kind. Keep this header on any copy or port.
 *
 * Chromium only (SVG-referenced backdrop-filter). Elsewhere this script does
 * nothing and the CSS blur fallback stays in effect.
 */
(function () {
  'use strict';
  var SELECTOR = '.traj-card, .pj-card, .ct-card, .edu-card, .modal';
  var PRESET = { edgeIntensity: 0.015, rimIntensity: 0.028, baseIntensity: 0.05, edgeDistance: 0.5, rimDistance: 1.7, baseDistance: 0.2, cornerBoost: 0.06, rippleEffect: 0.26, blurRadius: 2, warp: false };
  var SUPERSAMPLE = 2, MAX_MAP_EDGE = 1400, BLUR_STD_PER_RADIUS = 0.35;
  var SVG_NS = 'http://www.w3.org/2000/svg';

  function supported() {
    var brands = navigator.userAgentData && navigator.userAgentData.brands;
    if (brands) return brands.some(function (b) { return /Chromium|Google Chrome|Microsoft Edge/i.test(b.brand); });
    return /Chrome\//.test(navigator.userAgent);
  }
  if (!supported()) return;

  var filters = new Map(), defs = null, nextId = 0;

  function clampByte(v) { return Math.max(0, Math.min(255, Math.round(v))); }
  function resolveRadius(computed, w, h) {
    var v = parseFloat(computed) || 0;
    return String(computed).trim().slice(-1) === '%' ? (v / 100) * Math.min(w, h) : v;
  }

  function buildMap(w, h, radius, pageW, pageH, cfg) {
    var ss = Math.max(0.25, Math.min(SUPERSAMPLE, MAX_MAP_EDGE / Math.max(w, h)));
    var bw = Math.max(1, Math.round(w * ss)), bh = Math.max(1, Math.round(h * ss));
    var r = radius * ss, minDim = Math.min(w, h);
    var dx = new Float32Array(bw * bh), dy = new Float32Array(bw * bh), maxAbs = 0;
    for (var py = 0; py < bh; py++) {
      for (var px = 0; px < bw; px++) {
        var cx = (px + 0.5) / bw, cy = (py + 0.5) / bh;
        var tx = Math.abs(px + 0.5 - bw / 2) - (bw / 2 - r);
        var ty = Math.abs(py + 0.5 - bh / 2) - (bh / 2 - r);
        var outside = Math.hypot(Math.max(tx, 0), Math.max(ty, 0));
        var inside = Math.min(Math.max(tx, ty), 0);
        var distPx = Math.max(-(outside + inside - r), 0) / ss;
        var edgeFall = Math.exp(-distPx * cfg.edgeDistance);
        var rimFall = Math.exp(-distPx * cfg.rimDistance);
        var baseFall = 1 - Math.exp(-distPx * cfg.baseDistance);
        var total = (cfg.warp ? baseFall * cfg.baseIntensity : 0) + edgeFall * cfg.edgeIntensity + rimFall * cfg.rimIntensity;
        var nx = cx - 0.5, ny = cy - 0.5, len = Math.hypot(nx, ny);
        if (len > 0) { nx /= len; ny /= len; }
        var cornerNorm = Math.max(Math.min(cx, 1 - cx), Math.min(cy, 1 - cy)) * minDim;
        var corner = Math.exp(-cornerNorm * 0.3) * cfg.cornerBoost;
        var ripple = Math.sin((distPx / minDim) * 25) * cfg.rippleEffect * rimFall;
        var fx = (nx * (total + corner) - ny * ripple) * pageW;
        var fy = (ny * (total + corner) + nx * ripple) * pageH;
        var i = py * bw + px;
        dx[i] = fx; dy[i] = fy;
        maxAbs = Math.max(maxAbs, Math.abs(fx), Math.abs(fy));
      }
    }
    var scale = Math.max(maxAbs * 2, 1e-4);
    var bias = scale * (128 / 255 - 0.5);
    var canvas = document.createElement('canvas');
    canvas.width = bw; canvas.height = bh;
    var ctx = canvas.getContext('2d');
    var image = ctx.createImageData(bw, bh), data = image.data;
    for (var k = 0; k < bw * bh; k++) {
      data[k * 4] = clampByte(255 * (0.5 + (dx[k] - bias) / scale));
      data[k * 4 + 1] = clampByte(255 * (0.5 + (dy[k] - bias) / scale));
      data[k * 4 + 2] = 128; data[k * 4 + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    return { mapUrl: canvas.toDataURL('image/png'), scale: scale };
  }

  function ensureDefs() {
    if (!defs || !defs.isConnected) {
      var svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
      svg.style.position = 'fixed'; svg.setAttribute('aria-hidden', 'true');
      svg.appendChild(document.createElementNS(SVG_NS, 'defs'));
      document.body.appendChild(svg);
      defs = svg;
    }
    return defs;
  }

  function acquire(key, w, h, radius, pageW, pageH, cfg) {
    var entry = filters.get(key);
    if (entry && entry.node.isConnected) { entry.refs++; return entry; }
    if (entry) filters.delete(key);
    var built = buildMap(w, h, radius, pageW, pageH, cfg);
    var id = 'liquid-glass-' + (nextId++);
    var filter = document.createElementNS(SVG_NS, 'filter');
    filter.setAttribute('id', id);
    var marginPx = built.scale / 2 + 3 * cfg.blurRadius * BLUR_STD_PER_RADIUS;
    var mx = (marginPx / w) * 100, my = (marginPx / h) * 100;
    filter.setAttribute('x', -mx + '%'); filter.setAttribute('y', -my + '%');
    filter.setAttribute('width', (100 + 2 * mx) + '%'); filter.setAttribute('height', (100 + 2 * my) + '%');
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    var feImage = document.createElementNS(SVG_NS, 'feImage');
    feImage.setAttribute('href', built.mapUrl);
    feImage.setAttribute('x', '0'); feImage.setAttribute('y', '0');
    feImage.setAttribute('width', String(w)); feImage.setAttribute('height', String(h));
    feImage.setAttribute('preserveAspectRatio', 'none'); feImage.setAttribute('result', 'map');
    var feDisp = document.createElementNS(SVG_NS, 'feDisplacementMap');
    feDisp.setAttribute('in', 'SourceGraphic'); feDisp.setAttribute('in2', 'map');
    feDisp.setAttribute('scale', String(built.scale));
    feDisp.setAttribute('xChannelSelector', 'R'); feDisp.setAttribute('yChannelSelector', 'G');
    feDisp.setAttribute('result', 'displaced');
    var feBlur = document.createElementNS(SVG_NS, 'feGaussianBlur');
    feBlur.setAttribute('in', 'displaced');
    feBlur.setAttribute('stdDeviation', String(cfg.blurRadius * BLUR_STD_PER_RADIUS));
    filter.appendChild(feImage); filter.appendChild(feDisp); filter.appendChild(feBlur);
    ensureDefs().querySelector('defs').appendChild(filter);
    entry = { id: id, node: filter, refs: 1 };
    filters.set(key, entry);
    return entry;
  }

  function attach(host) {
    if (host.__lg) return;
    var state = host.__lg = { key: null, raf: 0, timer: 0 };
    function release() {
      if (!state.key) return;
      var e = filters.get(state.key); state.key = null;
      if (e && --e.refs <= 0) { filters.delete(e.key || ''); e.node.remove(); for (var [k, v] of filters) if (v === e) filters.delete(k); }
    }
    function rebuild() {
      var w = Math.round(host.offsetWidth), h = Math.round(host.offsetHeight);
      if (w < 2 || h < 2) return;
      var radius = Math.min(resolveRadius(getComputedStyle(host).borderTopLeftRadius, w, h), Math.min(w, h) / 2);
      var pageW = window.innerWidth, pageH = window.innerHeight;
      var key = [w, h, radius, pageW, pageH].join('|');
      if (key === state.key) return;
      release();
      var entry = acquire(key, w, h, radius, pageW, pageH, PRESET);
      state.key = key;
      host.style.backdropFilter = 'url(#' + entry.id + ')';
    }
    function schedule() { cancelAnimationFrame(state.raf); state.raf = requestAnimationFrame(rebuild); }
    new ResizeObserver(schedule).observe(host);
    window.addEventListener('resize', function () { clearTimeout(state.timer); state.timer = setTimeout(schedule, 180); }, { passive: true });
    schedule();
  }

  function scan(root) {
    if (root.nodeType !== 1) return;
    if (root.matches && root.matches(SELECTOR)) attach(root);
    root.querySelectorAll && root.querySelectorAll(SELECTOR).forEach(attach);
  }
  function start() {
    scan(document.body);
    new MutationObserver(function (muts) {
      muts.forEach(function (m) { m.addedNodes.forEach(scan); });
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
