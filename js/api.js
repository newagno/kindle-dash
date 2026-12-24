import { parseTelegramChannelHtml } from './advisor.js';
import { isValidAppsScriptUrl } from './storage.js';

const BUCHAREST = { lat: 44.4268, lon: 26.1025 };
export const WATCHLIST_SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'HYPEUSDT', 'ZECUSDT', 'LITUSDT', 'ANTUSDT'];
export const BUS_STOP_ID = '10900';

function getDefaultFetch(fetchImpl) {
  if (fetchImpl) return fetchImpl;
  const root = typeof window !== 'undefined' ? window : globalThis;
  return root.fetch;
}

export function fetchWithTimeout(url, timeoutMs = 6000, fetchImpl) {
  const fn = getDefaultFetch(fetchImpl);
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      if (ctrl) {
        try { ctrl.abort(); } catch { /* ignore */ }
      }
      const err = new Error('TIMEOUT');
      err.name = 'AbortError';
      reject(err);
    }, timeoutMs);
  });

  const opts = ctrl ? { signal: ctrl.signal, cache: 'no-store' } : { cache: 'no-store' };
  const req = Promise.resolve()
    .then(() => fn(url, opts))
    .then((res) => {
      if (!res || !res.ok) throw new Error(`HTTP ${res ? res.status : 0}`);
      return res;
    });

  return Promise.race([req, timeoutPromise]).then(
    (res) => {
      if (timer) clearTimeout(timer);
      return res;
    },
    (err) => {
      if (timer) clearTimeout(timer);
      throw err;
    }
  );
}

export function fetchViaCorsCascade(targetUrl, fetchImpl, timeoutMs = 3500) {
  const enc = encodeURIComponent(targetUrl);
  const candidates = [
    { url: `https://api.allorigins.win/raw?url=${enc}`, unwrapJson: false },
    { url: `https://api.allorigins.win/get?url=${enc}`, unwrapJson: true },
    { url: `https://api.codetabs.com/v1/proxy?quest=${enc}`, unwrapJson: false },
  ];

  function tryIndex(idx, lastErr) {
    if (idx >= candidates.length) {
      return Promise.reject(lastErr || new Error('All CORS proxies failed'));
    }
    const c = candidates[idx];
    return fetchWithTimeout(c.url, timeoutMs, fetchImpl)
      .then((res) => res.text())
      .then((raw) => {
        const text = c.unwrapJson ? JSON.parse(raw).contents : raw;
        if (text && text.trim().length > 10 && text.indexOf('cf-error-details') === -1) {
          return text;
        }
        return tryIndex(idx + 1, new Error('Empty proxy body'));
      })
      .catch((err) => tryIndex(idx + 1, err));
  }

  return tryIndex(0, null);
}

