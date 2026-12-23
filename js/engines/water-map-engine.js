/**
 * Agua y Territorios — Motor de Mapa Satelital y Capas (Leaflet)
 */
(function () {
  const map = L.map('map', {
    center: [-33.33, -70.44],
    zoom: 11,
    zoomControl: false,
  });

  L.control.zoom({ position: 'bottomright' }).addTo(map);

  // Base satelital Esri World Imagery (se desatura a B&N en modo NDTI/FUI)
  L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    {
      attribution: 'Tiles &copy; Esri | Sentinel-2 L2A vía STAC',
      maxZoom: 18,
    }
  ).addTo(map);

  const layers = {
    rmRivers: L.layerGroup().addTo(map),
    reservoirs: L.layerGroup().addTo(map),
    sma: L.layerGroup().addTo(map),
    iot: L.layerGroup().addTo(map),
    rois: L.layerGroup().addTo(map),
    dga: L.layerGroup().addTo(map),
    reports: L.layerGroup().addTo(map),
  };

  let currentMode = 'rgb';
  let selectedFeature = null;
  let stacPasses = [];
  let basinsCatalog = [];
  let activeBasin = {
    id: 'mapocho',
    bbox: [-70.65, -33.43, -70.24, -33.12],
  };

  // Escapado HTML y URLs seguras (todo texto externo pasa por aquí antes de innerHTML)
  const esc = (v) =>
    String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  const safeHttpsUrl = (u) => (/^https:\/\//i.test(String(u || '')) ? esc(u) : '#');
  const safeChipPath = (u) => {
    const s = String(u || '');
    if (!/^\/data\/chips\/(ts\/)?[\w.-]+\.png$/.test(s)) return '';
    return esc(window.aguaAssetUrl ? window.aguaAssetUrl(s) : s);
  };
  window.AguaUtil = { esc, safeHttpsUrl };

  function colorForNdti(ndti) {
    if (ndti == null) return '#6b7280';
    if (ndti >= 0.12) return '#d62828';
    if (ndti >= 0.06) return '#e9c46a';
    if (ndti >= 0.0) return '#5fa8d3';
    return '#1b4965';
  }

  function printDocument(badge, title, bodyHtml) {
    const win = window.open('', '_blank', 'width=800,height=900');
    if (!win) return;
    win.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>Ficha Pública — ${esc(title)}</title>
      <style>
        body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#0f2942;padding:28px;max-width:740px;margin:0 auto;line-height:1.5;}
        h1{font-size:20px;margin:6px 0 12px;} .badge{font-size:12px;background:#e0f2fe;color:#075985;padding:3px 8px;border-radius:4px;display:inline-block;}
        .metric-row{display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid #d3e3f2;font-size:13px;}
        .epistemology-box{background:#fffbeb;border:1px solid #f59e0b;color:#78350f;padding:10px;border-radius:6px;font-size:12px;margin:12px 0;}
        .cmt-item{border:1px solid #d3e3f2;border-radius:6px;padding:8px;margin:6px 0;font-size:12px;}
        img{max-width:220px;} button,.cmt-form{display:none;}
      </style></head><body>
      <div class="badge">${esc(badge)}</div>
      <h1>${esc(title)}</h1>
      <p style="font-size:12px;color:#3b5570;">Generado por Agua y Territorios · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC</p>
      ${bodyHtml}
      </body></html>`);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  }

  function openSidebar(badge, title, rowsHtml, rawPayload) {
    selectedFeature = rawPayload;
    document.getElementById('detail-badge').textContent = badge;
    document.getElementById('detail-title').textContent = title;
    document.getElementById('detail-body').innerHTML = rowsHtml;
    document.getElementById('slot-right-sidebar').classList.remove('hidden');
    document.getElementById('inspector-empty')?.classList.add('hidden');
  }

  async function loadRmRivers() {
    layers.rmRivers.clearLayers();
    try {
      const res = await fetch('/api/water/rm-rivers');
      const fc = await res.json();
      L.geoJSON(fc, {
        style: (feature) => {
          const isMapocho = feature?.properties?.subbasin === 'Subcuenca Mapocho';
          const color =
            currentMode === 'ndti'
              ? isMapocho
                ? '#e9c46a'
                : '#5fa8d3'
              : currentMode === 'fui'
                ? isMapocho
                  ? '#2dd4bf'
                  : '#38bdf8'
                : isMapocho
                  ? '#38bdf8'
                  : '#0ea5e9';
          return {
            color,
            weight: isMapocho ? 2.6 : 1.7,
            opacity: isMapocho ? 0.85 : 0.62,
          };
        },
        onEachFeature: (feature, layer) => {
          const p = feature.properties || {};
          layer.bindTooltip(`${esc(p.name)} (${esc(p.subbasin || 'RM')})`, { sticky: true });
        },
      }).addTo(layers.rmRivers);
    } catch {
      // Silencioso si no existe rm_rivers.geojson
    }
  }

  async function loadReservoirs() {
    layers.reservoirs.clearLayers();
    try {
      const res = await fetch('/api/water/reservoirs');
      const fc = await res.json();
      (fc.features || []).forEach((f) => {
        const p = f.properties;
        const fill =
          currentMode === 'ndti'
            ? colorForNdti(p.ndti_ref)
            : currentMode === 'fui'
              ? p.fui_ref <= 6
                ? '#0284c7'
                : '#14b8a6'
              : '#38bdf8';

        const poly = L.geoJSON(f, {
          style: {
            color: '#e0f2fe',
            weight: 2,
            fillColor: fill,
            fillOpacity: currentMode === 'rgb' ? 0.28 : 0.62,
          },
        });

        poly.on('click', () => {
          const html = `
            <div class="metric-row"><span class="metric-label">Categoría</span><span>${esc(p.category)}</span></div>
            <div class="metric-row"><span class="metric-label">Superficie estimada</span><span class="tabular-nums">${Number(p.area_ha_est)} ha</span></div>
            <div class="metric-row"><span class="metric-label">Calidad óptica (10 m/px)</span><span>${esc(p.pure_water_pixels)}</span></div>
            <div class="metric-row"><span class="metric-label">NDTI / FUI referencial</span><span class="tabular-nums">${Number(p.ndti_ref).toFixed(2)} · FUI ${Number(p.fui_ref)}/21</span></div>
            <div class="epistemology-box">
              <strong>Ventaja de polígonos de reservorios:</strong> A diferencia de ríos angostos de montaña, los embalses y humedales abiertos ofrecen píxeles 100% puros de agua para Sentinel-2 (aptos para NDTI, NDCI clorofila y Forel-Ule).
            </div>
          `;
          openSidebar(p.epistemology_badge, p.name, html, f);
        });

        poly.addTo(layers.reservoirs);
      });
    } catch {
      // Silencioso si no hay polígonos
    }
  }

  async function loadRois(basinId = activeBasin.id) {
    layers.rois.clearLayers();
    const res = await fetch(`/api/water/rois?basin=${encodeURIComponent(basinId)}`);
    const geojson = await res.json();

    (geojson.features || []).forEach((f) => {
      const [lon, lat] = f.geometry.coordinates;
      const p = f.properties;
      const noData = p.status === 'sin_dato' || p.latest_ndti == null;
      const color = noData ? '#6b7280' : colorForNdti(p.latest_ndti);

      const marker = L.circleMarker([lat, lon], {
        radius: 10,
        color: '#ffffff',
        weight: 2,
        fillColor: color,
        fillOpacity: noData ? 0.55 : 0.9,
        dashArray: noData ? '3 3' : null,
      });

      marker.on('click', () => {
        if (noData) {
          const nd = `
            <div class="metric-row"><span class="metric-label">Tramo</span><span>${esc(p.segment)}</span></div>
            <div class="metric-row"><span class="metric-label">Riesgo píxel mixto</span><span>${esc(p.mixed_pixel_risk)}</span></div>
            <div class="epistemology-box">
              Sin observación satelital válida en esta estación (nubes, sombra o píxel mixto). No se muestra ningún valor para no sugerir una medición que no existe. Un reporte en terreno ayuda a cubrir la brecha.
            </div>`;
          openSidebar(p.epistemology_badge, `${p.id} · ${p.name}`, nd, f);
          return;
        }
        const sigma = Number(p.delta_sigma);
        const sigmaTxt = `${sigma >= 0 ? '+' : ''}${sigma.toFixed(2)}σ`;
        const robustNote =
          p.pre_count != null
            ? `<div class="metric-row"><span class="metric-label">Base de comparación</span><span>${esc(p.pre_count)} pasadas — baja robustez estadística</span></div>`
            : '';
        const chipsHtml = p.chips
          ? `
          <div style="display:flex;flex-direction:column;gap:6px;margin-top:2px;">
            <div style="font-size:11.5px;color:#3b5570;font-weight:600;">Comparador Real Sentinel-2 (1.2 × 1.2 km)</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
              <figure style="margin:0;text-align:center;">
                <img src="${safeChipPath(p.chips.rgb_pre)}" alt="RGB ${esc(p.chips.pre_date)}" style="width:100%;border-radius:6px;border:1px solid #d3e3f2;image-rendering:pixelated;" />
                <figcaption style="font-size:10.5px;color:#3b5570;">Antes RGB (${esc(p.chips.pre_date)})</figcaption>
              </figure>
              <figure style="margin:0;text-align:center;">
                <img src="${safeChipPath(p.chips.rgb_post)}" alt="RGB ${esc(p.chips.post_date)}" style="width:100%;border-radius:6px;border:1px solid #d3e3f2;image-rendering:pixelated;" />
                <figcaption style="font-size:10.5px;color:#3b5570;">Después RGB (${esc(p.chips.post_date)})</figcaption>
              </figure>
              <figure style="margin:0;text-align:center;">
                <img src="${safeChipPath(p.chips.ndti_pre)}" alt="NDTI ${esc(p.chips.pre_date)}" style="width:100%;border-radius:6px;border:1px solid #d3e3f2;image-rendering:pixelated;" />
                <figcaption style="font-size:10.5px;color:#3b5570;">Antes NDTI (${esc(p.chips.pre_date)})</figcaption>
              </figure>
              <figure style="margin:0;text-align:center;">
                <img src="${safeChipPath(p.chips.ndti_post)}" alt="NDTI ${esc(p.chips.post_date)}" style="width:100%;border-radius:6px;border:1px solid #d3e3f2;image-rendering:pixelated;" />
                <figcaption style="font-size:10.5px;color:#3b5570;">Después NDTI (${esc(p.chips.post_date)})</figcaption>
              </figure>
            </div>
          </div>`
          : '';

          const html = `
          <div class="metric-row"><span class="metric-label">Tramo</span><span>${esc(p.segment)}</span></div>
          <div class="metric-row"><span class="metric-label">NDTI reciente vs. base</span><span class="tabular-nums">${Number(p.latest_ndti).toFixed(3)} vs ${Number(p.baseline_ndti).toFixed(3)} (Δ ${Number(p.delta_ndti || 0) >= 0 ? '+' : ''}${Number(p.delta_ndti || 0).toFixed(3)})</span></div>
          ${robustNote}
          ${p.tsm_mg_l != null ? `<div class="metric-row"><span class="metric-label">TSM relativo (Nechad, sin cal. local)</span><span class="tabular-nums">${Number(p.tsm_mg_l)} mg/L</span></div>` : p.tsm_saturated ? `<div class="metric-row"><span class="metric-label">TSM relativo (Nechad)</span><span>Saturado (píxel mixto / ribera)</span></div>` : ''}
          ${p.ferric_iron_ratio != null ? `<div class="metric-row"><span class="metric-label">Proxy Óxidos Férricos (B04/B02)</span><span class="tabular-nums">${Number(p.ferric_iron_ratio)}x</span></div>` : ''}
          ${p.clay_ratio != null ? `<div class="metric-row"><span class="metric-label">Proxy Arcillas / Relave (B11/B12)</span><span class="tabular-nums">${Number(p.clay_ratio)}x</span></div>` : ''}
          <div class="metric-row"><span class="metric-label">Forel-Ule oficial</span><span class="tabular-nums">FUI ${Number(p.forel_ule_est)} / 21</span></div>
          <div class="metric-row"><span class="metric-label">Riesgo píxel mixto</span><span>${esc(p.mixed_pixel_risk)}</span></div>
          ${p.has_timeseries ? `<button type="button" id="btn-reopen-lens" class="btn-primary full-width" style="margin-top:2px;">🔍 Abrir Lente Temporal del Cuerpo de Agua</button>` : ''}
          ${chipsHtml}
          <div class="epistemology-box">
            <strong>Honestidad epistemológica:</strong> Esta señal corresponde a una <em>anomalía óptica de turbidez/color</em>. El satélite no mide metales pesados, pH ni toxicidad química.
          </div>
        `;
        openSidebar(p.epistemology_badge, `${p.id} · ${p.name}`, html, f);
        if (p.has_timeseries && window.WaterBodyLens) {
          window.WaterBodyLens.openForStation(p.id);
          document.getElementById('btn-reopen-lens')?.addEventListener('click', () => {
            window.WaterBodyLens.openForStation(p.id);
          });
        }
      });

      marker.addTo(layers.rois);
    });
  }

  async function loadDgaStations() {
    layers.dga.clearLayers();
    const res = await fetch('/api/dga/stations');
    const data = await res.json();

    (data.stations || []).forEach((st) => {
      const marker = L.circleMarker([st.lat, st.lon], {
        radius: 7,
        color: '#0f1720',
        weight: 2,
        fillColor: '#22c55e',
        fillOpacity: 0.95,
      });

      marker.on('click', () => {
        const html = `
          <div class="metric-row"><span class="metric-label">Código BNA (DGA)</span><span class="tabular-nums">${esc(st.code)}</span></div>
          <div class="metric-row"><span class="metric-label">Tipo</span><span>${esc(st.type)}</span></div>
          ${st.latest_flow_m3s != null ? `<div class="metric-row"><span class="metric-label">Caudal de referencia (no medido en vivo)</span><span class="tabular-nums">${Number(st.latest_flow_m3s)} m³/s (p50: ${Number(st.p50_summer_flow_m3s)} m³/s)</span></div>` : ''}
          <div class="epistemology-box">
            ${esc(st.data_origin) || 'Punto de referencia instrumental público (DGA) para cruzar caudal y descartar crecidas naturales.'}
          </div>
        `;
        openSidebar(st.evidence_label, st.name, html, st);
      });

      marker.addTo(layers.dga);
    });
  }

  async function loadSmaPoints() {
    layers.sma.clearLayers();
    try {
      const res = await fetch('/api/sma/points');
      const fc = await res.json();
      (fc.features || []).forEach((f) => {
        const [lon, lat] = f.geometry.coordinates;
        const p = f.properties;
        const marker = L.circleMarker([lat, lon], {
          radius: 7,
          color: '#ffffff',
          weight: 2,
          fillColor: '#a855f7',
          fillOpacity: 0.92,
        });
        marker.on('click', () => {
          const html = `
            <div class="metric-row"><span class="metric-label">Categoría</span><span>${esc(p.category)}</span></div>
            <div class="metric-row"><span class="metric-label">Instrumento</span><span>${esc(p.instrument)}</span></div>
            <a href="${safeHttpsUrl(p.snifa_url)}" target="_blank" rel="noopener noreferrer" class="btn-secondary full-width" style="text-align:center;text-decoration:none;">Abrir portal público SNIFA ↗</a>
            <div class="epistemology-box">Contexto regulatorio público de la SMA (SNIFA) para cruce neutral con observaciones satelitales.</div>
          `;
          openSidebar(p.epistemology_badge, p.name, html, f);
        });
        marker.addTo(layers.sma);
      });
    } catch {
      // Silencioso
    }
  }

  async function loadIotTelemetry() {
    layers.iot.clearLayers();
    try {
      const res = await fetch('/api/telemetry');
      const data = await res.json();
      (data.readings || []).forEach((r) => {
        const marker = L.circleMarker([r.lat, r.lon], {
          radius: 7,
          color: '#0f1720',
          weight: 2,
          fillColor: '#14b8a6',
          fillOpacity: 0.95,
        });
        marker.on('click', () => {
          const html = `
            <div class="metric-row"><span class="metric-label">Estación IoT</span><span class="tabular-nums">${esc(r.station_id)}</span></div>
            <div class="metric-row"><span class="metric-label">Hardware</span><span style="text-align:right;max-width:190px;font-size:11.5px;">${esc(r.hardware_model)}</span></div>
            ${r.turbidity_ntu != null ? `<div class="metric-row"><span class="metric-label">Turbidez in situ</span><span class="tabular-nums">${Number(r.turbidity_ntu)} NTU</span></div>` : ''}
            ${r.ph != null ? `<div class="metric-row"><span class="metric-label">pH in situ</span><span class="tabular-nums">${Number(r.ph)}</span></div>` : ''}
            ${r.ec_us_cm != null ? `<div class="metric-row"><span class="metric-label">Conductividad</span><span class="tabular-nums">${Number(r.ec_us_cm)} µS/cm</span></div>` : ''}
            ${r.temp_c != null ? `<div class="metric-row"><span class="metric-label">Temperatura</span><span class="tabular-nums">${Number(r.temp_c)} °C</span></div>` : ''}
            <div class="epistemology-box">Endpoint abierto <code>POST /api/telemetry/ingest</code> compatible con sondas EnviroDIY Mayfly, FieldKit y KnowFlow (ESP32).</div>
          `;
          openSidebar(r.evidence_label, `Sonda ${r.station_id}`, html, r);
        });
        marker.addTo(layers.iot);
      });
    } catch {
      // Silencioso
    }
  }

  async function loadCitizenReports() {
    layers.reports.clearLayers();
    const res = await fetch('/api/reports');
    const data = await res.json();

    (data.reports || []).forEach((rep) => {
      const marker = L.circleMarker([rep.lat, rep.lon], {
        radius: 8,
        color: '#ffffff',
        weight: 2.5,
        fillColor: '#0284c7',
        fillOpacity: 0.96,
      });

      const titleLabel = rep.location_label || `Reporte #${rep.id}`;
      marker.bindTooltip(`📸 ${esc(titleLabel)}`, { direction: 'top' });

      marker.on('click', () => {
        const isDemo = rep.is_demo || rep.is_demo_seed || String(rep.evidence_label || '').includes('Ejemplo');
        const demoBox = isDemo
          ? `<div class="epistemology-box"><strong>Registro de demostración:</strong> Ejemplo ilustrativo para probar el flujo ciudadano y comentarios comunitarios; no corresponde a una medición instrumental certificada.</div>`
          : `<div class="epistemology-box"><strong>Observación ciudadana:</strong> Aporte visual en terreno; complementa pero no reemplaza análisis químico de laboratorio.</div>`;

        const html = `
          <div class="metric-row"><span class="metric-label">Fecha UTC</span><span class="tabular-nums">${esc(String(rep.timestamp_utc).slice(0, 16).replace('T', ' '))}</span></div>
          ${rep.author ? `<div class="metric-row"><span class="metric-label">Reportado por</span><span>${esc(rep.author)}</span></div>` : ''}
          <div class="metric-row"><span class="metric-label">Color visual</span><span>${esc(rep.visual_color)}</span></div>
          <div class="metric-row"><span class="metric-label">Olor / Espuma</span><span>${rep.odor_or_foam ? 'Sí reportado' : 'No reportado'}</span></div>
          ${rep.ph_opt != null ? `<div class="metric-row"><span class="metric-label">pH (terreno)</span><span class="tabular-nums">${Number(rep.ph_opt)}</span></div>` : ''}
          ${rep.ec_us_cm_opt != null ? `<div class="metric-row"><span class="metric-label">Conductividad</span><span class="tabular-nums">${Number(rep.ec_us_cm_opt)} µS/cm</span></div>` : ''}
          <p style="margin:2px 0;">${esc(rep.notes) || 'Sin notas adicionales.'}</p>
          ${demoBox}
          <div id="report-comments-slot"></div>
        `;
        openSidebar(`📸 ${rep.evidence_label}`, titleLabel, html, rep);
        window.AguaComments?.mount(document.getElementById('report-comments-slot'), 'report', rep.id);
      });

      marker.addTo(layers.reports);
    });
  }

  async function syncStacPasses() {
    const dateEl = document.getElementById('timeline-date');
    const cloudEl = document.getElementById('timeline-cloud');
    const slider = document.getElementById('timeline-slider');
    dateEl.textContent = 'Consultando Element84 STAC...';

    try {
      const bboxStr = (activeBasin.bbox || [-70.65, -33.43, -70.24, -33.12]).join(',');
      const res = await fetch(`/api/stac/search?days=60&max_cloud=100&bbox=${encodeURIComponent(bboxStr)}`);
      const data = await res.json();
      stacPasses = (data.items || []).sort((a, b) => (a.datetime || '').localeCompare(b.datetime || ''));

      if (stacPasses.length === 0) {
        dateEl.textContent = 'Sin pasadas libres de nubes en ventana';
        return;
      }

      slider.min = 0;
      slider.max = stacPasses.length - 1;
      slider.value = stacPasses.length - 1;
      updateTimelineUI(stacPasses.length - 1);
    } catch {
      dateEl.textContent = 'Modo offline (ejecuta npm run poc:mapocho)';
      cloudEl.textContent = 'Nubosidad: —';
    }
  }

  function updateTimelineUI(index) {
    const item = stacPasses[index];
    if (!item) return;
    const cloud = Number(item.cloud_cover || 0);
    document.getElementById('timeline-date').textContent =
      `${item.datetime.slice(0, 10)} · ${item.id.slice(0, 24)}`;
    document.getElementById('timeline-cloud').textContent =
      `Nubosidad escena: ${cloud.toFixed(1)}%`;

    const epEl = document.getElementById('timeline-epistemology');
    if (cloud >= 45) {
      epEl.textContent = '☁️ Alta nubosidad satelital — se necesitan reportes en terreno (+ Reportar)';
      epEl.style.color = '#92400e';
      epEl.style.cursor = 'pointer';
      epEl.onclick = () => document.getElementById('report-modal')?.classList.remove('hidden');
    } else {
      epEl.textContent = 'Anomalía óptica ≠ contaminación química confirmada';
      epEl.style.color = '';
      epEl.style.cursor = 'default';
      epEl.onclick = null;
    }
  }

  // Controles de modo óptico
  document.querySelectorAll('.btn-mode').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.btn-mode').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      currentMode = btn.dataset.mode;

      const isChromatic = currentMode !== 'rgb';
      document.body.classList.toggle('windy-grayscale', isChromatic);
      document.getElementById('legend-box').classList.toggle('hidden', !isChromatic);
      document.getElementById('legend-title').textContent =
        currentMode === 'fui'
          ? 'Escala Forel-Ule (Color Óptico del Agua)'
          : 'NDTI — Índice de Turbidez Óptica';
      window.RiverParticles?.setMode(currentMode);
      loadRmRivers();
      loadReservoirs();
    });
  });

  document.getElementById('timeline-slider').addEventListener('input', (e) => {
    updateTimelineUI(Number(e.target.value));
  });

  document.getElementById('btn-stac-refresh').addEventListener('click', syncStacPasses);

  function setActiveTab(tabId) {
    document.querySelectorAll('.nav-tab').forEach((t) => {
      const active = t.id === tabId;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    const mapControls = document.getElementById('map-controls-section');
    if (mapControls) mapControls.classList.toggle('hidden', tabId !== 'tab-mapa');
  }

  document.getElementById('tab-mapa')?.addEventListener('click', () => {
    setActiveTab('tab-mapa');
    document.getElementById('slot-right-sidebar').classList.add('hidden');
    document.getElementById('inspector-empty')?.classList.remove('hidden');
  });

  document.getElementById('btn-open-simulator')?.addEventListener('click', () => {
    setActiveTab('btn-open-simulator');
  });

  document.getElementById('btn-close-sidebar').addEventListener('click', () => {
    setActiveTab('tab-mapa');
    document.getElementById('slot-right-sidebar').classList.add('hidden');
    document.getElementById('inspector-empty')?.classList.remove('hidden');
  });

  document.getElementById('btn-print-card').addEventListener('click', () => {
    const title = document.getElementById('detail-title').textContent;
    const badge = document.getElementById('detail-badge').textContent;
    const bodyHtml = document.getElementById('detail-body').innerHTML;
    printDocument(badge, title, bodyHtml);
  });

  document.getElementById('btn-export-card').addEventListener('click', () => {
    if (!selectedFeature) return;
    const blob = new Blob([JSON.stringify(selectedFeature, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ficha-agua-y-territorios-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // Exponer helpers globales para el modal ciudadano y el simulador
  window.AguaMap = {
    map,
    reloadReports: loadCitizenReports,
    openPanel: openSidebar,
    setExportPayload: (payload) => {
      selectedFeature = payload;
    },
  };

  async function loadBasinCatalog() {
    try {
      const res = await fetch('/api/basins');
      const data = await res.json();
      basinsCatalog = data.basins || [];
      const sel = document.getElementById('basin-selector');
      if (sel && basinsCatalog.length) {
        sel.innerHTML = basinsCatalog
          .map((b) => `<option value="${b.id}">${b.name}</option>`)
          .join('');
        sel.addEventListener('change', async () => {
          const found = basinsCatalog.find((b) => b.id === sel.value);
          if (!found) return;
          activeBasin = found;
          map.flyTo(found.center, found.zoom, { duration: 1.1 });
          document.getElementById('slot-right-sidebar').classList.add('hidden');
          await loadRois(found.id);
          await syncStacPasses();
        });
      }
    } catch {
      // Fallback a Mapocho por defecto
    }
  }

  loadBasinCatalog();
  loadRmRivers();
  loadReservoirs();
  loadSmaPoints();
  loadIotTelemetry();
  loadRois('mapocho');
  loadDgaStations();
  loadCitizenReports();
  syncStacPasses();

  // Rutas directas desde el Landing o marcadores antiguos
  const initialView = new URLSearchParams(window.location.search).get('view');
  if (initialView === 'ciencia') {
    window.location.replace('./ciencia.html');
  } else if (initialView === 'prensa') {
    window.location.replace('./prensa.html');
  } else if (initialView === 'simulador') {
    setTimeout(() => document.getElementById('btn-open-simulator')?.click(), 160);
  }
})();
