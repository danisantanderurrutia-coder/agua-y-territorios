#!/usr/bin/env python3
"""
PoC Real Sentinel-2 L2A (STAC + COG) — Cuenca Río Mapocho (Agua y Territorios)
1. Consulta Element84 Earth Search v1 para MGRS-19HCD con cobertura real (nodata < 40%)
   y nubosidad hasta 90% (permite detectar valles despejados aunque haya nubes en cumbres).
2. Muestrea COGs (B02, B03, B04, SCL) en los 4 ROIs del Mapocho.
3. Compara la pasada válida más reciente de diciembre vs. línea base de noviembre.
4. Actualiza data/mapocho_rois.geojson con mediciones reales.
"""
from __future__ import annotations

import json
import math
import os
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
import numpy as np
import rasterio
from rasterio.warp import transform
from rasterio.windows import Window

os.environ["GDAL_DISABLE_READDIR_ON_OPEN"] = "EMPTY_DIR"
os.environ["CPL_VSIL_CURL_ALLOWED_EXTENSIONS"] = ".tif,.TIF"

STAC_URL = "https://earth-search.aws.element84.com/v1/search"
BBOX_MAPOCHO = [-70.65, -33.43, -70.24, -33.12]
ROOT = Path(__file__).resolve().parent.parent
ROIS_FILE = ROOT / "data" / "mapocho_rois.geojson"
PASSES_FILE = ROOT / "data" / "mapocho_passes.json"

# Clases SCL a descartar: 0=nodata, 1=saturado, 3=sombra nube, 8/9/10=nubes, 11=nieve
BAD_SCL = {0, 1, 3, 8, 9, 10, 11}


