"""Build site/data/history.json: parish population every year since 1970, and Census counts by ZIP since 2000.

Parish, by year: the Census Bureau's intercensal estimates, the versions revised to meet the Census at each
end of the decade. (Not the "postcensal" files published during a decade: those miss the correction. The
1990s one puts Orleans at 458,138 in 2000; the Census counted 484,674.) 1970 and 1980 are April Census
figures, every other year is a July estimate. The 2020s come from site/data/insights.json, so this file
stops at 2019 and only changes when the Census Bureau revises the 2010s again.

Births and deaths, by parish and July-to-June year, from 1981-82 (the 1980 file's first period is 15 months).
The page works out moves as the change in population less births minus deaths, so the three always agree with
the revised populations above. The Census Bureau's own migration figures for 1990 to 2010 don't: they were
made before the next Census corrected the totals. It has 2006-07 Orleans gaining 29,518 people from moves plus
an unexplained 49,385. 2009-10 and 2019-20 are the last year of their files, which the Census Bureau estimates
before the real records are in and normally corrects a year later. These files have no correction, so both are
flagged "early". 2009-10 is plainly off for deaths (Orleans 3,748, against 3,039 and 2,858 either side).

Age: each parish's share of residents in four age groups, every year from 1970 to 2019, from the same
estimates by five-year age band. Only shares are written. Each year's bands must add up to the population above.

ZIP: population counted in the 2000, 2010 and 2020 Censuses. ZIP areas (ZCTAs) were first drawn for
2000, so nothing earlier is comparable. Each Census drew its own boundaries: ZIPs whose land changed by more than
10% are flagged. 2010 to 2020 uses the land in common; no such file covers 2000 to 2010, so that step
compares land area only.

    python3 etl/load_history.py        # run after etl/load_insights.py
"""

from __future__ import annotations

import csv
import io
import json
import zipfile

import requests

from load_insights import BAND_COLS, CENSUS, PARISH_FIPS, ROOT, SAME_LAND, RangeFile, age_shares, moved_boundaries

OUT = ROOT / "site" / "data" / "history.json"
POPEST = CENSUS + "/programs-surveys/popest"
URL_1970S = POPEST + "/tables/1900-1980/counties/totals/e7079co.txt"
URL_1980S = POPEST + "/tables/1980-1990/counties/totals/e8089co.txt"
URL_1990S = POPEST + "/tables/1990-2000/intercensal/st-co/stch-icen{year}.txt"
URL_2000S = POPEST + "/datasets/2000-2010/intercensal/county/co-est00int-tot.csv"
URL_2010S = POPEST + "/datasets/2010-2020/intercensal/county/asrh/cc-est2020int-agesex-22.csv"
AGE_1970S = POPEST + "/tables/1900-1980/counties/asrh/co-asr-7079.csv"
AGE_1980S = POPEST + "/datasets/1980-1990/counties/asrh/pe-02.csv"
AGE_2000S = POPEST + "/datasets/2000-2010/intercensal/county/co-est00int-agesex-5yr.csv"
COMP_1980S = POPEST + "/datasets/1980-1990/counties/totals/comp8090.zip"
COMP_1990S = POPEST + "/tables/1990-2000/estimates-and-change-1990-2000/2000c8_22.txt"
COMP_2000S = POPEST + "/datasets/2010/2010-eval-estimates/co-est2010-alldata.csv"  # later than co-est2009
COMP_2010S = POPEST + "/datasets/2010-2020/counties/totals/co-est2020-alldata.csv"
EARLY = [2010, 2020]
SF1_2000 = CENSUS + "/census_2000/datasets/Summary_File_1/Louisiana/lageo_uf1.zip"
SF1_2010 = CENSUS + "/programs-surveys/decennial/2010/data/04-Summary_File_1/Louisiana/la2010.sf1.zip"
# Zero-based (start, end) columns in each Census's fixed-width geographic header.
GEO_2000 = {"zip": (160, 165), "land": (172, 186), "pop": (292, 301)}
GEO_2010 = {"zip": (171, 176), "land": (198, 212), "pop": (318, 327)}
MAX_STEP = 0.03  # largest believable jump between two decades' series


def get(session, url: str) -> str:
    resp = session.get(url, timeout=300)
    resp.raise_for_status()
    return resp.content.decode("latin-1")


def text_decade(text: str, first: int, fips: str) -> dict[int, int]:
    """The 1970s and 1980s files: two blocks per decade, each a parish row with five years at the end."""
    rows = [ln.split()[-5:] for ln in text.splitlines() if ln.startswith(f"22{fips} ")]
    if len(rows) != 2:
        raise SystemExit(f"{first}s: expected two rows for {fips}, found {len(rows)}")
    return {first + i: int(v) for i, v in enumerate(rows[0] + rows[1])}


