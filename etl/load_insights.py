"""Build site/data/insights.json: how the population is changing, by parish and by ZIP.

Parish, by year: Census Population Estimates components of change (births, deaths, domestic and
international migration). The Census Bureau doesn't publish these by ZIP.

Births per woman (total fertility rate), by parish and year: recorded births from the estimates over the
estimates' women by age, using Louisiana's age pattern of births from ACS B13016 (indirect
standardization). Not B13016's own parish rates: that survey counts about a third more births in
Jefferson than are recorded. Swapping in the US or each parish's own pattern moves results by 0.03 or less, and
Louisiana comes out at 1.87 for 2022-23 and 1.79 for 2023-24, either side of its published 1.83 for 2023.

ZIP population: the 2020 Census count vs the ACS vintage in site/data/people.json (B01003), on the same
2020 boundaries. (Not ACS 2015-2019 populations: those rest on pre-2020 estimates that the 2020 Census
later corrected, so e.g. 70131 appears to drop 24% when most of that is the correction.)

ZIP shares: ACS 5-year 2015-2019 vs the current vintage (periods that don't overlap), for the shares
under 20 and 65+ (B01001) and the share who moved in from outside the parish in the past year (B07003).
ZIPs whose Census boundary moved between those periods are flagged, and their shares never called a change.

Age groups by parish: the estimates' April 2020 base vs the latest July, and women per 100 men.

Against the US: ACS current vintage for each parish and the nation, plus change since 2020 from the
estimates.

A change is "clear" only if it exceeds its 90% margin of error.

Only shares are written for age and moves by ZIP, never the counts behind them.

    python3 etl/load_insights.py       # run after etl/load_acs.py
"""

from __future__ import annotations

import csv
import io
import json
import zipfile
from datetime import date, datetime, timezone
from math import sqrt

import requests

from load_acs import BAND_TO_GROUP, FEMALE_FIRST, MALE_FIRST, ROOT, atlas

OUT = ROOT / "site" / "data" / "insights.json"
CENSUS = "https://www2.census.gov"
PEP_URL = CENSUS + "/programs-surveys/popest/datasets/2020-{v}/counties/totals/co-est{v}-alldata.csv"
US_URL = CENSUS + "/programs-surveys/popest/datasets/2020-{v}/state/totals/NST-EST{v}-ALLDATA.csv"
AGESEX_URL = CENSUS + "/programs-surveys/popest/datasets/2020-{v}/counties/asrh/cc-est{v}-agesex-22.csv"
# The 2015-2019 tables exist in the table-based format only under "prototype", with older ZCTA ids.
OLD_URL = CENSUS + "/programs-surveys/acs/summary_file/2019/prototype/5YRData/acsdt5y2019-{table}.dat"
DHC_URL = (CENSUS + "/programs-surveys/decennial/2020/data/demographic-and-housing-characteristics-file/"
           "Louisiana/la2020.dhc.zip")
REL_URL = CENSUS + "/geo/docs/maps-data/data/rel2020/zcta520/tab20_zcta510_zcta520_natl.txt"
OLD_YEAR = 2019
PARISH_FIPS = {"071": "Orleans Parish", "051": "Jefferson Parish"}
SAME_LAND = 0.90  # a ZIP is comparable if at least this share of its land is common to both boundaries


def fetch(session, url: str, prefix: str, table: str, zips: set[str]) -> dict[str, dict]:
    """{zip: {"E001": estimate, "M001": moe}} from one national table file."""
    want = {prefix + z: z for z in zips}
    out = {}
    with session.get(url, stream=True, timeout=120) as resp:
        resp.raise_for_status()
        resp.encoding = "utf-8"
        lines = resp.iter_lines(decode_unicode=True)
        cols = [c.replace(table.upper() + "_", "") for c in next(lines).split("|")]
        for line in lines:
            geo = line[: line.find("|")]
            if geo in want:
                # Negative values are annotation codes; a -555555555 margin means "controlled", i.e. zero.
                out[want[geo]] = {c: max(0.0, float(v or 0)) for c, v in zip(cols[1:], line.split("|")[1:])}
    missing = zips - out.keys()
    if missing:
        raise SystemExit(f"{url}: no rows for {sorted(missing)}")
    return out


