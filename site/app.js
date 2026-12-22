// NOLA Atlas People: Census ACS population by ZIP. No build step; data/people.json comes from etl/load_acs.py.
// Shared helpers (el, svgEl, hover, barPath, formats, theme button) are in common.js; the ZIP picker and its URL state are in picker.js.
// Selection lives in the URL (?zip=70115,70118; no parameter = every ZIP; ?zip= = none), so links share it.
"use strict";

let sortKey = "population", sortDir = -1;

// ---------- aggregates ----------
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

// The one-line headline from the insights page; the plain link stays if it can't load.
fetch("data/insights.json")
  .then((r) => (r.ok ? r.json() : null))
  .then((d) => { if (d) document.getElementById("teaser-text").textContent = d.headline; })
  .catch(() => {});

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
