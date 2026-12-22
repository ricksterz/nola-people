// NOLA Atlas People: Census ACS population by ZIP. No build step; data/people.json comes from etl/load_acs.py.
// Selection lives in the URL (?zip=70115,70118; no parameter = every ZIP; ?zip= = none), so links share it.
"use strict";

const NS = "http://www.w3.org/2000/svg";
const AREA_VAR = { "New Orleans": "--a-no", "Metairie": "--a-me", "Other East Jefferson": "--a-ej" };
const fmt = new Intl.NumberFormat("en-US");
const money = (v) => (v == null ? "—" : "$" + fmt.format(Math.round(v)));
const moneyK = (v) => "$" + Math.round(v / 1000) + "K";
const pct = (v) => (v == null || !isFinite(v) ? "—" : (v * 100).toFixed(1) + "%");

let DATA, ZIPS, selected, sortKey = "population", sortDir = -1;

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

// ---------- selection & URL ----------
function readUrl() {
  const p = new URLSearchParams(location.search);
  if (!p.has("zip")) return new Set(ZIPS.map((z) => z.zip));
  const want = p.get("zip").split(/[,\s]+/).filter(Boolean);
  return new Set(ZIPS.filter((z) => want.includes(z.zip)).map((z) => z.zip));
}
function writeUrl() {
  const p = new URLSearchParams(location.search);
  if (selected.size === ZIPS.length) p.delete("zip");
  else p.set("zip", [...selected].sort().join(","));
  const q = p.toString().replace(/%2C/g, ",");
  history.replaceState(null, "", location.pathname + (q ? "?" + q : "") + location.hash);
}
function setSelection(s) { selected = s; writeUrl(); render(); }

// ---------- picker: area buttons, ZIP search, chips for the picked ZIPs ----------
const allZips = () => ZIPS.map((z) => z.zip);
const areaZips = (a) => ZIPS.filter((z) => z.area === a).map((z) => z.zip);
const sameSet = (a, b) => a.length === b.size && a.every((z) => b.has(z));
/** Which area button the selection matches exactly ("all", an area name), or null for a custom pick. */
function preset() {
  if (sameSet(allZips(), selected)) return "all";
  return DATA.areas.find((a) => sameSet(areaZips(a), selected)) || null;
}
/** Add or remove one ZIP. From an area view, a ZIP starts a fresh comparison of its own. */
function toggleZip(zip) {
  if (preset()) return setSelection(new Set([zip]));
  const s = new Set(selected);
  s.has(zip) ? s.delete(zip) : s.add(zip);
  setSelection(s.size ? s : new Set(allZips()));
}
document.querySelectorAll("[data-pick]").forEach((b) =>
  b.addEventListener("click", () => setSelection(new Set(b.dataset.pick === "all" ? allZips() : areaZips(b.dataset.pick))))
);

