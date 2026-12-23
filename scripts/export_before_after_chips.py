#!/usr/bin/env python3
"""
Generador de Chips PNG Reales Antes vs. Después (Sentinel-2 L2A COG) — Agua y Territorios
Lee ventanas de 120x120 px (1.2x1.2 km) en ROI-2 (Corral Quemado) para:
  - Pre-evento:  2026-11-28 (S2C_19HCD_20261128_0_L2A)
  - Post-evento: 2026-12-03 (S2B_19HCD_20261203_0_L2A)
Exporta PNGs RGB natural y mapa cromático NDTI (paleta secuencial estilo Crameri)
usando solo NumPy + zlib (sin dependencias extra de imagen).
"""
from __future__ import annotations

import json
import os
import struct
import zlib
from pathlib import Path
import numpy as np
import rasterio
from rasterio.warp import transform
from rasterio.windows import Window

os.environ["GDAL_DISABLE_READDIR_ON_OPEN"] = "EMPTY_DIR"
os.environ["CPL_VSIL_CURL_ALLOWED_EXTENSIONS"] = ".tif,.TIF"

ROOT = Path(__file__).resolve().parent.parent
PASSES_FILE = ROOT / "data" / "mapocho_passes.json"
ROIS_FILE = ROOT / "data" / "mapocho_rois.geojson"
CHIPS_DIR = ROOT / "data" / "chips"

PRE_DATE = "2026-11-28"
POST_DATE = "2026-12-03"
HALF = 60  # 120x120 px = 1.2 km x 1.2 km


def write_png_rgb(path: Path, rgb: np.ndarray) -> None:
    """Escribe un array uint8 (H, W, 3) como PNG estándar usando zlib."""
    h, w, _ = rgb.shape
    raw = b"".join(b"\x00" + rgb[y].tobytes() for y in range(h))

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b"")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(png)


def read_chip(url: str, lon: float, lat: float, half: int = HALF) -> np.ndarray:
    with rasterio.open(url) as src:
        xs, ys = transform("EPSG:4326", src.crs, [lon], [lat])
        row, col = src.index(xs[0], ys[0])
        win = Window(col - half, row - half, 2 * half, 2 * half)
        return src.read(1, window=win).astype(np.float32)


def make_rgb_uint8(b04: np.ndarray, b03: np.ndarray, b02: np.ndarray) -> np.ndarray:
    # Estirado lineal suave (0..3200 DN) + gamma 0.85 para lectura natural
    stack = np.stack([b04, b03, b02], axis=-1)
    norm = np.clip(stack / 3200.0, 0.0, 1.0) ** 0.85
    rgb = (norm * 255.0).astype(np.uint8)
    # Cruz sutil en el centro (ubicación del ROI)
    c = rgb.shape[0] // 2
    rgb[c - 4 : c + 5, c] = [255, 255, 255]
    rgb[c, c - 4 : c + 5] = [255, 255, 255]
    return rgb


def make_ndti_uint8(b04: np.ndarray, b03: np.ndarray) -> np.ndarray:
    denom = b04 + b03
    ndti = np.where(denom > 0, (b04 - b03) / np.where(denom > 0, denom, 1.0), 0.0)
    # Normalizar [-0.15, +0.25] -> [0, 1] y mapear a paleta azul -> crema -> rojo
    t = np.clip((ndti - (-0.15)) / 0.40, 0.0, 1.0)
    stops = np.array([0.0, 0.35, 0.70, 1.0])
    colors = np.array([
        [27, 73, 101],    # #1b4965 (claro)
        [95, 168, 211],   # #5fa8d3
        [233, 196, 106],  # #e9c46a
        [214, 40, 40],    # #d62828 (alta turbidez)
    ], dtype=np.float32)
    rgb = np.zeros((*t.shape, 3), dtype=np.uint8)
    for ch in range(3):
        rgb[..., ch] = np.interp(t, stops, colors[:, ch]).astype(np.uint8)
    c = rgb.shape[0] // 2
    rgb[c - 4 : c + 5, c] = [255, 255, 255]
    rgb[c, c - 4 : c + 5] = [255, 255, 255]
    return rgb


def main() -> None:
    passes = json.loads(PASSES_FILE.read_text(encoding="utf-8")).get("passes", [])
    by_date = {p["datetime"][:10]: p for p in passes if p.get("mgrs_tile") == "MGRS-19HCD"}

    if PRE_DATE not in by_date or POST_DATE not in by_date:
        raise RuntimeError(f"Faltan pasadas {PRE_DATE} o {POST_DATE} en {PASSES_FILE}")

    rois_doc = json.loads(ROIS_FILE.read_text(encoding="utf-8"))
    roi2 = next(f for f in rois_doc["features"] if f["properties"]["id"] == "ROI-2")
    lon, lat = roi2["geometry"]["coordinates"]

    for label, d in [("pre", PRE_DATE), ("post", POST_DATE)]:
        cogs = by_date[d]["assets_cog"]
        print(f"[CHIPS] Leyendo COG {d} ({by_date[d]['id']}) alrededor de ROI-2...", flush=True)
        b02 = read_chip(cogs["B02"], lon, lat)
        b03 = read_chip(cogs["B03"], lon, lat)
        b04 = read_chip(cogs["B04"], lon, lat)

        rgb_path = CHIPS_DIR / f"roi2_rgb_{d}.png"
        ndti_path = CHIPS_DIR / f"roi2_ndti_{d}.png"
        write_png_rgb(rgb_path, make_rgb_uint8(b04, b03, b02))
        write_png_rgb(ndti_path, make_ndti_uint8(b04, b03))
        print(f"  -> Exportados {rgb_path.name} y {ndti_path.name}", flush=True)

    roi2["properties"]["chips"] = {
        "pre_date": PRE_DATE,
        "post_date": POST_DATE,
        "rgb_pre": f"/data/chips/roi2_rgb_{PRE_DATE}.png",
        "rgb_post": f"/data/chips/roi2_rgb_{POST_DATE}.png",
        "ndti_pre": f"/data/chips/roi2_ndti_{PRE_DATE}.png",
        "ndti_post": f"/data/chips/roi2_ndti_{POST_DATE}.png",
    }
    ROIS_FILE.write_text(json.dumps(rois_doc, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"[CHIPS] Actualizado {ROIS_FILE} con rutas de chips Antes/Después.", flush=True)


if __name__ == "__main__":
    main()
