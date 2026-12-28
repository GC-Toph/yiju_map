function numOrNull(id) {
  const value = $(id)?.value;
  return value == null || value === "" ? null : Number(value);
}
function facilities() {
  if (loading) return;
  const last = state.imports.at(-1),
    count = last && state.pois.filter((p) => p.batch === last.id).length;
  show(
    "补充周边配套",
    `<p>录入医院、学校、商店、公园或地铁站，更新附近的热力图和候选房源。较远的位置不受影响。仅保存在当前浏览器。</p>
 <div class="actions"><button class="primary" id="newPoi" onclick="editFacility()">添加设施</button>
 <button onclick="$('importPois').click()">导入 JSON</button><button onclick="exportPois()">导出 JSON</button></div>
 <input type="file" id="importPois" accept=".json" hidden><p id="fileError" class="danger"></p>
 <div id="nearbyList"></div><div class="row listTitle"><h3 class="fill">已补充 ${state.pois.length} 处</h3>${last ? `<button class="link" id="undoImport">撤销上次导入（${count} 处）</button>` : ""}</div>
 <div id="manualList">${state.pois.map((p, i) => `<button onclick="editFacility(${i})">${esc(p.name)}<span class="fill"></span>${groups[p.k]} ${icon("edit", 15)}</button>`).join("") || "<p>也可以在地图上点击位置，选择「补充配套」。</p>"}</div>
 <details><summary>导入格式</summary><p>JSON 数组，使用 WGS84 经纬度。导入时按类别、名称、位置合并，质量为可选的 0–100 分。</p><pre>${esc(JSON.stringify([poiRecord({ x: 0, y: 0, k: 3, name: "示例公园", quality: 90 })], null, 2))}</pre></details>`,
  );
  if (last)
    $("undoImport").onclick = () => {
      if (!confirm(`确定移除上次导入的 ${count} 处设施？`)) return;
      try {
        commitPois(
          state.pois.filter((p) => p.batch !== last.id),
          state.imports.slice(0, -1),
        );
        facilities();
      } catch (e) {
        $("fileError").textContent = e.message;
      }
    };
  if (streetLayer) nearbyFacilities();
  const input = $("importPois");
  input.onchange = async () => {
    try {
      const file = input.files[0];
      if (!file) return;
      if (file.size > 2000000) throw Error("文件超过 2 MB");
      const rows = JSON.parse((await file.text()).replace(/^\uFEFF/, ""));
      if (!Array.isArray(rows) || !rows.length)
        throw Error("需要非空 JSON 数组");
      let next = [...state.pois];
      rows.forEach((r, i) => {
        const k = groups.indexOf(r?.category);
        if (
          k < 0 ||
          typeof r.name !== "string" ||
          !r.name.trim() ||
          r.name.length > 60 ||
          !validCoords(r.lon, r.lat) ||
          (r.quality != null &&
            (!Number.isFinite(r.quality) || r.quality < 0 || r.quality > 100))
        )
          throw Error("第 " + (i + 1) + " 行地点或质量无效");
        const item = {
          name: r.name.trim(),
          k,
          quality: r.quality ?? null,
          ...xy({ lng: r.lon, lat: r.lat }),
        };
        const j = next.findIndex(
          (p) =>
            p.k === k &&
            p.name === item.name &&
            p.x === item.x &&
            p.y === item.y,
        );
        if (j === -1) next.push(item);
        else next[j] = item;
      });
      commitPois(next);
      facilities();
    } catch (err) {
      $("fileError").textContent = err.message;
      input.value = "";
    }
  };
}
// Lists what the street layer shows in view that neither the bundled pack nor the user has yet.
function nearbyFacilities() {
  const bounds = map.getBounds(),
    origin = xy(map.getCenter()),
    low = xy(bounds.getSouthWest()),
    high = xy(bounds.getNorthEast()),
    box = [low.x, low.y, high.x, high.y],
    places = placesInView(),
    options = [];
  const visible = (places ?? streetPlaces())
    .filter(([, x, y, k]) => k >= 0 && bounds.contains(ll({ x, y })))
    .map(([place, x, y, k]) => ({
      place,
      x,
      y,
      k,
      dist: Math.hypot(x - origin.x, y - origin.y),
    }))
    .sort((a, b) => a.dist - b.dist);
  for (const p of visible)
    if (
      nearest(p.x, p.y, p.k, true).dist >= 100 &&
      !options.some((q) => q.k === p.k && Math.hypot(q.x - p.x, q.y - p.y) < 100)
    )
      options.push(p);
  // An empty view is worth importing too: it records that nothing is there.
  const complete =
    places &&
    (options.length ||
      !surveyed(low.x, low.y) ||
      !surveyed(high.x, high.y) ||
      !surveyed(low.x, high.y) ||
      !surveyed(high.x, low.y));
  $("nearbyList").innerHTML = `<details><summary>从当前地图选择设施（${options.length}）</summary>
 <p>列出视野内已识别、而离线数据和补充列表都没有的设施。核实后保存才会参与评分。${
   complete
     ? "「全部导入」会加入全部这些设施，并把当前视野记为已查全，范围内按实际距离计分。"
     : places
       ? ""
       : "放大到能看清街巷并等图块加载完，就能一次导入整个视野。"
 }</p>
 ${complete ? '<div class="actions"><button class="primary" type="button" id="importAllPois">全部导入</button></div>' : ""}<div></div></details>`;
  if (complete)
    $("importAllPois").onclick = () => {
      const id = Date.now();
      try {
        commitPois(
          [
            ...state.pois,
            ...options.map(({ place, k, x, y }) => ({
              name: place,
              k,
              x,
              y,
              quality: null,
              batch: id,
            })),
          ],
          [...state.imports, { id, box }],
        );
        facilities();
      } catch (e) {
        toast(e.message);
      }
    };
  for (const p of options.slice(0, 60)) {
    const b = document.createElement("button");
    b.textContent = groups[p.k] + " · " + p.place;
    b.onclick = () => editFacility(-1, p);
    $("nearbyList").querySelector("details > div:last-child").appendChild(b);
  }
}
function poiRecord(p) {
  const c = ll(p);
  return {
    name: p.name,
    category: groups[p.k],
    lon: +c.lng.toFixed(6),
    lat: +c.lat.toFixed(6),
    quality: p.quality,
  };
}
function exportPois() {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(state.pois.map(poiRecord), null, 2)], {
      type: "application/json",
    }),
  );
  link.download = $("city").selectedOptions[0].text + "-配套.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}
