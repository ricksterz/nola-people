"""Light regression checks for the published static site and its data files.

Run with: python -m unittest discover -s tests -v
"""

import json
import re
import unittest
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"
DATA = SITE / "data"
PAGES = [SITE / "index.html", SITE / "insights" / "index.html"]


def load(name):
    with open(DATA / name, encoding="utf-8") as f:
        return json.load(f)


class _Refs(HTMLParser):
    def __init__(self):
        super().__init__()
        self.refs = []

    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key in ("src", "href") and value:
                self.refs.append(value)


CANONICALS = {
    SITE / "index.html": "https://people.nolaatlas.com/",
    SITE / "insights" / "index.html": "https://people.nolaatlas.com/insights/",
}


class SiteFilesTest(unittest.TestCase):
    def test_cname_is_the_custom_domain(self):
        self.assertEqual((SITE / "CNAME").read_text().strip(), "people.nolaatlas.com")

    def test_pages_declare_self_canonicals(self):
        for page, url in CANONICALS.items():
            html = page.read_text(encoding="utf-8")
            self.assertIn(f'<link rel="canonical" href="{url}" />', html)

    def test_robots_txt_allows_the_site_and_points_at_the_sitemap(self):
        text = (SITE / "robots.txt").read_text(encoding="utf-8")
        self.assertEqual(
            text,
            "User-agent: *\n"
            "Allow: /\n"
            "Sitemap: https://people.nolaatlas.com/sitemap.xml\n",
        )

    def test_sitemap_lists_the_canonical_page_urls(self):
        root = ET.parse(SITE / "sitemap.xml").getroot()
        ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
        locs = [el.text for el in root.findall("sm:url/sm:loc", ns)]
        self.assertEqual(locs, list(CANONICALS.values()))
        for lastmod in root.findall("sm:url/sm:lastmod", ns):
            self.assertRegex(lastmod.text, r"^\d{4}-\d{2}-\d{2}$")

    def test_local_references_exist(self):
        for page in PAGES:
            parser = _Refs()
            parser.feed(page.read_text(encoding="utf-8"))
            for ref in parser.refs:
                if re.match(r"^(https?:)?//|^#|^mailto:", ref):
                    continue
                target = (page.parent / ref.split("?")[0].split("#")[0]).resolve()
                if target.is_dir():
                    target = target / "index.html"
                self.assertTrue(target.exists(), f"{page.name} references missing {ref}")

    def test_pages_load_their_scripts(self):
        home = (SITE / "index.html").read_text(encoding="utf-8")
        insights = (SITE / "insights" / "index.html").read_text(encoding="utf-8")
        for script in ("common.js", "picker.js", "app.js", "metrics.js"):
            self.assertIn(f'src="{script}"', home)
        for script in ("../common.js", "../picker.js", "insights.js", "../metrics.js"):
            self.assertIn(f'src="{script}"', insights)

    def test_pages_embed_the_shared_feedback_card(self):
        tag = '<script src="https://nolaatlas.com/feedback-widget.js" data-site="people" defer></script>'
        mount = '<div id="nola-feedback"></div>'
        for page in PAGES:
            html = page.read_text(encoding="utf-8")
            self.assertIn(tag, html)
            self.assertIn(mount, html)
            self.assertLess(html.index("</main>"), html.index(mount))
            self.assertLess(html.index(mount), html.index("<footer"))


class DataTest(unittest.TestCase):
    def test_people(self):
        people = load("people.json")
        for key in ("source", "acs_year", "age_groups", "areas", "zips"):
            self.assertIn(key, people)
        zips = [z["zip"] for z in people["zips"]]
        self.assertEqual(len(zips), len(set(zips)), "duplicate ZIP in people.json")
        self.assertGreaterEqual(len(zips), 20)
        for z in people["zips"]:
            self.assertRegex(z["zip"], r"^70\d{3}$")
            self.assertIn(z["area"], people["areas"])
            self.assertGreater(z["population"], 0)
            self.assertEqual(len(z["male"]), len(people["age_groups"]))
            self.assertEqual(len(z["female"]), len(people["age_groups"]))

    def test_insights_and_history_cover_the_same_zips(self):
        people = {z["zip"] for z in load("people.json")["zips"]}
        insights = [z["zip"] for z in load("insights.json")["zips"]]
        history = [z["zip"] for z in load("history.json")["zips"]]
        self.assertEqual(people, set(insights))
        self.assertEqual(people, set(history))
        self.assertEqual(load("history.json")["census_years"], [2000, 2010, 2020])

    def test_state_births(self):
        births = load("state_births.json")
        years = births["last"] - births["first"] + 1
        self.assertEqual(years, 22)
        names = {p["name"] for p in births["places"]}
        self.assertEqual(names, {"Orleans Parish", "Jefferson Parish", "Louisiana"})
        for place in births["places"]:
            self.assertEqual(len(place["rates"]), years)
            for rate in place["rates"]:
                self.assertTrue(0.5 < rate < 4, f"implausible rate {rate}")


if __name__ == "__main__":
    unittest.main()
