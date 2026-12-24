/**
 * Приватний міст Google Calendar + Tasks + METAR + Bus 241 + Telegram + Volatility
 * для Kindle Paperwhite 11 E-Ink Dashboard.
 *
 * Як оновити / розгорнути:
 * 1. Відкрийте https://script.google.com -> ваш проєкт (або New project).
 * 2. Вставте цей код і замініть SECRET_TOKEN на довгий випадковий пароль (32+ символи).
 * 3. У налаштуваннях проєкту (Project Settings) виставте Time zone: Europe/Bucharest.
 * 4. (Опційно для Google Tasks) Зліва Services (+) -> Tasks API -> Add.
 * 5. Deploy -> Manage deployments -> Edit -> Version: New version -> Deploy.
 *    (Для нового проєкту: Deploy -> New deployment -> Web app -> Execute as: Me, Who has access: Anyone).
 * 6. Підключення на Kindle (раз на пристрій, без збереження секретів у коді):
 *    відкрийте коротке посилання, що веде на:
 *    https://<USER>.github.io/<REPO>/#gcal=https://script.google.com/macros/s/<DEPLOY_ID>/exec?token=<SECRET_TOKEN>
 */

const SECRET_TOKEN = 'CHANGE_ME_TO_LONG_RANDOM_TOKEN_32_CHARS';
const TIMEZONE = 'Europe/Bucharest';
const BUS_STOP_ID = '10900';
const IGNORE_CALENDAR_NAMES = [
  'holidays',
  'свята',
  'sărbători',
  'sarbatori',
  'birthdays',
  'дні народження',
  'week numbers',
];

function doGet(e) {
  const token = (e && e.parameter && e.parameter.token) || '';
  if (!SECRET_TOKEN || SECRET_TOKEN.indexOf('CHANGE_ME') === 0 || !constantTimeEquals(token, SECRET_TOKEN)) {
    return jsonOut({ error: 'Unauthorized', items: [] });
  }

  const mode = (e && e.parameter && e.parameter.mode) || 'calendar';

  if (mode === 'all') {
    const channelsRaw = String((e && e.parameter && e.parameter.tg) || '');
    const channels = channelsRaw
      .split(',')
      .map(function (c) { return c.replace(/[^a-zA-Z0-9_]/g, ''); })
      .filter(Boolean)
      .slice(0, 4);
    return jsonOut(getAllBundled(channels));
  }

  if (mode === 'metar') {
    return textOut(fetchMetarRaw(), ContentService.MimeType.JSON);
  }

  if (mode === 'bus') {
    const stop = String((e && e.parameter && e.parameter.stop) || BUS_STOP_ID).replace(/[^0-9]/g, '') || BUS_STOP_ID;
    return textOut(fetchBusRaw(stop), ContentService.MimeType.JSON);
  }

  if (mode === 'tg') {
    const ch = String((e && e.parameter && e.parameter.ch) || '').replace(/[^a-zA-Z0-9_]/g, '');
    if (!ch) return textOut('', ContentService.MimeType.TEXT);
    return textOut(UrlFetchApp.fetch('https://t.me/s/' + ch, { muteHttpExceptions: true }).getContentText(), ContentService.MimeType.TEXT);
  }

  return jsonOut(getCalendarPayload());
}

