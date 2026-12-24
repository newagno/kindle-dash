import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeMetar,
  formatSunAndDaylight,
  describeAqi,
  buildActionBanner,
  buildWeeklyForecast,
  evaluateFunding,
  describeFearGreed,
  parseTelegramChannelHtml,
  parseIcsEvents,
} from '../js/advisor.js';

test('decodeMetar parses LROP standard, gusts, negative temps, and weather phenomena', () => {
  const now = Date.parse('2026-12-24T18:25:00Z');
  const m1 = decodeMetar('LROP 241800Z 27010G22KT 9999 FEW040 M02/M05 Q1021 NOSIG', now);
  assert.equal(m1.station, 'LROP');
  assert.equal(m1.ageMinutes, 25);
  assert.equal(m1.tempC, -2);
  assert.equal(m1.dewC, -5);
  assert.equal(m1.windDeg, '270°');
  assert.equal(m1.windKmh, 19);
  assert.equal(m1.gustKmh, 41);
  assert.equal(m1.qnhHpa, 1021);
  assert.equal(m1.flightCat, 'VFR');
  assert.match(m1.summaryUa, /LROP/);
  assert.match(m1.summaryUa, /1021 гПа/);

  const m2 = decodeMetar('LRBS 241800Z VRB04KT 0800 FG BKN003 01/01 Q1018', now);
  assert.equal(m2.station, 'LRBS');
  assert.equal(m2.flightCat, 'IFR');
  assert.match(m2.wxText, /туман/i);
});

test('formatSunAndDaylight formats sunrise, sunset, and daylight length', () => {
  const res = formatSunAndDaylight('2026-12-24T07:51', '2026-12-24T16:40');
  assert.equal(res.sunrise, '07:51');
  assert.equal(res.sunset, '16:40');
  assert.equal(res.durationText, '8г 49хв');
});

test('describeAqi flags polluted air when EAQI > 50 or PM2.5 > 15', () => {
  const clean = describeAqi(32, 8.2, 15, 240);
  assert.equal(clean.isWarning, false);
  assert.equal(clean.levelUa, 'ДОБРЕ');

  const dirty = describeAqi(58, 19.4, 34, 410);
  assert.equal(dirty.isWarning, true);
  assert.match(dirty.summaryUa, /PM2\.5: 19\.4/);
});

test('buildActionBanner produces cycling, clothing, and air advice', () => {
  const ok = buildActionBanner({
    feelsLikeC: 2,
    next6hMaxPrecipProb: 15,
    next6hPrecipSum: 0,
    next6hMaxGustKmh: 20,
    uvIndex: 2,
    eaqi: 30,
    pm25: 7,
  });
  assert.match(ok.bikeVerdict, /ВЕЛО ОК/);
  assert.match(ok.clothingAdvice, /ТЕПЛА КУРТКА/);
  assert.equal(ok.airWarning, '');

  const stormy = buildActionBanner({
    feelsLikeC: 9,
    next6hMaxPrecipProb: 75,
    next6hPrecipSum: 2.4,
    next6hMaxGustKmh: 40,
    uvIndex: 1,
    eaqi: 65,
    pm25: 22,
  });
  assert.match(stormy.bikeVerdict, /ОПАДИ/);
  assert.match(stormy.airWarning, /AQI 65/);
});

test('buildWeeklyForecast maps 7-day arrays cleanly', () => {
  const rows = buildWeeklyForecast({
    time: ['2026-12-24', '2026-12-25'],
    weather_code: [2, 61],
    temperature_2m_max: [5.4, 3.8],
    temperature_2m_min: [-1.2, 0.4],
    precipitation_probability_max: [10, 80],
    precipitation_sum: [0, 4.2],
    wind_gusts_10m_max: [24.1, 38.7],
  });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].tMax, 5);
  assert.equal(rows[0].tMin, -1);
  assert.equal(rows[1].precipProb, 80);
  assert.equal(rows[1].windGustMax, 39);
});

test('evaluateFunding and describeFearGreed mark extremes for 1-bit E-Ink', () => {
  assert.equal(evaluateFunding(0.0001).isHot, false);
  assert.equal(evaluateFunding(0.0001).pctText, '+0.010%');
  assert.equal(evaluateFunding(0.0003).isHot, true);
  assert.equal(evaluateFunding(-0.0002).isHot, true);

  const fg = describeFearGreed(73);
  assert.equal(fg.labelUa, 'ЖАДІБНІСТЬ');
  assert.equal(fg.barText.length, 12);
});

test('parseTelegramChannelHtml extracts latest posts without HTML tags', () => {
  const sampleHtml = `
    <div class="tgme_widget_message_wrap">
      <div class="tgme_widget_message" data-post="incrypted/101">
        <div class="tgme_widget_message_text">Біткоїн тестує рівень 99 000$ після відкриття сесії США.<br>Деталі у звіті.</div>
        <time datetime="2026-12-24T18:10:00+00:00">18:10</time>
      </div>
    </div>
    <div class="tgme_widget_message_wrap">
      <div class="tgme_widget_message" data-post="incrypted/102">
        <div class="tgme_widget_message_text">Другий свіжіший пост про Ethereum за &#036;3,500 та оновлення L2 мереж.</div>
        <time datetime="2026-12-24T19:05:00+00:00">19:05</time>
      </div>
    </div>`;
  const posts = parseTelegramChannelHtml(sampleHtml, 'incrypted', 5);
  assert.equal(posts.length, 2);
  assert.equal(posts[0].id, 'incrypted/102');
  assert.match(posts[0].fullText, /Ethereum за \$3,500/);
  assert.match(posts[1].fullText, /99 000\$/);
});

test('parseIcsEvents extracts upcoming events within 7 days', () => {
  const ics = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'DTSTART:20261225T093000Z',
    'SUMMARY:Дзвінок по проєкту',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'DTSTART;VALUE=DATE:20261224',
    'SUMMARY:Різдвяний вечір',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const events = parseIcsEvents(ics, Date.parse('2026-12-24T08:00:00Z'), 7);
  assert.equal(events.length, 2);
  assert.equal(events[0].allDay, true);
  assert.equal(events[0].title, 'Різдвяний вечір');
  assert.equal(events[1].title, 'Дзвінок по проєкту');
});
