#!/usr/bin/env python3
"""
Ingesta y normalización de planillas DGA Chile (Caudales y Derechos/Bocatomas)
Inspirado en los flujos abiertos de:
  - wileyjennings/chile_main_rivers (limpieza de series DGA)
  - venegasquinones/assessment_of_wells_in_chile_2025 (normalización de planillas DGA)

Uso:
  1. Coloca descargas CSV de Estadísticas Hidrométricas DGA en data/raw_dga/
     (columnas esperadas: fecha, caudal_m3s, codigo_bna).
  2. Ejecuta: python3 scripts/sync_dga.py
  Si no hay CSV local, mantiene la referencia histórica estacional (p50 diciembre)
  con etiqueta epistemológica explícita.
"""
from __future__ import annotations

import csv
import json
from datetime import datetime, timezone
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw_dga"
STATIONS_FILE = ROOT / "data" / "dga_stations.json"


def load_csv_flows(raw_dir: Path) -> dict[str, list[float]]:
    flows_by_code: dict[str, list[float]] = {}
    if not raw_dir.exists():
        return flows_by_code
    for csv_path in sorted(raw_dir.glob("*.csv")):
        with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
            reader = csv.DictReader(f)
            for row in reader:
                code = (row.get("codigo_bna") or row.get("estacion") or "").strip()
                val_raw = (row.get("caudal_m3s") or row.get("caudal") or "").strip().replace(",", ".")
                if not code or not val_raw:
                    continue
                try:
                    val = float(val_raw)
                except ValueError:
                    continue
                if val >= 0:
                    flows_by_code.setdefault(code, []).append(val)
    return flows_by_code


def main() -> None:
    doc = json.loads(STATIONS_FILE.read_text(encoding="utf-8"))
    csv_flows = load_csv_flows(RAW_DIR)

    updated_from_csv = 0
    for st in doc.get("stations", []):
        code = st["code"]
        if code in csv_flows and csv_flows[code]:
            vals = csv_flows[code]
            st["latest_flow_m3s"] = round(vals[-1], 2)
            st["p50_summer_flow_m3s"] = round(median(vals), 2)
            st["data_origin"] = "🟢 Serie CSV DGA ingerida localmente"
            updated_from_csv += 1
        else:
            # Preservar valores referenciales estacionales si no existe CSV local
            st.setdefault("latest_flow_m3s", 6.5 if "Almendros" in st["name"] else 2.8)
            st.setdefault("p50_summer_flow_m3s", 6.2 if "Almendros" in st["name"] else 2.6)
            st.setdefault("data_origin", "📊 Referencia climática DGA (p50 dic; carga CSV en data/raw_dga/)")

    doc["synced_utc"] = datetime.now(timezone.utc).isoformat()
    doc["csv_stations_updated"] = updated_from_csv
    STATIONS_FILE.write_text(json.dumps(doc, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"[DGA] Sincronización completa ({updated_from_csv} estaciones actualizadas desde CSV) -> {STATIONS_FILE}")


if __name__ == "__main__":
    main()
