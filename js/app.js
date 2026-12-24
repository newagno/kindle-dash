import { storage } from './storage.js';
import {
  fetchWeatherBucharest,
  fetchAirQualityBucharest,
  fetchMetarBucharest,
  fetchCryptoPulse,
  fetchCalendarAgenda,
  fetchTelegramPosts,
  fetchBus241DrumulBinelui,
  fetchVolatilityTop10,
} from './api.js';
import {
  decodeMetar,
  degToCompassUa,
  formatSunAndDaylight,
  describeAqi,
  buildActionBanner,
  buildWeeklyForecast,
  evaluateFunding,
  describeFearGreed,
} from './advisor.js';

const el = (id) => document.getElementById(id);

function absorbUrlHashConfig() {
  const hash = window.location.hash || '';
  if (!hash.startsWith('#')) return;
  const params = new URLSearchParams(hash.slice(1));
  const patch = {};
  if (params.get('gcal')) patch.gcalUrl = params.get('gcal');
  if (params.get('tg')) patch.tgChannels = params.get('tg').split(',');
  if (Object.keys(patch).length > 0) {
    storage.saveSettings(patch);
    history.replaceState(null, '', window.location.pathname + window.location.search);
  }
}

function updateClockAndUtc() {
  const now = new Date();
  el('clockTime').textContent = new Intl.DateTimeFormat('uk-UA', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Europe/Bucharest',
  }).format(now);

  el('clockDate').textContent = new Intl.DateTimeFormat('uk-UA', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Europe/Bucharest',
  }).format(now);

  const utcMinLeft = 24 * 60 - (now.getUTCHours() * 60 + now.getUTCMinutes());
  const h = String(Math.floor(utcMinLeft / 60)).padStart(2, '0');
  const m = String(utcMinLeft % 60).padStart(2, '0');
  el('utcCountdown').textContent = `UTC свічка: ${h}г ${m}хв`;
}

function formatPrice(n) {
  const val = Number(n || 0);
  if (val >= 1000) return Math.round(val).toLocaleString('en-US');
  if (val >= 10) return val.toFixed(1);
  return val.toFixed(2);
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
  el('curTemp').textContent = `${temp >= 0 ? '+' : ''}${temp}°`;
  el('curFeels').textContent = `відчув. ${feels >= 0 ? '+' : ''}${feels}°`;

  const wind = Math.round(Number(cur.wind_speed_10m ?? 0));
  const gust = Math.round(Number(cur.wind_gusts_10m ?? 0));
  const dir = degToCompassUa(cur.wind_direction_10m);
  const uv = Number(cur.uv_index ?? daily.uv_index_max?.[0] ?? 0).toFixed(0);
  el('curWindUv').textContent = `Вітер: ${wind}/${gust} км/г ${dir} · UV: ${uv}`;

  const sun = formatSunAndDaylight(daily.sunrise?.[0], daily.sunset?.[0]);
  el('sunRow').textContent = `☀ Схід: ${sun.sunrise} · Захід: ${sun.sunset} (день ${sun.durationText})`;

  const aqiInfo = describeAqi(aqiCur.european_aqi, aqiCur.pm2_5, aqiCur.pm10, aqiCur.carbon_monoxide);
  el('aqiRow').textContent = aSnap?.data ? `🍃 ${aqiInfo.summaryUa}` : '🍃 Повітря: немає даних';

  const probs = (w.hourly?.precipitation_probability || []).slice(0, 6).map(Number);
  const sums = (w.hourly?.precipitation || []).slice(0, 6).map(Number);
  const gusts = (w.hourly?.wind_gusts_10m || []).slice(0, 6).map(Number);

  const banner = buildActionBanner({
    feelsLikeC: feels,
    next6hMaxPrecipProb: probs.length ? Math.max(...probs) : Number(daily.precipitation_probability_max?.[0] || 0),
    next6hPrecipSum: sums.reduce((a, b) => a + b, 0),
    next6hMaxGustKmh: gusts.length ? Math.max(...gusts) : gust,
    uvIndex: Number(uv),
    eaqi: aqiCur.european_aqi ?? 25,
    pm25: aqiCur.pm2_5 ?? 5,
  });
  el('actionBanner').textContent = banner.fullBanner;

  const week = buildWeeklyForecast(daily);
  const grid = el('weeklyGrid');
  grid.innerHTML = '';
  for (const d of week) {
    const cell = document.createElement('div');
    cell.className = 'day-cell';
    const tMaxStr = `${d.tMax >= 0 ? '+' : ''}${d.tMax}°`;
    const tMinStr = `${d.tMin >= 0 ? '+' : ''}${d.tMin}°`;
    cell.innerHTML =
      `<div class="day-name">${d.dayLabelUa}</div>` +
      `<div class="day-icon">${d.icon}</div>` +
      `<div class="day-temps">${tMaxStr}/${tMinStr}</div>` +
      `<div class="day-rain">💧${d.precipProb}%</div>` +
      `<div class="day-wind">${d.windGustMax}км/г</div>`;
    grid.appendChild(cell);
  }
}

