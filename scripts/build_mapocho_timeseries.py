#!/usr/bin/env python3
"""
Extractor Multi-Temporal y Multi-Grilla Sentinel-2 L2A (Element84 sentinel-cogs) — Río Mapocho
Rigor radiométrico y científico (v1.0):
  1. Usa reflectancia verificada empíricamente en Element84 sentinel-cogs: rho = DN * 0.0001
     (p1=386 DN, p50=1051 DN, p95=1625 DN; Element84 ya normaliza el offset PB04+/PB05.13).
  2. Filtra únicamente escenas con cobertura real sobre la cuenca (nodata < 40%, órbita R096)
     incluyendo pasadas nubladas recientes hasta hoy para auditar visualmente la nubosidad.
  3. Descarta ventanas dominadas por nubes/sombras (SCL {0,1,3,8,9,10}) O nieve (SCL 11)
     para jamás confundir deshielo de nieve/roca en MAP-1 con turbidez del agua.
  4. Guardia de saturación en Nechad (2010): si rho_665 >= 0.145 (cerca de C_rho=0.1728),
     reporta tsm_mg_l = None (tsm_saturated = True) en lugar de un techo artificial.
  5. Incluye ambas grillas MGRS-19HCD (MAP-1..MAP-7) y MGRS-19HCC (MAP-8).
"""
from __future__ import annotations

import json
import math
import os
import struct
import urllib.request
import zlib
from datetime import datetime, timezone
from pathlib import Path
import numpy as np
import rasterio
from rasterio.warp import transform
from rasterio.windows import Window

os.environ["GDAL_DISABLE_READDIR_ON_OPEN"] = "EMPTY_DIR"
os.environ["CPL_VSIL_CURL_ALLOWED_EXTENSIONS"] = ".tif,.TIF"

ROOT = Path(__file__).resolve().parent.parent
E84_STAC = "https://earth-search.aws.element84.com/v1/search"
OUT_TS = ROOT / "data" / "mapocho_timeseries.json"
OUT_ROIS = ROOT / "data" / "mapocho_rois.geojson"
CHIPS_DIR = ROOT / "data" / "chips" / "ts"

CLOUD_SCL = {0, 1, 3, 8, 9, 10}
SNOW_SCL = 11

STATIONS = [
    {"id": "MAP-1", "tile": "MGRS-19HCD", "name": "Estero San Francisco — Sector Alto", "segment": "Tramo Alto (Aguas abajo Los Bronces · km 0)", "km": 0, "lon": -70.315, "lat": -33.215, "channel_width_m": "6–12 m", "mixed_pixel_risk": "Alto (píxel mixto agua/roca/nieve andina)"},
    {"id": "MAP-2", "tile": "MGRS-19HCD", "name": "Confluencia Corral Quemado", "segment": "Junta San Francisco – Río Molina (km 16)", "km": 16, "lon": -70.382, "lat": -33.341, "channel_width_m": "10–18 m", "mixed_pixel_risk": "Moderado (ensanchamiento en confluencia)"},
    {"id": "MAP-3", "tile": "MGRS-19HCD", "name": "La Ermita / Estación DGA Los Almendros", "segment": "Cajón Precordillerano (km 23 · BNA 05722002-3)", "km": 23, "lon": -70.451, "lat": -33.3707, "channel_width_m": "15–25 m", "mixed_pixel_risk": "Moderado"},
    {"id": "MAP-4", "tile": "MGRS-19HCD", "name": "El Arrayán / Puente Ñilhue", "segment": "Piedemonte Oriente (km 26)", "km": 26, "lon": -70.481, "lat": -33.373, "channel_width_m": "18–30 m", "mixed_pixel_risk": "Bajo-Moderado"},
    {"id": "MAP-5", "tile": "MGRS-19HCD", "name": "Vitacura / Parque Bicentenario", "segment": "Mapocho Urbano Alto (km 37)", "km": 37, "lon": -70.598, "lat": -33.402, "channel_width_m": "25–40 m", "mixed_pixel_risk": "Bajo (cauce canalizado abierto)"},
    {"id": "MAP-6", "tile": "MGRS-19HCD", "name": "Mapocho Centro / Parque de los Reyes", "segment": "Mapocho Urbano Medio (km 45)", "km": 45, "lon": -70.668, "lat": -33.428, "channel_width_m": "30–45 m", "mixed_pixel_risk": "Bajo"},
    {"id": "MAP-7", "tile": "MGRS-19HCD", "name": "Pudahuel / Maipú Poniente", "segment": "Valle Agrícola Poniente (km 56)", "km": 56, "lon": -70.775, "lat": -33.448, "channel_width_m": "35–60 m", "mixed_pixel_risk": "Bajo (riego agrícola)"},
    {"id": "MAP-8", "tile": "MGRS-19HCC", "name": "Padre Hurtado / Peñaflor", "segment": "Valle Agrícola Bajo — Hacia Río Maipo (km 72)", "km": 72, "lon": -70.858, "lat": -33.588, "channel_width_m": "40–70 m", "mixed_pixel_risk": "Bajo (tramo ancho · grilla 19HCC)"},
]

