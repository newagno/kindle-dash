import { storage, isValidAppsScriptUrl } from './storage.js';
import {
  fetchAllViaBridge,
  fetchWeatherBucharest,
  fetchAirQualityBucharest,
  fetchMetarBucharest,
  fetchCryptoPulse,
  fetchSentimentOnly,
  fetchCalendarAgenda,
  fetchTelegramPosts,
  fetchBus241Timetable,
  fetchBus241DrumulBinelui,
  parseBusArrivalsPayload,
} from './api.js';
import {
  decodeMetar,
  degToCompassUa,
  formatSunAndDaylight,
  describeAqi,
  getHourlyWindowFromNow,
  buildActionBanner,
  buildWeeklyForecast,
  evaluateFunding,
  describeFearGreed,
  computeBus241Departures,
} from './advisor.js';

const TZ = 'Europe/Bucharest';
const SVG_NS = 'http://www.w3.org/2000/svg';
const el = (id) => document.getElementById(id);

const lastKeys = new Map();
const diagLog = [];
let isRefreshing = false;
let lastRefreshAt = 0;

function recordDiag(label, status, ms) {
  const sec = ms !== undefined ? ` ${(ms / 1000).toFixed(1)}s` : '';
  diagLog.push(`${label}: ${status}${sec}`);
  renderDiag();
}

function renderDiag() {
  const box = el('diagBox');
  if (!box) return;
  const s = storage.getSettings();
  const hasUrl = isValidAppsScriptUrl(s.gcalUrl);
  const head = `Apps Script: ${hasUrl ? 'ПІДКЛЮЧЕНО' : 'НЕ ЗАДАНО (порожній URL)'}\nSW: ${'serviceWorker' in navigator ? 'є' : 'немає'} · ES-модулі: OK`;
  box.textContent = diagLog.length > 0 ? `${head}\n${diagLog.join('\n')}` : head;
}

function shouldUpdate(key, signature) {
  if (lastKeys.get(key) === signature) return false;
  lastKeys.set(key, signature);
  return true;
}

function makeEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function makeWxSvg(iconName) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'wx-svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  const href = `#i-${iconName}`;
  use.setAttribute('href', href);
  use.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', href);
  svg.appendChild(use);
  return svg;
}

function formatHmBucharest(ms) {
  return new Intl.DateTimeFormat('uk-UA', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: TZ,
  }).format(new Date(ms));
}

function formatAgeLabel(savedAtMs) {
  if (!savedAtMs) return '';
  const mins = Math.max(0, Math.round((Date.now() - savedAtMs) / 60000));
  if (mins < 2) return '';
  if (mins >= 60) return `ост. ${formatHmBucharest(savedAtMs)}`;
  return `${mins} хв тому`;
}

function absorbUrlHashConfig() {
  const hash = window.location.hash || '';
  if (!hash.startsWith('#')) return;
  const params = new URLSearchParams(hash.slice(1));
  const patch = {};
  const gcal = params.get('gcal');
  if (gcal && isValidAppsScriptUrl(gcal)) {
    patch.gcalUrl = gcal.trim();
  }
  if (params.get('tg')) {
    patch.tgChannels = params.get('tg').split(',');
  }
  if (Object.keys(patch).length > 0) {
    storage.saveSettings(patch);
    history.replaceState(null, '', window.location.pathname + window.location.search);
  }
}

function updateClockAndUtc() {
  const now = new Date();
  const timeStr = formatHmBucharest(now.getTime());
  if (shouldUpdate('clockTime', timeStr)) el('clockTime').textContent = timeStr;

  const dateStr = new Intl.DateTimeFormat('uk-UA', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: TZ,
  }).format(now);
  if (shouldUpdate('clockDate', dateStr)) el('clockDate').textContent = dateStr;

  const utcMinLeft = 24 * 60 - (now.getUTCHours() * 60 + now.getUTCMinutes());
  const h = String(Math.floor(utcMinLeft / 60)).padStart(2, '0');
  const m = String(utcMinLeft % 60).padStart(2, '0');
  const utcStr = `UTC свічка: ${h}г ${m}хв`;
  if (shouldUpdate('utcCountdown', utcStr)) el('utcCountdown').textContent = utcStr;
}

