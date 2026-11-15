/* =============================================================
   text.js — 文本 → 点阵列（含阿拉伯文/希伯来文支持）
   -------------------------------------------------------------
   unifont 没有 GSUB，浏览器不会替我们做阿拉伯文连写，所以这里自己实现：
   · 连写：按前后字母的连接类型选 isolated / final / initial / medial，
           并处理 ل + ا 类连字（U+FEF5–U+FEFC）
   · 方向：RTL 段落整体反序；数字/拉丁按块保持原序
   · 输出：{ cols, width, rtl, arabic }，与 led.js 的取列方式一致
   ============================================================= */
(function (global) {
  'use strict';

  var CELL_H = 16;

  /* 连接类型：D 双连、R 右连（只连前一个）、U 不连
     覆盖整个阿拉伯区段 U+0620–U+06FF 的字母，含维吾尔文 / 波斯文 / 乌尔都文专用字母。
     以前只列了阿拉伯语那 30 来个字母，维吾尔文的 ھ ۋ ې ە ڭ گ 都被当成 U，
     连写链会在中间断掉 —— 这就是「连字错乱」的根因。 */
  var JOIN = {
    /* 不连（U） */
    0x0621: 'U', 0x0674: 'U',
    /* 只连前一个（R） */
    0x0622: 'R', 0x0623: 'R', 0x0624: 'R', 0x0625: 'R', 0x0627: 'R',
    0x0629: 'R', 0x062f: 'R', 0x0630: 'R', 0x0631: 'R', 0x0632: 'R',
    0x0648: 'R',
    0x0671: 'R', 0x0672: 'R', 0x0673: 'R',
    0x0675: 'R', 0x0676: 'R', 0x0677: 'R',
    0x0688: 'R', 0x0689: 'R', 0x068a: 'R', 0x068b: 'R', 0x068c: 'R', 0x068d: 'R',
    0x068e: 'R', 0x068f: 'R', 0x0690: 'R', 0x0691: 'R', 0x0692: 'R', 0x0693: 'R',
    0x0694: 'R', 0x0695: 'R', 0x0696: 'R', 0x0697: 'R', 0x0698: 'R', 0x0699: 'R',
    0x06c0: 'R', 0x06c3: 'R', 0x06c6: 'R', 0x06c7: 'R', 0x06c8: 'R',
    0x06cb: 'R', 0x06cd: 'R', 0x06cf: 'R',
    0x06d2: 'R', 0x06d3: 'R', 0x06d5: 'R',
    0x06ee: 'R', 0x06ef: 'R',
    /* 双连（D） */
    0x0626: 'D', 0x0628: 'D', 0x062a: 'D', 0x062b: 'D',
    0x062c: 'D', 0x062d: 'D', 0x062e: 'D',
    0x0633: 'D', 0x0634: 'D', 0x0635: 'D', 0x0636: 'D',
    0x0637: 'D', 0x0638: 'D', 0x0639: 'D', 0x063a: 'D',
    0x0640: 'D', 0x0641: 'D', 0x0642: 'D', 0x0643: 'D', 0x0644: 'D',
    0x0645: 'D', 0x0646: 'D', 0x0647: 'D',
    /* ى U+0649：Unicode 里是双连，但只编码了孤立形和词尾形，没有词首/词中形。
       维吾尔语要在词中连写，所以这里按双连处理，四种形统一按 ي 的骨架重绘（见 DERIVED）。 */
    0x0649: 'D', 0x064a: 'D',
    0x066e: 'D', 0x066f: 'D', 0x0678: 'D',
    0x0679: 'D', 0x067a: 'D', 0x067b: 'D', 0x067c: 'D', 0x067d: 'D',
    0x067e: 'D', 0x067f: 'D', 0x0680: 'D',
    0x0681: 'D', 0x0682: 'D', 0x0683: 'D', 0x0684: 'D', 0x0685: 'D',
    0x0686: 'D', 0x0687: 'D',
    0x069a: 'D', 0x069b: 'D', 0x069c: 'D', 0x069d: 'D', 0x069e: 'D', 0x069f: 'D',
    0x06a0: 'D', 0x06a1: 'D', 0x06a2: 'D', 0x06a3: 'D', 0x06a4: 'D', 0x06a5: 'D',
    0x06a6: 'D', 0x06a7: 'D', 0x06a8: 'D', 0x06a9: 'D', 0x06aa: 'D', 0x06ab: 'D',
    0x06ac: 'D', 0x06ad: 'D', 0x06ae: 'D', 0x06af: 'D', 0x06b0: 'D', 0x06b1: 'D',
    0x06b2: 'D', 0x06b3: 'D', 0x06b4: 'D', 0x06b5: 'D', 0x06b6: 'D', 0x06b7: 'D',
    0x06b8: 'D', 0x06b9: 'D', 0x06ba: 'D', 0x06bb: 'D', 0x06bc: 'D', 0x06bd: 'D',
    0x06be: 'D', 0x06bf: 'D',
    0x06c1: 'D', 0x06c2: 'D', 0x06c4: 'D', 0x06c5: 'D',
    0x06c9: 'D', 0x06ca: 'D', 0x06cc: 'D', 0x06ce: 'D',
    0x06d0: 'D', 0x06d1: 'D',
    0x06fa: 'D', 0x06fb: 'D', 0x06fc: 'D', 0x06ff: 'D'
  };

  /* 表里没列到的阿拉伯字母按双连处理（绝大多数是 D），
     只有标点和数字才断开 —— 宁可多连，也不要链断在中间。
     除了主区段 U+0600–U+06FF，阿拉伯补充区 U+0750–U+077F、
     扩展-A U+08A0–U+08FF 的字母也一律按双连兜底。 */
  function jointType(c) {
    var t = JOIN[c];
    if (t) { return t; }
    if (isDigitCp(c) || isSpaceOrPunct(c) || isArabicPunct(c)) { return 'U'; }
    if ((c >= 0x0620 && c <= 0x06ff) ||
        (c >= 0x0750 && c <= 0x077f) ||
        (c >= 0x08a0 && c <= 0x08ff)) { return 'D'; }
    return 'U';
  }

  /* 表现形式码位：[孤立, 词尾, 词首, 词中]，0 表示该字母没有此形 */
  var FORMS = {
    0x0621: [0xfe80, 0, 0, 0],
    0x0622: [0xfe81, 0xfe82, 0, 0],
    0x0623: [0xfe83, 0xfe84, 0, 0],
    0x0624: [0xfe85, 0xfe86, 0, 0],
    0x0625: [0xfe87, 0xfe88, 0, 0],
    0x0626: [0xfe89, 0xfe8a, 0xfe8b, 0xfe8c],
    0x0627: [0xfe8d, 0xfe8e, 0, 0],
    0x0628: [0xfe8f, 0xfe90, 0xfe91, 0xfe92],
    0x0629: [0xfe93, 0xfe94, 0, 0],
    0x062a: [0xfe95, 0xfe96, 0xfe97, 0xfe98],
    0x062b: [0xfe99, 0xfe9a, 0xfe9b, 0xfe9c],
    0x062c: [0xfe9d, 0xfe9e, 0xfe9f, 0xfea0],
    0x062d: [0xfea1, 0xfea2, 0xfea3, 0xfea4],
    0x062e: [0xfea5, 0xfea6, 0xfea7, 0xfea8],
    0x062f: [0xfea9, 0xfeaa, 0, 0],
    0x0630: [0xfeab, 0xfeac, 0, 0],
    0x0631: [0xfead, 0xfeae, 0, 0],
    0x0632: [0xfeaf, 0xfeb0, 0, 0],
    0x0633: [0xfeb1, 0xfeb2, 0xfeb3, 0xfeb4],
    0x0634: [0xfeb5, 0xfeb6, 0xfeb7, 0xfeb8],
    0x0635: [0xfeb9, 0xfeba, 0xfebb, 0xfebc],
    0x0636: [0xfebd, 0xfebe, 0xfebf, 0xfec0],
    0x0637: [0xfec1, 0xfec2, 0xfec3, 0xfec4],
    0x0638: [0xfec5, 0xfec6, 0xfec7, 0xfec8],
    0x0639: [0xfec9, 0xfeca, 0xfecb, 0xfecc],
    0x063a: [0xfecd, 0xfece, 0xfecf, 0xfed0],
    0x0641: [0xfed1, 0xfed2, 0xfed3, 0xfed4],
    0x0642: [0xfed5, 0xfed6, 0xfed7, 0xfed8],
    0x0643: [0xfed9, 0xfeda, 0xfedb, 0xfedc],
    0x0644: [0xfedd, 0xfede, 0xfedf, 0xfee0],
    0x0645: [0xfee1, 0xfee2, 0xfee3, 0xfee4],
    0x0646: [0xfee5, 0xfee6, 0xfee7, 0xfee8],
    0x0647: [0xfee9, 0xfeea, 0xfeeb, 0xfeec],
    0x0648: [0xfeed, 0xfeee, 0, 0],
    0x0649: [0xfeef, 0xfef0, 0, 0],
    0x064a: [0xfef1, 0xfef2, 0xfef3, 0xfef4],
    /* ---- Presentation Forms-A（FB50–FBFF）：维吾尔 / 波斯 / 乌尔都字母 ---- */
    0x0671: [0xfb50, 0xfb51, 0, 0],
    0x0679: [0xfb66, 0xfb67, 0xfb68, 0xfb69],
    0x067a: [0xfb5e, 0xfb5f, 0xfb60, 0xfb61],
    0x067b: [0xfb52, 0xfb53, 0xfb54, 0xfb55],
    0x067e: [0xfb56, 0xfb57, 0xfb58, 0xfb59],
    0x067f: [0xfb62, 0xfb63, 0xfb64, 0xfb65],
    0x0680: [0xfb5a, 0xfb5b, 0xfb5c, 0xfb5d],
    0x0686: [0xfb7a, 0xfb7b, 0xfb7c, 0xfb7d],
    0x0687: [0xfb7e, 0xfb7f, 0xfb80, 0xfb81],
    0x0688: [0xfb88, 0xfb89, 0, 0],
    0x068c: [0xfb84, 0xfb85, 0, 0],
    0x068d: [0xfb82, 0xfb83, 0, 0],
    0x068e: [0xfb86, 0xfb87, 0, 0],
    0x0691: [0xfb8c, 0xfb8d, 0, 0],
    0x0698: [0xfb8a, 0xfb8b, 0, 0],
    0x06a4: [0xfb6a, 0xfb6b, 0xfb6c, 0xfb6d],
    0x06a6: [0xfb6e, 0xfb6f, 0xfb70, 0xfb71],
    0x06a9: [0xfb8e, 0xfb8f, 0xfb90, 0xfb91],
    0x06ad: [0xfbd3, 0xfbd4, 0xfbd5, 0xfbd6],   /* ڭ 维吾尔 ng */
    0x06af: [0xfb92, 0xfb93, 0xfb94, 0xfb95],
    0x06b0: [0xfb96, 0xfb97, 0xfb98, 0xfb99],
    0x06b1: [0xfb9a, 0xfb9b, 0xfb9c, 0xfb9d],
    0x06b3: [0xfb9e, 0xfb9f, 0xfba0, 0xfba1],
    0x06be: [0xfbaa, 0xfbab, 0xfbac, 0xfbad],   /* ھ 维吾尔 heh doachashmee */
    0x06c0: [0xfba4, 0xfba5, 0, 0],
    0x06c1: [0xfba6, 0xfba7, 0xfba8, 0xfba9],   /* ہ heh goal */
    0x06cb: [0xfbde, 0xfbdf, 0, 0],             /* ۋ 维吾尔 ve */
    0x06cc: [0xfbfc, 0xfbfd, 0xfbfe, 0xfbff],
    0x06d0: [0xfbe4, 0xfbe5, 0xfbe6, 0xfbe7],   /* ې 维吾尔 e */
    0x06d2: [0xfbae, 0xfbaf, 0, 0],             /* ے yeh barree */
    0x06d3: [0xfbb0, 0xfbb1, 0, 0]
  };

  var LAM = 0x0644;

  /* 连写的一对字母之间**不留**字间距：阿拉伯字母共用基线笔画，
     中间再插一列空白等于把字切开。 */

  /* ---------- 缺位字形的「类推补全」 ----------
     Unicode 没有编码的形（目前只有 ى U+0649 的词首/词中形），
     借一个「只差几个点」的字母的同位形，栅格化后把与主笔画不连通的孤点去掉。 */
  /* 位次：0 孤立 / 1 词尾 / 2 词首 / 3 词中。借来的形栅格化后一律去掉孤点。 */
  var DERIVED = {
    /* 借形去点：按指定字母的同位形重绘，再把孤立的点去掉 */
    /* ى 按 ي 的骨架（去掉下面的两点）：FEF1 孤立 / FEF2 词尾 / FEF3 词首 / FEF4 词中 */
    0x0649: {
      0: { kind: 'strip', donor: 0xfef1 },
      1: { kind: 'strip', donor: 0xfef2 },
      2: { kind: 'strip', donor: 0xfef3 },
      3: { kind: 'strip', donor: 0xfef4 }
    },
    /* ە 按 ة 的骨架（去掉上面的两点）：FE93 孤立 / FE94 词尾 */
    0x06d5: {
      0: { kind: 'strip', donor: 0xfe93 },
      1: { kind: 'strip', donor: 0xfe94 }
    },
    /* ۇ ۈ ۆ 是 R 连，只有孤立/词尾两个位次；词尾形 = 本字形叠上一条连接笔画 */
    0x06c6: { 1: { kind: 'stroke' } },
    0x06c7: { 1: { kind: 'stroke' } },
    0x06c8: { 1: { kind: 'stroke' } }
  };

  /* ل + ا / آ / أ / إ 连字：[孤立形, 词尾形] */
  var LAM_ALEF = {
    0x0622: [0xfef5, 0xfef6],
    0x0623: [0xfef7, 0xfef8],
    0x0625: [0xfef9, 0xfefa],
    0x0627: [0xfefb, 0xfefc]
  };

  var ARABIC_RE = /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/;
  var RTL_RE = /[\u0590-\u05ff\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;

  function cp(ch) { return ch.codePointAt(0); }

  function isRtlCp(c) {
    return (c >= 0x0590 && c <= 0x05ff) ||
      (c >= 0x0600 && c <= 0x06ff) ||
      (c >= 0x0750 && c <= 0x077f) ||
      (c >= 0x08a0 && c <= 0x08ff) ||
      (c >= 0xfb1d && c <= 0xfdff) ||
      (c >= 0xfe70 && c <= 0xfeff);
  }

  function isDigitCp(c) {
    return (c >= 0x30 && c <= 0x39) || (c >= 0x0660 && c <= 0x0669) || (c >= 0x06f0 && c <= 0x06f9);
  }

  function isSpaceOrPunct(c) {
    return c === 0x20 ||
      (c >= 0x21 && c <= 0x2f) ||
      (c >= 0x3a && c <= 0x40) ||
      (c >= 0x5b && c <= 0x60) ||
      (c >= 0x7b && c <= 0x7e) ||
      (c >= 0x2000 && c <= 0x206f) ||
      (c >= 0x3000 && c <= 0x303f) ||
      (c >= 0xfe10 && c <= 0xfe1f) ||
      (c >= 0xfe30 && c <= 0xfe4f) ||
      (c >= 0xff01 && c <= 0xff0f) ||
      (c >= 0xff1a && c <= 0xff20);
  }

  function isTransparent(c) {
    return (c >= 0x064b && c <= 0x065f) || c === 0x0670 || (c >= 0x06d6 && c <= 0x06ed) || c === 0x061c;
  }

  /* 阿拉伯标点（، ؛ ؟ ٪ ٫ ٬ ٭ ۔）：不能当字母参与连写，
     否则会把后面的字母误带成词尾形。 */
  function isArabicPunct(c) {
    return c === 0x060c || c === 0x061b || c === 0x061f ||
      (c >= 0x066a && c <= 0x066d) || c === 0x06d4;
  }

  /* ---------- 阿拉伯文连写 ---------- */
  function shapeArabic(chars) {
    var out = [];
    var prevJoins = false;
    var i = 0;

    while (i < chars.length) {
      var c = cp(chars[i]);

      if (isTransparent(c)) { i += 1; continue; }

      var type = jointType(c);

      /* 先找到下一个非透明字符，算出「本字能不能连到后面」 */
      var jn = i + 1;
      while (jn < chars.length && isTransparent(cp(chars[jn]))) { jn += 1; }
      var nextType = (jn < chars.length) ? jointType(cp(chars[jn])) : '';
      var joinsNext = (type === 'D') && (nextType === 'R' || nextType === 'D');

      /* ل + ا 类连字 */
      if (c === LAM) {
        if (jn < chars.length && LAM_ALEF[cp(chars[jn])]) {
          var pair = LAM_ALEF[cp(chars[jn])];
          out.push({
            ch: String.fromCharCode(prevJoins ? pair[1] : pair[0]),
            ltr: false,
            joinToNext: false          /* ا 不向后连 */
          });
          prevJoins = false;
          i = jn + 1;
          continue;
        }
      }

      var canPrev = prevJoins && (type === 'R' || type === 'D');
      var canNext = joinsNext;

      /* 位次：0 孤立 / 1 词尾 / 2 词首 / 3 词中 */
      var formIndex = 0;
      if (canPrev && canNext) { formIndex = 3; }
      else if (canPrev) { formIndex = 1; }
      else if (canNext) { formIndex = 2; }

      /* 类推补全优先：这些字母按指定方式合成，不走 Unicode 编码形 */
      var spec = DERIVED[c] ? DERIVED[c][formIndex] : null;
      if (spec) {
        out.push({
          ch: spec.kind === 'strip' ? String.fromCharCode(spec.donor) : chars[i],
          ltr: false,
          joinToNext: canNext,
          synth: spec,
          synthKind: spec.kind
        });
        prevJoins = (type === 'D');
        i += 1;
        continue;
      }

      if (!FORMS[c]) {
        /* 既没有编码形、也没有可借的骨架：用基础字形，但维持连写链 */
        out.push({ ch: chars[i], ltr: isDigitCp(c), joinToNext: joinsNext });
        prevJoins = (type === 'D');
        i += 1;
        continue;
      }

      var forms = FORMS[c];
      var form = forms[formIndex];

      out.push({
        ch: form ? String.fromCharCode(form) : chars[i],
        ltr: false,
        joinToNext: canNext               /* 没有该位表现形时也照样连 */
      });

      prevJoins = (type === 'D');
      i += 1;
    }

    return out;
  }

  /* 逻辑序 → 视觉序：数字/拉丁块整体反转位置但块内保持原序 */
  function toVisual(items) {
    var blocks = [];
    var cur = null;

    for (var i = 0; i < items.length; i++) {
      if (items[i].ltr) {
        if (!cur) { cur = []; blocks.push(cur); }
        cur.push(items[i]);
      } else {
        cur = null;
        blocks.push([items[i]]);
      }
    }

    var out = [];
    for (var b = blocks.length - 1; b >= 0; b--) {
      for (var k = 0; k < blocks[b].length; k++) { out.push(blocks[b][k]); }
    }
    return out;
  }

  /* ---------- 简易双向分段（中性字符归前一段，符合 N1 规则的近似） ---------- */
  function splitRuns(chars) {
    var runs = [];
    var cur = null;
    var pending = [];

    for (var i = 0; i < chars.length; i++) {
      var ch = chars[i];
      var c = cp(ch);
      var kind = isSpaceOrPunct(c) ? 'neutral' : (isRtlCp(c) ? 'rtl' : 'ltr');

      if (kind === 'neutral') {
        if (cur) { cur.chars.push(ch); } else { pending.push(ch); }
        continue;
      }

      if (!cur || cur.dir !== kind) {
        cur = { dir: kind, chars: [] };
        if (pending.length) {
          cur.chars = pending.concat(cur.chars);
          pending = [];
        }
        runs.push(cur);
      }
      cur.chars.push(ch);
    }

    if (pending.length) {
      if (runs.length) {
        var last = runs[runs.length - 1];
        last.chars = last.chars.concat(pending);
      } else {
        runs.push({ dir: 'ltr', chars: pending });
      }
    }

    return runs;
  }

  function baseDirection(chars) {
    for (var i = 0; i < chars.length; i++) {
      var c = cp(chars[i]);
      if (isRtlCp(c)) { return 'rtl'; }
      if (isSpaceOrPunct(c) || isDigitCp(c)) { continue; }
      return 'ltr';
    }
    return 'ltr';
  }

  function blankCol() { return new Uint8Array(CELL_H); }

  /* 整列没有点亮的像素 = 空列（字框边距、字间距、空格都算） */
  function colIsBlank(col) {
    if (!col) { return true; }
    for (var y = 0; y < CELL_H; y++) {
      if (col[y]) { return false; }
    }
    return true;
  }

  /* ---------- 去点：只保留与主笔画连通的那一坨 ----------
     阿拉伯字母的点是独立笔画，和字身不连；把连通分量里最大的那块留下，
     剩下的孤点自然消失。借 ب 的形去点就得到 ى 的形。 */
  var synthCache = Object.create(null);

  /* 阿拉伯字母的点最多 4 个像素；比这大的连通块一律当字身保留 */
  var DOT_MAX = 4;

  function keepMainStroke(glyph) {
    var w = glyph.w;
    var h = CELL_H;
    var bits = glyph.bits;
    var total = w * h;
    var seen = new Uint8Array(total);
    var out = new Uint8Array(total);
    var s, p, q, x, y, dx, dy, nx, ny, stack, comp, k;

    for (s = 0; s < total; s++) {
      if (!bits[s] || seen[s]) { continue; }

      stack = [s];
      comp = [];
      seen[s] = 1;

      while (stack.length) {
        p = stack.pop();
        comp.push(p);
        x = p % w;
        y = (p - x) / w;

        /* 8 邻域：1 点宽的细笔画斜向走位时，台阶在 4 邻域下算「断开」，
           一个字会被切成好几段 —— 必须按 8 邻域找连通。 */
        for (dy = -1; dy <= 1; dy++) {
          ny = y + dy;
          if (ny < 0 || ny >= h) { continue; }
          for (dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) { continue; }
            nx = x + dx;
            if (nx < 0 || nx >= w) { continue; }
            q = ny * w + nx;
            if (seen[q] || !bits[q]) { continue; }
            seen[q] = 1;
            stack.push(q);
          }
        }
      }

      /* 只丢「点」这种小块，其余全部保留 —— 宁可留下一两个点，也不把字身切掉 */
      if (comp.length > DOT_MAX) {
        for (k = 0; k < comp.length; k++) { out[comp[k]] = 1; }
      }
    }

    return { w: w, bits: out };
  }

  /* ---------- 叠加连接笔画 ----------
     ۇ ۈ ۆ 是 R 连，只有孤立/词尾两个位次。词尾形 = 本字形 + 一条连接笔画；
     笔画从 و 的词尾形里取「词尾形减去孤立形」的差值，逐点叠加。 */
  var STROKE_ISOLATED = 0xfeed;   /* و 孤立形 */
  var STROKE_FINAL = 0xfeee;      /* و 词尾形 */

  function addJoinStroke(baseCh) {
    var fam = window.LEDFont.family ? window.LEDFont.family() : '';
    var key = fam + '|stroke|' + baseCh;
    var hit = synthCache[key];
    if (hit) { return hit; }

    var g = window.LEDFont.glyph(baseCh);
    var fin = window.LEDFont.glyph(String.fromCharCode(STROKE_FINAL));
    var iso = window.LEDFont.glyph(String.fromCharCode(STROKE_ISOLATED));

    var made = g;

    if (g && g.w && fin && fin.w === g.w && iso && iso.w === g.w) {
      var total = g.w * CELL_H;
      var out = new Uint8Array(total);
      for (var i = 0; i < total; i++) {
        out[i] = (g.bits[i] || (fin.bits[i] && !iso.bits[i])) ? 1 : 0;
      }
      made = { w: g.w, bits: out };
    }

    synthCache[key] = made;
    return made;
  }

  function synthGlyph(donorChar) {
    /* 按字族做键：切换大陆/台湾/日本字形后 LEDFont 的缓存会清空，
       这里也必须跟着失效，否则会拿到上一套字形的点阵。 */
    var fam = window.LEDFont.family ? window.LEDFont.family() : '';
    var key = fam + '|' + donorChar;
    var hit = synthCache[key];
    if (hit) { return hit; }

    var g = window.LEDFont.glyph(donorChar);
    var made = (g && g.w) ? keepMainStroke(g) : g;
    synthCache[key] = made;
    return made;
  }

  /* ---------- 文本 → 列 ---------- */
  function layout(text) {
    var s = (text === null || text === undefined) ? '' : String(text);
    var chars = [];

    var raw = Array.from(s);
    for (var i = 0; i < raw.length; i++) {
      var ch = raw[i];
      chars.push(ch === '\n' || ch === '\r' || ch === '\t' ? ' ' : ch);
    }

    var runs = splitRuns(chars);
    var base = baseDirection(chars);
    var ordered = (base === 'rtl') ? runs.slice().reverse() : runs;

    var cells = [];
    var hasArabic = false;

    for (var r = 0; r < ordered.length; r++) {
      var run = ordered[r];

      if (run.dir === 'rtl') {
        var txt = run.chars.join('');
        var items;

        if (ARABIC_RE.test(txt)) {
          hasArabic = true;
          items = shapeArabic(run.chars);
        } else {
          items = run.chars.map(function (ch) { return { ch: ch, ltr: false }; });
        }

        var visual = toVisual(items);

        for (var vi = 0; vi < visual.length; vi++) {
          var it = visual[vi];
          var nxt = visual[vi + 1];
          var g;
          if (it.synthKind === 'stroke') {
            g = addJoinStroke(it.ch);            /* 本字形 + 连接笔画 */
          } else if (it.synthKind === 'strip') {
            g = synthGlyph(it.ch);               /* 借形去点 */
          } else {
            g = window.LEDFont.glyph(it.ch);
          }
          cells.push({
            w: g.w,
            bits: g.bits,
            /* 视觉序里「下一个」在逻辑上是「前一个字」，
               所以本格后面要不要连，由 nxt.joinToNext 决定 */
            join: !!(nxt && nxt.joinToNext)
          });
        }
      } else {
        for (var k = 0; k < run.chars.length; k++) {
          var lg = window.LEDFont.glyph(run.chars[k]);
          cells.push({ w: lg.w, bits: lg.bits, join: false });
        }
      }
    }

    var cols = [];
    var first = true;
    var lastJoin = false;

    for (var ci = 0; ci < cells.length; ci++) {
      var cell = cells[ci];
      if (!cell || !cell.w) {
        if (cell) { lastJoin = lastJoin || !!cell.join; }
        continue;
      }

      if (!first) {
        /* 连写的两个字母共用基线笔画 → 不留间距；不连才插 1 点间隔 */
        if (!lastJoin) { cols.push(blankCol()); }
      }
      first = false;

      for (var x = 0; x < cell.w; x++) {
        var col = new Uint8Array(CELL_H);
        for (var y = 0; y < CELL_H; y++) {
          col[y] = cell.bits[y * cell.w + x];
        }
        cols.push(col);
      }

      lastJoin = !!cell.join;
    }

    /* 墨迹边界：字模在字框里并不一定左右对称（半角字符尤其明显），
       所以居中要用「墨迹宽」而不是「字框宽」，否则整行会固定偏 1 个点。 */
    var inkLeft = 0;
    var inkRight = cols.length;
    while (inkLeft < inkRight && colIsBlank(cols[inkLeft])) { inkLeft += 1; }
    while (inkRight > inkLeft && colIsBlank(cols[inkRight - 1])) { inkRight -= 1; }

    return {
      cols: cols,
      width: cols.length,
      inkLeft: inkLeft,
      inkWidth: inkRight - inkLeft,
      rtl: base === 'rtl',
      arabic: hasArabic
    };
  }

  global.LEDText = {
    layout: layout,
    hasRtl: function (s) { return RTL_RE.test(String(s || '')); },

    /* 仅供 tools/arabic-test.html 的断言使用；业务代码不要依赖 */
    _internals: {
      shapeArabic: shapeArabic,
      toVisual: toVisual,
      splitRuns: splitRuns,
      baseDirection: baseDirection,
      jointType: jointType,
      JOINT: JOIN,
      FORMS: FORMS
    }
  };
})(window);
