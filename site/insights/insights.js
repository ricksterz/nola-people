// NOLA Atlas People, Insights. Data: ../data/insights.json from etl/load_insights.py and ../data/history.json
// from etl/load_history.py and ../data/state_births.json from etl/load_state_births.py. Helpers: ../common.js.
// The ZIP picker, selection and URL state: ../picker.js.
"use strict";

let view = "over65", HISTORY, STATE;
const PARTS = [
  { key: "natural", label: "Births minus deaths", color: "--c-nat" },
  { key: "domestic", label: "Moves to/from the rest of the US", color: "--c-dom" },
  { key: "international", label: "Moves to/from abroad", color: "--c-int" },
];
const signed = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + fmt.format(Math.abs(v));
const signedPct = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v * 100).toFixed(1) + "%";
const points = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v * 100).toFixed(1) + " pts";
const $ = (id) => document.getElementById(id);
const span = (y) => `${y - 1}–${String(y).slice(2)}`;
const toneOf = (c) => css(!c.clear ? "--text-dimmer" : c.change > 0 ? "--blue" : "--gold");
const plural = (n) => `${n} ZIP${n === 1 ? "" : "s"}`;

function legend(host, items) {
  host.innerHTML = "";
  for (const [color, label, cls] of items) {
    const it = el("span", { class: "item" }, host);
    el("span", cls ? { class: cls } : { class: "sw", style: `background:${css(color)}` }, it);
    it.append(label);
  }
}
/** Clip a label to a width in px, at about 6.2px a character. */
const clip = (t, w) => (t.length > w / 6.2 ? t.slice(0, Math.floor(w / 6.2) - 1).trimEnd() + "…" : t);

// ---------- KPIs ----------
function renderKpis(rows) {
  const host = $("kpis");
  host.innerHTML = "";
  const card = (label, value, sub) => {
    const c = el("div", { class: "kpi" }, host);
    el("div", { class: "label", text: label }, c);
    el("div", { class: "value", text: value }, c);
    el("div", { class: "sub", text: sub }, c);
  };
  if (!rows.length) return card("Population change", "—", "Pick at least one ZIP");
  const old = rows.reduce((s, z) => s + z.population.old, 0), now = rows.reduce((s, z) => s + z.population.new, 0);
  const moe = Math.sqrt(rows.reduce((s, z) => s + z.population.new_moe ** 2, 0));
  card("Change since 2020 Census", signedPct(now / old - 1), `±${((moe / old) * 100).toFixed(1)} points`);
  if (rows.length === 1) {
    const z = rows[0], verdict = (c) => `${points(c.change)}, ${c.clear ? "a clear change" : z.same_land ? "boundary redrawn" : "too close to call"}`;
    card("Age 65 and over", pct(z.over65.new), verdict(z.over65));
    card("Under 20", pct(z.under20.new), verdict(z.under20));
    card("Newcomers", pct(z.newcomers.new), verdict(z.newcomers));
    return;
  }
  const n = (f) => `${rows.filter(f).length} of ${rows.length}`;
  card("ZIPs clearly growing", n((z) => z.population.clear && z.population.change > 0), "Beyond the margin of error");
  card("ZIPs clearly shrinking", n((z) => z.population.clear && z.population.change < 0), "Beyond the margin of error");
  card("ZIPs clearly aging", n((z) => z.over65.clear && z.over65.change > 0), "65+ share up since 2015–19");
}

