# NOLA Atlas People

Census population by ZIP for New Orleans and East Jefferson: age and sex, population, and median
household income, plus the Louisiana Department of Health's births per woman by parish. Static site in `site/` (no build step); data from `etl/load_acs.py`.

## Refresh the data

```bash
python3 etl/load_acs.py            # newest published ACS 5-year vintage
python3 etl/load_acs.py --year 2024
```

Reads the Census Bureau's keyless ACS table-based summary files, the same way NOLA Atlas's
`etl/load_costs.py` does, and takes the ZIP list and names from a NOLA Atlas checkout
(`NOLA_HOUSING_DIR`, default `~/nola-housing`). The next 5-year release (2021–2025) is due in
December; rerun then.

### Insights page

```bash
python3 etl/load_insights.py       # after load_acs.py; writes site/data/insights.json
```

`site/insights/` shows why each parish's population changed (Census Population Estimates, new every
March), ZIP population since the 2020 Census count, and ZIP shares (65+, under 20, newcomers) for
2015-2019 against the current ACS. Don't compare ZIP populations with ACS 2015-2019: it predates the
2020 Census correction. The loader's docstring has the details.

```bash
python3 etl/load_history.py        # after load_insights.py; writes site/data/history.json
```

Parish population and age shares every year from 1970 to 2019, births and deaths from 1981-82 to 2019-20 (the page adds the 2020s from `insights.json`) and ZIP
counts from the 2000, 2010 and 2020 Censuses. It's settled history: rerun only if the Census Bureau
revises it. ZIP areas (ZCTAs) start with 2000, so nothing earlier is comparable.

```bash
python3 etl/load_state_births.py   # writes site/data/state_births.json
```

The Louisiana Department of Health's births per woman, 2000 to 2021, shown beside our own estimate. Its
terms ask for credit and forbid trying to identify anyone. Never request the service's `SecureValue` field.

## Run locally

```bash
cd site && python3 -m http.server 8765
```

Links: `?zip=70115` opens one ZIP, `?zip=70115,70118` several, no parameter all of them.
NOLA Atlas address reports link here with `?zip=`.

## Deploy

GitHub Pages, from `.github/workflows/pages.yml`: every push to `main` publishes `site/`.
`site/CNAME` holds the custom domain. DNS: `CNAME people -> ricksterz.github.io`.
