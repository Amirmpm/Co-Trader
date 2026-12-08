/* data.js — static market-data loader. Production never calls an application API. */
'use strict';

const SYMBOLS = Market.INSTRUMENTS.map(item => Object.assign({}, item, {
  lot:item.contractSize || 1, qtyName:item.positionUnit,
}));

const DataStore = {
  manifest: null,
  cache: {},
  loading: {},
  reports: {},

  async init() {
    let manifest;
    try {
      const response = await fetch('data/manifest.json', {cache:'no-cache'});
      if (response.ok) manifest = await response.json();
    } catch (_) { /* gzip manifest is the static fallback */ }
    if (!manifest) manifest = await this.fetchGz('data/manifest.json.gz');
    this.validateManifest(manifest);
    this.manifest = manifest;
    return manifest;
  },

  validateManifest(manifest) {
    if (!manifest || !Array.isArray(manifest.symbols)) throw new Error('Invalid market-data manifest');
    const keys = new Set(), symbols = new Set();
    for (const entry of manifest.symbols) {
      if (!entry || !entry.short || !entry.sym) throw new Error('Manifest symbol is missing short/symbol');
      if (!/^[a-z0-9_-]+$/i.test(entry.short)) throw new Error('Manifest symbol key is unsafe');
      const key = Market.canonicalKey(entry.short);
      const meta = Market.instrument(key);
      if (!meta) throw new Error(`Manifest instrument is not registered: ${entry.short}`);
      if (Market.canonicalKey(entry.sym) !== key) throw new Error(`Manifest source/key mismatch: ${entry.sym} → ${key}`);
      for (const tf of ['m5','d1']) {
        const stats = entry[tf];
        if (!stats || !Number.isInteger(stats.n) || stats.n <= 0 || !Number.isFinite(stats.t0) || !Number.isFinite(stats.t1))
          throw new Error(`Manifest ${key} ${tf} coverage is invalid`);
        const file = entry.files?.[tf];
        if (!file || !Number.isInteger(file.bytes) || file.bytes <= 0 || !/^[a-f0-9]{64}$/i.test(file.sha256 || ''))
          throw new Error(`Manifest ${key} ${tf} file integrity metadata is missing`);
      }
      if (keys.has(key)) throw new Error(`Duplicate instrument mapping in manifest: ${entry.short} → ${key}`);
      if (symbols.has(entry.sym)) throw new Error(`Duplicate source symbol in manifest: ${entry.sym}`);
      keys.add(key); symbols.add(entry.sym);
    }
  },

  async fetchGz(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status} ← ${url}`);
    const buffer = await response.arrayBuffer();
    let text;
    if (url.endsWith('.gz')) {
      if (typeof DecompressionStream === 'undefined') throw new Error('This browser does not support gzip decompression');
      const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
      text = await new Response(stream).text();
    } else text = new TextDecoder().decode(buffer);
    return JSON.parse(text);
  },

  async load(key) {
    key = Market.canonicalKey(key);
    if (this.cache[key]) return this.cache[key];
    if (this.loading[key]) return this.loading[key];
    this.loading[key] = (async () => {
      const info = (this.manifest?.symbols || []).find(item => Market.canonicalKey(item.short) === key);
      if (!info) throw new Error(`Symbol is not in the manifest: ${key}`);
      let m5, d1, source = 'network';
      try {
        [m5,d1] = await Promise.all([
          this.fetchGz(`data/${key}-5m.json.gz`),
          this.fetchGz(`data/${key}-1d.json.gz`),
        ]);
      } catch (networkError) {
        const stored = typeof OfflineStore !== 'undefined' ? await OfflineStore.getDataset(key).catch(() => null) : null;
        if (!stored) throw networkError;
        m5 = {rows:stored.m5}; d1 = {rows:stored.d1}; source = 'indexeddb';
      }
      const m5Report = Market.validateOHLC(m5.rows, {expectedMs:3e5, completedThrough:info.completeThrough});
      const d1Report = Market.validateOHLC(d1.rows, {expectedMs:864e5, completedThrough:info.completeThrough});
      if (!m5Report.valid) throw new Error(`${key} 5m data failed validation: ${m5Report.errors[0]}`);
      if (!d1Report.valid) throw new Error(`${key} 1d data failed validation: ${d1Report.errors[0]}`);
      const meta = Market.instrument(key);
      const pack = {
        info:Object.assign({}, info, meta ? {name:info.name || meta.name, nameEn:meta.nameEn, icon:info.icon || meta.icon} : {}),
        key, m5:m5.rows, d1:d1.rows,
        prec:m5.prec ?? info.prec ?? meta?.prec ?? 2,
        reports:{m5:m5Report,d1:d1Report}, source,
      };
      this.cache[key] = pack;
      this.reports[key] = pack.reports;
      if (source === 'network' && typeof OfflineStore !== 'undefined') {
        OfflineStore.putDataset(key, pack).catch(() => {}); // quota failure must not block chart use
      }
      return pack;
    })();
    try { return await this.loading[key]; }
    finally { delete this.loading[key]; }
  },

  lastTs(pack, tf) {
    const rows = tf === '1d' ? pack.d1 : pack.m5;
    return rows.length ? rows[rows.length - 1][0] : 0;
  },
};