function constantTimeEquals(a, b) {
  var sa = String(a || '');
  var sb = String(b || '');
  if (sa.length !== sb.length) return false;
  var diff = 0;
  for (var i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

function getAllBundled(channels) {
  var cache = CacheService.getScriptCache();
  var now = new Date();
  var out = {
    updatedAt: now.toISOString(),
    metar: null,
    bus: null,
    calendar: null,
    volatility: null,
    tg: {},
  };

  var reqs = [];
  var keys = [];

  var cachedMetar = cache.get('metar_lrop');
  if (cachedMetar) {
    out.metar = parseJsonSafe(cachedMetar, null);
  } else {
    reqs.push({ url: 'https://aviationweather.gov/api/data/metar?ids=LROP&format=json', muteHttpExceptions: true });
    keys.push('metar');
  }

  var cachedBus = cache.get('bus_' + BUS_STOP_ID);
  if (cachedBus) {
    out.bus = parseJsonSafe(cachedBus, null);
  } else {
    reqs.push({ url: 'https://maps.mo-bi.ro/api/nextArrivals/' + BUS_STOP_ID, muteHttpExceptions: true });
    keys.push('bus');
  }

  var cachedVol = cache.get('binance_vol_top10_v2');
  if (cachedVol) {
    out.volatility = parseJsonSafe(cachedVol, null);
  } else {
    reqs.push({ url: 'https://fapi.binance.com/fapi/v1/ticker/24hr', muteHttpExceptions: true });
    keys.push('fapi');
    reqs.push({ url: 'https://fapi.binance.com/fapi/v1/premiumIndex', muteHttpExceptions: true });
    keys.push('prem');
  }

  for (var i = 0; i < channels.length; i++) {
    var ch = channels[i];
    var cachedTg = cache.get('tg_' + ch);
    if (cachedTg) {
      out.tg[ch] = parseJsonSafe(cachedTg, []);
    } else {
      reqs.push({ url: 'https://t.me/s/' + ch, muteHttpExceptions: true });
      keys.push('tg:' + ch);
    }
  }

  if (reqs.length > 0) {
    var responses = [];
    var fapiArr = null;
    var fundMap = {};
    try {
      responses = UrlFetchApp.fetchAll(reqs);
    } catch (err) {
      responses = [];
    }
    for (var r = 0; r < responses.length; r++) {
      var res = responses[r];
      var key = keys[r];
      if (!res || res.getResponseCode() !== 200) continue;
      var body = res.getContentText();

      if (key === 'metar') {
        var metarParsed = parseJsonSafe(body, null);
        if (Array.isArray(metarParsed) && metarParsed.length > 0) {
          out.metar = metarParsed;
          cache.put('metar_lrop', JSON.stringify(metarParsed), 300);
        }
      } else if (key === 'bus') {
        var busParsed = parseJsonSafe(body, null);
        if (busParsed && Array.isArray(busParsed.lines)) {
          out.bus = busParsed;
          cache.put('bus_' + BUS_STOP_ID, JSON.stringify(busParsed), 45);
        }
      } else if (key === 'fapi') {
        fapiArr = parseJsonSafe(body, []);
      } else if (key === 'prem') {
        var premArr = parseJsonSafe(body, []);
        if (Array.isArray(premArr)) {
          for (var p = 0; p < premArr.length; p++) {
            if (premArr[p] && premArr[p].symbol) {
              fundMap[premArr[p].symbol] = Number(premArr[p].lastFundingRate);
            }
          }
        }
      } else if (key.indexOf('tg:') === 0) {
        var chName = key.slice(3);
        var posts = extractTgPostsCompact(body, chName, 5);
        out.tg[chName] = posts;
        cache.put('tg_' + chName, JSON.stringify(posts), 180);
      }
    }
    if (fapiArr) {
      var volTop = extractVolatilityAndCoins(fapiArr, fundMap);
      out.volatility = volTop;
      cache.put('binance_vol_top10_v2', JSON.stringify(volTop), 120);
    }
  }

  var cachedCal = cache.get('calendar_v2');
  if (cachedCal) {
    out.calendar = parseJsonSafe(cachedCal, { items: [] });
  } else {
    var cal = getCalendarPayload();
    out.calendar = cal;
    cache.put('calendar_v2', JSON.stringify(cal), 120);
  }

  return out;
}

function extractVolatilityAndCoins(arr, fundMap) {
  if (!Array.isArray(arr)) return { top10: [], coins: [] };
  var watchlist = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'HYPEUSDT', 'ZECUSDT', 'LITUSDT', 'ANTUSDT'];
  var coins = [];
  var bySym = {};
  var vol = [];
  var fm = fundMap || {};

  for (var i = 0; i < arr.length; i++) {
    var x = arr[i];
    if (!x || !x.symbol) continue;
    bySym[x.symbol] = x;
    var qv = Number(x.quoteVolume || 0);
    var lo = Number(x.lowPrice || 0);
    var hi = Number(x.highPrice || 0);
    if (x.symbol.slice(-4) === 'USDT' && qv >= 10000000 && lo > 0) {
      vol.push({
        symbol: x.symbol.slice(0, -4),
        volatilityPct: ((hi - lo) / lo) * 100,
        change24h: Number(x.priceChangePercent || 0),
        quoteVolM: Math.round(qv / 1000000),
      });
    }
  }

  vol.sort(function (a, b) { return b.volatilityPct - a.volatilityPct; });

  for (var w = 0; w < watchlist.length; w++) {
    var sym = watchlist[w];
    var row = bySym[sym];
    if (row) {
      coins.push({
        symbol: sym.slice(0, -4),
        price: Number(row.lastPrice || 0),
        change24h: Number(row.priceChangePercent || 0),
        fundingRate: fm[sym] !== undefined ? fm[sym] : null,
      });
    }
  }

  return { top10: vol.slice(0, 10), coins: coins };
}

function extractTgPostsCompact(html, channelName, limit) {
  var src = String(html || '');
  var blocks = src.split(/class="tgme_widget_message_wrap[^"]*"/i).slice(1);
  var parsed = [];
  for (var i = 0; i < blocks.length; i++) {
    var block = blocks[i];
    var idMatch = block.match(/data-post="([^"]+)"/i);
    var textMatch = block.match(/class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    var timeMatch = block.match(/<time[^>]*datetime="([^"]+)"[^>]*>([^<]*)<\/time>/i);
    if (!textMatch) continue;
    var fullText = stripHtmlSimple(textMatch[1]);
    if (!fullText || fullText.length < 6) continue;
    var iso = timeMatch ? timeMatch[1] : '';
    var timeLabel = timeMatch ? timeMatch[2].trim() : '';
    if (iso) {
      var dt = new Date(iso);
      if (!isNaN(dt.getTime())) {
        timeLabel = Utilities.formatDate(dt, TIMEZONE, 'HH:mm');
      }
    }
    var oneLine = fullText.replace(/\s+/g, ' ');
    var preview = oneLine.length > 105 ? oneLine.slice(0, 102) + '...' : oneLine;
    parsed.push({
      id: idMatch ? idMatch[1] : channelName + '/' + parsed.length,
      channel: channelName,
      timeLabel: timeLabel || '-',
      timestampIso: iso,
      preview: preview,
      fullText: fullText.slice(0, 1200),
    });
  }
  return parsed.reverse().slice(0, limit);
}

