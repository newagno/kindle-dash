const DAYS_UA = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

const WX_MAP = {
  RA: 'дощ',
  '-RA': 'слабкий дощ',
  '+RA': 'сильний дощ',
  SN: 'сніг',
  '-SN': 'слабкий сніг',
  '+SN': 'сильний сніг',
  FG: 'туман',
  BR: 'серпанок',
  FZFG: 'крижаний туман',
  DZ: 'мряка',
  TS: 'гроза',
  TSRA: 'гроза з дощем',
  SHRA: 'злива',
  SHSN: 'снігопад',
  HZ: 'імла',
};

export function wmoToIcon(code) {
  const c = Number(code);
  if (c === 0) return '☀';
  if (c === 1 || c === 2) return '⛅';
  if (c === 3) return '☁';
  if (c === 45 || c === 48) return '🌫';
  if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82)) return '🌧';
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return '❄';
  if (c >= 95) return '⛈';
  return '⛅';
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
      summaryUa: 'METAR тимчасово недоступний',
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

  let windDeg = 'тихо';
  let windKmh = 0;
  let gustKmh = 0;
  const windTok = parts.find((p) => /^(VRB|\d{3})\d{2,3}(G\d{2,3})?(KT|MPS)$/.test(p));
  if (windTok) {
    const m = windTok.match(/^(VRB|\d{3})(\d{2,3})(?:G(\d{2,3}))?(KT|MPS)$/);
    if (m) {
      const factor = m[4] === 'KT' ? 1.852 : 3.6;
      windDeg = m[1] === 'VRB' ? 'змінний' : `${m[1]}°`;
      windKmh = Math.round(parseInt(m[2], 10) * factor);
      gustKmh = m[3] ? Math.round(parseInt(m[3], 10) * factor) : 0;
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
      const kindUa = { FEW: 'мало', SCT: 'розсіян.', BKN: 'значна', OVC: 'суцільна', VV: 'верт.' }[cm[1]];
      cloudLabels.push(`${kindUa} ${meters}м`);
    }
  }
  const cloudsText = isCavok || parts.includes('NSC') || parts.includes('CLR') || parts.includes('SKC')
    ? 'ясно'
    : cloudLabels[0] || 'без нижн. хмар';

  const wxFound = [];
  for (const p of parts) {
    if (WX_MAP[p]) wxFound.push(WX_MAP[p]);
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
    flightCat = 'IFR';
  } else if (effVis < 5000 || lowestCeilingFt < 1000) {
    flightCat = 'IFR';
  } else if (effVis <= 8000 || lowestCeilingFt <= 3000) {
    flightCat = 'MVFR';
  }

  const agePart = ageMinutes !== null ? `${ageMinutes} хв тому` : '';
  const tPart = tempC !== null ? `${tempC >= 0 ? '+' : ''}${tempC}°C (роса ${dewC >= 0 ? '+' : ''}${dewC}°)` : '';
  const wPart = gustKmh > 0 ? `вітер ${windDeg} ${windKmh}/${gustKmh} км/г` : `вітер ${windDeg} ${windKmh} км/г`;
  const wxPart = wxText ? `, ${wxText}` : '';
  const qPart = qnhHpa ? `, ${qnhHpa} гПа` : '';
  const summaryUa = `${station} ${agePart}: ${tPart}, ${wPart}, вид. ${visText}${wxPart}, ${cloudsText}${qPart} (${flightCat})`.replace(/\s+/g, ' ').trim();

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
  if (aqi > 80) levelUa = 'ПОГАНЕ';
  else if (aqi > 60) levelUa = 'ШКІДЛИВЕ';
  else if (aqi > 40) levelUa = 'ПОМІРНЕ';
  else if (aqi > 20) levelUa = 'ДОБРЕ';

  const pm25Num = Number(pm25 ?? 0);
  const pm10Num = Number(pm10 ?? 0);
  const coNum = Math.round(Number(co ?? 0));
  const isWarning = aqi > 50 || pm25Num > 15;
  const summaryUa = `AQI ${aqi} ${levelUa} · PM2.5: ${pm25Num.toFixed(1)} · PM10: ${Math.round(pm10Num)} · CO: ${coNum}`;
  return { aqi, levelUa, isWarning, summaryUa };
}

