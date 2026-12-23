/**
 * Agua y Territorios — Conector Dinámico TiTiler (developmentseed/titiler)
 * Cuando el servidor define TITILER_URL (ej: TITILER_URL=http://127.0.0.1:8000 npm start),
 * proyecta COGs de Sentinel-2 L2A directamente como capa raster sobre Leaflet.
 * Si TITILER_URL no está configurado, permanece inactivo sin generar errores.
 */
(function () {
  let titilerBaseUrl = null;
  let activeCogLayer = null;

  async function initTiTiler() {
    try {
      const res = await fetch('/api/config');
      const cfg = await res.json();
      if (cfg.titiler_url) {
        titilerBaseUrl = cfg.titiler_url.replace(/\/$/, '');
        console.log(`[Agua y Territorios] TiTiler conectado: ${titilerBaseUrl}`);
      }
    } catch {
      titilerBaseUrl = null;
    }
  }

  function mountCogOverlay(cogUrl, colormap = 'rdylbu_r', rescale = '-0.15,0.25') {
    const map = window.AguaMap?.map;
    if (!titilerBaseUrl || !map || !cogUrl) return;
    if (activeCogLayer) {
      map.removeLayer(activeCogLayer);
      activeCogLayer = null;
    }
    const tileUrl =
      `${titilerBaseUrl}/cog/tiles/WebMercatorQuad/{z}/{x}/{y}@1x.png` +
      `?url=${encodeURIComponent(cogUrl)}` +
      `&colormap_name=${encodeURIComponent(colormap)}` +
      `&rescale=${encodeURIComponent(rescale)}`;

    activeCogLayer = L.tileLayer(tileUrl, {
      opacity: 0.78,
      maxZoom: 16,
      attribution: 'Sentinel-2 COG vía TiTiler',
    }).addTo(map);
  }

  function clearCogOverlay() {
    const map = window.AguaMap?.map;
    if (activeCogLayer && map) {
      map.removeLayer(activeCogLayer);
      activeCogLayer = null;
    }
  }

  window.TiTilerLayer = {
    isEnabled: () => Boolean(titilerBaseUrl),
    mountCogOverlay,
    clearCogOverlay,
  };

  initTiTiler();
})();