function renderPicker() {
  const p = preset();
  document.querySelectorAll("[data-pick]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.pick === p)));
  const host = document.getElementById("tokens");
  host.innerHTML = "";
  if (p) {
    const n = p === "all" ? ZIPS.length : areaZips(p).length;
    el("span", { class: "hint", text: `Showing ${p === "all" ? "all " + n + " ZIPs" : n + " ZIPs in " + p}. Search for a ZIP to look at it alone, then add others to compare.` }, host);
    return;
  }
  for (const z of sel()) {
    const t = el("span", { class: "token" }, host);
    el("span", { class: "area-dot", style: `background:${areaColor(z.area)}` }, t);
    el("b", { text: z.zip }, t);
    t.append(z.name);
    const x = el("button", { type: "button", class: "token-x", "aria-label": `Remove ${z.zip} ${z.name}` }, t);
    x.textContent = "×";
    x.addEventListener("click", () => toggleZip(z.zip));
  }
  const reset = el("button", { type: "button", class: "link-btn", text: "Show all ZIPs" }, host);
  reset.addEventListener("click", () => setSelection(new Set(allZips())));
}

// Combobox (WAI-ARIA pattern): type to filter, arrows to move, Enter to pick, Escape to close.
const q = document.getElementById("zipq");
const list = document.getElementById("zipopts");
let matches = [], active = -1;
function norm(t) { return t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
function openList() {
  const term = norm(q.value.trim());
  matches = ZIPS.filter((z) => !term || z.zip.startsWith(term) || norm(z.name).includes(term) || norm(z.area).includes(term))
    .sort((a, b) => (term && a.zip.startsWith(term) ? -1 : 0) - (term && b.zip.startsWith(term) ? -1 : 0) || b.population - a.population);
  active = matches.length ? 0 : -1;
  drawList();
}
function drawList() {
  list.innerHTML = "";
  const custom = !preset();
  if (!matches.length) {
    el("li", { class: "opt-empty", text: "No ZIP matches. Try a number like 70115 or a name like Gentilly." }, list);
  }
  matches.forEach((z, i) => {
    const on = custom && selected.has(z.zip);
    const li = el("li", { role: "option", id: "opt-" + z.zip, class: "opt" + (i === active ? " active" : ""), "aria-selected": String(on) }, list);
    el("span", { class: "area-dot", style: `background:${areaColor(z.area)}` }, li);
    el("b", { text: z.zip }, li);
    el("span", { class: "opt-name", text: z.name }, li);
    el("span", { class: "opt-meta", text: on ? "✓ In comparison" : fmt.format(z.population) + " people" }, li);
    li.addEventListener("pointerdown", (e) => { e.preventDefault(); pick(z.zip); });
  });
  list.hidden = false;
  q.setAttribute("aria-expanded", "true");
  q.setAttribute("aria-activedescendant", active >= 0 ? "opt-" + matches[active].zip : "");
  if (active >= 0) document.getElementById("opt-" + matches[active].zip)?.scrollIntoView({ block: "nearest" });
}
function closeList() {
  list.hidden = true;
  q.setAttribute("aria-expanded", "false");
  q.removeAttribute("aria-activedescendant");
}
function pick(zip) {
  toggleZip(zip);
  q.value = "";
  openList();
}
q.addEventListener("input", openList);
q.addEventListener("focus", openList);
q.addEventListener("blur", closeList);
q.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (list.hidden) return openList();
    if (!matches.length) return;
    active = (active + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
    drawList();
  } else if (e.key === "Enter") {
    if (active >= 0 && !list.hidden) { e.preventDefault(); pick(matches[active].zip); }
  } else if (e.key === "Escape") {
    if (!list.hidden) { e.preventDefault(); closeList(); } else q.value = "";
  }
});

// ---------- aggregates ----------
function sel() { return ZIPS.filter((z) => selected.has(z.zip)); }
function totals(rows) {
  const n = DATA.age_groups.length;
  const male = Array(n).fill(0), female = Array(n).fill(0);
  let pop = 0, moe2 = 0;
  for (const z of rows) {
    pop += z.population;
    moe2 += (z.population_moe || 0) ** 2;
    z.male.forEach((v, i) => (male[i] += v));
    z.female.forEach((v, i) => (female[i] += v));
  }
  const both = male.map((v, i) => v + female[i]);
  const sum = (a, b) => both.slice(a, b).reduce((s, v) => s + v, 0);
  return { pop, moe: Math.round(Math.sqrt(moe2)), male, female, under20: sum(0, 4) / sum(0, n), over65: sum(13, n) / sum(0, n), binTotal: sum(0, n) };
}

// ---------- KPIs ----------
function renderKpis(rows, t) {
  const host = document.getElementById("kpis");
  host.innerHTML = "";
  const card = (label, value, sub) => {
    const c = el("div", { class: "kpi" }, host);
    el("div", { class: "label", text: label }, c);
    el("div", { class: "value", text: value }, c);
    el("div", { class: "sub", text: sub }, c);
  };
  if (!rows.length) { card("Population", "—", "Pick at least one ZIP"); return; }
  const scope = rows.length === ZIPS.length ? "All " + rows.length + " ZIPs" : rows.length === 1 ? rows[0].name : rows.length + " ZIPs selected";
  card("Population", fmt.format(t.pop), `${scope} · ±${fmt.format(t.moe)}`);
  card("Under 20", pct(t.under20), "About " + fmt.format(Math.round(t.under20 * t.pop / 10) * 10) + " people");
  card("Age 65 and over", pct(t.over65), "About " + fmt.format(Math.round(t.over65 * t.pop / 10) * 10) + " people");
  const inc = rows.map((z) => z.median_household_income).filter((v) => v != null);
  if (rows.length === 1) card("Median household income", money(inc[0]), rows[0].median_age != null ? `Median age ${rows[0].median_age}` : "");
  else card("Median household income", inc.length ? `${moneyK(Math.min(...inc))}–${moneyK(Math.max(...inc))}` : "—", "Range across selected ZIPs");
}

