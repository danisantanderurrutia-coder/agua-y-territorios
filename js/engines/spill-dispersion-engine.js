/**
 * Agua y Territorios — Simulador de Vertidos en Ríos (Advección-Dispersión 1D)
 * Permite elegir tipo de vertido, punto en el cauce, cantidad (L/s) y frecuencia,
 * trazar la pluma aguas abajo sobre Leaflet y calcular costos agrícolas asociados.
 */
(function () {
  const SPILL_PROFILES = {
    relave_minero: {
      name: 'Relave Minero (Pulpa / Metales)',
      color: '#d62828',
      decay_k_km: 0.035,
      tss_mg_l: 1800,
      ec_delta_ds_m: 1.4,
      phytotoxicity_pct: 14,
      food_safety_risk_pct: 32,
      remediation_base_usd_ha: 950,
      summary: 'Alta carga de sólidos finos (SST), sulfatos y metales pesados (Cu, As, Fe).',
    },
    drenaje_acido: {
      name: 'Drenaje Ácido de Mina (DAM)',
      color: '#ea580c',
      decay_k_km: 0.025,
      tss_mg_l: 650,
      ec_delta_ds_m: 2.2,
      phytotoxicity_pct: 22,
      food_safety_risk_pct: 35,
      remediation_base_usd_ha: 1200,
      summary: 'pH muy ácido (<4), metales disueltos y precipitación ocre en lecho.',
    },
    aguas_servidas: {
      name: 'Aguas Servidas sin Tratar',
      color: '#9333ea',
      decay_k_km: 0.06,
      tss_mg_l: 320,
      ec_delta_ds_m: 0.7,
      phytotoxicity_pct: 4,
      food_safety_risk_pct: 40,
      remediation_base_usd_ha: 350,
      summary: 'Alta DBO₅, caída de oxígeno disuelto y riesgo microbiológico (coliformes).',
    },
    purines_nitratos: {
      name: 'Purines / Escorrentía Agropecuaria',
      color: '#65a30d',
      decay_k_km: 0.05,
      tss_mg_l: 480,
      ec_delta_ds_m: 1.1,
      phytotoxicity_pct: 6,
      food_safety_risk_pct: 18,
      remediation_base_usd_ha: 280,
      summary: 'Exceso de nitratos, fósforo y materia orgánica; gatilla eutrofización.',
    },
    hidrocarburos: {
      name: 'Hidrocarburos / Aceites Industriales',
      color: '#1e293b',
      decay_k_km: 0.02,
      tss_mg_l: 900,
      ec_delta_ds_m: 0.3,
      phytotoxicity_pct: 18,
      food_safety_risk_pct: 45,
      remediation_base_usd_ha: 1400,
      summary: 'Película superficial persistente, daño severo a bombas/filtros y suelos.',
    },
    salmueras: {
      name: 'Salmueras / Descarga Salina',
      color: '#0284c7',
      decay_k_km: 0.01,
      tss_mg_l: 80,
      ec_delta_ds_m: 3.8,
      phytotoxicity_pct: 26,
      food_safety_risk_pct: 8,
      remediation_base_usd_ha: 780,
      summary: 'Disparo de Conductividad Eléctrica (CE) y sodio; estrés osmótico severo.',
    },
  };

  let riverAxis = null;
  let receptorsList = [];
  let geochemData = null;
  let dgaBaseFlowM3s = 6.5;
  let plumeLayer = null;

  async function ensureAxis() {
    if (!riverAxis) {
      const [axisRes, recRes, dgaRes, geoRes] = await Promise.all([
        fetch('/api/water/river-axis'),
        fetch('/api/water/receptors'),
        fetch('/api/dga/stations'),
        fetch('/api/water/geochem'),
      ]);
      const fc = await axisRes.json();
      riverAxis = fc.features?.[0] || null;
      const recFc = await recRes.json();
      receptorsList = recFc.features || [];
      const dgaData = await dgaRes.json();
      const almendros = (dgaData.stations || []).find((s) => s.latest_flow_m3s > 0);
      if (almendros) dgaBaseFlowM3s = Number(almendros.latest_flow_m3s);
      geochemData = await geoRes.json();
    }
    return riverAxis;
  }

  function formatClp(n) {
    // Rango honesto ±35% redondeado a millones CLP (evita falsa precisión al peso)
    const lowM = Math.max(1, Math.round((n * 0.65) / 1e6));
    const highM = Math.max(lowM + 1, Math.round((n * 1.35) / 1e6));
    return `$${lowM.toLocaleString('es-CL')}M – $${highM.toLocaleString('es-CL')}M CLP`;
  }

  function renderPlumeOnMap(startIdx, profile, intensityFactor, nbsActive, nbsRemovalFrac) {
    const map = window.AguaMap?.map;
    if (!map || !riverAxis) return;
    if (plumeLayer) map.removeLayer(plumeLayer);
    plumeLayer = L.layerGroup().addTo(map);

    const coords = riverAxis.geometry.coordinates;
    const subCoords = coords.slice(startIdx);
    if (subCoords.length < 2) return;

    const wetlandSegIdx = Math.min(2, subCoords.length - 2);

    // Dibujar segmentos con atenuación exponencial aguas abajo (y caída adicional tras humedal NbS)
    for (let i = 0; i < subCoords.length - 1; i++) {
      const p1 = [subCoords[i][1], subCoords[i][0]];
      const p2 = [subCoords[i + 1][1], subCoords[i + 1][0]];
      const distKm = (i + 1) * 5.2;
      const nbsMult = nbsActive && i >= wetlandSegIdx ? 1 - nbsRemovalFrac : 1.0;
      const atten = Math.exp(-profile.decay_k_km * distKm) * intensityFactor * nbsMult;
      const opacity = Math.max(0.16, Math.min(0.92, atten));
      const weight = Math.max(3, Math.min(12, 3 + atten * 7));

      L.polyline([p1, p2], {
        color: nbsActive && i >= wetlandSegIdx && nbsRemovalFrac > 0.4 ? '#22c55e' : profile.color,
        weight,
        opacity,
      }).addTo(plumeLayer);
    }

    // Marcador de punto de vertido
    const origin = subCoords[0];
    L.circleMarker([origin[1], origin[0]], {
      radius: 9,
      color: '#ffffff',
      weight: 2,
      fillColor: profile.color,
      fillOpacity: 1,
    })
      .bindTooltip(`Punto de vertido simulado: ${profile.name}`, { direction: 'top' })
      .addTo(plumeLayer);

    // Marcador de Humedal de Depuración NbS cuando está activo
    if (nbsActive && subCoords[wetlandSegIdx]) {
      const wPt = subCoords[wetlandSegIdx];
      L.circleMarker([wPt[1], wPt[0]], {
        radius: 10,
        color: '#ffffff',
        weight: 2,
        fillColor: '#16a34a',
        fillOpacity: 0.95,
      })
        .bindTooltip(`🌿 Humedal de Depuración NbS (-${Math.round(nbsRemovalFrac * 100)}% carga)`, { direction: 'top' })
        .addTo(plumeLayer);
    }
  }

  async function openSimulatorPanel() {
    await ensureAxis();
    const sidebar = document.getElementById('slot-right-sidebar');
    document.getElementById('detail-badge').textContent = '🧮 Simulador Físico + Costos Agrícolas';
    document.getElementById('detail-title').textContent = 'Vertidos en Río Mapocho';

    const profileOptions = Object.entries(SPILL_PROFILES)
      .map(([k, v]) => `<option value="${k}">${v.name}</option>`)
      .join('');

    const cropOptions = Object.entries(window.AgriCostEngine.CROPS)
      .map(([k, v]) => `<option value="${k}">${v.name}</option>`)
      .join('');

    document.getElementById('detail-body').innerHTML = `
      <div class="epistemology-box">
        <strong>Simulación Física (±incertidumbre):</strong> Modela escenarios hipotéticos de advección-dispersión 1D y costos agrícolas potenciales. No corresponde a mediciones de laboratorio.
      </div>
      <div class="report-form" style="margin-top:4px;">
        <label>Tipo de vertido
          <select id="sim-type">${profileOptions}</select>
        </label>
        <label>Punto de descarga en el cauce
          <select id="sim-origin">
            <option value="0">km 0 · Sector Alto (Estero San Francisco)</option>
            <option value="3">km 16 · Confluencia Corral Quemado</option>
            <option value="5">km 25 · El Arrayán / La Ermita</option>
            <option value="7">km 37 · Mapocho Urbano (Vitacura)</option>
          </select>
        </label>
        <label>Caudal / Magnitud del vertido: <strong id="sim-flow-val" class="tabular-nums">120 L/s</strong>
          <input id="sim-flow" type="range" min="10" max="500" step="10" value="120" />
        </label>
        <label>Frecuencia de descarga
          <select id="sim-freq">
            <option value="pulso">Pulso único (accidente / rotura)</option>
            <option value="intermitente">Intermitente (descargas periódicas)</option>
            <option value="cronico">Crónico continuo</option>
          </select>
        </label>
        <div class="form-row">
          <label>Cultivo aguas abajo
            <select id="sim-crop">${cropOptions}</select>
          </label>
          <label>Superficie (ha)
            <input id="sim-ha" type="number" min="1" max="5000" value="120" />
          </label>
        </div>
        <label class="checkbox-row" style="margin-top:4px;padding:6px 8px;background:rgba(34,197,94,0.1);border:1px solid rgba(34,197,94,0.3);border-radius:7px;">
          <input type="checkbox" id="sim-nbs-active" />
          <span>🌿 Activar Regeneración (Humedal de Depuración)</span>
        </label>
        <div id="sim-nbs-controls" class="hidden" style="display:flex;flex-direction:column;gap:6px;">
          <label>Superficie Humedal Construido: <strong id="sim-wetland-val" class="tabular-nums">4.0 ha</strong>
            <input id="sim-wetland-ha" type="range" min="0.5" max="15" step="0.5" value="4" />
          </label>
          <label>Franja Ribereña Vegetada: <strong id="sim-riparian-val" class="tabular-nums">3 km</strong>
            <input id="sim-riparian-km" type="range" min="0" max="10" step="1" value="3" />
          </label>
        </div>
      </div>
      <div id="sim-results" style="display:flex;flex-direction:column;gap:8px;margin-top:6px;"></div>
    `;

    sidebar.classList.remove('hidden');
    document.getElementById('inspector-empty')?.classList.add('hidden');
    document.getElementById('unified-left-panel')?.classList.remove('hidden');
    document.getElementById('btn-expand-panel')?.classList.add('hidden');

    const runSim = () => {
      const typeKey = document.getElementById('sim-type').value;
      const originIdx = Number(document.getElementById('sim-origin').value);
      const flowLs = Number(document.getElementById('sim-flow').value);
      const freq = document.getElementById('sim-freq').value;
      const cropKey = document.getElementById('sim-crop').value;
      const ha = Number(document.getElementById('sim-ha').value) || 120;
      const nbsActive = document.getElementById('sim-nbs-active').checked;
      const wetlandHa = Number(document.getElementById('sim-wetland-ha').value) || 4;
      const riparianKm = Number(document.getElementById('sim-riparian-km').value) || 3;

      document.getElementById('sim-nbs-controls').classList.toggle('hidden', !nbsActive);
      document.getElementById('sim-flow-val').textContent = `${flowLs} L/s`;
      document.getElementById('sim-wetland-val').textContent = `${wetlandHa.toFixed(1)} ha`;
      document.getElementById('sim-riparian-val').textContent = `${riparianKm} km`;

      const profile = SPILL_PROFILES[typeKey];
      // Factor de dilución dinámico usando caudal DGA (m3/s -> L/s)
      const dgaScale = 6.5 / Math.max(0.8, dgaBaseFlowM3s);
      const intensityFactor = Math.min(1.8, (flowLs / 150) * dgaScale * (freq === 'cronico' ? 1.35 : 1.0));
      const baseConc = Math.min(1.5, intensityFactor * 0.75);

      const nbs = nbsActive
        ? window.NbsRegenerationEngine.computeRegeneration({
            spillTypeKey: typeKey,
            wetlandHa,
            riparianKm,
            baseConcentrationFactor: baseConc,
          })
        : null;

      renderPlumeOnMap(originIdx, profile, intensityFactor, nbsActive, nbs ? nbs.removal_pct / 100 : 0);

      const baseCosts = window.AgriCostEngine.computeAgriCosts({
        spillProfile: profile,
        concentrationFactor: baseConc,
        frequency: freq,
        cropKey,
        hectares: ha,
      });

      const activeCosts = nbs
        ? window.AgriCostEngine.computeAgriCosts({
            spillProfile: profile,
            concentrationFactor: nbs.post_concentration_factor,
            frequency: freq,
            cropKey,
            hectares: ha,
          })
        : baseCosts;

      const activeConc = nbs ? nbs.post_concentration_factor : baseConc;
      const nch = window.Nch1333Engine
        ? window.Nch1333Engine.evaluateNch1333({ spillProfile: profile, concentrationFactor: activeConc })
        : null;

      const savedClp = Math.max(0, baseCosts.total_clp - activeCosts.total_clp);
      const arrivalHours = ((48 - originIdx * 5) * 1000) / (1.15 * 3600);

      const nchHtml = nch
        ? `
        <div class="metric-row" style="border-color:${nch.border};background:${nch.bg};flex-direction:column;gap:3px;">
          <span style="font-weight:700;color:${nch.color};font-size:12.5px;">${nch.badge}</span>
          <span style="font-size:11px;color:#cbd5e1;">${nch.reasons}</span>
        </div>`
        : '';

      const nbsHtml = nbs
        ? `
        <div class="metric-row" style="border-color:#22c55e;background:rgba(34,197,94,0.12);">
          <span class="metric-label" style="color:#bbf7d0;font-weight:600;">🌿 Remoción estimada (k-C*)</span>
          <span class="tabular-nums" style="font-weight:700;color:#bbf7d0;">-${nbs.removal_pct}% carga</span>
        </div>
        <div class="metric-row" style="border-color:#22c55e;background:rgba(34,197,94,0.12);">
          <span class="metric-label" style="color:#bbf7d0;font-weight:600;">Ahorro agrícola evitado</span>
          <span class="tabular-nums" style="font-weight:700;color:#bbf7d0;">${formatClp(savedClp)}</span>
        </div>
        <div style="font-size:11.5px;color:#94a3b8;">${nbs.technical_note}</div>
      `
        : '';

      const originKmMap = { 0: 0, 3: 16, 5: 25, 7: 37 };
      const originKm = originKmMap[originIdx] || 0;
      const hitReceptors = receptorsList
        .map((f) => f.properties)
        .filter((r) => r.km > originKm)
        .map((r) => {
          const hrs = ((r.km - originKm) * 1000) / (1.15 * 3600);
          return `<div style="display:flex;justify-content:space-between;font-size:11.5px;padding:3px 0;border-bottom:1px solid rgba(148,163,184,0.12);">
            <span>${r.name}</span>
            <strong class="tabular-nums" style="white-space:nowrap;margin-left:8px;">~${hrs.toFixed(1)} h</strong>
          </div>`;
        })
        .join('');

      const receptorsHtml = hitReceptors
        ? `<div class="metric-row" style="flex-direction:column;gap:4px;">
            <span class="metric-label" style="font-weight:600;color:#cbd5e1;">Bocatomas y receptores aguas abajo (Q DGA: ${dgaBaseFlowM3s} m³/s)</span>
            ${hitReceptors}
          </div>`
        : '';

      const geoScen = geochemData?.scenarios?.[typeKey];
      const geochemHtml = geoScen
        ? `<div class="metric-row" style="flex-direction:column;gap:4px;border-color:rgba(168,85,247,0.4);background:rgba(168,85,247,0.08);">
            <span class="metric-label" style="color:#d8b4fe;font-weight:600;">⚗️ Geoquímica de mezcla (PHREEQC referencial)</span>
            <span style="font-size:11.5px;color:#e2e8f0;">${geoScen.buffering_note}</span>
            <span style="font-size:11px;color:#94a3b8;">${geoScen.fe_precip_note}</span>
          </div>`
        : '';

      document.getElementById('sim-results').innerHTML = `
        ${nchHtml}
        ${geochemHtml}
        <div class="metric-row"><span class="metric-label">Perfil químico</span><span style="text-align:right;max-width:190px;font-size:11.5px;">${profile.summary}</span></div>
        <div class="metric-row"><span class="metric-label">Llegada a valle agrícola</span><span class="tabular-nums">~${arrivalHours.toFixed(1)} horas</span></div>
        ${receptorsHtml}
        <div class="metric-row"><span class="metric-label">Pérdida rendimiento est.</span><span class="tabular-nums">-${activeCosts.yield_loss_pct}% ($${activeCosts.yield_loss_usd_ha}/ha)</span></div>
        <div class="metric-row"><span class="metric-label">Daño riego / goteros (SST)</span><span class="tabular-nums">$${activeCosts.clogging_usd_ha} USD/ha</span></div>
        <div class="metric-row"><span class="metric-label">Riesgo inocuidad / rechazo</span><span class="tabular-nums">$${activeCosts.safety_risk_usd_ha} USD/ha</span></div>
        <div class="metric-row"><span class="metric-label">Remediación / lavado suelo</span><span class="tabular-nums">$${activeCosts.remediation_usd_ha} USD/ha</span></div>
        <div class="metric-row" style="border-color:#f59e0b;background:rgba(245,158,11,0.12);">
          <span class="metric-label" style="color:#fde68a;font-weight:600;">Impacto ${nbs ? 'con NbS' : 'sin intervención'} (${activeCosts.hectares} ha)</span>
          <span class="tabular-nums" style="font-weight:700;color:#fde68a;">${formatClp(activeCosts.total_clp)}</span>
        </div>
        ${nbsHtml}
        <button type="button" id="btn-clear-plume" class="btn-secondary full-width" style="margin-top:4px;">Limpiar pluma del mapa</button>
      `;

      const clearBtn = document.getElementById('btn-clear-plume');
      if (clearBtn) {
        clearBtn.addEventListener('click', () => {
          if (plumeLayer && window.AguaMap?.map) {
            window.AguaMap.map.removeLayer(plumeLayer);
            plumeLayer = null;
          }
        });
      }

      if (window.AguaMap?.setExportPayload) {
        window.AguaMap.setExportPayload({
          type: 'water_spill_simulation',
          epistemology: 'Simulación Física y Económica Referencial (±35%)',
          spill_type: profile.name,
          origin_index: originIdx,
          flow_ls: flowLs,
          frequency: freq,
          arrival_hours: Number(arrivalHours.toFixed(1)),
          costs_without_nbs: baseCosts,
          costs_active: activeCosts,
          nbs_regeneration: nbs,
          saved_clp: savedClp,
        });
      }
    };

    ['sim-type', 'sim-origin', 'sim-flow', 'sim-freq', 'sim-crop', 'sim-ha', 'sim-nbs-active', 'sim-wetland-ha', 'sim-riparian-km'].forEach((id) => {
      document.getElementById(id).addEventListener('input', runSim);
      document.getElementById(id).addEventListener('change', runSim);
    });

    runSim();
  }

  document.addEventListener('DOMContentLoaded', () => {
    const btn = document.getElementById('btn-open-simulator');
    if (btn) btn.addEventListener('click', openSimulatorPanel);
  });
})();
