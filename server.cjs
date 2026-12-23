#!/usr/bin/env node
/**
 * Agua y Territorios — Servidor Autónomo (:7782)
 * Derivado limpio de la arquitectura 5E (cero dependencias externas).
 * - Sirve el MVP de ciencia ciudadana (5 Slots + Leaflet)
 * - Proxy ligero a Element84 Earth Search STAC (Sentinel-2 L2A)
 * - Almacén local JSON para reportes ciudadanos georreferenciados
 */

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = Number(process.env.PORT || 7782);
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const REPORTS_SEED_FILE = path.join(DATA_DIR, 'citizen_reports_seed.json');
const REPORTS_FILE = path.join(DATA_DIR, 'citizen_reports.json');
const COMMENTS_SEED_FILE = path.join(DATA_DIR, 'comments_seed.json');
const COMMENTS_FILE = path.join(DATA_DIR, 'comments.json');
const TELEMETRY_FILE = path.join(DATA_DIR, 'iot_telemetry.json');
const TELEMETRY_TOKEN = process.env.AGUA_TELEMETRY_TOKEN || '';

const STAC_API = 'https://earth-search.aws.element84.com/v1/search';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-cache',
  });
  res.end(body);
}

const CHILE_BOUNDS = { minLat: -56.0, maxLat: -17.0, minLon: -76.0, maxLon: -66.0 };
const ALLOWED_COLORS = new Set([
  'claro_transparente',
  'gris_glaciar',
  'turbio_ocre',
  'lechoso_metalico',
  'verde_algal',
]);
const MAX_REPORTS = 2000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 10;
const rateHits = new Map();

function isRateLimited(ip) {
  const now = Date.now();
  const hits = (rateHits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (hits.length >= RATE_MAX) {
    rateHits.set(ip, hits);
    return true;
  }
  hits.push(now);
  rateHits.set(ip, hits);
  return false;
}

// Devuelve null si vacío, número si válido, undefined si fuera de rango/no numérico
function optionalNumber(value, min, max) {
  if (value === '' || value == null) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) return undefined;
  return n;
}

function stripMarkup(value) {
  return String(value || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[<>]/g, '')
    .trim();
}

function writeJsonAtomic(filePath, payload) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

