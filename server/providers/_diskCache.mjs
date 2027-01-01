import fs from 'node:fs';
import path from 'node:path';

function safeFileName(key) {
  return String(key || '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 140);
}

export function mergeBars(existing = [], incoming = []) {
  const byTime = new Map();
  for (const b of existing) {
    if (b && Number.isFinite(b.time) && Number.isFinite(b.close)) {
      byTime.set(b.time, b);
    }
  }
  for (const b of incoming) {
    if (b && Number.isFinite(b.time) && Number.isFinite(b.close)) {
      byTime.set(b.time, b);
    }
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

export function mergeRanges(ranges = [], stepMs = 60_000) {
  const clean = ranges
    .filter((r) => r && Number.isFinite(r.from) && Number.isFinite(r.to) && r.to >= r.from)
    .map((r) => ({ from: r.from, to: r.to }))
    .sort((a, b) => a.from - b.from);
  if (clean.length === 0) return [];
  const gapTol = Math.max(stepMs * 1.5, 60_000);
  const out = [clean[0]];
  for (let i = 1; i < clean.length; i += 1) {
    const cur = clean[i];
    const last = out[out.length - 1];
    if (cur.from <= last.to + gapTol) {
      if (cur.to > last.to) last.to = cur.to;
    } else {
      out.push(cur);
    }
  }
  return out;
}

export function isRangeCovered(ranges = [], fromMs, toMs) {
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs < fromMs) return false;
  for (const r of ranges) {
    if (r.from <= fromMs && r.to >= toMs) return true;
  }
  return false;
}

export function aggregateBars(bars = [], bucketMs) {
  if (!Array.isArray(bars) || bars.length === 0) return [];
  if (!Number.isFinite(bucketMs) || bucketMs <= 0) return bars;
  const buckets = new Map();
  for (const b of bars) {
    if (!b || !Number.isFinite(b.time) || !Number.isFinite(b.close)) continue;
    const bt = Math.floor(b.time / bucketMs) * bucketMs;
    const cur = buckets.get(bt);
    if (!cur) {
      buckets.set(bt, {
        time: bt,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: Number.isFinite(b.volume) ? b.volume : 0,
      });
    } else {
      if (b.high > cur.high) cur.high = b.high;
      if (b.low < cur.low) cur.low = b.low;
      cur.close = b.close;
      cur.volume += Number.isFinite(b.volume) ? b.volume : 0;
    }
  }
  return [...buckets.values()].sort((a, b) => a.time - b.time);
}

export function createProviderDiskCache({
  cacheDir,
  maxMemEntries = 16,
  maxBarsPerSeries = 15_000,
  maxDiskFiles = 30,
  debounceMs = 800,
} = {}) {
  const memCache = new Map();
  const pendingTimers = new Map();
  const writeChains = new Map();

  function touchMem(key, entry) {
    memCache.delete(key);
    memCache.set(key, entry);
    while (memCache.size > maxMemEntries) {
      const oldestKey = memCache.keys().next().value;
      if (oldestKey === undefined) break;
      memCache.delete(oldestKey);
    }
  }

  function filePathFor(key) {
    return path.join(cacheDir, `${safeFileName(key)}.json`);
  }

  async function pruneDiskFiles() {
    if (!cacheDir || maxDiskFiles <= 0) return;
    try {
      const dirents = await fs.promises.readdir(cacheDir, { withFileTypes: true });
      const files = [];
      for (const d of dirents) {
        if (!d.isFile() || !d.name.endsWith('.json') || d.name.startsWith('_')) continue;
        const fp = path.join(cacheDir, d.name);
        try {
          const stat = await fs.promises.stat(fp);
          files.push({ fp, mtimeMs: stat.mtimeMs });
        } catch {
          // ignore race
        }
      }
      if (files.length <= maxDiskFiles) return;
      files.sort((a, b) => a.mtimeMs - b.mtimeMs);
      const removeCount = files.length - maxDiskFiles;
      for (let i = 0; i < removeCount; i += 1) {
        try {
          await fs.promises.unlink(files[i].fp);
        } catch {
          // ignore unlink error
        }
      }
    } catch {
      // ignore missing dir
    }
  }

  function loadSeries(key) {
    const existing = memCache.get(key);
    if (existing) {
      touchMem(key, existing);
      return existing;
    }

    if (cacheDir) {
      const fp = filePathFor(key);
      try {
        if (fs.existsSync(fp)) {
          const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
          if (parsed && Array.isArray(parsed.bars)) {
            const entry = {
              bars: parsed.bars.filter((b) => b && Number.isFinite(b.time) && Number.isFinite(b.close)),
              coveredRanges: Array.isArray(parsed.coveredRanges) ? parsed.coveredRanges : [],
            };
            touchMem(key, entry);
            return entry;
          }
        }
      } catch {
        // corrupt cache file; start fresh
      }
    }

    const fresh = { bars: [], coveredRanges: [] };
    touchMem(key, fresh);
    return fresh;
  }

  function scheduleWrite(key, snapshot) {
    if (!cacheDir) return;
    const prevTimer = pendingTimers.get(key);
    if (prevTimer) clearTimeout(prevTimer);

    const timer = setTimeout(() => {
      pendingTimers.delete(key);
      const prevChain = writeChains.get(key) || Promise.resolve();
      const nextChain = prevChain
        .catch(() => {})
        .then(async () => {
          const fp = filePathFor(key);
          const tmpPath = `${fp}.${process.pid}.${Date.now()}.tmp`;
          try {
            await fs.promises.mkdir(cacheDir, { recursive: true });
            await fs.promises.writeFile(tmpPath, JSON.stringify(snapshot), 'utf8');
            await fs.promises.rename(tmpPath, fp);
            await pruneDiskFiles();
          } catch {
            try {
              await fs.promises.unlink(tmpPath);
            } catch {
              // ignore
            }
          } finally {
            if (writeChains.get(key) === nextChain) {
              writeChains.delete(key);
            }
          }
        });
      writeChains.set(key, nextChain);
    }, debounceMs);

    if (typeof timer.unref === 'function') timer.unref();
    pendingTimers.set(key, timer);
  }

  function saveSeries(key, entry, stepMs = 60_000) {
    let bars = Array.isArray(entry?.bars) ? entry.bars : [];
    let coveredRanges = mergeRanges(entry?.coveredRanges || [], stepMs);

    if (bars.length > maxBarsPerSeries) {
      bars = bars.slice(-maxBarsPerSeries);
      const oldestKept = bars[0].time;
      coveredRanges = coveredRanges
        .map((r) => ({ from: Math.max(r.from, oldestKept), to: r.to }))
        .filter((r) => r.to >= r.from);
    }

    entry.bars = bars;
    entry.coveredRanges = coveredRanges;
    touchMem(key, entry);
    scheduleWrite(key, {
      updatedAt: Date.now(),
      bars,
      coveredRanges,
    });
  }

  return {
    loadSeries,
    saveSeries,
  };
}
