import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createStorage, isValidAppsScriptUrl, DEFAULT_SETTINGS } from '../js/storage.js';
import { fetchViaCorsCascade, fetchCryptoPulse, extractFapiMetrics } from '../js/api.js';

function makeMemoryStore() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('DEFAULT_SETTINGS has no leaked Apps Script secret and uses the 4 user channels', () => {
  assert.equal(DEFAULT_SETTINGS.gcalUrl, '');
  assert.deepEqual(DEFAULT_SETTINGS.tgChannels, ['WatcherGuru', 'ssternenko', 'lachentyt', 'ToBeOr_Official']);
});

test('isValidAppsScriptUrl accepts real GAS macros URLs and rejects spoofed hosts', () => {
  assert.equal(isValidAppsScriptUrl('https://script.google.com/macros/s/ABC123/exec?token=xyz'), true);
  assert.equal(isValidAppsScriptUrl('https://evil.com/?script.google.com/macros/s/ABC'), false);
  assert.equal(isValidAppsScriptUrl('http://script.google.com/macros/s/ABC/exec'), false);
  assert.equal(isValidAppsScriptUrl('javascript:alert(1)'), false);
});

test('createStorage manages settings and cache without todo methods', () => {
  const st = createStorage(makeMemoryStore());
  assert.equal(typeof st.addTodo, 'undefined');
  st.saveSettings({ tgChannels: ['@lachentyt', 'bad!name'] });
  assert.deepEqual(st.getSettings().tgChannels, ['lachentyt', 'badname']);
  st.setCache('weather', { temp: 4 }, 1700000000000);
  assert.equal(st.getCache('weather').data.temp, 4);
});

test('extractFapiMetrics returns watchlist 8 coins and top-10 volatility (>10M) sorted desc', () => {
  const sample = [
    { symbol: 'BTCUSDT', lastPrice: '48000', priceChangePercent: '2.5', highPrice: '49000', lowPrice: '47000', quoteVolume: '1000000000' },
    { symbol: 'ETHUSDT', lastPrice: '1500', priceChangePercent: '1.2', highPrice: '1550', lowPrice: '1450', quoteVolume: '500000000' },
    { symbol: 'SOLUSDT', lastPrice: '60', priceChangePercent: '3.0', highPrice: '63', lowPrice: '57', quoteVolume: '200000000' },
    { symbol: 'BNBUSDT', lastPrice: '620', priceChangePercent: '1.0', highPrice: '630', lowPrice: '610', quoteVolume: '400000000' },
    { symbol: 'HYPEUSDT', lastPrice: '69', priceChangePercent: '2.4', highPrice: '72', lowPrice: '66', quoteVolume: '300000000' },
    { symbol: 'ZECUSDT', lastPrice: '750', priceChangePercent: '5.5', highPrice: '800', lowPrice: '700', quoteVolume: '400000000' },
    { symbol: 'LITUSDT', lastPrice: '2.4', priceChangePercent: '6.1', highPrice: '2.7', lowPrice: '2.1', quoteVolume: '12000000' },
    { symbol: 'ANTUSDT', lastPrice: '157', priceChangePercent: '2.1', highPrice: '165', lowPrice: '150', quoteVolume: '500000000' },
    { symbol: 'LOWVOLUSDT', lastPrice: '1', priceChangePercent: '50', highPrice: '2', lowPrice: '1', quoteVolume: '1000000' },
  ];
  const { coins, top10 } = extractFapiMetrics(sample, { BTCUSDT: 0.0001 });
  assert.equal(coins.length, 8);
  assert.equal(coins[0].fundingRate, 0.0001);
  assert.equal(top10.some((x) => x.symbol === 'LOWVOL'), false);
  assert.equal(top10[0].symbol, 'LIT'); // 12M > 10M threshold included!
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
  const body = await fetchViaCorsCascade('https://t.me/s/WatcherGuru', fakeFetch, 1000);
  assert.equal(calls, 2);
  assert.match(body, /^OK_FROM_/);
});

test('fetchCryptoPulse falls back to CoinGecko if Binance is blocked', async () => {
  const fakeFetch = async (url) => {
    if (url.includes('binance.com')) throw new Error('Blocked');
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
          binancecoin: { usd: 620, usd_24h_change: 0.9 },
          hyperliquid: { usd: 69, usd_24h_change: 2.1 },
          zcash: { usd: 750, usd_24h_change: 5.0 },
        }),
      };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const res = await fetchCryptoPulse(fakeFetch);
  assert.equal(res.fearGreedToday, 71);
  assert.equal(res.btcDominance, 56.8);
  assert.equal(res.coins[0].symbol, 'BTC');
  assert.equal(res.coins.length, 6);
});

test('dist/bundle.js is pure ES5 with no modern syntax, no Intl, and no leaked secrets', () => {
  const bundle = fs.readFileSync(new URL('../dist/bundle.js', import.meta.url), 'utf8');
  assert.ok(bundle.length > 5000);
  assert.equal(/\b(const|let|async)\b/.test(bundle), false);
  assert.equal(/=>/.test(bundle), false);
  assert.equal(/\bIntl\b/.test(bundle), false);
  assert.equal(/\bURLSearchParams\b/.test(bundle), false);
  assert.equal(/regenerator/i.test(bundle), false);
  assert.equal(bundle.includes('2128506'), false);
});
