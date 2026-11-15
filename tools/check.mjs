#!/usr/bin/env node
/**
 * tools/check.mjs
 * 静态自检：index.html 引用的资源是否存在 + 所有 JS 能否通过语法编译。
 * 用法：node tools/check.mjs
 */

import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const problems = [];
const notes = [];

function abs(p) {
  return resolve(root, p);
}

function report(ok, msg) {
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${msg}`);
  if (!ok) problems.push(msg);
}

/* ---------- 1. index.html 引用的资源 ---------- */
const htmlPath = abs('index.html');
if (!existsSync(htmlPath)) {
  console.error('缺少 index.html');
  process.exit(1);
}

const html = readFileSync(htmlPath, 'utf8');
const refs = new Set();
const attrRe = /(?:src|href)\s*=\s*"([^"]+)"/g;
let m;
while ((m = attrRe.exec(html)) !== null) {
  const url = m[1];
  if (url.startsWith('data:') || url.startsWith('http') || url.startsWith('#')) continue;
  refs.add(url);
}

console.log('\n[1] 资源引用');
for (const url of [...refs].sort()) {
  report(existsSync(abs(url)), url);
}

/* ---------- 2. JS 语法 ---------- */
console.log('\n[2] JS 语法编译');
const jsFiles = [...refs].filter((u) => u.endsWith('.js')).sort();
for (const url of jsFiles) {
  const full = abs(url);
  if (!existsSync(full)) continue;
  const code = readFileSync(full, 'utf8');
  try {
    // 只编译不执行：函数体里的 window/document 不会被访问
    new Function(code);
    report(true, `${url} (${code.length} bytes)`);
  } catch (err) {
    report(false, `${url} → ${err.message}`);
  }
}

/* ---------- 2b. 字体文件 ---------- */
console.log('\n[2b] 字体文件');
for (const f of [
  'fonts/unifont-17.0.05.otf',
  'fonts/unifont_t-17.0.05.otf',
  'fonts/unifont_jp-17.0.05.otf',
]) {
  report(existsSync(abs(f)), f);
}

/* ---------- 3. 关键钩子 ---------- */
console.log('\n[3] 关键结构');
const hooks = [
  ['id="led"', /id="led"/],
  ['id="text-input"', /id="text-input"/],
  ['id="chars-range"', /id="chars-range"/],
  ['id="mode-seg"', /id="mode-seg"/],
  ['id="dir-seg"', /id="dir-seg"/],
  ['id="font-seg"', /id="font-seg"/],
  ['id="theme-btn"', /id="theme-btn"/],
  ['id="station-list"', /id="station-list"/],
  ['id="next-anim"', /id="next-anim"/],
  ['id="fs-btn"', /id="fs-btn"/],
  ['id="exit-fs"', /id="exit-fs"/],
];
for (const [label, re] of hooks) {
  report(re.test(html), label);
}

/* ---------- 4. 脚本加载顺序 ---------- */
console.log('\n[4] 脚本顺序');
const order = ['js/fonts.js', 'js/font16.js', 'js/text.js', 'js/led.js', 'js/app.js'];
const idx = order.map((f) => html.indexOf(f));
const ordered = idx.every((v, i) => v >= 0 && (i === 0 || v > idx[i - 1]));
report(ordered, 'fonts → font16 → text → led → app');
notes.push(`工作目录：${relative(process.cwd(), root) || '.'}`);

/* ---------- 5. app.js 引用的元素 id / 选择器都在 index.html 里 ---------- */
console.log('\n[5] JS ↔ HTML 契约');
const appPath = abs('js/app.js');
if (existsSync(appPath)) {
  const app = readFileSync(appPath, 'utf8');

  /* $('x') 是 app.js 里的 getElementById 简写 */
  const usedIds = new Set();
  const callRe = /\$\(\s*'([^']+)'\s*\)/g;
  let cm;
  while ((cm = callRe.exec(app)) !== null) usedIds.add(cm[1]);

  const missingIds = [...usedIds].filter((id) => !html.includes(`id="${id}"`));
  report(
    missingIds.length === 0,
    `$() 取的 ${usedIds.size} 个 id 全部存在` +
      (missingIds.length ? ` → 缺失：${missingIds.join(', ')}` : ''),
  );

  /* querySelector('#x') 的容器 */
  const selIds = new Set();
  const selRe = /querySelector(?:All)?\(\s*'#([A-Za-z0-9_-]+)/g;
  while ((cm = selRe.exec(app)) !== null) selIds.add(cm[1]);
  const missingSel = [...selIds].filter((id) => !html.includes(`id="${id}"`));
  report(
    missingSel.length === 0,
    `querySelector 的 ${selIds.size} 个 id 容器全部存在` +
      (missingSel.length ? ` → 缺失：${missingSel.join(', ')}` : ''),
  );

  /* 分段按钮的 data-* 属性两边必须对得上 */
  for (const attr of ['data-mode', 'data-dir', 'data-listdir', 'data-variant']) {
    if (!app.includes(attr)) continue;
    report(html.includes(attr), `${attr} 在 index.html 中有定义`);
  }
}

/* ---------- 6. 各模块暴露的全局符号 ---------- */
console.log('\n[6] 全局符号');
const contracts = [
  ['js/fonts.js', 'LEDFonts', /global\.LEDFonts\s*=/],
  ['js/font16.js', 'LEDFont', /global\.LEDFont\s*=/],
  ['js/text.js', 'LEDText', /global\.LEDText\s*=/],
  ['js/led.js', 'LEDScreen', /global\.LEDScreen\s*=/],
];
for (const [file, name, re] of contracts) {
  const full = abs(file);
  if (!existsSync(full)) { report(false, `${file} 不存在（应暴露 ${name}）`); continue; }
  report(re.test(readFileSync(full, 'utf8')), `${file} → window.${name}`);
}
{
  const t = readFileSync(abs('js/text.js'), 'utf8');
  report(/layout\s*:\s*layout/.test(t), 'text.js 导出 layout()');
  const l = readFileSync(abs('js/led.js'), 'utf8');
  report(/LEDScreen/.test(l) && /prototype\.render/.test(l), 'led.js 实现 render()');
}

/* ---------- 汇总 ---------- */
console.log('\n----------------------------------------');
if (problems.length) {
  console.log(`✗ ${problems.length} 项未通过`);
  process.exitCode = 1;
} else {
  console.log('✓ 全部通过');
}
for (const n of notes) console.log(`  ${n}`);
