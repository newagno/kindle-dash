import { parseTelegramChannelHtml, parseIcsEvents } from './advisor.js';
import { isValidAppsScriptUrl } from './storage.js';

const BUCHAREST = { lat: 44.4268, lon: 26.1025 };
export const WATCHLIST_SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'HYPEUSDT', 'ZECUSDT', 'LITUSDT', 'ANTUSDT'];
export const BUS_STOP_ID = '10900';

export async function fetchWithTimeout(url, timeoutMs = 6000, fetchImpl = globalThis.fetch) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const opts = ctrl ? { signal: ctrl.signal, cache: 'no-store' } : { cache: 'no-store' };
    const res = await fetchImpl(url, opts);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function fetchViaCorsCascade(targetUrl, fetchImpl = globalThis.fetch, timeoutMs = 3500) {
  const enc = encodeURIComponent(targetUrl);
  const candidates = [
    { url: `https://api.allorigins.win/raw?url=${enc}`, unwrapJson: false },
    { url: `https://api.allorigins.win/get?url=${enc}`, unwrapJson: true },
    { url: `https://api.codetabs.com/v1/proxy?quest=${enc}`, unwrapJson: false },
  ];
  let lastErr = null;
  for (const c of candidates) {
    try {
      const res = await fetchWithTimeout(c.url, timeoutMs, fetchImpl);
      const raw = await res.text();
      const text = c.unwrapJson ? JSON.parse(raw).contents : raw;
      if (text && text.trim().length > 10 && !text.includes('cf-error-details')) return text;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('All CORS proxies failed');
}

function buildBridgeUrl(gcalUrl, extraParams) {
  const clean = String(gcalUrl || '').trim();
  if (!isValidAppsScriptUrl(clean)) return null;
  const sep = clean.includes('?') ? '&' : '?';
  return `${clean}${sep}${new URLSearchParams(extraParams).toString()}`;
}

export async function fetchAllViaBridge(gcalUrl, tgChannels = [], fetchImpl = globalThis.fetch) {
  const bridgeUrl = buildBridgeUrl(gcalUrl, {
    mode: 'all',
    tg: (tgChannels || []).slice(0, 4).join(','),
  });
  if (!bridgeUrl) return null;
  const res = await fetchWithTimeout(bridgeUrl, 12000, fetchImpl);
  const data = await res.json();
  // Old script deployments ignore mode=all and return { updatedAt, items } instead of { metar, bus, calendar, ... }
  if (!data || data.error || !('metar' in data) || !('calendar' in data)) return null;
  return data;
}

export async function fetchWeatherBucharest(fetchImpl = globalThis.fetch) {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${BUCHAREST.lat}&longitude=${BUCHAREST.lon}` +
    `&current=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index` +
    `&hourly=apparent_temperature,precipitation_probability,precipitation,wind_gusts_10m` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_gusts_10m_max,sunrise,sunset,uv_index_max` +
    `&timezone=Europe%2FBucharest&forecast_days=7`;
  const res = await fetchWithTimeout(url, 6500, fetchImpl);
  return res.json();
}

export async function fetchAirQualityBucharest(fetchImpl = globalThis.fetch) {
  const url =
    `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${BUCHAREST.lat}&longitude=${BUCHAREST.lon}` +
    `&current=european_aqi,pm10,pm2_5,carbon_monoxide&timezone=Europe%2FBucharest`;
  const res = await fetchWithTimeout(url, 6500, fetchImpl);
  return res.json();
}

export async function fetchMetarBucharest(fetchImpl = globalThis.fetch, gcalUrl = '') {
  const target = 'https://aviationweather.gov/api/data/metar?ids=LROP&format=json';
  const bridgeUrl = buildBridgeUrl(gcalUrl, { mode: 'metar' });
  const body = bridgeUrl
    ? await (await fetchWithTimeout(bridgeUrl, 15000, fetchImpl)).text()
    : await fetchViaCorsCascade(target, fetchImpl, 5000);
  const arr = JSON.parse(body);
  const byStation = {};
  if (Array.isArray(arr)) {
    for (const item of arr) {
      if (item.icaoId && item.rawOb) byStation[item.icaoId] = item.rawOb;
    }
  }
  if (!byStation.LROP) throw new Error('METAR LROP unavailable');
  return { stations: { LROP: byStation.LROP }, isFallbackModel: false };
}

export function extractFapiMetrics(arr, fundMap = {}) {
  if (!Array.isArray(arr)) return { coins: [], top10: [] };
  const bySym = new Map();
  const vol = [];

  for (const x of arr) {
    if (!x || !x.symbol) continue;
    bySym.set(x.symbol, x);
    const qv = Number(x.quoteVolume || 0);
    const lo = Number(x.lowPrice || 0);
    const hi = Number(x.highPrice || 0);
    if (String(x.symbol).endsWith('USDT') && qv >= 20_000_000 && lo > 0) {
      vol.push({
        symbol: x.symbol.replace(/USDT$/, ''),
        volatilityPct: ((hi - lo) / lo) * 100,
        change24h: Number(x.priceChangePercent || 0),
        quoteVolM: Math.round(qv / 1_000_000),
      });
    }
  }

  vol.sort((a, b) => b.volatilityPct - a.volatilityPct);

  const coins = WATCHLIST_SYMBOLS.map((sym) => {
    const row = bySym.get(sym);
    if (!row) return null;
    return {
      symbol: sym.replace(/USDT$/, ''),
      price: Number(row.lastPrice ?? 0),
      change24h: Number(row.priceChangePercent ?? 0),
      fundingRate: fundMap[sym] ?? null,
    };
  }).filter(Boolean);

  return { coins, top10: vol.slice(0, 10) };
}

export async function fetchCryptoPulse(fetchImpl = globalThis.fetch) {
  const fngTask = fetchWithTimeout('https://api.alternative.me/fng/?limit=2', 5500, fetchImpl)
    .then((r) => r.json())
    .catch(() => null);
  const globalTask = fetchWithTimeout('https://api.coingecko.com/api/v3/global', 5500, fetchImpl)
    .then((r) => r.json())
    .catch(() => null);

  let coins = null;
  let top10 = [];
  try {
    const [tickers, prem] = await Promise.all([
      fetchWithTimeout('https://fapi.binance.com/fapi/v1/ticker/24hr', 6500, fetchImpl).then((r) => r.json()),
      fetchWithTimeout('https://fapi.binance.com/fapi/v1/premiumIndex', 5500, fetchImpl)
        .then((r) => r.json())
        .catch(() => []),
    ]);
    const fundMap = {};
    if (Array.isArray(prem)) {
      for (const f of prem) {
        if (f && f.symbol) fundMap[f.symbol] = Number(f.lastFundingRate);
      }
    }
    const metrics = extractFapiMetrics(tickers, fundMap);
    coins = metrics.coins;
    top10 = metrics.top10;
  } catch {
    const cgUrl =
      'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana,hyperliquid,zcash&vs_currencies=usd&include_24hr_change=true';
    const cg = await fetchWithTimeout(cgUrl, 6000, fetchImpl).then((r) => r.json());
    coins = [
      { symbol: 'BTC', price: Number(cg.bitcoin?.usd ?? 0), change24h: Number(cg.bitcoin?.usd_24h_change ?? 0), fundingRate: null },
      { symbol: 'ETH', price: Number(cg.ethereum?.usd ?? 0), change24h: Number(cg.ethereum?.usd_24h_change ?? 0), fundingRate: null },
      { symbol: 'SOL', price: Number(cg.solana?.usd ?? 0), change24h: Number(cg.solana?.usd_24h_change ?? 0), fundingRate: null },
      { symbol: 'HYPE', price: Number(cg.hyperliquid?.usd ?? 0), change24h: Number(cg.hyperliquid?.usd_24h_change ?? 0), fundingRate: null },
      { symbol: 'ZEC', price: Number(cg.zcash?.usd ?? 0), change24h: Number(cg.zcash?.usd_24h_change ?? 0), fundingRate: null },
    ].filter((c) => c.price > 0);
  }

  const [fngJson, globalJson] = await Promise.all([fngTask, globalTask]);
  return {
    coins,
    top10,
    fearGreedToday: fngJson?.data?.[0]?.value ? Number(fngJson.data[0].value) : null,
    fearGreedYesterday: fngJson?.data?.[1]?.value ? Number(fngJson.data[1].value) : null,
    btcDominance: globalJson?.data?.market_cap_percentage?.btc
      ? Number(Number(globalJson.data.market_cap_percentage.btc).toFixed(1))
      : null,
  };
}

export async function fetchSentimentOnly(fetchImpl = globalThis.fetch) {
  const [fngJson, globalJson, prem] = await Promise.all([
    fetchWithTimeout('https://api.alternative.me/fng/?limit=2', 5500, fetchImpl)
      .then((r) => r.json())
      .catch(() => null),
    fetchWithTimeout('https://api.coingecko.com/api/v3/global', 5500, fetchImpl)
      .then((r) => r.json())
      .catch(() => null),
    fetchWithTimeout('https://fapi.binance.com/fapi/v1/premiumIndex', 5000, fetchImpl)
      .then((r) => r.json())
      .catch(() => []),
  ]);
  const fundMap = {};
  if (Array.isArray(prem)) {
    for (const f of prem) {
      if (f && f.symbol) fundMap[f.symbol] = Number(f.lastFundingRate);
    }
  }
  return {
    fearGreedToday: fngJson?.data?.[0]?.value ? Number(fngJson.data[0].value) : null,
    fearGreedYesterday: fngJson?.data?.[1]?.value ? Number(fngJson.data[1].value) : null,
    btcDominance: globalJson?.data?.market_cap_percentage?.btc
      ? Number(Number(globalJson.data.market_cap_percentage.btc).toFixed(1))
      : null,
    fundMap,
  };
}

export async function fetchCalendarAgenda(gcalUrl, fetchImpl = globalThis.fetch) {
  const clean = String(gcalUrl || '').trim();
  if (!clean) return { configured: false, items: [] };

  if (clean.endsWith('.ics') || clean.includes('/ical/')) {
    throw new Error('Вимкнено надсилання приватного .ics через сторонні проксі. Використовуйте Apps Script URL.');
  }

  if (!isValidAppsScriptUrl(clean)) {
    throw new Error('Невірний URL Apps Script');
  }

  const res = await fetchWithTimeout(clean, 8500, fetchImpl);
  const data = await res.json();
  if (data.error) throw new Error(data.error);
  return { configured: true, items: Array.isArray(data.items) ? data.items : [] };
}

export async function fetchTelegramPosts(channelName, fetchImpl = globalThis.fetch, gcalUrl = '') {
  const ch = String(channelName || '').replace(/^@/, '').replace(/[^a-zA-Z0-9_]/g, '').trim();
  if (!ch) return [];
  const bridgeUrl = buildBridgeUrl(gcalUrl, { mode: 'tg', ch });
  let html = '';
  if (bridgeUrl) {
    try {
      html = await (await fetchWithTimeout(bridgeUrl, 6500, fetchImpl)).text();
    } catch {
      html = '';
    }
  }
  if (!html || !html.includes('tgme_widget_message')) {
    html = await fetchViaCorsCascade(`https://t.me/s/${ch}`, fetchImpl, 3500);
  }
  const posts = parseTelegramChannelHtml(html, ch, 5);
  if (posts.length === 0) throw new Error(`Не вдалося розібрати пости @${ch}`);
  return posts;
}

export async function fetchBus241Timetable(fetchImpl = globalThis.fetch) {
  const res = await fetchWithTimeout('./data/bus241.json', 4000, fetchImpl);
  return res.json();
}

export function parseBusArrivalsPayload(data) {
  const arrivals = (Array.isArray(data?.lines) ? data.lines : [])
    .filter((l) => String(l.name) === '241' && l.arrivingTime !== undefined && l.arrivingTime !== null)
    .map((l) => ({
      sec: Math.max(0, Number(l.arrivingTime)),
      isTimetable: Boolean(l.isTimetable),
      directionName: 'Cartier Aparatorii Patriei',
    }))
    .sort((a, b) => a.sec - b.sec)
    .slice(0, 4);
  return {
    stopName: 'Drumul Binelui',
    arrivals,
  };
}

export async function fetchBus241DrumulBinelui(fetchImpl = globalThis.fetch, gcalUrl = '') {
  const target = `https://maps.mo-bi.ro/api/nextArrivals/${BUS_STOP_ID}`;
  const bridgeUrl = buildBridgeUrl(gcalUrl, { mode: 'bus', stop: BUS_STOP_ID });
  let body = '';
  if (bridgeUrl) {
    try {
      const text = await (await fetchWithTimeout(bridgeUrl, 6000, fetchImpl)).text();
      if (text && !text.includes('"error"') && text.includes('"lines"')) body = text;
    } catch {
      body = '';
    }
  }
  if (!body) {
    body = await fetchViaCorsCascade(target, fetchImpl, 3500);
  }
  return parseBusArrivalsPayload(JSON.parse(body));
}
