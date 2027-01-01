import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import WebSocket from 'ws';
import { updateEnvVars } from '../env.mjs';

const CATEGORY_COUNT_KEYS = ['all', 'crypto', 'stock', 'tradfi', 'index', 'forex', 'metal', 'commodity'];

export function mergeCategoryCounts(...maps) {
  const out = {};
  for (const k of CATEGORY_COUNT_KEYS) out[k] = 0;
  for (const m of maps) {
    if (!m || typeof m !== 'object') continue;
    for (const k of CATEGORY_COUNT_KEYS) {
      out[k] += Number(m[k] || 0);
    }
  }
  return out;
}

export function dedupeSymbolItems(items) {
  const seen = new Set();
  const out = [];
  for (const it of items) {
    if (!it?.symbol || seen.has(it.symbol)) continue;
    seen.add(it.symbol);
    out.push(it);
  }
  return out;
}

function parseCsvList(raw) {
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

class ProviderRegistry {
  constructor() {
    /** @type {any[]} */
    this.providers = [];
    this.byId = new Map();
    this.initialized = false;
  }

  async init({ rootDir, serverDir, cacheRoot }) {
    this.providers = [];
    this.byId.clear();

    const builtinDir = path.join(serverDir, 'providers');
    const envExtra = String(process.env.GZCHART_EXTRA_PROVIDERS_DIR || '').trim();
    const extraDir = envExtra
      ? path.resolve(rootDir, envExtra)
      : path.join(serverDir, 'providers.local');

    const ctx = {
      rootDir,
      serverDir,
      cacheRoot: cacheRoot || path.join(serverDir, '.cache'),
      WebSocket,
      updateEnvVars,
    };

    const enabledList = parseCsvList(process.env.ENABLED_PROVIDERS);
    const disabledSet = new Set(parseCsvList(process.env.DISABLED_PROVIDERS));
    const enabledSet = enabledList.length > 0 ? new Set(enabledList) : null;

    const loadedById = new Map();

    const loadFromDir = async (dir, sourceLabel) => {
      if (!fs.existsSync(dir)) return;
      let entries = [];
      try {
        entries = fs
          .readdirSync(dir, { withFileTypes: true })
          .filter(
            (d) =>
              d.isFile() &&
              d.name.endsWith('.mjs') &&
              d.name !== 'registry.mjs' &&
              !d.name.startsWith('_') &&
              !d.name.endsWith('.test.mjs')
          )
          .map((d) => d.name)
          .sort();
      } catch (err) {
        console.warn(`[Providers] Cannot read ${sourceLabel} dir ${dir}:`, err?.message || err);
        return;
      }

      for (const file of entries) {
        const filePath = path.join(dir, file);
        try {
          const mod = await import(pathToFileURL(filePath).href);
          if (typeof mod?.createProvider !== 'function') {
            console.warn(`[Providers] Skipping ${file} (${sourceLabel}): missing createProvider export`);
            continue;
          }
          const provider = await mod.createProvider(ctx);
          if (!provider || typeof provider.id !== 'string' || !provider.id.trim()) {
            console.warn(`[Providers] Skipping ${file} (${sourceLabel}): invalid provider id`);
            continue;
          }
          const id = provider.id.trim().toLowerCase();
          if (enabledSet && !enabledSet.has(id)) continue;
          if (disabledSet.has(id)) continue;
          loadedById.set(id, {
            ...provider,
            id,
            priority: typeof provider.priority === 'number' ? provider.priority : 100,
            exchanges: Array.isArray(provider.exchanges) ? provider.exchanges : [],
            sourceTabs: Array.isArray(provider.sourceTabs) ? provider.sourceTabs : [],
            defaultCatalog:
              provider.defaultCatalog && typeof provider.defaultCatalog === 'object'
                ? provider.defaultCatalog
                : {},
          });
        } catch (err) {
          console.warn(
            `[Providers] Failed to load ${file} (${sourceLabel}):`,
            err?.message || err
          );
        }
      }
    };

    await loadFromDir(builtinDir, 'builtin');
    await loadFromDir(extraDir, 'extra');

    this.providers = [...loadedById.values()].sort((a, b) => a.priority - b.priority);
    for (const p of this.providers) {
      this.byId.set(p.id, p);
    }
    this.initialized = true;
    return this.providers;
  }

  getProviders() {
    return this.providers;
  }

  getActiveProviders() {
    return this.providers.filter((p) => {
      try {
        return typeof p.isConfigured === 'function' ? Boolean(p.isConfigured()) : true;
      } catch {
        return false;
      }
    });
  }

  getProviderById(id) {
    if (!id) return null;
    return this.byId.get(String(id).trim().toLowerCase()) || null;
  }

  getFallbackProvider() {
    return (
      this.providers.find((p) => p.isDefaultFallback && this.isProviderConfigured(p)) ||
      this.providers.find((p) => p.isDefaultFallback) ||
      this.getActiveProviders()[0] ||
      this.providers[0] ||
      null
    );
  }

  isProviderConfigured(provider) {
    if (!provider) return false;
    try {
      return typeof provider.isConfigured === 'function' ? Boolean(provider.isConfigured()) : true;
    } catch {
      return false;
    }
  }

  getDefaultSymbol() {
    for (const p of this.getActiveProviders()) {
      if (typeof p.defaultSymbol === 'string' && p.defaultSymbol.trim()) {
        return p.defaultSymbol.trim();
      }
    }
    return 'BINANCE:BTCUSDT.P';
  }

  resolveProviderSync(symbol) {
    const raw = String(symbol || '').trim();
    if (!raw) return null;
    const upper = raw.toUpperCase();
    // 1. Explicit wrapper prefixes (e.g. "TV:") always win over wildcard matchers
    for (const p of this.providers) {
      if (!this.isProviderConfigured(p)) continue;
      const wp = typeof p.wrapperPrefix === 'string' ? p.wrapperPrefix.trim().toUpperCase() : '';
      if (wp && upper.startsWith(wp)) return p;
    }
    for (const p of this.providers) {
      const wp = typeof p.wrapperPrefix === 'string' ? p.wrapperPrefix.trim().toUpperCase() : '';
      if (wp && upper.startsWith(wp)) return p;
    }
    // 2. Prefer configured explicit matches in priority order
    for (const p of this.providers) {
      if (!this.isProviderConfigured(p)) continue;
      if (typeof p.matchesSymbol === 'function' && p.matchesSymbol(raw)) {
        return p;
      }
    }
    // 3. Fall back to explicit match even if unconfigured (gives clear error instead of misrouting)
    for (const p of this.providers) {
      if (typeof p.matchesSymbol === 'function' && p.matchesSymbol(raw)) {
        return p;
      }
    }
    return null;
  }

  async resolveProviderAsync(symbol) {
    const syncHit = this.resolveProviderSync(symbol);
    if (syncHit) return syncHit;

    const raw = String(symbol || '').trim();
    if (!raw) return null;

    for (const p of this.providers) {
      if (!this.isProviderConfigured(p) || typeof p.hasSymbol !== 'function') continue;
      try {
        if (await p.hasSymbol(raw)) return p;
      } catch {
        // ignore probe error
      }
    }

    return this.getFallbackProvider();
  }

  resolveProviderForMarket(market) {
    const m = String(market || '').trim().toLowerCase();
    if (!m || m === 'all') return null;
    for (const p of this.providers) {
      if (p.id === m) return p;
      if (typeof p.matchesMarketFilter === 'function' && p.matchesMarketFilter(m)) {
        return p;
      }
      if (Array.isArray(p.sourceTabs) && p.sourceTabs.some((t) => t.id === m)) {
        return p;
      }
    }
    return null;
  }

  normalizeSymbol(raw) {
    let s = String(raw || '').trim().toUpperCase();
    if (!s) return '';
    const provider = this.resolveProviderSync(s);
    if (provider && typeof provider.normalizeSymbol === 'function') {
      return provider.normalizeSymbol(s);
    }
    for (const p of this.providers) {
      const wp = typeof p.wrapperPrefix === 'string' ? p.wrapperPrefix.toUpperCase() : '';
      if (wp && s.startsWith(wp)) {
        s = s.slice(wp.length);
        break;
      }
    }
    return s;
  }

  getWrapperPrefixes() {
    const set = new Set();
    for (const p of this.providers) {
      if (typeof p.wrapperPrefix === 'string' && p.wrapperPrefix.trim()) {
        set.add(p.wrapperPrefix.trim().toUpperCase());
      }
    }
    return [...set];
  }

  getPublicProvidersMeta() {
    const exchanges = new Set();
    const wrapperPrefixes = new Set();
    const sourceTabs = [];
    const providers = [];

    for (const p of this.providers) {
      const configured = this.isProviderConfigured(p);
      const pExchanges = p.exchanges.map((e) => String(e).trim().toLowerCase()).filter(Boolean);
      for (const e of pExchanges) exchanges.add(e);
      if (typeof p.wrapperPrefix === 'string' && p.wrapperPrefix.trim()) {
        wrapperPrefixes.add(p.wrapperPrefix.trim().toUpperCase());
      }
      const tabs = p.sourceTabs.map((t) => ({
        ...t,
        providerId: p.id,
        configured,
      }));
      if (configured) {
        sourceTabs.push(...tabs);
      }
      providers.push({
        id: p.id,
        name: p.name || p.id,
        configured,
        isDefaultFallback: Boolean(p.isDefaultFallback),
        is247: Boolean(p.is247),
        supportsDepth: typeof p.getDepth === 'function',
        defaultSymbol: p.defaultSymbol || null,
        exchanges: pExchanges,
        wrapperPrefix: p.wrapperPrefix || null,
        sourceTabs: tabs,
        defaultCatalog: p.defaultCatalog || {},
      });
    }

    return {
      providers,
      sourceTabs,
      exchanges: [...exchanges],
      wrapperPrefixes: [...wrapperPrefixes],
    };
  }

  getAllStatuses() {
    const out = {};
    for (const p of this.providers) {
      try {
        out[p.id] = typeof p.getStatus === 'function' ? p.getStatus() : { configured: this.isProviderConfigured(p) };
      } catch (err) {
        out[p.id] = { configured: false, error: err?.message || 'status error' };
      }
    }
    return out;
  }

  async handleProviderRoute(req, res, pathname, parsedUrl, helpers) {
    for (const p of this.providers) {
      if (typeof p.handleHttpRoute !== 'function') continue;
      const handled = await p.handleHttpRoute(req, res, pathname, parsedUrl, helpers);
      if (handled) return true;
    }
    return false;
  }

  async getCatalogAll({ market = 'all', category = 'all' }) {
    const m = String(market || 'all').trim().toLowerCase();
    const cat = String(category || 'all').trim().toLowerCase();
    if (m !== 'all') {
      const target = this.resolveProviderForMarket(m);
      if (!target || !this.isProviderConfigured(target)) {
        return { items: [], source: target?.id || m };
      }
      const items = await target.getCatalog(m, cat).catch(() => []);
      return { items: Array.isArray(items) ? items : [], source: target.id };
    }

    const active = this.getActiveProviders();
    const settled = await Promise.allSettled(active.map((p) => p.getCatalog('all', cat)));
    const items = [];
    for (const r of settled) {
      if (r.status === 'fulfilled' && Array.isArray(r.value)) {
        items.push(...r.value);
      }
    }
    return { items, source: active.length === 1 ? active[0].id : 'mixed' };
  }

  async searchAll({ q = '', market = 'all', category = 'all', limit = 80 }) {
    const m = String(market || 'all').trim().toLowerCase();
    const cat = String(category || 'all').trim().toLowerCase();
    const trimmedQ = String(q || '').trim();

    if (m !== 'all') {
      const target = this.resolveProviderForMarket(m);
      if (!target || !this.isProviderConfigured(target)) {
        return { items: [], categoryCounts: mergeCategoryCounts(), source: target?.id || m };
      }
      const [items, counts] = await Promise.all([
        target.searchSymbols(trimmedQ, m, cat, limit).catch(() => []),
        target.getCategoryCounts(m).catch(() => mergeCategoryCounts()),
      ]);
      return {
        items: Array.isArray(items) ? items : [],
        categoryCounts: mergeCategoryCounts(counts),
        source: target.id,
      };
    }

    const active = this.getActiveProviders();
    const countsPromise = Promise.allSettled(
      active.map((p) => p.getCategoryCounts('all'))
    ).then((settled) =>
      mergeCategoryCounts(
        ...settled.map((r) => (r.status === 'fulfilled' ? r.value : null))
      )
    );

    const perProviderLimit = active.length > 1 ? Math.max(20, Math.ceil(limit / 2)) : limit;
    const searchPromises = active.map(async (p) => {
      if (!trimmedQ && (!cat || cat === 'all') && typeof p.getFeaturedSymbols === 'function') {
        return { provider: p, items: await p.getFeaturedSymbols() };
      }
      return {
        provider: p,
        items: await p.searchSymbols(trimmedQ, 'all', cat, perProviderLimit),
      };
    });

    const [settledSearches, categoryCounts] = await Promise.all([
      Promise.allSettled(searchPromises),
      countsPromise,
    ]);

    const buckets = settledSearches
      .filter((r) => r.status === 'fulfilled' && Array.isArray(r.value.items))
      .map((r) => r.value);

    let items;
    if (!trimmedQ) {
      if (!cat || cat === 'all') {
        items = dedupeSymbolItems(buckets.flatMap((b) => b.items)).slice(0, limit);
      } else {
        const sliceCap = buckets.length > 1 ? Math.ceil(limit / buckets.length) : limit;
        items = dedupeSymbolItems([
          ...buckets.flatMap((b) => b.items.slice(0, sliceCap)),
          ...buckets.flatMap((b) => b.items),
        ]).slice(0, limit);
      }
    } else {
      const qUpper = trimmedQ.toUpperCase();
      const isExact = (it) =>
        Boolean(
          qUpper &&
            (it.ticker?.toUpperCase() === qUpper ||
              it.symbol?.toUpperCase() === qUpper ||
              it.apiSymbol?.toUpperCase() === qUpper)
        );
      items = dedupeSymbolItems([
        ...buckets.flatMap((b) => b.items.filter(isExact)),
        ...buckets.flatMap((b) => b.items.slice(0, b.provider.isDefaultFallback ? b.items.length : 25)),
        ...buckets.flatMap((b) => b.items),
      ]).slice(0, limit);
    }

    return {
      items,
      categoryCounts,
      source: active.length === 1 ? active[0].id : 'mixed',
    };
  }

  async getQuotesForSymbols(symbols) {
    const clean = (Array.isArray(symbols) ? symbols : [])
      .map((s) => String(s || '').trim())
      .filter(Boolean);
    if (clean.length === 0) return {};

    const buckets = new Map();
    for (const sym of clean) {
      const p = this.resolveProviderSync(sym) || this.getFallbackProvider();
      if (!p || !this.isProviderConfigured(p)) continue;
      let list = buckets.get(p);
      if (!list) {
        list = [];
        buckets.set(p, list);
      }
      list.push(sym);
    }

    const settled = await Promise.allSettled(
      [...buckets.entries()].map(async ([p, list]) => p.getQuotes(list))
    );
    const out = {};
    for (const r of settled) {
      if (r.status === 'fulfilled' && r.value && typeof r.value === 'object') {
        Object.assign(out, r.value);
      }
    }
    return out;
  }
}

export const providerRegistry = new ProviderRegistry();

export async function initProviderRegistry(opts) {
  return providerRegistry.init(opts);
}
