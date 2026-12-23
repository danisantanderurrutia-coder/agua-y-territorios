/**
 * Agua y Territorios — Capa de Partículas Animadas de Flujo Fluvial (Canvas 60 FPS)
 * + Corredor Fluvial Cromático para modos NDTI y Forel-Ule.
 * Inspirado en cambecc/earth, onaci/leaflet-velocity y hydrorivers_v2 (sin dependencias externas).
 */
(function () {
  let canvas = null;
  let ctx = null;
  let axisCoords = [];
  let particles = [];
  let animId = null;
  let activeColor = '#38bdf8';
  let corridorLine = null;
  let opticalMode = 'rgb';

  const PARTICLE_COUNT = 55;

  function initParticles() {
    particles = Array.from({ length: PARTICLE_COUNT }, () => ({
      t: Math.random(),
      speed: 0.0009 + Math.random() * 0.0011,
      offset: (Math.random() - 0.5) * 5,
      size: 1.8 + Math.random() * 1.8,
    }));
  }

  function resizeCanvas() {
    const map = window.AguaMap?.map;
    if (!map || !canvas) return;
    const size = map.getSize();
    canvas.width = size.x;
    canvas.height = size.y;
  }

  function pointAlongAxis(t) {
    const map = window.AguaMap?.map;
    if (!map || axisCoords.length < 2) return null;
    const totalSegs = axisCoords.length - 1;
    const scaled = t * totalSegs;
    const idx = Math.min(totalSegs - 1, Math.floor(scaled));
    const frac = scaled - idx;
    const c1 = axisCoords[idx];
    const c2 = axisCoords[idx + 1];
    const lat = c1[1] + (c2[1] - c1[1]) * frac;
    const lon = c1[0] + (c2[0] - c1[0]) * frac;
    return map.latLngToContainerPoint([lat, lon]);
  }

  function drawFrame() {
    if (!ctx || !canvas) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (axisCoords.length >= 2) {
      for (const p of particles) {
        p.t += p.speed;
        if (p.t >= 1) p.t -= 1;
        const pt = pointAlongAxis(p.t);
        const ptPrev = pointAlongAxis(Math.max(0, p.t - 0.014));
        if (!pt || !ptPrev) continue;

        ctx.beginPath();
        ctx.moveTo(ptPrev.x + p.offset * 0.4, ptPrev.y + p.offset * 0.4);
        ctx.lineTo(pt.x + p.offset * 0.4, pt.y + p.offset * 0.4);
        ctx.strokeStyle = activeColor;
        ctx.lineWidth = p.size;
        ctx.lineCap = 'round';
        ctx.globalAlpha = 0.85;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    animId = requestAnimationFrame(drawFrame);
  }

  function updateCorridorStyle(mode) {
    opticalMode = mode || 'rgb';
    const map = window.AguaMap?.map;
    if (!map || axisCoords.length < 2) return;

    if (corridorLine) {
      map.removeLayer(corridorLine);
      corridorLine = null;
    }

    const latLngs = axisCoords.map((c) => [c[1], c[0]]);
    if (opticalMode === 'ndti') {
      activeColor = '#f59e0b';
      corridorLine = L.polyline(latLngs, {
        color: '#e9c46a',
        weight: 7,
        opacity: 0.72,
        interactive: false,
      }).addTo(map);
    } else if (opticalMode === 'fui') {
      activeColor = '#14b8a6';
      corridorLine = L.polyline(latLngs, {
        color: '#2dd4bf',
        weight: 7,
        opacity: 0.72,
        interactive: false,
      }).addTo(map);
    } else {
      activeColor = '#38bdf8';
      corridorLine = L.polyline(latLngs, {
        color: '#38bdf8',
        weight: 3,
        opacity: 0.45,
        interactive: false,
      }).addTo(map);
    }
  }

  async function initRiverParticles() {
    const map = window.AguaMap?.map;
    if (!map) return;

    try {
      const res = await fetch('/api/water/river-axis');
      const fc = await res.json();
      axisCoords = fc.features?.[0]?.geometry?.coordinates || [];
    } catch {
      return;
    }

    canvas = document.createElement('canvas');
    canvas.style.position = 'absolute';
    canvas.style.top = '0';
    canvas.style.left = '0';
    canvas.style.pointerEvents = 'none';
    canvas.style.zIndex = '450';
    map.getContainer().appendChild(canvas);
    ctx = canvas.getContext('2d');

    resizeCanvas();
    initParticles();
    updateCorridorStyle('rgb');

    map.on('resize move zoom', resizeCanvas);
    if (!animId) animId = requestAnimationFrame(drawFrame);
  }

  window.RiverParticles = {
    setMode: updateCorridorStyle,
    setColor: (c) => {
      activeColor = c || '#38bdf8';
    },
  };

  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(initRiverParticles, 250);
  });
})();
