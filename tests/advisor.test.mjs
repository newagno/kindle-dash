import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeMetar,
  formatSunAndDaylight,
  describeAqi,
  getSeason,
  getHourlyWindowFromNow,
  buildActionBanner,
  buildWeeklyForecast,
  evaluateFunding,
  describeFearGreed,
  computeBus241Departures,
  parseTelegramChannelHtml,
  parseIcsEvents,
} from '../js/advisor.js';

test('decodeMetar parses LROP standard, gusts, negative temps, calm wind, -DZ and LIFR', () => {
  const refMs = Date.parse('2026-12-24T20:51:00Z');
  const metar = 'METAR LROP 242030Z 00000KT 4000 -DZ BR BKN003 OVC025 07/07 Q1016 NOSIG';
  const d = decodeMetar(metar, refMs);
  assert.equal(d.station, 'LROP');
  assert.equal(d.ageMinutes, 21);
  assert.equal(d.windDeg, 'штиль');
  assert.equal(d.windKmh, 0);
  assert.equal(d.visText, '4.0 км');
  assert.equal(d.flightCat, 'LIFR');
  assert.match(d.wxText, /мряка/);
  assert.match(d.wxText, /серпанок/);
  assert.match(d.summaryUa, /штиль/);
  assert.match(d.summaryUa, /LIFR/);

  const cold = decodeMetar('LROP 241200Z 27012G24KT 9999 M02/M06 Q1022', Date.parse('2026-12-24T12:15:00Z'));
  assert.equal(cold.tempC, -2);
  assert.equal(cold.dewC, -6);
  assert.equal(cold.gustKmh, 44);
  assert.equal(cold.flightCat, 'VFR');
});

test('formatSunAndDaylight formats sunrise, sunset, and daylight length', () => {
  const sun = formatSunAndDaylight('2026-12-24T07:50', '2026-12-24T16:40');
  assert.equal(sun.sunrise, '07:50');
  assert.equal(sun.sunset, '16:40');
  assert.equal(sun.durationText, '8г 50хв');
});

test('describeAqi flags polluted air and uses CO units', () => {
  const bad = describeAqi(64, 58.8, 66, 571);
  assert.equal(bad.levelUa, 'ШКІДЛИВЕ');
  assert.equal(bad.isWarning, true);
  assert.match(bad.summaryUa, /571 мкг\/м3/);

  const ok = describeAqi(28, 8.2, 12, 210);
  assert.equal(ok.levelUa, 'ПРИЙНЯТНЕ');
  assert.equal(ok.isWarning, false);
});

test('getSeason and buildActionBanner respect season (no hoodie in winter)', () => {
  const decMs = Date.parse('2026-12-24T12:00:00Z');
  const julMs = Date.parse('2026-07-15T12:00:00Z');
  assert.equal(getSeason(decMs), 'winter');
  assert.equal(getSeason(julMs), 'summer');

  const winterWarm = buildActionBanner({ feelsLikeC: 10, next6hMaxPrecipProb: 10, nowMs: decMs });
  assert.doesNotMatch(winterWarm.clothingAdvice, /ХУДІ|ФУТБОЛКА/i);
  assert.match(winterWarm.clothingAdvice, /КУРТКА/);

  const winterMild = buildActionBanner({ feelsLikeC: 14, next6hMaxPrecipProb: 80, nowMs: decMs });
  assert.doesNotMatch(winterMild.clothingAdvice, /ХУДІ|ФУТБОЛКА/i);
  assert.match(winterMild.clothingAdvice, /ДОЩОВИК/);

  const summerHot = buildActionBanner({ feelsLikeC: 26, next6hMaxPrecipProb: 0, uvIndex: 7, nowMs: julMs });
  assert.match(summerHot.clothingAdvice, /ФУТБОЛКА/);
  assert.match(summerHot.clothingAdvice, /SPF/);
});

test('getHourlyWindowFromNow selects next 6 hours starting from current hour', () => {
  const hourly = {
    time: [
      '2026-12-24T00:00', '2026-12-24T01:00', '2026-12-24T02:00',
      '2026-12-24T22:00', '2026-12-24T23:00', '2026-12-25T00:00',
    ],
    precipitation_probability: [95, 95, 90, 10, 15, 20],
    precipitation: [2, 2, 1, 0, 0, 0],
    wind_gusts_10m: [40, 40, 40, 12, 14, 16],
    apparent_temperature: [10, 10, 10, 3, 2, 1],
  };
  const nowMs = Date.parse('2026-12-24T20:30:00Z'); // 22:30 Europe/Bucharest (UTC+2)
  const win = getHourlyWindowFromNow(hourly, nowMs, 6);
  assert.equal(win.maxPrecipProb, 20);
  assert.equal(win.maxGustKmh, 16);
  assert.equal(win.minFeelsC, 1);
});

