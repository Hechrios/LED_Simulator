#!/usr/bin/env node
/**
 * tools/asar-grep.mjs
 * 在 app.asar 里按任意字符串检索（内存扫描，不落盘、不修改任何东西）。
 *
 * 用法：
 *   node tools/asar-grep.mjs "ELECTRON_RUN_AS_NODE"
 *   node tools/asar-grep.mjs "ELECTRON_RUN_AS_NODE" "requestSingleInstanceLock" "process.pkg"
 *
 * 可选：第三个位置之后的参数都是检索词；用 --asar=xxx 指定别处的 asar。
 */

import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const asarArg = args.find((a) => a.startsWith('--asar='));
const ASAR = asarArg ? asarArg.slice('--asar='.length) : 'D:\\Code\\Dsh\\resources\\app.asar';
const NEEDLES = args.filter((a) => !a.startsWith('--'));

if (!NEEDLES.length) {
  console.error('用法: node tools/asar-grep.mjs "关键词" ["关键词2" ...]');
  process.exit(2);
}

const buf = readFileSync(ASAR);
if (buf.readUInt32LE(0) !== 4) {
  console.error('✗ 不是 asar:', ASAR);
  process.exit(1);
}

const headerPickleSize = buf.readUInt32LE(4);
const jsonSize = buf.readUInt32LE(12);
const header = JSON.parse(buf.toString('utf8', 16, 16 + jsonSize));
const base = 8 + headerPickleSize;

const files = [];
(function walk(node, prefix) {
  const entries = (node && node.files) || {};
  for (const name of Object.keys(entries)) {
    const entry = entries[name];
    const p = prefix ? prefix + '/' + name : name;
    if (entry.files) walk(entry, p);
    else if (!entry.unpacked && typeof entry.offset !== 'undefined') {
      files.push({ path: p, offset: Number(entry.offset), size: Number(entry.size) });
    }
  }
})(header, '');

const TEXT = /\.(js|mjs|cjs|ts|json|html)$/i;
const MAX = 12 * 1024 * 1024;

console.log('asar =', ASAR);
console.log('关键词 =', NEEDLES.join(' | '));
console.log('');

let total = 0;
const perNeedle = Object.fromEntries(NEEDLES.map((n) => [n, 0]));

for (const f of files) {
  if (!TEXT.test(f.path) || f.size <= 0 || f.size > MAX) continue;

  const start = base + f.offset;
  const text = buf.toString('utf8', start, Math.min(buf.length, start + f.size));
  if (!NEEDLES.some((n) => text.includes(n))) continue;

  for (const needle of NEEDLES) {
    let at = -1;
    let shown = 0;
    while ((at = text.indexOf(needle, at + 1)) >= 0 && shown < 4) {
      const line = text.slice(0, at).split('\n').length;
      const from = Math.max(0, at - 180);
      const to = Math.min(text.length, at + 220);
      const snippet = text.slice(from, to).replace(/\s+/g, ' ').trim();
      console.log('— ' + f.path + ':' + line + '  [' + needle + ']');
      console.log('  ' + snippet);
      console.log('');
      shown++;
      total++;
      perNeedle[needle]++;
    }
  }
}

console.log('合计命中 =', total);
for (const n of NEEDLES) console.log('  ' + n + ' → ' + perNeedle[n]);
if (!total) console.log('（未命中：说明这些字符串是运行时拼接的，需要换关键词）');
