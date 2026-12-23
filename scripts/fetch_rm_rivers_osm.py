#!/usr/bin/env python3
"""
Descarga la red hidrográfica principal de la Región Metropolitana (Cuenca Maipo–Mapocho)
desde OpenStreetMap (consulta indexada rápida, sin regex lento) hacia data/rm_rivers.geojson.
"""
from __future__ import annotations

import json
import urllib.parse
import urllib.request
from pathlib import Path

OUT_FILE = Path(__file__).resolve().parent.parent / "data" / "rm_rivers.geojson"
OVERPASS_URLS = [
    "https://overpass-api.de/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://overpass.openstreetmap.fr/api/interpreter",
]

# Consulta indexada rápida (sin regex): ríos + principales esteros nombrados de la RM
QUERY = """
[out:json][timeout:30];
(
  way["waterway"="river"]["name"](-34.18,-71.35,-32.98,-69.82);
  way["waterway"="stream"]["name"="Estero San Francisco"](-33.40,-70.45,-33.10,-70.20);
  way["waterway"="stream"]["name"="Estero Yerba Loca"](-33.40,-70.42,-33.15,-70.25);
  way["waterway"="stream"]["name"="Estero El Arrayán"](-33.40,-70.52,-33.25,-70.38);
  way["waterway"="stream"]["name"="Estero Lampa"](-33.50,-70.95,-33.10,-70.70);
  way["waterway"="stream"]["name"="Estero Colina"](-33.42,-70.85,-33.10,-70.55);
  way["waterway"="stream"]["name"="Estero Puangue"](-33.80,-71.30,-33.20,-70.95);
  way["waterway"="stream"]["name"="Estero Angostura"](-34.00,-70.95,-33.65,-70.60);
  way["waterway"="stream"]["name"="Estero Alhué"](-34.20,-71.35,-33.90,-70.90);
  way["waterway"="canal"]["name"="Canal San Carlos"](-33.65,-70.65,-33.38,-70.48);
  way["waterway"="canal"]["name"="Zanjón de la Aguada"](-33.55,-70.80,-33.44,-70.52);
);
out body;
>;
out skel qt;
"""


def simplify_coords(coords: list[list[float]], step: int = 2) -> list[list[float]]:
    if len(coords) <= 6:
        return coords
    out = coords[::step]
    if out[-1] != coords[-1]:
        out.append(coords[-1])
    return out


def fetch_overpass() -> dict:
    body = urllib.parse.urlencode({"data": QUERY}).encode("utf-8")
    last_err = None
    for url in OVERPASS_URLS:
        try:
            print(f"[OSM] Consultando {url}...", flush=True)
            req = urllib.request.Request(
                url,
                data=body,
                headers={"User-Agent": "AguaYTerritorios/0.3 (open citizen science)"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=35) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as exc:
            last_err = exc
            print(f"[OSM] Falló {url}: {exc}", flush=True)
    raise RuntimeError(f"No se pudo consultar Overpass: {last_err}")


def main() -> None:
    data = fetch_overpass()
    nodes = {}
    ways = []
    for el in data.get("elements", []):
        if el.get("type") == "node":
            nodes[el["id"]] = [round(el["lon"], 5), round(el["lat"], 5)]
        elif el.get("type") == "way":
            ways.append(el)

    grouped: dict[tuple[str, str], list[list[list[float]]]] = {}
    for w in ways:
        tags = w.get("tags", {})
        name = tags.get("name", "").strip()
        wtype = tags.get("waterway", "river")
        if not name:
            continue
        coords = [nodes[nid] for nid in w.get("nodes", []) if nid in nodes]
        if len(coords) < 2:
            continue
        coords = simplify_coords(coords, step=3 if len(coords) > 20 else 1)
        grouped.setdefault((name, wtype), []).append(coords)

    features = []
    for (name, wtype), lines in sorted(grouped.items()):
        low = name.lower()
        is_mapocho = any(k in low for k in ("mapocho", "san francisco", "molina", "yerba loca", "arrayán", "arrayan", "lampa", "colina", "zanjón", "zanjon"))
        features.append({
            "type": "Feature",
            "properties": {
                "name": name,
                "waterway": wtype,
                "subbasin": "Subcuenca Mapocho" if is_mapocho else "Subcuenca Maipo / RM",
                "segments": len(lines),
            },
            "geometry": {
                "type": "MultiLineString",
                "coordinates": lines,
            },
        })

    fc = {
        "type": "FeatureCollection",
        "name": "rm_hydrography_osm",
        "metadata": {
            "source": "OpenStreetMap contributors vía Overpass API",
            "region": "Región Metropolitana de Santiago (Cuenca Maipo–Mapocho)",
            "waterways_count": len(features),
        },
        "features": features,
    }
    OUT_FILE.write_text(json.dumps(fc, ensure_ascii=False), encoding="utf-8")
    print(f"[OSM] Guardados {len(features)} cauces reales de la RM en {OUT_FILE} ({OUT_FILE.stat().st_size // 1024} KB)")
    for f in features[:25]:
        print(f"  - {f['properties']['name']} ({f['properties']['waterway']}, {f['properties']['segments']} segs)")


if __name__ == "__main__":
    main()
