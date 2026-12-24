import test from 'node:test';
import assert from 'node:assert/strict';
import { createStorage } from '../js/storage.js';
import { fetchViaCorsCascade, fetchCryptoPulse } from '../js/api.js';

function makeMemoryStore() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('createStorage manages todos, settings, and cache snapshots cleanly', () => {
  const st = createStorage(makeMemoryStore());
  assert.deepEqual(st.getSettings().tgChannels, ['WatcherGuru', 'ssternenko', 'lachentyt', 'ToBeOr_Official']);

  st.saveSettings({ activeMetar: 'LRBS', tgChannels: ['lachentyt'] });
  assert.equal(st.getSettings().activeMetar, 'LRBS');
  assert.deepEqual(st.getSettings().tgChannels, ['lachentyt']);

  const item = st.addTodo('Перевірити Kindle');
  assert.equal(st.getTodos().length, 1);
  st.toggleTodo(item.id);
  assert.equal(st.getTodos()[0].done, true);
  st.clearDoneTodos();
  assert.equal(st.getTodos().length, 0);

  st.setCache('weather', { temp: 4 }, 1700000000000);
  assert.equal(st.getCache('weather').data.temp, 4);
});

test('fetchViaCorsCascade falls back to second proxy (JSON wrapper) when first fails', async () => {
  let calls = 0;
  const fakeFetch = async (url) => {
    calls += 1;
    if (calls === 1) throw new Error('Proxy 1 timeout');
    return {
      ok: true,
      text: async () => JSON.stringify({ contents: `OK_FROM_${url.slice(0, 26)}` }),
    };
  };
  const body = await fetchViaCorsCascade('https://t.me/s/incrypted', fakeFetch, 1000);
  assert.equal(calls, 2);
  assert.match(body, /^OK_FROM_/);
});

test('fetchCryptoPulse falls back to CoinGecko if Binance is blocked', async () => {
  const fakeFetch = async (url) => {
    if (url.includes('binance.com')) throw new Error('Blocked by airport Wi-Fi');
    if (url.includes('alternative.me')) {
      return { ok: true, json: async () => ({ data: [{ value: '71' }, { value: '65' }] }) };
    }
    if (url.includes('coingecko.com/api/v3/global')) {
      return { ok: true, json: async () => ({ data: { market_cap_percentage: { btc: 56.8 } } }) };
    }
    if (url.includes('coingecko.com/api/v3/simple/price')) {
      return {
        ok: true,
        json: async () => ({
          bitcoin: { usd: 97500, usd_24h_change: 1.8 },
          ethereum: { usd: 3400, usd_24h_change: -0.5 },
          solana: { usd: 190, usd_24h_change: 3.2 },
        }),
      };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const res = await fetchCryptoPulse(fakeFetch);
  assert.equal(res.fearGreedToday, 71);
  assert.equal(res.btcDominance, 56.8);
  assert.equal(res.coins[0].symbol, 'BTC');
  assert.equal(res.coins[0].price, 97500);
});
