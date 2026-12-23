#!/usr/bin/env python3
"""
Procesador de Eventos Críticos con ACOLITE (Dark Spectrum Fitting) — Agua y Territorios
Usa acolite/acolite sobre escenas Sentinel-2 L1C para corrección atmosférica acuática
de alta precisión (eliminando reflejo especular y aerosoles andinos) y genera productos
calibrados tur_nechad2016 (Turbidez FNU) y spm_nechad2016 (Sólidos Suspendidos mg/L).

Uso:
  git clone https://github.com/acolite/acolite.git
  PYTHONPATH=/ruta/acolite python3 scripts/run_acolite_event.py \
      --input /ruta/S2A_MSIL1C_...SAFE \
      --bbox -33.43,-70.65,-33.12,-70.24 \
      --output data/acolite_out
"""
from __future__ import annotations

import argparse
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser(description="Corrección atmosférica acuática ACOLITE para eventos críticos.")
    parser.add_argument("--input", required=True, help="Carpeta .SAFE Sentinel-2 L1C")
    parser.add_argument("--bbox", default="-33.43,-70.65,-33.12,-70.24", help="south,west,north,east en WGS84")
    parser.add_argument("--output", default="data/acolite_out", help="Directorio de salida GeoTIFF/COG")
    args = parser.parse_args()

    try:
        import acolite as ac
    except ImportError as exc:
        raise SystemExit(
            "ACOLITE no está en PYTHONPATH. Clona https://github.com/acolite/acolite y ejecuta con PYTHONPATH=/ruta/acolite"
        ) from exc

    limit = [float(x) for x in args.bbox.split(",")]
    out_dir = Path(args.output)
    out_dir.mkdir(parents=True, exist_ok=True)

    settings = {
        "inputfile": args.input,
        "output": str(out_dir),
        "limit": limit,  # [south, west, north, east]
        "s2_target_res": 10,
        "dsf_residual_glint_correction": True,
        "l2w_parameters": ["tur_nechad2016", "spm_nechad2016", "rhow_492", "rhow_560", "rhow_665"],
        "l2w_export_geotiff": True,
    }

    print(f"[ACOLITE] Procesando {args.input} -> {out_dir} (DSF + glint correction)...", flush=True)
    ac.acolite.acolite_run(settings=settings)
    print(f"[ACOLITE] Listo. GeoTIFFs generados en {out_dir} (servibles directo vía TiTiler).")


if __name__ == "__main__":
    main()
