const DAYS_UA = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const TZ = 'Europe/Bucharest';

const WX_BASE = {
  DZ: 'мряка',
  RA: 'дощ',
  SN: 'сніг',
  SG: 'сніг. зерна',
  PL: 'криж. дощ',
  GR: 'град',
  GS: 'дрібн. град',
  FG: 'туман',
  BR: 'серпанок',
  HZ: 'імла',
  FU: 'дим',
  DU: 'пил',
  SA: 'пісок',
  SQ: 'шквал',
  FC: 'смерч',
  SH: 'злива',
  TS: 'гроза',
  FZ: 'криж.',
  RASN: 'дощ зі снігом',
  SNRA: 'сніг з дощем',
  TSRA: 'гроза з дощем',
  TSSN: 'гроза зі снігом',
  SHRA: 'злива',
  SHSN: 'снігопад',
  FZFG: 'криж. туман',
  FZRA: 'криж. дощ',
  FZDZ: 'криж. мряка',
  DZRA: 'мряка з дощем',
  RADZ: 'дощ з мрякою',
};

function decodeWxToken(tok) {
  if (!tok || typeof tok !== 'string') return '';
  let s = tok;
  let prefix = '';
  if (s.startsWith('VC')) {
    prefix = 'поблизу ';
    s = s.slice(2);
  } else if (s.startsWith('-')) {
    prefix = 'слабк. ';
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    prefix = 'сильн. ';
    s = s.slice(1);
  }
  if (WX_BASE[s]) return `${prefix}${WX_BASE[s]}`;
  return '';
}

export function wmoToIcon(code) {
  const c = Number(code);
  if (c === 0) return 'sun';
  if (c === 1 || c === 2) return 'partly';
  if (c === 3) return 'cloud';
  if (c === 45 || c === 48) return 'fog';
  if (c >= 51 && c <= 57) return 'drizzle';
  if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return 'rain';
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return 'snow';
  if (c >= 95) return 'storm';
  return 'partly';
}