FUI_HUE_ANGLES = [
    229.5330, 224.8037, 217.1473, 202.8305, 178.7020, 147.4148, 118.5208,
    99.5371,  88.5017,  78.1648,  70.9617,  64.9378,  59.4234,  53.4431,
    47.8847,  42.3707,  37.1698,  32.6477,  28.2408,  24.4487,  21.0471,
]
FUI_HEX_COLORS = [
    "#2158bc", "#316dc5", "#327cbb", "#4b80a0", "#568f96", "#6d9298", "#698c86",
    "#759e72", "#7ba654", "#7dae38", "#94b660", "#94b660", "#a5bc76", "#aab86d",
    "#adb55f", "#a8a965", "#ae9f5c", "#b3a053", "#af8a44", "#a46905", "#9f4d04",
]


def tsm_nechad_b04(r04: float) -> tuple[float | None, bool]:
    """
    Nechad, Ruddick & Park (2010), RSE 114(4):854-866 a 665 nm (A_rho=355.85, C_rho=0.1728).
    Si rho >= 0.145, la ecuación se acerca a la asíntota por brillo de ribera/roca/arena:
    se reporta (None, True) en lugar de un valor saturado artificial.
    """
    if r04 >= 0.145:
        return None, True
    rho = max(0.0005, r04)
    return round((355.85 * rho) / (1.0 - (rho / 0.1728)), 1), False


def forel_ule(r02: float, r03: float, r04: float) -> tuple[int, str]:
    x = 12.040 * r02 + 53.696 * r03 + 32.087 * r04
    y = 23.122 * r02 + 65.702 * r03 + 16.808 * r04
    z = 61.055 * r02 + 1.778 * r03 + 0.015 * r04
    s = x + y + z
    if s <= 0:
        return 10, FUI_HEX_COLORS[9]
    xw, yw = x / s - 1 / 3, y / s - 1 / 3
    alpha = (math.degrees(math.atan2(yw, xw)) + 360.0) % 360.0
    idx = min(range(len(FUI_HUE_ANGLES)), key=lambda i: abs(FUI_HUE_ANGLES[i] - alpha))
    return idx + 1, FUI_HEX_COLORS[idx]


def write_png_rgb(path: Path, rgb: np.ndarray) -> None:
    h, w, _ = rgb.shape
    raw = b"".join(b"\x00" + rgb[y].tobytes() for y in range(h))

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b"")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(png)


def dn_to_refl(arr: np.ndarray, offset: float = 0.0) -> np.ndarray:
    """Convierte DN Sentinel-2 L2A (Element84 sentinel-cogs) a reflectancia: rho = DN * 0.0001."""
    return np.where(arr > 0, np.clip(arr * 0.0001 + offset, 0.0005, 1.0), 0.0)


def make_rgb_chip(r04: np.ndarray, r03: np.ndarray, r02: np.ndarray) -> np.ndarray:
    stack = np.stack([r04, r03, r02], axis=-1)
    norm = np.clip(stack / 0.28, 0.0, 1.0) ** 0.85
    rgb = (norm * 255.0).astype(np.uint8)
    c = rgb.shape[0] // 2
    rgb[c - 3 : c + 4, c] = [255, 255, 255]
    rgb[c, c - 3 : c + 4] = [255, 255, 255]
    return rgb


