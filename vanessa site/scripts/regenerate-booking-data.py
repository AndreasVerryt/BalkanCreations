#!/usr/bin/env python3
"""Schrijf public/assets/booking-data.json en public/assets/booking-data.embed.js vanuit de Salonized widget API."""
import json
import os
import urllib.request

LOC = "J2Z3FPHcFGgNLuRCL6cqkYub"
BASE = f"https://api.salonized.com/widget_api/locations/{LOC}"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "assets", "booking-data.json")
OUT_EMBED = os.path.join(ROOT, "public", "assets", "booking-data.embed.js")


def req(url: str):
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}))


def main():
    resources = json.load(req(f"{BASE}/resources"))
    out = {"locationId": LOC, "companyId": "Zs7gwifUkwreycUTvZDfV75d", "resources": []}
    for r in resources["resources"]:
        rid = r["id"]
        data = json.load(req(f"{BASE}/service_variation_groups?resource_id={rid}"))
        cats = []
        for cat in data.get("service_categories", []):
            groups = []
            for g in cat.get("service_variation_groups", []):
                vars_ = []
                for v in g.get("variations", []):
                    vars_.append(
                        {
                            "id": v["id"],
                            "name": (v.get("variation_name") or v.get("name") or "").strip(),
                            "fullName": (v.get("name") or "").strip(),
                            "price": v["price"],
                            "duration": v["duration"],
                            "description": (v.get("description") or "").strip() or None,
                        }
                    )
                if vars_:
                    groups.append(
                        {
                            "id": g["id"],
                            "name": (g.get("name") or "").strip(),
                            "description": (g.get("description") or "").strip() or None,
                            "variations": vars_,
                        }
                    )
            if groups:
                cats.append(
                    {
                        "id": cat["id"],
                        "name": (cat.get("name") or "").strip(),
                        "groups": groups,
                    }
                )
        out["resources"].append({"id": rid, "name": r["name"].strip(), "categories": cats})

    compact = json.dumps(out, ensure_ascii=False, separators=(",", ":"))
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(compact)
    with open(OUT_EMBED, "w", encoding="utf-8") as f:
        f.write("window.__BOOKING_EMBED__=" + compact + ";\n")
    print("Wrote", OUT, "and", OUT_EMBED, "—", len(out["resources"]), "resources")


if __name__ == "__main__":
    main()