export function degToCompassUa(deg) {
  if (deg === null || deg === undefined || Number.isNaN(Number(deg))) return '';
  const dirs = ['Пн', 'ПнСх', 'Сх', 'ПдСх', 'Пд', 'ПдЗх', 'Зх', 'ПнЗх'];
  const idx = Math.round((((Number(deg) % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

function parseSignedMetarInt(token) {
  if (!token) return null;
  const neg = token.startsWith('M');
  const val = parseInt(neg ? token.slice(1) : token, 10);
  if (Number.isNaN(val)) return null;
  return neg ? -val : val;
}

export function decodeMetar(rawMetar, nowMs = Date.now()) {
  const raw = String(rawMetar || '').trim().replace(/\s+/g, ' ');
  if (!raw) {
    return {
      station: 'LROP',
      raw: 'Немає даних METAR',
      ageMinutes: null,
      tempC: null,
      dewC: null,
      windDeg: '—',
      windKmh: 0,
      gustKmh: 0,
      visText: '—',
      cloudsText: '—',
      qnhHpa: null,
      flightCat: '—',
      wxText: '',
      summaryUa: 'METAR недоступний',
    };
  }

  const parts = raw.replace(/^METAR\s+|^SPECI\s+/i, '').split(' ');
  const station = parts[0] || 'LROP';

  let ageMinutes = null;
  const timeTok = parts.find((p) => /^\d{6}Z$/.test(p));
  if (timeTok) {
    const day = parseInt(timeTok.slice(0, 2), 10);
    const hour = parseInt(timeTok.slice(2, 4), 10);
    const min = parseInt(timeTok.slice(4, 6), 10);
    const ref = new Date(nowMs);
    const obs = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), day, hour, min, 0));
    if (obs.getTime() - nowMs > 36 * 3600 * 1000) {
      obs.setUTCMonth(obs.getUTCMonth() - 1);
    }
    ageMinutes = Math.max(0, Math.round((nowMs - obs.getTime()) / 60000));
  }

  let isCalm = false;
  let windDeg = 'штиль';
  let windKmh = 0;
  let gustKmh = 0;
  const windTok = parts.find((p) => /^(VRB|\d{3})\d{2,3}(G\d{2,3})?(KT|MPS)$/.test(p));
  if (windTok) {
    const m = windTok.match(/^(VRB|\d{3})(\d{2,3})(?:G(\d{2,3}))?(KT|MPS)$/);
    if (m) {
      const factor = m[4] === 'KT' ? 1.852 : 3.6;
      const spd = parseInt(m[2], 10);
      if (spd === 0 && (m[1] === '000' || m[1] === 'VRB') && !m[3]) {
        isCalm = true;
        windDeg = 'штиль';
        windKmh = 0;
      } else {
        windDeg = m[1] === 'VRB' ? 'змінний' : `${m[1]}°`;
        windKmh = Math.round(spd * factor);
        gustKmh = m[3] ? Math.round(parseInt(m[3], 10) * factor) : 0;
      }
    }
  }

  const isCavok = parts.includes('CAVOK');
  let visMeters = isCavok ? 10000 : null;
  const visTok = parts.find((p, idx) => idx > 1 && /^\d{4}$/.test(p));
  if (visTok && !isCavok) {
    visMeters = parseInt(visTok, 10);
  }
  const visText =
    visMeters === null
      ? '—'
      : visMeters >= 9999
        ? '10+ км'
        : visMeters >= 1000
          ? `${(visMeters / 1000).toFixed(1)} км`
          : `${visMeters} м`;

  let lowestCeilingFt = Infinity;
  const cloudLabels = [];
  for (const p of parts) {
    const cm = p.match(/^(FEW|SCT|BKN|OVC|VV)(\d{3})/);
    if (cm) {
      const ft = parseInt(cm[2], 10) * 100;
      const meters = Math.round(ft * 0.3048);
      if (['BKN', 'OVC', 'VV'].includes(cm[1]) && ft < lowestCeilingFt) {
        lowestCeilingFt = ft;
      }
      const kindUa = { FEW: 'мало', SCT: 'розс.', BKN: 'значна', OVC: 'суцільна', VV: 'верт.' }[cm[1]];
      cloudLabels.push(`${kindUa} ${meters}м`);
    }
  }
  const cloudsText = isCavok || parts.includes('NSC') || parts.includes('CLR') || parts.includes('SKC')
    ? 'ясно'
    : cloudLabels[0] || 'без нижн. хмар';

  const wxFound = [];
  for (const p of parts) {
    const dec = decodeWxToken(p);
    if (dec) wxFound.push(dec);
  }
  const wxText = wxFound.join(', ');

  let tempC = null;
  let dewC = null;
  const tdTok = parts.find((p) => /^M?\d{2}\/M?\d{2}$/.test(p));
  if (tdTok) {
    const [tStr, dStr] = tdTok.split('/');
    tempC = parseSignedMetarInt(tStr);
    dewC = parseSignedMetarInt(dStr);
  }

  let qnhHpa = null;
  const qTok = parts.find((p) => /^Q\d{4}$/.test(p));
  if (qTok) qnhHpa = parseInt(qTok.slice(1), 10);

  let flightCat = 'VFR';
  const effVis = visMeters ?? 10000;
  if (effVis < 1600 || lowestCeilingFt < 500) {
    flightCat = 'LIFR';
  } else if (effVis < 4800 || lowestCeilingFt < 1000) {
    flightCat = 'IFR';
  } else if (effVis <= 8000 || lowestCeilingFt <= 3000) {
    flightCat = 'MVFR';
  }

  const agePart = ageMinutes !== null ? `${ageMinutes} хв тому` : '';
  const tPart = tempC !== null ? `${tempC >= 0 ? '+' : ''}${tempC}°C (роса ${dewC >= 0 ? '+' : ''}${dewC}°)` : '';
  const wPart = isCalm
    ? 'штиль'
    : gustKmh > 0
      ? `вітер ${windDeg} ${windKmh}/${gustKmh} км/г`
      : `вітер ${windDeg} ${windKmh} км/г`;
  const wxPart = wxText ? `, ${wxText}` : '';
  const qPart = qnhHpa ? `, ${qnhHpa} гПа` : '';
  const summaryUa = `${station}${agePart ? ` ${agePart}` : ''}: ${tPart}, ${wPart}, вид. ${visText}${wxPart}, ${cloudsText}${qPart} (${flightCat})`
    .replace(/:\s*,/g, ': ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    station,
    raw,
    ageMinutes,
    tempC,
    dewC,
    windDeg,
    windKmh,
    gustKmh,
    visText,
    cloudsText,
    qnhHpa,
    flightCat,
    wxText,
    summaryUa,
  };
}

export function formatSunAndDaylight(sunriseIso, sunsetIso) {
  const sr = String(sunriseIso || '').slice(11, 16) || '—';
  const ss = String(sunsetIso || '').slice(11, 16) || '—';
  let durationText = '—';
  if (/^\d{2}:\d{2}$/.test(sr) && /^\d{2}:\d{2}$/.test(ss)) {
    const [h1, m1] = sr.split(':').map(Number);
    const [h2, m2] = ss.split(':').map(Number);
    const diff = Math.max(0, h2 * 60 + m2 - (h1 * 60 + m1));
    durationText = `${Math.floor(diff / 60)}г ${String(diff % 60).padStart(2, '0')}хв`;
  }
  return { sunrise: sr, sunset: ss, durationText };
}

export function describeAqi(eaqi, pm25, pm10, co) {
  const aqi = Math.round(Number(eaqi ?? 0));
  let levelUa = 'ДОБРЕ';
  if (aqi > 100) levelUa = 'НЕБЕЗП.';
  else if (aqi > 80) levelUa = 'ПОГАНЕ';
  else if (aqi > 60) levelUa = 'ШКІДЛИВЕ';
  else if (aqi > 40) levelUa = 'ПОМІРНЕ';
  else if (aqi > 20) levelUa = 'ПРИЙНЯТНЕ';

  const pm25Num = Number(pm25 ?? 0);
  const pm10Num = Number(pm10 ?? 0);
  const coNum = Math.round(Number(co ?? 0));
  const isWarning = aqi > 50 || pm25Num > 15;
  const summaryUa = `AQI ${aqi} ${levelUa} · PM2.5: ${pm25Num.toFixed(1)} · PM10: ${Math.round(pm10Num)} · CO: ${coNum} мкг/м3`;
  return { aqi, levelUa, isWarning, summaryUa };
}

export function getSeason(nowMs = Date.now()) {
  const monthStr = new Intl.DateTimeFormat('en-US', { month: 'numeric', timeZone: TZ }).format(new Date(nowMs));
  const m = Number(monthStr);
  if (m === 12 || m === 1 || m === 2) return 'winter';
  if (m >= 3 && m <= 5) return 'spring';
  if (m >= 6 && m <= 8) return 'summer';
  return 'autumn';
}

export function getHourlyWindowFromNow(hourly, nowMs = Date.now(), hoursAhead = 6) {
  const times = hourly?.time || [];
  if (times.length === 0) {
    return { maxPrecipProb: null, precipSum: null, maxGustKmh: null, minFeelsC: null };
  }
  const nowParts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
    timeZone: TZ,
  }).formatToParts(new Date(nowMs));
  const p = Object.fromEntries(nowParts.map((x) => [x.type, x.value]));
  const hh = p.hour === '24' ? '00' : p.hour;
  const curKey = `${p.year}-${p.month}-${p.day}T${hh}:00`;

  let startIdx = times.findIndex((t) => t >= curKey);
  if (startIdx === -1) startIdx = 0;
  const endIdx = Math.min(times.length, startIdx + hoursAhead);

  const sliceNum = (arr) =>
    Array.isArray(arr) ? arr.slice(startIdx, endIdx).map(Number).filter((n) => !Number.isNaN(n)) : [];

  const probs = sliceNum(hourly.precipitation_probability);
  const sums = sliceNum(hourly.precipitation);
  const gusts = sliceNum(hourly.wind_gusts_10m);
  const feels = sliceNum(hourly.apparent_temperature);

  return {
    maxPrecipProb: probs.length ? Math.max(...probs) : null,
    precipSum: sums.length ? sums.reduce((a, b) => a + b, 0) : null,
    maxGustKmh: gusts.length ? Math.max(...gusts) : null,
    minFeelsC: feels.length ? Math.min(...feels) : null,
  };
}

