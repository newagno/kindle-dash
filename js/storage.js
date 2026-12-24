export const DEFAULT_SETTINGS = {
  gcalUrl: '',
  tgChannels: ['WatcherGuru', 'ssternenko', 'lachentyt', 'ToBeOr_Official'],
  activeTg: 'WatcherGuru',
};

const PREFIX = 'kindle_dash_v3_';

function makeFallbackStore() {
  const mem = new Map();
  return {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
}

export function isValidAppsScriptUrl(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    return u.protocol === 'https:' && u.hostname === 'script.google.com' && u.pathname.startsWith('/macros/');
  } catch {
    return false;
  }
}

export function createStorage(rawStore) {
  let store = rawStore;
  if (!store) {
    try {
      store = globalThis.localStorage || makeFallbackStore();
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
      const activeTg = channels.includes(saved.activeTg) ? saved.activeTg : channels[0];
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
        const trimmed = String(partial.gcalUrl || '').trim();
        next.gcalUrl = trimmed;
      }
      if (Array.isArray(partial.tgChannels)) {
        next.tgChannels = partial.tgChannels
          .map((c) => String(c).replace(/^@/, '').replace(/[^a-zA-Z0-9_]/g, '').trim())
          .filter(Boolean)
          .slice(0, 4);
        if (next.tgChannels.length === 0) next.tgChannels = [...DEFAULT_SETTINGS.tgChannels];
        if (!next.tgChannels.includes(next.activeTg)) next.activeTg = next.tgChannels[0];
      }
      writeJson('settings', next);
      return next;
    },
  };
}

export const storage = createStorage();