// ---------- pyramid ----------
function renderPyramid(rows, t) {
  const host = document.getElementById("pyramid");
  host.innerHTML = "";
  const groups = DATA.age_groups, n = groups.length;
  const W = Math.max(300, host.clientWidth || 520), rowH = 18, top = 6, mid = 44, H = top + n * rowH + 28;
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Population pyramid by age and sex" }, host);
  document.getElementById("pyr-note").textContent = rows.length
    ? `Share of the selected population in each five-year age group. Men ${pct(t.male.reduce((a, b) => a + b, 0) / t.binTotal)}, women ${pct(t.female.reduce((a, b) => a + b, 0) / t.binTotal)}.`
    : "";
  if (!rows.length) { svgEl("text", { x: W / 2, y: H / 2, "text-anchor": "middle", class: "empty", text: "Pick a ZIP to see its age profile" }, svg); return; }
  const half = (W - mid) / 2, cx = W / 2;
  const maxShare = Math.max(...t.male, ...t.female) / t.binTotal;
  const step = maxShare > 0.06 ? 0.02 : 0.01;
  const xmax = Math.ceil(maxShare / step) * step;
  const sx = (v) => (v / xmax) * (half - 4);
  for (let v = step; v <= xmax + 1e-9; v += step) {
    for (const s of [-1, 1]) {
      const x = cx + s * (mid / 2 + sx(v));
      svgEl("line", { x1: x, x2: x, y1: top, y2: top + n * rowH, class: "grid-line" }, svg);
      svgEl("text", { x, y: H - 10, "text-anchor": "middle", text: Math.round(v * 100) + "%" }, svg);
    }
  }
  const mColor = css("--men"), fColor = css("--women");
  groups.forEach((g, i) => {
    const y = top + (n - 1 - i) * rowH;
    const m = t.male[i] / t.binTotal, f = t.female[i] / t.binTotal;
    const bh = rowH - 4;
    const mw = sx(m), fw = sx(f);
    svgEl("path", { d: barPath(cx - mid / 2 - mw, y + 2, mw, bh, "left"), fill: mColor }, svg);
    svgEl("path", { d: barPath(cx + mid / 2, y + 2, fw, bh, "right"), fill: fColor }, svg);
    svgEl("text", { x: cx, y: y + rowH / 2 + 4, "text-anchor": "middle", class: "lab", text: g }, svg);
    const hit = svgEl("rect", { x: 0, y, width: W, height: rowH, class: "hit" }, svg);
    hover(hit, () => `<b>Age ${g}</b><br>Men about ${fmt.format(t.male[i])} (${pct(m)})<br>Women about ${fmt.format(t.female[i])} (${pct(f)})`);
  });
  svgEl("text", { x: cx - mid / 2 - 4, y: H, "text-anchor": "end", text: "← Men" }, svg);
  svgEl("text", { x: cx + mid / 2 + 4, y: H, text: "Women →" }, svg);
}
// A bar rounded (4px) only at its data end, flat on the baseline.
function barPath(x, y, w, h, dir) {
  const r = Math.min(4, w, h / 2);
  if (w <= 0) return "";
  if (dir === "right") return `M${x},${y}h${w - r}a${r},${r} 0 0 1 ${r},${r}v${h - 2 * r}a${r},${r} 0 0 1 ${-r},${r}h${-(w - r)}z`;
  return `M${x + w},${y}h${-(w - r)}a${r},${r} 0 0 0 ${-r},${r}v${h - 2 * r}a${r},${r} 0 0 0 ${r},${r}h${w - r}z`;
}