export function buildActionBanner({
  feelsLikeC = 5,
  next6hMaxPrecipProb = 0,
  next6hPrecipSum = 0,
  next6hMaxGustKmh = 0,
  uvIndex = 0,
  eaqi = 25,
  pm25 = 5,
  nowMs = Date.now(),
}) {
  const hasRain = next6hMaxPrecipProb >= 45 || next6hPrecipSum >= 0.3;
  const hasStrongWind = next6hMaxGustKmh >= 35;

  let bikeVerdict = 'ВЕЛО ОК · СУХО';
  if (hasRain) {
    bikeVerdict = `ОПАДИ ${Math.round(next6hMaxPrecipProb)}%`;
  } else if (hasStrongWind) {
    bikeVerdict = `СИЛЬНИЙ ВІТЕР ${Math.round(next6hMaxGustKmh)} КМ/Г`;
  } else if (next6hMaxGustKmh >= 25) {
    bikeVerdict = `ВЕЛО ОК · ВІТЕР ${Math.round(next6hMaxGustKmh)} КМ/Г`;
  }

  const season = getSeason(nowMs);
  let clothingAdvice = '';
  if (season === 'winter') {
    if (feelsLikeC <= -10) clothingAdvice = 'ТЕРМО + ПУХОВИК + ШАПКА + РУКАВИЦІ';
    else if (feelsLikeC <= -3) clothingAdvice = 'ЗИМОВА КУРТКА + ШАПКА + ШАРФ';
    else if (feelsLikeC <= 4) clothingAdvice = 'ТЕПЛА КУРТКА + ШАПКА/ШАРФ';
    else if (feelsLikeC <= 11) clothingAdvice = 'ТЕПЛА КУРТКА + ШАРФ';
    else clothingAdvice = 'КУРТКА + СВЕТР (М\'ЯКА ЗИМА)';
  } else if (season === 'summer') {
    if (feelsLikeC <= 12) clothingAdvice = 'ЛЕГКА КУРТКА';
    else if (feelsLikeC <= 19) clothingAdvice = 'ХУДІ / КОФТА';
    else if (feelsLikeC <= 27) clothingAdvice = 'ФУТБОЛКА';
    else clothingAdvice = 'ЛЕГКИЙ ОДЯГ + КЕПКА + ВОДА';
  } else {
    if (feelsLikeC <= 0) clothingAdvice = 'ЗИМОВА КУРТКА';
    else if (feelsLikeC <= 7) clothingAdvice = 'ТЕПЛА КУРТКА + ШАРФ';
    else if (feelsLikeC <= 13) clothingAdvice = 'ДЕМІСЕЗОННА КУРТКА / ВІТРІВКА';
    else if (feelsLikeC <= 19) clothingAdvice = 'ХУДІ / ЛЕГКА КУРТКА';
    else if (feelsLikeC <= 25) clothingAdvice = 'ФУТБОЛКА + ЛЕГКИЙ ШАР';
    else clothingAdvice = 'ФУТБОЛКА';
  }

  if (hasRain) clothingAdvice += ' + ДОЩОВИК';
  if (hasStrongWind) clothingAdvice += ' + ВІТРОЗАХИСТ';
  if (season !== 'winter' && uvIndex >= 6) clothingAdvice += ` + SPF (UV ${Math.round(uvIndex)})`;

  const air = describeAqi(eaqi, pm25, 0, 0);
  const airWarning = air.isWarning ? `[!] ПОВІТРЯ AQI ${air.aqi}` : '';

  const parts = [bikeVerdict, clothingAdvice];
  if (airWarning) parts.push(airWarning);
  return {
    season,
    bikeVerdict,
    clothingAdvice,
    airWarning,
    fullBanner: parts.join(' · '),
  };
}

