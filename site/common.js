// Helpers shared by the People page (app.js) and Insights (insights/insights.js). Load first.
// The theme button calls the page's own render().
"use strict";

const NS = "http://www.w3.org/2000/svg";
const AREA_VAR = { "New Orleans": "--a-no", "Metairie": "--a-me", "Other East Jefferson": "--a-ej" };
const fmt = new Intl.NumberFormat("en-US");
const money = (v) => (v == null ? "—" : "$" + fmt.format(Math.round(v)));
const moneyK = (v) => "$" + Math.round(v / 1000) + "K";
const pct = (v) => (v == null || !isFinite(v) ? "—" : (v * 100).toFixed(1) + "%");

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const areaColor = (a) => css(AREA_VAR[a]);

function el(tag, attrs = {}, parent) {
  const n = tag.startsWith("svg:") ? document.createElementNS(NS, tag.slice(4)) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "text") n.textContent = v;
    else if (v != null) n.setAttribute(k, v);
  }
  if (parent) parent.appendChild(n);
  return n;
}
const svgEl = (tag, attrs, parent) => el("svg:" + tag, attrs, parent);

// ---------- tooltip ----------
const tip = document.getElementById("tip");
function showTip(evt, html) {
  tip.innerHTML = html;
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  const x = Math.min(evt.clientX + 14, window.innerWidth - r.width - 8);
  const y = evt.clientY + 14 + r.height > window.innerHeight ? evt.clientY - r.height - 10 : evt.clientY + 14;
  tip.style.left = Math.max(8, x) + "px";
  tip.style.top = y + "px";
}
const hideTip = () => { tip.hidden = true; };
function hover(node, html) {
  node.addEventListener("pointermove", (e) => showTip(e, html()));
  node.addEventListener("pointerleave", hideTip);
  node.addEventListener("pointerdown", (e) => showTip(e, html()));
}
document.addEventListener("scroll", hideTip, { passive: true });

// A bar rounded (4px) only at its data end, flat on the baseline.
function barPath(x, y, w, h, dir) {
  const r = Math.min(4, w, h / 2);
  if (w <= 0) return "";
  if (dir === "right") return `M${x},${y}h${w - r}a${r},${r} 0 0 1 ${r},${r}v${h - 2 * r}a${r},${r} 0 0 1 ${-r},${r}h${-(w - r)}z`;
  return `M${x + w},${y}h${-(w - r)}a${r},${r} 0 0 0 ${-r},${r}v${h - 2 * r}a${r},${r} 0 0 0 ${r},${r}h${w - r}z`;
}

// ---------- theme ----------
// The page's head sets the starting theme; the CSS picks the sun or moon.
const themeButton = document.getElementById("theme");
function labelTheme() {
  const label = document.documentElement.dataset.theme === "light" ? "Switch to dark mode" : "Switch to light mode";
  themeButton.setAttribute("aria-label", label);
  themeButton.title = label;
}
labelTheme();
// One cookie on nolaatlas.com, so the choice carries to and from NOLA Atlas (its lib/themeChoice.js
// writes the same one). Set only by the button. The Privacy Policy covers it.
function saveTheme(theme) {
  const shared = /(^|\.)nolaatlas\.com$/.test(location.hostname);
  try {
    document.cookie = `atlas_theme=${theme}; Path=/; Max-Age=31536000; SameSite=Lax${shared ? "; Domain=nolaatlas.com; Secure" : ""}`;
  } catch {}
}
// Each visit extends a choice already made: Safari drops cookies set by scripts after 7 days.
try {
  const saved = /(?:^|; )atlas_theme=(light|dark)(?:;|$)/.exec(document.cookie);
  if (saved) saveTheme(saved[1]);
} catch {}
themeButton.addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
  document.documentElement.dataset.theme = next;
  labelTheme();
  saveTheme(next);
  render();
});

// ---------- disclaimer, the same on both pages ----------
document.getElementById("disclaimer").innerHTML = `
  <h2>Disclaimer</h2>
  <p><b>Estimates, not exact counts.</b> Most figures come from Census Bureau surveys and yearly estimates, which have margins of error and get revised. Births per woman on Insights come from the Louisiana Department of Health and our own calculation, and have no published margin of error. Figures are shown as is, and may be wrong or out of date. Census ZIP areas (ZCTAs) don't match postal ZIP codes exactly.</p>
  <p><b>General information only.</b> This isn't financial, investment, legal, medical, insurance or real estate advice, and it doesn't predict population, home values or anything else. Check with a licensed professional before relying on it.</p>
  <p><b>About places, not people.</b> Every figure is a total, median or share for a whole ZIP or parish. Nothing here identifies a person or household, or tells you about any one resident. Don't try to use it to identify anyone.</p>
  <p><b>Use it fairly.</b> Don't use it to decide anyone's eligibility for housing, credit, insurance or employment, to steer people toward or away from an area, or to discriminate against anyone, including under the Fair Housing Act. NOLA Atlas is not a consumer reporting agency.</p>
  <p><b>Independent.</b> NOLA Atlas uses data from the U.S. Census Bureau and the Louisiana Department of Health but isn't affiliated with, endorsed or certified by either agency, the City of New Orleans or either parish. What we say about the figures is our own reading, not theirs.</p>
  <p><b>Terms and privacy.</b> People is covered by the NOLA Atlas <a href="https://nolaatlas.com/terms/">Terms of Use</a> and <a href="https://nolaatlas.com/privacy/">Privacy Policy</a>.</p>
  <p>Something look wrong? <a href="mailto:hello@nolaatlas.com">hello@nolaatlas.com</a></p>`;