function renderMetar() {
  const station = 'LROP';
  el('locTitle').textContent = `БУХАРЕСТ · ${station}`;

  const mSnap = storage.getCache('metar');
  const raw = mSnap?.data?.stations?.[station] || '';
  if (!raw) {
    el('metarCompact').textContent = `✈ LROP (Отопені): немає свіжого METAR`;
    return;
  }
  const dec = decodeMetar(raw, Date.now());
  const modelTag = raw.includes('[МОДЕЛЬ ЗПС]') ? ' [модель]' : '';
  el('metarCompact').textContent = `✈ ${dec.summaryUa}${modelTag}`;
}

function formatBusTimeUa(ms) {
  return new Intl.DateTimeFormat('uk-UA', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Europe/Bucharest',
  }).format(new Date(ms));
}

function renderBus241() {
  const node = el('busCompact');
  if (!node) return;
  const snap = storage.getCache('bus241');
  if (!snap?.data) {
    node.textContent = '🚌 241 Drumul Binelui → Apărătorii Patriei: очікування…';
    return;
  }
  const now = Date.now();
  const baseMs = snap.savedAt || now;
  const upcoming = (snap.data.arrivals || [])
    .map((a) => {
      const etaMs = baseMs + Number(a.sec) * 1000;
      const minsLeft = Math.round((etaMs - now) / 60000);
      return { minsLeft, timeStr: formatBusTimeUa(etaMs), isTimetable: a.isTimetable };
    })
    .filter((x) => x.minsLeft >= -1);

  if (upcoming.length === 0) {
    node.textContent = '🚌 241 Drumul Binelui → Apărătorii Patriei: рейсів найближчим часом немає';
    return;
  }

  const first = upcoming[0];
  const waitTxt = first.minsLeft <= 0 ? 'зараз' : `через ${first.minsLeft} хв`;
  const srcTag = first.isTimetable ? 'розкл.' : 'GPS';
  const nextThree = upcoming.slice(1, 4).map((x) => x.timeStr);
  const tail = nextThree.length > 0 ? ` · далі: ${nextThree.join(', ')}` : '';
  node.textContent = `🚌 241 Drumul Binelui → Apărătorii Patriei: ${waitTxt} (${first.timeStr}, ${srcTag})${tail}`;
}

function renderCrypto() {
  const cSnap = storage.getCache('crypto');
  if (!cSnap?.data) return;
  const c = cSnap.data;

  if (c.fearGreedToday !== null) {
    const fg = describeFearGreed(c.fearGreedToday);
    el('fngMain').textContent = `${fg.value} · ${fg.labelUa}`;
    el('fngBar').textContent = fg.barText;
  }
  const yest = c.fearGreedYesterday !== null ? c.fearGreedYesterday : '--';
  const dom = c.btcDominance !== null ? `${c.btcDominance}%` : '--%';
  el('fngSub').textContent = `Вчора: ${yest} · BTC.D: ${dom}`;

  const tbody = el('cryptoBody');
  tbody.innerHTML = '';
  for (const coin of c.coins || []) {
    const tr = document.createElement('tr');
    const arrow = coin.change24h >= 0 ? '▲' : '▼';
    const sign = coin.change24h >= 0 ? '+' : '';
    const fund = evaluateFunding(coin.fundingRate);
    const fundCell = `${fund.pctText}${fund.isHot ? '⚠' : ''}`;
    tr.innerHTML =
      `<td>${coin.symbol}</td>` +
      `<td>${formatPrice(coin.price)}</td>` +
      `<td>${arrow}${sign}${coin.change24h.toFixed(1)}%</td>` +
      `<td>${fundCell}</td>`;
    tbody.appendChild(tr);
  }
}

