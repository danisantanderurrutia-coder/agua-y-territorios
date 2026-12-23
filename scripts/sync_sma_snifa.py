#!/usr/bin/env python3
"""
Ingesta de Datos Abiertos SMA / SNIFA (RILes DS 90 y Seguimiento Ambiental) — Agua y Territorios
Coloca descargas CSV públicas de https://snifa.sma.gob.cl/ en data/raw_sma/
(columnas esperadas: nombre, lat, lon, categoria, instrumento, url_snifa)
y ejecuta este script para actualizar data/sma_points.geojson.
"""
from __future__ import annotations

import csv
import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw_sma"
OUT_FILE = ROOT / "data" / "sma_points.geojson"


def main() -> None:
    doc = json.loads(OUT_FILE.read_text(encoding="utf-8")) if OUT_FILE.exists() else {"type": "FeatureCollection", "features": []}
    if not RAW_DIR.exists():
        print(f"[SMA] No existe {RAW_DIR}; se conservan {len(doc.get('features', []))} puntos de referencia.")
        return

    added = 0
    for csv_path in sorted(RAW_DIR.glob("*.csv")):
        with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                try:
                    lat = float(row["lat"].replace(",", "."))
                    lon = float(row["lon"].replace(",", "."))
                except (KeyError, ValueError):
                    continue
                doc["features"].append({
                    "type": "Feature",
                    "properties": {
                        "id": f"SMA-{added + 1}",
                        "name": row.get("nombre", "Unidad Fiscalizable SMA").strip(),
                        "category": row.get("categoria", "Seguimiento Ambiental / DS 90").strip(),
                        "instrument": row.get("instrumento", "RCA / Norma de Emisión").strip(),
                        "snifa_url": row.get("url_snifa", "https://snifa.sma.gob.cl/").strip(),
                        "epistemology_badge": "🟣 Registro Público SMA / SNIFA (Ingerido CSV)",
                    },
                    "geometry": {"type": "Point", "coordinates": [lon, lat]},
                })
                added += 1

    doc.setdefault("metadata", {})["synced_utc"] = datetime.now(timezone.utc).isoformat()
    OUT_FILE.write_text(json.dumps(doc, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"[SMA] Sincronización completa (+{added} registros desde CSV) -> {OUT_FILE}")


if __name__ == "__main__":
    main()