test('buildWeeklyForecast returns SVG icon ids (no emojis)', () => {
  const daily = {
    time: ['2026-12-24', '2026-12-25'],
    weather_code: [0, 61],
    temperature_2m_max: [8, 7],
    temperature_2m_min: [6, 5],
    precipitation_probability_max: [10, 90],
    precipitation_sum: [0, 4.2],
    wind_gusts_10m_max: [17, 25],
  };
  const week = buildWeeklyForecast(daily);
  assert.equal(week.length, 2);
  assert.equal(week[0].icon, 'sun');
  assert.equal(week[1].icon, 'rain');
});

test('evaluateFunding and describeFearGreed return structured values without block glyphs', () => {
  assert.equal(evaluateFunding(0.0003).isHot, true);
  assert.equal(evaluateFunding(0.0001).isHot, false);
  const fg = describeFearGreed(13);
  assert.equal(fg.labelUa, 'ЕКСТР. СТРАХ');
  assert.equal(fg.totalSegments, 20);
  assert.equal(fg.filledSegments, 3);
});

test('computeBus241Departures handles weekday, midnight rollover, live GPS override and staleness', () => {
  const tt = {
    validTo: '20270105',
    holidayDates: [],
    schedules: {
      weekday: ['04:31', '05:06', '22:54', '23:11'],
      saturday: ['05:18', '22:56'],
      sunday: ['05:18', '22:56'],
    },
  };
  // Thursday 2026-12-24 23:03 Bucharest (21:03 UTC)
  const thuNight = Date.parse('2026-12-24T21:03:00Z');
  const live = { savedAt: thuNight, data: { arrivals: [{ sec: 420, isTimetable: false }] } };
  const r1 = computeBus241Departures(tt, live, thuNight);
  assert.equal(r1.sourceLabel, 'GPS');
  assert.equal(r1.departures[0].minsLeft, 7);
  assert.equal(r1.departures[1].timeStr, '04:31');
  assert.equal(r1.departures[1].isTomorrow, true);
  assert.equal(r1.isStale, false);

  // After last bus: 23:30 Bucharest (21:30 UTC)
  const afterLast = Date.parse('2026-12-24T21:30:00Z');
  const r2 = computeBus241Departures(tt, null, afterLast);
  assert.equal(r2.departures[0].timeStr, '04:31');
  assert.equal(r2.departures[0].isTomorrow, true);

  // Stale schedule date
  const staleMs = Date.parse('2027-01-10T10:00:00Z');
  const r3 = computeBus241Departures(tt, null, staleMs);
  assert.equal(r3.isStale, true);
});

test('parseTelegramChannelHtml keeps content across nested divs', () => {
  const html = `
    <div class="tgme_widget_message_wrap js-widget_message_wrap">
      <div class="tgme_widget_message" data-post="WatcherGuru/1">
        <div class="tgme_widget_message_text js-message_text" dir="auto">Перший рядок<div class="nested">вкладений блок</div>і кінець посту!</div>
        <time datetime="2026-12-24T20:00:00+00:00">20:00</time>
      </div>
    </div>`;
  const posts = parseTelegramChannelHtml(html, 'WatcherGuru', 5);
  assert.equal(posts.length, 1);
  assert.match(posts[0].fullText, /кінець посту!/);
});

test('parseIcsEvents filters out past events and keeps ongoing/upcoming ones', () => {
  const nowMs = Date.parse('2026-12-24T20:00:00Z');
  const ics = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'SUMMARY:Минула подія',
    'DTSTART:20261224T100000Z',
    'DTEND:20261224T110000Z',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'SUMMARY:Майбутня подія',
    'DTSTART:20261225T100000Z',
    'DTEND:20261225T110000Z',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const res = parseIcsEvents(ics, nowMs, 7);
  assert.equal(res.length, 1);
  assert.equal(res[0].title, 'Майбутня подія');
});