export function buildWeeklyForecast(daily) {
  if (!daily || !Array.isArray(daily.time)) return [];
  return daily.time.slice(0, 7).map((dateIso, i) => {
    const dt = new Date(`${dateIso}T12:00:00Z`);
    const dayName = DAYS_UA[dt.getUTCDay()];
    const dayNum = dateIso.slice(8, 10);
    return {
      dateIso,
      dayLabelUa: i === 0 ? `Сьог ${dayNum}` : `${dayName} ${dayNum}`,
      icon: wmoToIcon(daily.weather_code?.[i] ?? 2),
      tMax: Math.round(Number(daily.temperature_2m_max?.[i] ?? 0)),
      tMin: Math.round(Number(daily.temperature_2m_min?.[i] ?? 0)),
      precipProb: Math.round(Number(daily.precipitation_probability_max?.[i] ?? 0)),
      precipMm: Number(Number(daily.precipitation_sum?.[i] ?? 0).toFixed(1)),
      windGustMax: Math.round(Number(daily.wind_gusts_10m_max?.[i] ?? 0)),
    };
  });
}

export function evaluateFunding(rateDecimal) {
  if (rateDecimal === null || rateDecimal === undefined || Number.isNaN(Number(rateDecimal))) {
    return { pctText: '—', isHot: false };
  }
  const pct = Number(rateDecimal) * 100;
  const sign = pct >= 0 ? '+' : '';
  const isHot = pct >= 0.025 || pct <= -0.015;
  return { pctText: `${sign}${pct.toFixed(3)}%`, isHot };
}

