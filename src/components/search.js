let currentPlace = null;
const compact = (s) => s.trim().toLowerCase().replace(/\s+/g, "");
function lookupPlaces(text) {
  const input = text.trim();
  if (!input || loading) return [];
  const match = coords(input);
  if (match)
    return [
      { ...xy({ lat: match.lat, lng: match.lon }), place: "坐标位置", k: -1 },
    ];
  const prefix = compact($("city").selectedOptions[0].text);
  let q = compact(input).replace(/地铁站$/, "");
  if (q.startsWith(prefix) && q.length > prefix.length)
    q = q.slice(prefix.length);
  if (!q) return [];
  const matches = [];
  const entries = [
    state.pois.map((p) => [p.name, p.x, p.y, p.k]),
    [...state.works, ...state.homes].map((p) => [p.name, p.x, p.y, -1]),
    data.search,
    streetPlaces(),
    towns,
  ];
  for (const layer of entries)
    for (const row of layer) {
      const [name, x, y, k] = row,
        n = (row[4] ??= compact(name)); // kept on the row, normalising costs more than matching
      if (n.includes(q) && inside({ x, y }))
        matches.push({
          place: name,
          x,
          y,
          k,
          score:
            (n === q ? 0 : n.startsWith(q) ? 10 : 20) +
            (k === 5 ? 0 : 1) +
            n.length / 100,
        });
    }
  matches.sort((a, b) => a.score - b.score);
  const out = [];
  for (const p of matches) {
    if (
      !out.some(
        (a) =>
          a.place === p.place &&
          a.k === p.k &&
          Math.hypot(a.x - p.x, a.y - p.y) < 500,
      )
    )
      out.push(p);
    if (out.length === 16) break;
  }
  return out;
}
function resetSearch() {
  $("placeSearch").value = "";
  $("suggestions").hidden = true;
  currentPlace = null;
}
function searchList(input, list, select) {
  let entries = [],
    index = -1;
  const close = () => {
    list.hidden = true;
    list.innerHTML = "";
    index = -1;
  };
  function refresh() {
    const q = input.value.trim();
    close();
    if (!q) return;
    entries = lookupPlaces(q);
    if (input.id === "placeSearch" && !coords(q)) {
      const places = cityMatches(q);
      entries = [
        ...places.filter(
          (a) =>
            compact(a.place).replace(/市$/, "") ===
            compact(q).replace(/市$/, ""),
        ),
        ...entries,
        ...places.filter(
          (a) =>
            compact(a.place).replace(/市$/, "") !==
            compact(q).replace(/市$/, ""),
        ),
      ].slice(0, 18);
    }
    list.hidden = false;
    if (!entries.length && input.id === "placeSearch") {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = "添加自定义城市或区域 · " + q;
      b.onclick = () => {
        close();
        askCity(q);
      };
      list.appendChild(b);
      return;
    }
    if (!entries.length) {
      list.innerHTML =
        "<p>本地未收录，试试附近的地标、WGS84 经度和纬度，或在地图选点。</p>";
      return;
    }
    for (const p of entries) {
      const b = document.createElement("button");
      b.type = "button";
      if (!p.area)
        b.innerHTML =
          icon("pin", 16) +
          `<span>${esc(p.place)}<small>${groups[p.k] || "地点"} · ${ll(p).lng.toFixed(4)}, ${ll(p).lat.toFixed(4)}</small></span>`;
      if (p.area)
        b.innerHTML =
          icon("pin", 16) +
          "<span>" +
          esc(p.place) +
          "<small>进入区域 · " +
          esc(p.cc) +
          " · " +
          p.lon +
          ", " +
          p.lat +
          "</small></span>";
      b.onclick = () => {
        input.value = p.place;
        close();
        select(p);
      };
      list.appendChild(b);
    }
  }
  // Pinyin still being composed is not a query yet.
  input.addEventListener("input", (e) => e.isComposing || refresh());
  input.addEventListener("compositionend", refresh);
  input.addEventListener("focus", refresh);
  input.addEventListener("keydown", (e) => {
    if (list.hidden || e.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (!entries.length) {
      if (e.key === "Enter" && list.querySelector("button")) {
        e.preventDefault();
        list.querySelector("button").click();
      }
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      list.children[Math.max(0, index)].click();
      return;
    }
    if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
    e.preventDefault();
    index =
      (index + (e.key === "ArrowDown" ? 1 : -1) + entries.length) %
      entries.length;
    Array.from(list.children).forEach((el, i) =>
      el.classList.toggle("highlight", index === i),
    );
    list.children[index].scrollIntoView({ block: "nearest" });
  });
  return close;
}
function openPlace(p) {
  if (picking) return takePick(p);
  currentPlace = p;
  const a = evaluate(p);
  L.popup({
    maxWidth: 276,
    autoPanPaddingTopLeft: [14, 80],
    autoPanPaddingBottomRight: [16, 30],
  })
    .setLatLng(ll(p))
    .setContent(
      `<b>${esc(p.place || "地图选点")}</b><p>区域适宜度 ${displayNumber(a.areaScore)} 分 · 配套 ${displayNumber(a.life)} 分</p>
 <div style="max-height:85px;overflow:auto">${state.works.map((w, i) => `${w.code} · ${esc(w.name)} 约 ${a.times[i]} 分钟`).join("<br>")}</div>
 <button class="primary" onclick="edit('work',-1,currentPlace)">添加关注点</button> <button onclick="edit('house',-1,currentPlace)">添加房源</button> <button onclick="editFacility(-1,currentPlace)">补充配套</button><br><small>${ll(p).lng.toFixed(5)}, ${ll(p).lat.toFixed(5)}</small> <button onclick="askCity('',{lon:ll(currentPlace).lng,lat:ll(currentPlace).lat})">以此为中心</button>`,
    )
    .openOn(map);
}
const closeSearch = searchList($("placeSearch"), $("suggestions"), (p) => {
  $("placeSearch").blur();
  if (p.area) {
    askCity(p.place, p);
    return;
  }
  map.setView(ll(p), Math.max(14, map.getZoom()), { animate: false });
  openPlace(p);
});
document.addEventListener("pointerdown", (e) => {
  if (!$("lookup").contains(e.target)) closeSearch();
  if ($("matches") && !e.target.closest(".field")) $("matches").hidden = true;
});
function wireEditorSearch() {
  $("query").addEventListener("input", () => {
    draft.p = null;
    pickedText();
  });
  searchList($("query"), $("matches"), (p) => {
    draft.p = p;
    if (!$("name").value.trim()) $("name").value = p.place;
    if (draft.facility && groups[p.k]) $("category").value = p.k;
    if (draft.work && draft.id < 0 && groups[p.k])
      $("role").value = groups[p.k];
    pickedText();
  });
}
map.on("click", (e) => {
  if (loading) return;
  const p = xy(e.latlng);
  if (!inside(p)) return toast("请选择有效的经纬度");
  openPlace(p);
});
