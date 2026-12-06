#!/usr/bin/env node
/**
 * 每天写一次 data/status.json。
 *
 * GitHub 会在仓库 60 天无提交后自动停用定时工作流，而本仓库的部署
 * 走 Pages artifact、不产生提交，所以这里留一个每日心跳提交。
 * 同一天内重复运行不会改动文件，因此不会产生多余提交。
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const STATUS = join(ROOT, 'data', 'status.json');

const day = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

let prev = null;
try {
  prev = JSON.parse(await readFile(STATUS, 'utf8'));
} catch {
  // 首次运行没有文件，正常
}

if (prev && prev.day === day) {
  console.log(`今天（${day}）已记录，跳过`);
  process.exit(0);
}

let itemCount = 0;
try {
  const snapshot = JSON.parse(await readFile(join(ROOT, 'data', 'snapshot.json'), 'utf8'));
  itemCount = snapshot.items.length;
} catch {
  // 快照缺失时只记录 0，不影响心跳
}

const status = { day, lastRunAt: new Date().toISOString(), itemCount };
await writeFile(STATUS, `${JSON.stringify(status, null, 2)}\n`);
console.log(`已更新 data/status.json：${day} · ${itemCount} 项`);
