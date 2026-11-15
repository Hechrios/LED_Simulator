#!/usr/bin/env node
/**
 * tools/fix-runner.mjs — v4
 * 修复 DSH 在 Windows 上「所有命令都起不来」的问题：
 *   subprocess-local: Windows Job runner exited with exit code 0
 *   before proving its managed range empty
 *
 * 原理：runner 用 spawn(process.execPath, [runner.js]) 起子进程，但喂给它的 env 里
 *       **没有 ELECTRON_RUN_AS_NODE**。process.execPath 是 DeepSeek Harness.exe，
 *       没有这个变量就按 GUI 启动 → 抢单实例锁失败 → 立刻 quit → exit 0，
 *       宿主一句 IPC 都收不到（现象：命令无输出、无副作用、后台任务瞬间 completed）。
 *
 * 手法：等长原地替换 —— 把「一个只在 Linux systemd 下有意义的变量」换成需要的那个：
 *
 *   SYSTEMD_LOG_TARGET: "null"   →   ELECTRON_RUN_AS_NODE:  "1"
 *   SYSTEMD_LOG_TARGET: 'null'   →   ELECTRON_RUN_AS_NODE:  '1'
 *
 * v4 不再写死整串字面量，而是**扫描到键名后按实际字节解析**引号与空格，
 * 再补齐空格让新旧字节数完全相等。因此：
 *   · 单引号 / 双引号都行；
 *   · 冒号后 1 个、2 个空格都行；
 *   · 尾逗号有无都行（只替换「键 + 值」，逗号原样留下）；
 *   · 任何按这个思路改过的版本都能命中。
 *
 * 用法（必须在 DSH 之外跑，或先完全退出 DSH）：
 *   node tools/fix-runner.mjs --verify    # 只体检：谁没补（有未修补项 → 退出码 1）
 *   node tools/fix-runner.mjs --dry-run   # 体检 + 列出将写入的绝对偏移
 *   node tools/fix-runner.mjs             # 备份 + 全部替换 + 逐字节校验（幂等）
 *   node tools/fix-runner.mjs --restore   # 从最近备份还原
 *   ... 以上都可追加 --asar="<安装目录>\resources\app.asar" 强制指定目标
 *
 * 目标 asar 现在是**自动探测**的（v5）：--asar= 参数 → DSH_ASAR 环境变量 →
 * 当前 exe 同级的 resources/app.asar → D:\Software\Dsh → D:\Code\Dsh。
 * 打错安装 = 白改，所以脚本会打印最终选中的路径。
 *
 * 没有独立 node 时，用 DSH 自带的 Electron 当 Node（它照样能读 asar）：
 *   $env:ELECTRON_RUN_AS_NODE='1'
 *   & "D:\Software\Dsh\DeepSeek Harness.exe" tools/fix-runner.mjs --verify
 */