function formatPrice(n) {
  const val = Number(n || 0);
  if (val >= 1000) return Math.round(val).toLocaleString('en-US').replace(/,/g, ' ');
  if (val >= 100) return val.toFixed(1);
  if (val >= 10) return val.toFixed(2);
  return val.toFixed(3);
}

function renderWeatherAndAqi() {
  const wSnap = storage.getCache('weather');
  const aSnap = storage.getCache('aqi');
  if (!wSnap?.data) return;

  const w = wSnap.data;
  const cur = w.current || {};
  const daily = w.daily || {};
  const aqiCur = aSnap?.data?.current || {};

  const temp = Math.round(Number(cur.temperature_2m ?? 0));
  const feels = Math.round(Number(cur.apparent_temperature ?? temp));
  const wind = Math.round(Number(cur.wind_speed_10m ?? 0));
  const gust = Math.round(Number(cur.wind_gusts_10m ?? 0));
  const dir = degToCompassUa(cur.wind_direction_10m);
  const uv = Number(cur.uv_index ?? daily.uv_index_max?.[0] ?? 0);

  const sig = JSON.stringify({ temp, feels, wind, gust, dir, uv, aqi: aqiCur.european_aqi, pm25: aqiCur.pm2_5, t0: daily.time?.[0], c0: daily.weather_code?.[0] });
  if (!shouldUpdate('weather', sig)) return;

  el('curTemp').textContent = `${temp >= 0 ? '+' : ''}${temp}°`;
  el('curFeels').textContent = `відчув. ${feels >= 0 ? '+' : ''}${feels}°`;
  el('curWindUv').textContent = `Вітер: ${wind}/${gust} км/г ${dir} · UV: ${Math.round(uv)}`;

  const sun = formatSunAndDaylight(daily.sunrise?.[0], daily.sunset?.[0]);
  el('sunRow').textContent = `☀ Схід: ${sun.sunrise} · Захід: ${sun.sunset} (день ${sun.durationText})`;

  const aqiInfo = describeAqi(aqiCur.european_aqi, aqiCur.pm2_5, aqiCur.pm10, aqiCur.carbon_monoxide);
  el('aqiRow').textContent = aSnap?.data ? `Повітря: ${aqiInfo.summaryUa}` : 'Повітря: немає даних';

  const nowMs = Date.now();
  const win = getHourlyWindowFromNow(w.hourly, nowMs, 6);
  const banner = buildActionBanner({
    feelsLikeC: win.minFeelsC !== null ? Math.min(feels, win.minFeelsC) : feels,
    next6hMaxPrecipProb: win.maxPrecipProb ?? Number(daily.precipitation_probability_max?.[0] || 0),
    next6hPrecipSum: win.precipSum ?? 0,
    next6hMaxGustKmh: win.maxGustKmh ?? gust,
    uvIndex: uv,
    eaqi: aqiCur.european_aqi ?? 25,
    pm25: aqiCur.pm2_5 ?? 5,
    nowMs,
  });
  el('actionBanner').textContent = banner.fullBanner;

  const week = buildWeeklyForecast(daily);
  const grid = el('weeklyGrid');
  grid.textContent = '';
  for (const d of week) {
    const cell = makeEl('div', 'day-cell');
    const tMaxStr = `${d.tMax >= 0 ? '+' : ''}${d.tMax}°`;
    const tMinStr = `${d.tMin >= 0 ? '+' : ''}${d.tMin}°`;
    cell.appendChild(makeEl('div', 'day-name', d.dayLabelUa));
    cell.appendChild(makeWxSvg(d.icon));
    cell.appendChild(makeEl('div', 'day-temps', `${tMaxStr}/${tMinStr}`));
    cell.appendChild(makeEl('div', 'day-rain', `дощ ${d.precipProb}%`));
    cell.appendChild(makeEl('div', 'day-wind', `${d.windGustMax}км/г`));
    grid.appendChild(cell);
  }
}

