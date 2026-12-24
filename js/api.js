import { parseTelegramChannelHtml, parseIcsEvents } from './advisor.js';

const BUCHAREST = { lat: 44.4268, lon: 26.1025 };
const LROP_RWY = { lat: 44.5711, lon: 26.0850 };

export async function fetchWithTimeout(url, timeoutMs = 5000, fetchImpl = globalThis.fetch) {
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

export async function fetchWeatherBucharest(fetchImpl = globalThis.fetch) {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${BUCHAREST.lat}&longitude=${BUCHAREST.lon}` +
    `&current=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index` +
    `&hourly=precipitation_probability,precipitation,wind_gusts_10m` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_gusts_10m_max,sunrise,sunset,uv_index_max` +
    `&timezone=Europe%2FBucharest&forecast_days=7`;
  const res = await fetchWithTimeout(url, 7000, fetchImpl);
  return res.json();
}

export async function fetchAirQualityBucharest(fetchImpl = globalThis.fetch) {
  const url =
    `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${BUCHAREST.lat}&longitude=${BUCHAREST.lon}` +
    `&current=european_aqi,pm10,pm2_5,carbon_monoxide&timezone=Europe%2FBucharest`;
  const res = await fetchWithTimeout(url, 7000, fetchImpl);
  return res.json();
}

function buildBridgeUrl(gcalUrl, extraParams) {
  const clean = String(gcalUrl || '').trim();
  if (!clean || !clean.includes('script.google.com')) return null;
  const sep = clean.includes('?') ? '&' : '?';
  return `${clean}${sep}${new URLSearchParams(extraParams).toString()}`;
}

export async function fetchMetarBucharest(fetchImpl = globalThis.fetch, gcalUrl = '') {
  const target = 'https://aviationweather.gov/api/data/metar?ids=LROP,LRBS&format=json';
  const bridgeUrl = buildBridgeUrl(gcalUrl, { mode: 'metar' });
  try {
    const body = bridgeUrl
      ? await (await fetchWithTimeout(bridgeUrl, 6000, fetchImpl)).text()
      : await fetchViaCorsCascade(target, fetchImpl, 5000);
    const arr = JSON.parse(body);
    const byStation = {};
    if (Array.isArray(arr)) {
      for (const item of arr) {
        if (item.icaoId && item.rawOb) byStation[item.icaoId] = item.rawOb;
      }
    }
    if (byStation.LROP || byStation.LRBS) return { stations: byStation, isFallbackModel: false };
  } catch {
    // Fall through to runway coordinates Open-Meteo observation
  }

  const fallbackUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${LROP_RWY.lat}&longitude=${LROP_RWY.lon}` +
    `&current=temperature_2m,relative_humidity_2m,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m&timezone=UTC`;
  const res = await fetchWithTimeout(fallbackUrl, 6000, fetchImpl);
  const j = await res.json();
  const c = j.current || {};
  const kt = Math.round(Number(c.wind_speed_10m || 0) / 1.852);
  const gKt = Math.round(Number(c.wind_gusts_10m || 0) / 1.852);
  const dir = String(Math.round(Number(c.wind_direction_10m || 0) / 10) * 10).padStart(3, '0');
  const t = Math.round(Number(c.temperature_2m || 0));
  const dew = Math.round(t - (100 - Number(c.relative_humidity_2m || 70)) / 5);
  const fmtT = (n) => (n < 0 ? `M${String(Math.abs(n)).padStart(2, '0')}` : String(n).padStart(2, '0'));
  const qnh = Math.round(Number(c.surface_pressure || 1015));
  const now = new Date();
  const ts = `${String(now.getUTCDate()).padStart(2, '0')}${String(now.getUTCHours()).padStart(2, '0')}${String(now.getUTCMinutes()).padStart(2, '0')}Z`;
  const gustPart = gKt > kt + 5 ? `G${String(gKt).padStart(2, '0')}` : '';
  const synth = `LROP ${ts} ${dir}${String(kt).padStart(2, '0')}${gustPart}KT 9999 ${fmtT(t)}/${fmtT(dew)} Q${qnh} [МОДЕЛЬ ЗПС]`;
  return { stations: { LROP: synth, LRBS: synth.replace('LROP', 'LRBS') }, isFallbackModel: true };
}

export async function fetchCryptoPulse(fetchImpl = globalThis.fetch) {
  const symbols = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];
  const fngTask = fetchWithTimeout('https://api.alternative.me/fng/?limit=2', 6000, fetchImpl)
    .then((r) => r.json())
    .catch(() => null);
  const globalTask = fetchWithTimeout('https://api.coingecko.com/api/v3/global', 6000, fetchImpl)
    .then((r) => r.json())
    .catch(() => null);

  let coins = null;
  try {
    const spotUrl = `https://api.binance.com/api/v3/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(symbols))}`;
    const [spotRes, ...fundRes] = await Promise.all([
      fetchWithTimeout(spotUrl, 6000, fetchImpl).then((r) => r.json()),
      ...symbols.map((s) =>
        fetchWithTimeout(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${s}`, 5000, fetchImpl)
          .then((r) => r.json())
          .catch(() => null)
      ),
    ]);
    const fundMap = {};
    fundRes.forEach((f) => {
      if (f && f.symbol) fundMap[f.symbol] = Number(f.lastFundingRate);
    });
    const bySym = {};
    spotRes.forEach((row) => {
      bySym[row.symbol] = row;
    });
    coins = symbols.map((sym) => ({
      symbol: sym.replace('USDT', ''),
      price: Number(bySym[sym]?.lastPrice ?? 0),
      change24h: Number(bySym[sym]?.priceChangePercent ?? 0),
      fundingRate: fundMap[sym] ?? null,
    }));
  } catch {
    const cgUrl =
      'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana&vs_currencies=usd&include_24hr_change=true';
    const cg = await fetchWithTimeout(cgUrl, 6500, fetchImpl).then((r) => r.json());
    coins = [
      { symbol: 'BTC', price: Number(cg.bitcoin?.usd ?? 0), change24h: Number(cg.bitcoin?.usd_24h_change ?? 0), fundingRate: null },
      { symbol: 'ETH', price: Number(cg.ethereum?.usd ?? 0), change24h: Number(cg.ethereum?.usd_24h_change ?? 0), fundingRate: null },
      { symbol: 'SOL', price: Number(cg.solana?.usd ?? 0), change24h: Number(cg.solana?.usd_24h_change ?? 0), fundingRate: null },
    ];
  }

  const [fngJson, globalJson] = await Promise.all([fngTask, globalTask]);
  return {
    coins,
    fearGreedToday: fngJson?.data?.[0]?.value ? Number(fngJson.data[0].value) : null,
    fearGreedYesterday: fngJson?.data?.[1]?.value ? Number(fngJson.data[1].value) : null,
    btcDominance: globalJson?.data?.market_cap_percentage?.btc
      ? Number(Number(globalJson.data.market_cap_percentage.btc).toFixed(1))
      : null,
  };
}

export async function fetchCalendarAgenda(gcalUrl, fetchImpl = globalThis.fetch) {
  const clean = String(gcalUrl || '').trim();
  if (!clean) return { configured: false, items: [] };

  if (clean.endsWith('.ics') || clean.includes('/ical/')) {
    const icsBody = await fetchViaCorsCascade(clean, fetchImpl, 5500);
    return { configured: true, items: parseIcsEvents(icsBody, Date.now(), 7) };
  }

  const res = await fetchWithTimeout(clean, 8000, fetchImpl);
  const data = await res.json();
  return { configured: true, items: Array.isArray(data.items) ? data.items : [] };
}

export async function fetchTelegramPosts(channelName, fetchImpl = globalThis.fetch, gcalUrl = '') {
  const ch = String(channelName || '').replace(/^@/, '').trim();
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
    html = await fetchViaCorsCascade(`https://t.me/s/${ch}`, fetchImpl, 7000);
  }
  const posts = parseTelegramChannelHtml(html, ch, 5);
  if (posts.length === 0) throw new Error(`Не вдалося розібрати пости @${ch}`);
  return posts;
}

export async function fetchBus241DrumulBinelui(fetchImpl = globalThis.fetch, gcalUrl = '') {
  const stopId = '10900';
  const target = `https://maps.mo-bi.ro/api/nextArrivals/${stopId}`;
  const bridgeUrl = buildBridgeUrl(gcalUrl, { mode: 'bus', stop: stopId });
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
    body = await fetchViaCorsCascade(target, fetchImpl, 6500);
  }
  const data = JSON.parse(body);
  const arrivals = (Array.isArray(data.lines) ? data.lines : [])
    .filter((l) => String(l.name) === '241' && l.arrivingTime !== undefined && l.arrivingTime !== null)
    .map((l) => ({
      sec: Math.max(0, Number(l.arrivingTime)),
      isTimetable: Boolean(l.isTimetable),
      directionName: l.directionName || 'Cartier Apărătorii Patriei',
    }))
    .sort((a, b) => a.sec - b.sec)
    .slice(0, 4);
  return {
    stopName: data.name || 'Drumul Binelui',
    arrivals,
  };
}

export async function fetchVolatilityTop10(fetchImpl = globalThis.fetch) {
  const url = 'https://fapi.binance.com/fapi/v1/ticker/24hr';
  const res = await fetchWithTimeout(url, 7000, fetchImpl);
  const arr = await res.json();
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((x) => String(x.symbol || '').endsWith('USDT') && Number(x.quoteVolume) >= 20_000_000 && Number(x.lowPrice) > 0)
    .map((x) => ({
      symbol: x.symbol.replace(/USDT$/, ''),
      volatilityPct: ((Number(x.highPrice) - Number(x.lowPrice)) / Number(x.lowPrice)) * 100,
      change24h: Number(x.priceChangePercent || 0),
      quoteVolM: Math.round(Number(x.quoteVolume) / 1_000_000),
    }))
    .sort((a, b) => b.volatilityPct - a.volatilityPct)
    .slice(0, 10);
}

export async function fetchAllDashboardData(settings, fetchImpl = globalThis.fetch) {
  const [weather, aqi, metar, crypto, calendar, telegram, bus, volatility] = await Promise.allSettled([
    fetchWeatherBucharest(fetchImpl),
    fetchAirQualityBucharest(fetchImpl),
    fetchMetarBucharest(fetchImpl, settings.gcalUrl),
    fetchCryptoPulse(fetchImpl),
    fetchCalendarAgenda(settings.gcalUrl, fetchImpl),
    fetchTelegramPosts(settings.activeTg, fetchImpl, settings.gcalUrl),
    fetchBus241DrumulBinelui(fetchImpl, settings.gcalUrl),
    fetchVolatilityTop10(fetchImpl),
  ]);
  return { weather, aqi, metar, crypto, calendar, telegram, bus, volatility };
}