function buildBridgeUrl(gcalUrl, extraParams) {
  const clean = String(gcalUrl || '').trim();
  if (!isValidAppsScriptUrl(clean)) return null;
  const parts = [];
  const keys = Object.keys(extraParams || {});
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(extraParams[k]))}`);
  }
  if (parts.length === 0) return clean;
  const sep = clean.indexOf('?') !== -1 ? '&' : '?';
  return `${clean}${sep}${parts.join('&')}`;
}

export function fetchAllViaBridge(gcalUrl, tgChannels = [], fetchImpl) {
  const bridgeUrl = buildBridgeUrl(gcalUrl, {
    mode: 'all',
    tg: (tgChannels || []).slice(0, 4).join(','),
  });
  if (!bridgeUrl) return Promise.resolve(null);
  return fetchWithTimeout(bridgeUrl, 12000, fetchImpl)
    .then((res) => res.json())
    .then((data) => {
      if (!data || data.error || !('metar' in data) || !('calendar' in data)) return null;
      return data;
    });
}

export function fetchWeatherBucharest(fetchImpl) {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${BUCHAREST.lat}&longitude=${BUCHAREST.lon}` +
    `&current=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index` +
    `&hourly=apparent_temperature,precipitation_probability,precipitation,wind_gusts_10m` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_gusts_10m_max,sunrise,sunset,uv_index_max` +
    `&timezone=Europe%2FBucharest&forecast_days=7`;
  return fetchWithTimeout(url, 6500, fetchImpl).then((res) => res.json());
}

export function fetchAirQualityBucharest(fetchImpl) {
  const url =
    `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${BUCHAREST.lat}&longitude=${BUCHAREST.lon}` +
    `&current=european_aqi,pm10,pm2_5,carbon_monoxide&timezone=Europe%2FBucharest`;
  return fetchWithTimeout(url, 6500, fetchImpl).then((res) => res.json());
}

export function fetchMetarBucharest(fetchImpl, gcalUrl = '') {
  const target = 'https://aviationweather.gov/api/data/metar?ids=LROP&format=json';
  const bridgeUrl = buildBridgeUrl(gcalUrl, { mode: 'metar' });
  const req = bridgeUrl
    ? fetchWithTimeout(bridgeUrl, 14000, fetchImpl).then((r) => r.text())
    : fetchViaCorsCascade(target, fetchImpl, 4500);
  return req.then((body) => {
    const arr = JSON.parse(body);
    const byStation = {};
    if (Array.isArray(arr)) {
      for (let i = 0; i < arr.length; i += 1) {
        const item = arr[i];
        if (item && item.icaoId && item.rawOb) byStation[item.icaoId] = item.rawOb;
      }
    }
    if (!byStation.LROP) throw new Error('METAR LROP unavailable');
    return { stations: { LROP: byStation.LROP }, isFallbackModel: false };
  });
}

export function extractFapiMetrics(arr, fundMap = {}) {
  if (!Array.isArray(arr)) return { coins: [], top10: [] };
  const bySym = {};
  const vol = [];

  for (let i = 0; i < arr.length; i += 1) {
    const x = arr[i];
    if (!x || !x.symbol) continue;
    bySym[x.symbol] = x;
    const qv = Number(x.quoteVolume || 0);
    const lo = Number(x.lowPrice || 0);
    const hi = Number(x.highPrice || 0);
    const sym = String(x.symbol);
    if (sym.slice(-4) === 'USDT' && qv >= 10000000 && lo > 0) {
      vol.push({
        symbol: sym.slice(0, -4),
        volatilityPct: ((hi - lo) / lo) * 100,
        change24h: Number(x.priceChangePercent || 0),
        quoteVolM: Math.round(qv / 1000000),
      });
    }
  }

  vol.sort((a, b) => b.volatilityPct - a.volatilityPct);

  const coins = [];
  for (let i = 0; i < WATCHLIST_SYMBOLS.length; i += 1) {
    const sym = WATCHLIST_SYMBOLS[i];
    const row = bySym[sym];
    if (row) {
      coins.push({
        symbol: sym.slice(0, -4),
        price: Number(row.lastPrice || 0),
        change24h: Number(row.priceChangePercent || 0),
        fundingRate: fundMap[sym] !== undefined ? fundMap[sym] : null,
      });
    }
  }

  return { coins, top10: vol.slice(0, 10) };
}

export function fetchCryptoPulse(fetchImpl) {
  const fngTask = fetchWithTimeout('https://api.alternative.me/fng/?limit=2', 5500, fetchImpl)
    .then((r) => r.json())
    .catch(() => null);
  const globalTask = fetchWithTimeout('https://api.coingecko.com/api/v3/global', 5500, fetchImpl)
    .then((r) => r.json())
    .catch(() => null);

  const binanceTask = Promise.all([
    fetchWithTimeout('https://fapi.binance.com/fapi/v1/ticker/24hr', 6500, fetchImpl).then((r) => r.json()),
    fetchWithTimeout('https://fapi.binance.com/fapi/v1/premiumIndex', 5500, fetchImpl)
      .then((r) => r.json())
      .catch(() => []),
  ]).then((pair) => {
    const tickers = pair[0];
    const prem = pair[1];
    const fundMap = {};
    if (Array.isArray(prem)) {
      for (let i = 0; i < prem.length; i += 1) {
        if (prem[i] && prem[i].symbol) fundMap[prem[i].symbol] = Number(prem[i].lastFundingRate);
      }
    }
    return extractFapiMetrics(tickers, fundMap);
  }).catch(() => {
    const cgUrl =
      'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana,binancecoin,hyperliquid,zcash&vs_currencies=usd&include_24hr_change=true';
    return fetchWithTimeout(cgUrl, 6000, fetchImpl)
      .then((r) => r.json())
      .then((cg) => {
        const list = [
          { symbol: 'BTC', price: Number((cg.bitcoin && cg.bitcoin.usd) || 0), change24h: Number((cg.bitcoin && cg.bitcoin.usd_24h_change) || 0), fundingRate: null },
          { symbol: 'ETH', price: Number((cg.ethereum && cg.ethereum.usd) || 0), change24h: Number((cg.ethereum && cg.ethereum.usd_24h_change) || 0), fundingRate: null },
          { symbol: 'SOL', price: Number((cg.solana && cg.solana.usd) || 0), change24h: Number((cg.solana && cg.solana.usd_24h_change) || 0), fundingRate: null },
          { symbol: 'BNB', price: Number((cg.binancecoin && cg.binancecoin.usd) || 0), change24h: Number((cg.binancecoin && cg.binancecoin.usd_24h_change) || 0), fundingRate: null },
          { symbol: 'HYPE', price: Number((cg.hyperliquid && cg.hyperliquid.usd) || 0), change24h: Number((cg.hyperliquid && cg.hyperliquid.usd_24h_change) || 0), fundingRate: null },
          { symbol: 'ZEC', price: Number((cg.zcash && cg.zcash.usd) || 0), change24h: Number((cg.zcash && cg.zcash.usd_24h_change) || 0), fundingRate: null },
        ].filter((c) => c.price > 0);
        return { coins: list, top10: [] };
      });
  });

  return Promise.all([binanceTask, fngTask, globalTask]).then((all) => {
    const m = all[0];
    const fngJson = all[1];
    const globalJson = all[2];
    const f0 = fngJson && fngJson.data && fngJson.data[0] ? Number(fngJson.data[0].value) : null;
    const f1 = fngJson && fngJson.data && fngJson.data[1] ? Number(fngJson.data[1].value) : null;
    const domRaw = globalJson && globalJson.data && globalJson.data.market_cap_percentage ? globalJson.data.market_cap_percentage.btc : null;
    return {
      coins: m.coins,
      top10: m.top10,
      fearGreedToday: f0,
      fearGreedYesterday: f1,
      btcDominance: domRaw !== null && domRaw !== undefined ? Number(Number(domRaw).toFixed(1)) : null,
    };
  });
}

export function fetchSentimentOnly(fetchImpl) {
  return Promise.all([
    fetchWithTimeout('https://api.alternative.me/fng/?limit=2', 5000, fetchImpl)
      .then((r) => r.json())
      .catch(() => null),
    fetchWithTimeout('https://api.coingecko.com/api/v3/global', 5000, fetchImpl)
      .then((r) => r.json())
      .catch(() => null),
  ]).then((pair) => {
    const fngJson = pair[0];
    const globalJson = pair[1];
    const f0 = fngJson && fngJson.data && fngJson.data[0] ? Number(fngJson.data[0].value) : null;
    const f1 = fngJson && fngJson.data && fngJson.data[1] ? Number(fngJson.data[1].value) : null;
    const domRaw = globalJson && globalJson.data && globalJson.data.market_cap_percentage ? globalJson.data.market_cap_percentage.btc : null;
    return {
      fearGreedToday: f0,
      fearGreedYesterday: f1,
      btcDominance: domRaw !== null && domRaw !== undefined ? Number(Number(domRaw).toFixed(1)) : null,
    };
  });
}

export function fetchCalendarAgenda(gcalUrl, fetchImpl) {
  const clean = String(gcalUrl || '').trim();
  if (!clean) return Promise.resolve({ configured: false, items: [] });

  if (clean.slice(-4) === '.ics' || clean.indexOf('/ical/') !== -1) {
    return Promise.reject(new Error('Приватний .ics вимкнено. Використовуйте Apps Script URL.'));
  }
  if (!isValidAppsScriptUrl(clean)) {
    return Promise.reject(new Error('Невірний URL Apps Script'));
  }

  return fetchWithTimeout(clean, 8500, fetchImpl)
    .then((res) => res.json())
    .then((data) => {
      if (data && data.error) throw new Error(data.error);
      return { configured: true, items: Array.isArray(data && data.items) ? data.items : [] };
    });
}

export function fetchTelegramPosts(channelName, fetchImpl, gcalUrl = '') {
  const ch = String(channelName || '').replace(/^@/, '').replace(/[^a-zA-Z0-9_]/g, '').trim();
  if (!ch) return Promise.resolve([]);
  const bridgeUrl = buildBridgeUrl(gcalUrl, { mode: 'tg', ch });

  const tryBridge = bridgeUrl
    ? fetchWithTimeout(bridgeUrl, 6500, fetchImpl).then((r) => r.text()).catch(() => '')
    : Promise.resolve('');

  return tryBridge
    .then((html) => {
      if (html && html.indexOf('tgme_widget_message') !== -1) return html;
      return fetchViaCorsCascade(`https://t.me/s/${ch}`, fetchImpl, 3500);
    })
    .then((html) => {
      const posts = parseTelegramChannelHtml(html, ch, 5);
      if (posts.length === 0) throw new Error(`Не вдалося розібрати пости @${ch}`);
      return posts;
    });
}

