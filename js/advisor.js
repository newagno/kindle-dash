const DAYS_UA = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const MONTHS_UA = ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'];

function pad2(n) {
  return n < 10 ? `0${n}` : String(n);
}

function lastSundayOfMonthUtcDay(year, monthIndexZeroBased) {
  const lastDay = new Date(Date.UTC(year, monthIndexZeroBased + 1, 0));
  return lastDay.getUTCDate() - lastDay.getUTCDay();
}

export function isBucharestDst(utcMs) {
  const d = new Date(utcMs);
  const year = d.getUTCFullYear();
  const marchSun = lastSundayOfMonthUtcDay(year, 2);
  const octSun = lastSundayOfMonthUtcDay(year, 9);
  const startDst = Date.UTC(year, 2, marchSun, 1, 0, 0);
  const endDst = Date.UTC(year, 9, octSun, 1, 0, 0);
  return utcMs >= startDst && utcMs < endDst;
}

export function getBucharestParts(ms = Date.now()) {
  const offsetHours = isBucharestDst(ms) ? 3 : 2;
  const shifted = new Date(ms + offsetHours * 3600 * 1000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const dow = shifted.getUTCDay();
  return {
    year,
    month,
    day,
    hour,
    minute,
    dow,
    ymd: `${year}${pad2(month)}${pad2(day)}`,
    isoDate: `${year}-${pad2(month)}-${pad2(day)}`,
    hhmm: `${pad2(hour)}:${pad2(minute)}`,
    minutesOfDay: hour * 60 + minute,
    dayNameUa: DAYS_UA[dow],
    monthNameUa: MONTHS_UA[month - 1],
  };
}

export function formatHmBucharest(ms) {
  return getBucharestParts(ms).hhmm;
}

export function formatDayGroupUa(ms) {
  const p = getBucharestParts(ms);
  return `${p.dayNameUa}, ${pad2(p.day)} ${p.monthNameUa}`;
}

export function formatHeaderDateUa(ms) {
  const p = getBucharestParts(ms);
  return `${p.dayNameUa.toLowerCase()}, ${p.day} ${p.monthNameUa}.`;
}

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
  if (s.indexOf('VC') === 0) {
    prefix = 'поблизу ';
    s = s.slice(2);
  } else if (s.charAt(0) === '-') {
    prefix = 'слабк. ';
    s = s.slice(1);
  } else if (s.charAt(0) === '+') {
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
  if (deg === null || deg === undefined || isNaN(Number(deg))) return '';
  const dirs = ['Пн', 'ПнСх', 'Сх', 'ПдСх', 'Пд', 'ПдЗх', 'Зх', 'ПнЗх'];
  const idx = Math.round((((Number(deg) % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

function parseSignedMetarInt(token) {
  if (!token) return null;
  const neg = token.charAt(0) === 'M';
  const val = parseInt(neg ? token.slice(1) : token, 10);
  if (isNaN(val)) return null;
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
  let timeTok = null;
  for (let i = 0; i < parts.length; i += 1) {
    if (/^\d{6}Z$/.test(parts[i])) { timeTok = parts[i]; break; }
  }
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
  let windTok = null;
  for (let i = 0; i < parts.length; i += 1) {
    if (/^(VRB|\d{3})\d{2,3}(G\d{2,3})?(KT|MPS)$/.test(parts[i])) { windTok = parts[i]; break; }
  }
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

  const isCavok = parts.indexOf('CAVOK') !== -1;
  let visMeters = isCavok ? 10000 : null;
  if (!isCavok) {
    for (let i = 2; i < parts.length; i += 1) {
      if (/^\d{4}$/.test(parts[i])) { visMeters = parseInt(parts[i], 10); break; }
    }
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
  const kindMap = { FEW: 'мало', SCT: 'розс.', BKN: 'значна', OVC: 'суцільна', VV: 'верт.' };
  for (let i = 0; i < parts.length; i += 1) {
    const cm = parts[i].match(/^(FEW|SCT|BKN|OVC|VV)(\d{3})/);
    if (cm) {
      const ft = parseInt(cm[2], 10) * 100;
      const meters = Math.round(ft * 0.3048);
      if ((cm[1] === 'BKN' || cm[1] === 'OVC' || cm[1] === 'VV') && ft < lowestCeilingFt) {
        lowestCeilingFt = ft;
      }
      cloudLabels.push(`${kindMap[cm[1]]} ${meters}м`);
    }
  }
  const cloudsText = isCavok || parts.indexOf('NSC') !== -1 || parts.indexOf('CLR') !== -1 || parts.indexOf('SKC') !== -1
    ? 'ясно'
    : cloudLabels[0] || 'без нижн. хмар';

  const wxFound = [];
  for (let i = 0; i < parts.length; i += 1) {
    const dec = decodeWxToken(parts[i]);
    if (dec) wxFound.push(dec);
  }
  const wxText = wxFound.join(', ');

  let tempC = null;
  let dewC = null;
  for (let i = 0; i < parts.length; i += 1) {
    if (/^M?\d{2}\/M?\d{2}$/.test(parts[i])) {
      const pair = parts[i].split('/');
      tempC = parseSignedMetarInt(pair[0]);
      dewC = parseSignedMetarInt(pair[1]);
      break;
    }
  }

  let qnhHpa = null;
  for (let i = 0; i < parts.length; i += 1) {
    if (/^Q\d{4}$/.test(parts[i])) { qnhHpa = parseInt(parts[i].slice(1), 10); break; }
  }

  let flightCat = 'VFR';
  const effVis = visMeters === null ? 10000 : visMeters;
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
    const a = sr.split(':');
    const b = ss.split(':');
    const diff = Math.max(0, Number(b[0]) * 60 + Number(b[1]) - (Number(a[0]) * 60 + Number(a[1])));
    durationText = `${Math.floor(diff / 60)}г ${pad2(diff % 60)}хв`;
  }
  return { sunrise: sr, sunset: ss, durationText };
}

export function describeAqi(eaqi, pm25, pm10, co) {
  const aqi = Math.round(Number(eaqi === undefined || eaqi === null ? 0 : eaqi));
  let levelUa = 'ДОБРЕ';
  if (aqi > 100) levelUa = 'НЕБЕЗП.';
  else if (aqi > 80) levelUa = 'ПОГАНЕ';
  else if (aqi > 60) levelUa = 'ШКІДЛИВЕ';
  else if (aqi > 40) levelUa = 'ПОМІРНЕ';
  else if (aqi > 20) levelUa = 'ПРИЙНЯТНЕ';

  const pm25Num = Number(pm25 === undefined || pm25 === null ? 0 : pm25);
  const pm10Num = Number(pm10 === undefined || pm10 === null ? 0 : pm10);
  const coNum = Math.round(Number(co === undefined || co === null ? 0 : co));
  const isWarning = aqi > 50 || pm25Num > 15;
  const summaryUa = `AQI ${aqi} ${levelUa} · PM2.5: ${pm25Num.toFixed(1)} · PM10: ${Math.round(pm10Num)} · CO: ${coNum} мкг/м3`;
  return { aqi, levelUa, isWarning, summaryUa };
}

export function getSeason(nowMs = Date.now()) {
  const m = getBucharestParts(nowMs).month;
  if (m === 12 || m === 1 || m === 2) return 'winter';
  if (m >= 3 && m <= 5) return 'spring';
  if (m >= 6 && m <= 8) return 'summer';
  return 'autumn';
}

export function getHourlyWindowFromNow(hourly, nowMs = Date.now(), hoursAhead = 6) {
  const times = (hourly && hourly.time) || [];
  if (times.length === 0) {
    return { maxPrecipProb: null, precipSum: null, maxGustKmh: null, minFeelsC: null };
  }
  const p = getBucharestParts(nowMs);
  const curKey = `${p.isoDate}T${pad2(p.hour)}:00`;

  let startIdx = -1;
  for (let i = 0; i < times.length; i += 1) {
    if (times[i] >= curKey) { startIdx = i; break; }
  }
  if (startIdx === -1) startIdx = 0;
  const endIdx = Math.min(times.length, startIdx + hoursAhead);

  function sliceNum(arr) {
    const res = [];
    if (!Array.isArray(arr)) return res;
    for (let i = startIdx; i < endIdx; i += 1) {
      const n = Number(arr[i]);
      if (!isNaN(n)) res.push(n);
    }
    return res;
  }

  const probs = sliceNum(hourly.precipitation_probability);
  const sums = sliceNum(hourly.precipitation);
  const gusts = sliceNum(hourly.wind_gusts_10m);
  const feels = sliceNum(hourly.apparent_temperature);

  let precipSum = null;
  if (sums.length) {
    precipSum = 0;
    for (let i = 0; i < sums.length; i += 1) precipSum += sums[i];
  }

  return {
    maxPrecipProb: probs.length ? Math.max.apply(null, probs) : null,
    precipSum,
    maxGustKmh: gusts.length ? Math.max.apply(null, gusts) : null,
    minFeelsC: feels.length ? Math.min.apply(null, feels) : null,
  };
}

export function buildActionBanner(opts) {
  const o = opts || {};
  const feelsLikeC = o.feelsLikeC !== undefined ? o.feelsLikeC : 5;
  const next6hMaxPrecipProb = o.next6hMaxPrecipProb || 0;
  const next6hPrecipSum = o.next6hPrecipSum || 0;
  const next6hMaxGustKmh = o.next6hMaxGustKmh || 0;
  const uvIndex = o.uvIndex || 0;
  const eaqi = o.eaqi !== undefined ? o.eaqi : 25;
  const pm25 = o.pm25 !== undefined ? o.pm25 : 5;
  const nowMs = o.nowMs !== undefined ? o.nowMs : Date.now();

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
  const out = [];
  const len = Math.min(7, daily.time.length);
  for (let i = 0; i < len; i += 1) {
    const dateIso = daily.time[i];
    const parts = dateIso.split('-');
    const dt = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0));
    const dayName = DAYS_UA[dt.getUTCDay()];
    const dayNum = dateIso.slice(8, 10);
    out.push({
      dateIso,
      dayLabelUa: i === 0 ? `Сьог ${dayNum}` : `${dayName} ${dayNum}`,
      icon: wmoToIcon(daily.weather_code ? daily.weather_code[i] : 2),
      tMax: Math.round(Number(daily.temperature_2m_max ? daily.temperature_2m_max[i] : 0)),
      tMin: Math.round(Number(daily.temperature_2m_min ? daily.temperature_2m_min[i] : 0)),
      precipProb: Math.round(Number(daily.precipitation_probability_max ? daily.precipitation_probability_max[i] : 0)),
      precipMm: Number(Number(daily.precipitation_sum ? daily.precipitation_sum[i] : 0).toFixed(1)),
      windGustMax: Math.round(Number(daily.wind_gusts_10m_max ? daily.wind_gusts_10m_max[i] : 0)),
    });
  }
  return out;
}

export function evaluateFunding(rateDecimal) {
  if (rateDecimal === null || rateDecimal === undefined || isNaN(Number(rateDecimal))) {
    return { pctText: '—', isHot: false };
  }
  const pct = Number(rateDecimal) * 100;
  const sign = pct >= 0 ? '+' : '';
  const isHot = pct >= 0.025 || pct <= -0.015;
  return { pctText: `${sign}${pct.toFixed(3)}%`, isHot };
}

export function describeFearGreed(value) {
  const raw = value === undefined || value === null ? 50 : value;
  const v = Math.max(0, Math.min(100, Math.round(Number(raw))));
  let labelUa = 'НЕЙТРАЛЬНО';
  if (v <= 24) labelUa = 'ЕКСТР. СТРАХ';
  else if (v <= 44) labelUa = 'СТРАХ';
  else if (v >= 75) labelUa = 'ЕКСТР. ЖАДІБН.';
  else if (v >= 56) labelUa = 'ЖАДІБНІСТЬ';

  const totalSegments = 20;
  const filledSegments = Math.round((v / 100) * totalSegments);
  return { value: v, labelUa, filledSegments, totalSegments };
}

function scheduleKeyForDay(dow, isoDate, holidayDates) {
  if (Array.isArray(holidayDates) && holidayDates.indexOf(isoDate) !== -1) return 'sunday';
  if (dow === 6) return 'saturday';
  if (dow === 0) return 'sunday';
  return 'weekday';
}

function hhmmToMinutes(hhmm) {
  const p = String(hhmm).split(':');
  return Number(p[0]) * 60 + Number(p[1]);
}

export function computeBus241Departures(timetable, liveSnap, nowMs = Date.now()) {
  const loc = getBucharestParts(nowMs);
  const isStale = Boolean(timetable && timetable.validTo && loc.ymd > String(timetable.validTo));
  const schedules = (timetable && timetable.schedules) || null;
  const holidayDates = (timetable && timetable.holidayDates) || [];

  const todayKey = scheduleKeyForDay(loc.dow, loc.isoDate, holidayDates);
  const todayList = (schedules && schedules[todayKey]) || [];
  const lastToday = todayList.length ? todayList[todayList.length - 1] : null;

  const tomorrowLoc = getBucharestParts(nowMs + 24 * 3600 * 1000);
  const tomorrowKey = scheduleKeyForDay(tomorrowLoc.dow, tomorrowLoc.isoDate, holidayDates);
  const tomorrowList = (schedules && schedules[tomorrowKey]) || [];
  const firstTomorrow = tomorrowList.length ? tomorrowList[0] : null;

  const departures = [];
  for (let i = 0; i < todayList.length; i += 1) {
    const t = todayList[i];
    const minsLeft = hhmmToMinutes(t) - loc.minutesOfDay;
    if (minsLeft >= 0) {
      departures.push({ timeStr: t, minsLeft, isTomorrow: false, source: 'РОЗКЛ.' });
    }
    if (departures.length >= 5) break;
  }

  let liveUsed = false;
  let liveInfo = null;
  const arrivals = (liveSnap && liveSnap.data && liveSnap.data.arrivals) || [];
  const baseMs = (liveSnap && liveSnap.savedAt) || nowMs;
  if (arrivals.length > 0 && nowMs - baseMs < 15 * 60 * 1000) {
    const firstLive = arrivals[0];
    const etaMs = baseMs + Number(firstLive.sec) * 1000;
    const minsLeft = Math.round((etaMs - nowMs) / 60000);
    if (minsLeft >= -1) {
      liveInfo = {
        timeStr: formatHmBucharest(etaMs),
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
    for (let i = 0; i < tomorrowList.length; i += 1) {
      const t = tomorrowList[i];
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

function safeFromCodePoint(cp) {
  if (typeof String.fromCodePoint === 'function') {
    try { return String.fromCodePoint(cp); } catch { /* fallback */ }
  }
  return cp <= 0xffff ? String.fromCharCode(cp) : '';
}

function stripHtmlToPlain(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => safeFromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => safeFromCodePoint(parseInt(hex, 16)))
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

  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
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
      const ts = Date.parse(timestampIso);
      if (!isNaN(ts)) {
        timeLabel = formatHmBucharest(ts);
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

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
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
      if (line.indexOf('SUMMARY') === 0) {
        const idx = line.indexOf(':');
        if (idx !== -1) cur.title = line.slice(idx + 1).replace(/\\,/g, ',').replace(/\\n/g, ' ').trim();
      } else if (line.indexOf('DTSTART') === 0) {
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
            cur.timeLabel = formatHmBucharest(cur.startMs);
          }
        }
      } else if (line.indexOf('DTEND') === 0) {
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
  return events.map((ev) => ({
    title: ev.title,
    startIso: ev.startIso,
    timeLabel: ev.timeLabel,
    dayGroup: formatDayGroupUa(ev.startMs),
    allDay: ev.allDay,
    startMs: ev.startMs,
    endMs: ev.endMs,
  }));
}