function renderMetar(failed = false) {
  const mSnap = storage.getCache('metar');
  const raw = mSnap?.data?.stations?.LROP || '';
  if (!raw) {
    const txt = failed ? '✈ LROP: METAR недоступний' : '✈ LROP: очікування зведення...';
    if (shouldUpdate('metar', txt)) el('metarCompact').textContent = txt;
    return;
  }
  const dec = decodeMetar(raw, Date.now());
  const ageTag = failed && mSnap?.savedAt ? ` [${formatAgeLabel(mSnap.savedAt) || 'кеш'}]` : '';
  const txt = `✈ ${dec.summaryUa}${ageTag}`;
  if (shouldUpdate('metar', txt)) el('metarCompact').textContent = txt;
}

function renderBus241() {
  const ttSnap = storage.getCache('bus241_tt');
  const liveSnap = storage.getCache('bus241_live');
  const res = computeBus241Departures(ttSnap?.data || null, liveSnap, Date.now());

  const sig = JSON.stringify({
    d: res.departures,
    s: res.sourceLabel,
    st: res.isStale,
    l: res.lastToday,
    f: res.firstTomorrow,
  });
  if (!shouldUpdate('bus241', sig)) return;

  const badge = el('busSourceBadge');
  badge.textContent = res.sourceLabel;
  badge.classList.toggle('gps', res.sourceLabel === 'GPS');

  const heroWait = el('busHeroWait');
  const heroTime = el('busHeroTime');
  const list = el('busList');
  list.textContent = '';

  if (res.departures.length === 0) {
    heroWait.textContent = 'НЕМАЄ ДАНИХ';
    heroTime.textContent = res.firstTomorrow ? `перший завтра ${res.firstTomorrow}` : '';
  } else {
    const first = res.departures[0];
    if (first.minsLeft <= 0) {
      heroWait.textContent = 'ЗАРАЗ';
    } else if (first.minsLeft >= 120) {
      heroWait.textContent = `ЧЕРЕЗ ${Math.floor(first.minsLeft / 60)}Г ${String(first.minsLeft % 60).padStart(2, '0')}ХВ`;
    } else {
      heroWait.textContent = `ЧЕРЕЗ ${first.minsLeft} ХВ`;
    }
    heroTime.textContent = first.isTomorrow
      ? `завтра о ${first.timeStr}`
      : `відправлення ${first.timeStr}`;

    res.departures.slice(0, 5).forEach((dep, idx) => {
      const row = makeEl('div', `bus-row${idx === 0 ? ' next' : ''}`);
      row.appendChild(makeEl('span', 'bus-row-time', dep.timeStr));

      const isFar = dep.minsLeft > 60;
      const bar = makeEl('div', `bus-row-bar${isFar ? ' muted' : ''}`);
      if (!isFar) {
        const fill = document.createElement('b');
        const pct = Math.max(4, Math.min(100, Math.round((Math.min(dep.minsLeft, 60) / 60) * 100)));
        fill.style.width = `${pct}%`;
        bar.appendChild(fill);
      }
      row.appendChild(bar);

      const etaTxt = dep.minsLeft <= 0 ? 'зараз' : (dep.minsLeft >= 120 ? `${Math.floor(dep.minsLeft / 60)}г ${dep.minsLeft % 60}х` : `${dep.minsLeft} хв`);
      row.appendChild(makeEl('span', 'bus-row-eta', etaTxt));
      row.appendChild(makeEl('span', 'bus-row-tag', dep.isTomorrow ? 'завтра' : dep.source));
      list.appendChild(row);
    });
  }

  const foot = el('busFooter');
  foot.textContent = '';
  const leftTxt = res.lastToday ? `Останній сьогодні: ${res.lastToday}` : 'Розклад завантажується...';
  const rightTxt = res.firstTomorrow
    ? `Перший завтра: ${res.firstTomorrow}${res.isStale ? ' (розклад застарів)' : ''}`
    : (res.isStale ? 'Розклад застарів' : '');
  foot.appendChild(makeEl('span', '', leftTxt));
  if (rightTxt) foot.appendChild(makeEl('span', '', rightTxt));
}