def parishes(session) -> dict[str, dict[int, int]]:
    out = {f: {} for f in PARISH_FIPS}
    for first, url in ((1970, URL_1970S), (1980, URL_1980S)):
        text = get(session, url)
        for f in out:
            out[f].update(text_decade(text, first, f))
    for year in range(1990, 2000):  # one row per age, race, sex and origin; the last column is people
        for f in out:
            out[f][year] = 0
        for ln in get(session, URL_1990S.format(year=year)).splitlines():
            c = ln.split()
            if len(c) > 2 and c[1][:2] == "22" and c[1][2:] in out:
                out[c[1][2:]][year] += int(c[-1])
    for r in csv.DictReader(io.StringIO(get(session, URL_2000S))):
        f = r["COUNTY"].zfill(3)
        if r["STATE"] == "22" and f in out:
            out[f].update({y: int(r[f"POPESTIMATE{y}"]) for y in range(2000, 2011)})
    for r in csv.DictReader(io.StringIO(get(session, URL_2010S))):
        if r["COUNTY"] in out and 2 <= int(r["YEAR"]) <= 11:  # 1 is April 2010; 2 is July 2010 ... 11 is July 2019
            f, year, people = r["COUNTY"], 2008 + int(r["YEAR"]), int(r["POPESTIMATE"])
            # Both decades' files cover July 2010. Orleans really grew 6% that year, so compare those two.
            if year == 2010 and abs(people / out[f][2010] - 1) > 0.005:
                raise SystemExit(f"{PARISH_FIPS[f]}: the 2000s and 2010s files disagree on 2010")
            out[f][year] = people
    return out


def births_deaths(session) -> dict[str, dict[str, dict[int, int]]]:
    """{fips: {"births": {year: n}, "deaths": {year: n}}}, each year ending in June, 1982 to 2020."""
    out = {f: {"births": {}, "deaths": {}} for f in PARISH_FIPS}
    resp = session.get(COMP_1980S, timeout=300)
    resp.raise_for_status()
    with zipfile.ZipFile(io.BytesIO(resp.content)) as z:
        eighties = z.read("comp8090.txt").decode("latin-1").splitlines()
    nineties = [ln.replace(",", "").split() for ln in get(session, COMP_1990S).splitlines()]
    for f, o in out.items():
        # Ten births then ten deaths, 8 columns each: April 1980 to June 1981, ..., July 1989 to March 1990.
        row = next(ln for ln in eighties if ln.startswith(f"B 22{f}"))
        v = [int(row[7 + 8 * i: 15 + 8 * i]) for i in range(20)]
        for kind, vals, block in (("births", v[:10], "4"), ("deaths", v[10:], "5")):
            # Block 4 is births, 5 deaths: the decade, then years back from 1999-2000, then April to June 1990.
            c = [int(x) for x in next(ln for ln in nineties if ln[:2] == [block, "22" + f])[2:14]]
            if sum(c[1:]) != c[0]:
                raise SystemExit(f"{f} {kind}: the 1990s don't add up")
            o[kind].update({1981 + i: vals[i] for i in range(1, 9)})
            o[kind][1990] = vals[9] + c[11]
            o[kind].update({2000 - i: c[1 + i] for i in range(10)})
    for url, years in ((COMP_2000S, range(2001, 2011)), (COMP_2010S, range(2011, 2021))):
        for r in csv.DictReader(io.StringIO(get(session, url))):
            f = r["COUNTY"].zfill(3)
            if r["STATE"] == "22" and f in out:
                for kind in ("births", "deaths"):
                    out[f][kind].update({y: int(r[f"{kind.upper()}{y}"]) for y in years})
    for f, o in out.items():
        if any(sorted(v) != list(range(1982, 2021)) for v in o.values()):
            raise SystemExit(f"{f}: births or deaths missing for some years")
    return out