def share(row: dict, cells: list[int], total: int = 1) -> tuple[float, float]:
    """Share of the total in these cells, and its 90% margin (Census ACS handbook formula for proportions)."""
    n, d, md = sum(row[f"E{c:03d}"] for c in cells), row[f"E{total:03d}"], row[f"M{total:03d}"]
    mn = sqrt(sum(row[f"M{c:03d}"] ** 2 for c in cells))
    p = n / d
    inner = mn**2 - p**2 * md**2
    return p, sqrt(inner if inner >= 0 else mn**2 + p**2 * md**2) / d


def compare(old: tuple[float, float], new: tuple[float, float], digits: int) -> dict:
    moe = sqrt(old[1] ** 2 + new[1] ** 2)
    diff = new[0] - old[0]
    return {"old": round(old[0], digits), "old_moe": round(old[1], digits),
            "new": round(new[0], digits), "new_moe": round(new[1], digits),
            "change": round(diff, digits), "change_moe": round(moe, digits), "clear": abs(diff) > moe}


class RangeFile(io.RawIOBase):
    """A remote file read by HTTP range, so one member of a 200 MB zip costs only its own bytes."""

    def __init__(self, session, url: str):
        self.session, self.url, self.pos = session, url, 0
        resp = session.head(url, timeout=60)
        resp.raise_for_status()
        self.size = int(resp.headers["content-length"])

    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.pos

    def seek(self, offset, whence=io.SEEK_SET):
        self.pos = offset + {io.SEEK_SET: 0, io.SEEK_CUR: self.pos, io.SEEK_END: self.size}[whence]
        return self.pos

    def readinto(self, buf):
        if self.pos >= self.size:
            return 0
        end = min(self.size, self.pos + len(buf)) - 1
        resp = self.session.get(self.url, headers={"Range": f"bytes={self.pos}-{end}"}, timeout=120)
        if resp.status_code != 206:
            raise OSError(f"{self.url}: no range support ({resp.status_code})")
        buf[: len(resp.content)] = resp.content
        self.pos += len(resp.content)
        return len(resp.content)


def census_2020(session, zips: set[str]) -> dict[str, int]:
    """{zip: 2020 Census population}, from the geographic header of Louisiana's DHC file."""
    out = {}
    with zipfile.ZipFile(io.BufferedReader(RangeFile(session, DHC_URL), 1 << 22)) as z:
        for line in io.TextIOWrapper(z.open("lageo2020.dhc"), "latin-1"):
            f = line.split("|")
            # Summary level 871 is a ZCTA within the state; POP100 is the 91st column.
            if f[2] == "871" and f[9][-5:] in zips:
                out[f[9][-5:]] = int(f[90])
    if zips - out.keys():
        raise SystemExit(f"2020 Census: no count for {sorted(zips - out.keys())}")
    return out


def moved_boundaries(session, zips: set[str]) -> dict[str, float]:
    """{zip: share of land in common} for ZIPs whose 2010 and 2020 Census boundaries differ too much."""
    resp = session.get(REL_URL, timeout=120)
    resp.raise_for_status()
    out = {}
    for r in csv.DictReader(io.StringIO(resp.content.decode("utf-8-sig")), delimiter="|"):
        z = r["GEOID_ZCTA5_10"]
        if z in zips and z == r["GEOID_ZCTA5_20"]:
            common = int(r["AREALAND_PART"]) / max(int(r["AREALAND_ZCTA5_10"]), int(r["AREALAND_ZCTA5_20"]))
            if common < SAME_LAND:
                out[z] = round(common, 2)
    return out