function makeCoinCard(coin) {
  const card = makeEl('div', 'coin-card');
  const top = makeEl('div', 'coin-top');
  top.appendChild(makeEl('span', 'coin-sym', coin.symbol));
  const fund = evaluateFunding(coin.fundingRate);
  if (fund.isHot) {
    top.appendChild(makeEl('span', 'fund-badge', `F ${fund.pctText}`));
  }
  card.appendChild(top);
  card.appendChild(makeEl('div', 'coin-price', formatPrice(coin.price)));
  const chgVal = Number(coin.change24h || 0);
  const sign = chgVal >= 0 ? '+' : '-';
  const chg = makeEl('div', `coin-chg${chgVal < 0 ? ' neg' : ''}`, `${sign}${Math.abs(chgVal).toFixed(1)}%`);
  card.appendChild(chg);
  return card;
}

function renderCrypto() {
  const cSnap = storage.getCache('crypto');
  const data = cSnap?.data;
  if (!data) return;

  const sig = JSON.stringify({
    f: data.fearGreedToday,
    y: data.fearGreedYesterday,
    d: data.btcDominance,
    c: data.coins,
  });
  if (!shouldUpdate('crypto', sig)) return;

  const segWrap = el('fngSegments');
  segWrap.textContent = '';
  if (data.fearGreedToday !== null && data.fearGreedToday !== undefined) {
    const fg = describeFearGreed(data.fearGreedToday);
    el('fngMain').textContent = `${fg.value} · ${fg.labelUa}`;
    for (let i = 0; i < fg.totalSegments; i += 1) {
      const seg = document.createElement('i');
      if (i < fg.filledSegments) seg.className = 'on';
      segWrap.appendChild(seg);
    }
  } else {
    el('fngMain').textContent = '-- · ---';
  }
  const yest = data.fearGreedYesterday !== null && data.fearGreedYesterday !== undefined ? data.fearGreedYesterday : '--';
  const dom = data.btcDominance !== null && data.btcDominance !== undefined ? `${data.btcDominance}%` : '--%';
  el('fngSub').textContent = `Вчора: ${yest} · BTC.D: ${dom}`;

  const coins = Array.isArray(data.coins) ? data.coins : [];
  const box = el('cryptoGrid');
  if (box) {
    box.textContent = '';
    coins.slice(0, 8).forEach((c) => box.appendChild(makeCoinCard(c)));
  }
}

function renderVolatility() {
  const left = el('volColLeft');
  const right = el('volColRight');
  if (!left || !right) return;
  const list = storage.getCache('volatility')?.data || [];
  const sig = JSON.stringify(list);
  if (!shouldUpdate('volatility', sig)) return;

  left.textContent = '';
  right.textContent = '';
  if (list.length === 0) {
    left.textContent = 'Немає даних волатильності Binance Perp';
    return;
  }

  list.slice(0, 10).forEach((item, idx) => {
    const row = makeEl('div', 'vol-item');
    const l = makeEl('span', 'vol-left');
    l.appendChild(makeEl('span', 'vol-rank', `${idx + 1}.`));
    l.appendChild(makeEl('span', '', item.symbol));
    const chgVal = Number(item.change24h || 0);
    const sign = chgVal >= 0 ? '+' : '-';
    const r = makeEl('span', 'vol-right');
    r.appendChild(makeEl('span', 'vol-pct', `${item.volatilityPct.toFixed(1)}%`));
    r.appendChild(makeEl('span', 'vol-chg', `${sign}${Math.abs(chgVal).toFixed(0)}%`));
    r.appendChild(makeEl('span', 'vol-usd', `$${item.quoteVolM}M`));
    row.appendChild(l);
    row.appendChild(r);
    if (idx < 5) left.appendChild(row);
    else right.appendChild(row);
  });
}

