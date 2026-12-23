# Agua y Territorios

Observatorio abierto y gratuito de **ciencia ciudadana y monitoreo satelital de cuerpos de agua**, actualmente enfocado en la **Cuenca del Río Mapocho** (Región Metropolitana, Chile). Creado por **Daniel Santander**.

- **Portal público (GitHub Pages):** https://danisantanderurrutia-coder.github.io/agua-y-territorios/
- **Licencia:** Código bajo **MIT** · Paper metodológico, figuras y datos curados bajo **CC BY 4.0** (ver [`LICENSE`](./LICENSE)).

---

## Arranque local rápido
```bash
npm start
# Portada y formulario de reporte ciudadano: http://127.0.0.1:7782/
# Visor satelital y simulador (2 pestañas):  http://127.0.0.1:7782/app.html
# Paper metodológico IMRaD y manual:         http://127.0.0.1:7782/ciencia.html
# Hemeroteca y comentarios comunitarios:     http://127.0.0.1:7782/prensa.html
```

## Pruebas automáticas y actualización satelital
```bash
npm test          # 8 pruebas unitarias y de seguridad (Node nativo, 0 dependencias)
npm run sync:s2   # Actualiza la serie Sentinel-2 L2A (órbita R096) vía Element84 STAC
```

## Arquitectura y capacidades (v1.0)
- **Portada minimalista + Reporte en Terreno (`index.html`):** Acceso directo al visor, documentación, hemeroteca y formulario de reporte ciudadano georreferenciado con atajos del Río Mapocho y GPS.
- **Visor Satelital y Simulador (`app.html`):** Interfaz en tema claro blanco/azul con dos pestañas operativas (**Mapa** y **Simulador**), 51 cauces reales de la Región Metropolitana (OpenStreetMap), 8 estaciones satelitales del Río Mapocho (`MAP-1` a `MAP-8`), reservorios abiertos de referencia (*Batuco* y *El Yeso*), puntos DGA/SMA, reportes ciudadanos sobre el mapa con comentarios comunitarios y **Observatorio Flotante del Cuerpo de Agua** (chip real Sentinel-2 `RGB`/`NDTI` + cuerpo de agua reactivo `Forel-Ule 1–21`, `TSM Nechad`, `B04/B02`, `B11/B12`, `NDCI`, `CDOM`).
- **Simulador de Vertidos, Costos Agrícolas y Humedales NbS:** 6 tipos de vertido 1D, tiempos de llegada a bocatomas, semáforo normativo **NCh 1333**, curvas geoquímicas referenciales **PHREEQC**, pérdidas agrícolas Maas–Hoffman (`±35%`) y remoción por humedales construidos ($k\text{–}C^*$).
- **Documentación Académica (`ciencia.html`) y Hemeroteca (`prensa.html`):** Páginas independientes con estética editorial académica, ecuaciones en LaTeX (KaTeX), tabla dinámica de resultados sin drift, capturas reales, exportación `Imprimir / PDF`, verificación HTTP de prensa y comentarios comunitarios en reportes y noticias.
- **Modo dual local + GitHub Pages:** En ejecución local persiste reportes y comentarios en disco vía `server.cjs` (con validación estricta y protección anti-XSS/CSRF); en GitHub Pages `js/engines/static-api-shim.js` sirve los datasets estáticos, consulta Element84 STAC directamente y guarda aportes locales en `localStorage`.

## Honestidad Epistemológica
Ningún satélite óptico mide metales pesados disueltos incoloros, pH ni coliformes fecales. La plataforma separa explícitamente observaciones satelitales ópticas, registros instrumentales públicos (DGA/SMA), reportes ciudadanos (incluidos los 3 registros semilla de demostración), sondas comunitarias IoT y simulaciones exploratorias.
