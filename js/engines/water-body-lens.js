/**
 * Agua y Territorios — Observatorio Flotante del Cuerpo de Agua (Time-Machine Lens)
 * Panel flotante a la derecha del mapa que contrasta en vivo:
 *  1) Chip Satelital Sentinel-2 real (RGB / NDTI) de la fecha t
 *  2) Cuerpo de Agua Vivo (Canvas 2D) cuyo color Forel-Ule, turbidez/partículas TSM,
 *     tinte ferroso/ocre (B04/B02) y señal algal (NDCI) evolucionan al mover el tiempo.
 *  3) Curva de reflectancia de 7 bandas (B02..B12), sparkline mensual y alertas ópticas.
 */
(function () {
  let tsData = null;
  let activeStation = null;
  let activeIndex = 0;
  let chipMode = 'rgb';
  let onlyClear = true;
  let playTimer = null;
  let animId = null;
  let waterParticles = [];

  const esc = (v) =>
    window.AguaUtil?.esc
      ? window.AguaUtil.esc(v)
      : String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const safeChip = (u) => {
    const s = String(u || '');
    if (!/^\/data\/chips\/(ts\/)?[\w.-]+\.png$/.test(s)) return '';
    return esc(window.aguaAssetUrl ? window.aguaAssetUrl(s) : s);
  };

  async function ensureTimeseries() {
    if (tsData) return tsData;
    const res = await fetch('/api/water/timeseries');
    tsData = await res.json();
    return tsData;
  }

  function hexToRgb(hex) {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '#4b80a0');
    return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [75, 128, 160];
  }

  function initWaterParticles(count) {
    waterParticles = Array.from({ length: count }, () => ({
      x: Math.random() * 170,
      y: 26 + Math.random() * 124,
      vx: 0.25 + Math.random() * 0.65,
      r: 1.0 + Math.random() * 2.0,
      alpha: 0.3 + Math.random() * 0.55,
    }));
  }

  function startWaterBodyAnimation(obs) {
    if (animId) cancelAnimationFrame(animId);
    const canvas = document.getElementById('water-body-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;

    if (!obs || !obs.valid) {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#ebf4fc';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#93c5fd';
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.setLineDash([]);
      ctx.fillStyle = '#3b5570';
      ctx.font = '11px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      const isSnow = String(obs?.reason || '').includes('Nieve');
      ctx.fillText(isSnow ? '❄️ Nieve en ventana' : '☁️ Nubosidad local', w / 2, h / 2 - 6);
      ctx.fillText('Sin lectura óptica', w / 2, h / 2 + 12);
      return;
    }

    const tsm = obs.tsm_mg_l != null ? Math.max(2, Number(obs.tsm_mg_l)) : null;
    const tsmVisual = tsm != null ? tsm : Math.max(15, Math.round((Number(obs.ndti || 0) + 0.15) * 260));
    const ferric = Number(obs.ferric_iron_ratio || 1.0);
    const ndci = Number(obs.ndci || 0);
    const [r, g, b] = hexToRgb(obs.fui_hex || '#6d9298');

    // Mezclar tinte ocre si Ferric Iron B04/B02 es elevado
    const ochreMix = Math.max(0, Math.min(0.55, (ferric - 1.15) * 0.65));
    const wr = Math.round(r * (1 - ochreMix) + 178 * ochreMix);
    const wg = Math.round(g * (1 - ochreMix) + 108 * ochreMix);
    const wb = Math.round(b * (1 - ochreMix) + 46 * ochreMix);

    const particleCount = Math.max(12, Math.min(130, Math.round(tsmVisual * 0.85)));
    initWaterParticles(particleCount);
    let phase = 0;

    function tick() {
      ctx.clearRect(0, 0, w, h);
      phase += 0.04;

      // Cielo diurno claro
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(0, 0, w, 26);

      // Cuerpo de agua con onda superficial suave
      ctx.beginPath();
      ctx.moveTo(0, 24);
      for (let x = 0; x <= w; x += 6) {
        const y = 24 + Math.sin(x * 0.06 + phase) * 2.5;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();

      const grad = ctx.createLinearGradient(0, 22, 0, h);
      grad.addColorStop(0, `rgb(${wr}, ${wg}, ${wb})`);
      grad.addColorStop(1, `rgb(${Math.round(wr * 0.35)}, ${Math.round(wg * 0.35)}, ${Math.round(wb * 0.42)})`);
      ctx.fillStyle = grad;
      ctx.fill();

      // Velo algal sutil en superficie si NDCI > 0.08
      if (ndci > 0.08) {
        const algalAlpha = Math.min(0.42, (ndci - 0.08) * 1.8);
        ctx.fillStyle = `rgba(74, 222, 128, ${algalAlpha.toFixed(2)})`;
        ctx.fillRect(0, 23, w, 14);
      }

      // Partículas de sólidos en suspensión (TSM)
      const pColor = ochreMix > 0.2 ? '234, 179, 8' : '226, 232, 240';
      for (const p of waterParticles) {
        p.x += p.vx;
        if (p.x > w + 4) {
          p.x = -4;
          p.y = 28 + Math.random() * (h - 36);
        }
        ctx.beginPath();
        ctx.arc(p.x, p.y + Math.sin(phase + p.x * 0.05) * 1.2, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${pColor}, ${p.alpha.toFixed(2)})`;
        ctx.fill();
      }

      // Indicador visual de profundidad óptica relativa (Secchi cualitativo)
      const clarityPct = Math.max(12, Math.min(92, Math.round(100 - tsmVisual * 0.65)));
      ctx.fillStyle = 'rgba(15, 23, 32, 0.72)';
      ctx.fillRect(6, h - 22, w - 12, 16);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '10px -apple-system, sans-serif';
      ctx.textAlign = 'left';
      const tsmLbl = tsm != null ? `~${tsm} mg/L` : 'Mixto/sat.';
      ctx.fillText(`FUI ${obs.fui}/21 · TSM ${tsmLbl}`, 10, h - 10);

      animId = requestAnimationFrame(tick);
    }

    animId = requestAnimationFrame(tick);
  }

  function buildSparklineSvg(obsList, currentIdx) {
    const validPts = obsList
      .map((o, i) => (o.valid ? { i, v: o.ndti, d: o.date } : null))
      .filter(Boolean);
    if (validPts.length < 2) {
      return '<div style="font-size:11px;color:#3b5570;">Serie insuficiente para gráfico mensual</div>';
    }
    const w = 340;
    const h = 44;
    const vals = validPts.map((p) => p.v);
    const minV = Math.min(...vals, -0.05);
    const maxV = Math.max(...vals, 0.15);
    const span = Math.max(0.05, maxV - minV);

    const xOf = (idx) => 12 + (idx / Math.max(1, obsList.length - 1)) * (w - 24);
    const yOf = (v) => h - 8 - ((v - minV) / span) * (h - 16);

    const poly = validPts.map((p) => `${xOf(p.i).toFixed(1)},${yOf(p.v).toFixed(1)}`).join(' ');
    const dots = validPts
      .map((p) => {
        const isCurr = p.i === currentIdx;
        return `<circle cx="${xOf(p.i).toFixed(1)}" cy="${yOf(p.v).toFixed(1)}" r="${isCurr ? 4.5 : 2.6}" fill="${isCurr ? '#d97706' : '#0284c7'}" stroke="#ffffff" stroke-width="1.2" />`;
      })
      .join('');

    return `
      <svg viewBox="0 0 ${w} ${h}" style="width:100%;height:${h}px;display:block;background:#f4f8fc;border-radius:6px;border:1px solid #d3e3f2;">
        <polyline fill="none" stroke="#0284c7" stroke-width="1.8" points="${poly}" />
        ${dots}
      </svg>`;
  }

  function buildSpectralSignatureSvg(bands) {
    if (!bands) return '';
    const keys = ['B02', 'B03', 'B04', 'B05', 'B08', 'B11', 'B12'];
    const labels = ['B2', 'B3', 'B4', 'B5', 'B8', 'B11', 'B12'];
    const pts = keys
      .map((k, idx) => (bands[k] != null ? { idx, k, v: Number(bands[k]) } : null))
      .filter(Boolean);
    if (pts.length < 3) return '';
    const w = 340;
    const h = 54;
    const maxV = Math.max(0.25, ...pts.map((p) => p.v));
    const xOf = (idx) => 18 + (idx / (keys.length - 1)) * (w - 36);
    const yOf = (v) => h - 15 - (v / maxV) * (h - 24);
    const poly = pts.map((p) => `${xOf(p.idx).toFixed(1)},${yOf(p.v).toFixed(1)}`).join(' ');
    const xLabels = labels
      .map((lbl, idx) => `<text x="${xOf(idx).toFixed(1)}" y="${h - 3}" text-anchor="middle" fill="#3b5570" font-size="9">${lbl}</text>`)
      .join('');
    const dots = pts
      .map((p) => `<circle cx="${xOf(p.idx).toFixed(1)}" cy="${yOf(p.v).toFixed(1)}" r="2.8" fill="#075985" />`)
      .join('');

    return `
      <div style="margin-top:4px;">
        <div style="font-size:11px;color:#3b5570;font-weight:600;margin-bottom:3px;">Firma espectral real (reflectancia 7 bandas Sentinel-2)</div>
        <svg viewBox="0 0 ${w} ${h}" style="width:100%;height:${h}px;display:block;background:#f4f8fc;border-radius:6px;border:1px solid #d3e3f2;">
          <polyline fill="none" stroke="#0284c7" stroke-width="1.8" points="${poly}" />
          ${dots}
          ${xLabels}
        </svg>
      </div>`;
  }

  function barRow(label, valueText, pct, color) {
    const clamped = Math.max(4, Math.min(100, Math.round(pct)));
    return `
      <div style="display:flex;flex-direction:column;gap:2px;">
        <div style="display:flex;justify-content:space-between;font-size:11.5px;">
          <span style="color:#3b5570;">${esc(label)}</span>
          <strong class="tabular-nums" style="color:#0f2942;">${esc(valueText)}</strong>
        </div>
        <div style="height:5px;background:#e2edf8;border-radius:3px;overflow:hidden;">
          <div style="height:100%;width:${clamped}%;background:${color};"></div>
        </div>
      </div>`;
  }

  function getVisibleObs() {
    if (!activeStation) return [];
    const all = activeStation.observations || [];
    if (!onlyClear) return all;
    const clear = all.filter((o) => o.valid);
    return clear.length ? clear : all;
  }

  function renderLens() {
    const panel = document.getElementById('water-body-lens');
    if (!panel || !activeStation) return;

    const allObs = activeStation.observations || [];
    const obsList = getVisibleObs();
    if (activeIndex >= obsList.length) activeIndex = Math.max(0, obsList.length - 1);
    const obs = obsList[activeIndex] || obsList[obsList.length - 1];
    if (!obs) return;

    const clearCount = allObs.filter((o) => o.valid).length;
    const latestValid = [...allObs].reverse().find((o) => o.valid);
    const newerCloudy = latestValid
      ? allObs.filter((o) => !o.valid && o.date > latestValid.date).map((o) => o.date.slice(5))
      : [];
    const cloudyNote =
      onlyClear && newerCloudy.length
        ? `<div style="font-size:10.5px;color:#92400e;background:#fffbeb;border:1px solid #fcd34d;border-radius:6px;padding:5px 7px;line-height:1.35;">Pasadas más recientes (${newerCloudy.join(', ')}) cubiertas por nubes/nieve sobre este tramo. Desmarca <em>Solo despejadas</em> para inspeccionarlas.</div>`
        : '';
    const sensorLabel = obs.sensor || 'Sentinel-2 L2A (10m)';
    const chipUrl = chipMode === 'ndti' ? safeChip(obs.chip_ndti) : safeChip(obs.chip_rgb);
    const alertsHtml = (obs.alerts || [])
      .map((al) => {
        const bg =
          al.level === 'high'
            ? '#fef2f2'
            : al.level === 'warn'
              ? '#fffbeb'
              : al.level === 'ok'
                ? '#f0fdf4'
                : '#f4f8fc';
        const border =
          al.level === 'high' ? '#ef4444' : al.level === 'warn' ? '#f59e0b' : al.level === 'ok' ? '#22c55e' : '#94a3b8';
        const color =
          al.level === 'high' ? '#991b1b' : al.level === 'warn' ? '#92400e' : al.level === 'ok' ? '#166534' : '#244361';
        return `<div style="font-size:11.5px;padding:6px 8px;border-radius:6px;background:${bg};border:1px solid ${border};color:${color};font-weight:500;">${esc(al.label)}</div>`;
      })
      .join('');

    const tsmText = obs.tsm_mg_l != null ? `~${obs.tsm_mg_l} mg/L` : 'Saturado (píxel mixto)';
    const compHtml = obs.valid
      ? `
        <div style="display:flex;flex-direction:column;gap:7px;">
          ${barRow('Turbidez óptica (NDTI / TSM Nechad)', `${obs.ndti.toFixed(3)} · ${tsmText}`, ((obs.ndti + 0.15) / 0.4) * 100, '#e9c46a')}
          ${barRow('Proxy Óxidos Férricos / Ocre (B04/B02)', `${obs.ferric_iron_ratio}x`, ((obs.ferric_iron_ratio - 0.6) / 1.8) * 100, '#ea580c')}
          ${obs.clay_ratio != null ? barRow('Proxy Arcillas / Sedimento (B11/B12)', `${obs.clay_ratio}x`, ((obs.clay_ratio - 0.8) / 0.9) * 100, '#a855f7') : ''}
          ${obs.ndci != null ? barRow('Proxy Clorofila-a (NDCI B05/B04)', `${obs.ndci.toFixed(3)}`, ((obs.ndci + 0.1) / 0.35) * 100, '#22c55e') : ''}
          ${barRow('Proxy Materia Orgánica CDOM (B03/B02)', `${obs.cdom_ratio}x`, ((obs.cdom_ratio - 0.6) / 1.4) * 100, '#38bdf8')}
        </div>
        ${buildSpectralSignatureSvg(obs.bands)}
      `
      : `<div class="epistemology-box"><strong>${esc(obs.date)}:</strong> ${esc(obs.reason || 'Nubosidad o sombra local (SCL) sin lectura óptica válida.')} Mueve el deslizador a otra fecha despejada.</div>`;

    panel.innerHTML = `
      <div class="lens-header">
        <div>
          <span class="badge">${esc(activeStation.id)} · km ${Number(activeStation.km)} · ${esc(sensorLabel)}</span>
          <h3>${esc(activeStation.name)}</h3>
        </div>
        <button id="btn-close-lens" class="btn-icon" aria-label="Cerrar lente">✕</button>
      </div>

      <div class="lens-dual-grid">
        <div class="lens-card">
          <div class="lens-card-top">
            <span>Satélite (${esc(obs.date)})</span>
            <div class="mini-switch">
              <button class="mini-btn ${chipMode === 'rgb' ? 'active' : ''}" data-chip="rgb">RGB</button>
              <button class="mini-btn ${chipMode === 'ndti' ? 'active' : ''}" data-chip="ndti">NDTI</button>
            </div>
          </div>
          ${chipUrl ? `<img src="${chipUrl}" alt="Sentinel-2 ${esc(obs.date)}" class="lens-chip-img" />` : '<div class="lens-no-img">Sin chip</div>'}
        </div>

        <div class="lens-card">
          <div class="lens-card-top">
            <span>Cuerpo de Agua (Proxy)</span>
            <span class="tabular-nums" style="color:#3b5570;">${obs.valid ? `FUI ${obs.fui}` : 'Nube'}</span>
          </div>
          <canvas id="water-body-canvas" width="170" height="156" class="lens-canvas"></canvas>
        </div>
      </div>

      <div class="lens-timeline">
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;gap:6px;">
          <button id="btn-lens-play" class="btn-secondary" style="padding:4px 9px;font-size:11.5px;">${playTimer ? '⏸ Pausar' : '▶ Evolución'}</button>
          <label style="display:flex;align-items:center;gap:4px;font-size:11px;color:#3b5570;cursor:pointer;">
            <input type="checkbox" id="chk-only-clear" ${onlyClear ? 'checked' : ''} />
            <span>Solo despejadas (${clearCount}/${allObs.length})</span>
          </label>
          <span class="tabular-nums" style="color:#0f2942;font-weight:600;">${esc(obs.date)}</span>
        </div>
        <input id="lens-slider" type="range" min="0" max="${Math.max(0, obsList.length - 1)}" value="${activeIndex}" />
        ${cloudyNote}
        ${buildSparklineSvg(obsList, activeIndex)}
      </div>

      <div style="display:flex;flex-direction:column;gap:6px;">
        <div style="font-size:11.5px;font-weight:700;color:#0f2942;">Composición óptica y alertas (${esc(obs.date)})</div>
        ${alertsHtml}
        ${compHtml}
      </div>

      <div class="epistemology-box" style="margin-top:2px;">
        <strong>Honestidad epistemológica:</strong> El cuerpo de agua dibujado traduce índices ópticos de reflectancia (Forel-Ule, TSM Nechad, B04/B02, B11/B12). No mide metales disueltos ni pH sin laboratorio.
      </div>
    `;

    panel.classList.remove('hidden');
    startWaterBodyAnimation(obs);

    document.getElementById('btn-close-lens')?.addEventListener('click', closeLens);
    document.getElementById('lens-slider')?.addEventListener('input', (e) => {
      stopPlay();
      activeIndex = Number(e.target.value);
      renderLens();
    });
    document.querySelectorAll('.mini-btn').forEach((b) => {
      b.addEventListener('click', () => {
        chipMode = b.dataset.chip;
        renderLens();
      });
    });
    document.getElementById('chk-only-clear')?.addEventListener('change', (e) => {
      stopPlay();
      onlyClear = e.target.checked;
      const list = getVisibleObs();
      activeIndex = Math.max(0, list.length - 1);
      renderLens();
    });
    document.getElementById('btn-lens-play')?.addEventListener('click', () => {
      if (playTimer) {
        stopPlay();
        renderLens();
      } else {
        playTimer = setInterval(() => {
          activeIndex = (activeIndex + 1) % obsList.length;
          renderLens();
        }, 1400);
        renderLens();
      }
    });
  }

  function stopPlay() {
    if (playTimer) {
      clearInterval(playTimer);
      playTimer = null;
    }
  }

  function closeLens() {
    stopPlay();
    if (animId) cancelAnimationFrame(animId);
    document.getElementById('water-body-lens')?.classList.add('hidden');
  }

  async function openForStation(stationId) {
    stopPlay();
    tsData = null; // Permite recargar serie actualizada
    const data = await ensureTimeseries();
    const found = (data.stations || []).find((s) => s.id === stationId);
    if (!found) return;
    activeStation = found;
    const list = getVisibleObs();
    activeIndex = Math.max(0, list.length - 1);
    renderLens();
  }

  window.WaterBodyLens = {
    openForStation,
    close: closeLens,
  };
})();