function renderCalendar() {
  const box = el('agendaList');
  const ageEl = el('calAge');
  const calSnap = storage.getCache('calendar');
  const settings = storage.getSettings();
  const nowMs = Date.now();

  const rawItems = calSnap?.data?.items || [];
  const upcoming = rawItems.filter((ev) => {
    if (ev.allDay) return true;
    const endMs = ev.endMs || ev.startMs;
    return !endMs || endMs >= nowMs;
  }).slice(0, 8);

  const age = formatAgeLabel(calSnap?.savedAt);
  const sig = JSON.stringify({ configured: Boolean(settings.gcalUrl), upcoming, age });
  if (!shouldUpdate('calendar', sig)) return;

  ageEl.textContent = age;
  box.textContent = '';

  if (!settings.gcalUrl) {
    box.appendChild(makeEl('div', 'empty-hint', 'Додайте Apps Script URL у кнопці НАЛАШТ. (або через #gcal=...).'));
    return;
  }
  if (upcoming.length === 0) {
    box.appendChild(makeEl('div', 'empty-hint', 'Найближчих подій немає.'));
    return;
  }

  let lastGroup = '';
  for (const ev of upcoming) {
    if (ev.dayGroup && ev.dayGroup !== lastGroup) {
      lastGroup = ev.dayGroup;
      box.appendChild(makeEl('div', 'day-divider', lastGroup));
    }
    const item = makeEl('div', 'cal-item');
    item.appendChild(makeEl('span', 'cal-time', ev.timeLabel || 'Подія'));
    item.appendChild(document.createTextNode(` · ${ev.title || ''}`));
    box.appendChild(item);
  }
}

function openPostModal(post) {
  el('postModalTitle').textContent = `@${post.channel} · ${post.timeLabel}`;
  el('postModalBody').textContent = post.fullText;
  el('postModal').classList.remove('hidden');
}

function renderTelegram() {
  const settings = storage.getSettings();
  const snap = storage.getCache(`tg_${settings.activeTg}`);
  const posts = snap?.data || [];
  const sig = JSON.stringify({ active: settings.activeTg, chs: settings.tgChannels, posts });
  if (!shouldUpdate('telegram', sig)) return;

  const tabs = el('tgTabs');
  tabs.textContent = '';
  for (const ch of settings.tgChannels) {
    const btn = makeEl('button', `seg-btn${ch === settings.activeTg ? ' active' : ''}`, `@${ch}`);
    btn.type = 'button';
    btn.addEventListener('click', async () => {
      storage.saveSettings({ activeTg: ch });
      renderTelegram();
      try {
        const fetched = await fetchTelegramPosts(ch, globalThis.fetch, storage.getSettings().gcalUrl);
        storage.setCache(`tg_${ch}`, fetched);
        renderTelegram();
      } catch {
        // Keep cached channel posts offline
      }
    });
    tabs.appendChild(btn);
  }

  const list = el('tgList');
  list.textContent = '';
  if (posts.length === 0) {
    list.appendChild(makeEl('div', 'empty-hint', `Немає постів @${settings.activeTg}. Натисніть ОНОВИТИ.`));
    return;
  }

  for (const post of posts.slice(0, 5)) {
    const btn = makeEl('button', 'tg-item');
    btn.type = 'button';
    btn.appendChild(makeEl('span', 'tg-time', post.timeLabel));
    btn.appendChild(document.createTextNode(post.preview));
    btn.addEventListener('click', () => openPostModal(post));
    list.appendChild(btn);
  }
}

function updateSyncBadge(anySuccess) {
  const badge = el('syncStatus');
  const latest = storage.getCache('weather')?.savedAt || storage.getCache('crypto')?.savedAt;
  if (anySuccess) {
    const txt = `ОНОВЛ. ${formatHmBucharest(Date.now())}`;
    if (shouldUpdate('sync', txt)) {
      badge.textContent = txt;
      badge.classList.remove('offline');
    }
  } else if (latest) {
    const age = formatAgeLabel(latest) || 'кеш';
    const txt = `ОФЛАЙН · ${age}`;
    if (shouldUpdate('sync', txt)) {
      badge.textContent = txt;
      badge.classList.add('offline');
    }
  } else if (shouldUpdate('sync', 'ОФЛАЙН')) {
    badge.textContent = 'ОФЛАЙН';
    badge.classList.add('offline');
  }
}

function renderAllFromCache() {
  renderWeatherAndAqi();
  renderMetar(false);
  renderBus241();
  renderCrypto();
  renderVolatility();
  renderCalendar();
  renderTelegram();
}