def parishes(session) -> tuple[int, list[dict]]:
    for v in range(date.today().year, date.today().year - 4, -1):
        resp = session.get(PEP_URL.format(v=v), timeout=120)
        if resp.status_code in (401, 403, 404):
            continue
        resp.raise_for_status()
        rows = {r["COUNTY"]: r for r in csv.DictReader(io.StringIO(resp.content.decode("latin-1"))) if r["STATE"] == "22"}
        out = []
        for fips, name in PARISH_FIPS.items():
            r = rows[fips]
            years = [{"year": y, "population": int(r[f"POPESTIMATE{y}"]), "births": int(r[f"BIRTHS{y}"]),
                      "deaths": int(r[f"DEATHS{y}"]), "natural": int(r[f"NATURALCHG{y}"]),
                      "domestic": int(r[f"DOMESTICMIG{y}"]), "international": int(r[f"INTERNATIONALMIG{y}"]),
                      "residual": int(r[f"RESIDUAL{y}"])} for y in range(2020, v + 1)]
            base = int(r["ESTIMATESBASE2020"])
            total = {k: sum(y[k] for y in years) for k in ("natural", "domestic", "international", "residual")}
            total["change"] = years[-1]["population"] - base
            if sum(total[k] for k in ("natural", "domestic", "international", "residual")) != total["change"]:
                raise SystemExit(f"{name}: components don't add up to the total change")
            out.append({"name": name, "base": base, "total": total, "years": years})
        return v, out
    raise SystemExit("No population estimates vintage found")


def fertility(session, vintage: int, acs_year: int) -> list[dict]:
    """Births per woman for each parish and Louisiana, for each July-to-June year."""
    with session.get(atlas.ACS_TABLE_URL.format(year=acs_year, table="b13016"), stream=True, timeout=120) as resp:
        resp.raise_for_status()
        resp.encoding = "utf-8"
        lines = resp.iter_lines(decode_unicode=True)
        cols = next(lines).split("|")
        la = next(dict(zip(cols, ln.split("|"))) for ln in lines if ln.startswith("0400000US22|"))
    # Seven age groups, 15-19 to 45-50: women with a birth in the past year (003-009) and without (011-017).
    with_birth = [float(la[f"B13016_E{3 + i:03d}"]) for i in range(7)]
    pattern = [b / (b + float(la[f"B13016_E{11 + i:03d}"])) for i, b in enumerate(with_birth)]

    def rows(url):
        resp = session.get(url.format(v=vintage), timeout=120)
        resp.raise_for_status()
        return csv.DictReader(io.StringIO(resp.content.decode("latin-1")))

    names = {**PARISH_FIPS, "LA": "Louisiana"}
    women: dict = {}
    for r in rows(AGESEX_URL):
        if int(r["YEAR"]) >= 2:  # 1 is the April 2020 base; 2 is July 2020, 3 is July 2021, ...
            for k in (r["COUNTY"], "LA"):
                w = women.setdefault((k, 2018 + int(r["YEAR"])), [0] * 7)
                for i, g in enumerate(("1519", "2024", "2529", "3034", "3539", "4044", "4549")):
                    w[i] += int(r[f"AGE{g}_FEM"])
    births: dict = {}
    for r in rows(PEP_URL):
        if r["STATE"] == "22" and r["COUNTY"] != "000":
            for y in range(2021, vintage + 1):
                for k in (r["COUNTY"], "LA"):
                    births[k, y] = births.get((k, y), 0) + int(r[f"BIRTHS{y}"])

    def rate(k, y):
        mid = [(a + b) / 2 for a, b in zip(women[k, y - 1], women[k, y])]
        expected = sum(p * w for p, w in zip(pattern, mid))
        return round(5 * sum(pattern) * births[k, y] / expected, 2)

    return [{"name": n, "years": [{"year": y, "rate": rate(k, y)} for y in range(2021, vintage + 1)]} for k, n in names.items()]


