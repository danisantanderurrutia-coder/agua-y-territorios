#!/usr/bin/env python3
"""
Extractor de Red Hidrográfica D8 para nuevas cuencas (Agua y Territorios)
Usa pysheds/pysheds sobre un DEM abierto (HydroSHEDS o Copernicus DEM 30m)
para generar data/basins/<basin_id>_axis.geojson sin vértices manuales.

Uso:
  pip install pysheds
  python3 scripts/extract_river_d8.py --dem /ruta/dem_cuenca.tif --basin aconcagua --threshold 2000
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser(description="Extrae red de drenaje D8 desde un DEM usando pysheds.")
    parser.add_argument("--dem", required=True, help="Ruta al archivo DEM GeoTIFF (EPSG:4326)")
    parser.add_argument("--basin", required=True, help="ID de la cuenca (ej: mapocho, aconcagua, cruces)")
    parser.add_argument("--threshold", type=int, default=2000, help="Umbral de acumulación de celdas para red fluvial")
    args = parser.parse_args()

    try:
        from pysheds.grid import Grid
    except ImportError as exc:
        raise SystemExit("Falta instalar pysheds: pip install pysheds") from exc

    dem_path = Path(args.dem)
    if not dem_path.exists():
        raise SystemExit(f"No se encontró el DEM: {dem_path}")

    print(f"[pysheds] Cargando DEM {dem_path}...", flush=True)
    grid = Grid.from_raster(str(dem_path))
    dem = grid.read_raster(str(dem_path))

    pit_filled = grid.fill_pits(dem)
    flooded = grid.fill_depressions(pit_filled)
    inflated = grid.resolve_flats(flooded)

    dirmap = (64, 128, 1, 2, 4, 8, 16, 32)
    fdir = grid.flowdir(inflated, dirmap=dirmap)
    acc = grid.accumulation(fdir, dirmap=dirmap)

    branches = grid.extract_river_network(fdir, acc > args.threshold, dirmap=dirmap)
    out_path = Path(__file__).resolve().parent.parent / "data" / "basins" / f"{args.basin}_axis.geojson"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(branches, indent=2), encoding="utf-8")
    print(f"[pysheds] Red D8 exportada ({len(branches.get('features', []))} segmentos) -> {out_path}")


if __name__ == "__main__":
    main()