def query_stac_window(start_iso: str, end_iso: str, max_cloud: float = 90.0) -> list[dict]:
    payload = {
        "collections": ["sentinel-2-l2a"],
        "bbox": BBOX_MAPOCHO,
        "datetime": f"{start_iso}T00:00:00Z/{end_iso}T23:59:59Z",
        "limit": 40,
        "query": {
            "eo:cloud_cover": {"lt": max_cloud},
            "s2:nodata_pixel_percentage": {"lt": 40},
            "grid:code": {"eq": "MGRS-19HCD"},
        },
    }
    req = urllib.request.Request(
        STAC_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        feats = json.loads(resp.read().decode("utf-8")).get("features", [])
    items = []
    for f in feats:
        props = f.get("properties", {})
        assets = f.get("assets", {})
        items.append({
            "id": f.get("id"),
            "datetime": props.get("datetime"),
            "cloud_cover": props.get("eo:cloud_cover"),
            "nodata_pct": props.get("s2:nodata_pixel_percentage"),
            "mgrs_tile": props.get("grid:code"),
            "assets_cog": {
                "B02": assets.get("blue", {}).get("href"),
                "B03": assets.get("green", {}).get("href"),
                "B04": assets.get("red", {}).get("href"),
                "SCL": assets.get("scl", {}).get("href"),
            },
        })
    items.sort(key=lambda x: x["datetime"] or "")
    return items


def tsm_nechad_b04(r04_median: float) -> float:
    """
    Nechad, Ruddick & Park (2010), Remote Sensing of Environment 114(4):854-866.
    Calibración genérica para banda roja 665 nm (Sentinel-2 MSI B04):
      A_rho = 355.85 g/m3 (mg/L), C_rho = 0.1728 (asíntota adimensional).
    """
    rho = max(0.001, min(0.165, r04_median))
    a_rho = 355.85
    c_rho = 0.1728
    return round((a_rho * rho) / (1.0 - (rho / c_rho)), 1)


# Tabla oficial de 21 ángulos de tono Forel-Ule (α en grados, Novoa et al. 2013; van der Woerd & Wernand 2015)
FUI_HUE_ANGLES = [
    229.5330, 224.8037, 217.1473, 202.8305, 178.7020, 147.4148, 118.5208,
    99.5371,  88.5017,  78.1648,  70.9617,  64.9378,  59.4234,  53.4431,
    47.8847,  42.3707,  37.1698,  32.6477,  28.2408,  24.4487,  21.0471,
]


def forel_ule_from_rgb(b02: float, b03: float, b04: float) -> int:
    """Convierte reflectancias Sentinel-2 (B02, B03, B04) a clase Forel-Ule (1–21) vía CIE-XYZ."""
    x = 12.040 * b02 + 53.696 * b03 + 32.087 * b04
    y = 23.122 * b02 + 65.702 * b03 + 16.808 * b04
    z = 61.055 * b02 + 1.778 * b03 + 0.015 * b04
    s = x + y + z
    if s <= 0:
        return 10
    xw, yw = x / s - 1 / 3, y / s - 1 / 3
    alpha = (math.degrees(math.atan2(yw, xw)) + 360.0) % 360.0
    # Emparejar con la clase más cercana de la tabla oficial de 21 ángulos
    best_idx = min(range(len(FUI_HUE_ANGLES)), key=lambda i: abs(FUI_HUE_ANGLES[i] - alpha))
    return best_idx + 1


def sample_band(url: str, coords: list[tuple[float, float]], half: int = 2) -> list[np.ndarray | None]:
    out: list[np.ndarray | None] = [None] * len(coords)
    if not url:
        return out
    with rasterio.open(url) as src:
        xs, ys = transform("EPSG:4326", src.crs, [c[0] for c in coords], [c[1] for c in coords])
        for i, (x, y) in enumerate(zip(xs, ys)):
            row, col = src.index(x, y)
            if half <= row < src.height - half and half <= col < src.width - half:
                out[i] = src.read(1, window=Window(col - half, row - half, 2 * half + 1, 2 * half + 1)).astype(np.float32)
    return out


def main() -> None:
    print("[STAC] Buscando pasadas MGRS-19HCD con cobertura completa (Nov-Dic 2026)...", flush=True)
    items = query_stac_window("2026-11-01", "2026-12-22", max_cloud=90.0)
    print(f"[STAC] Encontradas {len(items)} pasadas con nodata < 40%:", flush=True)
    for it in items:
        print(f"  {it['datetime'][:10]} | cloud={it['cloud_cover']:.1f}% | nodata={it['nodata_pct']:.1f}% | {it['id']}", flush=True)

    # Guardar lista actualizada
    PASSES_FILE.write_text(json.dumps({
        "source": "Element84 Earth Search v1 (MGRS-19HCD full-swath)",
        "generated_utc": datetime.now(timezone.utc).isoformat(),
        "count": len(items),
        "passes": items,
    }, indent=2, ensure_ascii=False), encoding="utf-8")

    # Seleccionar hasta 3 pasadas limpias de noviembre (base) y hasta 3 pasadas de diciembre (post)
    nov_passes = [p for p in items if p["datetime"][:7] == "2026-11" and (p["cloud_cover"] or 100) < 15][-3:]
    dec_passes = [p for p in items if p["datetime"][:7] == "2026-12"][-3:]
    selected = nov_passes + dec_passes
    if not dec_passes:
        print("[WARN] No se encontraron pasadas full-swath en diciembre 2026.", flush=True)
        return

    rois_doc = json.loads(ROIS_FILE.read_text(encoding="utf-8"))
    features = rois_doc["features"]
    coords = [tuple(f["geometry"]["coordinates"]) for f in features]

    pre_ndti: list[list[float]] = [[] for _ in features]
    post_by_roi: list[dict | None] = [None] * len(features)

    for p in selected:
        d = p["datetime"][:10]
        is_dec = d.startswith("2026-12")
        cogs = p["assets_cog"]
        print(f"[COG] Muestreando {d} ({p['id']})...", flush=True)
        b02_l = sample_band(cogs["B02"], coords)
        b03_l = sample_band(cogs["B03"], coords)
        b04_l = sample_band(cogs["B04"], coords)
        scl_l = sample_band(cogs["SCL"], coords, half=1)

        for i in range(len(features)):
            b02, b03, b04, scl = b02_l[i], b03_l[i], b04_l[i], scl_l[i]
            if b02 is None or b03 is None or b04 is None:
                continue
            if scl is not None and np.mean(np.isin(scl, list(BAD_SCL))) > 0.5:
                continue
            valid = (b02 > 0) & (b03 > 0) & (b04 > 0)
            if not np.any(valid):
                continue
            r02 = np.clip(b02[valid] / 10000.0, 0.0001, 1.0)
            r03 = np.clip(b03[valid] / 10000.0, 0.0001, 1.0)
            r04 = np.clip(b04[valid] / 10000.0, 0.0001, 1.0)
            ndti = float(np.median((r04 - r03) / (r04 + r03)))
            fui = forel_ule_from_rgb(float(np.median(r02)), float(np.median(r03)), float(np.median(r04)))
            tsm = tsm_nechad_b04(float(np.median(r04)))
            ferric_iron = round(float(np.median(r04) / max(0.0001, float(np.median(r02)))), 2)
            cdom_ratio = round(float(np.median(r03) / max(0.0001, float(np.median(r02)))), 2)
            if is_dec:
                post_by_roi[i] = {
                    "date": d,
                    "ndti": round(ndti, 4),
                    "fui": fui,
                    "tsm_mg_l": tsm,
                    "ferric_iron_ratio": ferric_iron,
                    "cdom_ratio": cdom_ratio,
                }
            else:
                pre_ndti[i].append(ndti)

    print("\n=== RESULTADOS REALES SENTINEL-2 L2A (RÍO MAPOCHO) ===", flush=True)
    for i, feat in enumerate(features):
        props = feat["properties"]
        if pre_ndti[i] and post_by_roi[i]:
            base = float(np.median(pre_ndti[i]))
            std = max(float(np.std(pre_ndti[i])), 0.015)
            post = post_by_roi[i]
            delta = post["ndti"] - base
            sigma = round(delta / std, 2)

            props["baseline_ndti"] = round(base, 4)
            props["latest_ndti"] = post["ndti"]
            props["delta_ndti"] = round(delta, 4)
            props["delta_sigma"] = sigma
            props["forel_ule_est"] = post["fui"]
            props["tsm_mg_l"] = post["tsm_mg_l"]
            props["post_date"] = post["date"]
            props["pre_count"] = len(pre_ndti[i])
            props["status"] = "anomalia_optica" if sigma >= 1.5 else ("observacion" if sigma >= 0.8 else "normal")
            props["epistemology_badge"] = f"🛰️ Sentinel-2 L2A Real ({post['date']} vs. {len(pre_ndti[i])} pasadas Nov)"
            print(
                f"  {props['id']} | {props['name']}: base={base:.4f} -> post({post['date']})={post['ndti']:.4f} "
                f"| Δ={delta:+.4f} ({sigma:+.2f}σ) | FUI={post['fui']}/21 | estado={props['status']}",
                flush=True,
            )
        else:
            for k in ("baseline_ndti", "latest_ndti", "delta_ndti", "delta_sigma", "forel_ule_est", "tsm_mg_l", "post_date", "pre_count"):
                props.pop(k, None)
            props["status"] = "sin_dato"
            props["epistemology_badge"] = "⚪ Sin observación satelital válida (nubes, sombra o píxel mixto)"
            print(f"  {props['id']} | {props['name']}: sin píxeles despejados en diciembre (nubosidad/sombra local)", flush=True)

    ROIS_FILE.write_text(json.dumps(rois_doc, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"[COG] Actualizado {ROIS_FILE}", flush=True)


if __name__ == "__main__":
    main()
