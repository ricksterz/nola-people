// The ZIP picker both People pages share: area buttons, ZIP search, chips, and the selection in the URL
// (?zip=70115,70118; no parameter = every ZIP; ?zip= = none). Load after common.js. The page sets DATA
// (needs .areas) and ZIPS (zip, name, area, population), sets selected = readUrl(), and defines render(),
// which calls renderPicker().
"use strict";

let DATA, ZIPS, selected;

// ---------- selection & URL ----------
function sel() { return ZIPS.filter((z) => selected.has(z.zip)); }
/** Latest population, whichever page's data this is. */
const popOf = (z) => (typeof z.population === "object" ? z.population.new : z.population);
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
/** Links to the other People page keep the same ZIPs. */
function syncLinks() {
  document.querySelectorAll("a[data-keep-zips]").forEach((a) => a.setAttribute("href", a.getAttribute("href").split("?")[0] + location.search));
}
function setSelection(s) { selected = s; writeUrl(); render(); }

// ---------- copy link ----------
/** Copy text; falls back to a hidden textarea where the async Clipboard API isn't available. */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {}
  const t = el("textarea", { readonly: "", "aria-hidden": "true", style: "position:fixed;top:0;opacity:0" }, document.body);
  t.value = text;
  t.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch {}
  t.remove();
  return ok;
}
/** Copy a link to the current view, with the same wording as NOLA Atlas's address reports. */
async function copyView(button) {
  // Only the ZIPs: any tracking codes or #section in the reader's own address stay out of the link.
  const ok = await copyText(`${location.origin}${location.pathname}?zip=${[...selected].sort().join(",")}`);
  const label = button.querySelector("span");
  label.textContent = ok ? "Link copied ✓" : "Couldn't copy";
  clearTimeout(button.timer);
  button.timer = setTimeout(() => { label.textContent = "Copy link"; }, 2000);
}
function copyButton(host) {
  const b = el("button", { type: "button", class: "copy-btn" }, host);
  b.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg><span>Copy link</span>';
  b.addEventListener("click", () => copyView(b));
}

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
  syncLinks();
  const p = preset();
  document.querySelectorAll("[data-pick]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.pick === p)));
  const host = document.getElementById("tokens");
  host.innerHTML = "";
  if (p) {
    const n = p === "all" ? ZIPS.length : areaZips(p).length;
    el("span", { class: "hint", text: `Showing ${p === "all" ? "all " + n + " ZIPs" : n + " ZIPs in " + p}. Search for a ZIP to look at it alone, then add others to compare.` }, host);
    if (p !== "all") copyButton(host);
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
  copyButton(host);
}

// Combobox (WAI-ARIA pattern): type to filter, arrows to move, Enter to pick, Escape to close.
const q = document.getElementById("zipq");
const list = document.getElementById("zipopts");
let matches = [], active = -1;
function norm(t) { return t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
function openList() {
  const term = norm(q.value.trim());
  matches = ZIPS.filter((z) => !term || z.zip.startsWith(term) || norm(z.name).includes(term) || norm(z.area).includes(term))
    .sort((a, b) => (term && a.zip.startsWith(term) ? -1 : 0) - (term && b.zip.startsWith(term) ? -1 : 0) || popOf(b) - popOf(a));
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
    el("span", { class: "opt-meta", text: on ? "✓ In comparison" : fmt.format(popOf(z)) + " people" }, li);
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
window.addEventListener("popstate", () => { if (DATA) { selected = readUrl(); render(); } });
