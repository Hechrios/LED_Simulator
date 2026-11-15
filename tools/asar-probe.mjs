#!/usr/bin/env node
/**
 * tools/asar-probe.mjs
 * 只读探针：不解包整个 asar，只在内存里扫一遍，定位报错字符串出处，
 * 并把命中的文件导出到临时目录，方便进一步阅读。
 *
 * 用法：
 *   node tools/asar-probe.mjs
 *   node tools/asar-probe.mjs "D:\Code\Dsh\resources\app.asar"
 *   node tools/asar-probe.mjs "D:\Code\Dsh\resources\app.asar" "C:\Temp\dsh-asar"
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';

const ASAR = process.argv[2] || 'D:\\Code\\Dsh\\resources\\app.asar';
const OUT = process.argv[3] || join(tmpdir(), 'dsh-asar-probe');

const NEEDLES = [
  'proving its managed range empty',
  'managed range empty',
  'Job runner',
  'job runner',
  'jobRunner',
  'subprocess-local',
];

console.log('asar  =', ASAR);
console.log('out   =', OUT);

const buf = readFileSync(ASAR);
if (buf.readUInt32LE(0) !== 4) {
  console.error('✗ 不是 asar 文件（首 4 字节不是 4）');
  process.exit(1);
}

const headerPickleSize = buf.readUInt32LE(4);
const jsonSize = buf.readUInt32LE(12);
const headerJson = buf.toString('utf8', 16, 16 + jsonSize);
const base = 8 + headerPickleSize;

let header;
try {
  header = JSON.parse(headerJson);
} catch (err) {
  console.error('✗ 头部 JSON 解析失败：', err.message);
  process.exit(1);
}

console.log('size  =', (buf.length / 1048576).toFixed(1), 'MB');
console.log('base  =', base, '| header', headerPickleSize, '| json', jsonSize);
console.log('');

const files = [];
(function walk(node, prefix) {
  const entries = (node && node.files) || {};
  for (const name of Object.keys(entries)) {
    const entry = entries[name];
    const p = prefix ? prefix + '/' + name : name;
    if (entry.files) {
      walk(entry, p);
    } else if (!entry.unpacked && typeof entry.offset !== 'undefined') {
      files.push({ path: p, offset: Number(entry.offset), size: Number(entry.size) });
    }
  }
})(header, '');

console.log('文件总数 =', files.length);

const TEXT = /\.(js|mjs|cjs|ts|json)$/i;
const MAX = 12 * 1024 * 1024;

const hits = [];
const seen = Object.create(null);
let scanned = 0;

for (const f of files) {
  if (!TEXT.test(f.path)) continue;
  if (f.size <= 0 || f.size > MAX) continue;
  scanned++;

  const start = base + f.offset;
  const text = buf.toString('utf8', start, Math.min(buf.length, start + f.size));

  for (const needle of NEEDLES) {
    const at = text.indexOf(needle);
    if (at < 0) continue;

    const line = text.slice(0, at).split('\n').length;
    hits.push({
      path: f.path,
      offset: f.offset,
      size: f.size,
      needle,
      line,
      snippet: text.slice(Math.max(0, at - 200), at + 260).replace(/\s+/g, ' ').trim(),
    });
    seen[f.path] = true;
    break;
  }
}

console.log('已扫描文本文件 =', scanned);
console.log('命中 =', hits.length);
console.log('');

for (const h of hits) {
  console.log('— ' + h.path + ':' + h.line + '   [' + h.needle + ']');
  console.log('  ' + h.snippet);
  console.log('');
}

/* 把命中文件导出，便于逐行阅读 */
if (hits.length) {
  for (const p of Object.keys(seen)) {
    const f = files.find((x) => x.path === p);
    if (!f) continue;
    const start = base + f.offset;
    const data = buf.subarray(start, start + f.size);
    const dest = join(OUT, p.replace(/[\\/:*?"<>|]/g, '_'));
    try {
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, data);
      console.log('导出 → ' + dest);
    } catch (err) {
      console.log('导出失败 ' + p + ' : ' + err.message);
    }
  }
}

/* 没命中时给出最大的 JS 文件，便于人工继续找 */
if (!hits.length) {
  const top = files
    .filter((f) => /\.(js|mjs|cjs)$/i.test(f.path))
    .sort((a, b) => b.size - a.size)
    .slice(0, 30);
  console.log('未命中。最大的 30 个 JS 文件：');
  for (const f of top) {
    console.log('  ' + (f.size / 1024).toFixed(0).padStart(7) + ' KB  ' + f.path);
  }
}

console.log('\n完成。');
