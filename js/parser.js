'use strict';

/**
 * FlySight track parser
 *
 * Supports:
 *   - FlySight v1 CSV  (header row: time,lat,lon,hMSL,velN,velE,velD,...)
 *   - FlySight v2 CSV  (starts with $FLYS metadata block)
 *
 * Returns a track object ready for rendering.
 */

const TRACK_COLORS = [
  '#58a6ff', // blue
  '#f78166', // coral
  '#56d364', // green
  '#e3b341', // yellow
  '#bc8cff', // purple
  '#ffa657', // orange
  '#ff7b72', // red
  '#79c0ff', // light blue
  '#1abc9c', // teal
  '#e91e63', // pink
];

let _colorIndex = 0;

/**
 * Parse a FlySight CSV file.
 *
 * @param {string} text     Raw file contents
 * @param {string} filename Original filename
 * @returns {object}        Track object
 * @throws {Error}          On unrecognised or empty files
 */
function parseFlySightFile(text, filename) {
  // Strip UTF-8 BOM if present
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);

  const lines = text
    .split('\n')
    .map(l => l.trim().replace(/\r$/, ''))
    .filter(Boolean);

  if (!lines.length) throw new Error(`${filename}: file is empty`);

  const rawPoints = lines[0].startsWith('$FLYS')
    ? _parseV2(lines, filename)
    : _parseV1(lines, filename);

  // Drop points with invalid coordinates
  const points = rawPoints.filter(p =>
    !isNaN(p.lat) && !isNaN(p.lon) && !isNaN(p.alt) &&
    Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180
  );

  if (!points.length) throw new Error(`${filename}: no valid GPS data points found`);

  _computeDerived(points);

  return {
    id:       `${Date.now()}_${Math.random().toString(36).slice(2)}`,
    name:     filename.replace(/\.(csv|flys|txt)$/i, ''),
    filename,
    color:    TRACK_COLORS[_colorIndex++ % TRACK_COLORS.length],
    visible:  true,
    points,
    stats:    _computeStats(points),
  };
}

// ── FlySight v1 parser ───────────────────────────────────────────────────────

function _parseV1(lines, filename) {
  const headers = lines[0].toLowerCase().split(',');

  const col = key => {
    const i = headers.indexOf(key);
    return i >= 0 ? i : null;
  };

  const iTime = col('time');
  const iLat  = col('lat');
  const iLon  = col('lon');
  const iAlt  = col('hmsl');
  const iVelN = col('veln');
  const iVelE = col('vele');
  const iVelD = col('veld');
  const iFix  = col('gpsfix');
  const iSV   = col('numsv');

  if (iTime === null || iLat === null || iLon === null) {
    throw new Error(`${filename}: unrecognised CSV format (expected time,lat,lon,hMSL,...)`);
  }

  // The second row may be a units row like ",(deg),(deg),(m),…"
  // Detect by checking whether the first timestamp-shaped field is absent.
  let dataStart = 1;
  if (lines.length > 1) {
    const probe = lines[1].split(',')[iTime] ?? '';
    if (!/\d{4}-\d{2}-\d{2}/.test(probe)) dataStart = 2;
  }

  const points = [];
  for (let i = dataStart; i < lines.length; i++) {
    const f = lines[i].split(',');
    const time = new Date(f[iTime]).getTime();
    if (isNaN(time)) continue;

    points.push({
      time,
      lat:    parseFloat(f[iLat]),
      lon:    parseFloat(f[iLon]),
      alt:    parseFloat(f[iAlt]  ?? 'NaN'),
      velN:   parseFloat(f[iVelN] ?? '0'),
      velE:   parseFloat(f[iVelE] ?? '0'),
      velD:   parseFloat(f[iVelD] ?? '0'),
      gpsFix: parseInt(f[iFix]    ?? '0', 10),
      numSV:  parseInt(f[iSV]     ?? '0', 10),
    });
  }

  return points;
}

// ── FlySight v2 parser ───────────────────────────────────────────────────────

