# Швидкий запуск Kindle E-Ink Термінала (Бухарест · Paperwhite 11)

## 1. Публікація на GitHub Pages

1. Push у ваш репозиторій (`main` → **Settings → Pages → Deploy from a branch → `main` / `/ (root)`**).
2. Дашборд доступний за адресою `https://<ВАШ_ЛОГІН>.github.io/<REPO>/`.
3. **Ніколи не додавайте токен чи URL Apps Script у файли репозиторію** — GitHub Pages (безкоштовний план) потребує публічного репо.

---

## 2. Оновлення Google Apps Script (`mode=all` + безпечний токен)

Один скрипт `tools/google-calendar-bridge.gs` віддає **одним запитом** (`?mode=all`):
- події Google Calendar (без святкових та минулих) і задачі Google Tasks;
- реальний **METAR LROP** (без вигаданої моделі);
- живий статус **автобуса 241** (`stop=10900` Drumul Binelui);
- **7 крипто-активів + Топ-10 волатильності** з Binance Futures;
- свіжі пости ваших **4 Telegram-каналів**.

Кроки:
1. Відкрийте **https://script.google.com** → ваш проєкт.
2. Замініть код вмістом [`google-calendar-bridge.gs`](./google-calendar-bridge.gs).
3. Змініть `SECRET_TOKEN` на **новий довгий випадковий рядок (32+ символи)**.
4. У **Project Settings** виставте *Time zone:* `Europe/Bucharest`.
5. **Deploy → Manage deployments → Edit → Version: New version → Deploy**.
6. *(Опційно)* У **Triggers** додайте time-driven тригер кожні **5–10 хв** на `warmCache`, щоб Kindle отримував дані миттєво.

---

## 3. Підключення на Kindle без ручного вводу довгого URL

1. Створіть коротке посилання (наприклад через власний alias/bit.ly), яке веде на:
   `https://<ВАШ_ЛОГІН>.github.io/<REPO>/#gcal=https://script.google.com/macros/s/<DEPLOY_ID>/exec?token=<НОВИЙ_ТОКЕН>`
2. Відкрийте це коротке посилання один раз у браузері Kindle — дашборд збереже URL у `localStorage` і сам прибере `#gcal=...` з адресного рядка.
3. Перевірте відображення іконок на сторінці `glyph-test.html` (кнопка **ТЕСТ СИМВОЛІВ** у налаштуваннях).

---

## 4. Автобус 241 (GTFS-розклад)

Статичний розклад лежить у `data/bus241.json` (зупинка `10900`, маршрут `620`) і оновлюється автоматично раз на тиждень через GitHub Actions (або вручну командою `npm run build:bus`).