function renderVolatility() {
  const grid = el('volGrid');
  if (!grid) return;
  const snap = storage.getCache('volatility');
  const list = snap?.data || [];
  if (list.length === 0) {
    grid.textContent = 'Немає даних волатильності Binance Perp';
    return;
  }
  grid.innerHTML = '';
  list.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'vol-item';
    const sign = item.change24h >= 0 ? '+' : '';
    const left = document.createElement('span');
    left.className = 'vol-sym';
    left.textContent = `${idx + 1}.${item.symbol}`;
    const right = document.createElement('span');
    right.textContent = `${item.volatilityPct.toFixed(1)}% (${sign}${item.change24h.toFixed(0)}%) $${item.quoteVolM}M`;
    row.appendChild(left);
    row.appendChild(right);
    grid.appendChild(row);
  });
}

function renderAgendaAndTodos() {
  const box = el('agendaList');
  box.innerHTML = '';

  const todos = storage.getTodos();
  for (const t of todos) {
    const row = document.createElement('div');
    row.className = `todo-item${t.done ? ' done' : ''}`;
    row.innerHTML = `<span class="todo-box">${t.done ? '[✓]' : '[ ]'}</span><span class="todo-text"></span>`;
    row.querySelector('.todo-text').textContent = t.text;
    row.addEventListener('click', () => {
      storage.toggleTodo(t.id);
      renderAgendaAndTodos();
    });
    box.appendChild(row);
  }

  const calSnap = storage.getCache('calendar');
  const settings = storage.getSettings();
  if (!settings.gcalUrl) {
    const hint = document.createElement('div');
    hint.className = 'empty-hint';
    hint.textContent = 'Календар newagno665@gmail.com: додайте URL мосту в [⚙ НАЛАШТ.]';
    box.appendChild(hint);
    return;
  }

  const items = calSnap?.data?.items || [];
  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-hint';
    empty.textContent = 'Найближчих подій у Google Calendar немає.';
    box.appendChild(empty);
    return;
  }

  let lastGroup = '';
  for (const ev of items.slice(0, 6)) {
    if (ev.dayGroup && ev.dayGroup !== lastGroup) {
      lastGroup = ev.dayGroup;
      const div = document.createElement('div');
      div.className = 'day-divider';
      div.textContent = lastGroup;
      box.appendChild(div);
    }
    const item = document.createElement('div');
    item.className = 'cal-item';
    item.innerHTML = `<span class="cal-time"></span> · <span class="cal-title"></span>`;
    item.querySelector('.cal-time').textContent = ev.timeLabel || 'Подія';
    item.querySelector('.cal-title').textContent = ev.title || '';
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
  const tabs = el('tgTabs');
  tabs.innerHTML = '';
  for (const ch of settings.tgChannels) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `seg-btn${ch === settings.activeTg ? ' active' : ''}`;
    btn.textContent = `@${ch}`;
    btn.addEventListener('click', async () => {
      storage.saveSettings({ activeTg: ch });
      renderTelegram();
      try {
        const posts = await fetchTelegramPosts(ch, globalThis.fetch, storage.getSettings().gcalUrl);
        storage.setCache(`tg_${ch}`, posts);
        renderTelegram();
      } catch {
        // Keep cached channel posts offline
      }
    });
    tabs.appendChild(btn);
  }

  const list = el('tgList');
  list.innerHTML = '';
  const snap = storage.getCache(`tg_${settings.activeTg}`);
  const posts = snap?.data || [];
  if (posts.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-hint';
    empty.textContent = `Немає завантажених постів @${settings.activeTg}. Натисніть ↻ ОНОВИТИ.`;
    list.appendChild(empty);
    return;
  }

  for (const post of posts.slice(0, 5)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tg-item';
    const tm = document.createElement('span');
    tm.className = 'tg-time';
    tm.textContent = post.timeLabel;
    const tx = document.createElement('span');
    tx.textContent = post.preview;
    btn.appendChild(tm);
    btn.appendChild(tx);
    btn.addEventListener('click', () => openPostModal(post));
    list.appendChild(btn);
  }
}

