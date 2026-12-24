export const DEFAULT_SETTINGS = {
  gcalUrl: 'https://script.google.com/macros/s/AKfycbzUme2Q7ootudZAOl3hwSmavE_dbJAoUBo5bsFON0iVvlVyDFIuOHiZl6-OTYslSB9P/exec?token=2128506',
  tgChannels: ['WatcherGuru', 'ssternenko', 'lachentyt', 'ToBeOr_Official'],
  activeTg: 'WatcherGuru',
  activeMetar: 'LROP',
};

const PREFIX = 'kindle_dash_v2_';

function makeFallbackStore() {
  const mem = new Map();
  return {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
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
      if (Array.isArray(partial.tgChannels)) {
        next.tgChannels = partial.tgChannels
          .map((c) => String(c).replace(/^@/, '').trim())
          .filter(Boolean)
          .slice(0, 4);
        if (next.tgChannels.length === 0) next.tgChannels = [...DEFAULT_SETTINGS.tgChannels];
        if (!next.tgChannels.includes(next.activeTg)) next.activeTg = next.tgChannels[0];
      }
      writeJson('settings', next);
      return next;
    },
    getTodos() {
      return readJson('todos', []);
    },
    addTodo(text) {
      const clean = String(text || '').trim();
      if (!clean) return null;
      const todos = this.getTodos();
      const item = { id: `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, text: clean, done: false };
      todos.unshift(item);
      writeJson('todos', todos.slice(0, 20));
      return item;
    },
    toggleTodo(id) {
      const todos = this.getTodos().map((t) => (t.id === id ? { ...t, done: !t.done } : t));
      writeJson('todos', todos);
      return todos;
    },
    clearDoneTodos() {
      const todos = this.getTodos().filter((t) => !t.done);
      writeJson('todos', todos);
      return todos;
    },
  };
}

export const storage = createStorage();
