import './polyfills.js';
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
  formatHmBucharest,
  formatHeaderDateUa,
  describeAqi,
  getHourlyWindowFromNow,
  buildActionBanner,
  buildWeeklyForecast,
  evaluateFunding,
  describeFearGreed,
  computeBus241Departures,
} from './advisor.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const el = (id) => document.getElementById(id);

const lastKeys = {};
const diagLog = [];
let isRefreshing = false;
let lastRefreshAt = 0;

function recordDiag(label, status, ms) {
  const sec = ms !== undefined ? ` ${(ms / 1000).toFixed(1)}s` : '';
  diagLog.push(`${label}: ${status}${sec}`);
  if (diagLog.length > 20) diagLog.shift();
  renderDiag();
}

function renderDiag() {
  const box = el('diagBox');
  if (!box) return;
  const s = storage.getSettings();
  const hasUrl = isValidAppsScriptUrl(s.gcalUrl);
  const ua = typeof navigator !== 'undefined' ? String(navigator.userAgent || '').slice(0, 72) : '';
  const head =
    `Apps Script: ${hasUrl ? 'ПІДКЛЮЧЕНО' : 'НЕ ЗАДАНО (порожній URL)'}\n` +
    `Режим: ES5 bundle v10 · ${ua}`;
  box.textContent = diagLog.length > 0 ? `${head}\n${diagLog.join('\n')}` : head;
}

function shouldUpdate(key, signature) {
  if (lastKeys[key] === signature) return false;
  lastKeys[key] = signature;
  return true;
}

function makeEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function makeWxSvg(iconName) {
  try {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'wx-svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(SVG_NS, 'use');
    const href = `#i-${iconName}`;
    use.setAttribute('href', href);
    if (use.setAttributeNS) use.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', href);
    svg.appendChild(use);
    return svg;
  } catch {
    return makeEl('div', 'day-icon-txt', iconName.toUpperCase());
  }
}

function formatAgeLabel(savedAtMs) {
  if (!savedAtMs) return '';
  const mins = Math.max(0, Math.round((Date.now() - savedAtMs) / 60000));
  if (mins < 2) return '';
  if (mins >= 60) return `ост. ${formatHmBucharest(savedAtMs)}`;
  return `${mins} хв тому`;
}