import { readFileSync, copyFileSync, existsSync, openSync, writeSync, closeSync, readSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

const KEY = 'SYSTEMD_LOG_TARGET';
const NEWKEY = 'ELECTRON_RUN_AS_NODE';

const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry-run');
const verify = argv.includes('--verify');
const restore = argv.includes('--restore');

/* ---------------------------------------------------------------
   定位 app.asar —— 必须打在**当前真正在跑的那个安装**上。
   以前这里写死 D:\Code\Dsh，而那台机器后来把 DSH 装到了
   D:\Software\Dsh，补丁全程打在已删除的旧目录上 = 白改。
   现在按顺序探测，全部失败才报错。
   --------------------------------------------------------------- */
function looksLikeAsar(p) {
  try {
    const fd = openSync(p, 'r');
    try {
      const head = Buffer.alloc(4);
      const got = readSync(fd, head, 0, 4, 0);
      return got === 4 && head.readUInt32LE(0) === 4;   /* asar 魔数：header pickle 大小 4 */
    } finally {
      closeSync(fd);
    }
  } catch {
    return false;
  }
}

function asarCandidates() {
  const list = [];
  const flag = argv.find((a) => a.startsWith('--asar='));
  if (flag) list.push(flag.slice('--asar='.length));
  if (process.env.DSH_ASAR) list.push(process.env.DSH_ASAR);
  /* 用 DSH 自带的 Electron 当 node 跑时，execPath 就是 DSH 的 exe */
  if (/DeepSeek Harness\.exe$/i.test(process.execPath)) {
    list.push(join(dirname(process.execPath), 'resources', 'app.asar'));
  }
  list.push('D:\\Software\\Dsh\\resources\\app.asar');
  list.push('D:\\Code\\Dsh\\resources\\app.asar');
  return [...new Set(list)];
}

const ASAR = asarCandidates().find(looksLikeAsar);

if (!ASAR) {
  console.error('✗ 找不到可用的 app.asar（都不存在，或不是 asar 文件）：');
  for (const p of asarCandidates()) console.error('   ' + p);
  console.error('');
  console.error('  指定路径：node tools/fix-runner.mjs --asar="D:\\<安装目录>\\resources\\app.asar"');
  process.exit(1);
}

function backups() {
  const dir = dirname(ASAR);
  try {
    return readdirSync(dir)
      .filter((n) => n.startsWith('app.asar.bak-'))
      .sort()
      .reverse()
      .map((n) => join(dir, n));
  } catch {
    return [];
  }
}

if (restore) {
  const list = backups();
  if (!list.length) {
    console.error('✗ 没找到 app.asar.bak-* 备份');
    process.exit(1);
  }
  copyFileSync(list[0], ASAR);
  console.log('✓ 已还原:', list[0], '→', ASAR);
  process.exit(0);
}

if (!existsSync(ASAR)) {
  console.error('✗ 找不到', ASAR);
  process.exit(1);
}

/* ---------- 解析 asar ---------- */
const buf = readFileSync(ASAR);
if (buf.readUInt32LE(0) !== 4) {
  console.error('✗ 不是 asar 文件');
  process.exit(1);
}

const headerPickleSize = buf.readUInt32LE(4);
const jsonSize = buf.readUInt32LE(12);
const header = JSON.parse(buf.toString('utf8', 16, 16 + jsonSize));
const base = 8 + headerPickleSize;

const entries = [];
(function walk(node, prefix) {
  const map = (node && node.files) || {};
  for (const name of Object.keys(map)) {
    const entry = map[name];
    const p = prefix ? prefix + '/' + name : name;
    if (entry.files) walk(entry, p);
    else if (!entry.unpacked && typeof entry.offset !== 'undefined') {
      entries.push({ path: p, offset: Number(entry.offset), size: Number(entry.size) });
    }
  }
})(header, '');

/* ---------- 按字节定位「键 = 'null'」 ---------- */
const SP = 0x20, TAB = 0x09, COLON = 0x3a, DQ = 0x22, SQ = 0x27;

function findSites(region) {
  const sites = [];
  const needle = Buffer.from(KEY, 'utf8');
  let at = region.indexOf(needle);

  while (at >= 0) {
    const colon = at + needle.length;
    if (region[colon] === COLON) {
      let i = colon + 1;
      while (i < region.length && (region[i] === SP || region[i] === TAB)) i++;

      const q = region[i];
      if (q === DQ || q === SQ) {
        let j = i + 1;
        while (j < region.length && region[j] !== q && region[j] !== 0x0a) j++;

        if (j < region.length && region[j] === q) {
          const value = region.toString('utf8', i + 1, j);
          if (value === 'null') {
            sites.push({ start: at, end: j + 1, quote: q });
          }
        }
      }
    }
    at = region.indexOf(needle, at + 1);
  }
  return sites;
}

function buildPatch(site) {
  const span = site.end - site.start;
  const q = String.fromCharCode(site.quote);
  const head = NEWKEY + ':';
  const tail = q + '1' + q;
  const pad = span - head.length - tail.length;
  if (pad < 1) return null;                 /* 补不出空格就不动，宁可不改 */
  return head + ' '.repeat(pad) + tail;
}

/* ---------- 扫描全部 packed 条目 ---------- */
const plan = [];   /* { abs, len, patch, path, from, to } */
const entriesWithSites = new Map();

for (const e of entries) {
  if (!e.size) continue;
  const fileStart = base + e.offset;
  const region = buf.subarray(fileStart, fileStart + e.size);
  const sites = findSites(region);
  if (!sites.length) continue;

  const rows = [];
  for (const s of sites) {
    const patch = buildPatch(s);
    const from = region.toString('utf8', s.start, s.end);
    if (!patch) {
      console.error('✗ 无法等长替换：' + e.path + ' @ ' + (s.start) + '  (“' + from + '”)');
      console.error('  新旧字节数不足以补齐，已中止（不做任何修改）');
      process.exit(1);
    }
    plan.push({ abs: fileStart + s.start, patch, path: e.path, from });
    rows.push({ offset: fileStart + s.start, from, to: patch });
  }
  entriesWithSites.set(e.path, rows);
}

console.log('asar        =', ASAR, '(' + (buf.length / 1048576).toFixed(1) + ' MB)');
console.log('packed 条目 =', entries.length);
console.log('键          =', KEY, '→', NEWKEY, '（按实际字节补齐总长度）');
console.log('');

if (!plan.length) {
  console.log('✓ 没有需要修补的位置（要么已经补过，要么这个 DSH 版本已修好）');
  process.exit(0);
}

for (const [p, rows] of entriesWithSites) {
  console.log('  未修补 ' + String(rows.length).padEnd(3) + p);
  if (dryRun || verify) {
    for (const r of rows) {
      console.log('      ' + String(r.offset).padStart(9) + '   ' + JSON.stringify(r.from) + ' → ' + JSON.stringify(r.to));
    }
  }
}

console.log('');
console.log('合计：未修补 ' + plan.length + ' 处');

if (verify) {
  console.log('— verify：未修改任何文件');
  process.exit(1);
}

if (dryRun) {
  console.log('— dry-run：未修改任何文件');
  process.exit(0);
}

/* ---------- 写补丁 ---------- */
const now = new Date();
const stamp = String(now.getFullYear()) + String(now.getMonth() + 1).padStart(2, '0') + String(now.getDate()).padStart(2, '0') +
  '-' + String(now.getHours()).padStart(2, '0') + String(now.getMinutes()).padStart(2, '0') + String(now.getSeconds()).padStart(2, '0');
const backupPath = ASAR + '.bak-' + stamp;

console.log('');
console.log('备份 →', backupPath);
copyFileSync(ASAR, backupPath);

const fd = openSync(ASAR, 'r+');
try {
  for (const item of plan) {
    const bytes = Buffer.from(item.patch, 'utf8');
    writeSync(fd, bytes, 0, bytes.length, item.abs);
  }
} finally {
  closeSync(fd);
}

/* ---------- 校验 ---------- */
const after = readFileSync(ASAR);

if (after.length !== buf.length) {
  console.error('✗ 文件长度变了（' + buf.length + ' → ' + after.length + '），正在还原…');
  copyFileSync(backupPath, ASAR);
  console.error('已还原');
  process.exit(1);
}

let bad = 0;
for (const item of plan) {
  const want = Buffer.from(item.patch, 'utf8');
  if (!after.subarray(item.abs, item.abs + want.length).equals(want)) bad++;
}

let leftOver = 0;
for (const e of entries) {
  if (!e.size) continue;
  const s = base + e.offset;
  if (findSites(after.subarray(s, s + e.size)).length) leftOver++;
}

if (bad || leftOver) {
  console.error('✗ 校验失败（' + bad + ' 处未生效，' + leftOver + ' 份仍含旧键），正在还原…');
  copyFileSync(backupPath, ASAR);
  console.error('已还原');
  process.exit(1);
}

console.log('✓ 补丁已写入 ' + plan.length + ' 处，文件长度不变（' + after.length + ' 字节）');
console.log('');
console.log('下一步：');
console.log('  1) 完全退出 DeepSeek Harness（任务管理器确认无残留进程）');
console.log('  2) 重新启动');
console.log('  3) 回来让我执行 echo ok —— 有输出才算真的好了');
console.log('');
console.log('回滚：node tools/fix-runner.mjs --restore');