function _parseV2(lines, filename) {
  let gnssColMap = null;
  let inData     = false;
  const points   = [];

  for (const line of lines) {
    if (line.startsWith('$COL,GNSS,')) {
      // e.g. $COL,GNSS,$time,$lat,$lon,$hMSL,$velN,$velE,$velD,$hAcc,$vAcc,$sAcc,$gpsFix,$numSV
      const cols = line.split(',').slice(2);
      gnssColMap = {};
      cols.forEach((c, i) => { gnssColMap[c.trim()] = i; });

    } else if (line === '$DATA') {
      inData = true;

    } else if (inData && line.startsWith('GNSS,')) {
      const f = line.split(',').slice(1); // drop leading "GNSS"
      if (!gnssColMap) continue;

      const g = gnssColMap;
      const timeStr = f[g['$time']];
      const time    = new Date(timeStr).getTime();
      if (isNaN(time)) continue;

      points.push({
        time,
        lat:    parseFloat(f[g['$lat']]),
        lon:    parseFloat(f[g['$lon']]),
        alt:    parseFloat(f[g['$hMSL']]),
        velN:   parseFloat(f[g['$velN']] ?? '0'),
        velE:   parseFloat(f[g['$velE']] ?? '0'),
        velD:   parseFloat(f[g['$velD']] ?? '0'),
        gpsFix: parseInt(f[g['$gpsFix']] ?? '0', 10),
        numSV:  parseInt(f[g['$numSV']]  ?? '0', 10),
      });
    }
  }

  if (!gnssColMap) {
    throw new Error(`${filename}: no GNSS column definition found in FlySight v2 file`);
  }

  return points;
}

// ── Derived values ───────────────────────────────────────────────────────────

function _computeDerived(points) {
  const t0 = points[0].time;

  for (const p of points) {
    p.elapsed    = (p.time - t0) / 1000;                                        // seconds since start
    p.hSpeed     = Math.sqrt(p.velN * p.velN + p.velE * p.velE);               // m/s horizontal
    p.totalSpeed = Math.sqrt(p.velN * p.velN + p.velE * p.velE + p.velD * p.velD); // m/s 3D
    // Glide ratio = horizontal / vertical (only meaningful when descending faster than 1 m/s)
    p.glide = p.velD > 1.0 ? p.hSpeed / p.velD : null;
  }
}

// ── Statistics ───────────────────────────────────────────────────────────────

function _computeStats(points) {
  let maxAlt = -Infinity, minAlt = Infinity;
  let maxHSpeed = 0, maxVSpeed = 0, maxTotalSpeed = 0;
  let glideSum = 0, glideCount = 0;
  let distance = 0;

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.alt > maxAlt)        maxAlt        = p.alt;
    if (p.alt < minAlt)        minAlt        = p.alt;
    if (p.hSpeed > maxHSpeed)  maxHSpeed     = p.hSpeed;
    if (p.velD > maxVSpeed)    maxVSpeed     = p.velD;
    if (p.totalSpeed > maxTotalSpeed) maxTotalSpeed = p.totalSpeed;
    if (p.glide !== null) { glideSum += p.glide; glideCount++; }
    if (i > 0) distance += _haversine(points[i - 1], p);
  }

  const last = points[points.length - 1];

  return {
    duration:      (last.time - points[0].time) / 1000,
    maxAlt,
    minAlt,
    altDrop:       maxAlt - minAlt,
    maxHSpeed,
    maxVSpeed,
    maxTotalSpeed,
    avgGlide:      glideCount > 0 ? glideSum / glideCount : null,
    distance,
    pointCount:    points.length,
  };
}

// ── Haversine distance (metres) ──────────────────────────────────────────────

function _haversine(a, b) {
  const R    = 6_371_000;
  const toR  = d => d * Math.PI / 180;
  const φ1   = toR(a.lat), φ2 = toR(b.lat);
  const Δφ   = toR(b.lat - a.lat);
  const Δλ   = toR(b.lon - a.lon);
  const sinΔφ = Math.sin(Δφ / 2);
  const sinΔλ = Math.sin(Δλ / 2);
  const q     = sinΔφ * sinΔφ + Math.cos(φ1) * Math.cos(φ2) * sinΔλ * sinΔλ;
  return R * 2 * Math.atan2(Math.sqrt(q), Math.sqrt(1 - q));
}
