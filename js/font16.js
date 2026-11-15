/* =============================================================
   font16.js — 16 × 16 点阵字模（Unifont，运行时栅格化）
   -------------------------------------------------------------
   字模来自 fonts/ 里的 unifont OTF：unifont 本身就是 16 像素网格设计，
   在 64 倍画布（16px × 4 超采样）上绘制时，每个「字库像素」正好覆盖
   4 × 4 个采样点，块平均后阈值判断即可 1:1 还原成 16 × 16 点阵。

   · glyph(ch)     单个字符 → { w, bits }，w 取字体的字符步进（8 或 16）
   · strip(text)   一段已排好视觉序的文本（用于阿拉伯文连字）→ { w, bits }
   · setFamily()   切换地区字形时清缓存并重算基线
   ============================================================= */
(function (global) {
  'use strict';

  var SS = 4;                 /* 超采样倍数 */
  var CELL_H = 16;            /* 点阵高度 */
  var THRESHOLD = 0.30;       /* 灰度阈值 */
  var MAX_W = 16;             /* 单个字形最多占 16 列 */

  var FALLBACK = '"SimSun","NSimSun","宋体","Songti SC","Noto Serif CJK SC",serif';

  var family = FALLBACK;
  var ascentPx = 14 * SS;     /* 基线的纵向位置（超采样画布像素） */
  var fineOffset = 0;         /* 基线微调，单位：点阵像素（仅调试用） */
  var cache = Object.create(null);

  var buf = null, bufCtx = null;
  var mBuf = null, mCtx = null;

  function fontSpec() {
    return (CELL_H * SS) + 'px ' + family;
  }

  function metricsCtx() {
    if (!mBuf) {
      mBuf = document.createElement('canvas');
      mBuf.width = 64;
      mBuf.height = 64;
      mCtx = mBuf.getContext('2d');
    }
    mCtx.font = fontSpec();
    return mCtx;
  }

  function recomputeMetrics() {
    var g = metricsCtx();
    var m = g.measureText('国');
    var a = m.fontBoundingBoxAscent;

    if (!a || !isFinite(a) || a <= 0) {
      a = (CELL_H * SS) * 0.875;
    }
    a = Math.round(a);

    var hi = CELL_H * SS - 2 * SS;   /* 至少留 2 个像素给下伸部 */
    var lo = 8 * SS;
    if (a > hi) { a = hi; }
    if (a < lo) { a = lo; }

    ascentPx = a;
  }

  function getCtx(w, h) {
    if (!buf) {
      buf = document.createElement('canvas');
      bufCtx = buf.getContext('2d', { willReadFrequently: true });
    }
    if (buf.width !== w) { buf.width = w; }
    if (buf.height !== h) { buf.height = h; }
    bufCtx.clearRect(0, 0, w, h);
    return bufCtx;
  }

  /* 超采样灰度图 → 0/1 点阵 */
  function sampleInto(img, bw, W, threshold, out) {
    var area = SS * SS * 255;
    var count = 0;

    for (var y = 0; y < CELL_H; y++) {
      for (var x = 0; x < W; x++) {
        var sum = 0;
        for (var sy = 0; sy < SS; sy++) {
          var base = ((y * SS + sy) * bw + x * SS) * 4;
          for (var sx = 0; sx < SS; sx++) {
            sum += img[base + sx * 4 + 3];
          }
        }
        if (sum / area >= threshold) {
          out[y * W + x] = 1;
          count++;
        }
      }
    }
    return count;
  }

  function charWidth(ch) {
    var g = metricsCtx();
    /* measureText 返回的是超采样画布像素，除以 SS 换算成点阵列数 */
    var adv = Math.round(g.measureText(ch).width / SS);
    if (!isFinite(adv) || adv <= 0) { return 0; }
    if (adv > MAX_W) { return MAX_W; }
    return adv;
  }

  function rasterize(ch) {
    var W = charWidth(ch);
    if (W === 0) { return { w: 0, bits: new Uint8Array(0) }; }

    var bw = W * SS;
    var bh = CELL_H * SS;
    var g = getCtx(bw, bh);

    g.fillStyle = '#ffffff';
    g.font = fontSpec();
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.fillText(ch, 0, ascentPx + fineOffset * SS);

    var img = g.getImageData(0, 0, bw, bh).data;
    var bits = new Uint8Array(W * CELL_H);
    var count = sampleInto(img, bw, W, THRESHOLD, bits);

    if (count === 0) {
      bits = new Uint8Array(W * CELL_H);
      sampleInto(img, bw, W, THRESHOLD * 0.45, bits);
    }

    return { w: W, bits: bits };
  }

  function glyph(ch) {
    var hit = cache[ch];
    if (hit) { return hit; }
    var g = rasterize(ch);
    cache[ch] = g;
    return g;
  }

  /* 一段文本整体栅格化（已按视觉顺序排好），用于阿拉伯文连字。
     逐字定位绘制：不依赖 canvas 的 bidi 处理，避免整串被再次反转。 */
  function strip(text) {
    var chars = Array.from(String(text));
    var g = metricsCtx();
    var advances = [];
    var total = 0;
    var i;

    for (i = 0; i < chars.length; i++) {
      var adv = Math.round(g.measureText(chars[i]).width / SS);
      if (!isFinite(adv) || adv < 0) { adv = 0; }
      if (adv > 32) { adv = 32; }   /* 连字可能占两格，放宽上限 */
      advances.push(adv);
      total += adv;
    }

    if (total <= 0) { return { w: 0, bits: new Uint8Array(0) }; }

    var W = Math.min(total, 240);
    var bw = W * SS;
    var bh = CELL_H * SS;
    var c = getCtx(bw, bh);

    c.fillStyle = '#ffffff';
    c.font = fontSpec();
    c.textAlign = 'left';
    c.textBaseline = 'alphabetic';

    var x = 0;
    for (i = 0; i < chars.length; i++) {
      if (x >= W) { break; }
      c.fillText(chars[i], x * SS, ascentPx + fineOffset * SS);
      x += advances[i];
    }

    var img = c.getImageData(0, 0, bw, bh).data;
    var bits = new Uint8Array(W * CELL_H);
    sampleInto(img, bw, W, THRESHOLD * 0.8, bits);

    return { w: W, bits: bits };
  }

  function setFamily(stack) {
    var next = stack || FALLBACK;
    if (next === family) { return false; }
    family = next;
    cache = Object.create(null);
    recomputeMetrics();
    return true;
  }

  function refresh() {
    cache = Object.create(null);
    recomputeMetrics();
  }

  function setFineOffset(n) {
    fineOffset = Math.max(-6, Math.min(6, Math.round(Number(n) || 0)));
    cache = Object.create(null);
  }

  recomputeMetrics();

  global.LEDFont = {
    height: CELL_H,
    threshold: THRESHOLD,
    setFamily: setFamily,
    refresh: refresh,
    family: function () { return family; },
    glyph: glyph,
    strip: strip,
    charWidth: charWidth,
    setFineOffset: setFineOffset,
    fineOffset: function () { return fineOffset; },
    metrics: function () { return { ascent: ascentPx, font: fontSpec() }; }
  };
})(window);
