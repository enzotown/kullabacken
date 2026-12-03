/* Kotten – Skolappar's mascot, the official picture (https://www.skolappar.org/kotten/).
   The SVG files live in this app's own kotten/ folder (never fetched from the web);
   default kotten/hej-utan.svg. viewBox 0 0 120 120: body centre (60, 60), feet on y = 112.
   Use: KOTTEN.draw(ctx, cx, cy, size, {mood})        // size = width = height of the 120 box
        KOTTEN.drawAtFeet(ctx, x, y, width, {mood})   // feet on (x, y)
   mood (optional): hej, vantar, granskar, godkand, jublar, gillar, forsok, sover, each also
   with -utan (no sign). Its file must be in kotten/ too; until it has loaded, or when it is
   missing, the default is drawn. wave is accepted and ignored (the picture has no arm to move).
   Calls made before the picture has loaded are drawn once it has (with the transform and
   alpha they had), so a canvas drawn only once still gets Kotten. */
(function () {
  'use strict';
  var MOODS = ['hej', 'vantar', 'granskar', 'godkand', 'jublar', 'gillar', 'forsok', 'sover'];
  var DEFAULT = 'hej-utan';
  var base = 'kotten/';
  try {
    var me = document.currentScript && document.currentScript.src;
    if (me) base = new URL('kotten/', me).href;
  } catch (e) { /* keep the relative folder */ }

  var pics = {};
  var waiting = [];

  /* Only the newest frame's calls per canvas: an app that redraws every frame must not get
     a pile of old positions at once. */
  function replay() {
    var w = waiting, last = new Map(); waiting = [];
    for (var i = 0; i < w.length; i++) last.set(w[i].ctx, Math.max(last.get(w[i].ctx) || 0, w[i].t));
    for (var j = 0; j < w.length; j++) {
      var c = w[j], ctx = c.ctx;
      if (c.t < last.get(ctx) - 30) continue;
      try {
        ctx.save();
        ctx.setTransform(c.m); ctx.globalAlpha = c.a;
        put(ctx, c.cx, c.cy, c.size, c.opt);
        ctx.restore();
      } catch (e) { /* the canvas may be gone */ }
    }
  }

  /* Some browsers cannot draw an SVG without width/height on a canvas. Then the same file is
     read again with a size added and drawn from a blob. */
  function sized(p) {
    if (p.retried || typeof fetch !== 'function') { p.broken = true; return; }
    p.retried = true; p.ready = false;
    fetch(p.url).then(function (r) { return r.text(); }).then(function (t) {
      t = t.replace(/<svg\b/, '<svg width="240" height="240"');
      var img = new Image();
      img.onload = function () { p.img = img; p.ready = true; replay(); };
      img.onerror = function () { p.broken = true; };
      img.src = URL.createObjectURL(new Blob([t], { type: 'image/svg+xml' }));
    }).catch(function () { p.broken = true; });
  }

  function load(name) {
    var p = pics[name];
    if (p) return p;
    p = pics[name] = { url: base + name + '.svg', img: new Image(), ready: false, broken: false };
    p.img.decoding = 'async';
    p.img.onload = function () { p.ready = true; if (name === DEFAULT) replay(); };
    p.img.onerror = function () { p.broken = true; };
    p.img.src = p.url;
    return p;
  }

  function pick(mood) {
    if (mood && typeof mood === 'string') {
      var m = mood.replace(/-utan$/, '');
      if (MOODS.indexOf(m) >= 0 && mood !== DEFAULT) {
        var p = load(mood);
        if (p.ready) return p;
      }
    }
    return load(DEFAULT);
  }

  function put(ctx, cx, cy, size, opt) {
    var p = pick(opt && opt.mood);
    if (!p.ready) return false;
    try {
      ctx.drawImage(p.img, cx - size / 2, cy - size / 2, size, size);
      return true;
    } catch (e) {
      sized(p);
      return false;
    }
  }

  function draw(ctx, cx, cy, size, opt) {
    if (!(size > 0)) return;
    if (put(ctx, cx, cy, size, opt)) return;
    if (!ctx.getTransform) return;
    if (waiting.length >= 200) waiting.splice(0, 100);
    waiting.push({ ctx: ctx, cx: cx, cy: cy, size: size, opt: opt, m: ctx.getTransform(),
      a: ctx.globalAlpha, t: Date.now() });
  }

  /* The figure is 105 units tall (7..112) in a 120 box; the feet are on y = 112.
     drawAtFeet puts them on (x, y) with the given width in px. */
  function drawAtFeet(ctx, x, y, width, opt) {
    var s = width / 120;
    draw(ctx, x, y - (112 - 60) * s, width, opt);
  }

  load(DEFAULT);
  window.KOTTEN = { draw: draw, drawAtFeet: drawAtFeet, preload: load };
})();