function mergeBridgePayload(data, settings) {
  let ok = 0;
  if (Array.isArray(data.metar)) {
    const lrop = data.metar.find((m) => m && m.icaoId === 'LROP' && m.rawOb);
    if (lrop) {
      storage.setCache('metar', { stations: { LROP: lrop.rawOb }, isFallbackModel: false });
      renderMetar(false);
      ok += 1;
    }
  }
  if (data.bus && Array.isArray(data.bus.lines)) {
    storage.setCache('bus241_live', parseBusArrivalsPayload(data.bus));
    renderBus241();
    ok += 1;
  }
  if (data.calendar && Array.isArray(data.calendar.items)) {
    storage.setCache('calendar', { configured: true, items: data.calendar.items });
    renderCalendar();
    ok += 1;
  }
  if (data.volatility) {
    if (Array.isArray(data.volatility.top10) && data.volatility.top10.length > 0) {
      storage.setCache('volatility', data.volatility.top10);
      renderVolatility();
      ok += 1;
    }
    if (Array.isArray(data.volatility.coins) && data.volatility.coins.length > 0) {
      const prev = storage.getCache('crypto')?.data || {};
      storage.setCache('crypto', { ...prev, coins: data.volatility.coins });
      renderCrypto();
      ok += 1;
    }
  }
  if (data.tg && typeof data.tg === 'object') {
    for (const ch of settings.tgChannels) {
      if (Array.isArray(data.tg[ch]) && data.tg[ch].length > 0) {
        storage.setCache(`tg_${ch}`, data.tg[ch]);
      }
    }
    renderTelegram();
    ok += 1;
  }
  return ok;
}

async function refreshAll() {
  if (isRefreshing) return;
  isRefreshing = true;
  lastRefreshAt = Date.now();
  diagLog.length = 0;
  renderDiag();
  const badge = el('syncStatus');
  badge.textContent = 'ОНОВЛЕННЯ...';
  lastKeys.delete('sync');

  const settings = storage.getSettings();
  let okCount = 0;

  const track = (label, promise, onOk, onErr) => {
    const t0 = Date.now();
    return promise
      .then((val) => {
        onOk(val);
        okCount += 1;
        recordDiag(label, 'OK', Date.now() - t0);
        updateSyncBadge(true);
      })
      .catch((err) => {
        const msg = err?.name === 'AbortError' ? 'TIMEOUT' : (err?.message || 'ERR');
        recordDiag(label, msg.slice(0, 36), Date.now() - t0);
        if (onErr) onErr();
      });
  };

  try {
    const tasks = [
      track('Погода', fetchWeatherBucharest(), (v) => { storage.setCache('weather', v); renderWeatherAndAqi(); }),
      track('AQI', fetchAirQualityBucharest(), (v) => { storage.setCache('aqi', v); renderWeatherAndAqi(); }),
    ];

    let usedBridge = false;
    if (isValidAppsScriptUrl(settings.gcalUrl)) {
      const tBridge = Date.now();
      const bridgeTask = fetchAllViaBridge(settings.gcalUrl, settings.tgChannels)
        .then((bundle) => {
          if (bundle) {
            usedBridge = true;
            okCount += mergeBridgePayload(bundle, settings);
            recordDiag('Міст mode=all', 'OK', Date.now() - tBridge);
            updateSyncBadge(true);
          } else {
            recordDiag('Міст mode=all', 'стара версія / пусто', Date.now() - tBridge);
          }
          return bundle;
        })
        .catch((err) => {
          const msg = err?.name === 'AbortError' ? 'TIMEOUT' : (err?.message || 'ERR');
          recordDiag('Міст mode=all', msg.slice(0, 36), Date.now() - tBridge);
          return null;
        });

      tasks.push(
        bridgeTask.then(async (bundle) => {
          if (bundle) {
            await track('F&G/BTC.D', fetchSentimentOnly(), (s) => {
              const prev = storage.getCache('crypto')?.data || {};
              storage.setCache('crypto', {
                ...prev,
                fearGreedToday: s.fearGreedToday ?? prev.fearGreedToday ?? null,
                fearGreedYesterday: s.fearGreedYesterday ?? prev.fearGreedYesterday ?? null,
                btcDominance: s.btcDominance ?? prev.btcDominance ?? null,
              });
              renderCrypto();
            });
            return;
          }
          await Promise.allSettled([
            track('METAR', fetchMetarBucharest(globalThis.fetch, settings.gcalUrl), (v) => { storage.setCache('metar', v); renderMetar(false); }, () => renderMetar(true)),
            track('Автобус 241', fetchBus241DrumulBinelui(globalThis.fetch, settings.gcalUrl), (v) => { storage.setCache('bus241_live', v); renderBus241(); }),
            track('Крипта', fetchCryptoPulse(), (v) => {
              storage.setCache('crypto', v);
              if (Array.isArray(v.top10) && v.top10.length > 0) storage.setCache('volatility', v.top10);
              renderCrypto();
              renderVolatility();
            }),
            track('Календар', fetchCalendarAgenda(settings.gcalUrl), (v) => { storage.setCache('calendar', v); renderCalendar(); }),
            track('Telegram', fetchTelegramPosts(settings.activeTg, globalThis.fetch, settings.gcalUrl), (v) => {
              storage.setCache(`tg_${settings.activeTg}`, v);
              renderTelegram();
            }),
          ]);
        })
      );
    } else {
      tasks.push(
        track('METAR', fetchMetarBucharest(globalThis.fetch, ''), (v) => { storage.setCache('metar', v); renderMetar(false); }, () => renderMetar(true)),
        track('Автобус 241', fetchBus241DrumulBinelui(globalThis.fetch, ''), (v) => { storage.setCache('bus241_live', v); renderBus241(); }),
        track('Крипта', fetchCryptoPulse(), (v) => {
          storage.setCache('crypto', v);
          if (Array.isArray(v.top10) && v.top10.length > 0) storage.setCache('volatility', v.top10);
          renderCrypto();
          renderVolatility();
        }),
        track('Telegram', fetchTelegramPosts(settings.activeTg, globalThis.fetch, ''), (v) => {
          storage.setCache(`tg_${settings.activeTg}`, v);
          renderTelegram();
        })
      );
    }

    await Promise.allSettled(tasks);
    if (!usedBridge && !storage.getCache('metar')?.data?.stations?.LROP) {
      renderMetar(true);
    }
    updateSyncBadge(okCount > 0);
  } finally {
    isRefreshing = false;
  }
}