function parseQueryLike(str) {
  const out = {};
  const pairs = String(str || '').split('&');
  for (let i = 0; i < pairs.length; i += 1) {
    const seg = pairs[i];
    if (!seg) continue;
    const eq = seg.indexOf('=');
    const k = eq === -1 ? seg : seg.slice(0, eq);
    const v = eq === -1 ? '' : seg.slice(eq + 1);
    try {
      out[decodeURIComponent(k)] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function absorbUrlHashConfig() {
  const hash = window.location.hash || '';
  if (hash.indexOf('#') !== 0 || hash.length < 2) return;
  const raw = hash.slice(1);
  const patch = {};
  if (raw.indexOf('gcal=') === 0 && raw.indexOf('&tg=') === -1) {
    // Handle raw unencoded URLs containing ?token=... cleanly
    const gcalVal = raw.slice(5);
    if (isValidAppsScriptUrl(gcalVal)) patch.gcalUrl = gcalVal.trim();
  } else {
    const params = parseQueryLike(raw);
    if (params.gcal && isValidAppsScriptUrl(params.gcal)) {
      patch.gcalUrl = params.gcal.trim();
    }
    if (params.tg) {
      patch.tgChannels = params.tg.split(',');
    }
  }
  if (Object.keys(patch).length > 0) {
    storage.saveSettings(patch);
    recordDiag('Hash конфіг', 'збережено');
    try {
      if (window.history && typeof window.history.replaceState === 'function') {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    } catch {
      // Ignore on restricted browsers
    }
  }
}

function updateClockAndUtc() {
  const now = new Date();
  const ms = now.getTime();
  const timeStr = formatHmBucharest(ms);
  if (shouldUpdate('clockTime', timeStr)) el('clockTime').textContent = timeStr;

  const dateStr = formatHeaderDateUa(ms);
  if (shouldUpdate('clockDate', dateStr)) el('clockDate').textContent = dateStr;

  const utcMinLeft = 24 * 60 - (now.getUTCHours() * 60 + now.getUTCMinutes());
  const h = Math.floor(utcMinLeft / 60);
  const m = utcMinLeft % 60;
  const utcStr = `UTC свічка: ${h < 10 ? '0' : ''}${h}г ${m < 10 ? '0' : ''}${m}хв`;
  if (shouldUpdate('utcCountdown', utcStr)) el('utcCountdown').textContent = utcStr;
}

function formatPrice(n) {
  const val = Number(n || 0);
  if (val >= 1000) {
    return String(Math.round(val)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }
  if (val >= 100) return val.toFixed(1);
  if (val >= 10) return val.toFixed(2);
  return val.toFixed(3);
}

function renderWeatherAndAqi() {
  const wSnap = storage.getCache('weather');
  const aSnap = storage.getCache('aqi');
  if (!wSnap || !wSnap.data) return;

  const w = wSnap.data;
  const cur = w.current || {};
  const daily = w.daily || {};
  const aqiCur = (aSnap && aSnap.data && aSnap.data.current) || {};

  const temp = Math.round(Number(cur.temperature_2m !== undefined ? cur.temperature_2m : 0));
  const feels = Math.round(Number(cur.apparent_temperature !== undefined ? cur.apparent_temperature : temp));
  const wind = Math.round(Number(cur.wind_speed_10m || 0));
  const gust = Math.round(Number(cur.wind_gusts_10m || 0));
  const dir = degToCompassUa(cur.wind_direction_10m);
  const uv = Number(cur.uv_index !== undefined ? cur.uv_index : (daily.uv_index_max ? daily.uv_index_max[0] : 0));

  const sig = JSON.stringify({
    temp,
    feels,
    wind,
    gust,
    dir,
    uv,
    aqi: aqiCur.european_aqi,
    pm25: aqiCur.pm2_5,
    t0: daily.time ? daily.time[0] : '',
    c0: daily.weather_code ? daily.weather_code[0] : '',
  });
  if (!shouldUpdate('weather', sig)) return;

  el('curTemp').textContent = `${temp >= 0 ? '+' : ''}${temp}°`;
  el('curFeels').textContent = `відчув. ${feels >= 0 ? '+' : ''}${feels}°`;
  el('curWindUv').textContent = `Вітер: ${wind}/${gust} км/г ${dir} · UV: ${Math.round(uv)}`;

  const sun = formatSunAndDaylight(daily.sunrise ? daily.sunrise[0] : '', daily.sunset ? daily.sunset[0] : '');
  el('sunRow').textContent = `☀ Схід: ${sun.sunrise} · Захід: ${sun.sunset} (день ${sun.durationText})`;

  const aqiInfo = describeAqi(aqiCur.european_aqi, aqiCur.pm2_5, aqiCur.pm10, aqiCur.carbon_monoxide);
  el('aqiRow').textContent = aSnap && aSnap.data ? `Повітря: ${aqiInfo.summaryUa}` : 'Повітря: немає даних';

  const nowMs = Date.now();
  const win = getHourlyWindowFromNow(w.hourly, nowMs, 6);
  const banner = buildActionBanner({
    feelsLikeC: win.minFeelsC !== null ? Math.min(feels, win.minFeelsC) : feels,
    next6hMaxPrecipProb: win.maxPrecipProb !== null ? win.maxPrecipProb : Number(daily.precipitation_probability_max ? daily.precipitation_probability_max[0] : 0),
    next6hPrecipSum: win.precipSum !== null ? win.precipSum : 0,
    next6hMaxGustKmh: win.maxGustKmh !== null ? win.maxGustKmh : gust,
    uvIndex: uv,
    eaqi: aqiCur.european_aqi !== undefined ? aqiCur.european_aqi : 25,
    pm25: aqiCur.pm2_5 !== undefined ? aqiCur.pm2_5 : 5,
    nowMs,
  });
  el('actionBanner').textContent = banner.fullBanner;

  const week = buildWeeklyForecast(daily);
  const grid = el('weeklyGrid');
  grid.textContent = '';
  for (let i = 0; i < week.length; i += 1) {
    const d = week[i];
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

function renderMetar(failed) {
  const mSnap = storage.getCache('metar');
  const raw = (mSnap && mSnap.data && mSnap.data.stations && mSnap.data.stations.LROP) || '';
  if (!raw) {
    const txt = failed ? '✈ LROP: METAR недоступний' : '✈ LROP: очікування зведення...';
    if (shouldUpdate('metar', txt)) el('metarCompact').textContent = txt;
    return;
  }
  const dec = decodeMetar(raw, Date.now());
  const ageTag = failed && mSnap && mSnap.savedAt ? ` [${formatAgeLabel(mSnap.savedAt) || 'кеш'}]` : '';
  const txt = `✈ ${dec.summaryUa}${ageTag}`;
  if (shouldUpdate('metar', txt)) el('metarCompact').textContent = txt;
}

function formatWaitUa(mins) {
  if (mins <= 0) return 'зараз';
  if (mins < 60) return `${mins} хв`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h}г` : `${h}г ${m < 10 ? '0' : ''}${m}хв`;
}

function renderBus241() {
  const ttSnap = storage.getCache('bus241_tt');
  const liveSnap = storage.getCache('bus241_live');
  const settings = storage.getSettings();
  const walkMin = Number(settings.busWalkMin !== undefined ? settings.busWalkMin : 4);
  const res = computeBus241Departures(ttSnap ? ttSnap.data : null, liveSnap, Date.now());

  const sig = JSON.stringify({
    d: res.departures,
    s: res.sourceLabel,
    st: res.isStale,
    l: res.lastToday,
    f: res.firstTomorrow,
    w: walkMin,
  });
  if (!shouldUpdate('bus241', sig)) return;

  const badge = el('busSourceBadge');
  badge.textContent = res.sourceLabel;
  badge.className = res.sourceLabel === 'GPS' ? 'sync-badge gps' : 'sync-badge';

  const heroWait = el('busHeroWait');
  const heroTime = el('busHeroTime');
  const list = el('busList');
  list.textContent = '';
  list.className = 'bus-grid-5';

  if (res.departures.length === 0) {
    heroWait.textContent = 'НЕМАЄ ДАНИХ';
    heroTime.textContent = res.firstTomorrow ? `перший завтра ${res.firstTomorrow}` : '';
  } else {
    const first = res.departures[0];
    if (first.minsLeft <= 0) {
      heroWait.textContent = 'ЗАРАЗ';
    } else if (first.minsLeft >= 60) {
      const hh = Math.floor(first.minsLeft / 60);
      const mm = first.minsLeft % 60;
      heroWait.textContent = `ЧЕРЕЗ ${hh}Г ${mm < 10 ? '0' : ''}${mm}ХВ`;
    } else {
      heroWait.textContent = `ЧЕРЕЗ ${first.minsLeft} ХВ`;
    }

    let heroSub = first.isTomorrow
      ? `завтра о ${first.timeStr}`
      : `відправлення ${first.timeStr}`;
    if (walkMin > 0 && first.minsLeft <= 90) {
      const leaveIn = first.minsLeft - walkMin;
      heroSub += leaveIn <= 0 ? ' · ВИХОДИТИ ЗАРАЗ' : ` · вийти через ${leaveIn} хв`;
    }
    heroTime.textContent = heroSub;

    const shown = res.departures.slice(0, 5);
    const allTomorrow = shown.length > 0 && shown[0].isTomorrow;
    for (let idx = 0; idx < shown.length; idx += 1) {
      const dep = shown[idx];
      const isSoon = idx === 0 && dep.minsLeft <= 10;
      const card = makeEl('div', isSoon ? 'bus-card soon' : 'bus-card');
      card.appendChild(makeEl('div', 'bus-card-time', dep.timeStr));
      card.appendChild(makeEl('div', 'bus-card-wait', formatWaitUa(dep.minsLeft)));
      if (dep.source === 'GPS') {
        card.appendChild(makeEl('span', 'bus-card-tag', 'GPS'));
      } else if (dep.isTomorrow && !allTomorrow) {
        card.appendChild(makeEl('span', 'bus-card-tag', 'завтра'));
      }
      list.appendChild(card);
    }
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
  const chg = makeEl('div', chgVal < 0 ? 'coin-chg neg' : 'coin-chg', `${sign}${Math.abs(chgVal).toFixed(1)}%`);
  card.appendChild(chg);
  return card;
}

function renderCrypto() {
  const cSnap = storage.getCache('crypto');
  const data = cSnap && cSnap.data;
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
    const lim = Math.min(8, coins.length);
    for (let i = 0; i < lim; i += 1) {
      box.appendChild(makeCoinCard(coins[i]));
    }
  }
}

function renderVolatility() {
  const left = el('volColLeft');
  const right = el('volColRight');
  if (!left || !right) return;
  const vSnap = storage.getCache('volatility');
  const list = (vSnap && vSnap.data) || [];
  const sig = JSON.stringify(list);
  if (!shouldUpdate('volatility', sig)) return;

  left.textContent = '';
  right.textContent = '';
  if (list.length === 0) {
    left.textContent = 'Немає даних волатильності';
    return;
  }

  const lim = Math.min(10, list.length);
  for (let idx = 0; idx < lim; idx += 1) {
    const item = list[idx];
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
  }
}

function renderCalendar() {
  const box = el('agendaList');
  const ageEl = el('calAge');
  const calSnap = storage.getCache('calendar');
  const settings = storage.getSettings();
  const nowMs = Date.now();

  const rawItems = (calSnap && calSnap.data && calSnap.data.items) || [];
  const upcoming = [];
  for (let i = 0; i < rawItems.length && upcoming.length < 8; i += 1) {
    const ev = rawItems[i];
    if (ev.allDay) {
      upcoming.push(ev);
    } else {
      const endMs = ev.endMs || ev.startMs;
      if (!endMs || endMs >= nowMs) upcoming.push(ev);
    }
  }

  const age = formatAgeLabel(calSnap && calSnap.savedAt);
  const sig = JSON.stringify({ configured: Boolean(settings.gcalUrl), upcoming, age });
  if (!shouldUpdate('calendar', sig)) return;

  if (ageEl) ageEl.textContent = age;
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
  for (let i = 0; i < upcoming.length; i += 1) {
    const ev = upcoming[i];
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
  el('postModal').className = 'modal-backdrop';
}

function renderTelegram() {
  const settings = storage.getSettings();
  const snap = storage.getCache(`tg_${settings.activeTg}`);
  const posts = (snap && snap.data) || [];
  const sig = JSON.stringify({ active: settings.activeTg, chs: settings.tgChannels, posts });
  if (!shouldUpdate('telegram', sig)) return;

  const tabs = el('tgTabs');
  tabs.textContent = '';
  for (let i = 0; i < settings.tgChannels.length; i += 1) {
    const ch = settings.tgChannels[i];
    const btn = makeEl('button', ch === settings.activeTg ? 'seg-btn active' : 'seg-btn', `@${ch}`);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      storage.saveSettings({ activeTg: ch });
      renderTelegram();
      fetchTelegramPosts(ch, undefined, storage.getSettings().gcalUrl)
        .then((fetched) => {
          storage.setCache(`tg_${ch}`, fetched);
          renderTelegram();
        })
        .catch(() => {});
    });
    tabs.appendChild(btn);
  }

  const list = el('tgList');
  list.textContent = '';
  if (posts.length === 0) {
    list.appendChild(makeEl('div', 'empty-hint', `Немає постів @${settings.activeTg}. Натисніть ОНОВИТИ.`));
    return;
  }

  const lim = Math.min(5, posts.length);
  for (let i = 0; i < lim; i += 1) {
    const post = posts[i];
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
  if (!badge) return;
  const w = storage.getCache('weather');
  const c = storage.getCache('crypto');
  const latest = (w && w.savedAt) || (c && c.savedAt);
  if (anySuccess) {
    const txt = `ОНОВЛ. ${formatHmBucharest(Date.now())}`;
    if (shouldUpdate('sync', txt)) {
      badge.textContent = txt;
      badge.className = 'sync-badge';
    }
  } else if (latest) {
    const age = formatAgeLabel(latest) || 'кеш';
    const txt = `ОФЛАЙН · ${age}`;
    if (shouldUpdate('sync', txt)) {
      badge.textContent = txt;
      badge.className = 'sync-badge offline';
    }
  } else if (shouldUpdate('sync', 'ОФЛАЙН')) {
    badge.textContent = 'ОФЛАЙН';
    badge.className = 'sync-badge offline';
  }
}

function safeRun(label, fn) {
  try {
    fn();
  } catch (err) {
    recordDiag(`UI ${label}`, (err && err.message) || 'ERR');
  }
}

function renderAllFromCache() {
  safeRun('weather', renderWeatherAndAqi);
  safeRun('metar', () => renderMetar(false));
  safeRun('bus', renderBus241);
  safeRun('crypto', renderCrypto);
  safeRun('vol', renderVolatility);
  safeRun('cal', renderCalendar);
  safeRun('tg', renderTelegram);
}

function mergeBridgePayload(data, settings) {
  let ok = 0;
  if (Array.isArray(data.metar)) {
    let lrop = null;
    for (let i = 0; i < data.metar.length; i += 1) {
      if (data.metar[i] && data.metar[i].icaoId === 'LROP' && data.metar[i].rawOb) {
        lrop = data.metar[i];
        break;
      }
    }
    if (lrop) {
      storage.setCache('metar', { stations: { LROP: lrop.rawOb }, isFallbackModel: false });
      safeRun('metar', () => renderMetar(false));
      ok += 1;
    }
  }
  if (data.bus && Array.isArray(data.bus.lines)) {
    storage.setCache('bus241_live', parseBusArrivalsPayload(data.bus));
    safeRun('bus', renderBus241);
    ok += 1;
  }
  if (data.calendar && Array.isArray(data.calendar.items)) {
    storage.setCache('calendar', { configured: true, items: data.calendar.items });
    safeRun('cal', renderCalendar);
    ok += 1;
  }
  if (data.volatility) {
    if (Array.isArray(data.volatility.top10) && data.volatility.top10.length > 0) {
      storage.setCache('volatility', data.volatility.top10);
      safeRun('vol', renderVolatility);
      ok += 1;
    }
    if (Array.isArray(data.volatility.coins) && data.volatility.coins.length > 0) {
      const prevSnap = storage.getCache('crypto');
      const prev = (prevSnap && prevSnap.data) || {};
      storage.setCache('crypto', { ...prev, coins: data.volatility.coins });
      safeRun('crypto', renderCrypto);
      ok += 1;
    }
  }
  if (data.tg && typeof data.tg === 'object') {
    for (let i = 0; i < settings.tgChannels.length; i += 1) {
      const ch = settings.tgChannels[i];
      if (Array.isArray(data.tg[ch]) && data.tg[ch].length > 0) {
        storage.setCache(`tg_${ch}`, data.tg[ch]);
      }
    }
    safeRun('tg', renderTelegram);
    ok += 1;
  }
  return ok;
}

function refreshAll() {
  if (isRefreshing) return Promise.resolve();
  isRefreshing = true;
  lastRefreshAt = Date.now();
  diagLog.length = 0;
  renderDiag();

  const badge = el('syncStatus');
  if (badge) badge.textContent = 'ОНОВЛЕННЯ...';
  delete lastKeys.sync;

  const settings = storage.getSettings();
  let okCount = 0;

  function track(label, promise, onOk, onErr) {
    const t0 = Date.now();
    return promise.then(
      (val) => {
        onOk(val);
        okCount += 1;
        recordDiag(label, 'OK', Date.now() - t0);
        updateSyncBadge(true);
      },
      (err) => {
        const msg = err && err.name === 'AbortError' ? 'TIMEOUT' : ((err && err.message) || 'ERR');
        recordDiag(label, String(msg).slice(0, 36), Date.now() - t0);
        if (onErr) onErr();
      }
    );
  }

  const tasks = [
    track('Погода', fetchWeatherBucharest(), (v) => { storage.setCache('weather', v); safeRun('weather', renderWeatherAndAqi); }),
    track('AQI', fetchAirQualityBucharest(), (v) => { storage.setCache('aqi', v); safeRun('weather', renderWeatherAndAqi); }),
  ];

  let usedBridge = false;

  if (isValidAppsScriptUrl(settings.gcalUrl)) {
    const tBridge = Date.now();
    const bridgeFlow = fetchAllViaBridge(settings.gcalUrl, settings.tgChannels)
      .then(
        (bundle) => {
          if (bundle) {
            usedBridge = true;
            okCount += mergeBridgePayload(bundle, settings);
            recordDiag('Міст mode=all', 'OK', Date.now() - tBridge);
            updateSyncBadge(true);
          } else {
            recordDiag('Міст mode=all', 'стара версія / пусто', Date.now() - tBridge);
          }
          return bundle;
        },
        (err) => {
          const msg = err && err.name === 'AbortError' ? 'TIMEOUT' : ((err && err.message) || 'ERR');
          recordDiag('Міст mode=all', String(msg).slice(0, 36), Date.now() - tBridge);
          return null;
        }
      )
      .then((bundle) => {
        if (bundle) {
          const hasCoins = Boolean(bundle.volatility && Array.isArray(bundle.volatility.coins) && bundle.volatility.coins.length > 0);
          const hasTop10 = Boolean(bundle.volatility && Array.isArray(bundle.volatility.top10) && bundle.volatility.top10.length > 0);
          if (hasCoins && hasTop10) {
            return track('F&G/BTC.D', fetchSentimentOnly(), (s) => {
              const prevSnap = storage.getCache('crypto');
              const prev = (prevSnap && prevSnap.data) || {};
              storage.setCache('crypto', {
                ...prev,
                fearGreedToday: s.fearGreedToday !== null ? s.fearGreedToday : (prev.fearGreedToday !== undefined ? prev.fearGreedToday : null),
                fearGreedYesterday: s.fearGreedYesterday !== null ? s.fearGreedYesterday : (prev.fearGreedYesterday !== undefined ? prev.fearGreedYesterday : null),
                btcDominance: s.btcDominance !== null ? s.btcDominance : (prev.btcDominance !== undefined ? prev.btcDominance : null),
              });
              safeRun('crypto', renderCrypto);
            });
          }
          // Google Apps Script runs on US IPs where Binance returns HTTP 451 -> fetch crypto directly from device
          return track('Крипта (прямо)', fetchCryptoPulse(), (v) => {
            storage.setCache('crypto', v);
            if (Array.isArray(v.top10) && v.top10.length > 0) storage.setCache('volatility', v.top10);
            safeRun('crypto', renderCrypto);
            safeRun('vol', renderVolatility);
          });
        }
        return Promise.allSettled([
          track('METAR', fetchMetarBucharest(undefined, settings.gcalUrl), (v) => { storage.setCache('metar', v); safeRun('metar', () => renderMetar(false)); }, () => safeRun('metar', () => renderMetar(true))),
          track('Автобус 241', fetchBus241DrumulBinelui(undefined, settings.gcalUrl), (v) => { storage.setCache('bus241_live', v); safeRun('bus', renderBus241); }),
          track('Крипта', fetchCryptoPulse(), (v) => {
            storage.setCache('crypto', v);
            if (Array.isArray(v.top10) && v.top10.length > 0) storage.setCache('volatility', v.top10);
            safeRun('crypto', renderCrypto);
            safeRun('vol', renderVolatility);
          }),
          track('Календар', fetchCalendarAgenda(settings.gcalUrl), (v) => { storage.setCache('calendar', v); safeRun('cal', renderCalendar); }),
          track('Telegram', fetchTelegramPosts(settings.activeTg, undefined, settings.gcalUrl), (v) => {
            storage.setCache(`tg_${settings.activeTg}`, v);
            safeRun('tg', renderTelegram);
          }),
        ]);
      });

    tasks.push(bridgeFlow);
  } else {
    tasks.push(
      track('METAR', fetchMetarBucharest(undefined, ''), (v) => { storage.setCache('metar', v); safeRun('metar', () => renderMetar(false)); }, () => safeRun('metar', () => renderMetar(true))),
      track('Автобус 241', fetchBus241DrumulBinelui(undefined, ''), (v) => { storage.setCache('bus241_live', v); safeRun('bus', renderBus241); }),
      track('Крипта', fetchCryptoPulse(), (v) => {
        storage.setCache('crypto', v);
        if (Array.isArray(v.top10) && v.top10.length > 0) storage.setCache('volatility', v.top10);
        safeRun('crypto', renderCrypto);
        safeRun('vol', renderVolatility);
      }),
      track('Telegram', fetchTelegramPosts(settings.activeTg, undefined, ''), (v) => {
        storage.setCache(`tg_${settings.activeTg}`, v);
        safeRun('tg', renderTelegram);
      })
    );
  }

  return Promise.allSettled(tasks).then(() => {
    const mSnap = storage.getCache('metar');
    if (!usedBridge && !(mSnap && mSnap.data && mSnap.data.stations && mSnap.data.stations.LROP)) {
      safeRun('metar', () => renderMetar(true));
    }
    updateSyncBadge(okCount > 0);
    isRefreshing = false;
  }, () => {
    isRefreshing = false;
  });
}

function wireEvents() {
  const btnRefresh = el('btnRefresh');
  if (btnRefresh) btnRefresh.addEventListener('click', () => refreshAll());

  const btnClosePost = el('btnClosePost');
  if (btnClosePost) {
    btnClosePost.addEventListener('click', () => {
      el('postModal').className = 'modal-backdrop hidden';
    });
  }

  const btnSettings = el('btnSettings');
  if (btnSettings) {
    btnSettings.addEventListener('click', () => {
      const s = storage.getSettings();
      el('inputTgChannels').value = s.tgChannels.join(', ');
      el('inputBusWalkMin').value = String(s.busWalkMin !== undefined ? s.busWalkMin : 4);
      el('inputGcalUrl').value = s.gcalUrl || '';
      renderDiag();
      el('settingsModal').className = 'modal-backdrop';
    });
  }

  const btnCloseSettings = el('btnCloseSettings');
  if (btnCloseSettings) {
    btnCloseSettings.addEventListener('click', () => {
      el('settingsModal').className = 'modal-backdrop hidden';
    });
  }

  const form = el('settingsForm');
  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const channels = el('inputTgChannels').value.split(',');
      const gcalUrl = el('inputGcalUrl').value.trim();
      const busWalkMin = el('inputBusWalkMin').value.trim();
      if (gcalUrl && !isValidAppsScriptUrl(gcalUrl)) {
        alert('Вставте коректний https://script.google.com/macros/s/... URL.');
        return;
      }
      storage.saveSettings({ tgChannels: channels, gcalUrl, busWalkMin: busWalkMin === '' ? 4 : busWalkMin });
      el('settingsModal').className = 'modal-backdrop hidden';
      safeRun('bus', renderBus241);
      refreshAll();
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - lastRefreshAt > 10 * 60 * 1000) {
      refreshAll();
    }
  });
}

function clearLegacyServiceWorkers() {
  try {
    if (navigator && navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
      navigator.serviceWorker.getRegistrations().then((regs) => {
        for (let i = 0; i < regs.length; i += 1) regs[i].unregister();
      }).catch(() => {});
    }
    if (typeof caches !== 'undefined' && caches.keys) {
      caches.keys().then((keys) => {
        for (let i = 0; i < keys.length; i += 1) caches.delete(keys[i]);
      }).catch(() => {});
    }
  } catch {
    // Ignore on browsers without SW
  }
}

function init() {
  window.onerror = (msg, _src, line) => {
    recordDiag('JS ERR', `${msg} (L${line})`);
    const badge = el('syncStatus');
    if (badge) badge.textContent = 'JS ПОМИЛКА';
  };

  // Wire buttons FIRST so НАЛАШТ. and ОНОВИТИ always work even if anything else fails
  safeRun('events', wireEvents);
  safeRun('hash', absorbUrlHashConfig);
  safeRun('clock', updateClockAndUtc);
  renderDiag();
  renderAllFromCache();
  clearLegacyServiceWorkers();

  fetchBus241Timetable()
    .then((tt) => {
      storage.setCache('bus241_tt', tt);
      safeRun('bus', renderBus241);
    })
    .catch((err) => {
      recordDiag('Розклад 241', (err && err.message) || 'ERR');
    });

  refreshAll();

  setInterval(() => {
    safeRun('clock', updateClockAndUtc);
    safeRun('bus', renderBus241);
  }, 60 * 1000);

  setInterval(() => {
    refreshAll();
  }, 10 * 60 * 1000);
}

init();