export function describeFearGreed(value) {
  const v = Math.max(0, Math.min(100, Math.round(Number(value ?? 50))));
  let labelUa = 'НЕЙТРАЛЬНО';
  if (v <= 24) labelUa = 'ЕКСТР. СТРАХ';
  else if (v <= 44) labelUa = 'СТРАХ';
  else if (v >= 75) labelUa = 'ЕКСТР. ЖАДІБН.';
  else if (v >= 56) labelUa = 'ЖАДІБНІСТЬ';

  const totalSegments = 20;
  const filledSegments = Math.round((v / 100) * totalSegments);
  return { value: v, labelUa, filledSegments, totalSegments };
}

function getLocalDateParts(ms) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hour12: false,
    timeZone: TZ,
  }).formatToParts(new Date(ms));
  const map = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  const hour = map.hour === '24' ? 0 : Number(map.hour);
  const minute = Number(map.minute);
  return {
    ymd: `${map.year}${map.month}${map.day}`,
    isoDate: `${map.year}-${map.month}-${map.day}`,
    weekday: map.weekday,
    minutesOfDay: hour * 60 + minute,
  };
}

function scheduleKeyForDay(weekday, isoDate, holidayDates = []) {
  if (Array.isArray(holidayDates) && holidayDates.includes(isoDate)) return 'sunday';
  if (weekday === 'Sat') return 'saturday';
  if (weekday === 'Sun') return 'sunday';
  return 'weekday';
}

function hhmmToMinutes(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
}

function formatMinAsHHMM(ms) {
  return new Intl.DateTimeFormat('uk-UA', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: TZ,
  }).format(new Date(ms));
}