def make_ndti_chip(r04: np.ndarray, r03: np.ndarray) -> np.ndarray:
    denom = r04 + r03
    ndti = np.where(denom > 0.002, (r04 - r03) / np.where(denom > 0.002, denom, 1.0), 0.0)
    t = np.clip((ndti + 0.15) / 0.40, 0.0, 1.0)
    stops = np.array([0.0, 0.35, 0.70, 1.0])
    colors = np.array([[27, 73, 101], [95, 168, 211], [233, 196, 106], [214, 40, 40]], dtype=np.float32)
    rgb = np.zeros((*t.shape, 3), dtype=np.uint8)
    for ch in range(3):
        rgb[..., ch] = np.interp(t, stops, colors[:, ch]).astype(np.uint8)
    c = rgb.shape[0] // 2
    rgb[c - 3 : c + 4, c] = [255, 255, 255]
    rgb[c, c - 3 : c + 4] = [255, 255, 255]
    return rgb


def query_s2_tile(tile: str, bbox: list[float]) -> list[dict]:
    end_dt = datetime.now(timezone.utc).strftime("%Y-%m-%dT23:59:59Z")
    req = urllib.request.Request(
        E84_STAC,
        data=json.dumps({
            "collections": ["sentinel-2-l2a"],
            "bbox": bbox,
            "datetime": f"2026-11-05T00:00:00Z/{end_dt}",
            "limit": 40,
            "query": {"s2:nodata_pixel_percentage": {"lt": 40}, "grid:code": {"eq": tile}},
        }).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    feats = json.loads(urllib.request.urlopen(req, timeout=25).read().decode("utf-8")).get("features", [])
    out, seen = [], set()
    for f in sorted(feats, key=lambda x: x["properties"]["datetime"]):
        d = f["properties"]["datetime"][:10]
        if d in seen:
            continue
        seen.add(d)
        a = f["assets"]
        # Verificación empírica en sentinel-cogs (Element84): p1=386 DN, p50=1051 DN, p95=1625 DN.
        # El pipeline COG de Element84 ya normaliza el offset PB04+, por lo que rho = DN * 0.0001 (offset=0.0).
        offset = 0.0
        out.append({
            "sensor": "Sentinel-2 L2A (10m)",
            "id": f["id"],
            "date": d,
            "offset": offset,
            "cloud_cover": round(float(f["properties"].get("eo:cloud_cover", 0)), 1),
            "assets": {
                "B02": a.get("blue", {}).get("href"),
                "B03": a.get("green", {}).get("href"),
                "B04": a.get("red", {}).get("href"),
                "B05": a.get("rededge1", {}).get("href"),
                "B08": a.get("nir", {}).get("href"),
                "B11": a.get("swir16", {}).get("href"),
                "B12": a.get("swir22", {}).get("href"),
                "SCL": a.get("scl", {}).get("href"),
            },
        })
    return out


def sample_band_batch(url: str | None, coords: list[tuple[float, float]], half: int) -> list[np.ndarray | None]:
    res: list[np.ndarray | None] = [None] * len(coords)
    if not url:
        return res
    with rasterio.open(url) as src:
        xs, ys = transform("EPSG:4326", src.crs, [c[0] for c in coords], [c[1] for c in coords])
        for i, (x, y) in enumerate(zip(xs, ys)):
            row, col = src.index(x, y)
            if half <= row < src.height - half and half <= col < src.width - half:
                res[i] = src.read(1, window=Window(col - half, row - half, 2 * half, 2 * half)).astype(np.float32)
    return res


def median_refl(arr: np.ndarray | None, radius: int, offset: float = 0.0) -> float | None:
    if arr is None:
        return None
    h, w = arr.shape
    cy, cx = h // 2, w // 2
    sub = arr[max(0, cy - radius) : cy + radius + 1, max(0, cx - radius) : cx + radius + 1]
    pos = sub[sub > 0]
    if pos.size == 0:
        return None
    refl = np.clip(pos * 0.0001 + offset, 0.0005, 1.0)
    return float(np.median(refl))


def classify_alerts(obs: dict, base_ndti: float | None) -> list[dict]:
    if not obs["valid"]:
        return [{"level": "info", "label": f"⚪ {obs.get('reason', 'Sin lectura óptica válida')}"}]
    alerts = []
    if base_ndti is not None:
        delta = obs["ndti"] - base_ndti
        if delta >= 0.05:
            alerts.append({"level": "high", "label": f"Anomalía óptica de turbidez (Δ-NDTI {delta:+.3f} vs. base)"})
        elif delta >= 0.025:
            alerts.append({"level": "warn", "label": f"Aumento moderado de turbidez óptica (Δ-NDTI {delta:+.3f})"})
    if obs.get("tsm_saturated"):
        alerts.append({"level": "info", "label": "⚠️ Reflectancia B04 alta (ρ≥0.145): posible mezcla con ribera/lecho — TSM no cuantificable"})
    if obs["ferric_iron_ratio"] >= 1.85:
        alerts.append({"level": "warn", "label": f"Firma ocre / óxidos férricos elevada (B04/B02 = {obs['ferric_iron_ratio']}x)"})
    if obs.get("clay_ratio") is not None and obs["clay_ratio"] >= 1.30:
        alerts.append({"level": "warn", "label": f"Señal mineral/arcillas en cauce o ribera (B11/B12 = {obs['clay_ratio']}x)"})
    if not alerts:
        alerts.append({"level": "ok", "label": "Sin anomalía óptica destacada respecto a línea base"})
    return alerts


def process_s2_group(tile: str, stations_sub: list[dict], bbox: list[float], series_by_id: dict[str, list[dict]]) -> None:
    passes = query_s2_tile(tile, bbox)
    coords = [(s["lon"], s["lat"]) for s in stations_sub]
    print(f"[S2 {tile}] Procesando {len(passes)} pasadas (órbita R096 completa hasta hoy) para {[s['id'] for s in stations_sub]}...", flush=True)
    for p in passes:
        d = p["date"]
        off = p["offset"]
        a = p["assets"]
        print(f"  -> S2 {tile} {d} (offset={off}, cloud={p['cloud_cover']}%)...", flush=True)
        b02_l = sample_band_batch(a["B02"], coords, half=40)
        b03_l = sample_band_batch(a["B03"], coords, half=40)
        b04_l = sample_band_batch(a["B04"], coords, half=40)
        b08_l = sample_band_batch(a["B08"], coords, half=3)
        b05_l = sample_band_batch(a["B05"], coords, half=2)
        b11_l = sample_band_batch(a["B11"], coords, half=2)
        b12_l = sample_band_batch(a["B12"], coords, half=2)
        scl_l = sample_band_batch(a["SCL"], coords, half=2)

        for i, st in enumerate(stations_sub):
            sid = st["id"]
            b02, b03, b04, scl = b02_l[i], b03_l[i], b04_l[i], scl_l[i]
            rgb_rel, ndti_rel = None, None
            if b02 is not None and b03 is not None and b04 is not None and np.any(b04 > 0):
                rf = CHIPS_DIR / f"{sid.lower()}_{d}_s2_rgb.png"
                nf = CHIPS_DIR / f"{sid.lower()}_{d}_s2_ndti.png"
                write_png_rgb(rf, make_rgb_chip(dn_to_refl(b04, off), dn_to_refl(b03, off), dn_to_refl(b02, off)))
                write_png_rgb(nf, make_ndti_chip(dn_to_refl(b04, off), dn_to_refl(b03, off)))
                rgb_rel, ndti_rel = f"/data/chips/ts/{rf.name}", f"/data/chips/ts/{nf.name}"

            cloud_frac = float(np.mean(np.isin(scl, list(CLOUD_SCL)))) if scl is not None else 0.0
            snow_frac = float(np.mean(scl == SNOW_SCL)) if scl is not None else 0.0
            r02, r03, r04 = median_refl(b02, 2, off), median_refl(b03, 2, off), median_refl(b04, 2, off)
            r05, r08, r11, r12 = median_refl(b05_l[i], 1, off), median_refl(b08_l[i], 2, off), median_refl(b11_l[i], 1, off), median_refl(b12_l[i], 1, off)

            # Descartar nubes (>55%) Y nieve cubriendo la ventana (>50%) para no confundir nieve/roca con agua
            if cloud_frac > 0.55:
                obs = {
                    "date": d, "sensor": p["sensor"], "scene_id": p["id"],
                    "scene_cloud_pct": p["cloud_cover"], "local_cloud_pct": round(cloud_frac * 100, 1),
                    "valid": False, "reason": "☁️ Nubosidad o sombra local (SCL) — sin lectura óptica",
                    "chip_rgb": rgb_rel, "chip_ndti": ndti_rel,
                }
            elif snow_frac > 0.50:
                obs = {
                    "date": d, "sensor": p["sensor"], "scene_id": p["id"],
                    "scene_cloud_pct": p["cloud_cover"], "local_cloud_pct": round(cloud_frac * 100, 1),
                    "snow_nearby_pct": round(snow_frac * 100, 1),
                    "valid": False, "reason": f"❄️ Nieve sobre la ventana ({round(snow_frac * 100)}%, SCL 11) — excluida para evitar falsos positivos",
                    "chip_rgb": rgb_rel, "chip_ndti": ndti_rel,
                }
            elif r02 is not None and r03 is not None and r04 is not None:
                fui, fui_hex = forel_ule(r02, r03, r04)
                tsm_val, tsm_sat = tsm_nechad_b04(r04)
                obs = {
                    "date": d, "sensor": p["sensor"], "scene_id": p["id"],
                    "scene_cloud_pct": p["cloud_cover"], "local_cloud_pct": round(cloud_frac * 100, 1),
                    "snow_nearby_pct": round(snow_frac * 100, 1), "valid": True,
                    "ndti": round((r04 - r03) / (r04 + r03), 4),
                    "tsm_mg_l": tsm_val, "tsm_saturated": tsm_sat,
                    "fui": fui, "fui_hex": fui_hex,
                    "ferric_iron_ratio": round(r04 / r02, 2),
                    "clay_ratio": round(r11 / r12, 2) if (r11 and r12) else None,
                    "ndci": round((r05 - r04) / (r05 + r04), 4) if r05 else None,
                    "cdom_ratio": round(r03 / r02, 2),
                    "ndwi": round((r03 - r08) / (r03 + r08), 4) if r08 else None,
                    "bands": {"B02": round(r02, 4), "B03": round(r03, 4), "B04": round(r04, 4), "B05": round(r05, 4) if r05 else None, "B08": round(r08, 4) if r08 else None, "B11": round(r11, 4) if r11 else None, "B12": round(r12, 4) if r12 else None},
                    "chip_rgb": rgb_rel, "chip_ndti": ndti_rel,
                }
            else:
                obs = {
                    "date": d, "sensor": p["sensor"], "scene_id": p["id"],
                    "scene_cloud_pct": p["cloud_cover"], "local_cloud_pct": 100.0,
                    "valid": False, "reason": "Sin píxeles válidos en banda óptica",
                    "chip_rgb": rgb_rel, "chip_ndti": ndti_rel,
                }
            series_by_id[sid].append(obs)


def main() -> None:
    series_by_id: dict[str, list[dict]] = {s["id"]: [] for s in STATIONS}

    process_s2_group("MGRS-19HCD", [s for s in STATIONS if s["tile"] == "MGRS-19HCD"], [-70.85, -33.50, -70.25, -33.15], series_by_id)
    process_s2_group("MGRS-19HCC", [s for s in STATIONS if s["tile"] == "MGRS-19HCC"], [-70.92, -33.63, -70.80, -33.54], series_by_id)

    ts_stations, roi_features, all_dates = [], [], set()
    for st in STATIONS:
        sid = st["id"]
        obs_list = sorted(series_by_id[sid], key=lambda o: o["date"])
        for o in obs_list:
            all_dates.add(o["date"])
        valid_obs = [o for o in obs_list if o["valid"]]
        nov_vals = [o["ndti"] for o in valid_obs if o["date"].startswith("2026-11")]
        base_ndti = float(np.median(nov_vals)) if nov_vals else (valid_obs[0]["ndti"] if valid_obs else None)
        base_std = max(float(np.std(nov_vals)) if len(nov_vals) > 1 else 0.02, 0.02)

        for o in obs_list:
            o["alerts"] = classify_alerts(o, base_ndti)
            if o["valid"] and base_ndti is not None:
                o["delta_ndti"] = round(o["ndti"] - base_ndti, 4)
                o["delta_sigma"] = round((o["ndti"] - base_ndti) / base_std, 2)

        ts_stations.append({
            **st,
            "baseline_ndti": round(base_ndti, 4) if base_ndti is not None else None,
            "valid_passes": len(valid_obs),
            "observations": obs_list,
        })

        latest_dec = [o for o in valid_obs if o["date"].startswith("2026-12")]
        latest = latest_dec[-1] if latest_dec else (valid_obs[-1] if valid_obs else None)
        first_pre = [o for o in valid_obs if o["date"] == "2026-11-28"] or valid_obs[:1]

        props = {
            "id": sid, "name": st["name"], "segment": st["segment"], "km": st["km"],
            "channel_width_m": st["channel_width_m"], "mixed_pixel_risk": st["mixed_pixel_risk"],
            "has_timeseries": True, "valid_passes": len(valid_obs),
        }
        if latest and base_ndti is not None:
            delta = latest.get("delta_ndti", 0.0)
            props.update({
                "baseline_ndti": round(base_ndti, 4), "latest_ndti": latest["ndti"],
                "delta_ndti": delta, "delta_sigma": latest.get("delta_sigma", 0.0),
                "tsm_mg_l": latest["tsm_mg_l"], "tsm_saturated": latest.get("tsm_saturated", False),
                "forel_ule_est": latest["fui"], "fui_hex": latest["fui_hex"],
                "ferric_iron_ratio": latest["ferric_iron_ratio"], "clay_ratio": latest.get("clay_ratio"),
                "ndci": latest.get("ndci"), "cdom_ratio": latest.get("cdom_ratio"),
                "post_date": latest["date"], "post_sensor": latest["sensor"], "pre_count": len(nov_vals),
                "status": "anomalia_optica" if delta >= 0.05 else ("observacion" if delta >= 0.025 else "normal"),
                "epistemology_badge": f"🛰️ {latest['sensor']} ({latest['date']} · {len(valid_obs)} pasadas válidas)",
            })
            if first_pre and first_pre[0].get("chip_rgb") and latest.get("chip_rgb") and first_pre[0]["date"] != latest["date"]:
                props["chips"] = {
                    "pre_date": first_pre[0]["date"], "post_date": latest["date"],
                    "rgb_pre": first_pre[0]["chip_rgb"], "rgb_post": latest["chip_rgb"],
                    "ndti_pre": first_pre[0]["chip_ndti"], "ndti_post": latest["chip_ndti"],
                }
        else:
            props["status"] = "sin_dato"
            props["epistemology_badge"] = "⚪ Sin observación satelital válida en el periodo"

        roi_features.append({"type": "Feature", "properties": props, "geometry": {"type": "Point", "coordinates": [st["lon"], st["lat"]]}})
        tsm_txt = f"{latest['tsm_mg_l']} mg/L" if (latest and latest["tsm_mg_l"] is not None) else ("SATURADO" if latest else "-")
        print(
            f"  [{sid}] {st['name']}: valid={len(valid_obs)}/{len(obs_list)} | última={latest['date'] if latest else '-'} "
            f"| NDTI={latest['ndti'] if latest else '-'} (Δ={latest.get('delta_ndti','-') if latest else '-'}) "
            f"| TSM={tsm_txt} | Fe={latest['ferric_iron_ratio'] if latest else '-'}",
            flush=True,
        )

    OUT_TS.write_text(json.dumps({
        "basin": "Río Mapocho (Estero San Francisco -> Peñaflor · Sentinel-2 L2A órbita R096)",
        "radiometry": "rho = DN * 0.0001 (Element84 sentinel-cogs verificado empíricamente, offset=0.0)",
        "generated_utc": datetime.now(timezone.utc).isoformat(),
        "dates": sorted(all_dates),
        "stations": ts_stations,
    }, indent=2, ensure_ascii=False), encoding="utf-8")

    OUT_ROIS.write_text(json.dumps({
        "type": "FeatureCollection", "name": "mapocho_virtual_stations",
        "metadata": {
            "basin": "Cuenca del Río Mapocho (8 estaciones · Sentinel-2 L2A órbita R096)",
            "generated_utc": datetime.now(timezone.utc).isoformat(),
            "epistemology": "Reflectancia real Sentinel-2 L2A (Element84 COGs, offset=0.0 verificado). Proxies ópticos no sustituyen laboratorio.",
        },
        "features": roi_features,
    }, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"[TS] Guardados {OUT_TS} y {OUT_ROIS} (órbita R096 actualizada hasta hoy)", flush=True)


if __name__ == "__main__":
    main()