function stripHtmlSimple(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, function (_, dec) { return String.fromCharCode(Number(dec)); })
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function fetchMetarRaw() {
  return UrlFetchApp.fetch('https://aviationweather.gov/api/data/metar?ids=LROP&format=json', { muteHttpExceptions: true }).getContentText();
}

function fetchBusRaw(stop) {
  return UrlFetchApp.fetch('https://maps.mo-bi.ro/api/nextArrivals/' + stop, { muteHttpExceptions: true }).getContentText();
}

function isIgnoredCalendar(name) {
  var lower = String(name || '').toLowerCase();
  for (var i = 0; i < IGNORE_CALENDAR_NAMES.length; i++) {
    if (lower.indexOf(IGNORE_CALENDAR_NAMES[i]) !== -1) return true;
  }
  return false;
}

function getCalendarPayload() {
  var now = new Date();
  var nowMs = now.getTime();
  var endWindow = new Date(nowMs + 7 * 24 * 3600 * 1000);
  var items = [];

  var calendars = CalendarApp.getAllCalendars();
  for (var c = 0; c < calendars.length; c++) {
    var cal = calendars[c];
    if (cal.isHidden()) continue;
    if (isIgnoredCalendar(cal.getName())) continue;
    var events = cal.getEvents(now, endWindow);
    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      var st = ev.getStartTime();
      var en = ev.getEndTime();
      var allDay = ev.isAllDayEvent();
      if (!allDay && en.getTime() < nowMs) continue;
      items.push({
        title: ev.getTitle() || '(Без назви)',
        startMs: st.getTime(),
        endMs: en.getTime(),
        startIso: st.toISOString(),
        allDay: allDay,
        timeLabel: allDay ? 'Весь день' : Utilities.formatDate(st, TIMEZONE, 'HH:mm'),
        dayGroup: formatDayUa(st),
      });
    }
  }

  try {
    if (typeof Tasks !== 'undefined' && Tasks.Tasklists) {
      var lists = Tasks.Tasklists.list().items || [];
      for (var l = 0; l < lists.length; l++) {
        var tasks = (Tasks.Tasks.list(lists[l].id, { showCompleted: false }).items) || [];
        for (var t = 0; t < tasks.length; t++) {
          var task = tasks[t];
          if (!task.title) continue;
          var due = task.due ? new Date(task.due) : now;
          items.push({
            title: '[T] ' + task.title,
            startMs: due.getTime(),
            endMs: due.getTime() + 3600 * 1000,
            startIso: due.toISOString(),
            allDay: true,
            timeLabel: 'Задача',
            dayGroup: formatDayUa(due),
          });
        }
      }
    }
  } catch (err) {
    // Tasks service is optional
  }

  items.sort(function (a, b) { return a.startMs - b.startMs; });
  return { updatedAt: now.toISOString(), items: items.slice(0, 16) };
}

function formatDayUa(dateObj) {
  var days = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  var months = ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'];
  var localStr = Utilities.formatDate(dateObj, TIMEZONE, 'yyyy-MM-dd');
  var parts = localStr.split('-');
  var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  return days[d.getDay()] + ', ' + parts[2] + ' ' + months[d.getMonth()];
}

function parseJsonSafe(raw, fallback) {
  try { return JSON.parse(raw); } catch (e) { return fallback; }
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function textOut(txt, mime) {
  return ContentService.createTextOutput(String(txt || '')).setMimeType(mime);
}

/**
 * Опційно: налаштуйте Time-driven trigger (кожні 5-10 хв) на функцію warmCache(),
 * щоб Kindle завжди отримував дані миттєво з CacheService.
 */
function warmCache() {
  getAllBundled(['WatcherGuru', 'ssternenko', 'lachentyt', 'ToBeOr_Official']);
}