function readJsonSafe(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function readBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload demasiado grande'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleApi(req, res, parsedUrl) {
  const pathname = parsedUrl.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    return res.end();
  }

  if (pathname === '/api/health' && req.method === 'GET') {
    return sendJson(res, 200, {
      status: 'ok',
      service: 'agua-y-territorios',
      port: PORT,
      epistemology: 'open-citizen-science',
      timestamp: new Date().toISOString(),
    });
  }

  if (pathname === '/api/config' && req.method === 'GET') {
    return sendJson(res, 200, {
      titiler_url: process.env.TITILER_URL || null,
      version: '1.0.0',
    });
  }

  if (pathname === '/api/basins' && req.method === 'GET') {
    const catalog = readJsonSafe(path.join(DATA_DIR, 'basins', 'catalog.json'), {
      default_basin: 'mapocho',
      basins: [],
    });
    return sendJson(res, 200, catalog);
  }

  if (pathname === '/api/water/rois' && req.method === 'GET') {
    const basinId = (parsedUrl.searchParams.get('basin') || 'mapocho').replace(/[^a-z0-9_-]/gi, '');
    const roisPath =
      basinId === 'mapocho'
        ? path.join(DATA_DIR, 'mapocho_rois.geojson')
        : path.join(DATA_DIR, 'basins', `${basinId}_rois.geojson`);
    const rois = readJsonSafe(roisPath, {
      type: 'FeatureCollection',
      features: [],
    });
    return sendJson(res, 200, rois);
  }

  if (pathname === '/api/water/river-axis' && req.method === 'GET') {
    const axis = readJsonSafe(path.join(DATA_DIR, 'mapocho_river_axis.geojson'), {
      type: 'FeatureCollection',
      features: [],
    });
    return sendJson(res, 200, axis);
  }

  if (pathname === '/api/water/receptors' && req.method === 'GET') {
    const receptors = readJsonSafe(path.join(DATA_DIR, 'mapocho_receptors.geojson'), {
      type: 'FeatureCollection',
      features: [],
    });
    return sendJson(res, 200, receptors);
  }

  if (pathname === '/api/water/reservoirs' && req.method === 'GET') {
    const reservoirs = readJsonSafe(path.join(DATA_DIR, 'water_reservoirs.geojson'), {
      type: 'FeatureCollection',
      features: [],
    });
    return sendJson(res, 200, reservoirs);
  }

  if (pathname === '/api/water/rm-rivers' && req.method === 'GET') {
    const rmRivers = readJsonSafe(path.join(DATA_DIR, 'rm_rivers.geojson'), {
      type: 'FeatureCollection',
      features: [],
    });
    return sendJson(res, 200, rmRivers);
  }

  if (pathname === '/api/water/timeseries' && req.method === 'GET') {
    const ts = readJsonSafe(path.join(DATA_DIR, 'mapocho_timeseries.json'), {
      basin: 'Río Mapocho',
      dates: [],
      stations: [],
    });
    return sendJson(res, 200, ts);
  }

  if (pathname === '/api/sma/points' && req.method === 'GET') {
    const sma = readJsonSafe(path.join(DATA_DIR, 'sma_points.geojson'), {
      type: 'FeatureCollection',
      features: [],
    });
    return sendJson(res, 200, sma);
  }

  if (pathname === '/api/water/geochem' && req.method === 'GET') {
    const geo = readJsonSafe(path.join(DATA_DIR, 'phreeqc_mixing_curves.json'), {
      scenarios: {},
    });
    return sendJson(res, 200, geo);
  }

  if (pathname === '/api/telemetry' && req.method === 'GET') {
    const readings = readJsonSafe(TELEMETRY_FILE, []);
    return sendJson(res, 200, { count: readings.length, readings });
  }

  if (pathname === '/api/telemetry/ingest' && req.method === 'POST') {
    try {
      if (TELEMETRY_TOKEN) {
        const auth = req.headers.authorization || '';
        if (auth !== `Bearer ${TELEMETRY_TOKEN}`) {
          return sendJson(res, 401, { error: 'Token de estación inválido' });
        }
      }
      const ip = req.socket.remoteAddress || 'unknown';
      if (isRateLimited(ip)) {
        return sendJson(res, 429, { error: 'Límite de tasa excedido' });
      }
      const raw = await readBody(req, 32 * 1024);
      const data = JSON.parse(raw || '{}');
      const lat = Number(data.lat);
      const lon = Number(data.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < CHILE_BOUNDS.minLat || lat > CHILE_BOUNDS.maxLat || lon < CHILE_BOUNDS.minLon || lon > CHILE_BOUNDS.maxLon) {
        return sendJson(res, 400, { error: 'Coordenadas de sonda inválidas o fuera de Chile' });
      }
      const stationId = stripMarkup(data.station_id || '').slice(0, 48);
      if (!stationId) {
        return sendJson(res, 400, { error: 'station_id requerido' });
      }
      const ph = optionalNumber(data.ph, 0, 14);
      const ec = optionalNumber(data.ec_us_cm, 0, 100000);
      const ntu = optionalNumber(data.turbidity_ntu, 0, 10000);
      const temp = optionalNumber(data.temp_c, -5, 60);
      if (ph === undefined || ec === undefined || ntu === undefined || temp === undefined) {
        return sendJson(res, 400, { error: 'Parámetros de sonda fuera de rango' });
      }
      const readings = readJsonSafe(TELEMETRY_FILE, []);
      const entry = {
        id: `iot_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        station_id: stationId,
        hardware_model: stripMarkup(data.hardware_model || 'Open Hardware (ESP32 / Mayfly)').slice(0, 80),
        lat: Number(lat.toFixed(5)),
        lon: Number(lon.toFixed(5)),
        timestamp_utc: new Date().toISOString(),
        turbidity_ntu: ntu,
        ph,
        ec_us_cm: ec,
        temp_c: temp,
        is_demo_schema: false,
        evidence_label: '📡 Sonda Comunitaria en Terreno (OGC SensorThings)',
      };
      readings.unshift(entry);
      writeJsonAtomic(TELEMETRY_FILE, readings.slice(0, 2000));
      return sendJson(res, 201, { ok: true, reading: entry });
    } catch {
      return sendJson(res, 400, { error: 'Payload de telemetría inválido' });
    }
  }

  if (pathname === '/api/water/passes' && req.method === 'GET') {
    const passes = readJsonSafe(path.join(DATA_DIR, 'mapocho_passes.json'), {
      source: 'pending_stac_poc',
      passes: [],
    });
    return sendJson(res, 200, passes);
  }

  if (pathname === '/api/dga/stations' && req.method === 'GET') {
    const stations = readJsonSafe(path.join(DATA_DIR, 'dga_stations.json'), {
      source: 'DGA Chile (Referencia pública)',
      stations: [],
    });
    return sendJson(res, 200, stations);
  }

  if (pathname === '/api/news' && req.method === 'GET') {
    const news = readJsonSafe(path.join(DATA_DIR, 'case_news.json'), {
      case_id: 'default',
      articles: [],
    });
    return sendJson(res, 200, news);
  }

  if (pathname === '/api/reports' && req.method === 'GET') {
    const userReports = readJsonSafe(REPORTS_FILE, []);
    const seedReports = readJsonSafe(REPORTS_SEED_FILE, []);
    const seen = new Set(userReports.map((r) => r.id));
    const merged = [...userReports, ...seedReports.filter((r) => !seen.has(r.id))];
    return sendJson(res, 200, { count: merged.length, reports: merged });
  }

  if (pathname === '/api/comments' && req.method === 'GET') {
    const tType = parsedUrl.searchParams.get('target_type') || '';
    const tId = parsedUrl.searchParams.get('target_id') || '';
    const userComments = readJsonSafe(COMMENTS_FILE, []);
    const seedComments = readJsonSafe(COMMENTS_SEED_FILE, []);
    const seen = new Set(userComments.map((c) => c.id));
    let merged = [...userComments, ...seedComments.filter((c) => !seen.has(c.id))];
    if (tType) merged = merged.filter((c) => c.target_type === tType);
    if (tId) merged = merged.filter((c) => c.target_id === tId);
    merged.sort((a, b) => String(b.timestamp_utc || '').localeCompare(String(a.timestamp_utc || '')));
    return sendJson(res, 200, { count: merged.length, comments: merged });
  }

  if (pathname === '/api/comments' && req.method === 'POST') {
    try {
      const origin = req.headers.origin;
      if (origin && origin !== `http://${req.headers.host}`) {
        return sendJson(res, 403, { error: 'Origen no permitido' });
      }
      const ip = req.socket.remoteAddress || 'unknown';
      if (isRateLimited(ip)) {
        return sendJson(res, 429, { error: 'Demasiados comentarios; intenta más tarde' });
      }
      const raw = await readBody(req, 32 * 1024);
      const data = JSON.parse(raw || '{}');
      const targetType = String(data.target_type || '');
      const targetId = String(data.target_id || '').trim();
      if (!['report', 'news'].includes(targetType) || !/^[\w-]{1,64}$/.test(targetId)) {
        return sendJson(res, 400, { error: 'Destino de comentario inválido' });
      }
      const author = stripMarkup(data.author).slice(0, 40);
      const body = stripMarkup(data.body).slice(0, 400);
      if (author.length < 2 || body.length < 3) {
        return sendJson(res, 400, { error: 'Ingresa tu nombre (mín. 2) y un comentario (mín. 3 caracteres)' });
      }
      const comments = readJsonSafe(COMMENTS_FILE, []);
      const entry = {
        id: `cmt_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        target_type: targetType,
        target_id: targetId,
        author,
        body,
        timestamp_utc: new Date().toISOString(),
      };
      comments.unshift(entry);
      writeJsonAtomic(COMMENTS_FILE, comments.slice(0, 3000));
      return sendJson(res, 201, { ok: true, comment: entry });
    } catch {
      return sendJson(res, 400, { error: 'Solicitud de comentario inválida' });
    }
  }

  if (pathname === '/api/reports' && req.method === 'POST') {
    try {
      // Solo mismo origen (evita escrituras desde otras webs)
      const origin = req.headers.origin;
      if (origin && origin !== `http://${req.headers.host}`) {
        return sendJson(res, 403, { error: 'Origen no permitido' });
      }
      const ip = req.socket.remoteAddress || 'unknown';
      if (isRateLimited(ip)) {
        return sendJson(res, 429, { error: 'Demasiados reportes; intenta más tarde' });
      }

      const raw = await readBody(req, 64 * 1024);
      const data = JSON.parse(raw || '{}');
      const lat = Number(data.lat);
      const lon = Number(data.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return sendJson(res, 400, { error: 'Coordenadas lat/lon inválidas' });
      }
      if (lat < CHILE_BOUNDS.minLat || lat > CHILE_BOUNDS.maxLat || lon < CHILE_BOUNDS.minLon || lon > CHILE_BOUNDS.maxLon) {
        return sendJson(res, 400, { error: 'Coordenadas fuera del territorio de Chile' });
      }
      const color = String(data.visual_color || '');
      if (!ALLOWED_COLORS.has(color)) {
        return sendJson(res, 400, { error: 'Color visual no válido' });
      }
      const ph = optionalNumber(data.ph_opt, 0, 14);
      const ec = optionalNumber(data.ec_us_cm_opt, 0, 100000);
      if (ph === undefined || ec === undefined) {
        return sendJson(res, 400, { error: 'pH (0–14) o conductividad (0–100000) fuera de rango' });
      }

      const reports = readJsonSafe(REPORTS_FILE, []);
      const entry = {
        id: `rep_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        lat: Number(lat.toFixed(5)),
        lon: Number(lon.toFixed(5)),
        timestamp_utc: new Date().toISOString(), // siempre hora del servidor
        visual_color: color,
        odor_or_foam: data.odor_or_foam === true,
        ph_opt: ph,
        ec_us_cm_opt: ec,
        notes: stripMarkup(data.notes).slice(0, 500),
        evidence_tier: 'citizen_observation',
        evidence_label: 'Observación Ciudadana Georreferenciada (sin verificar)',
      };
      reports.unshift(entry);
      writeJsonAtomic(REPORTS_FILE, reports.slice(0, MAX_REPORTS));
      return sendJson(res, 201, { ok: true, report: entry });
    } catch (err) {
      return sendJson(res, 400, { error: 'Solicitud inválida' });
    }
  }

  if (pathname === '/api/stac/search' && req.method === 'GET') {
    try {
      const bboxParam = parsedUrl.searchParams.get('bbox') || '-70.65,-33.43,-70.24,-33.12';
      const bbox = bboxParam.split(',').map(Number);
      const days = Math.min(Number(parsedUrl.searchParams.get('days') || 90), 365);
      const maxCloud = Math.min(Number(parsedUrl.searchParams.get('max_cloud') || 100), 100);
      const end = new Date();
      const start = new Date(end.getTime() - days * 86400 * 1000);
      const datetime = `${start.toISOString().slice(0, 10)}T00:00:00Z/${end.toISOString().slice(0, 10)}T23:59:59Z`;

      const resp = await fetch(STAC_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          collections: ['sentinel-2-l2a'],
          bbox,
          datetime,
          limit: 30,
          query: {
            'eo:cloud_cover': { lt: maxCloud },
            's2:nodata_pixel_percentage': { lt: 40 },
          },
        }),
      });
      if (!resp.ok) {
        return sendJson(res, 502, { error: `STAC upstream HTTP ${resp.status}` });
      }
      const json = await resp.json();
      const items = (json.features || []).map((f) => ({
        id: f.id,
        datetime: f.properties?.datetime,
        cloud_cover: f.properties?.['eo:cloud_cover'],
        mgrs_tile: f.properties?.['grid:code'] || null,
        thumbnail: f.assets?.thumbnail?.href || f.assets?.rendered_preview?.href || null,
      }));
      return sendJson(res, 200, {
        source: 'Element84 Earth Search v1 (sentinel-2-l2a)',
        bbox,
        datetime,
        count: items.length,
        items,
      });
    } catch (err) {
      return sendJson(res, 502, { error: `Error consultando STAC: ${err.message}` });
    }
  }

  return sendJson(res, 404, { error: 'Endpoint no encontrado' });
}

// Solo se sirven estos archivos públicos; datos JSON/GeoJSON van por /api/*
const STATIC_ALLOW = [
  /^\/(index|app|ciencia|prensa)\.html$/,
  /^\/ui\/[\w.-]+\.(css|svg|png)$/,
  /^\/js\/(engines|ui)\/[\w.-]+\.js$/,
  /^\/data\/chips\/(ts\/)?[\w.-]+\.png$/,
  /^\/data\/docs\/[\w.-]+\.png$/,
];

function serveStatic(req, res, parsedUrl) {
  let reqPath;
  try {
    reqPath = decodeURIComponent(parsedUrl.pathname);
  } catch {
    res.writeHead(400);
    return res.end('Bad request');
  }
  if (reqPath === '/' || reqPath === '/landing') {
    reqPath = '/index.html';
  } else if (reqPath === '/app') {
    reqPath = '/app.html';
  } else if (reqPath === '/ciencia' || reqPath === '/docs') {
    reqPath = '/ciencia.html';
  } else if (reqPath === '/prensa') {
    reqPath = '/prensa.html';
  }
  if (reqPath.includes('..') || reqPath.includes('\0') || !STATIC_ALLOW.some((re) => re.test(reqPath))) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not found');
  }
  const fullPath = path.join(ROOT, reqPath);
  if (!fullPath.startsWith(ROOT + path.sep)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.stat(fullPath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(fullPath).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const parsedUrl = new URL(req.url, `http://${HOST}:${PORT}`);
  if (parsedUrl.pathname.startsWith('/api/')) {
    return handleApi(req, res, parsedUrl);
  }
  return serveStatic(req, res, parsedUrl);
});

server.listen(PORT, HOST, () => {
  console.log(`[Agua y Territorios] Escuchando en http://${HOST}:${PORT}`);
});