# Four groups that every decade's files can fill, so shares can run back to 1970 (load_history.py). Each is a
# range of the 18 five-year bands, 0-4 to 85+.
LONG_AGES = {"Under 20": (0, 4), "20–44": (4, 9), "45–64": (9, 13), "65 and over": (13, 18)}
BAND_COLS = ["AGE04", "AGE59", *(f"AGE{a}{a + 4}" for a in range(10, 85, 5)), "AGE85PLUS"]


def age_shares(bands: list[int]) -> list[float]:
    return [round(sum(bands[a:b]) / sum(bands), 4) for a, b in LONG_AGES.values()]


AGES = {"Under 18": ["UNDER5", "AGE513", "AGE1417"], "18–24": ["AGE1824"], "25–34": ["AGE2529", "AGE3034"],
        "35–44": ["AGE3539", "AGE4044"], "45–64": ["AGE4564"], "65+": ["AGE65PLUS"]}


def ages(session, vintage: int) -> list[dict]:
    """Each parish's change by age group since April 2020, and women per 100 men now."""
    resp = session.get(AGESEX_URL.format(v=vintage), timeout=120)
    resp.raise_for_status()
    rows = {(r["COUNTY"], int(r["YEAR"])): r for r in csv.DictReader(io.StringIO(resp.content.decode("latin-1")))}
    last = max(y for _, y in rows)
    if last != vintage - 2018:
        raise SystemExit(f"Age estimates end at code {last}, expected {vintage - 2018}")
    out = []
    for fips, name in PARISH_FIPS.items():
        old, new = rows[fips, 1], rows[fips, last]
        groups = []
        for g, cols in AGES.items():
            a, b, f, m = (sum(int(r[f"{c}_{s}"]) for c in cols) for r, s in
                          ((old, "TOT"), (new, "TOT"), (new, "FEM"), (new, "MALE")))
            groups.append({"group": g, "old": a, "new": b, "pct": round(b / a - 1, 4), "women_per_100_men": round(100 * f / m)})
        if sum(g["new"] for g in groups) != int(new["POPESTIMATE"]):
            raise SystemExit(f"{name}: age groups don't add up to the population")
        years = []
        for y in range(2020, vintage + 1):  # code 2 is July 2020
            r = rows[fips, y - 2018]
            bands = [int(r[f"{c}_TOT"]) for c in BAND_COLS]
            if sum(bands) != int(r["POPESTIMATE"]):
                raise SystemExit(f"{name} {y}: five-year age bands don't add up to the population")
            years.append({"year": y, "shares": age_shares(bands)})
        out.append({"name": name, "groups": groups, "long_groups": list(LONG_AGES), "years": years,
                    "women_per_100_men": round(100 * int(new["POPEST_FEM"]) / int(new["POPEST_MALE"]))})
    return out


def versus_us(session, vintage: int, acs_year: int, ps: list[dict]) -> list[dict]:
    """Each measure for the US and the parishes: [value, 90% margin], and whether a parish clearly differs."""
    ids = {"United States": "0100000US", **{n: "0500000US22" + f for f, n in PARISH_FIPS.items()}}

    def table(t):
        rows = fetch(session, atlas.ACS_TABLE_URL.format(year=acs_year, table=t), "", t, set(ids.values()))
        return {n: rows[i] for n, i in ids.items()}

    seniors = [first + i for first in (MALE_FIRST, FEMALE_FIRST) for i, g in enumerate(BAND_TO_GROUP) if g >= 13]
    resp = session.get(US_URL.format(v=vintage), timeout=120)
    resp.raise_for_status()
    us = next(r for r in csv.DictReader(io.StringIO(resp.content.decode("latin-1"))) if r["SUMLEV"] == "010")
    growth = {"United States": (int(us[f"POPESTIMATE{vintage}"]) / int(us["ESTIMATESBASE2020"]) - 1, 0.0),
              **{p["name"]: (p["total"]["change"] / p["base"], 0.0) for p in ps}}
    measures = [("growth", "Population since 2020", "change", growth)]
    for key, label, t, cells in (("over65", "Age 65 and over", "b01001", seniors),
                                 ("alone", "Households of one person", "b11001", [8]),
                                 ("degree", "Bachelor's degree or higher", "b15003", [22, 23, 24, 25]),
                                 ("home", "Work from home", "b08301", [21])):
        measures.append((key, label, "share", {n: share(r, cells) for n, r in table(t).items()}))
    measures.append(("income", "Median household income", "money",
                     {n: (r["E001"], r["M001"]) for n, r in table("b19013").items()}))
    out = []
    for key, label, kind, vals in measures:
        u = vals["United States"]
        digits = 0 if kind == "money" else 4
        out.append({"key": key, "label": label, "kind": kind, "places": [
            {"name": n, "value": round(v, digits), "moe": round(m, digits),
             "clear": n != "United States" and abs(v - u[0]) > sqrt(m**2 + u[1] ** 2)} for n, (v, m) in vals.items()]})
    return out