// ---------- population bars ----------
function renderPopBars(rows) {
  const host = document.getElementById("popbars");
  host.innerHTML = "";
  const leg = document.getElementById("area-legend");
  leg.innerHTML = "";
  for (const a of DATA.areas) {
    const it = el("span", { class: "item" }, leg);
    el("span", { class: "sw", style: `background:${areaColor(a)}` }, it);
    it.append(a);
  }
  const W = Math.max(300, host.clientWidth || 520), rowH = 20, right = 64, left = W < 440 ? 120 : 168;
  const list = [...rows].sort((a, b) => b.population - a.population);
  const H = Math.max(60, list.length * rowH + 4);
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Population of each selected ZIP" }, host);
  if (!list.length) { svgEl("text", { x: W / 2, y: H / 2, "text-anchor": "middle", class: "empty", text: "No ZIPs selected" }, svg); return; }
  const max = Math.max(...ZIPS.map((z) => z.population)); // fixed scale, so bars don't jump as you filter
  const sx = (v) => (v / max) * (W - left - right);
  list.forEach((z, i) => {
    const y = i * rowH;
    const label = `${z.zip} ${z.name}`;
    svgEl("text", { x: left - 8, y: y + rowH / 2 + 4, "text-anchor": "end", class: "lab", text: label.length > (left / 6.2) ? label.slice(0, Math.floor(left / 6.2) - 1) + "…" : label }, svg);
    svgEl("path", { d: barPath(left, y + 3, sx(z.population), rowH - 6, "right"), fill: areaColor(z.area) }, svg);
    svgEl("text", { x: left + sx(z.population) + 6, y: y + rowH / 2 + 4, class: "val", text: fmt.format(z.population) }, svg);
    const hit = svgEl("rect", { x: 0, y, width: W, height: rowH, class: "hit clickable" }, svg);
    hit.addEventListener("click", () => { hideTip(); setSelection(new Set([z.zip])); });
    hover(hit, () => `<b>${z.zip} · ${z.name}</b><br>${z.area}<br>Population ${fmt.format(z.population)} ± ${fmt.format(z.population_moe)}`);
  });
}

// ---------- income strip ----------
function renderIncome() {
  const host = document.getElementById("income");
  host.innerHTML = "";
  const W = Math.max(300, host.clientWidth || 1040), left = W < 600 ? 96 : 150, right = 20, laneH = 40, top = 8;
  const H = top + DATA.areas.length * laneH + 26;
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Median household income for each ZIP, by area" }, host);
  const vals = ZIPS.map((z) => z.median_household_income).filter((v) => v != null);
  const xmax = Math.ceil(Math.max(...vals) / 20000) * 20000;
  const sx = (v) => left + (v / xmax) * (W - left - right);
  const tick = W < 600 ? 40000 : 20000;
  for (let v = 0; v <= xmax; v += tick) {
    svgEl("line", { x1: sx(v), x2: sx(v), y1: top, y2: H - 22, class: "grid-line" }, svg);
    svgEl("text", { x: sx(v), y: H - 6, "text-anchor": "middle", text: moneyK(v) }, svg);
  }
  DATA.areas.forEach((a, li) => {
    const cy = top + li * laneH + laneH / 2;
    svgEl("text", { x: left - 12, y: cy + 4, "text-anchor": "end", class: "lab", text: W < 600 && a === "Other East Jefferson" ? "Other E. Jeff." : a }, svg);
    // Nudge dots that would overlap up and down within the lane.
    const pts = ZIPS.filter((z) => z.area === a && z.median_household_income != null).sort((p, q) => p.median_household_income - q.median_household_income);
    let lastX = -1e9, k = 0;
    for (const z of pts) {
      const x = sx(z.median_household_income);
      const r = W < 600 ? 5 : 7;
      k = x - lastX < 2 * r ? k + 1 : 0;
      lastX = x;
      const dy = [0, -1, 1][k % 3] * (r + 3);
      const on = selected.has(z.zip);
      const c = svgEl("circle", { cx: x, cy: cy + dy, r, fill: areaColor(a), class: "dot" + (on ? "" : " off") }, svg);
      hover(c, () => `<b>${z.zip} · ${z.name}</b><br>Median household income ${money(z.median_household_income)}${z.median_household_income_moe ? " ± " + money(z.median_household_income_moe) : ""}${on ? "" : "<br><i>Not selected</i>"}`);
    }
  });
}

