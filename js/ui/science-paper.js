/**
 * Agua y Territorios — Paper IMRaD v0.5 + Guía en Lenguaje Simple (Vista Editorial Completa)
 * Se abre fuera del modo satelital (#fullpage-reader, 880px) para lectura cómoda de tablas,
 * ecuaciones LaTeX (KaTeX) y figuras reales de la plataforma.
 */
(function () {
  const esc = (v) =>
    window.AguaUtil?.esc
      ? window.AguaUtil.esc(v)
      : String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function tex(expr, displayMode = true) {
    if (window.katex && typeof window.katex.renderToString === 'function') {
      try {
        return window.katex.renderToString(expr, { displayMode, throwOnError: false, strict: false });
      } catch {
        // Fallback seguro
      }
    }
    return `<code>${expr}</code>`;
  }

  async function buildDynamicResultsTable() {
    try {
      const res = await fetch('/api/water/rois?basin=mapocho');
      const fc = await res.json();
      const rows = (fc.features || [])
        .map((f) => {
          const p = f.properties || {};
          if (p.status === 'sin_dato' || p.latest_ndti == null) {
            return `<tr><td><strong>${esc(p.id)}</strong> ${esc(p.name)}</td><td>${Number(p.km || 0)}</td><td>—</td><td>Sin dato</td><td>—</td><td>Nube/nieve (SCL)</td></tr>`;
          }
          const delta = Number(p.delta_ndti || 0);
          const dStr = `${delta >= 0 ? '+' : ''}${delta.toFixed(3)}`;
          const tsmStr = p.tsm_mg_l != null ? `${Number(p.tsm_mg_l)} mg/L` : 'Saturado (mixto)';
          const feStr = p.ferric_iron_ratio != null ? `${Number(p.ferric_iron_ratio)}x` : '—';
          return `<tr>
            <td><strong>${esc(p.id)}</strong> ${esc(p.name.split('—')[0].trim())}</td>
            <td class="tabular-nums">${Number(p.km || 0)}</td>
            <td class="tabular-nums">${esc(p.post_date || '—')}</td>
            <td class="tabular-nums">${Number(p.latest_ndti).toFixed(3)} (${dStr}, n=${Number(p.pre_count || 0)})</td>
            <td class="tabular-nums">${esc(tsmStr)}</td>
            <td class="tabular-nums">${esc(feStr)}</td>
          </tr>`;
        })
        .join('');
      return rows || '<tr><td colspan="6">Sin estaciones cargadas.</td></tr>';
    } catch {
      return '<tr><td colspan="6">Error cargando /api/water/rois.</td></tr>';
    }
  }

  async function renderSciencePaper() {
    const dynamicRows = await buildDynamicResultsTable();

    const html = `
      <div class="paper-meta-box">
        <div><strong>Título:</strong> Agua y Territorios: Observatorio Abierto Multi-Satélite y de Ciencia Ciudadana para Cuerpos de Agua Andinos</div>
        <div><strong>Autor:</strong> Daniel Santander · <strong>Versión:</strong> v0.5 (IMRaD + Manual para todo público · Dic 2026)</div>
      </div>

      <!-- 0. GUÍA EN LENGUAJE SIMPLE (PARA CUALQUIER PERSONA) -->
      <h3 class="paper-h3">0. Guía Rápida en Lenguaje Simple (Sin jerga técnica)</h3>
      <p class="paper-p">
        <strong>¿Qué hace esta plataforma en una frase?</strong> Mira los ríos y humedales desde el espacio (satélites públicos Sentinel-2) para detectar si el agua cambió de color o turbidez, lo cruza con datos oficiales y reportes de vecinos, y estima cuánto puede dañar la agricultura o cuánto ayuda restaurar un humedal. <strong>Regla de oro:</strong> el satélite ve <em>cambios de color y sedimentos</em>, nunca mide venenos invisibles ni reemplaza un análisis químico de laboratorio.
      </p>

      <div class="profile-grid">
        <div class="profile-card">
          <strong>1) Si eres vecino/a o periodista</strong>
          <p>En <strong>🛰️ Mapa</strong> haz clic en cualquier círculo sobre el Río Mapocho. A la derecha se abrirá el <em>Observatorio Flotante</em> con la foto satelital real y un dibujo vivo del agua. Mueve el deslizador (o pulsa <em>▶ Evolución</em>) para ver cómo cambió en el mes. Si está nublado, usa <strong>+ Reportar en Terreno</strong> para subir tu observación.</p>
        </div>
        <div class="profile-card">
          <strong>2) Si eres agricultor/a o junta de riego</strong>
          <p>Abre <strong>🧪 Simulador</strong>, elige un tipo de vertido, caudal, tu cultivo y hectáreas. Verás en cuántas horas llegaría la pluma a tus bocatomas, el semáforo de riego <strong>NCh 1333</strong>, el rango estimado de pérdidas y cuánto ahorro genera un <strong>Humedal de Depuración</strong>.</p>
        </div>
        <div class="profile-card">
          <strong>3) Si eres investigador/a o técnico/a</strong>
          <p>Más abajo tienes la auditoría radiométrica de Sentinel-2, las fórmulas exactas en LaTeX, los endpoints abiertos (<code>/api/water/*</code>, <code>/api/telemetry/ingest</code> OGC SensorThings) y el estado transparente de los conectores DGA, SMA/SNIFA y PHREEQC.</p>
        </div>
      </div>

      <h4 class="paper-h4">Mini-Glosario de 1 minuto</h4>
      <div class="glossary-grid">
        <div class="glossary-item"><strong>NDTI (Turbidez):</strong> Mide qué tan turbia o rojiza se ve el agua comparando luz roja vs. verde. Más alto = más sedimento o cambio óptico.</div>
        <div class="glossary-item"><strong>Forel-Ule (FUI 1–21):</strong> Escala histórica de color del agua: 1 es azul cristalino de lago profundo; 21 es marrón/ocre muy turbio.</div>
        <div class="glossary-item"><strong>Píxel mixto (10 m):</strong> Cada cuadradito de Sentinel-2 mide 10×10 m. En un río angosto de cordillera, ese cuadro mezcla agua con rocas de la orilla.</div>
        <div class="glossary-item"><strong>STAC / COG:</strong> Estándar abierto que permite leer solo el pedacito del río que nos importa desde el satélite en segundos, sin descargar gigabytes.</div>
        <div class="glossary-item"><strong>NCh 1333:</strong> Norma chilena que define si el agua sirve para riego agrícola según sales, sólidos y riesgo sanitario.</div>
        <div class="glossary-item"><strong>Humedal NbS (k–C*):</strong> Solución basada en la naturaleza: vegetación y sustrato que filtran sedimentos, nutrientes y metales particulados.</div>
      </div>

      <!-- I. INTRODUCCIÓN -->
      <h3 class="paper-h3">1. Introducción y Alcance de la Plataforma</h3>
      <p class="paper-p">
        En emergencias fluviales andinas (vertidos mineros, drenaje ácido, aluviones o descargas urbanas en la cuenca Maipo–Mapocho), la información oficial suele ser dispersa o diferida y las imágenes satelitales crudas son difíciles de interpretar con rigor. <strong>Agua y Territorios</strong> ofrece un observatorio liviano, gratuito y reproducible (servidor Node con 0 dependencias externas) que integra cinco capacidades: (1) vigilancia multi-cuenca (<em>Río Mapocho</em>, <em>Río Aconcagua</em> y <em>Humedal Río Cruces</em>) con 51 cauces reales de la RM y polígonos de reservorios abiertos (<em>Batuco, El Yeso, Cruces</em>); (2) Observatorio Flotante del Cuerpo de Agua con 7 bandas espectrales; (3) Simulador 1D de vertidos, costos agrícolas y humedales NbS; (4) Hemeroteca neutral con verificación HTTP automática; y (5) reportes ciudadanos + API IoT abierta con validación de seguridad contra XSS y rangos geográficos de Chile.
      </p>

      <!-- M. MÉTODOS Y TRAZABILIDAD -->
      <h3 class="paper-h3">2. Métodos, Origen de Datos y Ecuaciones (LaTeX)</h3>

      <h4 class="paper-h4">2.1 Matriz de fuentes, integraciones de <em>AyT Data</em> y estado real</h4>
      <div class="paper-table-wrap">
        <table class="paper-table">
          <thead>
            <tr><th>Capa / Módulo</th><th>Fuente Abierta / Estándar</th><th>Estado actual honesto</th></tr>
          </thead>
          <tbody>
            <tr><td><strong>Series Sentinel-2 L2A</strong></td><td>Element84 Earth Search STAC (<code>19HCD</code> + <code>19HCC</code>)</td><td>🟢 <strong>Datos reales en vivo</strong> (7 bandas + chips PNG)</td></tr>
            <tr><td><strong>Red fluvial RM (51 cauces)</strong></td><td>OpenStreetMap (Overpass API)</td><td>🟢 <strong>Datos reales en vivo</strong></td></tr>
            <tr><td><strong>Polígonos de Reservorios</strong></td><td><code>data/water_reservoirs.geojson</code> (Batuco, El Yeso, Cruces)</td><td>🟢 <strong>Activo</strong> (cuerpos abiertos con píxeles puros de agua)</td></tr>
            <tr><td><strong>Prensa y Reportes</strong></td><td>Hemeroteca verificada (<code>200</code> vs <code>403</code>) + <code>POST /api/reports</code></td><td>🟢 <strong>Activo</strong> (escapado anti-XSS, rate-limit y escritura atómica)</td></tr>
            <tr><td><strong>Sondas IoT Abiertas</strong></td><td><code>POST /api/telemetry/ingest</code> (OGC SensorThings · ESP32/Mayfly)</td><td>🟢 <strong>API activa</strong> (1 estación demo; lista para hardware real)</td></tr>
            <tr><td><strong>Hidrología DGA (SNIA)</strong></td><td><code>scripts/sync_dga.py</code> (BNA <code>05722002-3</code>, <code>05720001-4</code>)</td><td>🟡 <strong>Conector listo</strong> (caudal referencial; ingiere CSV en <code>raw_dga/</code>)</td></tr>
            <tr><td><strong>Fiscalización SMA / SNIFA</strong></td><td><code>scripts/sync_sma_snifa.py</code> + enlaces a SNIFA</td><td>🟡 <strong>Contexto listo</strong> (2 puntos con enlace SNIFA; acepta CSV)</td></tr>
            <tr><td><strong>Geoquímica PHREEQC</strong></td><td><code>scripts/generate_geochem_lookup.py</code> (USGS)</td><td>🟡 <strong>Curvas referenciales</strong> (calibrables con química DGA/ETFA)</td></tr>
            <tr><td><strong>Expansión Batch (Hoja de Ruta)</strong></td><td><code>ACOLITE</code>, <code>C2RCC</code>, <code>pysheds</code> (D8), <code>TiTiler</code>, <code>wqchartpy</code> (Piper/Stiff)</td><td>⚪ <strong>Conectores listos / fase de escalamiento</strong> (0 peso en el servidor web)</td></tr>
          </tbody>
        </table>
      </div>

      <h4 class="paper-h4">2.2 Bandas Sentinel-2 MSI y auditoría radiométrica empírica</h4>
      <div class="paper-formula">
        <strong>Conversión DN → Reflectancia en Element84 <code>sentinel-cogs</code> (verificada empíricamente):</strong>
        <div class="math-block">${tex('\\rho(\\lambda) = \\mathrm{DN}(\\lambda)\\times 10^{-4}')}</div>
        <span>Aunque el metadato STAC PB 05.13 lista <code>offset = -0.1</code>, la inspección directa del GeoTIFF <code>B04.tif</code> de Element84 confirmó percentiles <code>p1=386</code>, <code>p50=1051</code>, <code>p95=1625 DN</code> (el bucket COG ya normaliza el offset PB04+). Se excluyen ventanas con <code>&gt;55%</code> nube/sombra (<code>SCL ∈ {0,1,3,8,9,10}</code>) o <code>&gt;50%</code> nieve (<code>SCL = 11</code>) para evitar falsos positivos andinos.</span>
      </div>

      <div class="paper-table-wrap">
        <table class="paper-table">
          <thead>
            <tr><th>Banda</th><th>λ (nm)</th><th>Res.</th><th>Qué fenómeno físico / proxy captura</th></tr>
          </thead>
          <tbody>
            <tr><td><strong>B02</strong> Azul</td><td>490</td><td>10 m</td><td>Penetra agua clara; absorbido por óxidos férricos y CDOM.</td></tr>
            <tr><td><strong>B03</strong> Verde</td><td>560</td><td>10 m</td><td>Base de máscara de agua (NDWI) y referencia cromática.</td></tr>
            <tr><td><strong>B04</strong> Rojo</td><td>665</td><td>10 m</td><td>Dispersión por sólidos finos, arcillas, relaves y turbidez (NDTI / TSM).</td></tr>
            <tr><td><strong>B05</strong> Red-Edge</td><td>705</td><td>20 m</td><td>Pico espectral de clorofila-a en embalses y humedales (NDCI).</td></tr>
            <tr><td><strong>B08</strong> NIR</td><td>842</td><td>10 m</td><td>Absorbido por agua pura; separa agua de vegetación/ribera.</td></tr>
            <tr><td><strong>B11–B12</strong> SWIR</td><td>1610–2190</td><td>20 m</td><td>Separación estricta agua/suelo y absorción de arcillas (B11/B12).</td></tr>
          </tbody>
        </table>
      </div>

      <h4 class="paper-h4">2.3 Formulaciones Matemáticas</h4>
      <div class="paper-formula">
        <strong>1) Turbidez Óptica — NDTI (Lacaux et al., 2007):</strong>
        <div class="math-block">${tex('\\mathrm{NDTI} = \\frac{\\rho_{\\mathrm{B04}} - \\rho_{\\mathrm{B03}}}{\\rho_{\\mathrm{B04}} + \\rho_{\\mathrm{B03}}}')}</div>
      </div>

      <div class="paper-formula">
        <strong>2) Sólidos Suspendidos Relativos — TSM (Nechad, Ruddick &amp; Park, 2010):</strong>
        <div class="math-block">${tex('\\mathrm{TSM}\\;[\\mathrm{mg\\,L^{-1}}] = \\frac{A_\\rho \\cdot \\rho_{w}(665)}{1 - \\frac{\\rho_{w}(665)}{C_\\rho}}, \\quad A_\\rho = 355.85,\\; C_\\rho = 0.1728')}</div>
        <span><em>Advertencia:</em> Sobre L2A terrestre (Sen2Cor) sin corrección de brillo especular (<code>ACOLITE/DSF</code>), opera como <strong>proxy relativo sin calibración in situ</strong>. Si ${tex('\\rho_{\\mathrm{B04}} \\ge 0.145', false)}, la app reporta <em>Saturado (píxel mixto)</em> en vez de un techo artificial.</span>
      </div>

      <div class="paper-formula">
        <strong>3) Color Forel-Ule 1–21 (Novoa et al., 2013; van der Woerd &amp; Wernand, 2015):</strong>
        <div class="math-block">${tex('\\alpha = \\operatorname{atan2}\\!\\left(y - \\tfrac{1}{3},\\; x - \\tfrac{1}{3}\\right) \\pmod{360^\\circ}')}</div>
      </div>

      <div class="paper-formula">
        <strong>4) Proxies Mineralógicos y Bio-Ópticos:</strong>
        <div class="math-block">${tex('I_{\\mathrm{Fe}} = \\frac{\\rho_{\\mathrm{B04}}}{\\rho_{\\mathrm{B02}}}, \\qquad I_{\\mathrm{Clay}} = \\frac{\\rho_{\\mathrm{B11}}}{\\rho_{\\mathrm{B12}}}, \\qquad \\mathrm{CDOM} = \\frac{\\rho_{\\mathrm{B03}}}{\\rho_{\\mathrm{B02}}}')}</div>
        <div class="math-block">${tex('\\mathrm{NDCI} = \\frac{\\rho_{\\mathrm{B05}} - \\rho_{\\mathrm{B04}}}{\\rho_{\\mathrm{B05}} + \\rho_{\\mathrm{B04}}} \\quad \\text{(Mishra \\& Mishra, 2012)}')}</div>
      </div>

      <div class="paper-formula">
        <strong>5) Simulador Agrícola y Humedales de Depuración (NbS):</strong>
        <div class="math-block">${tex('Y_{\\mathrm{rel}} = 100 - b\\,(\\mathrm{CE} - a) \\quad \\text{(Maas–Hoffman / FAO-29)}')}</div>
        <div class="math-block">${tex('R_{\\mathrm{NbS}} = R_{\\max}\\left(1 - e^{-k\\,A}\\right) \\quad \\text{(Cinética } k\\text{–}C^*\\text{, Kadlec \\& Wallace)}')}</div>
        <span>Evaluado contra umbrales referenciales <strong>NCh 1333</strong> y curvas de mezcla <strong>PHREEQC</strong>; costos expresados como rango honesto ${tex('\\pm 35\\%', false)}.</span>
      </div>

      <!-- R. RESULTADOS DINÁMICOS -->
      <h3 class="paper-h3">3. Resultados en Vivo: Río Mapocho (Sincronizados desde /api/water/rois)</h3>
      <p class="paper-p">
        Tabla generada automáticamente sin desfase numérico. Reporta ${tex('\\Delta\\text{-NDTI}', false)} junto al número de pasadas base (${tex('n', false)} en noviembre); con ${tex('n \\le 4', false)} no se declara significancia estadística clásica.
      </p>
      <div class="paper-table-wrap">
        <table class="paper-table">
          <thead>
            <tr><th>Estación</th><th>km</th><th>Fecha</th><th>NDTI (Δ, n)</th><th>TSM rel.</th><th>${tex('I_{\\mathrm{Fe}}', false)}</th></tr>
          </thead>
          <tbody>${dynamicRows}</tbody>
        </table>
      </div>

      <!-- MANUAL VISUAL -->
      <h3 class="paper-h3">4. Manual Visual: Cómo leer cada pantalla de la App</h3>

      <figure class="paper-figure">
        <img src="./data/docs/fig1_mapa_rm_corral_quemado.png" alt="Vista general Mapa RM y Observatorio Flotante en Corral Quemado" />
        <figcaption><strong>Figura 1 — Red Hidrográfica RM (51 cauces) y Observatorio Flotante:</strong> Menú izquierdo fijo con selector multi-cuenca y 4 pestañas. En el mapa, partículas animadas siguen el cauce junto a reservorios y marcadores por tipo de evidencia.</figcaption>
      </figure>

      <figure class="paper-figure">
        <img src="./data/docs/fig2_lente_temporal_corregido.png" alt="Lente temporal corregido en MAP-2 Corral Quemado 2026-12-03" />
        <figcaption><strong>Figura 2 — Lente Temporal Auditado (MAP-2 Corral Quemado, 2026-12-03):</strong> Con <em>"Solo despejadas (4/7)"</em> activo, el chip Sentinel-2 real (RGB/NDTI) se contrasta con el cuerpo de agua proxy (<code>FUI 15/21</code>, <code>TSM ~32 mg/L</code>, <code>B04/B02 = 1.77x</code>, <code>B11/B12 = 1.52x</code>) y su firma espectral de 7 bandas.</figcaption>
      </figure>

      <figure class="paper-figure">
        <img src="./data/docs/fig3_simulador_phreeqc_nbs.png" alt="Simulador de vertidos con NCh 1333, geoquímica PHREEQC y Humedal NbS" />
        <figcaption><strong>Figura 3 — Simulador de Vertidos, Costos Agrícolas y Humedal NbS:</strong> Al activar el biofiltro verde en el cauce, la pluma aguas abajo se atenúa (-56.2% de carga estimada), actualiza el semáforo NCh 1333 y muestra el rango de ahorro agrícola evitado (±35%).</figcaption>
      </figure>

      <div class="paper-formula">
        <strong>Leyenda de Marcadores en el Mapa:</strong><br/>
        • <strong>Azul / Amarillo / Rojo:</strong> 🛰️ Estación satelital (color por NDTI) · <strong>Gris punteado:</strong> sin observación válida.<br/>
        • <strong>Verde:</strong> 🟢 Estación DGA · <strong>Morado:</strong> 🟣 Referencia SMA / SNIFA · <strong>Turquesa:</strong> 📡 Sonda comunitaria IoT.<br/>
        • <strong>Celeste:</strong> 📸 Reporte ciudadano · <strong>Polígono azul:</strong> 🟦 Reservorio/humedal abierto (píxeles puros).
      </div>

      <!-- D. DISCUSIÓN -->
      <h3 class="paper-h3">5. Discusión: Brecha Orbital (14–22 Dic) y Límites Epistemológicos</h3>
      <p class="paper-p">
        La auditoría directa de Element84 y Planetary Computer verificó que entre el <strong>14 y el 22 de diciembre de 2026</strong> no hubo ninguna pasada óptica pública despejada sobre el Mapocho: el <code>12-15</code> (<code>R053</code>) cayó en borde de órbita (<code>80.4% nodata</code>), el <code>12-18</code> (<code>R096</code>) presentó <strong>98.7% nubes</strong> y la próxima pasada completa de <code>R096</code> ocurre el <code>2026-12-23 (~14:37 UTC)</code>.
      </p>
      <p class="paper-p">
        <strong>Límite fundamental:</strong> Ningún satélite óptico mide metales disueltos incoloros (As, Pb, Hg, Cu disuelto), pH ni coliformes fecales, y en ríos de 6–15 m el píxel de 10 m incluye ribera. Por ello <em>Agua y Territorios</em> no reemplaza laboratorios acreditados (INN/ETFA), sino que articula detección óptica temprana con evidencia pública (DGA/SMA), reportes ciudadanos y sondas comunitarias abiertas.
      </p>

      <!-- 6. REFERENCIAS -->
      <h3 class="paper-h3">6. Referencias Bibliográficas</h3>
      <ol class="paper-refs">
        <li>Ayers, R. S., &amp; Westcot, D. W. (1985). <em>Water quality for agriculture</em>. FAO Irrigation and Drainage Paper 29 Rev. 1, Rome.</li>
        <li>Kadlec, R. H., &amp; Wallace, S. D. (2009). <em>Treatment Wetlands</em> (2nd ed.). CRC Press, Boca Raton, FL.</li>
        <li>Lacaux, J. P., Tourre, Y. M., Vignolles, C., Ndione, J. A., &amp; Lafaye, M. (2007). Classification of ponds from high-spatial resolution remote sensing: Application to Rift Valley Fever epidemics in Senegal. <em>Remote Sensing of Environment</em>, 106(1), 66–74.</li>
        <li>Maas, E. V., &amp; Hoffman, G. J. (1977). Crop salt tolerance — Current assessment. <em>Journal of the Irrigation and Drainage Division (ASCE)</em>, 103(2), 115–134.</li>
        <li>Mishra, S., &amp; Mishra, D. R. (2012). Normalized difference chlorophyll index: A novel model for remote estimation of chlorophyll-a concentration in turbid productive waters. <em>Remote Sensing of Environment</em>, 117, 394–406.</li>
        <li>Nechad, B., Ruddick, K. G., &amp; Park, Y. (2010). Calibration and validation of a generic multisensor algorithm for mapping of total suspended matter in turbid waters. <em>Remote Sensing of Environment</em>, 114(4), 854–866.</li>
        <li>Novoa, S., Wernand, M. R., &amp; van der Woerd, H. J. (2013). The Forel-Ule scale revisited spectrally: Preparation protocol, transmission measurements and chromaticity. <em>Journal of the European Optical Society</em>, 8, 13057.</li>
        <li>van der Woerd, H. J., &amp; Wernand, M. R. (2015). True colour classification of natural waters with medium-spectral resolution satellites: SeaWiFS, MODIS, MERIS and OLCI. <em>Sensors</em>, 15(10), 25663–25680.</li>
      </ol>
    `;

    if (window.AguaMap?.openFullPage) {
      window.AguaMap.openFullPage(
        '📄 Paper IMRaD v0.5 · Manual para Todo Público',
        'Agua y Territorios — Ciencia, Metodología y Guía de Uso',
        html,
        {
          document: 'Agua y Territorios — Paper IMRaD + Manual v0.5',
          author: 'Daniel Santander',
          updated_utc: new Date().toISOString(),
        }
      );
    }
  }

  window.SciencePaper = {
    open: renderSciencePaper,
  };
})();