export function buildActionBanner({
  feelsLikeC = 5,
  next6hMaxPrecipProb = 0,
  next6hPrecipSum = 0,
  next6hMaxGustKmh = 0,
  uvIndex = 0,
  eaqi = 25,
  pm25 = 5,
}) {
  let bikeVerdict = '🚲 ВЕЛО ОК · СУХО';
  if (next6hMaxPrecipProb >= 45 || next6hPrecipSum >= 0.3) {
    bikeVerdict = `☔ ОПАДИ (${Math.round(next6hMaxPrecipProb)}%)`;
  } else if (next6hMaxGustKmh >= 35) {
    bikeVerdict = `💨 СИЛЬНИЙ ВІТЕР (ПОРИВИ ${Math.round(next6hMaxGustKmh)} КМ/Г)`;
  } else if (next6hMaxGustKmh >= 25) {
    bikeVerdict = `🚲 ВЕЛО ОК · ВІТЕР ${Math.round(next6hMaxGustKmh)} КМ/Г`;
  }

  let clothingAdvice = 'ФУТБОЛКА';
  if (feelsLikeC < -2) clothingAdvice = 'ТЕРМО + ЗИМОВА КУРТКА';
  else if (feelsLikeC <= 5) clothingAdvice = 'ТЕПЛА КУРТКА + ШАРФ';
  else if (feelsLikeC <= 13) clothingAdvice = 'ВІТРІВКА / ХУДІ';
  else if (feelsLikeC <= 20) clothingAdvice = 'ЛЕГКИЙ ШАР';
  if (uvIndex >= 6) clothingAdvice += ` · UV ${Math.round(uvIndex)}`;

  const air = describeAqi(eaqi, pm25, 0, 0);
  const airWarning = air.isWarning ? `⚠ ПОВІТРЯ (AQI ${air.aqi})` : '';

  const parts = [bikeVerdict, clothingAdvice];
  if (airWarning) parts.push(airWarning);
  return {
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

  const filled = Math.round((v / 100) * 12);
  const barText = '█'.repeat(filled) + '░'.repeat(12 - filled);
  return { value: v, labelUa, barText };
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

export function parseTelegramChannelHtml(htmlString, channelName, limit = 5) {
  const src = String(htmlString || '');
  const cleanChannel = String(channelName || '').replace(/^@/, '').trim();
  const blocks = src.split(/class="tgme_widget_message_wrap[^"]*"/i).slice(1);
  const parsed = [];

  for (const block of blocks) {
    const idMatch = block.match(/data-post="([^"]+)"/i);
    const textMatch = block.match(/class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const timeMatch = block.match(/<time[^>]*datetime="([^"]+)"[^>]*>([^<]*)<\/time>/i);
    if (!textMatch) continue;

    const fullText = stripHtmlToPlain(textMatch[1]);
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
            timeZone: 'Europe/Bucharest',
          }).format(dt);
        } catch {
          timeLabel = timestampIso.slice(11, 16);
        }
      }
    }

    const oneLine = fullText.replace(/\s+/g, ' ');
    const preview = oneLine.length > 105 ? `${oneLine.slice(0, 102)}…` : oneLine;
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
        const startDayStart = nowMs - 12 * 3600 * 1000;
        const maxMs = nowMs + daysAhead * 86400 * 1000;
        if (cur.startMs >= startDayStart && cur.startMs <= maxMs) {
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
              timeZone: 'Europe/Bucharest',
            }).format(new Date(cur.startMs));
          }
        }
      }
    }
  }

  events.sort((a, b) => a.startMs - b.startMs);
  return events.map(({ title, startIso, timeLabel, allDay, startMs }) => {
    const dayGroup = new Intl.DateTimeFormat('uk-UA', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      timeZone: 'Europe/Bucharest',
    }).format(new Date(startMs));
    return { title, startIso, timeLabel, dayGroup, allDay };
  });
}
