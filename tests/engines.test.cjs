'use strict';
// Ejecutar con: npm test  (usa el runner nativo de Node, sin dependencias)
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');

function loadEngines() {
  const ctx = { window: {} };
  vm.createContext(ctx);
  for (const f of ['agri-cost-engine.js', 'nbs-regeneration-engine.js', 'nch1333-engine.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'engines', f), 'utf8'), ctx, { filename: f });
  }
  return ctx.window;
}

const W = loadEngines();
const relave = {
  ec_delta_ds_m: 1.4, tss_mg_l: 1800, phytotoxicity_pct: 14,
  food_safety_risk_pct: 32, remediation_base_usd_ha: 950,
};
const salmuera = {
  ec_delta_ds_m: 3.8, tss_mg_l: 80, phytotoxicity_pct: 26,
  food_safety_risk_pct: 8, remediation_base_usd_ha: 780,
};

test('costos agrícolas crecen con la concentración y con la frecuencia', () => {
  const run = (c, f) => W.AgriCostEngine.computeAgriCosts({
    spillProfile: relave, concentrationFactor: c, frequency: f, cropKey: 'palto', hectares: 100,
  }).total_usd;
  assert.ok(run(0.2, 'pulso') < run(0.8, 'pulso'));
  assert.ok(run(0.5, 'pulso') < run(0.5, 'intermitente'));
  assert.ok(run(0.5, 'intermitente') < run(0.5, 'cronico'));
});

test('costos escalan linealmente con las hectáreas y no son negativos', () => {
  const a = W.AgriCostEngine.computeAgriCosts({ spillProfile: relave, concentrationFactor: 0.6, frequency: 'pulso', cropKey: 'vid', hectares: 10 });
  const b = W.AgriCostEngine.computeAgriCosts({ spillProfile: relave, concentrationFactor: 0.6, frequency: 'pulso', cropKey: 'vid', hectares: 20 });
  assert.ok(Math.abs(b.total_usd - 2 * a.total_usd) <= 20);
  for (const k of ['yield_loss_usd_ha', 'clogging_usd_ha', 'safety_risk_usd_ha', 'remediation_usd_ha']) assert.ok(a[k] >= 0);
  assert.ok(a.yield_loss_pct <= 65);
});

test('NbS: 0 ha no remueve, remoción acotada y creciente con el área', () => {
  const n = (ha, km = 0, t = 'relave_minero') => W.NbsRegenerationEngine.computeRegeneration({ spillTypeKey: t, wetlandHa: ha, riparianKm: km, baseConcentrationFactor: 1 });
  assert.equal(n(0).removal_pct, 0);
  assert.ok(n(2).removal_pct < n(10).removal_pct);
  assert.ok(n(15, 10).removal_pct <= 88);
});

test('NbS: un humedal casi no remueve salmueras (límite físico declarado)', () => {
  const s = W.NbsRegenerationEngine.computeRegeneration({ spillTypeKey: 'salmueras', wetlandHa: 15, riparianKm: 0, baseConcentrationFactor: 1 });
  const r = W.NbsRegenerationEngine.computeRegeneration({ spillTypeKey: 'relave_minero', wetlandHa: 15, riparianKm: 0, baseConcentrationFactor: 1 });
  assert.ok(s.removal_pct < 20);
  assert.ok(s.removal_pct < r.removal_pct);
});

test('NCh 1333: empeora al subir la concentración y marca no_apto los casos severos', () => {
  const rank = { apto: 0, restriccion: 1, no_apto: 2 };
  const ev = (p, c) => rank[W.Nch1333Engine.evaluateNch1333({ spillProfile: p, concentrationFactor: c }).level];
  assert.ok(ev(relave, 0.05) <= ev(relave, 0.5));
  assert.ok(ev(relave, 0.5) <= ev(relave, 1.2));
  assert.equal(ev(relave, 1.2), 2);
  assert.equal(ev(salmuera, 1.2), 2);
});

// ---------- Servidor: seguridad ----------
let child;
const PORT = 7792;

function req(method, urlPath, { body, headers } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, path: urlPath, method, headers: { 'Content-Type': 'application/json', ...headers } }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    r.on('error', reject);
    if (body) r.write(JSON.stringify(body));
    r.end();
  });
}