def ages(session, series: dict[str, dict[int, int]]) -> dict[str, dict[int, list[float]]]:
    """{fips: {year: shares}} for 1970 to 2019."""
    bands = {f: {y: [0] * 18 for y in range(1970, 2020)} for f in PARISH_FIPS}
    for url in (AGE_1970S, AGE_1980S):  # year, place, race and sex, then the 18 bands
        for r in csv.reader(io.StringIO(get(session, url))):
            if len(r) >= 21 and r[1][:2] == "22" and r[1][2:] in bands:
                for i in range(18):
                    bands[r[1][2:]][int(r[0])][i] += int(r[3 + i].replace(",", ""))
    for year in range(1990, 2000):  # band 0 is under 1 and 1 is ages 1 to 4, so both are the first band here
        for ln in get(session, URL_1990S.format(year=year)).splitlines():
            c = ln.split()
            if len(c) > 2 and c[1][:2] == "22" and c[1][2:] in bands:
                bands[c[1][2:]][year][max(0, int(c[2]) - 1)] += int(c[-1])
    for r in csv.DictReader(io.StringIO(get(session, AGE_2000S))):
        f = r["COUNTY"].zfill(3)
        if r["STATE"] == "22" and f in bands and r["SEX"] == "0" and r["AGEGRP"] != "0":
            for y in range(2000, 2010):
                bands[f][y][int(r["AGEGRP"]) - 1] += int(r[f"POPESTIMATE{y}"])
    for r in csv.DictReader(io.StringIO(get(session, URL_2010S))):
        if r["COUNTY"] in bands and 2 <= int(r["YEAR"]) <= 11:
            bands[r["COUNTY"]][2008 + int(r["YEAR"])] = [int(r[f"{c}_TOT"]) for c in BAND_COLS]
    for f, years in bands.items():
        for y, b in years.items():
            # Exact from 1990. Before that the totals are rounded or, in 1970 and 1980, for April not July.
            if abs(sum(b) / series[f][y] - 1) > (0 if y >= 1990 else 0.01):
                raise SystemExit(f"{PARISH_FIPS[f]} {y}: ages add up to {sum(b):,}, not {series[f][y]:,}")
    return {f: {y: age_shares(b) for y, b in years.items()} for f, years in bands.items()}


def check(name: str, years: dict[int, int], after: int) -> None:
    if sorted(years) != list(range(1970, 2020)):
        raise SystemExit(f"{name}: years missing")
    full = {**years, 2020: after}
    for y in (1980, 1990, 2000, 2020):  # 2010 is checked in parishes(), where the files overlap
        if abs(full[y] / full[y - 1] - 1) > MAX_STEP:
            raise SystemExit(f"{name}: {full[y - 1]:,} to {full[y]:,} where the series join at {y}")


def zip_counts(lines, at: dict, zips: set[str]) -> dict[str, tuple[int, int]]:
    """{zip: (people, square metres of land)} from a geographic header: whole ZCTAs in the state (level 871)."""
    out = {}
    for ln in lines:
        if ln[8:11] == "871" and ln[11:13] == "00":
            z, land, pop = (ln[slice(*at[k])] for k in ("zip", "land", "pop"))
            if z in zips:
                out[z] = int(pop), int(land)
    if zips - out.keys():
        raise SystemExit(f"No Census count for {sorted(zips - out.keys())}")
    return out


def main() -> None:
    now = json.loads((ROOT / "site" / "data" / "insights.json").read_text())
    s = requests.Session()
    s.headers["User-Agent"] = "nola-people/1.0 (Census summary file reader)"
    series, vital = parishes(s), births_deaths(s)
    shares = ages(s, series)
    out = []
    for p in now["parishes"]:
        f = next(f for f, n in PARISH_FIPS.items() if n == p["name"])
        years = series[f]
        check(p["name"], years, next(y["population"] for y in p["years"] if y["year"] == 2020))
        out.append({"name": p["name"], "first": 1970, "population": [years[y] for y in sorted(years)],
                    **{k: [v[y] for y in sorted(v)] for k, v in vital[f].items()},
                    "ages": [shares[f][y] for y in sorted(shares[f])]})

    zips = {z["zip"]: z for z in now["zips"]}
    resp = s.get(SF1_2000, timeout=300)
    resp.raise_for_status()
    with zipfile.ZipFile(io.BytesIO(resp.content)) as z:
        c2000 = zip_counts(io.TextIOWrapper(z.open("lageo.uf1"), "latin-1"), GEO_2000, set(zips))
    with zipfile.ZipFile(io.BufferedReader(RangeFile(s, SF1_2010), 1 << 22)) as z:
        c2010 = zip_counts(io.TextIOWrapper(z.open("lageo2010.sf1"), "latin-1"), GEO_2010, set(zips))
    moved = moved_boundaries(s, set(zips))
    rows = []
    for z, i in zips.items():
        a, b = c2000[z][1], c2010[z][1]
        rows.append({"zip": z, "counts": [c2000[z][0], c2010[z][0], i["population"]["old"]],
                     "redrawn": z in moved or min(a, b) / max(a, b) < SAME_LAND})
    data = {"census_years": [2000, 2010, 2020], "vital_first": 1982, "early": EARLY, "parishes": out, "zips": rows}
    OUT.write_text(json.dumps(data, separators=(",", ":")) + "\n")
    if any(r["counts"][2] > r["counts"][0] * 1.05 for r in rows):
        raise SystemExit("A ZIP grew by more than 5%: the page's two groups (about the same, fewer) need a third")
    print(f"wrote {OUT}: {OUT.stat().st_size:,} bytes; redrawn {[r['zip'] for r in rows if r['redrawn']]}")
    for z in rows:
        print(z["zip"], z["counts"], round(c2010[z["zip"]][1] / c2000[z["zip"]][1], 2), moved.get(z["zip"]))


if __name__ == "__main__":
    main()