function commitPois(pois, imports = state.imports) {
  const before = { pois: state.pois, imports: state.imports };
  Object.assign(state, { pois, imports });
  indexPlaces();
  if (state.sort === "custom")
    try {
      calculateCustom(state.formula);
    } catch (e) {
      Object.assign(state, before);
      indexPlaces();
      throw Error("请先调整当前公式。" + e.message);
    }
  $("modal").close();
  render();
  toast("周边配套和评分已更新");
}
function editFacility(id = -1, p = null) {
  const old = state.pois[id];
  draft = { p: old || p, work: false, facility: true };
  map.closePopup();
  show(
    old ? "编辑设施" : "补充配套",
    `<form id="poiForm">
 <label>设施名称<input required id="name" maxlength="60" value="${esc(old?.name || p?.place)}"></label>
 <div class="grid"><label>类别<select id="category">${groups.map((s, i) => `<option value="${i}" ${i === (old?.k ?? p?.k) ? "selected" : ""}>${s}</option>`).join("")}</select></label>
 ${field("poiQuality", "质量（可选）", old?.quality, 0, 100, 1, true)}</div>
 <div class="field"><button type="button" class="link" onclick="beginPick()">地图选点</button>
 <label><input id="query" placeholder="搜索地点或输入经度,纬度" autocomplete="off"></label><div id="matches"></div></div>
 <div class="picked" id="picked"></div><p id="poiError" class="danger"></p>
 <div class="actions">${old ? '<button class="danger" type="button" id="deletePoi">删除</button>' : ""}<div class="fill"></div><button type="button" onclick="facilities()">配套列表</button><button class="primary">保存设施</button></div></form>`,
  );
  wireEditorSearch();
  pickedText();
  function commit(list) {
    try {
      commitPois(list);
    } catch (e) {
      $("poiError").textContent = e.message;
    }
  }
  if (old)
    $("deletePoi").onclick = () => {
      if (confirm("确定删除该设施？"))
        commit(state.pois.filter((_, j) => j !== id));
    };
  $("poiForm").onsubmit = (e) => {
    e.preventDefault();
    const name = $("name").value.trim();
    if (!name || !draft.p)
      return ($("poiError").textContent =
        "请填写名称，并通过搜索结果或地图确认位置。");
    const { x, y } = draft.p,
      list = [...state.pois];
    list[old ? id : list.length] = {
      name,
      k: +$("category").value,
      x,
      y,
      quality: numOrNull("poiQuality"),
    };
    commit(list);
  };
}
let marked; // the list whose markers are on the map; edits always replace the list
function markFacilities() {
  if (marked === state.pois) return;
  marked = state.pois;
  facilityMarks.clearLayers();
  importedMarks.clearLayers();
  $("poiCount").textContent = state.pois.length
    ? "已补充 " + state.pois.length + " 处"
    : "医院、教育、超市等";
  state.pois.forEach((p, i) => {
    L.marker(ll(p), {
      title: p.name,
      icon: L.divIcon({
        className: "userPoi",
        iconSize: [23, 23],
        iconAnchor: [11, 11],
        html: `<b>${["医", "学", "便", "园", "超", "铁"][p.k]}</b>`,
      }),
    })
      .on("click", () => atMark(p, () => editFacility(i)))
      .addTo(p.batch ? importedMarks : facilityMarks);
  });
}
function houseExtras(h) {
  return `<details id="manualTime"><summary>实测单程时间（分钟）</summary>
 <p>留空使用估算值，仅覆盖这套房的对应行程。</p><div class="grid">${state.works.map((p) => field("t" + p.code, p.code + " · " + esc(p.name), h?.minutes?.[p.code], 0, 10000, 0.1, true)).join("") || "请先添加关注点"}</div></details>
 <details id="manualLocal"><summary>补充配套距离与质量</summary><p>距离按米填写，质量按 0–100 分。手填距离覆盖地图值。只有自评分时直接采用自评分。</p>
 <div class="grid">${groups
   .slice(0, 5)
   .map(
     (g, i) =>
       field(
         "d" + i,
         g + "距离（米）",
         h?.distances?.[i],
         0,
         1000000,
         1,
         true,
       ) + field("q" + i, g + "质量", h?.quality?.[i], 0, 100, 1, true),
   )
   .join("")}</div></details>`;
}