// ---------- parishes: components of change ----------
/** The parishes the picked ZIPs are in (both when none are picked). */
function shownParishes(rows) {
  const names = new Set(rows.map((z) => (z.area === "New Orleans" ? "Orleans Parish" : "Jefferson Parish")));
  return DATA.parishes.filter((p) => !names.size || names.has(p.name));
}
function renderWhy(rows) {
  const parishes = shownParishes(rows);
  const host = $("why");
  host.innerHTML = "";
  legend($("why-legend"), [...PARTS.map((p) => [p.color, p.label]), [null, "Net change", "net-key"]]);
  $("why-say").textContent = whySay(parishes);
  host.classList.toggle("one", parishes.length === 1);
  const stack = (y, sign) => PARTS.reduce((s, p) => s + Math.max(0, sign * y[p.key]), 0);
  const years = DATA.parishes.flatMap((p) => p.years.slice(1));
  const step = 4000;
  const hi = Math.ceil(Math.max(...years.map((y) => stack(y, 1))) / step) * step;
  const lo = -Math.ceil(Math.max(...years.map((y) => stack(y, -1))) / step) * step;
  const boxes = parishes.map((p) => {
    const box = el("div", {}, host);
    el("h3", { text: p.name }, box);
    const ul = el("ul", { class: "sums" }, box);
    for (const c of PARTS) {
      const li = el("li", {}, ul);
      el("span", { class: "sw", style: `background:${css(c.color)}` }, li);
      li.append(c.label);
      el("b", { text: signed(p.total[c.key]) }, li);
    }
    const li = el("li", { class: "total" }, ul);
    li.append(`Total since April 2020`);
    el("b", { text: signed(p.total.change) }, li);
    return el("div", { class: "chart" }, box);
  });
  parishes.forEach((p, i) => drawParish(boxes[i], p, lo, hi, step));
}
function whySay(parishes) {
  const one = parishes.length === 1;
  if (parishes.every(({ total: t }) => t.change < 0 && t.natural >= 0 && t.domestic < 0 && t.international > 0))
    return `${one ? parishes[0].name + " is" : "Both parishes are"} shrinking because people are moving to other parts of the US. Arrivals from abroad and more births than deaths make up only part of the loss.`;
  return `${one ? parishes[0].name + "'s" : "Each parish's"} change since the 2020 Census, split into births minus deaths and moves in or out.`;
}
function drawParish(host, p, lo, hi, step) {
  const W = Math.max(280, host.clientWidth || 480), H = 260, left = 40, top = 8, bottom = 24;
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${p.name}: what changed the population each year. Figures are in the tables below.` }, host);
  const sy = (v) => top + ((hi - v) / (hi - lo)) * (H - top - bottom);
  for (let v = lo; v <= hi; v += step) {
    svgEl("line", { x1: left, x2: W, y1: sy(v), y2: sy(v), class: v === 0 ? "zero" : "grid-line" }, svg);
    svgEl("text", { x: left - 6, y: sy(v) + 4, "text-anchor": "end", text: v === 0 ? "0" : signed(v / 1000) + "K" }, svg);
  }
  const years = p.years.slice(1); // 2020 covers only April to June; it's in the totals, not the bars
  const band = (W - left) / years.length, bw = Math.min(34, band * 0.56);
  years.forEach((y, i) => {
    const cx = left + band * (i + 0.5);
    for (const sign of [1, -1]) {
      let at = 0;
      const parts = PARTS.filter((c) => sign * y[c.key] > 0);
      parts.forEach((c, k) => {
        const from = sy(at), to = sy(at + y[c.key]);
        at += y[c.key];
        const gap = k ? 2 : 0, h = Math.max(1, Math.abs(to - from) - gap);
        svgEl("path", { d: colPath(cx - bw / 2, sign > 0 ? to : from + gap, bw, h, k === parts.length - 1 ? sign : 0), fill: css(c.color) }, svg);
      });
    }
    const net = y.natural + y.domestic + y.international + y.residual;
    svgEl("line", { x1: cx - bw / 2 - 5, x2: cx + bw / 2 + 5, y1: sy(net), y2: sy(net), class: "net" }, svg);
    svgEl("text", { x: cx, y: H - 6, "text-anchor": "middle", text: span(y.year) }, svg);
    const hit = svgEl("rect", { x: left + band * i, y: 0, width: band, height: H, class: "hit" }, svg);
    hover(hit, () => `<b>${p.name}, July ${y.year - 1} to June ${y.year}</b><br>Births ${fmt.format(y.births)}, deaths ${fmt.format(y.deaths)} (${signed(y.natural)})<br>Rest of the US ${signed(y.domestic)}<br>Abroad ${signed(y.international)}<br><b>Net ${signed(net)}</b>, to ${fmt.format(y.population)} people`);
  });
}
/** A column segment; end = 1 rounds the top, -1 the bottom, 0 neither. */
function colPath(x, y, w, h, end) {
  const r = end ? Math.min(4, h, w / 2) : 0;
  if (end >= 0) return `M${x},${y + h}v${-(h - r)}a${r},${r} 0 0 1 ${r},${-r}h${w - 2 * r}a${r},${r} 0 0 1 ${r},${r}v${h - r}z`;
  return `M${x},${y}v${h - r}a${r},${r} 0 0 0 ${r},${r}h${w - 2 * r}a${r},${r} 0 0 0 ${r},${-r}v${-(h - r)}z`;
}

// ---------- the long view: parishes since 1970, ZIPs since 2000 ----------
/** [{name, years: [{year, population}]}] from 1970 to the latest estimate, for the parishes shown. */
function longSeries(rows) {
  return shownParishes(rows).map((p) => {
    const h = HISTORY.parishes.find((x) => x.name === p.name);
    return { name: p.name, years: [...h.population.map((population, i) => ({ year: h.first + i, population })), ...p.years] };
  });
}
const about = (v) => fmt.format(Math.round(v / 1000) * 1000);
function renderLong(rows) {
  const lines = longSeries(rows), host = $("long"), first = lines[0].years[0].year, last = DATA.estimates_vintage;
  $("long-say").textContent = lines.map((f) => {
    const a = f.years[0].population, b = f.years.at(-1).population, top = f.years.reduce((m, y) => (y.population > m.population ? y : m));
    const peak = top.year > first + 2 && top.year < last ? `, after peaking at about ${about(top.population)} in ${top.year}` : "";
    return `${f.name} went from about ${about(a)} people in ${first} to ${about(b)} in ${last}, ${Math.abs((b / a - 1) * 100).toFixed(0)}% ${b < a ? "fewer" : "more"}${peak}.`;
  }).join(" ");
  $("long-note").textContent = `Census Bureau population estimates for whole parishes, each July (April for 1970 and 1980).`;
  legend($("long-legend"), lines.map((f) => [PLACE_COLOR[f.name], f.name]));
  host.innerHTML = "";
  const W = Math.max(280, host.clientWidth || 1040), H = 280, left = 40, right = 48, top = 20, bottom = 24, hi = 600000;
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Population by year, ${first} to ${last}. Figures are in the tables below.` }, host);
  const sx = (y) => left + ((y - first) / (last - first)) * (W - left - right), sy = (v) => top + (1 - v / hi) * (H - top - bottom);
  for (let v = 0; v <= hi; v += 100000) {
    svgEl("line", { x1: left, x2: W - right, y1: sy(v), y2: sy(v), class: v ? "grid-line" : "zero" }, svg);
    svgEl("text", { x: left - 6, y: sy(v) + 4, "text-anchor": "end", text: v ? v / 1000 + "K" : "0" }, svg);
  }
  for (let y = first; sx(last) - sx(y) >= 32; y += 10) svgEl("text", { x: sx(y), y: H - 6, "text-anchor": "middle", text: y }, svg);
  svgEl("text", { x: sx(last), y: H - 6, "text-anchor": "middle", text: last }, svg);
  const storm = sx(2005 + 2 / 12); // points sit at July, so late August is two months on
  svgEl("line", { x1: storm, x2: storm, y1: top - 6, y2: H - bottom, class: "event" }, svg);
  svgEl("text", { x: storm - 5, y: top - 6, "text-anchor": "end", text: "Katrina, Aug 2005" }, svg);
  for (const f of lines) {
    const color = css(PLACE_COLOR[f.name]), end = f.years.at(-1);
    svgEl("polyline", { points: f.years.map((y) => `${sx(y.year)},${sy(y.population)}`).join(" "), fill: "none", stroke: color, "stroke-width": 2, "stroke-linejoin": "round" }, svg);
    svgEl("circle", { cx: sx(end.year), cy: sy(end.population), r: 4.5, fill: color, class: "dot" }, svg);
    svgEl("text", { x: sx(end.year) + 9, y: sy(end.population) + 4, class: "strong", text: Math.round(end.population / 1000) + "K" }, svg);
  }
  const cross = svgEl("line", { y1: top, y2: H - bottom, class: "zero", visibility: "hidden" }, svg);
  const step = (W - left - right) / (last - first);
  lines[0].years.forEach((y, i) => {
    const hit = svgEl("rect", { x: sx(y.year) - step / 2, y: 0, width: step, height: H, class: "hit" }, svg);
    const point = () => { cross.setAttribute("x1", sx(y.year)); cross.setAttribute("x2", sx(y.year)); cross.setAttribute("visibility", "visible"); };
    hit.addEventListener("pointerenter", point);
    hit.addEventListener("pointerleave", () => cross.setAttribute("visibility", "hidden"));
    hover(hit, () => `<b>${y.year}</b><br>${lines.map((f) => `${f.name} ${fmt.format(f.years[i].population)}`).join("<br>")}`);
  });
}
const NEAR = 0.05; // no ZIP grew by more than 2.2% from 2000 to 2020, so there are two groups, not three
const countsOf = (z) => HISTORY.zips.find((h) => h.zip === z.zip);
const sinceChange = (z) => { const c = countsOf(z).counts; return c.at(-1) / c[0] - 1; };
function renderSince(rows) {
  const zips = [...rows].sort((a, b) => sinceChange(b) - sinceChange(a)), near = (z) => sinceChange(z) > -NEAR;
  const n = zips.filter((z) => !near(z)).length, low = zips.at(-1), c = zips.length === 1 && countsOf(zips[0]);
  const note = (z) => (countsOf(z).redrawn ? " Its boundary was redrawn, so part of that may be the new lines." : "");
  if (!zips.length) $("since-say").textContent = "Pick a ZIP to see its Census counts.";
  else if (c) $("since-say").textContent = `${zips[0].zip} (${zips[0].name}) had ${fmt.format(c.counts[0])} people in 2000, ${fmt.format(c.counts[1])} in 2010 and ${fmt.format(c.counts[2])} in 2020.${note(zips[0])}`;
  else $("since-say").textContent = `${n || "None"} of these ${zips.length} ZIPs had at least 5% fewer people in 2020 than in 2000.${n < zips.length ? ` ${n ? "The rest" : "All"} were about the same.` : ""}${n ? ` ${low.zip} (${low.name}) lost the largest share, ${Math.abs(sinceChange(low) * 100).toFixed(0)}%.${note(low)}` : ""}`;
  legend($("since-legend"), [["--text-dim", "About the same as in 2000 (within 5%)"], ["--gold", "Fewer people"]]);
  const step = 10000, hi = Math.ceil(Math.max(...HISTORY.zips.flatMap((z) => z.counts)) / step) * step;
  zipRows($("since"), "People counted in each ZIP in 2000, 2010 and 2020", zips, near,
    (x0, x1, bottom, svg, narrow) => {
      const sx = (v) => x0 + 8 + (v / hi) * (x1 - x0 - 20);
      for (let v = 0; v <= hi; v += narrow ? 2 * step : step) {
        svgEl("line", { x1: sx(v), x2: sx(v), y1: 20, y2: bottom, class: "grid-line" }, svg);
        svgEl("text", { x: sx(v), y: bottom + 16, "text-anchor": "middle", text: v ? v / 1000 + "K" : "0" }, svg);
      }
      return { sx, star: (z) => countsOf(z).redrawn };
    },
    (z, cy, svg, { sx }) => {
      const [a, b, d] = countsOf(z).counts, color = css(near(z) ? "--text-dim" : "--gold");
      svgEl("line", { x1: sx(Math.min(a, b, d)), x2: sx(Math.max(a, b, d)), y1: cy, y2: cy, stroke: color, "stroke-width": 2 }, svg);
      svgEl("circle", { cx: sx(a), cy, r: 4.5, fill: css("--panel"), stroke: color, "stroke-width": 2 }, svg);
      svgEl("circle", { cx: sx(b), cy, r: 3, fill: color }, svg);
      svgEl("circle", { cx: sx(d), cy, r: 5.5, fill: color, class: "dot" }, svg);
    },
    (z) => signedPct(sinceChange(z)),
    (z) => { const k = countsOf(z).counts; return `<b>${z.zip} · ${z.name}</b><br>${HISTORY.census_years.map((y, i) => `${y} Census ${fmt.format(k[i])}`).join("<br>")}<br>${signedPct(sinceChange(z))} from 2000 to 2020${countsOf(z).redrawn ? "<br>Boundary redrawn" : ""}`; },
    ["About the same as in 2000", "Fewer people than in 2000"]);
}