function wireEvents() {
  el('btnRefresh').addEventListener('click', () => refreshAll());

  el('btnClosePost').addEventListener('click', () => {
    el('postModal').classList.add('hidden');
  });

  el('btnSettings').addEventListener('click', () => {
    const s = storage.getSettings();
    el('inputTgChannels').value = s.tgChannels.join(', ');
    el('inputGcalUrl').value = s.gcalUrl || '';
    renderDiag();
    el('settingsModal').classList.remove('hidden');
  });

  el('btnCloseSettings').addEventListener('click', () => {
    el('settingsModal').classList.add('hidden');
  });

  el('settingsForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const channels = el('inputTgChannels').value.split(',');
    const gcalUrl = el('inputGcalUrl').value.trim();
    if (gcalUrl && !isValidAppsScriptUrl(gcalUrl)) {
      alert('Вставте коректний https://script.google.com/macros/s/... URL.');
      return;
    }
    storage.saveSettings({ tgChannels: channels, gcalUrl });
    el('settingsModal').classList.add('hidden');
    refreshAll();
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - lastRefreshAt > 10 * 60 * 1000) {
      refreshAll();
    }
  });
}

function init() {
  absorbUrlHashConfig();
  updateClockAndUtc();
  wireEvents();
  renderAllFromCache();

  fetchBus241Timetable()
    .then((tt) => {
      storage.setCache('bus241_tt', tt);
      renderBus241();
    })
    .catch(() => {});

  refreshAll();

  setInterval(() => {
    updateClockAndUtc();
    renderBus241();
  }, 60 * 1000);

  setInterval(() => {
    refreshAll();
  }, 10 * 60 * 1000);

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    setTimeout(() => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }, 5000);
  }
}

init();
