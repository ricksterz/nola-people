"""Build site/data/state_births.json: the state's published births per woman, by parish, 2000 on.

Source: Louisiana Department of Health, Office of Public Health, Health Data Explorer
(https://healthdata.ldh.la.gov/), "Total Fertility Rate Per 1000 Women Of Reproductive Age", by calendar year.
Read from the public map service behind that site and divided by 1,000.

The page shows these beside our own estimate (load_insights.py), never joined to it: Louisiana agrees within
0.02 in 2021, but the state has Orleans at 1.43 and we have 1.32. The state's site doesn't give its method.

Request only the fields listed here. The service also lists a SecureValue field, which may hold figures the
state suppresses to protect privacy: never request it, and never use outFields=*.

    python3 etl/load_state_births.py
"""

from __future__ import annotations

import json
from pathlib import Path

import requests

OUT = Path(__file__).resolve().parent.parent / "site" / "data" / "state_births.json"
URL = "https://gisext.ldh.la.gov/arcgis/rest/services/dhh/dhh_pro_v230/MapServer/0/query"
FIELDS = "AreaTypeID,AreaName,FIPS,FromYear,ToYear,PublicValue,Suppressed"
# Indicator 129 is fertility, measure 302 the total rate, age range 1 all ages. Area type 4 is parish, 6 state.
WHERE = "IndicatorID=129 AND MeasurementID=302 AND AgeRangeID=1 AND ((AreaTypeID=4 AND AreaName IN ('Orleans','Jefferson')) OR AreaTypeID=6)"
PLACES = {"Orleans": "Orleans Parish", "Jefferson": "Jefferson Parish", "Louisiana": "Louisiana"}


def main() -> None:
    resp = requests.post(URL, data={"where": WHERE, "outFields": FIELDS, "returnGeometry": "false", "f": "json"}, timeout=120)
    resp.raise_for_status()
    body = resp.json()  # errors come back with status 200
    if "features" not in body:
        raise SystemExit(f"Health Data Explorer: {body.get('error')}")
    series: dict = {n: {} for n in PLACES.values()}
    for f in body["features"]:
        a = f["attributes"]
        years = series[PLACES[a["AreaName"]]]
        if a["Suppressed"] or a["FromYear"] in years or not 500 < a["PublicValue"] < 4000:
            raise SystemExit(f"Unexpected row: {a}")
        years[a["FromYear"]] = round(a["PublicValue"] / 1000, 2)
    last = max(series["Louisiana"])
    if any(sorted(y) != list(range(2000, last + 1)) for y in series.values()):
        raise SystemExit("Years missing")
    data = {"first": 2000, "last": last, "places": [{"name": n, "rates": [y[k] for k in sorted(y)]} for n, y in series.items()]}
    OUT.write_text(json.dumps(data, separators=(",", ":")) + "\n")
    print(f"wrote {OUT}: 2000 to {last}", *data["places"], sep="\n")


if __name__ == "__main__":
    main()
