#!/usr/bin/env node
/**
 * 抓取 moligod.com 行情，生成同源快照 data/snapshot.json。
 *
 * GitHub Pages 只托管静态文件，而 moligod.com 的接口没有返回
 * Access-Control-Allow-Origin，浏览器直连必然被同源策略拦下。
 * 所以抓取放在构建期（GitHub Actions 或本地），页面只读快照。
 */
import { gunzipSync } from 'node:zlib';
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'data');
const OUT_FILE = join(OUT_DIR, 'snapshot.json');

const BASE = 'https://moligod.com';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HOUR = 3600000;
const TZ = 8;
const CONCURRENCY = 5;
const RETRIES = 3;

async function getText(url) {
  let lastErr;
  for (let attempt = 1; attempt <= RETRIES; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: 'application/json,text/plain,*/*' },
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      // catalog 走 application/octet-stream + 裸 gzip，没有 Content-Encoding
      const body = buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf;
      return body.toString('utf8');
    } catch (err) {
      lastErr = err;
      if (attempt < RETRIES) await new Promise((r) => setTimeout(r, 700 * attempt));
    }
  }
  throw lastErr;
}

/** "12-06 16:00" -> 小时级 epoch（北京时间） */
function parseHistTime(text, nowMs) {
  const m = /^(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(String(text).trim());
  if (!m) return NaN;
  const year = new Date(nowMs + TZ * HOUR).getUTCFullYear();
  const stamp = (y) => Date.parse(`${y}-${m[1]}-${m[2]}T${m[3]}:${m[4]}:00+08:00`);
  let ms = stamp(year);
  if (!Number.isFinite(ms)) return NaN;
  // 跨年：12 月的点在 1 月看到时会被解析成未来
  if (ms > nowMs + 36 * HOUR) ms = stamp(year - 1);
  return Math.floor(ms / HOUR);
}

async function fetchHistory(name, nowMs) {
  const url =
    `${BASE}/api/market/history?name=${encodeURIComponent(name)}` +
    '&interval=1h&limit=400&lookup=name';
  const raw = JSON.parse(await getText(url));
  if (!raw || raw.status !== 'ok' || !Array.isArray(raw.data)) return [];

  const seen = new Set();
  const points = [];
  for (const row of raw.data) {
    const hrs = parseHistTime(row.time, nowMs);
    if (!Number.isFinite(hrs) || seen.has(hrs)) continue;
    seen.add(hrs);
    points.push([hrs, row.min, row.max, row.avg]);
  }
  points.sort((a, b) => a[0] - b[0]);
  return points;
}

async function pool(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      results[i] = await worker(items[i], i);
    }
  });
  await Promise.all(runners);
  return results;
}

async function main() {
  const startedAt = Date.now();

  const catalog = JSON.parse(await getText(`${BASE}/api/market/ammo-catalog`));
  if (!catalog || !Array.isArray(catalog.items)) throw new Error('目录格式异常');
  const listed = catalog.items;
  console.log(`目录：${listed.length} 种子弹`);

  let done = 0;
  const items = await pool(listed, CONCURRENCY, async (it) => {
    let points = [];
    try {
      points = await fetchHistory(it.name, startedAt);
    } catch (err) {
      console.warn(`  跳过 ${it.name}：${err.message}`);
    }
    done++;
    if (done % 10 === 0 || done === listed.length) {
      console.log(`  行情 ${done}/${listed.length}`);
    }
    return {
      id: it.id,
      n: it.name,
      g: Number(it.grade),
      cat: it.subcategory_label || it.subcategory,
      latest: it.latest_price,
      p: points,
    };
  });

  items.sort((a, b) => a.g - b.g || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0));

  const withData = items.filter((x) => x.p.length >= 72);
  if (withData.length < 20) {
    throw new Error(
      `有效行情只有 ${withData.length} 项，低于阈值 20，放弃覆盖线上快照`,
    );
  }

  const payload = {
    fetchedAt: startedAt,
    builtAt: new Date(startedAt).toISOString(),
    source: BASE,
    itemCount: items.length,
    items,
  };

  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(OUT_FILE, JSON.stringify(payload));

  const size = (await stat(OUT_FILE)).size;
  console.log(
    `完成：${items.length} 项（${withData.length} 项有效）· ` +
      `${(size / 1024).toFixed(0)} KB · 耗时 ${((Date.now() - startedAt) / 1000).toFixed(1)}s`,
  );
  console.log(`写出：${OUT_FILE}`);
}

main().catch((err) => {
  console.error('抓取失败：', err);
  process.exit(1);
});
