# NOLA Atlas People

Census population by ZIP for New Orleans and East Jefferson: age and sex, population, and median
household income. Static site in `site/` (no build step); data from `etl/load_acs.py`.

## Refresh the data

```bash
python3 etl/load_acs.py            # newest published ACS 5-year vintage
python3 etl/load_acs.py --year 2024
```

Reads the Census Bureau's keyless ACS table-based summary files, the same way NOLA Atlas's
`etl/load_costs.py` does, and takes the ZIP list and names from a NOLA Atlas checkout
(`NOLA_HOUSING_DIR`, default `~/nola-housing`). The next 5-year release (2021–2025) is due in
December; rerun then.

## Run locally

```bash
cd site && python3 -m http.server 8765
```

Links: `?zip=70115` opens one ZIP, `?zip=70115,70118` several, no parameter all of them.
NOLA Atlas address reports link here with `?zip=`.

## Deploy

Publish the `site/` folder to any static host and point `people.nolaatlas.com` at it:

- GitHub Pages: add `site/CNAME` containing `people.nolaatlas.com`, then a DNS record
  `CNAME people -> <github-user>.github.io`.
- Cloudflare Pages: output directory `site`, add the custom domain in the Pages project
  (it creates `CNAME people -> <project>.pages.dev`).