export function fetchBus241Timetable(fetchImpl) {
  return fetchWithTimeout('./data/bus241.json', 4000, fetchImpl).then((res) => res.json());
}

export function parseBusArrivalsPayload(data) {
  const lines = Array.isArray(data && data.lines) ? data.lines : [];
  const arrivals = [];
  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i];
    if (String(l.name) === '241' && l.arrivingTime !== undefined && l.arrivingTime !== null) {
      arrivals.push({
        sec: Math.max(0, Number(l.arrivingTime)),
        isTimetable: Boolean(l.isTimetable),
        directionName: 'Cartier Aparatorii Patriei',
      });
    }
  }
  arrivals.sort((a, b) => a.sec - b.sec);
  return {
    stopName: 'Drumul Binelui',
    arrivals: arrivals.slice(0, 4),
  };
}

export function fetchBus241DrumulBinelui(fetchImpl, gcalUrl = '') {
  const target = `https://maps.mo-bi.ro/api/nextArrivals/${BUS_STOP_ID}`;
  const bridgeUrl = buildBridgeUrl(gcalUrl, { mode: 'bus', stop: BUS_STOP_ID });

  const tryBridge = bridgeUrl
    ? fetchWithTimeout(bridgeUrl, 6000, fetchImpl)
        .then((r) => r.text())
        .then((t) => (t && t.indexOf('"error"') === -1 && t.indexOf('"lines"') !== -1 ? t : ''))
        .catch(() => '')
    : Promise.resolve('');

  return tryBridge
    .then((body) => (body ? body : fetchViaCorsCascade(target, fetchImpl, 3500)))
    .then((body) => parseBusArrivalsPayload(JSON.parse(body)));
}