// ---------- births, deaths and moves since 1981 ----------
/** [{name, years: [{year, births, deaths, natural, moves, early}]}], each year ending in June. Moves are the
    population change that births and deaths don't explain, so they include any balancing adjustment. */
function changeSeries(rows) {
  return longSeries(rows).map((f) => {
    const h = HISTORY.parishes.find((x) => x.name === f.name), now = DATA.parishes.find((x) => x.name === f.name).years;
    const pop = new Map(f.years.map((y) => [y.year, y.population])), years = [];
    for (let year = HISTORY.vital_first; year <= DATA.estimates_vintage; year++) {
      const i = year - HISTORY.vital_first;
      const { births, deaths } = i < h.births.length ? { births: h.births[i], deaths: h.deaths[i] } : now.find((y) => y.year === year);
      const natural = births - deaths;
      years.push({ year, births, deaths, natural, moves: pop.get(year) - pop.get(year - 1) - natural, early: HISTORY.early.includes(year) });
    }
    return { name: f.name, years };
  });
}
const STORM = 2006; // July 2005 to June 2006
const earlyNote = (y) => (y.early ? "<br>Early estimate, never corrected" : "");
/** One titled chart box per parish. All are added before any is drawn, so each has its final width. */
function parishBoxes(id, lines) {
  const host = $(id);
  host.innerHTML = "";
  host.classList.toggle("one", lines.length === 1);
  return lines.map((f) => { const b = el("div", {}, host); el("h3", { text: f.name }, b); return el("div", { class: "chart" }, b); });
}
/** Shared frame: value lines and a year label every ten years, by the year each July-to-June year ends. */
function yearFrame(host, label, years, lo, hi, step, say, right = 6, title = (y) => `July ${y - 1} to June ${y}`) {
  const W = Math.max(280, host.clientWidth || 480), H = 220, left = 40, top = 14, bottom = 24;
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": label }, host);
  const band = (W - left - right) / years.length;
  const sx = (i) => left + band * (i + 0.5), sy = (v) => top + ((hi - v) / (hi - lo)) * (H - top - bottom);
  for (let v = lo; v <= hi; v += step) {
    svgEl("line", { x1: left, x2: W - right, y1: sy(v), y2: sy(v), class: v === 0 ? "zero" : "grid-line" }, svg);
    svgEl("text", { x: left - 6, y: sy(v) + 4, "text-anchor": "end", text: say(v) }, svg);
  }
  years.forEach((y, i) => { if (y.year % 10 === 0) svgEl("text", { x: sx(i), y: H - 6, "text-anchor": "middle", text: y.year }, svg); });
  const hits = (html) => years.forEach((y, i) => hover(svgEl("rect", { x: sx(i) - band / 2, y: 0, width: band, height: H, class: "hit" }, svg), () => `<b>${title(y.year)}</b><br>${html(y)}`));
  return { svg, sx, sy, band, hits };
}
function renderVital(rows) {
  const lines = changeSeries(rows);
  $("vital-say").textContent = lines.map((f) => {
    const a = f.years[0], b = f.years.at(-1), gap = (y) => `${fmt.format(Math.abs(y.natural))} more ${y.natural < 0 ? "deaths than births" : "births than deaths"}`;
    return `${f.name} had ${gap(a)} in ${span(a.year)} and ${gap(b)} in ${span(b.year)}.`;
  }).join(" ");
  const kinds = [["births", "Births", "--c-nat"], ["deaths", "Deaths", "--text-dim"]];
  legend($("vital-legend"), kinds.map(([, label, color]) => [color, label]));
  const boxes = parishBoxes("vital", lines);
  const hi = Math.ceil(Math.max(...changeSeries([]).flatMap((f) => f.years.map((y) => y.births))) / 2000) * 2000;
  lines.forEach((f, k) => {
    const { svg, sx, sy, hits } = yearFrame(boxes[k], `${f.name}: births and deaths by year. Figures are in the tables below.`, f.years, 0, hi, 4000, (v) => (v ? v / 1000 + "K" : "0"));
    for (const [key, , color] of kinds) {
      const runs = [[]]; // broken at 2009-10, whose deaths are plainly off
      f.years.forEach((y, i) => (y.year === 2010 ? runs.push([]) : runs.at(-1).push(`${sx(i)},${sy(y[key])}`)));
      for (const r of runs) svgEl("polyline", { points: r.join(" "), fill: "none", stroke: css(color), "stroke-width": 2, "stroke-linejoin": "round" }, svg);
    }
    hits((y) => `Births ${fmt.format(y.births)}<br>Deaths ${fmt.format(y.deaths)}<br><b>${signed(y.natural)}</b>${earlyNote(y)}`);
  });
}
function renderMoves(rows) {
  const lines = changeSeries(rows);
  $("moves-say").textContent = lines.map((f) => {
    const out = f.years.filter((y) => y.moves < 0).length, storm = f.years.find((y) => y.year === STORM);
    return `More people moved out of ${f.name} than in during about ${out} of ${f.years.length} years, including a net ${fmt.format(Math.round(-storm.moves / 1000) * 1000)} in the year of Katrina.`;
  }).join(" ");
  legend($("moves-legend"), [["--blue", "More moved in"], ["--gold", "More moved out"]]);
  const boxes = parishBoxes("moves", lines), lim = 40000;
  lines.forEach((f, k) => {
    const { svg, sx, sy, band, hits } = yearFrame(boxes[k], `${f.name}: net moves by year. Figures are in the tables below.`, f.years, -lim, lim, 20000, (v) => (v ? signed(v / 1000) + "K" : "0"));
    const w = Math.max(2, band - 2);
    f.years.forEach((y, i) => {
      const off = y.moves < -lim, v = Math.max(-lim, y.moves), h = Math.max(1, Math.abs(sy(v) - sy(0)));
      svgEl("path", { d: colPath(sx(i) - w / 2, v < 0 ? sy(0) : sy(v), w, h, off ? 0 : v < 0 ? -1 : 1), fill: css(v < 0 ? "--gold" : "--blue") }, svg);
      if (off) {
        // A slanted gap near the end shows the bar is cut short.
        svgEl("line", { x1: sx(i) - w, x2: sx(i) + w, y1: sy(v) - 12, y2: sy(v) - 17, stroke: css("--panel"), "stroke-width": 4 }, svg);
        svgEl("text", { x: sx(i) - w / 2 - 6, y: sy(v) - 6, "text-anchor": "end", class: "strong", text: `Katrina: ${signed(Math.round(y.moves / 1000))}K` }, svg);
      }
    });
    hits((y) => `Moves in minus out: <b>${signed(y.moves)}</b>${earlyNote(y)}`);
  });
}