test.before(async () => {
  child = spawn(process.execPath, [path.join(ROOT, 'server.cjs')], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  for (let i = 0; i < 30; i++) {
    try { await req('GET', '/api/health'); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error('El servidor de pruebas no arrancó');
});
test.after(() => child && child.kill());

function reqJson(method, urlPath, { body, headers } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, path: urlPath, method, headers: { 'Content-Type': 'application/json', ...headers } }, (res) => {
      let raw = '';
      res.on('data', (c) => (raw += c));
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(raw); } catch {}
        resolve({ status: res.statusCode, json });
      });
    });
    r.on('error', reject);
    if (body) r.write(JSON.stringify(body));
    r.end();
  });
}

test('servidor: solo sirve archivos públicos y páginas standalone v0.6', async () => {
  for (const p of [
    '/', '/app', '/app.html', '/landing', '/ciencia', '/ciencia.html', '/docs', '/prensa', '/prensa.html',
    '/ui/styles.css', '/ui/academic.css', '/js/ui/comments-widget.js',
    '/js/engines/water-map-engine.js', '/js/engines/water-body-lens.js',
  ]) assert.equal(await req('GET', p), 200, p);
  for (const p of [
    '/api/water/rm-rivers', '/api/water/timeseries', '/api/water/reservoirs',
    '/api/sma/points', '/api/water/geochem', '/api/telemetry', '/api/reports', '/api/comments',
  ]) assert.equal(await req('GET', p), 200, p);
  for (const p of [
    '/server.cjs', '/package.json', '/README.md', '/scripts/sync_dga.py',
    '/data/citizen_reports.json', '/data/comments.json', '/js/..%2f..%2fserver.cjs',
  ]) {
    assert.equal(await req('GET', p), 404, p);
  }
});

test('servidor: devuelve al menos 3 reportes semilla y comentarios filtrables', async () => {
  const repRes = await reqJson('GET', '/api/reports');
  assert.equal(repRes.status, 200);
  assert.ok(Array.isArray(repRes.json?.reports) && repRes.json.reports.length >= 3);

  const cmtRes = await reqJson('GET', '/api/comments?target_type=report&target_id=rep_seed_arrayan');
  assert.equal(cmtRes.status, 200);
  assert.ok(Array.isArray(cmtRes.json?.comments) && cmtRes.json.comments.length >= 1);
});

test('servidor: rechaza reportes y comentarios inválidos u orígenes externos', async () => {
  const ok = { lat: -33.4, lon: -70.5, visual_color: 'turbio_ocre' };
  assert.equal(await req('POST', '/api/reports', { body: { ...ok, lat: 0, lon: 0 } }), 400);
  assert.equal(await req('POST', '/api/reports', { body: { ...ok, visual_color: '<img onerror=x>' } }), 400);
  assert.equal(await req('POST', '/api/reports', { body: { ...ok, ph_opt: 99 } }), 400);
  assert.equal(await req('POST', '/api/reports', { body: ok, headers: { Origin: 'http://evil.example' } }), 403);

  const okCmt = { target_type: 'news', target_id: 'news_0', author: 'Test', body: 'Comentario válido de prueba.' };
  assert.equal(await req('POST', '/api/comments', { body: { ...okCmt, target_type: 'other' } }), 400);
  assert.equal(await req('POST', '/api/comments', { body: { ...okCmt, author: 'A' } }), 400);
  assert.equal(await req('POST', '/api/comments', { body: { ...okCmt, body: 'hi' } }), 400);
  assert.equal(await req('POST', '/api/comments', { body: okCmt, headers: { Origin: 'http://evil.example' } }), 403);
});