export function computeBus241Departures(timetable, liveSnap, nowMs = Date.now()) {
  const loc = getLocalDateParts(nowMs);
  const isStale = Boolean(timetable?.validTo && loc.ymd > String(timetable.validTo));
  const schedules = timetable?.schedules || null;
  const holidayDates = timetable?.holidayDates || [];

  const todayKey = scheduleKeyForDay(loc.weekday, loc.isoDate, holidayDates);
  const todayList = schedules?.[todayKey] || [];
  const lastToday = todayList.length ? todayList[todayList.length - 1] : null;

  const tomorrowLoc = getLocalDateParts(nowMs + 24 * 3600 * 1000);
  const tomorrowKey = scheduleKeyForDay(tomorrowLoc.weekday, tomorrowLoc.isoDate, holidayDates);
  const tomorrowList = schedules?.[tomorrowKey] || [];
  const firstTomorrow = tomorrowList.length ? tomorrowList[0] : null;

  const departures = [];
  for (const t of todayList) {
    const minsLeft = hhmmToMinutes(t) - loc.minutesOfDay;
    if (minsLeft >= 0) {
      departures.push({ timeStr: t, minsLeft, isTomorrow: false, source: 'РОЗКЛ.' });
    }
    if (departures.length >= 5) break;
  }

  let liveUsed = false;
  let liveInfo = null;
  const arrivals = liveSnap?.data?.arrivals || [];
  const baseMs = liveSnap?.savedAt || nowMs;
  if (arrivals.length > 0 && nowMs - baseMs < 15 * 60 * 1000) {
    const firstLive = arrivals[0];
    const etaMs = baseMs + Number(firstLive.sec) * 1000;
    const minsLeft = Math.round((etaMs - nowMs) / 60000);
    if (minsLeft >= -1) {
      liveInfo = {
        timeStr: formatMinAsHHMM(etaMs),
        minsLeft: Math.max(0, minsLeft),
        isTomorrow: false,
        source: firstLive.isTimetable ? 'РОЗКЛ.' : 'GPS',
      };
      liveUsed = true;
    }
  }

  if (liveInfo) {
    if (departures.length > 0 && Math.abs(departures[0].minsLeft - liveInfo.minsLeft) <= 4) {
      departures[0] = liveInfo;
    } else if (departures.length === 0 || liveInfo.minsLeft < departures[0].minsLeft) {
      departures.unshift(liveInfo);
    }
  }

  if (departures.length < 4 && tomorrowList.length > 0) {
    const minutesUntilMidnight = 24 * 60 - loc.minutesOfDay;
    for (const t of tomorrowList) {
      const minsLeft = minutesUntilMidnight + hhmmToMinutes(t);
      departures.push({ timeStr: t, minsLeft, isTomorrow: true, source: 'РОЗКЛ.' });
      if (departures.length >= 5) break;
    }
  }

  return {
    departures: departures.slice(0, 5),
    lastToday,
    firstTomorrow,
    isStale,
    liveUsed,
    sourceLabel: liveInfo ? liveInfo.source : (schedules ? 'РОЗКЛ.' : 'ОФЛАЙН'),
  };
}

function stripHtmlToPlain(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractBalancedDivInner(src, startIdx) {
  const openTagEnd = src.indexOf('>', startIdx);
  if (openTagEnd === -1) return '';
  let depth = 1;
  let i = openTagEnd + 1;
  while (i < src.length && depth > 0) {
    const nextOpen = src.indexOf('<div', i);
    const nextClose = src.indexOf('</div>', i);
    if (nextClose === -1) return src.slice(openTagEnd + 1);
    if (nextOpen !== -1 && nextOpen < nextClose) {
      depth += 1;
      i = nextOpen + 4;
    } else {
      depth -= 1;
      if (depth === 0) return src.slice(openTagEnd + 1, nextClose);
      i = nextClose + 6;
    }
  }
  return src.slice(openTagEnd + 1);
}

export function parseTelegramChannelHtml(htmlString, channelName, limit = 5) {
  const src = String(htmlString || '');
  const cleanChannel = String(channelName || '').replace(/^@/, '').trim();
  const blocks = src.split(/class="tgme_widget_message_wrap[^"]*"/i).slice(1);
  const parsed = [];

  for (const block of blocks) {
    const idMatch = block.match(/data-post="([^"]+)"/i);
    const textPos = block.search(/<div[^>]*class="tgme_widget_message_text[^"]*"/i);
    if (textPos === -1) continue;
    const rawInner = extractBalancedDivInner(block, textPos);
    const timeMatch = block.match(/<time[^>]*datetime="([^"]+)"[^>]*>([^<]*)<\/time>/i);

    const fullText = stripHtmlToPlain(rawInner);
    if (!fullText || fullText.length < 6) continue;

    const timestampIso = timeMatch ? timeMatch[1] : '';
    let timeLabel = timeMatch ? timeMatch[2].trim() : '';
    if (timestampIso) {
      const dt = new Date(timestampIso);
      if (!Number.isNaN(dt.getTime())) {
        try {
          timeLabel = new Intl.DateTimeFormat('uk-UA', {
            hour: '2-digit',
            minute: '2-digit',
            timeZone: TZ,
          }).format(dt);
        } catch {
          timeLabel = timestampIso.slice(11, 16);
        }
      }
    }

    const oneLine = fullText.replace(/\s+/g, ' ');
    const preview = oneLine.length > 105 ? `${oneLine.slice(0, 102)}...` : oneLine;
    parsed.push({
      id: idMatch ? idMatch[1] : `${cleanChannel}/${parsed.length}`,
      channel: cleanChannel,
      timeLabel: timeLabel || '—',
      timestampIso,
      preview,
      fullText,
    });
  }

  return parsed.reverse().slice(0, limit);
}

