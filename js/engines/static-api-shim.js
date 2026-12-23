/**
 * Agua y Territorios — Adaptador Estático para GitHub Pages (*.github.io)
 * En modo local (Node :7782) no interfiere; en GitHub Pages redirige transparentemente
 * las llamadas /api/* hacia los archivos JSON/GeoJSON estáticos del repositorio y
 * consulta Element84 STAC directamente (CORS abierto), además de resolver rutas /data/*.
 */
(function () {
  const isStaticHost = /github\.io$/i.test(window.location.hostname) || window.location.protocol === 'file:';
  window.AGUA_STATIC_MODE = isStaticHost;

  window.aguaAssetUrl = function (p) {
    if (!p) return '';
    if (!isStaticHost) return p;
    return p.startsWith('/') ? '.' + p : p;
  };

  if (!isStaticHost) return;

  const origFetch = window.fetch.bind(window);
  const STATIC_MAP = {
    '/api/basins': './data/basins/catalog.json',
    '/api/water/rm-rivers': './data/rm_rivers.geojson',
    '/api/water/reservoirs': './data/water_reservoirs.geojson',
    '/api/water/river-axis': './data/mapocho_river_axis.geojson',
    '/api/water/receptors': './data/mapocho_receptors.geojson',
    '/api/water/timeseries': './data/mapocho_timeseries.json',
    '/api/water/geochem': './data/phreeqc_mixing_curves.json',
    '/api/dga/stations': './data/dga_stations.json',
    '/api/sma/points': './data/sma_points.geojson',
    '/api/news': './data/case_news.json',
  };

  function jsonResp(obj, status = 200) {
    return Promise.resolve(
      new Response(JSON.stringify(obj), {
        status,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      })
    );
  }

  window.fetch = async function (input, init) {
    const urlStr = typeof input === 'string' ? input : input?.url || '';
    if (!urlStr.startsWith('/api/')) {
      return origFetch(input, init);
    }

    const u = new URL(urlStr, window.location.origin);
    const p = u.pathname;

    if (STATIC_MAP[p]) {
      return origFetch(STATIC_MAP[p]);
    }

    if (p === '/api/water/rois') {
      const basin = (u.searchParams.get('basin') || 'mapocho').replace(/[^a-z0-9_-]/gi, '');
      const target = basin === 'mapocho' ? './data/mapocho_rois.geojson' : `./data/basins/${basin}_rois.geojson`;
      return origFetch(target);
    }

    if (p === '/api/telemetry') {
      try {
        const r = await origFetch('./data/iot_telemetry.json');
        const arr = await r.json();
        return jsonResp({ count: arr.length, readings: arr });
      } catch {
        return jsonResp({ count: 0, readings: [] });
      }
    }

    if (p === '/api/reports') {
      const stored = JSON.parse(localStorage.getItem('agua_citizen_reports') || '[]');
      if (init?.method === 'POST') {
        try {
          const body = JSON.parse(init.body || '{}');
          const entry = {
            id: `rep_${Date.now()}`,
            lat: Number(body.lat),
            lon: Number(body.lon),
            timestamp_utc: new Date().toISOString(),
            visual_color: String(body.visual_color || 'turbio_ocre'),
            odor_or_foam: Boolean(body.odor_or_foam),
            ph_opt: body.ph_opt !== '' && body.ph_opt != null ? Number(body.ph_opt) : null,
            ec_us_cm_opt: body.ec_us_cm_opt !== '' && body.ec_us_cm_opt != null ? Number(body.ec_us_cm_opt) : null,
            notes: String(body.notes || '').replace(/[<>]/g, '').slice(0, 500),
            evidence_tier: 'citizen_observation',
            evidence_label: 'Observación Ciudadana (guardada en este navegador)',
          };
          stored.unshift(entry);
          localStorage.setItem('agua_citizen_reports', JSON.stringify(stored.slice(0, 200)));
          return jsonResp({ ok: true, report: entry }, 201);
        } catch {
          return jsonResp({ error: 'Reporte inválido' }, 400);
        }
      }
      let seeds = [];
      try {
        seeds = await (await origFetch('./data/citizen_reports_seed.json')).json();
      } catch {
        seeds = [];
      }
      const seen = new Set(stored.map((r) => r.id));
      const merged = [...stored, ...seeds.filter((r) => !seen.has(r.id))];
      return jsonResp({ count: merged.length, reports: merged });
    }

    if (p === '/api/comments') {
      const stored = JSON.parse(localStorage.getItem('agua_comments') || '[]');
      if (init?.method === 'POST') {
        try {
          const body = JSON.parse(init.body || '{}');
          const author = String(body.author || '').replace(/[<>]/g, '').trim().slice(0, 40);
          const text = String(body.body || '').replace(/[<>]/g, '').trim().slice(0, 400);
          if (author.length < 2 || text.length < 3) {
            return jsonResp({ error: 'Ingresa tu nombre y comentario' }, 400);
          }
          const entry = {
            id: `cmt_${Date.now()}`,
            target_type: String(body.target_type || 'report'),
            target_id: String(body.target_id || ''),
            author,
            body: text,
            timestamp_utc: new Date().toISOString(),
            local_only: true,
          };
          stored.unshift(entry);
          localStorage.setItem('agua_comments', JSON.stringify(stored.slice(0, 300)));
          return jsonResp({ ok: true, comment: entry }, 201);
        } catch {
          return jsonResp({ error: 'Comentario inválido' }, 400);
        }
      }
      let seeds = [];
      try {
        seeds = await (await origFetch('./data/comments_seed.json')).json();
      } catch {
        seeds = [];
      }
      const seen = new Set(stored.map((c) => c.id));
      let merged = [...stored, ...seeds.filter((c) => !seen.has(c.id))];
      const tType = u.searchParams.get('target_type') || '';
      const tId = u.searchParams.get('target_id') || '';
      if (tType) merged = merged.filter((c) => c.target_type === tType);
      if (tId) merged = merged.filter((c) => c.target_id === tId);
      return jsonResp({ count: merged.length, comments: merged });
    }

    if (p === '/api/config') {
      return jsonResp({ titiler_url: null, static_mode: true, version: '1.0.0' });
    }

    if (p === '/api/stac/search') {
      try {
        const bbox = (u.searchParams.get('bbox') || '-70.65,-33.43,-70.24,-33.12').split(',').map(Number);
        const days = Math.min(Number(u.searchParams.get('days') || 90), 365);
        const maxCloud = Math.min(Number(u.searchParams.get('max_cloud') || 100), 100);
        const end = new Date();
        const start = new Date(end.getTime() - days * 86400 * 1000);
        const resp = await origFetch('https://earth-search.aws.element84.com/v1/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            collections: ['sentinel-2-l2a'],
            bbox,
            datetime: `${start.toISOString().slice(0, 10)}T00:00:00Z/${end.toISOString().slice(0, 10)}T23:59:59Z`,
            limit: 30,
            query: {
              'eo:cloud_cover': { lt: maxCloud },
              's2:nodata_pixel_percentage': { lt: 40 },
            },
          }),
        });
        const j = await resp.json();
        const items = (j.features || []).map((f) => ({
          id: f.id,
          datetime: f.properties?.datetime,
          cloud_cover: f.properties?.['eo:cloud_cover'],
        }));
        return jsonResp({ count: items.length, items });
      } catch {
        return jsonResp({ count: 0, items: [] });
      }
    }

    return origFetch(input, init);
  };
})();