def headline(ps: list[dict]) -> str:
    def says(p):
        c = p["total"]["change"]
        return f"{p['name']} has {'lost' if c < 0 else 'gained'} {abs(c):,} people"
    text = "Since the 2020 Census, " + " and ".join(says(p) for p in ps) + "."
    if all(p["total"]["change"] < 0 and p["total"]["natural"] >= 0 and p["total"]["domestic"] < 0 for p in ps):
        text += " More people moved away to other parts of the US than arrived; births still outnumber deaths."
    return text


def main() -> None:
    people = json.loads((ROOT / "site" / "data" / "people.json").read_text())
    new_year, info = people["acs_year"], {z["zip"]: z for z in people["zips"]}
    if new_year - 4 <= OLD_YEAR:
        raise SystemExit("The two ACS periods overlap; they can't be compared")
    zips = set(info)
    s = requests.Session()
    s.headers["User-Agent"] = "nola-people/1.0 (Census summary file reader)"
    old = {t: fetch(s, OLD_URL.format(table=t), "8600000US", t, zips) for t in ("b01001", "b07003")}
    new = {t: fetch(s, atlas.ACS_TABLE_URL.format(year=new_year, table=t), "860Z200US", t, zips)
           for t in ("b01003", "b01001", "b07003")}
    bands = lambda keep: [first + i for first in (MALE_FIRST, FEMALE_FIRST) for i, g in enumerate(BAND_TO_GROUP) if keep(g)]  # noqa: E731
    under20, over65 = bands(lambda g: g < 4), bands(lambda g: g >= 13)
    newcomers = [10, 13, 16]  # B07003: from another parish, another state, abroad
    moved = moved_boundaries(s, zips)
    counted = census_2020(s, zips)
    rows = []
    for z, i in info.items():
        b = new["b01003"][z]
        pop = compare((counted[z], 0), (b["E001"], b["M001"]), 0)
        pop["pct"] = round(b["E001"] / counted[z] - 1, 4)
        pop["pct_moe"] = round(b["M001"] / counted[z], 4)
        shares = {k: compare(share(old[t][z], cells), share(new[t][z], cells), 3)
                  for k, t, cells in (("under20", "b01001", under20), ("over65", "b01001", over65),
                                      ("newcomers", "b07003", newcomers))}
        if z in moved:
            for v in shares.values():
                v["clear"] = False
        rows.append({
            "zip": z, "name": i["name"], "area": i["area"], "same_land": moved.get(z),
            "population": pop, **shares,
        })
    vintage, ps = parishes(s)
    data = {
        "built_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "estimates_vintage": vintage, "periods": [f"{OLD_YEAR - 4}–{OLD_YEAR}", f"{new_year - 4}–{new_year}"],
        "headline": headline(ps), "fertility": fertility(s, vintage, new_year),
        "ages": ages(s, vintage), "versus_us": versus_us(s, vintage, new_year, ps), "areas": people["areas"], "parishes": ps, "zips": rows,
    }
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"wrote {OUT}: {len(rows)} ZIPs, estimates to {vintage}, moved boundaries {moved}")


if __name__ == "__main__":
    main()