// ---------- ages ----------
const PLACE_COLOR = { "Orleans Parish": "--a-no", "Jefferson Parish": "--a-me", Louisiana: "--text-dim", "United States": "--text-dimmer" };
const ageWords = (g) => (g === "Under 18" ? "under-18s" : g === "65+" ? "people 65 and over" : g + "-year-olds");
function renderAges(rows) {
  const names = shownParishes(rows).map((p) => p.name), list = DATA.ages.filter((a) => names.includes(a.name));
  $("age-say").textContent = list.map((a) => {
    const s = [...a.groups].sort((x, y) => x.pct - y.pct), lo = s[0], hi = s.at(-1);
    const say = (g) => `${Math.abs(g.pct * 100).toFixed(0)}% ${g.pct < 0 ? "fewer" : "more"} ${ageWords(g.group)}`;
    return `${a.name} has ${say(lo)} than in 2020, and ${say(hi)}.`;
  }).join(" ");
  $("age-note").textContent = `Change in the number of residents in each age group, April 2020 to July ${DATA.estimates_vintage}. Whole parishes.`;
  const host = $("ages");
  host.innerHTML = "";
  host.classList.toggle("one", list.length === 1);
  const every = DATA.ages.flatMap((a) => a.groups.map((g) => g.pct)), step = 0.1;
  const lo = Math.floor(Math.min(...every) / step) * step, hi = Math.ceil(Math.max(...every) / step) * step;
  const boxes = list.map((a) => { const b = el("div", {}, host); el("h3", { text: a.name }, b); return el("div", { class: "chart" }, b); });
  list.forEach((a, k) => {
    const W = Math.max(280, boxes[k].clientWidth || 480), left = 64, right = 56, rowH = 28, bottom = a.groups.length * rowH + 4;
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${bottom + 20}`, role: "img", "aria-label": `${a.name}: change by age group. Figures are in the tables below.` }, boxes[k]);
    const sx = (v) => left + ((v - lo) / (hi - lo)) * (W - left - right);
    for (let i = Math.round(lo / step); i <= Math.round(hi / step); i++) {
      svgEl("line", { x1: sx(i * step), x2: sx(i * step), y1: 0, y2: bottom, class: i === 0 ? "zero" : "grid-line" }, svg);
      svgEl("text", { x: sx(i * step), y: bottom + 15, "text-anchor": "middle", text: i === 0 ? "0" : signed(i * 10) + "%" }, svg);
    }
    a.groups.forEach((g, i) => {
      const y = i * rowH, w = Math.abs(sx(g.pct) - sx(0));
      svgEl("text", { x: 0, y: y + rowH / 2 + 4, class: "lab", text: g.group }, svg);
      svgEl("path", { d: barPath(g.pct < 0 ? sx(g.pct) : sx(0), y + 6, w, rowH - 12, g.pct < 0 ? "left" : "right"), fill: css(g.pct < 0 ? "--gold" : "--blue") }, svg);
      svgEl("text", { x: W, y: y + rowH / 2 + 4, "text-anchor": "end", class: "strong", text: signedPct(g.pct) }, svg);
      hover(svgEl("rect", { x: 0, y, width: W, height: rowH, class: "hit" }, svg), () => `<b>${a.name}, ${g.group}</b><br>April 2020: ${fmt.format(g.old)}<br>July ${DATA.estimates_vintage}: ${fmt.format(g.new)}<br>${signed(g.new - g.old)} (${signedPct(g.pct)})`);
    });
  });
  renderSex(list);
}
// Children and seniors carry the story, so only they get a colour; the two groups between are grey.
const LONG_STYLE = [["--blue"], ["--text-dim"], ["--text-dim", "4 4"], ["--gold"]];
/** [{name, years: [{year, shares}]}] every year from 1970, for the parishes shown. */
function ageShares(rows) {
  return shownParishes(rows).map((p) => {
    const h = HISTORY.parishes.find((x) => x.name === p.name), now = DATA.ages.find((x) => x.name === p.name).years;
    return { name: p.name, years: [...h.ages.map((shares, i) => ({ year: h.first + i, shares })), ...now] };
  });
}
function renderLongAges(rows) {
  const lines = ageShares(rows), groups = DATA.ages[0].long_groups, round = (v) => Math.round(v * 100) + "%";
  $("aging-say").textContent = lines.map((f) => {
    const a = f.years[0], b = f.years.at(-1);
    return `In ${f.name}, people under 20 went from ${round(a.shares[0])} of residents in ${a.year} to ${round(b.shares[0])} in ${b.year}, and people 65 and over from ${round(a.shares[3])} to ${round(b.shares[3])}.`;
  }).join(" ");
  const host = $("aging-legend");
  legend($("aging-legend"), groups.map((g, i) => (LONG_STYLE[i][1] ? [null, g, "dash-key"] : [LONG_STYLE[i][0], g])));
  const boxes = parishBoxes("aging", lines);
  lines.forEach((f, k) => {
    const { svg, sx, sy, hits } = yearFrame(boxes[k], `${f.name}: share of residents in each age group by year. Figures are in the tables below.`, f.years, 0, 0.5, 0.1, (v) => Math.round(v * 100) + "%", 84, String);
    // Nudge end labels apart where lines finish close together.
    const last = f.years.at(-1).shares, spot = [];
    let prev = -1e9;
    [0, 1, 2, 3].sort((a, b) => last[b] - last[a]).forEach((i) => { spot[i] = prev = Math.max(prev + 14, sy(last[i]) + 4); });
    groups.forEach((g, i) => {
      const [color, dash] = LONG_STYLE[i];
      svgEl("polyline", { points: f.years.map((y, j) => `${sx(j)},${sy(y.shares[i])}`).join(" "), fill: "none", stroke: css(color), "stroke-width": 2, "stroke-linejoin": "round", "stroke-dasharray": dash }, svg);
      svgEl("text", { x: sx(f.years.length - 1) + 8, y: spot[i], class: "strong", text: `${g.replace("65 and over", "65+")} ${round(last[i])}` }, svg);
    });
    hits((y) => groups.map((g, i) => `${g}: ${pct(y.shares[i])}`).join("<br>"));
  });
}
function renderSex(list) {
  $("sex-note").textContent = `${list.map((a) => `${a.name} has ${a.women_per_100_men} women for every 100 men`).join("; ")}. By age, July ${DATA.estimates_vintage}. The line marks equal numbers.`;
  legend($("sex-legend"), list.map((a) => [PLACE_COLOR[a.name], a.name]));
  const host = $("sex");
  host.innerHTML = "";
  const every = DATA.ages.flatMap((a) => a.groups.map((g) => g.women_per_100_men));
  const lo = Math.floor((Math.min(...every, 100) - 2) / 10) * 10, hi = Math.ceil((Math.max(...every) + 2) / 10) * 10;
  const W = Math.max(280, host.clientWidth || 1040), left = 72, right = 16, rowH = 26, groups = list[0].groups, bottom = groups.length * rowH + 2;
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${bottom + 20}`, role: "img", "aria-label": "Women per 100 men by age group. Figures are in the tables below." }, host);
  const sx = (v) => left + ((v - lo) / (hi - lo)) * (W - left - right);
  for (let v = lo; v <= hi; v += 10) {
    svgEl("line", { x1: sx(v), x2: sx(v), y1: 0, y2: bottom, class: v === 100 ? "zero" : "grid-line" }, svg);
    svgEl("text", { x: sx(v), y: bottom + 15, "text-anchor": "middle", text: v }, svg);
  }
  groups.forEach((g, i) => {
    const cy = i * rowH + rowH / 2;
    svgEl("text", { x: 0, y: cy + 4, class: "lab", text: g.group }, svg);
    const vals = list.map((a) => a.groups[i].women_per_100_men), same = vals.length > 1 && Math.abs(sx(vals[0]) - sx(vals[1])) < 11;
    list.forEach((a, k) => svgEl("circle", { cx: sx(vals[k]), cy: cy + (same ? (k ? 5 : -5) : 0), r: 5.5, fill: css(PLACE_COLOR[a.name]), class: "dot" }, svg));
    hover(svgEl("rect", { x: 0, y: i * rowH, width: W, height: rowH, class: "hit" }, svg), () => `<b>${g.group}</b><br>${list.map((a, k) => `${a.name}: ${vals[k]} women per 100 men`).join("<br>")}`);
  });
}