// ---------- table ----------
function renderTable() {
  const tbody = document.querySelector("#table tbody");
  tbody.innerHTML = "";
  const val = (z, k) => (k === "share65" ? z.share65 : z[k]);
  const rows = [...ZIPS].sort((a, b) => {
    const x = val(a, sortKey), y = val(b, sortKey);
    if (x == null) return 1; if (y == null) return -1;
    return (typeof x === "string" ? x.localeCompare(y) : x - y) * sortDir;
  });
  for (const z of rows) {
    const tr = el("tr", { class: selected.has(z.zip) ? "" : "off" }, tbody);
    tr.tabIndex = 0;
    tr.title = selected.has(z.zip) && !preset() ? "Remove from comparison" : "Add to comparison";
    tr.addEventListener("click", () => toggleZip(z.zip));
    tr.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleZip(z.zip); } });
    el("td", { text: z.zip }, tr);
    el("td", { text: z.name }, tr);
    const ta = el("td", {}, tr);
    el("span", { class: "area-dot", style: `background:${areaColor(z.area)}` }, ta);
    ta.append(z.area);
    const tp = el("td", { class: "num", text: fmt.format(z.population) }, tr);
    el("span", { class: "moe", text: "±" + fmt.format(z.population_moe) }, tp);
    el("td", { class: "num", text: z.median_age ?? "—" }, tr);
    el("td", { class: "num", text: pct(z.share65) }, tr);
    el("td", { class: "num", text: money(z.median_household_income) }, tr);
  }
  document.querySelectorAll("#table th").forEach((th) =>
    th.setAttribute("aria-sort", th.dataset.sort === sortKey ? (sortDir > 0 ? "ascending" : "descending") : "none")
  );
}
document.querySelectorAll("#table th").forEach((th) =>
  th.addEventListener("click", () => {
    const k = th.dataset.sort;
    sortDir = k === sortKey ? -sortDir : ["zip", "name", "area"].includes(k) ? 1 : -1;
    sortKey = k;
    renderTable();
  })
);

// ---------- theme ----------
document.getElementById("theme").addEventListener("click", () => {
  const root = document.documentElement;
  const next = (root.dataset.theme || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark")) === "light" ? "dark" : "light";
  root.dataset.theme = next;
  try { localStorage.setItem("theme", next); } catch {}
  render();
});

// ---------- main ----------
function render() {
  const rows = sel();
  const t = totals(rows.length ? rows : []);
  renderPicker();
  if (!list.hidden) drawList();
  renderKpis(rows, t);
  renderPyramid(rows, t);
  renderPopBars(rows);
  renderIncome();
  renderTable();
  const one = rows.length === 1 ? rows[0] : null;
  document.title = (one ? `${one.zip} ${one.name} — ` : "") + "NOLA Atlas People";
}

fetch("data/people.json")
  .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then((d) => {
    DATA = d;
    ZIPS = d.zips.map((z) => {
      const tot = z.male.reduce((a, b) => a + b, 0) + z.female.reduce((a, b) => a + b, 0);
      const old = z.male.slice(13).reduce((a, b) => a + b, 0) + z.female.slice(13).reduce((a, b) => a + b, 0);
      return { ...z, share65: tot ? old / tot : null };
    });
    document.getElementById("source").textContent = `Source: ${d.source}. Built ${d.built_at.slice(0, 10)}.`;
    selected = readUrl();
    render();
  })
  .catch((e) => {
    document.querySelector("main").insertAdjacentHTML("afterbegin", `<p class="panel">Couldn't load the data (${e.message}).</p>`);
  });
let lastW = 0;
window.addEventListener("resize", () => {
  if (!DATA || Math.abs(innerWidth - lastW) < 20) return;
  lastW = innerWidth;
  render();
});
window.addEventListener("popstate", () => { selected = readUrl(); render(); });
