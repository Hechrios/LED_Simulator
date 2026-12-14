/* =============================================================
   app.js — 状态、动画循环、控件绑定、站点列表、主题与字形切换
   ============================================================= */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  var PALETTE = ['#ff2d1a', '#ff8a1a', '#ffe11a', '#c1d8ac', '#4dff7a', '#25e6ff', '#f2f2f2'];
  var DEFAULT_TEXT = '下一站：八楼';

  var state = {
    text: DEFAULT_TEXT,
    variant: 'sc',
    theme: 'night',
    chars: 8,
    dir: 'left',
    dirLocked: false,   /* 用户手动选过方向后，不再按 RTL 自动改 */
    color: '#ffe11a',
    mode: 'scroll',
    speed: 500,
    jumpHold: 2000,
    jumpRise: 280,
    modeLocked: false,
    listDir: 'up',
    lists: { up: [], down: [] },
    playIndex: -1,
    autoSec: 10,
    shiftX: 0          /* 跳跃模式的横向微调（点），调试用；确认常量后固定 */
  };

  var anim = {
    layout: null,
    offsetX: 0,
    offsetY: 0,
    startX: 0,
    wrap: true,
    gap: 0,
    phase: 'hold',
    t: 0
  };

  var screen = null;
  var lastTs = 0;
  var seq = 1;
  var playingId = null;
  var dragId = null;

  var autoOn = false;
  var autoTimer = 0;
  var editingId = null;   /* 正在改名的站点 id，null = 添加模式 */
  var toastTimer = 0;
  var clockTimer = 0;
  var debugGuides = false;   /* 按 D 切换：左/右留白 + 画布中线标尺 */

  /* --------------------------------------------------------- 基础计算 */
  function panelCols() {
    return state.chars * 17;
  }

  function effMode() {
    if (state.mode !== 'jump') { return 'scroll'; }
    var w = anim.layout ? anim.layout.width : 0;
    if (w <= 0) { return 'scroll'; }
    return w <= panelCols() ? 'jump' : 'scroll';
  }

  /* --------------------------------------------------------- 重建 & 复位 */
  /* 居中：对「墨迹」居中，而不是对「字框」居中。
     字模在字框里不一定左右对称（半角字符尤其明显），用字框宽会整体固定偏 1 个点。 */
  function centeredStart(lay) {
    if (!lay || !lay.width || !lay.inkWidth) { return 0; }
    return Math.round((panelCols() - lay.inkWidth) / 2) - lay.inkLeft;
  }

  function safeLayout(text) {
    try {
      return window.LEDText.layout(text);
    } catch (err) {
      if (window.console) { window.console.warn('[LED] 排版失败：', err); }
      return { cols: [], width: 0, inkLeft: 0, inkWidth: 0, rtl: false, arabic: false };
    }
  }

  function rebuild() {
    anim.layout = safeLayout(state.text);
    var w = anim.layout.width;

    if (!state.modeLocked) {
      state.mode = (w > 0 && w <= panelCols()) ? 'jump' : 'scroll';
    }

    /* 阿拉伯 / 希伯来等 RTL 文字默认从左往右滚（文字向右走），
       中文等 LTR 文字默认向左滚。用户手动选过方向就不再自动改。 */
    if (!state.dirLocked) {
      state.dir = anim.layout.rtl ? 'right' : 'left';
    }

    restart();
    syncUI();
  }

  /* 滚动起始相位：让「进入端」正好贴在屏幕上，两个方向互为镜像。
     向左滚 = 句头停最右列，随后头部先进入；
     向右滚 = 句尾停最左列，随后尾部（句子最右边）先从左边缘冒出来。
     直接返回 0 的话右向会一上来就把句头摆在最左列，看起来像「已经在那儿了」而不是进入。 */
  function scrollPhase() {
    var lay = anim.layout;
    var w = lay ? lay.width : 0;
    if (!w) { return 0; }

    var total = w + anim.gap;
    if (total <= 0) { return 0; }

    var start = (state.dir === 'left')
      ? total - (panelCols() - 1)   /* 句头（周期 0）落到第 P-1 列 */
      : w - 1;                      /* 句尾（周期 W-1）落到第 0 列 */

    return ((start % total) + total) % total;
  }

  function restart() {
    var mode = effMode();

    /* 句尾完全离开屏幕之后，句首才进入：
       循环周期里的空白必须 ≥ 一个屏宽，屏幕窗口才不可能同时看到上一句的尾巴和下一句的头。 */
    anim.gap = panelCols();
    anim.t = 0;
    anim.offsetX = 0;

    if (mode === 'jump') {
      anim.wrap = false;
      anim.phase = 'rise';
      anim.offsetY = 16;
      anim.startX = centeredStart(anim.layout);
    } else {
      anim.wrap = true;
      anim.phase = 'hold';
      anim.offsetY = 0;
      anim.startX = 0;
      anim.offsetX = scrollPhase();
    }
  }

  /* --------------------------------------------------------- 动画更新 */
  function update(dt) {
    var lay = anim.layout;
    if (!lay || !lay.width) { return; }

    if (effMode() === 'jump') {
      anim.wrap = false;
      anim.startX = centeredStart(lay);

      if (anim.phase === 'rise') {
        anim.t += dt;
        var p = anim.t / state.jumpRise;
        if (p >= 1) {
          anim.phase = 'hold';
          anim.t = 0;
          anim.offsetY = 0;
        } else {
          var e = 1 - Math.pow(1 - p, 3);
          anim.offsetY = 16 * (1 - e);
        }
        return;
      }

      /* 只有进入动画：停留结束后**直接消失**，没有落下过程，马上开始下一次升起 */
      anim.offsetY = 0;
      anim.t += dt;
      var holdMs = state.jumpHold - state.jumpRise;
      if (holdMs < 120) { holdMs = 120; }
      if (anim.t >= holdMs) {
        anim.phase = 'rise';
        anim.t = 0;
        anim.offsetY = 16;
      }
      return;
    }

    anim.wrap = true;
    anim.offsetY = 0;

    var sc = (screen && screen.scale) ? screen.scale : 1;
    var v = state.speed * dt / 1000 / sc;
    anim.offsetX += (state.dir === 'left') ? v : -v;

    var total = lay.width + anim.gap;
    if (total > 0) {
      if (anim.offsetX >= total) { anim.offsetX -= total; }
      if (anim.offsetX < 0) { anim.offsetX += total; }
    }
  }

  /* 跳跃模式的真实起点 = 居中起点 + 手动微调；滚动模式不用 startX（改用 wrap） */
  function startXOf() {
    return anim.startX + (anim.wrap ? 0 : state.shiftX);
  }

  function draw() {
    var lay = anim.layout;
    screen.render({
      cols: lay ? lay.cols : null,
      width: lay ? lay.width : 0,
      color: state.color,
      offsetX: anim.offsetX,
      offsetY: anim.offsetY,
      wrap: anim.wrap,
      gap: anim.gap,
      startX: startXOf()
    });
    if (debugGuides) { drawGuides(); }
  }

  /* 调试标尺：青色 = 文字左右留白边界，黄色 = 画布中线。
     两边留白相等说明算法居中没问题，偏差就在字模墨迹里；不相等就是 startX 本身。 */
  function drawGuides() {
    var lay = anim.layout;
    if (!lay || !lay.width || !screen || !screen.ctx || !screen.cssH) { return; }

    var ctx = screen.ctx;
    var S = screen.scale;
    var h = screen.cssH;
    var L = startXOf() + (lay.inkLeft || 0);       /* 墨迹左边 = 起点 + 字框左留白 */
    var W = lay.inkWidth || lay.width;             /* 墨迹宽 */
    var P = screen.cols;

    ctx.save();
    ctx.fillStyle = 'rgba(37, 230, 255, 0.85)';
    ctx.fillRect(L * S, 0, 1, h);
    ctx.fillRect((L + W) * S - 1, 0, 1, h);
    ctx.fillStyle = 'rgba(255, 225, 26, 0.85)';
    ctx.fillRect(Math.floor(P / 2) * S, 0, 1, h);
    ctx.restore();

    var text = 'L=' + L + '  R=' + (P - L - W) + '  ink=' + W + '  box=' + lay.width +
      '  P=' + P + (anim.wrap ? '  SCROLL' : '  JUMP') +
      '  shift=' + state.shiftX + '  ·  D 关闭 / [ ] 微调';
    var el = $('stat-note');
    if (el.textContent !== text) { el.textContent = text; }
  }

  function loop(ts) {
    if (!lastTs) { lastTs = ts; }
    var dt = ts - lastTs;
    lastTs = ts;
    if (dt < 0) { dt = 0; }
    if (dt > 64) { dt = 64; }

    update(dt);
    draw();
    window.requestAnimationFrame(loop);
  }

  /* --------------------------------------------------------- 尺寸自适应 */
  /* 元素的内边距 + 边框合计（px），用来从可视区里扣掉外壳占位 */
  function boxChrome(el) {
    if (!el) { return { x: 0, y: 0 }; }
    var cs = window.getComputedStyle(el);
    if (!cs) { return { x: 0, y: 0 }; }
    var n = function (v) {
      var f = parseFloat(v);
      return isFinite(f) ? f : 0;
    };
    return {
      x: n(cs.paddingLeft) + n(cs.paddingRight) + n(cs.borderLeftWidth) + n(cs.borderRightWidth),
      y: n(cs.paddingTop) + n(cs.paddingBottom) + n(cs.borderTopWidth) + n(cs.borderBottomWidth)
    };
  }

  function fit() {
    if (!screen) { return; }

    var box = $('device-window');
    var field = document.querySelector('.stage__field');
    var bezel = document.querySelector('.device__bezel');
    var isFs = document.body.classList.contains('fs-mode');

    var maxW;
    var maxH;

    if (isFs) {
      /* 全屏：从 .stage__field 的可视区里逐级扣掉内边距与边框，
         剩下的全部交给点阵 —— 不再留固定边框，也不受 .device 的 max-width 限制。 */
      var baseW = field ? field.clientWidth : window.innerWidth;
      var baseH = field ? field.clientHeight : window.innerHeight;
      var fp = boxChrome(field);
      var bp = boxChrome(bezel);
      var wp = boxChrome(box);

      maxW = Math.max(160, baseW - fp.x - bp.x - wp.x - 2);
      maxH = Math.max(96, baseH - fp.y - bp.y - wp.y - 2);
    } else {
      maxW = Math.max(160, box.clientWidth - 44);
      var tall = field ? field.clientHeight : window.innerHeight;
      maxH = Math.max(96, tall - 200);
    }

    screen.setSize(panelCols(), maxW, maxH);

    /* 标尺跟着真实点阵宽度走，不做假刻度 */
    var ticks = document.querySelectorAll('.field-scale span');
    if (ticks.length === 5) {
      var n = panelCols();
      for (var i = 0; i < 5; i++) {
        ticks[i].textContent = Math.round(n * i / 4);
      }
    }
  }

  /* --------------------------------------------------------- UI 同步 */
  function syncUI() {
    var w = anim.layout ? anim.layout.width : 0;
    var mode = effMode();
    var rtl = !!(anim.layout && anim.layout.rtl);
    var arabic = !!(anim.layout && anim.layout.arabic);

    $('chars-out').textContent = state.chars + ' 字';
    $('speed-out').textContent = state.speed + ' px/s';
    $('jump-out').textContent = state.jumpHold + ' ms';
    $('color-hex').textContent = String(state.color).toUpperCase();
    $('text-count').textContent = countChars(state.text);

    $('stat-mode').textContent = mode === 'jump' ? 'JUMP' : 'SCROLL';
    $('stat-size').textContent = panelCols() + ' × 16';
    $('stat-text').textContent = w + ' 点';
    $('device-meta').textContent = state.chars + ' 字 · ' + panelCols() + ' × 16 DOT';
    $('device-mode').textContent = (mode === 'jump' ? 'JUMP' : 'SCROLL') + (rtl ? ' / RTL' : '');

    var modeNote;
    if (mode === 'jump') {
      modeNote = '跳跃模式：每 ' + state.jumpHold + ' ms 上移一次，停在屏幕中央。';
    } else if (state.mode === 'jump') {
      modeNote = '文字宽度 ' + w + ' 点 > 屏宽 ' + panelCols() + ' 点，跳跃不可用，已回退滚动。';
    } else {
      modeNote = '滚动模式：' + (state.dir === 'left' ? '向左' : '向右') + '滚动，' + state.speed + ' px/s。';
    }
    $('mode-note').textContent = modeNote;

    var statNote = mode === 'jump'
      ? '跳跃 · 间隔 ' + state.jumpHold + ' ms'
      : '滚动 · ' + (state.dir === 'left' ? '←' : '→') + ' ' + state.speed + ' px/s';
    if (w > 0 && w <= panelCols()) {
      statNote += ' · 文本 ' + w + '/' + panelCols() + ' 点';
    } else if (w > panelCols()) {
      statNote += ' · 文本 ' + w + '/' + panelCols() + ' 点（超出）';
    }
    if (arabic) { statNote += ' · RTL 连写'; }
    $('stat-note').textContent = statNote;

    var rtlNote;
    if (arabic) {
      rtlNote = '阿拉伯文：已按右到左排序并连写（词首/词中/词尾/孤立形）。';
    } else if (rtl) {
      rtlNote = '检测到 RTL 文字：整行按右到左排序。';
    } else {
      rtlNote = '阿拉伯文自动按右到左排版并连写。';
    }
    $('rtl-note').textContent = rtlNote;

    each(document.querySelectorAll('#mode-seg .seg__btn'), function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-mode') === mode);
    });
    each(document.querySelectorAll('#dir-seg .seg__btn'), function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-dir') === state.dir);
    });
    each(document.querySelectorAll('#listdir-seg .seg__btn'), function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-listdir') === state.listDir);
    });
    each(document.querySelectorAll('#font-seg .seg__btn'), function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-variant') === state.variant);
    });

    $('speed-range').disabled = (mode === 'jump');
    $('jump-range').disabled = (mode !== 'jump');
    $('text-input').parentNode.classList.toggle('has-value', state.text.length > 0);

    $('rail-a-foot').textContent = 'FONT ' + String(state.variant).toUpperCase() +
      ' · ' + state.chars + ' CHARS';
    $('rail-b-foot').textContent = state.lists[state.listDir].length + ' STOPS / ' +
      (state.listDir === 'up' ? 'UP' : 'DOWN');
  }

  /* --------------------------------------------------------- 字形 */
  function fontStatusText() {
    var v = window.LEDFonts.variants[state.variant];
    var st = window.LEDFonts.status[state.variant];

    if (st === 'ok') {
      return 'UNIFONT ' + v.file.replace('fonts/', '') + ' · ' + v.label + '字形';
    }
    if (st === 'loading') {
      return 'UNIFONT · 载入中…';
    }
    if (st === 'fail') {
      return '字体未加载 · 回退系统宋体（用 tools/serve.mjs 打开可解决）';
    }
    return 'UNIFONT · 待载入';
  }

  function paintFontStatus() {
    var st = window.LEDFonts.status[state.variant];
    var line = $('font-status');
    line.classList.toggle('is-ok', st === 'ok');
    line.classList.toggle('is-fail', st === 'fail');
    $('font-status-text').textContent = fontStatusText();
  }

  function applyVariant(key, silent) {
    state.variant = key;

    var task = window.LEDFonts.load(key);   /* 先发起，再刷新状态文案 */

    paintFontStatus();
    syncUI();

    task.then(function (ok) {
      if (state.variant !== key) { return; }
      window.LEDFont.setFamily(window.LEDFonts.cssStack(key));
      window.LEDFont.refresh();
      paintFontStatus();
      rebuild();
      fit();
      if (!silent) {
        toast(ok ? '字形切换：' + window.LEDFonts.variants[key].label : '字体加载失败，已回退宋体');
      }
    });
  }

  /* --------------------------------------------------------- 主题 */
  function applyTheme(theme) {
    state.theme = (theme === 'day') ? 'day' : 'night';
    document.documentElement.setAttribute('data-theme', state.theme);

    var btn = $('theme-btn');
    btn.setAttribute('aria-pressed', state.theme === 'day' ? 'true' : 'false');
    $('theme-label').textContent = state.theme === 'day' ? '日间' : '夜间';

    try {
      window.localStorage.setItem('led.theme', state.theme);
    } catch (err) { /* file:// 下可能不可用 */ }
  }

  /* --------------------------------------------------------- 颜色 */
  function rgba(hex, a) {
    var h = String(hex).replace('#', '');
    if (h.length === 3) {
      h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    }
    var num = parseInt(h, 16);
    if (isNaN(num)) { num = 0xff2d1a; }
    return 'rgba(' + ((num >> 16) & 255) + ',' + ((num >> 8) & 255) + ',' + (num & 255) + ',' + a + ')';
  }

  function setColor(hex) {
    state.color = hex;

    if (screen) {
      screen.setColor(hex);
      screen.canvas.style.filter =
        'drop-shadow(0 0 4px ' + rgba(hex, 0.55) + ') drop-shadow(0 0 16px ' + rgba(hex, 0.26) + ')';
    }

    $('color-input').value = hex;
    paintSwatches();
    syncUI();
  }

  function buildSwatches() {
    var box = $('swatches');
    each(PALETTE, function (hex) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch';
      b.setAttribute('data-color', hex);
      b.style.setProperty('--sw', hex);
      b.title = hex.toUpperCase();
      b.addEventListener('click', function () { setColor(hex); });
      box.appendChild(b);
    });
    paintSwatches();
  }

  function paintSwatches() {
    each(document.querySelectorAll('#swatches .swatch'), function (b) {
      var c = String(b.getAttribute('data-color')).toLowerCase();
      b.classList.toggle('is-on', c === String(state.color).toLowerCase());
    });
  }

  /* --------------------------------------------------------- 站点列表 */
  function renderStations() {
    var ul = $('station-list');
    var list = state.lists[state.listDir];

    while (ul.firstChild) { ul.removeChild(ul.firstChild); }

    if (!list.length) {
      var empty = document.createElement('li');
      empty.className = 'stations__empty';
      empty.textContent = (state.listDir === 'up' ? '上行' : '下行') +
        '暂无站点。添加后点击条目即可播放，「下一动画」按顺序轮播。';
      ul.appendChild(empty);
      syncUI();
      paintPicks();
      return;
    }

    each(list, function (st, index) {
      ul.appendChild(buildStationRow(st, index));
    });

    syncUI();
    paintPicks();
  }

  function buildStationRow(st, index) {
    var li = document.createElement('li');
    li.className = 'station' + (st.id === playingId ? ' is-playing' : '');
    li.draggable = true;
    li.setAttribute('data-id', String(st.id));

    var pick = document.createElement('label');
    pick.className = 'station__pick';
    pick.title = '选中（用于批量删除 / 倒置）';
    var box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = !!st.picked;
    box.addEventListener('change', function () {
      st.picked = box.checked;
      paintPicks();
    });
    pick.appendChild(box);

    var grip = document.createElement('span');
    grip.className = 'station__drag';
    grip.setAttribute('aria-hidden', 'true');
    grip.title = '拖动调整顺序';

    var no = document.createElement('span');
    no.className = 'station__no';
    no.textContent = pad2(index + 1);

    var name = document.createElement('button');
    name.type = 'button';
    name.className = 'station__name';
    name.textContent = st.name;
    name.title = '单击播放 / 双击在上方输入框里改名：' + st.name;

    /* 单击播放延迟 200ms，好和双击区分开 */
    var clickTimer = 0;
    name.addEventListener('click', function () {
      if (clickTimer) { window.clearTimeout(clickTimer); }
      clickTimer = window.setTimeout(function () {
        clickTimer = 0;
        playStation(st, index);
      }, 200);
    });

    /* 双击 → 把名字送进列表上方的输入框，按钮变成「修改」 */
    name.addEventListener('dblclick', function (e) {
      e.preventDefault();
      if (clickTimer) { window.clearTimeout(clickTimer); clickTimer = 0; }
      beginEditStation(st);
    });

    var modes = document.createElement('span');
    modes.className = 'station__modes';
    each(['scroll', 'jump'], function (m) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'mini' + (st.mode === m ? ' is-on' : '');
      b.textContent = (m === 'scroll') ? '滚动' : '跳跃';
      b.addEventListener('click', function () {
        st.mode = m;
        renderStations();
        if (st.id === playingId) {
          playStation(st, index);
        } else {
          toast('「' + st.name + '」设为' + (m === 'scroll' ? '滚动' : '跳跃'));
        }
      });
      modes.appendChild(b);
    });

    /* 每站独立的滚动方向：点一下切换左 / 右 */
    var dirBtn = document.createElement('button');
    dirBtn.type = 'button';
    dirBtn.className = 'mini station__dir';
    dirBtn.textContent = st.dir === 'right' ? '→' : '←';
    dirBtn.title = '滚动方向：' + (st.dir === 'right' ? '向右' : '向左') + '（点击切换）';
    dirBtn.addEventListener('click', function () {
      st.dir = (st.dir === 'right') ? 'left' : 'right';
      if (st.id === playingId) {
        playStation(st, index);
      } else {
        renderStations();
        toast('「' + st.name + '」改为' + (st.dir === 'right' ? '向右' : '向左') + '滚动');
      }
    });

    /* 同站编组：把本条目和下一站编为一组，倒置时整组一起走、组内顺序不变 */
    var linkBtn = document.createElement('button');
    linkBtn.type = 'button';
    linkBtn.className = 'mini station__link' + (st.link ? ' is-on' : '');
    linkBtn.textContent = '组';
    linkBtn.title = st.link
      ? '已与下一站编为一组（点击拆开）'
      : '与下一站编为一组，倒置时组内顺序不变';
    linkBtn.addEventListener('click', function () {
      if (!st.link && index === state.lists[state.listDir].length - 1) {
        toast('最后一站后面没有站，编不了组');
        return;
      }
      st.link = !st.link;
      renderStations();
      toast(st.link ? '「' + st.name + '」与下一站编为一组' : '「' + st.name + '」已拆出编组');
    });

    /* 复制本站，插在它后面 */
    var copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'mini station__copy';
    copyBtn.textContent = '复制';
    copyBtn.title = '复制本站，插入到它后面';
    copyBtn.addEventListener('click', function () {
      var list = state.lists[state.listDir];
      var at = list.indexOf(st);
      if (at < 0) { return; }
      list.splice(at + 1, 0, {
        id: seq++,
        name: st.name,
        mode: st.mode,
        dir: st.dir,
        link: false,
        picked: false
      });
      renderStations();
      toast('已复制：' + st.name);
    });

    var del = document.createElement('button');
    del.type = 'button';
    del.className = 'station__del';
    del.textContent = '×';
    del.title = '删除站点';
    del.addEventListener('click', function () {
      var list = state.lists[state.listDir];
      var i = list.indexOf(st);
      if (i >= 0) {
        list.splice(i, 1);
        if (i < state.playIndex) { state.playIndex -= 1; }
      }
      if (playingId === st.id) {
        playingId = null;
        state.playIndex = -1;
      }
      renderStations();
      toast('已删除：' + st.name);
    });

    /* 拖拽排序：拖动整行，落到哪一行就插到那一行的位置 */
    li.addEventListener('dragstart', function (e) {
      dragId = st.id;
      li.classList.add('is-dragging');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(st.id));
      }
    });

    li.addEventListener('dragend', function () {
      li.classList.remove('is-dragging');
      dragId = null;
      each(document.querySelectorAll('.station.is-drop-target'), function (el) {
        el.classList.remove('is-drop-target');
      });
    });

    li.addEventListener('dragover', function (e) {
      if (dragId === null || dragId === st.id) { return; }
      e.preventDefault();
      if (e.dataTransfer) { e.dataTransfer.dropEffect = 'move'; }
      li.classList.add('is-drop-target');
    });

    li.addEventListener('dragleave', function () {
      li.classList.remove('is-drop-target');
    });

    li.addEventListener('drop', function (e) {
      e.preventDefault();
      li.classList.remove('is-drop-target');
      if (dragId === null) { return; }
      var from = dragId;
      dragId = null;
      moveStation(from, st.id);
    });

    var ops = document.createElement('div');
    ops.className = 'station__ops';
    ops.appendChild(grip);
    ops.appendChild(modes);
    ops.appendChild(dirBtn);
    ops.appendChild(linkBtn);
    ops.appendChild(copyBtn);

    li.appendChild(pick);
    li.appendChild(no);
    li.appendChild(name);
    li.appendChild(del);
    li.appendChild(ops);
    return li;
  }

  /* 拖拽排序：把 fromId 移到 toId 的位置，并同步「下一动画」的游标 */
  function moveStation(fromId, toId) {
    if (fromId === toId) { return; }

    var list = state.lists[state.listDir];
    var from = -1;
    var to = -1;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === fromId) { from = i; }
      if (list[i].id === toId) { to = i; }
    }
    if (from < 0 || to < 0) { return; }

    var moved = list.splice(from, 1)[0];
    list.splice(to, 0, moved);

    var pi = state.playIndex;
    if (pi === from) {
      pi = to;
    } else {
      if (from < pi) { pi -= 1; }
      if (to <= pi) { pi += 1; }
    }
    state.playIndex = pi;

    renderStations();
    toast('「' + moved.name + '」移到第 ' + (to + 1) + ' 位');
  }

  /* --------------------------------------------------------- 添加 / 修改（共用同一个输入框） */
  function paintEditButton() {
    var btn = $('station-add');
    if (!btn) { return; }
    btn.textContent = editingId === null ? '添加' : '修改';
    btn.classList.toggle('btn--accent', editingId === null);
    btn.classList.toggle('btn--ghost', editingId !== null);
  }

  function beginEditStation(st) {
    editingId = st.id;
    var input = $('station-input');
    input.value = st.name;
    input.focus();
    input.select();
    paintEditButton();
    toast('正在修改「' + st.name + '」，改完点「修改」或按 Enter');
  }

  function cancelEdit() {
    if (editingId === null) { return; }
    editingId = null;
    $('station-input').value = '';
    paintEditButton();
  }

  function commitEdit(name) {
    var list = state.lists[state.listDir];
    var target = null;

    for (var i = 0; i < list.length; i++) {
      if (list[i].id === editingId) { target = list[i]; break; }
    }

    if (!target) { cancelEdit(); return; }

    target.name = name;
    if (target.id === playingId) {
      state.text = name;
      $('text-input').value = name;
      rebuild();
    }

    editingId = null;
    $('station-input').value = '';
    paintEditButton();
    renderStations();
    toast('已修改：' + name);
  }

  function submitStation() {
    var input = $('station-input');
    var name = input.value.trim();

    if (!name) {
      toast(editingId === null ? '请先输入站点名称' : '名称不能为空');
      input.focus();
      return;
    }

    if (editingId !== null) { commitEdit(name); return; }

    var lay = safeLayout(name);
    var st = {
      id: seq++,
      name: name,
      mode: lay.width <= panelCols() ? 'jump' : 'scroll',
      dir: lay.rtl ? 'right' : 'left',
      link: false,
      picked: false
    };

    state.lists[state.listDir].push(st);
    input.value = '';
    renderStations();
    toast('已添加到' + (state.listDir === 'up' ? '上行' : '下行') + '：' + name);
  }

  /* --------------------------------------------------------- 多选 */
  function paintPicks() {
    var list = state.lists[state.listDir];
    var n = 0;
    for (var i = 0; i < list.length; i++) { if (list[i].picked) { n += 1; } }

    var count = $('pick-count');
    if (count) { count.textContent = n + ' 已选'; }

    var all = $('pick-all');
    if (all) {
      all.checked = list.length > 0 && n === list.length;
      all.indeterminate = n > 0 && n < list.length;
    }
  }

  function setAllPicked(flag) {
    each(state.lists[state.listDir], function (st) { st.picked = !!flag; });
    renderStations();
  }

  function deletePicked() {
    var list = state.lists[state.listDir];
    var kept = [];
    var removed = 0;

    for (var i = 0; i < list.length; i++) {
      if (list[i].picked) { removed += 1; } else { kept.push(list[i]); }
    }

    if (!removed) { toast('还没有选中站点'); return; }

    state.lists[state.listDir] = kept;

    var stillPlaying = false;
    for (var k = 0; k < kept.length; k++) {
      if (kept[k].id === playingId) { stillPlaying = true; break; }
    }
    if (!stillPlaying) { playingId = null; }
    state.playIndex = -1;

    renderStations();
    toast('已删除 ' + removed + ' 站');
  }

  /* 倒置所选：只反转这些站占的位置，没选中的站原地不动 */
  function reversePicked() {
    var list = state.lists[state.listDir];
    var slots = [];

    for (var i = 0; i < list.length; i++) {
      if (list[i].picked) { slots.push(i); }
    }

    if (slots.length < 2) { toast('至少要选中两站才能倒置'); return; }

    var picked = slots.map(function (at) { return list[at]; });
    var runs = splitGroups(picked);
    var order = [];

    for (var r = runs.length - 1; r >= 0; r--) {
      for (var k = 0; k < runs[r].length; k++) { order.push(runs[r][k]); }
    }

    for (var s = 0; s < slots.length; s++) { list[slots[s]] = order[s]; }

    state.playIndex = -1;
    playingId = null;
    renderStations();
    toast('已倒置所选 ' + slots.length + ' 站');
  }

  function playStation(st, index) {
    var list = state.lists[state.listDir];
    playingId = st.id;
    state.playIndex = (typeof index === 'number' && index >= 0) ? index : list.indexOf(st);
    state.text = st.name;
    $('text-input').value = st.name;
    state.mode = st.mode;
    state.modeLocked = true;
    state.dir = st.dir === 'right' ? 'right' : 'left';
    state.dirLocked = true;

    rebuild();
    renderStations();
    toast('播放：' + st.name + ' · ' + (st.mode === 'jump' ? '跳跃' : '滚动'));
  }

  function nextAnimation() {
    var list = state.lists[state.listDir];

    if (!list.length) {
      state.modeLocked = false;
      rebuild();
      toast('站点列表为空，已重新开始当前动画');
      return;
    }

    var next = state.playIndex + 1;
    if (next >= list.length || next < 0) { next = 0; }
    playStation(list[next], next);
  }

  function previousAnimation() {
    var list = state.lists[state.listDir];

    if (!list.length) {
      state.modeLocked = false;
      rebuild();
      toast('站点列表为空，已重新开始当前动画');
      return;
    }

    /* 还没播过（playIndex = -1）时从头回绕到最后一站 */
    var prev = state.playIndex - 1;
    if (prev < 0 || prev >= list.length) { prev = list.length - 1; }
    playStation(list[prev], prev);
  }

  /* --------------------------------------------------------- 编组 / 倒置 */
  /* 按「编组」把列表切成连续块：link 为 true 表示和下一站同组 */
  function splitGroups(list) {
    var runs = [];
    var cur = null;

    for (var i = 0; i < list.length; i++) {
      if (!cur) { cur = []; runs.push(cur); }
      cur.push(list[i]);
      if (!(list[i].link && i < list.length - 1)) { cur = null; }
    }

    return runs;
  }

  /* 倒置：以编组为单位整体反转，组内顺序不变 */
  function reverseList() {
    var list = state.lists[state.listDir];

    if (list.length < 2) {
      toast('至少要有两站才能倒置');
      return;
    }

    var runs = splitGroups(list);
    var out = [];

    for (var r = runs.length - 1; r >= 0; r--) {
      for (var k = 0; k < runs[r].length; k++) { out.push(runs[r][k]); }
    }

    /* 收尾：最后一站不能挂着「连到下一站」的链接 */
    out[out.length - 1].link = false;

    state.lists[state.listDir] = out;
    state.playIndex = -1;
    playingId = null;
    renderStations();
    toast('已倒置：' + (state.listDir === 'up' ? '上行' : '下行') + ' ' + out.length + ' 站');
  }

  /* --------------------------------------------------------- 对向站点导入 */
  function copyOppositeList() {
    var from = state.listDir === 'up' ? 'down' : 'up';
    var src = state.lists[from];

    if (!src.length) {
      toast((from === 'up' ? '上行' : '下行') + '还没有站点');
      return;
    }

    /* 回程线路的站序本来就是反的：按编组单位整体倒置后导入 */
    var runs = splitGroups(src);
    var dst = state.lists[state.listDir];
    var added = 0;

    for (var r = runs.length - 1; r >= 0; r--) {
      var run = runs[r];
      for (var k = 0; k < run.length; k++) {
        var s = run[k];
        dst.push({
          id: seq++,
          name: s.name,
          mode: s.mode,
          dir: s.dir,
          link: k < run.length - 1,
          picked: false
        });
        added += 1;
      }
    }

    renderStations();
    toast('已把 ' + added + ' 条' + (from === 'up' ? '上行' : '下行') + '站点倒置后导入');
  }

  /* --------------------------------------------------------- 自动播放 */
  function switchListDir(dir) {
    state.listDir = dir;
    state.playIndex = -1;
    playingId = null;
    renderStations();
    syncUI();
  }

  function autoStep() {
    var list = state.lists[state.listDir];

    if (!list.length) {
      var other = state.listDir === 'up' ? 'down' : 'up';
      if (!state.lists[other].length) { stopAuto(); return; }
      switchListDir(other);
      autoStep();
      return;
    }

    var next = state.playIndex + 1;
    if (next < list.length) {
      playStation(list[next], next);
      return;
    }

    /* 本方向播完 → 换到另一方向，从头开始 */
    var back = state.listDir === 'up' ? 'down' : 'up';
    if (state.lists[back].length) {
      switchListDir(back);
      playStation(state.lists[back][0], 0);
    } else {
      playStation(list[0], 0);
    }
  }

  function autoMs() {
    var sec = Math.max(1, Math.round(Number(state.autoSec) || 10));
    return sec * 1000;
  }

  function paintAuto() {
    var btn = $('autoplay');
    if (btn) {
      btn.classList.toggle('is-on', autoOn);
      var label = $('autoplay-label');
      if (label) { label.textContent = autoOn ? '停止轮播' : '自动播放'; }
    }

    var out = $('auto-out');
    if (out) { out.textContent = state.autoSec + ' s'; }
  }

  /* 停止必须无条件把定时器清干净 —— 以前这里先判断 autoOn，一旦标志被别处复位，
     清定时器就被跳过，于是「点了停止还在播」。 */
  function stopAuto() {
    autoOn = false;
    if (autoTimer) {
      window.clearInterval(autoTimer);
      autoTimer = 0;
    }
    paintAuto();
  }

  function armAutoTimer() {
    if (autoTimer) {
      window.clearInterval(autoTimer);
      autoTimer = 0;
    }
    if (!autoOn) { return; }
    autoTimer = window.setInterval(autoStep, autoMs());
  }

  function startAuto() {
    stopAuto();                          /* 先清干净，绝不留旧定时器 */
    autoOn = true;
    paintAuto();

    autoStep();                          /* 先播一条，别干等 */
    if (!autoOn) { return; }             /* autoStep 里可能已经把自己停了（两侧都空） */

    armAutoTimer();
    toast('自动播放：每 ' + state.autoSec + ' 秒一条，上行播完自动转下行');
  }

  function toggleAuto() {
    if (autoOn) {
      stopAuto();
      toast('已停止自动播放');
    } else {
      startAuto();
    }
  }

  /* --------------------------------------------------------- 线路导出 / 导入 */
  function plainStation(st) {
    return { name: st.name, mode: st.mode, dir: st.dir, link: st.link === true };
  }

  function stampNow() {
    var d = new Date();
    return String(d.getFullYear()) + pad2(d.getMonth() + 1) + pad2(d.getDate()) +
      '-' + pad2(d.getHours()) + pad2(d.getMinutes());
  }

  function exportRoute() {
    var data = {
      app: 'led-front-sign',
      version: 1,
      exportedAt: new Date().toISOString(),
      text: state.text,
      lists: {
        up: state.lists.up.map(plainStation),
        down: state.lists.down.map(plainStation)
      }
    };

    var url;
    try {
      var blob = new window.Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      url = window.URL.createObjectURL(blob);
    } catch (err) {
      toast('导出失败：当前环境不支持文件下载');
      return;
    }

    var a = document.createElement('a');
    a.href = url;
    a.download = 'led-route-' + stampNow() + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(function () { window.URL.revokeObjectURL(url); }, 2000);

    toast('已导出：上行 ' + state.lists.up.length + ' 条 / 下行 ' + state.lists.down.length + ' 条');
  }

  function normalizeStations(arr) {
    var out = [];
    if (!Array.isArray(arr)) { return out; }

    each(arr, function (st) {
      if (!st) { return; }
      var name = String(st.name === undefined ? '' : st.name).trim().slice(0, 40);
      if (!name) { return; }
      out.push({
        id: seq++,
        name: name,
        mode: st.mode === 'jump' ? 'jump' : 'scroll',
        dir: st.dir === 'right' ? 'right' : 'left',
        link: st.link === true,
        picked: false
      });
    });

    return out;
  }

  function applyRoute(data) {
    if (!data || typeof data !== 'object' || !data.lists) {
      throw new Error('缺少 lists 字段');
    }

    state.lists.up = normalizeStations(data.lists.up);
    state.lists.down = normalizeStations(data.lists.down);
    state.playIndex = -1;
    playingId = null;

    renderStations();
    toast('已导入：上行 ' + state.lists.up.length + ' 条 / 下行 ' + state.lists.down.length + ' 条');
  }

  function onRouteFile(event) {
    var input = event.target;
    var file = input.files && input.files[0];
    if (!file) { return; }

    var reader = new window.FileReader();
    reader.onload = function () {
      try {
        applyRoute(JSON.parse(String(reader.result)));
      } catch (err) {
        if (window.console) { window.console.warn('[LED] 导入失败：', err); }
        toast('导入失败：不是合法的线路文件');
      }
      input.value = '';
    };
    reader.onerror = function () {
      toast('读取文件失败');
      input.value = '';
    };
    reader.readAsText(file);
  }

  /* --------------------------------------------------------- 全屏 */
  /* 方向锁只对「真全屏」有效：CSS 覆盖层下 screen.orientation.lock() 不生效，
     所以进全屏时顺便请求一次原生全屏；不支持的环境（iOS Safari / 桌面）静默忽略。 */
  function lockLandscape() {
    try {
      var so = window.screen && window.screen.orientation;
      if (so && typeof so.lock === 'function') {
        var req = so.lock('landscape');
        if (req && typeof req.catch === 'function') {
          req.catch(function () { /* 不支持或不允许，保持原方向 */ });
        }
      }
    } catch (err) { /* 忽略 */ }
  }

  function unlockOrientation() {
    try {
      var so = window.screen && window.screen.orientation;
      if (so && typeof so.unlock === 'function') { so.unlock(); }
    } catch (err) { /* 忽略 */ }
  }

  function enterFs() {
    document.body.classList.add('fs-mode');

    var root = document.documentElement;
    var canNative = typeof root.requestFullscreen === 'function';

    if (canNative && !document.fullscreenElement) {
      var req = null;
      try {
        req = root.requestFullscreen();
      } catch (err) {
        req = null;                     /* 某些 WebView 会同步抛错 */
      }

      if (req && typeof req.then === 'function') {
        req.then(lockLandscape, lockLandscape);   /* 失败也照样尝试锁方向 */
      } else {
        lockLandscape();
      }
    } else {
      lockLandscape();
    }

    window.requestAnimationFrame(fit);
    window.setTimeout(fit, 160);
    toast('全屏中 · 支持横屏的设备会自动转为横屏 · 按 ESC 返回');
  }

  function exitFs() {
    document.body.classList.remove('fs-mode');
    unlockOrientation();

    if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      try {
        var out = document.exitFullscreen();
        if (out && typeof out.catch === 'function') { out.catch(function () {}); }
      } catch (err) { /* 忽略 */ }
    }

    window.requestAnimationFrame(fit);
  }

  function toggleFs() {
    if (document.body.classList.contains('fs-mode')) {
      exitFs();
    } else {
      enterFs();
    }
  }

  /* --------------------------------------------------------- 提示 */
  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.add('is-on');
    if (toastTimer) { window.clearTimeout(toastTimer); }
    toastTimer = window.setTimeout(function () {
      el.classList.remove('is-on');
      toastTimer = 0;
    }, 1700);
  }

  /* --------------------------------------------------------- 工具 */
  function each(list, fn) {
    for (var i = 0; i < list.length; i++) { fn(list[i], i); }
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  /* 半角文字：屏宽是以「汉字」为单位的，两个半角算一个汉字。
     拉丁 / 希腊 / 西里尔 / 阿拉伯都算半角，ASCII 可见字符与空格同理。 */
  function isHalfWidth(cp) {
    return (cp >= 0x20 && cp <= 0x7e) ||
      (cp >= 0x0370 && cp <= 0x03ff) ||
      (cp >= 0x0400 && cp <= 0x04ff) ||
      (cp >= 0x0600 && cp <= 0x06ff) ||
      (cp >= 0x0750 && cp <= 0x077f) ||
      (cp >= 0x08a0 && cp <= 0x08ff) ||
      (cp >= 0xfb50 && cp <= 0xfdff) ||
      (cp >= 0xfe70 && cp <= 0xfeff);
  }

  /* 按「汉字当量」统计，可能带 0.5 */
  function countUnits(s) {
    var chars = Array.from(String(s || ''));
    var units = 0;
    for (var i = 0; i < chars.length; i++) {
      units += isHalfWidth(chars[i].codePointAt(0)) ? 0.5 : 1;
    }
    return units;
  }

  function countChars(s) {
    return Math.ceil(countUnits(s));
  }

  function tickClock() {
    var d = new Date();
    $('stage-clock').textContent =
      pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }

  /* --------------------------------------------------------- 键盘 */
  function onKey(e) {
    if (e.key === 'Escape' && document.body.classList.contains('fs-mode')) {
      exitFs();
      return;
    }

    var tag = (e.target && e.target.tagName) ? String(e.target.tagName).toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea') { return; }
    if (e.ctrlKey || e.altKey || e.metaKey) { return; }

    var k = String(e.key).toLowerCase();
    if (k === 'f') { e.preventDefault(); toggleFs(); }
    if (k === 'n') { e.preventDefault(); nextAnimation(); }
    if (k === 'b') { e.preventDefault(); previousAnimation(); }
    if (k === 't') { e.preventDefault(); applyTheme(state.theme === 'day' ? 'night' : 'day'); }
    if (k === 'p') { e.preventDefault(); toggleAuto(); }

    /* 对齐体检：D 开关标尺，[ ] 每次挪 1 个点 */
    if (k === 'd') {
      e.preventDefault();
      debugGuides = !debugGuides;
      if (!debugGuides) { syncUI(); }
    }
    if (k === '[') { e.preventDefault(); state.shiftX -= 1; }
    if (k === ']') { e.preventDefault(); state.shiftX += 1; }
  }

  /* --------------------------------------------------------- 初始化 */
  function init() {
    screen = new window.LEDScreen($('led'));

    buildSwatches();

    /* 主题 */
    var saved = null;
    try { saved = window.localStorage.getItem('led.theme'); } catch (err) { saved = null; }
    applyTheme(saved || 'night');
    $('theme-btn').addEventListener('click', function () {
      applyTheme(state.theme === 'day' ? 'night' : 'day');
    });

    /* 时钟 */
    tickClock();
    clockTimer = window.setInterval(tickClock, 1000);

    /* 文本 */
    var textInput = $('text-input');
    textInput.value = state.text;
    textInput.addEventListener('input', function () {
      state.text = textInput.value;
      state.modeLocked = false;
      state.dirLocked = false;
      rebuild();
    });
    $('text-clear').addEventListener('click', function () {
      textInput.value = '';
      state.text = '';
      state.modeLocked = false;
      state.dirLocked = false;
      rebuild();
      textInput.focus();
    });

    /* 字形 */
    each(document.querySelectorAll('#font-seg .seg__btn'), function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-variant');
        if (key === state.variant && window.LEDFonts.status[key] === 'ok') { return; }
        applyVariant(key);
      });
    });

    /* 屏宽 */
    var charsRange = $('chars-range');
    charsRange.value = String(state.chars);
    charsRange.addEventListener('input', function () {
      var v = parseInt(charsRange.value, 10);
      state.chars = isNaN(v) ? 8 : v;
      state.modeLocked = false;
      rebuild();
      fit();
    });

    /* 方向 */
    each(document.querySelectorAll('#dir-seg .seg__btn'), function (btn) {
      btn.addEventListener('click', function () {
        state.dir = btn.getAttribute('data-dir');
        state.dirLocked = true;
        /* 正在播放的站点跟着改，否则列表里存的还是旧方向 */
        if (playingId !== null) {
          each(state.lists[state.listDir], function (st) {
            if (st.id === playingId) { st.dir = state.dir; }
          });
          renderStations();
        }
        /* 换方向后从新的「进入端」重新来一遍，而不是就地反向 */
        restart();
        syncUI();
      });
    });

    /* 颜色 */
    var colorInput = $('color-input');
    colorInput.value = state.color;
    colorInput.addEventListener('input', function () { setColor(colorInput.value); });
    colorInput.addEventListener('change', function () { setColor(colorInput.value); });

    /* 模式 */
    each(document.querySelectorAll('#mode-seg .seg__btn'), function (btn) {
      btn.addEventListener('click', function () {
        state.mode = btn.getAttribute('data-mode');
        state.modeLocked = true;
        restart();
        syncUI();
      });
    });

    /* 滚动速度 */
    var speedRange = $('speed-range');
    speedRange.value = String(state.speed);
    speedRange.addEventListener('input', function () {
      var v = parseInt(speedRange.value, 10);
      state.speed = isNaN(v) ? 120 : v;
      syncUI();
    });

    /* 跳跃间隔 */
    var jumpRange = $('jump-range');
    jumpRange.value = String(state.jumpHold);
    jumpRange.addEventListener('input', function () {
      var v = parseInt(jumpRange.value, 10);
      state.jumpHold = isNaN(v) ? 1500 : v;
      syncUI();
    });

    /* 上行 / 下行 */
    each(document.querySelectorAll('#listdir-seg .seg__btn'), function (btn) {
      btn.addEventListener('click', function () {
        state.listDir = btn.getAttribute('data-listdir');
        state.playIndex = -1;
        renderStations();
        syncUI();
      });
    });

    /* 站点：添加 / 修改共用同一个输入框 */
    $('station-add').addEventListener('click', submitStation);
    $('station-input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); submitStation(); }
      else if (e.key === 'Escape') { e.preventDefault(); cancelEdit(); }
    });

    /* 多选 */
    $('pick-all').addEventListener('change', function () { setAllPicked(this.checked); });
    $('pick-delete').addEventListener('click', deletePicked);
    $('pick-reverse').addEventListener('click', reversePicked);

    $('next-anim').addEventListener('click', nextAnimation);
    $('prev-anim').addEventListener('click', previousAnimation);
    $('autoplay').addEventListener('click', toggleAuto);

    /* 全屏里的左右小按钮 */
    $('fs-next').addEventListener('click', nextAnimation);
    $('fs-prev').addEventListener('click', previousAnimation);

    /* 自动播放间隔 */
    var autoRange = $('auto-range');
    autoRange.value = String(state.autoSec);
    autoRange.addEventListener('input', function () {
      var v = parseInt(autoRange.value, 10);
      state.autoSec = isNaN(v) ? 10 : v;
      paintAuto();
      if (autoOn) { armAutoTimer(); }
    });

    /* 对向导入 / 倒置 / 线路文件 */
    $('station-copy').addEventListener('click', copyOppositeList);
    $('station-reverse').addEventListener('click', reverseList);
    $('route-export').addEventListener('click', exportRoute);
    $('route-import').addEventListener('click', function () { $('route-file').click(); });
    $('route-file').addEventListener('change', onRouteFile);

    /* 全屏 */
    $('fs-btn').addEventListener('click', enterFs);
    $('exit-fs').addEventListener('click', exitFs);
    document.addEventListener('keydown', onKey);

    /* 原生全屏被 ESC / F11 / 手势退出时，同步回我们的 CSS 状态 */
    document.addEventListener('fullscreenchange', function () {
      if (!document.fullscreenElement && document.body.classList.contains('fs-mode')) {
        document.body.classList.remove('fs-mode');
        unlockOrientation();
        window.requestAnimationFrame(fit);
      }
    });

    /* 转屏后重新算倍率，否则点阵会按旧尺寸绘制 */
    window.addEventListener('orientationchange', function () {
      window.setTimeout(fit, 220);
    });

    /* 启动 */
    setColor(state.color);
    rebuild();
    renderStations();
    fit();
    paintFontStatus();
    paintAuto();
    paintEditButton();
    paintPicks();

    applyVariant(state.variant, true);

    window.addEventListener('resize', fit);
    if (window.ResizeObserver) {
      var ro = new window.ResizeObserver(function () { fit(); });
      ro.observe($('device-window'));
    }
    window.requestAnimationFrame(loop);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
