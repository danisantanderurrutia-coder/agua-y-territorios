#!/usr/bin/env python3
"""
PoC STAC Sentinel-2 L2A — Cuenca Río Mapocho (Agua y Territorios)
Consulta Element84 Earth Search v1 sin credenciales y guarda las pasadas
disponibles en data/mapocho_passes.json listas para cálculo COG de NDTI/Forel-Ule.
"""

import json
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

STAC_URL = "https://earth-search.aws.element84.com/v1/search"
BBOX_MAPOCHO = [-70.65, -33.43, -70.24, -33.12]
OUT_FILE = Path(__file__).resolve().parent.parent / "data" / "mapocho_passes.json"


def query_stac(days: int = 90, max_cloud: float = 30.0, limit: int = 25) -> dict:
    end = datetime.now(timezone.utc)
    start = end - timedelta(days=days)
    payload = {
        "collections": ["sentinel-2-l2a"],
        "bbox": BBOX_MAPOCHO,
        "datetime": f"{start.strftime('%Y-%m-%d')}T00:00:00Z/{end.strftime('%Y-%m-%d')}T23:59:59Z",
        "limit": limit,
        "query": {"eo:cloud_cover": {"lt": max_cloud}},
    }
    req = urllib.request.Request(
        STAC_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main() -> None:
    print("[PoC Mapocho] Consultando Element84 Earth Search (sentinel-2-l2a)...")
    data = query_stac(days=90, max_cloud=30.0)
    features = data.get("features", [])
    passes = []
    for f in features:
        props = f.get("properties", {})
        assets = f.get("assets", {})
        passes.append(
            {
                "id": f.get("id"),
                "datetime": props.get("datetime"),
                "cloud_cover": props.get("eo:cloud_cover"),
                "mgrs_tile": props.get("grid:code"),
                "assets_cog": {
                    "B02": assets.get("blue", {}).get("href"),
                    "B03": assets.get("green", {}).get("href"),
                    "B04": assets.get("red", {}).get("href"),
                    "B08": assets.get("nir", {}).get("href"),
                    "B11": assets.get("swir16", {}).get("href"),
                    "SCL": assets.get("scl", {}).get("href"),
                },
            }
        )

    passes.sort(key=lambda x: x["datetime"] or "")
    out = {
        "source": "Element84 Earth Search v1 (sentinel-2-l2a)",
        "bbox": BBOX_MAPOCHO,
        "generated_utc": datetime.now(timezone.utc).isoformat(),
        "count": len(passes),
        "passes": passes,
    }
    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    OUT_FILE.write_text(json.dumps(out, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"[PoC Mapocho] Guardadas {len(passes)} pasadas en {OUT_FILE}")


if __name__ == "__main__":
    main()
