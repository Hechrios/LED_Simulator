/* =============================================================
   fonts.js — Unifont 三套地区字形加载器
   -------------------------------------------------------------
   大陆 PRC / 台湾 TWN / 日本 JPN 三份 unifont OTF，按需加载。
   CSS 里已声明 @font-face，这里用 document.fonts 触发并检测结果，
   失败时回退到系统宋体，界面会显示实际状态。
   ============================================================= */
(function (global) {
  'use strict';

  var VARIANTS = {
    sc: { key: 'sc', label: '大陆', en: 'PRC', family: 'LEDUniSC', file: 'fonts/unifont-17.0.05.otf', note: '简体字形' },
    tc: { key: 'tc', label: '台湾', en: 'TWN', family: 'LEDUniTC', file: 'fonts/unifont_t-17.0.05.otf', note: '正体字形' },
    jp: { key: 'jp', label: '日本', en: 'JPN', family: 'LEDUniJP', file: 'fonts/unifont_jp-17.0.05.otf', note: '日文字形' }
  };

  var ORDER = ['sc', 'tc', 'jp'];
  var status = { sc: 'idle', tc: 'idle', jp: 'idle' };
  var pending = { sc: null, tc: null, jp: null };
  var fallbackStack = '"SimSun","NSimSun","宋体","Songti SC","Noto Serif CJK SC",serif';

  function spec(key) {
    var v = VARIANTS[key];
    return '16px "' + (v ? v.family : '') + '"';
  }

  function cssStack(key) {
    if (key && status[key] === 'ok') {
      return '"' + VARIANTS[key].family + '","SimSun","NSimSun","宋体",serif';
    }
    return fallbackStack;
  }

  function load(key) {
    var v = VARIANTS[key];
    if (!v) { return Promise.resolve(false); }
    if (status[key] === 'ok') { return Promise.resolve(true); }
    if (pending[key]) { return pending[key]; }

    status[key] = 'loading';

    var s = spec(key);
    var raw;

    try {
      raw = global.document.fonts.load(s);
    } catch (err) {
      status[key] = 'fail';
      return Promise.resolve(false);
    }

    pending[key] = raw.then(function (faces) {
      pending[key] = null;
      /* 只有真正匹配到 FontFace 才算成功：check() 对不存在的家族也会返回 true */
      var ok = !!(faces && faces.length > 0);
      status[key] = ok ? 'ok' : 'fail';
      return ok;
    }, function () {
      pending[key] = null;
      status[key] = 'fail';
      return false;
    });

    return pending[key];
  }

  function loadAll() {
    return Promise.all(ORDER.map(function (k) { return load(k); }));
  }

  function fileOf(key) {
    return VARIANTS[key] ? VARIANTS[key].file : '';
  }

  global.LEDFonts = {
    variants: VARIANTS,
    order: ORDER,
    status: status,
    cssStack: cssStack,
    load: load,
    loadAll: loadAll,
    fileOf: fileOf,
    isReady: function (key) { return status[key] === 'ok'; }
  };
})(window);
