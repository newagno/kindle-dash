# Швидкий запуск Kindle E-Ink Термінала (Бухарест · Paperwhite 11)

## 1. Публікація на GitHub Pages (безкоштовно, 1 хвилина)

1. Створіть новий публічний репозиторій на GitHub (наприклад, `kindle-dash`).
2. Запушіть вміст папки `C:\D\Learn\1PROJECTS\EBook\kindle-dashboard`:
   ```powershell
   cd C:\D\Learn\1PROJECTS\EBook\kindle-dashboard
   git init
   git add .
   git commit -m "feat: Kindle Paperwhite 11 E-Ink dashboard"
   git branch -M main
   git remote add origin https://github.com/newagno/kindle-dash.git
   git push -u origin main
   ```
3. У репозиторії на GitHub відкрийте **Settings → Pages → Source: Deploy from a branch → `main` / `/ (root)` → Save**.
4. За ~40 секунд ваш дашборд буде доступний за адресою `https://<ВАШ_ЛОГІН>.github.io/kindle-dash/`.

---

## 2. Підключення календаря `newagno665@gmail.com` + прямого METAR і Telegram (1 хвилина)

Один і той самий легкий скрипт `google-calendar-bridge.gs` у вашому Google Apps Script одночасно вирішує **три задачі** без сторонніх CORS-проксі:
- тягне події та задачі з Google Calendar `newagno665@gmail.com`;
- бере офіційний авіаційний **METAR `LROP`/`LRBS`** напряму з `aviationweather.gov`;
- бере свіжі пости ваших **Telegram-каналів** (`t.me/s/...`) напряму з серверів Google без лімітів публічних проксі.

1. Відкрийте **https://script.google.com** під акаунтом **`newagno665@gmail.com`** → натисніть **New project**.
2. Вставте код із файлу [`google-calendar-bridge.gs`](./google-calendar-bridge.gs).
3. У рядку `const SECRET_TOKEN = '...'` придумайте будь-який свій пароль (наприклад, `ro_kindle_9941`).
4. *(За бажанням, щоб підтягувалися також Google Tasks)*: зліва натисніть **Services (`+`)** → оберіть **Tasks API** → **Add**.
5. Натисніть **Deploy → New deployment** → іконка шестерні **Web app**:
   - *Execute as:* **`Me (newagno665@gmail.com)`**
   - *Who has access:* **`Anyone`**
   - Натисніть **Deploy** та дозвольте доступ своєму скрипту до вашого календаря.
6. Скопіюйте отриманий `Web app URL` і додайте в кінці `?token=ro_kindle_9941`:
   `https://script.google.com/macros/s/AKfycb.../exec?token=ro_kindle_9941`
7. На Kindle відкрийте дашборд → натисніть **`[ ⚙ НАЛАШТ. ]`** → вставте посилання *(або відкрийте один раз `https://<ВАШ_ЛОГІН>.github.io/kindle-dash/#gcal=<URL>` — дашборд сам збереже його в `localStorage` і прибере з адресного рядка!)*.

> **Альтернатива без Apps Script:** можна просто взяти *Secret address in iCal format (`.ics`)* у налаштуваннях Google Calendar і вставити її в те саме поле `[ ⚙ НАЛАШТ. ]` — дашборд автоматично розпізнає формат `.ics`!

---

## 3. Корисні фішки на самому Kindle Paperwhite 11

- **Закладка в 1 тап:** відкрийте `⋮ → Web Browser` → введіть адресу вашого GitHub Pages → `⋮ → Bookmark this page`.
- **Читання офлайн:** щойно сторінка відкрилася хоча б раз по Wi-Fi або хотспоту з S25 Ultra, `Service Worker` і `localStorage` запам'ятовують погоду на тиждень, METAR `LROP/LRBS`, крипту, календар і повні тексти новин Telegram. Ви можете увімкнути **Режим польоту**, а закладка все одно відкриватиметься!
- **Настільний режим (щоб екран не гаснув на робочому столі):** на головному екрані бібліотеки Kindle введіть у рядок пошуку **`~ds`** і натисніть Enter — автоблокування екрана вимкнеться до наступного перезавантаження Kindle.
