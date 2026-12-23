# Agua y Territorios

Observatorio abierto y gratuito de **ciencia ciudadana y monitoreo satelital de cuerpos de agua** (ríos, esteros, humedales y embalses en Chile). Creado por **Daniel Santander**.

## Arranque rápido
```bash
npm start
# Portada y acceso a documentación: http://127.0.0.1:7782/landing
# Visor satelital y simulador:       http://127.0.0.1:7782/
# Paper IMRaD directo:               http://127.0.0.1:7782/?view=ciencia
# Hemeroteca directa:                http://127.0.0.1:7782/?view=prensa
```

## Pruebas automáticas
```bash
npm test
```

## Capacidades principales
- **Red Hidrográfica RM + Multi-Cuenca:** 51 cauces reales de la Región Metropolitana (OpenStreetMap), 8 estaciones mapeadas del Río Mapocho, polígonos de reservorios (*Batuco, El Yeso, Río Cruces*) y selector multi-cuenca (*Mapocho, Aconcagua, Cruces*).
- **Observatorio Flotante del Cuerpo de Agua:** Contraste temporal lado a lado entre chip real Sentinel-2 L2A (`RGB`/`NDTI`, 7 bandas `B02–B12` con radiometría verificada) y cuerpo de agua reactivo (`Forel-Ule 1–21`, `TSM Nechad`, `B04/B02`, `B11/B12`, `NDCI`, `CDOM`).
- **Paper IMRaD + Manual para Todo Público (`📄 Ciencia`) y Hemeroteca (`📰 Prensa`):** Vistas editoriales a pantalla completa fuera del modo satelital con fórmulas en LaTeX (KaTeX), capturas reales y exportación `Imprimir / PDF`.
- **Simulador de Vertidos, Costos Agrícolas y Humedales NbS:** 6 tipos de vertido 1D, semáforo normativo **NCh 1333**, curvas geoquímicas referenciales **PHREEQC**, pérdidas Maas–Hoffman (`±35%`) y depuración por humedales construidos ($k\text{–}C^*$).
- **Conectores Abiertos (`scripts/` y `/api/*`):** Sentinel-2 STAC/COG, DGA SNIA (`sync_dga.py`), SMA SNIFA (`sync_sma_snifa.py`), telemetría IoT comunitaria (`POST /api/telemetry/ingest` compatible OGC SensorThings / ESP32 / EnviroDIY), `pysheds`, `ACOLITE` y `TiTiler`.

## Honestidad Epistemológica
Ningún satélite óptico mide metales pesados disueltos incoloros, pH ni coliformes fecales. La plataforma separa explícitamente observaciones satelitales ópticas, registros instrumentales públicos (DGA/SMA), reportes ciudadanos, sondas comunitarias IoT y simulaciones exploratorias.