function updateSyncBadge(anySuccess) {
  const badge = el('syncStatus');
  const latest = storage.getCache('weather')?.savedAt || storage.getCache('crypto')?.savedAt;
  if (anySuccess) {
    const hm = new Intl.DateTimeFormat('uk-UA', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/Bucharest',
    }).format(new Date());
    badge.textContent = `ОНОВЛ. ${hm}`;
    badge.classList.remove('offline');
  } else if (latest) {
    const mins = Math.max(1, Math.round((Date.now() - latest) / 60000));
    const age = mins >= 60 ? `${Math.round(mins / 60)} год` : `${mins} хв`;
    badge.textContent = `ОФЛАЙН · ${age}`;
    badge.classList.add('offline');
  } else {
    badge.textContent = 'ОФЛАЙН';
    badge.classList.add('offline');
  }
}

function renderAllFromCache() {
  renderWeatherAndAqi();
  renderMetar();
  renderBus241();
  renderCrypto();
  renderVolatility();
  renderAgendaAndTodos();
  renderTelegram();
}

async function refreshAll() {
  const badge = el('syncStatus');
  badge.textContent = 'ОНОВЛЕННЯ…';
  const settings = storage.getSettings();
  let okCount = 0;

  const track = (promise, onOk) =>
    promise
      .then((val) => {
        onOk(val);
        okCount += 1;
        updateSyncBadge(true);
      })
      .catch(() => {});

  const tasks = [
    track(fetchWeatherBucharest(), (v) => { storage.setCache('weather', v); renderWeatherAndAqi(); }),
    track(fetchAirQualityBucharest(), (v) => { storage.setCache('aqi', v); renderWeatherAndAqi(); }),
    track(fetchMetarBucharest(globalThis.fetch, settings.gcalUrl), (v) => { storage.setCache('metar', v); renderMetar(); }),
    track(fetchBus241DrumulBinelui(globalThis.fetch, settings.gcalUrl), (v) => { storage.setCache('bus241', v); renderBus241(); }),
    track(fetchCryptoPulse(), (v) => { storage.setCache('crypto', v); renderCrypto(); }),
    track(fetchVolatilityTop10(), (v) => { storage.setCache('volatility', v); renderVolatility(); }),
    track(fetchTelegramPosts(settings.activeTg, globalThis.fetch, settings.gcalUrl), (v) => {
      storage.setCache(`tg_${settings.activeTg}`, v);
      renderTelegram();
    }),
  ];

  if (settings.gcalUrl) {
    tasks.push(
      track(fetchCalendarAgenda(settings.gcalUrl), (v) => {
        storage.setCache('calendar', v);
        renderAgendaAndTodos();
      })
    );
  }

  await Promise.allSettled(tasks);
  updateSyncBadge(okCount > 0);
}

function wireEvents() {
  el('btnRefresh').addEventListener('click', () => refreshAll());

  el('btnToggleAddTodo').addEventListener('click', () => {
    const form = el('todoForm');
    form.classList.toggle('hidden');
    if (!form.classList.contains('hidden')) el('todoInput').focus();
  });

  el('todoForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = el('todoInput');
    if (storage.addTodo(input.value)) {
      input.value = '';
      el('todoForm').classList.add('hidden');
      renderAgendaAndTodos();
    }
  });

  el('btnClearDone').addEventListener('click', () => {
    storage.clearDoneTodos();
    renderAgendaAndTodos();
  });

  el('btnClosePost').addEventListener('click', () => {
    el('postModal').classList.add('hidden');
  });

  el('btnSettings').addEventListener('click', () => {
    const s = storage.getSettings();
    el('inputTgChannels').value = s.tgChannels.join(', ');
    el('inputGcalUrl').value = s.gcalUrl || '';
    el('settingsModal').classList.remove('hidden');
  });

  el('btnCloseSettings').addEventListener('click', () => {
    el('settingsModal').classList.add('hidden');
  });

  el('settingsForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const channels = el('inputTgChannels').value.split(',');
    const gcalUrl = el('inputGcalUrl').value.trim();
    storage.saveSettings({ tgChannels: channels, gcalUrl });
    el('settingsModal').classList.add('hidden');
    refreshAll();
  });
}

function init() {
  absorbUrlHashConfig();
  updateClockAndUtc();
  setInterval(updateClockAndUtc, 60000);
  wireEvents();
  renderAllFromCache();
  refreshAll();

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

init();
