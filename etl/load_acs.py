"""Build site/data/people.json: Census ACS 5-year population by ZIP (ZCTA) for the ZIPs NOLA Atlas covers.

Reads the keyless ACS table-based summary files (the Census API now requires a key), the same way
NOLA Atlas's etl/load_costs.py does, with its ACS_TABLE_URL and its ZIP list (etl/config.py) and
ZIP display names (backend/queries.py). Point NOLA_HOUSING_DIR at the Atlas checkout
(default ~/nola-housing).

Tables: B01003 total population (+ MOE), B01001 sex by age (collapsed to 5-year groups 0-4 ... 85+),
B01002 median age, B19013 median household income (+ MOE). No home values.
All are ZIP-level aggregates; age-and-sex counts are rounded to the nearest 10.

    python3 etl/load_acs.py            # newest published vintage
    python3 etl/load_acs.py --year 2024
"""

from __future__ import annotations

import argparse
import ast
import json
import os
import sys
from datetime import date, datetime, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "site" / "data" / "people.json"
ATLAS = Path(os.environ.get("NOLA_HOUSING_DIR", Path.home() / "nola-housing"))

sys.path.insert(0, str(ATLAS))
from etl import config as atlas  # noqa: E402  (Atlas's config: ZIPS_BY_PARISH, ACS_TABLE_URL)

METAIRIE = {"70001", "70002", "70003", "70005", "70006"}
AGE_GROUPS = ["0-4", "5-9", "10-14", "15-19", "20-24", "25-29", "30-34", "35-39", "40-44", "45-49",
              "50-54", "55-59", "60-64", "65-69", "70-74", "75-79", "80-84", "85+"]
# B01001's 23 age bands per sex (Under 5, 5-9, 10-14, 15-17, 18-19, 20, 21, 22-24, 25-29, ...,
# 60-61, 62-64, 65-66, 67-69, 70-74, 75-79, 80-84, 85+) -> index into AGE_GROUPS.
BAND_TO_GROUP = [0, 1, 2, 3, 3, 4, 4, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 13, 13, 14, 15, 16, 17]
MALE_FIRST, FEMALE_FIRST = 3, 27  # B01001_E003 .. E025 male bands, E027 .. E049 female bands


def zip_names() -> dict[str, str]:
    """Atlas's ZIP display names, read from backend/queries.py without importing it."""
    tree = ast.parse((ATLAS / "backend" / "queries.py").read_text())
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(getattr(t, "id", None) == "ZIP_NAMES" for t in node.targets):
            return ast.literal_eval(node.value)
    return {}


def area(zip_code: str, parish: str) -> str:
    if parish == "orleans":
        return "New Orleans"
    return "Metairie" if zip_code in METAIRIE else "Other East Jefferson"


def fetch(session: requests.Session, year: int, table: str, zips: set[str]) -> dict[str, dict] | None:
    """{zip: {column: value}} for our ZCTAs from one national table file; None if not published."""
    url = atlas.ACS_TABLE_URL.format(year=year, table=table)
    with session.get(url, stream=True, timeout=120) as resp:
        if resp.status_code in (401, 403, 404):  # unreleased vintages answer 401/404
            return None
        resp.raise_for_status()
        resp.encoding = "utf-8"
        lines = resp.iter_lines(decode_unicode=True)
        header = next(lines).split("|")
        want = {f"860Z200US{z}": z for z in zips}
        out = {}
        for line in lines:
            geo = line[: line.find("|")]
            if geo in want:
                out[want[geo]] = dict(zip(header, line.split("|")))
                if len(out) == len(want):
                    break
        return out


def round10(v):
    """Nearest 10, half up. Age-and-sex groups are published only this coarsely."""
    return int((v + 5) // 10 * 10)


def num(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None  # ACS suppression markers
    return int(f) if f.is_integer() else f


def build(year: int | None) -> dict:
    zips = {z: p for p, zs in atlas.ZIPS_BY_PARISH.items() for z in zs}
    names = zip_names()
    session = requests.Session()
    session.headers["User-Agent"] = "nola-people/1.0 (ACS summary file reader)"
    years = [year] if year else range(date.today().year - 1, date.today().year - 5, -1)
    for y in years:
        pop = fetch(session, y, "b01003", set(zips))
        if pop is None:
            print(f"ACS {y} 5-year not published; trying older", file=sys.stderr)
            continue
        age = fetch(session, y, "b01001", set(zips))
        med_age = fetch(session, y, "b01002", set(zips))
        inc = fetch(session, y, "b19013", set(zips))
        rows = []
        for z, parish in zips.items():
            if z not in pop:
                print(f"  {z}: no ZCTA row", file=sys.stderr)
                continue
            a = age.get(z, {})
            male, female = [0] * len(AGE_GROUPS), [0] * len(AGE_GROUPS)
            for i, g in enumerate(BAND_TO_GROUP):
                male[g] += num(a.get(f"B01001_E{MALE_FIRST + i:03d}")) or 0
                female[g] += num(a.get(f"B01001_E{FEMALE_FIRST + i:03d}")) or 0
            rows.append({
                "zip": z,
                "name": names.get(z, f"ZIP {z}"),
                "area": area(z, parish),
                "parish": atlas.PARISHES[parish]["name"],
                "population": num(pop[z].get("B01003_E001")),
                "population_moe": num(pop[z].get("B01003_M001")),
                "median_age": num(med_age.get(z, {}).get("B01002_E001")),
                "median_age_moe": num(med_age.get(z, {}).get("B01002_M001")),
                "median_household_income": num(inc.get(z, {}).get("B19013_E001")),
                "median_household_income_moe": num(inc.get(z, {}).get("B19013_M001")),
                # Rounded to the nearest 10 so no small age-and-sex group is published exactly.
                "male": [round10(v) for v in male],
                "female": [round10(v) for v in female],
            })
        for r in rows:  # negative values are ACS annotation codes (e.g. -666666666), not data
            for k in ("median_age", "median_household_income", "median_household_income_moe", "median_age_moe"):
                if r[k] is not None and r[k] < 0:
                    r[k] = None
        return {
            "source": f"U.S. Census Bureau, American Community Survey {y} 5-year estimates ({y - 4}–{y})",
            "acs_year": y,
            "tables": ["B01003", "B01001", "B01002", "B19013"],
            "age_sex_rounding": 10,
            "age_groups": AGE_GROUPS,
            "areas": ["New Orleans", "Metairie", "Other East Jefferson"],
            "built_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "zips": rows,
        }
    raise SystemExit("No ACS 5-year vintage found")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--year", type=int)
    data = build(ap.parse_args().year)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"wrote {OUT} — ACS {data['acs_year']}, {len(data['zips'])} ZIPs, {OUT.stat().st_size:,} bytes")
