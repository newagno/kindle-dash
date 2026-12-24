export const DEFAULT_SETTINGS = {
  gcalUrl: '',
  tgChannels: ['WatcherGuru', 'ssternenko', 'lachentyt', 'ToBeOr_Official'],
  activeTg: 'WatcherGuru',
  busWalkMin: 4,
};

const PREFIX = 'kindle_dash_v3_';

function makeFallbackStore() {
  const mem = {};
  return {
    getItem(k) {
      return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null;
    },
    setItem(k, v) {
      mem[k] = String(v);
    },
    removeItem(k) {
      delete mem[k];
    },
  };
}

export function isValidAppsScriptUrl(raw) {
  const s = String(raw || '').trim();
  return /^https:\/\/script\.google\.com\/macros\/[^\s]+$/i.test(s);
}

export function createStorage(rawStore) {
  let store = rawStore;
  if (!store) {
    try {
      const root = typeof window !== 'undefined' ? window : globalThis;
      store = root.localStorage || makeFallbackStore();
      store.setItem(`${PREFIX}probe`, '1');
      store.removeItem(`${PREFIX}probe`);
    } catch {
      store = makeFallbackStore();
    }
  }

  function readJson(key, fallback) {
    try {
      const raw = store.getItem(PREFIX + key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJson(key, val) {
    try {
      store.setItem(PREFIX + key, JSON.stringify(val));
    } catch {
      // Ignore quota errors on restricted browsers
    }
  }

  return {
    getCache(name) {
      return readJson(`cache_${name}`, null);
    },
    setCache(name, data, savedAt = Date.now()) {
      const payload = { data, savedAt };
      writeJson(`cache_${name}`, payload);
      return payload;
    },
    getSettings() {
      const saved = readJson('settings', {});
      const channels = Array.isArray(saved.tgChannels) && saved.tgChannels.length > 0
        ? saved.tgChannels
        : DEFAULT_SETTINGS.tgChannels;
      const activeTg = channels.indexOf(saved.activeTg) !== -1 ? saved.activeTg : channels[0];
      return {
        ...DEFAULT_SETTINGS,
        ...saved,
        tgChannels: channels,
        activeTg,
      };
    },
    saveSettings(partial) {
      const cur = this.getSettings();
      const next = { ...cur, ...partial };
      if (partial.gcalUrl !== undefined) {
        next.gcalUrl = String(partial.gcalUrl || '').trim();
      }
      if (partial.busWalkMin !== undefined) {
        const w = Math.round(Number(partial.busWalkMin));
        next.busWalkMin = isNaN(w) ? DEFAULT_SETTINGS.busWalkMin : Math.max(0, Math.min(30, w));
      }
      if (Array.isArray(partial.tgChannels)) {
        next.tgChannels = partial.tgChannels
          .map((c) => String(c).replace(/^@/, '').replace(/[^a-zA-Z0-9_]/g, '').trim())
          .filter(Boolean)
          .slice(0, 4);
        if (next.tgChannels.length === 0) next.tgChannels = DEFAULT_SETTINGS.tgChannels.slice();
        if (next.tgChannels.indexOf(next.activeTg) === -1) next.activeTg = next.tgChannels[0];
      }
      writeJson('settings', next);
      return next;
    },
  };
}

export const storage = createStorage();
