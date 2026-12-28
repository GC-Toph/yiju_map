const $ = (q) => document.getElementById(q),
  paths = {
    search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6",
    formula: "M3 12h10M6 21c5 0 3-18 9-18h2M14 13l7 7m-7 0 7-7",
    pin: "M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
    info: "M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M12 11v5M12 7.5v.4",
    download: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
    swap: "M8 20V4M4 8l4-4 4 4M16 4v16m-4-4 4 4 4-4",
    tune: "M3 7h4m4 0h10M3 17h10m4 0h4M7 4h4v6H7zM13 14h4v6h-4z",
    sort: "M4 5h12M4 11h8M4 17h5M17 10v10m-3-3 3 3 3-3",
    plus: "M12 5v14M5 12h14",
    minus: "M5 12h14",
    close: "M5 5l14 14M19 5 5 19",
    heat: "m2 7 10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5",
    map: "m3 5 6-3 6 3 6-3v17l-6 3-6-3-6 3Zm6-3v17M15 5v17",
    target:
      "M12 2v3m0 14v3M2 12h3m14 0h3m-2 0a8 8 0 1 1-16 0 8 8 0 1 1 16 0m-5 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
    home: "M3 10l9-7 9 7v10H3zM10 20v-7h4v7",
    edit: "M15 5l4 4M4 20l4-1L21 6l-3-3L5 16Z",
    地铁: "M5 5q0-2 3-2h8q3 0 3 2v11q0 2-2 2H7q-2 0-2-2ZM5 11h14M8 15h.5M16 15h-.5M8 18l-3 3m11-3 3 3",
    驾车: "M3 12l3-7h12l3 7v7H3Zm0 0h18M7 15h1m8 0h1M5 19v2m14-2v2",
    骑行: "M9 16a4 4 0 1 1-8 0 4 4 0 1 1 8 0m14 0a4 4 0 1 1-8 0 4 4 0 1 1 8 0M5 16l5-8h6l-4 8H5m7 0L8 5H6m13 11L15 4h3",
    步行: "M15 4a2 2 0 1 1-4 0 2 2 0 1 1 4 0M5 13l2-4 5-1 4 4h3M12 8l-2 7 5 2 1 5M10 15l-4 7",
  };
function icon(i, n = 18) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" width="${n}" height="${n}" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[i]}"/></svg>`;
}
document
  .querySelectorAll("[data-i]")
  .forEach((e) => e.insertAdjacentHTML("afterbegin", icon(e.dataset.i)));
const esc = (t) =>
  String(t ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
function toast(s) {
  $("toast").textContent = s;
  clearTimeout(timer);
  timer = setTimeout(() => ($("toast").textContent = ""), 3000);
}
function distance(d) {
  return !isFinite(d)
    ? "暂无数据"
    : d >= 1000
      ? (d / 1000).toFixed(1) + " km"
      : Math.round(d) + " m";
}
function show(title, html) {
  $("modal").innerHTML =
    `<div class="inner"><div class="head"><h2 class="break">${title}</h2><button aria-label="关闭" onclick="$('modal').close()">${icon("close", 21)}</button></div>${html}</div>`;
  if (!$("modal").open) $("modal").showModal();
  $("modal").scrollTop = 0;
}
// Only a press that began on the backdrop closes the dialog, not a text selection that ends there.
let pressed = null;
$("modal").addEventListener("pointerdown", (e) => (pressed = e.target));
$("modal").onclick = (e) => {
  if (e.target === $("modal") && pressed === e.target) $("modal").close();
};
function field(k, label, v, min = 1, max = 999999, step = 1, optional = false) {
  return `<label>${label}<input id="${k}" type="number" min="${min}" max="${max}" step="${step}" value="${v ?? ""}" ${optional ? 'placeholder="未评价"' : "required"}></label>`;
}
