import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const GTFS_URL = 'https://gtfs.tpbi.ro/regional/BUCHAREST-REGION.zip';
const ROUTE_ID = '620';
const STOP_ID = '10900';
const OUT_FILE = path.resolve(process.cwd(), 'data', 'bus241.json');

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

async function readCsv(filePath, onRow) {
  const rl = readline.createInterface({
    input: fs.createReadStream(filePath, 'utf8'),
    crlfDelay: Infinity,
  });
  let headers = null;
  for await (const rawLine of rl) {
    const line = rawLine.trim();
    if (!line) continue;
    const cols = parseCsvLine(line);
    if (!headers) {
      headers = cols;
      continue;
    }
    onRow(headers, cols);
  }
}

function normalizeHHMM(timeStr) {
  const m = String(timeStr || '').match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return `${String(Number(m[1])).padStart(2, '0')}:${m[2]}`;
}

async function ensureGtfsDir(existingDir) {
  if (existingDir && fs.existsSync(path.join(existingDir, 'stop_times.txt'))) {
    return existingDir;
  }
  const workDir = path.join(tmpdir(), `tpbi-gtfs-${Date.now()}`);
  const zipPath = path.join(workDir, 'gtfs.zip');
  fs.mkdirSync(workDir, { recursive: true });
  const res = await fetch(GTFS_URL);
  if (!res.ok) throw new Error(`GTFS download failed: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(zipPath, buf);

  const outDir = path.join(workDir, 'extracted');
  fs.mkdirSync(outDir, { recursive: true });
  if (process.platform === 'win32') {
    execFileSync('powershell', [
      '-NoProfile',
      '-Command',
      `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${outDir.replace(/'/g, "''")}' -Force`,
    ], { stdio: 'inherit' });
  } else {
    execFileSync('unzip', ['-q', '-o', zipPath, '-d', outDir], { stdio: 'inherit' });
  }
  return outDir;
}

export async function buildBus241(gtfsDir) {
  const dir = await ensureGtfsDir(gtfsDir);
  const feedInfo = {};
  if (fs.existsSync(path.join(dir, 'feed_info.txt'))) {
    await readCsv(path.join(dir, 'feed_info.txt'), (h, c) => {
      h.forEach((k, i) => { feedInfo[k] = c[i]; });
    });
  }

  let validFrom = '';
  let validTo = '';
  const serviceDays = {};
  await readCsv(path.join(dir, 'calendar.txt'), (h, c) => {
    const row = Object.fromEntries(h.map((k, i) => [k, c[i]]));
    serviceDays[row.service_id] = row;
    if (!validFrom || row.start_date < validFrom) validFrom = row.start_date;
    if (!validTo || row.end_date > validTo) validTo = row.end_date;
  });

  const trips = new Map();
  await readCsv(path.join(dir, 'trips.txt'), (h, c) => {
    const ri = h.indexOf('route_id');
    if (c[ri] !== ROUTE_ID) return;
    const ti = h.indexOf('trip_id');
    const si = h.indexOf('service_id');
    trips.set(c[ti], c[si]);
  });

  const byService = { weekday: new Set(), saturday: new Set(), sunday: new Set() };
  await readCsv(path.join(dir, 'stop_times.txt'), (h, c) => {
    const stopIdx = h.indexOf('stop_id');
    if (c[stopIdx] !== STOP_ID) return;
    const tripId = c[h.indexOf('trip_id')];
    const svcId = trips.get(tripId);
    if (!svcId) return;
    const cal = serviceDays[svcId];
    if (!cal) return;
    const hhmm = normalizeHHMM(c[h.indexOf('departure_time')]);
    if (!hhmm) return;
    if (cal.monday === '1' || cal.tuesday === '1' || cal.wednesday === '1' || cal.thursday === '1' || cal.friday === '1') {
      byService.weekday.add(hhmm);
    }
    if (cal.saturday === '1') byService.saturday.add(hhmm);
    if (cal.sunday === '1') byService.sunday.add(hhmm);
  });

  const sortTimes = (set) => [...set].sort();
  const payload = {
    route: '241',
    routeId: ROUTE_ID,
    stopId: STOP_ID,
    stopName: 'Drumul Binelui',
    directionName: 'Cartier Aparatorii Patriei',
    source: 'TPBI GTFS',
    feedVersion: feedInfo.feed_version || '',
    validFrom,
    validTo,
    generatedAt: new Date().toISOString().slice(0, 10),
    holidayDates: [],
    schedules: {
      weekday: sortTimes(byService.weekday),
      saturday: sortTimes(byService.saturday),
      sunday: sortTimes(byService.sunday),
    },
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  return payload;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('build-bus-timetable.mjs')) {
  const dirArg = process.argv[2] || '';
  buildBus241(dirArg)
    .then((p) => {
      console.log(
        `Saved ${OUT_FILE}: weekday=${p.schedules.weekday.length}, sat=${p.schedules.saturday.length}, sun=${p.schedules.sunday.length}, valid=${p.validFrom}..${p.validTo}`
      );
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