export function parseIcsEvents(icsText, nowMs = Date.now(), daysAhead = 7) {
  const lines = String(icsText || '').replace(/\r\n[ \t]/g, '').split(/\r?\n/);
  const events = [];
  let cur = null;

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      cur = {};
    } else if (line === 'END:VEVENT' && cur) {
      if (cur.startMs && cur.title) {
        const endMs = cur.endMs || (cur.allDay ? cur.startMs + 86400 * 1000 : cur.startMs);
        const maxMs = nowMs + daysAhead * 86400 * 1000;
        if (endMs >= nowMs && cur.startMs <= maxMs) {
          events.push(cur);
        }
      }
      cur = null;
    } else if (cur) {
      if (line.startsWith('SUMMARY')) {
        const idx = line.indexOf(':');
        if (idx !== -1) cur.title = line.slice(idx + 1).replace(/\\,/g, ',').replace(/\\n/g, ' ').trim();
      } else if (line.startsWith('DTSTART')) {
        const idx = line.indexOf(':');
        const rawVal = idx !== -1 ? line.slice(idx + 1).trim() : '';
        if (/^\d{8}$/.test(rawVal)) {
          const iso = `${rawVal.slice(0, 4)}-${rawVal.slice(4, 6)}-${rawVal.slice(6, 8)}T00:00:00Z`;
          cur.startMs = Date.parse(iso);
          cur.startIso = iso;
          cur.allDay = true;
          cur.timeLabel = 'Весь день';
        } else {
          const m = rawVal.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
          if (m) {
            const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${m[7] || 'Z'}`;
            cur.startMs = Date.parse(iso);
            cur.startIso = iso;
            cur.allDay = false;
            cur.timeLabel = new Intl.DateTimeFormat('uk-UA', {
              hour: '2-digit',
              minute: '2-digit',
              timeZone: TZ,
            }).format(new Date(cur.startMs));
          }
        }
      } else if (line.startsWith('DTEND')) {
        const idx = line.indexOf(':');
        const rawVal = idx !== -1 ? line.slice(idx + 1).trim() : '';
        if (/^\d{8}$/.test(rawVal)) {
          cur.endMs = Date.parse(`${rawVal.slice(0, 4)}-${rawVal.slice(4, 6)}-${rawVal.slice(6, 8)}T00:00:00Z`);
        } else {
          const m = rawVal.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
          if (m) cur.endMs = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${m[7] || 'Z'}`);
        }
      }
    }
  }

  events.sort((a, b) => a.startMs - b.startMs);
  return events.map(({ title, startIso, timeLabel, allDay, startMs, endMs }) => {
    const dayGroup = new Intl.DateTimeFormat('uk-UA', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      timeZone: TZ,
    }).format(new Date(startMs));
    return { title, startIso, timeLabel, dayGroup, allDay, startMs, endMs };
  });
}