// ---------- compared with the US ----------
const US = "United States";
const showValue = (kind, v) => (kind === "money" ? money(v) : kind === "change" ? signedPct(v) : pct(v));
const placeOf = (key, name) => DATA.versus_us.find((m) => m.key === key).places.find((p) => p.name === name);
function renderUs(rows) {
  const names = shownParishes(rows).map((p) => p.name);
  const whole = (v) => Math.round(v * 100) + "%";
  $("us-say").textContent = names.map((n) => {
    const gap = placeOf("income", n).value - placeOf("income", US).value, deg = placeOf("degree", n), usDeg = placeOf("degree", US).value;
    const income = `median household income is about ${money(Math.abs(Math.round(gap / 1000) * 1000))} ${gap < 0 ? "lower" : "higher"}`;
    const more = deg.value > usDeg;
    return `${n} has a ${more ? "higher" : "lower"} share of adults with degrees than the US (${whole(deg.value)} vs. ${whole(usDeg)}), ${more === gap < 0 ? "yet" : "and"} its ${income}.`;
  }).join(" ");
  $("us-note").textContent = `Whole parishes, ${DATA.periods[1]} averages. Population change is April 2020 to July ${DATA.estimates_vintage}. Each chart has its own scale.`;
  const order = [...names, US];
  legend($("us-legend"), order.map((n) => [PLACE_COLOR[n], n]));
  const host = $("us");
  host.innerHTML = "";
  const boxes = DATA.versus_us.map((m) => { const b = el("div", { class: "mini" }, host); el("h3", { text: m.label }, b); return el("div", { class: "chart" }, b); });
  DATA.versus_us.forEach((m, k) => {
    const W = Math.max(220, boxes[k].clientWidth || 300), left = 68, right = 62, rowH = 24;
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${order.length * rowH}`, role: "img", "aria-label": `${m.label}: ${order.map((n) => `${n} ${showValue(m.kind, placeOf(m.key, n).value)}`).join(", ")}` }, boxes[k]);
    const all = m.places.map((p) => p.value), lo = Math.min(0, ...all), hi = Math.max(0, ...all);
    const sx = (v) => left + ((v - lo) / (hi - lo)) * (W - left - right);
    order.forEach((n, i) => {
      const p = placeOf(m.key, n), y = i * rowH, w = Math.abs(sx(p.value) - sx(0));
      svgEl("text", { x: 0, y: y + rowH / 2 + 4, class: "lab", text: n === US ? "US" : n.replace(" Parish", "") }, svg);
      svgEl("path", { d: barPath(p.value < 0 ? sx(p.value) : sx(0), y + 5, w, rowH - 10, p.value < 0 ? "left" : "right"), fill: css(PLACE_COLOR[n]) }, svg);
      svgEl("text", { x: W, y: y + rowH / 2 + 4, "text-anchor": "end", class: "strong", text: showValue(m.kind, p.value) }, svg);
      const moe = p.moe ? ` ± ${m.kind === "money" ? money(p.moe) : (p.moe * 100).toFixed(1) + " points"}` : "";
      hover(svgEl("rect", { x: 0, y, width: W, height: rowH, class: "hit" }, svg), () => `<b>${m.label}</b><br>${n}: ${showValue(m.kind, p.value)}${moe}${n === US || m.kind === "change" ? "" : p.clear ? "<br>Clearly different from the US" : "<br>Too close to the US to call"}`);
    });
    svgEl("line", { x1: sx(0), x2: sx(0), y1: 0, y2: order.length * rowH, class: "zero" }, svg);
  });
}

// ---------- replacement rate ----------
const REPLACEMENT = 2.1;
function shownRates(rows) {
  const names = shownParishes(rows).map((p) => p.name);
  return DATA.fertility.filter((f) => f.name === "Louisiana" || names.includes(f.name));
}
/** The state's series for a place: [{year, rate}] by calendar year. */
const stateRates = (name) => STATE.places.find((p) => p.name === name).rates.map((rate, i) => ({ year: STATE.first + i, rate }));
function renderRates(rows) {
  const host = $("rep"), lines = shownRates(rows).map((f) => ({ ...f, state: stateRates(f.name) })), last = (f) => f.years.at(-1);
  const parishes = lines.filter((f) => f.name !== "Louisiana");
  const latest = parishes.map((f) => `${f.name} is at about ${last(f).rate.toFixed(2)}`).join(" and ");
  const below = parishes.every((f) => last(f).rate < REPLACEMENT);
  const then = parishes.map((f) => `${parishes.length > 1 ? f.name.replace(" Parish", "") + " going " : ""}from ${f.state[0].rate.toFixed(2)} in ${STATE.first} to ${f.state.at(-1).rate.toFixed(2)} in ${STATE.last}`).join(" and ");
  $("rep-say").textContent = `${latest} births per woman${below ? `, below the ${REPLACEMENT} needed to replace the population` : ""}. State figures show ${parishes.length > 1 ? "" : "it going "}${then}.`;
  legend($("rep-legend"), [...lines.map((f) => [PLACE_COLOR[f.name], f.name]), [null, `Line only: state figures, ${STATE.first}–${STATE.last}`, "line-key"], [null, `Line with dots: our estimate, ${span(lines[0].years[0].year)} on`, "dot-key"]]);
  host.innerHTML = "";
  const W = Math.max(280, host.clientWidth || 1040), H = 280, left = 34, right = 42, top = 20, bottom = 24, lo = 1, hi = 2.25;
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Births per woman by year. Figures are in the tables below." }, host);
  // The state counts calendar years, centred on July 1; ours run July to June, centred on January 1.
  const t0 = STATE.first, t1 = last(lines[0]).year + 0.25, mid = (y) => y + 0.5;
  const sx = (t) => left + ((t - t0) / (t1 - t0)) * (W - left - right), sy = (v) => top + ((hi - v) / (hi - lo)) * (H - top - bottom);
  for (const v of [1, 1.25, 1.5, 1.75, 2]) {
    svgEl("line", { x1: left, x2: W - right, y1: sy(v), y2: sy(v), class: "grid-line" }, svg);
    svgEl("text", { x: left - 6, y: sy(v) + 4, "text-anchor": "end", text: v.toFixed(2) }, svg);
  }
  svgEl("line", { x1: left, x2: W - right, y1: sy(REPLACEMENT), y2: sy(REPLACEMENT), class: "target" }, svg);
  svgEl("text", { x: W - right, y: sy(REPLACEMENT) - 6, "text-anchor": "end", class: "strong", text: `${REPLACEMENT} replaces the population` }, svg);
  for (let y = STATE.first; mid(y) < t1; y += 5) svgEl("text", { x: sx(mid(y)), y: H - 6, "text-anchor": "middle", text: y }, svg);
  const storm = sx(2005 + 8 / 12);
  svgEl("line", { x1: storm, x2: storm, y1: top - 6, y2: H - bottom, class: "event" }, svg);
  svgEl("text", { x: storm + 5, y: H - bottom - 6, text: "Katrina" }, svg);
  // Nudge end labels apart where two lines finish close together.
  let prev = -1e9;
  const ends = new Map([...lines].sort((a, b) => last(b).rate - last(a).rate).map((f) => [f, (prev = Math.max(prev + 14, sy(last(f).rate) + 4))]));
  for (const f of lines) {
    const color = css(PLACE_COLOR[f.name]), dash = f.name === "Louisiana" ? "4 4" : null;
    const draw = (pts) => svgEl("polyline", { points: pts.map(([t, v]) => `${sx(t)},${sy(v)}`).join(" "), fill: "none", stroke: color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-dasharray": dash }, svg);
    draw(f.state.map((y) => [mid(y.year), y.rate]));
    draw(f.years.map((y) => [y.year, y.rate]));
    f.years.forEach((y) => svgEl("circle", { cx: sx(y.year), cy: sy(y.rate), r: 4, fill: color, class: "dot" }, svg));
    svgEl("text", { x: sx(t1) + 6, y: ends.get(f), class: "strong", text: last(f).rate.toFixed(2) }, svg);
  }
  // One hover strip per figure, reaching halfway to its neighbours.
  const stops = [
    ...lines[0].state.map((y, i) => ({ t: mid(y.year), head: `${y.year}, state figures`, get: (f) => f.state[i].rate.toFixed(2) })),
    ...lines[0].years.map((y, i) => ({ t: y.year, head: `July ${y.year - 1} to June ${y.year}, our estimate`, get: (f) => "about " + f.years[i].rate.toFixed(2) })),
  ].sort((a, b) => a.t - b.t);
  stops.forEach((s, i) => {
    const a = i ? (stops[i - 1].t + s.t) / 2 : t0, b = i < stops.length - 1 ? (s.t + stops[i + 1].t) / 2 : t1;
    hover(svgEl("rect", { x: sx(a), y: 0, width: sx(b) - sx(a), height: H, class: "hit" }, svg),
      () => `<b>${s.head}</b><br>${lines.map((f) => `${f.name} ${s.get(f)}`).join("<br>")}`);
  });
}

// ---------- rows shared by the two ZIP charts ----------
/** Draw labelled ZIP rows in two bands, clear changes first. row(z, y, svg, lay) draws the marks and value(z)
    gives the figure at the right. On phones the name gets its own line above the marks, so none is cut off. */
function zipRows(host, label, zips, clearOf, layout, row, value, tipHtml, bands = ["Clear change", "Too close to call"]) {
  host.innerHTML = "";
  const W = Math.max(280, host.clientWidth || 1040), narrow = W < 600;
  const left = narrow ? 6 : 230, right = narrow ? 6 : 70, rowH = narrow ? 42 : 24, head = 26, axis = 24;
  const groups = [[bands[0], zips.filter(clearOf)], [bands[1], zips.filter((z) => !clearOf(z))]].filter((g) => g[1].length);
  const H = zips.length * rowH + groups.length * head + axis;
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "group", "aria-label": label }, host);
  if (!zips.length) { svgEl("text", { x: W / 2, y: 20, "text-anchor": "middle", class: "empty", text: "No ZIPs selected" }, svg); return; }
  const lay = layout(left, W - right, H - axis, svg, narrow);
  let y = 0;
  for (const [name, rows] of groups) {
    svgEl("text", { x: 0, y: y + 17, class: "band", text: `${name} (${rows.length})` }, svg);
    y += head;
    for (const z of rows) {
      const textY = y + (narrow ? 14 : rowH / 2 + 4);
      const text = `${z.zip}${lay.star && lay.star(z) ? "*" : ""} ${z.name}`;
      svgEl("text", { x: 0, y: textY, class: "lab row-name", text: clip(text, narrow ? W - 70 : left - 10) }, svg);
      svgEl("text", { x: W, y: textY, "text-anchor": "end", class: "row-value " + (clearOf(z) ? "strong" : "val"), text: value(z) }, svg);
      row(z, narrow ? y + 28 : y + rowH / 2, svg, lay);
      const a = svgEl("a", { href: `?zip=${z.zip}`, "aria-label": tipHtml(z).replace(/<br>/g, ". ").replace(/<[^>]+>/g, "") }, svg);
      a.addEventListener("click", (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        hideTip();
        setSelection(new Set([z.zip]));
      });
      hover(svgEl("rect", { x: 0, y, width: W, height: rowH, class: "hit clickable" }, a), () => tipHtml(z));
      y += rowH;
    }
  }
}

// ---------- ZIP population change ----------
function renderZips(rows) {
  const pop = (z) => z.population;
  const zips = [...rows].sort((a, b) => pop(b).pct - pop(a).pct);
  const up = zips.filter((z) => pop(z).clear && pop(z).change > 0), down = zips.filter((z) => pop(z).clear && pop(z).change < 0);
  const close = zips.length - up.length - down.length;
  if (!zips.length) $("zip-say").textContent = "Pick a ZIP to see how its population changed.";
  else if (zips.length === 1) {
    const [z] = zips, p = pop(z);
    $("zip-say").textContent = p.clear
      ? `${z.zip} (${z.name}) clearly ${p.change > 0 ? "grew" : "shrank"}, by about ${Math.abs(p.pct * 100).toFixed(1)}% since the 2020 Census.`
      : `${z.zip} (${z.name}) changed too little since the 2020 Census for the survey to tell.`;
  } else if (close === zips.length) $("zip-say").textContent = `None of these ${close} ZIPs changed enough since the 2020 Census for the survey to tell.`;
  else $("zip-say").textContent = `Since the 2020 Census, ${up.length ? plural(up.length) : "no ZIP"} clearly grew and ${down.length || "none"} clearly shrank. ${close ? `The other ${close} changed too little for the survey to tell.` : ""}`;
  $("zip-note").textContent = `Population in ${DATA.periods[1]} (five-year average) compared with the 2020 Census. The thin line is the margin of error. Click a ZIP to look at it alone.`;
  legend($("zip-legend"), [["--blue", "Grew"], ["--gold", "Shrank"], ["--text-dimmer", "Too close to call"]]);
  // Fixed scale, so bars don't jump as you filter.
  const min = Math.min(...ZIPS.map((z) => pop(z).pct - pop(z).pct_moe)), max = Math.max(...ZIPS.map((z) => pop(z).pct + pop(z).pct_moe));
  zipRows($("zips"), "Population change by ZIP since the 2020 Census", zips, (z) => pop(z).clear,
    (x0, x1, bottom, svg, narrow) => {
      const step = 0.2, lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
      const sx = (v) => x0 + ((v - lo) / (hi - lo)) * (x1 - x0);
      for (let i = Math.round(lo / step); i <= Math.round(hi / step); i++) {
        svgEl("line", { x1: sx(i * step), x2: sx(i * step), y1: 20, y2: bottom, class: i === 0 ? "zero" : "grid-line" }, svg);
        svgEl("text", { x: sx(i * step), y: bottom + 16, "text-anchor": narrow && sx(i * step) < 20 ? "start" : narrow && sx(i * step) > x1 - 14 ? "end" : "middle", text: i === 0 ? "0" : signed(i * 20) + "%" }, svg);
      }
      return { sx };
    },
    (z, cy, svg, { sx }) => {
      const p = pop(z), w = Math.abs(sx(p.pct) - sx(0));
      svgEl("path", { d: barPath(p.pct < 0 ? sx(p.pct) : sx(0), cy - 6, w, 12, p.pct < 0 ? "left" : "right"), fill: toneOf(p) }, svg);
      svgEl("line", { x1: sx(p.pct - p.pct_moe), x2: sx(p.pct + p.pct_moe), y1: cy, y2: cy, class: "whisk" }, svg);
    },
    (z) => signedPct(pop(z).pct),
    (z) => `<b>${z.zip} · ${z.name}</b><br>2020 Census ${fmt.format(pop(z).old)}<br>${DATA.periods[1]} average ${fmt.format(pop(z).new)} ± ${fmt.format(pop(z).new_moe)}<br>${signedPct(pop(z).pct)} ± ${(pop(z).pct_moe * 100).toFixed(1)} points, ${pop(z).clear ? "a clear change" : "too close to call"}`);
  renderEast();
}
// 70128's gain sits beside losses in the rest of New Orleans East, so show the four together.
function renderEast() {
  const east = ZIPS.filter((z) => ["70126", "70127", "70128", "70129"].includes(z.zip));
  const grew = east.find((z) => z.zip === "70128");
  const others = east.filter((z) => z !== grew);
  const show = selected.has("70128") && grew && grew.population.clear && grew.population.change > 0 && others.every((z) => z.population.change < 0);
  $("east").hidden = !show;
  if (!show) return;
  const sum = (k) => east.reduce((s, z) => s + z.population[k], 0);
  $("east").innerHTML = `<b>Read 70128's gain with care.</b> Its three neighbors in New Orleans East (70126, 70127 and 70129) all show losses. Together the four went from ${fmt.format(sum("old"))} to ${fmt.format(sum("new"))} people, so this may be a shift between neighbors, or how the survey splits them, rather than new growth.`;
}

// ---------- ZIP shares: older, younger, newcomers ----------
const VIEWS = {
  over65: { what: "65 or over", share: "residents aged 65 and over", note: "Share of residents aged 65 and over." },
  under20: { what: "under 20", share: "residents under 20", note: "Share of residents under 20." },
  newcomers: { what: "newcomers", share: "newcomers", note: "Newcomers are residents who lived outside the parish a year earlier: elsewhere in Louisiana, in another state or abroad." },
};
function renderMix() {
  const rows = sel();
  const v = VIEWS[view], get = (z) => z[view];
  document.querySelectorAll("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === view)));
  const zips = [...rows].sort((a, b) => get(b).change - get(a).change);
  const up = zips.filter((z) => get(z).clear && get(z).change > 0).length, down = zips.filter((z) => get(z).clear && get(z).change < 0).length;
  if (!zips.length) $("mix-say").textContent = "Pick a ZIP to see its shares.";
  else if (zips.length === 1) {
    const [z] = zips, c = get(z);
    const verdict = c.clear ? `clearly ${c.change > 0 ? "up" : "down"} from ${pct(c.old)}` : z.same_land ? `but its boundary was redrawn, so it can't be compared with ${pct(c.old)} before` : `too close to ${pct(c.old)} before to call a change`;
    $("mix-say").textContent = `In ${z.zip} (${z.name}), ${pct(c.new)} of residents are ${v.what}, ${verdict}.`;
  } else {
    const top = [...zips].sort((a, b) => get(b).new - get(a).new)[0];
    $("mix-say").textContent = `The share of ${v.share} clearly rose in ${up ? plural(up) : "no ZIPs"} and clearly fell in ${down || (up ? "none" : "no ZIPs")}. It's highest in ${top.zip} (${top.name}), at ${pct(get(top).new)}.`;
  }
  $("mix-note").textContent = `${v.note} Ring: ${DATA.periods[0]}. Dot: ${DATA.periods[1]}. * Boundary redrawn between the two, so not comparable enough to call.`;
  legend($("mix-legend"), [["--blue", "Clearly up"], ["--gold", "Clearly down"], ["--text-dimmer", "Too close to call"]]);
  const step = view === "newcomers" ? 0.05 : 0.1;
  const hi = Math.ceil(Math.max(...ZIPS.flatMap((z) => [get(z).old, get(z).new])) / step) * step;
  zipRows($("mix"), `Share of ${v.share} by ZIP, then and now`, zips, (z) => get(z).clear,
    (x0, x1, bottom, svg) => {
      const sx = (s) => x0 + 8 + (s / hi) * (x1 - x0 - 20);
      for (let i = 0; i <= Math.round(hi / step); i++) {
        svgEl("line", { x1: sx(i * step), x2: sx(i * step), y1: 20, y2: bottom, class: "grid-line" }, svg);
        svgEl("text", { x: sx(i * step), y: bottom + 16, "text-anchor": "middle", text: Math.round(i * step * 100) + "%" }, svg);
      }
      return { sx, star: (z) => z.same_land };
    },
    (z, cy, svg, { sx }) => {
      const s = get(z), color = toneOf(s);
      svgEl("line", { x1: sx(s.old), x2: sx(s.new), y1: cy, y2: cy, stroke: color, "stroke-width": 2 }, svg);
      svgEl("circle", { cx: sx(s.old), cy, r: 4.5, fill: css("--panel"), stroke: color, "stroke-width": 2 }, svg);
      svgEl("circle", { cx: sx(s.new), cy, r: 5.5, fill: color, class: "dot" }, svg);
    },
    (z) => points(get(z).change),
    (z) => `<b>${z.zip} · ${z.name}</b><br>${DATA.periods[0]}: ${pct(get(z).old)}<br>${DATA.periods[1]}: ${pct(get(z).new)}<br>${points(get(z).change)} ± ${(get(z).change_moe * 100).toFixed(1)}, ${get(z).clear ? "a clear change" : z.same_land ? "but the boundary was redrawn" : "too close to call"}`);
}
document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => { view = b.dataset.view; renderMix(); }));

// ---------- tables ----------
function fillTable(id, caption, heads, rows) {
  const t = $(id);
  t.innerHTML = "";
  el("caption", { text: caption, class: "note", style: "text-align:left" }, t);
  const hr = el("tr", {}, el("thead", {}, t));
  heads.forEach((h, i) => el("th", { scope: "col", class: i < 2 ? null : "num", style: "cursor:default", text: h }, hr));
  const body = el("tbody", {}, t);
  for (const r of rows) {
    const tr = el("tr", {}, body);
    r.forEach((c, i) => el("td", { class: i < 2 ? null : "num", text: c }, tr));
  }
}
function renderTables(rows) {
  fillTable("t-parish", "Parish change by year, July to June (2020 is April to June only)",
    ["Parish", "Year", "Births", "Deaths", "Births − deaths", "Rest of US", "Abroad", "Adjustment", "Population"],
    shownParishes(rows).flatMap((p) => p.years.map((y) => [p.name, y.year === 2020 ? "Apr–Jun 2020" : span(y.year), fmt.format(y.births), fmt.format(y.deaths), signed(y.natural), signed(y.domestic), signed(y.international), signed(y.residual), fmt.format(y.population)])));
  const names = shownParishes(rows).map((p) => p.name);
  fillTable("t-change", "Births, deaths and moves by year, July to June. * Early estimate, never corrected.",
    ["Parish", "Year", "Births", "Deaths", "Births − deaths", "Moves in − out"],
    changeSeries(rows).flatMap((f) => f.years.map((y) => [f.name, span(y.year) + (y.early ? "*" : ""), fmt.format(y.births), fmt.format(y.deaths), signed(y.natural), signed(y.moves)])));
  const long = longSeries(rows);
  fillTable("t-long", "Population by year, July estimates (April for 1970 and 1980)",
    ["Year", "", ...long.map((f) => f.name)], long[0].years.map((y, i) => [y.year, "", ...long.map((f) => fmt.format(f.years[i].population))]));
  fillTable("t-since", "People counted in each Census. * Boundary redrawn.",
    ["ZIP", "Neighborhood", ...HISTORY.census_years, "Change since 2000"],
    rows.map((z) => [z.zip + (countsOf(z).redrawn ? "*" : ""), z.name, ...countsOf(z).counts.map((v) => fmt.format(v)), signedPct(sinceChange(z))]));
  fillTable("t-age", `Residents by age, April 2020 and July ${DATA.estimates_vintage}, and women per 100 men`,
    ["Parish", "Age", "2020", String(DATA.estimates_vintage), "Change", "Women per 100 men"],
    DATA.ages.filter((a) => names.includes(a.name)).flatMap((a) => a.groups.map((g) => [a.name, g.group, fmt.format(g.old), fmt.format(g.new), signedPct(g.pct), g.women_per_100_men])));
  fillTable("t-aging", "Share of residents in each age group, by year",
    ["Parish", "Year", ...DATA.ages[0].long_groups],
    ageShares(rows).flatMap((f) => f.years.map((y) => [f.name, y.year, ...y.shares.map(pct)])));
  fillTable("t-us", `Compared with the US. ± is the margin of error; * too close to the US to call.`,
    ["Measure", "", ...names, US],
    DATA.versus_us.map((m) => [m.label, "", ...[...names, US].map((n) => {
      const p = placeOf(m.key, n);
      return showValue(m.kind, p.value) + (p.moe ? ` ±${m.kind === "money" ? money(p.moe) : (p.moe * 100).toFixed(1)}` : "") + (n !== US && m.kind !== "change" && !p.clear ? "*" : "");
    })]));
  fillTable("t-rep", "Births per woman, NOLA Atlas estimate, July to June",
    ["Place", "", ...DATA.fertility[0].years.map((y) => span(y.year))],
    shownRates(rows).map((f) => [f.name, "", ...f.years.map((y) => y.rate.toFixed(2))]));
  const rates = shownRates(rows).map((f) => ({ name: f.name, state: stateRates(f.name) }));
  fillTable("t-rep-state", "Births per woman, Louisiana Department of Health, by calendar year",
    ["Year", "", ...rates.map((f) => f.name)], rates[0].state.map((y, i) => [y.year, "", ...rates.map((f) => f.state[i].rate.toFixed(2))]));
  const s = (c) => `${pct(c.old)} → ${pct(c.new)}${c.clear ? " (clear)" : ""}`;
  fillTable("t-zip", `ZIPs: population since the 2020 Census; shares ${DATA.periods[0]} → ${DATA.periods[1]}. * Boundary redrawn.`,
    ["ZIP", "Neighborhood", "2020 Census", DATA.periods[1], "Change", "65 and over", "Under 20", "Newcomers"],
    rows.map((z) => [z.zip + (z.same_land ? "*" : ""), z.name, fmt.format(z.population.old), `${fmt.format(z.population.new)} ±${fmt.format(z.population.new_moe)}`, signedPct(z.population.pct) + (z.population.clear ? " (clear)" : ""), s(z.over65), s(z.under20), s(z.newcomers)]));
}

// ---------- main ----------
function render() {
  const rows = sel();
  renderPicker();
  if (!list.hidden) drawList();
  renderKpis(rows);
  renderLong(rows);
  renderSince(rows);
  renderWhy(rows);
  renderVital(rows);
  renderMoves(rows);
  renderAges(rows);
  renderLongAges(rows);
  renderRates(rows);
  renderUs(rows);
  renderZips(rows);
  renderMix();
  renderTables(rows);
  document.title = (rows.length === 1 ? `${rows[0].zip} ${rows[0].name} — ` : "") + "What's changing — NOLA Atlas People";
}
const load = (name) => fetch(`../data/${name}.json`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
Promise.all([load("insights"), load("history"), load("state_births")])
  .then(([d, h, b]) => {
    DATA = d;
    HISTORY = h;
    STATE = b;
    ZIPS = d.zips;
    selected = readUrl();
    $("headline").textContent = d.headline;
    $("source").textContent = `Sources: U.S. Census Bureau Population Estimates (${d.estimates_vintage} release, and the revised series for 1970 to 2019), the 2000, 2010 and 2020 Censuses, and American Community Survey ${d.periods[0]} and ${d.periods[1]}; Louisiana Department of Health, Office of Public Health, for state births per woman. Built ${d.built_at.slice(0, 10)}.`;
    render();
  })
  .catch((e) => {
    document.querySelector("main").insertAdjacentHTML("afterbegin", `<p class="panel">Couldn't load the data (${e.message}).</p>`);
  });
let lastW = innerWidth;
window.addEventListener("resize", () => {
  if (!DATA || Math.abs(innerWidth - lastW) < 20) return;
  lastW = innerWidth;
  render();
});
