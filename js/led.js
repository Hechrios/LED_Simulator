/* =============================================================
   led.js — LED 点阵屏渲染器
   -------------------------------------------------------------
   负责：按整数倍缩放绘制「发光圆点矩阵」、底部熄灭点阵网格、
        横向滚动取列、纵向跳跃位移。
   画布内所有坐标都以「点」为单位，绘制时乘以整数缩放倍率。
   ============================================================= */
(function (global) {
  'use strict';

  function roundRect(ctx, x, y, w, h, r) {
    if (r <= 0.05) {
      ctx.rect(x, y, w, h);
      return;
    }
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  /* 圆点相对格子中心的内缩量：熄灭点与点亮必须用同一个值，否则会错位 */
  function insetFor(S) {
    return S >= 4 ? Math.max(1, S * 0.13) : 0;
  }

  function Screen(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.rows = 16;
    this.cols = 136;
    this.scale = 6;
    this.dpr = 1;
    this.cssW = 0;
    this.cssH = 0;
    this.color = '#ff2d1a';
    this.grid = null;
    this.ready = false;
  }

  Screen.prototype.setColor = function (hex) {
    this.color = hex;
    this.buildGrid();
  };

  /* 熄灭点阵：低亮度底纹，让 LED 屏看起来像真的点阵面板 */
  Screen.prototype.buildGrid = function () {
    var S = this.scale;
    var cols = this.cols;
    var rows = this.rows;
    var dpr = this.dpr || 1;
    var w = cols * S;
    var h = rows * S;

    var c = document.createElement('canvas');
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    var g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    g.fillStyle = '#050505';
    g.fillRect(0, 0, w, h);

    /* 倍率太小时不要留缝，否则整块屏会碎成点 */
    var inset = insetFor(S);
    var size = Math.max(1, S - inset * 2);

    /* 熄灭点：中性灰，像真实点阵屏的暗点，不随文字颜色变化 */
    g.globalAlpha = 0.24;
    g.fillStyle = '#8fa2a8';
    for (var x = 0; x < cols; x++) {
      var px = x * S + inset;
      for (var y = 0; y < rows; y++) {
        g.fillRect(px, y * S + inset, size, size);
      }
    }
    g.globalAlpha = 1;

    this.grid = c;
  };

  /* 依据可用空间计算整数倍率并重建画布（backing store 按 DPR 放大，保持点阵锐利） */
  Screen.prototype.setSize = function (cols, maxW, maxH) {
    cols = Math.max(2, Math.round(cols));

    var s = Math.floor(Math.min(maxW / cols, maxH / this.rows));
    if (!isFinite(s)) { s = 4; }
    s = Math.max(1, Math.min(s, 64));

    var dpr = window.devicePixelRatio || 1;
    if (dpr < 1) { dpr = 1; }
    if (dpr > 3) { dpr = 3; }

    /* 画布像素总量上限：全屏时倍率会很大，4K / 高分屏上不设上限会吃爆显存。
       超预算就逐级降倍率，直到落回可接受范围。 */
    var budget = 8 * 1024 * 1024;
    while (s > 1 && cols * s * dpr * this.rows * s * dpr > budget) { s -= 1; }

    /* 尺寸没变就什么都不做，避免重复重置画布导致闪烁 */
    if (this.ready && this.cols === cols && this.scale === s && this.dpr === dpr) { return; }

    this.ready = true;
    this.cols = cols;
    this.scale = s;
    this.dpr = dpr;
    this.cssW = cols * s;
    this.cssH = this.rows * s;

    this.canvas.width = Math.round(this.cssW * dpr);
    this.canvas.height = Math.round(this.cssH * dpr);
    this.canvas.style.width = this.cssW + 'px';
    this.canvas.style.height = this.cssH + 'px';

    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.buildGrid();
  };

  /* 每帧绘制
     layer: {
       cols, width, color,
       offsetX, offsetY,   // 点为单位，可含小数
       wrap, gap,          // 横向循环
       startX              // 不循环时的起点列
     } */
  Screen.prototype.render = function (layer) {
    var ctx = this.ctx;
    var S = this.scale;
    var cols = this.cols;
    var rows = this.rows;

    if (this.grid && this.cssW) {
      ctx.drawImage(this.grid, 0, 0, this.cssW, this.cssH);
    } else {
      ctx.fillStyle = '#050505';
      ctx.fillRect(0, 0, this.cssW || this.canvas.width, this.cssH || this.canvas.height);
    }

    if (!layer || !layer.cols || !layer.width) { return; }

    var W = layer.width;
    var offX = Math.round(layer.offsetX);
    var offY = Math.round(layer.offsetY);
    var gap = layer.gap || 0;
    var total = W + gap;

    if (offY >= rows || offY <= -rows) { return; }

    var inset = insetFor(S);
    var size = Math.max(1, S - inset * 2);
    var radius = Math.max(0.5, size * 0.26);
    var startX = layer.startX || 0;

    ctx.fillStyle = layer.color || this.color;
    ctx.beginPath();

    for (var cx = 0; cx < cols; cx++) {
      var src;
      if (layer.wrap) {
        src = (offX + cx) % total;
        if (src < 0) { src += total; }
        if (src >= W) { continue; }
      } else {
        src = cx - startX;
        if (src < 0 || src >= W) { continue; }
      }

      var col = layer.cols[src];
      if (!col) { continue; }

      for (var y = 0; y < rows; y++) {
        if (!col[y]) { continue; }
        var sy = y + offY;
        if (sy < 0 || sy >= rows) { continue; }
        roundRect(ctx, cx * S + inset, sy * S + inset, size, size, radius);
      }
    }

    ctx.fill();
  };

  global.LEDScreen = Screen;
})(window);
