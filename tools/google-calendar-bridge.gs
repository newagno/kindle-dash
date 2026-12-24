/**
 * Приватний міст Google Calendar + Google Tasks -> Kindle Paperwhite 11 E-Ink Dashboard
 * Акаунт: newagno665@gmail.com
 *
 * Як увімкнути за 1 хвилину:
 * 1. Відкрийте https://script.google.com під акаунтом newagno665@gmail.com -> "New project".
 * 2. Вставте цей код і замініть SECRET_TOKEN нижче на свій довільний пароль (напр. "kindle_ro_2027_x9").
 * 3. (Опційно для Google Tasks) Зліва натисніть "Services (+)" -> оберіть "Tasks API" -> Add.
 * 4. Натисніть "Deploy" -> "New deployment" -> Type: "Web app":
 *    - Execute as: "Me (newagno665@gmail.com)"
 *    - Who has access: "Anyone"
 * 5. Скопіюйте Web App URL і додайте в кінці ?token=ВАШ_SECRET_TOKEN 
* https://script.google.com/macros/s/AKfycbzUme2Q7ootudZAOl3hwSmavE_dbJAoUBo5bsFON0iVvlVyDFIuOHiZl6-OTYslSB9P/exec?token=2128506
 *    Вставте це посилання у кнопку [⚙ НАЛАШТ.] на Kindle.
 * Ідентифікатор введення в дію AKfycbzUme2Q7ootudZAOl3hwSmavE_dbJAoUBo5bsFON0iVvlVyDFIuOHiZl6-OTYslSB9P
 */

const SECRET_TOKEN = 'CHANGE_ME_SECRET_TOKEN';
const TIMEZONE = 'Europe/Bucharest';

function doGet(e) {
  const token = (e && e.parameter && e.parameter.token) || '';
  if (!SECRET_TOKEN || SECRET_TOKEN === 'CHANGE_ME_SECRET_TOKEN' || token !== SECRET_TOKEN) {
    return jsonOut({ error: 'Unauthorized', items: [] });
  }

  const mode = (e && e.parameter && e.parameter.mode) || 'calendar';
  if (mode === 'metar') {
    const metarJson = UrlFetchApp.fetch('https://aviationweather.gov/api/data/metar?ids=LROP,LRBS&format=json').getContentText();
    return ContentService.createTextOutput(metarJson).setMimeType(ContentService.MimeType.JSON);
  }
  if (mode === 'tg') {
    const ch = String((e && e.parameter && e.parameter.ch) || '').replace(/[^a-zA-Z0-9_]/g, '');
    if (!ch) return ContentService.createTextOutput('').setMimeType(ContentService.MimeType.TEXT);
    const tgHtml = UrlFetchApp.fetch('https://t.me/s/' + ch).getContentText();
    return ContentService.createTextOutput(tgHtml).setMimeType(ContentService.MimeType.TEXT);
  }
  if (mode === 'bus') {
    const stop = String((e && e.parameter && e.parameter.stop) || '10900').replace(/[^0-9]/g, '') || '10900';
    const busJson = UrlFetchApp.fetch('https://maps.mo-bi.ro/api/nextArrivals/' + stop).getContentText();
    return ContentService.createTextOutput(busJson).setMimeType(ContentService.MimeType.JSON);
  }

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
  const endWindow = new Date(startOfToday.getTime() + 7 * 24 * 3600 * 1000);
  const items = [];

  const calendars = CalendarApp.getAllCalendars();
  for (var c = 0; c < calendars.length; c++) {
    var cal = calendars[c];
    if (cal.isHidden()) continue;
    var events = cal.getEvents(startOfToday, endWindow);
    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      var st = ev.getStartTime();
      var allDay = ev.isAllDayEvent();
      items.push({
        title: ev.getTitle() || '(Без назви)',
        startMs: st.getTime(),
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
            title: '☐ ' + task.title,
            startMs: due.getTime(),
            startIso: due.toISOString(),
            allDay: true,
            timeLabel: 'Задача',
            dayGroup: formatDayUa(due),
          });
        }
      }
    }
  } catch (err) {
    // Tasks service is optional; Calendar events still return cleanly
  }

  items.sort(function (a, b) { return a.startMs - b.startMs; });
  return jsonOut({ updatedAt: now.toISOString(), items: items.slice(0, 20) });
}

function formatDayUa(dateObj) {
  var days = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  var months = ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'];
  var localStr = Utilities.formatDate(dateObj, TIMEZONE, 'yyyy-MM-dd');
  var parts = localStr.split('-');
  var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  return days[d.getDay()] + ', ' + parts[2] + ' ' + months[d.getMonth()];
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
