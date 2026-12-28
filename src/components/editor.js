let draft;
function edit(type, id = -1, p = null) {
  if (loading) return;
  let work = type === "work",
    original = (work ? state.works : state.homes)[id];
  if (work && id < 0 && state.works.length >= 12)
    return toast("最多添加 12 个关注点");
  draft = { type, id, p: p || original, work };
  map.closePopup();
  show(
    (id < 0 ? "添加" : "编辑") + (work ? "关注点" : "房源"),
    `<form id="editor">
 <label>${work ? "地点名称" : "房源名称"}<input type="text" id="name" required maxlength="42" value="${esc(original?.name ?? p?.place)}" placeholder="${work ? "例如 公司、学校或公园" : "例如 锦绣花园"}"></label>
 <div class="field"><div class="row"><b style="font-size:14px">位置</b><div class="fill"></div><button type="button" class="link" onclick="beginPick()">${icon("pin", 16)}地图选点</button></div>
 <label style="margin:0"><input id="query" autocomplete="off" placeholder="搜索地铁站、地标或输入经度,纬度"></label><div id="matches"></div></div>
 <div class="picked" id="picked"></div>
 ${
   work
     ? `<div class="grid"><label>出行方式<select id="mode">${modes.map((m) => `<option ${m === original?.mode ? "selected" : ""}>${m}</option>`).join("")}</select></label>${field("days", "每周频次（天）", original?.days ?? 5, 1, 7)}${pointEditor(original, p)}</div>`
     : `<div class="grid">${field("price", "总价（万元）", original?.price, 0.01, 999999, 0.01)}${field("rent", "月租（元，可选）", original?.rent, 0, 9999999, 1, true)}${field("area", "面积（㎡）", original?.area, 1, 99999, 0.01)}${field("rooms", "卧室数量", original?.rooms, 1, 50)}</div>
 ${houseExtras(original)}`
 }
 <p class="danger" id="editError"></p><div class="actions">${id >= 0 ? '<button type="button" class="danger" onclick="removeItem()">删除</button>' : ""}<div class="fill"></div><button type="button" onclick="$('modal').close()">取消</button><button class="primary" type="submit">保存${work ? "地点" : "房源"}</button></div>
 </form>`,
  );
  pickedText();
  if (!work) $("rent").placeholder = "未知可留空";
  wireEditorSearch();
  $("editor").onsubmit = (e) => {
    e.preventDefault();
    let { p } = draft;
    if (!p) {
      $("picked").textContent = "请从搜索结果中选择，或在地图上选点";
      $("query").focus();
      return;
    }
    let name = $("name").value.trim();
    if (!name) {
      $("name").focus();
      return;
    }
    let item = {
      x: p.x,
      y: p.y,
      name,
      ...(work
        ? {
            days: +$("days").value,
            mode: $("mode").value,
            ...pointData(original),
          }
        : {
            area: +$("area").value,
            price: +$("price").value,
            rent: numOrNull("rent"),
            minutes: Object.fromEntries(
              state.works.map((p) => [p.code, numOrNull("t" + p.code)]),
            ),
            distances: groups.slice(0, 5).map((_, i) => numOrNull("d" + i)),
            rooms: +$("rooms").value,
            updated: Date.now(), // decides which copy to keep when lists are combined
            quality: groups
              .slice(0, 5)
              .map((s, i) =>
                $("q" + i).value === "" ? null : +$("q" + i).value,
              ),
          }),
    };
    let arr = work ? state.works : state.homes;
    const next = arr.slice();
    if (id < 0) next.push(item);
    else next[id] = item;
    if (state.sort === "custom") {
      try {
        calculateCustom(state.formula, {
          ...state,
          [work ? "works" : "homes"]: next,
        });
      } catch (err) {
        return ($("editError").textContent =
          "当前排序公式无法计算，修改公式或输入值后重试。" + err.message);
      }
    }
    if (
      work &&
      id >= 0 &&
      (original.x !== item.x ||
        original.y !== item.y ||
        original.mode !== item.mode)
    )
      for (const h of state.homes)
        if (h.minutes) delete h.minutes[original.code];
    if (id < 0) arr.push(item);
    else arr[id] = item;
    $("modal").close();
    fit();
    render();
    const index = rank.findIndex((a) => a.id === state.homes.indexOf(item));
    if (index >= 0) {
      $("cards").scrollTop = $("r" + index).offsetTop - $("r0").offsetTop;
      toast("已更新排名 · 第 " + (index + 1) + " 名");
    } else toast("热力图与排名已更新");
  };
}
function pickedText() {
  let p = draft.p;
  $("picked").textContent = p
    ? "已选 " +
      (p.place || "") +
      "  " +
      ll(p).lng.toFixed(5) +
      ", " +
      ll(p).lat.toFixed(5)
    : "可输入 WGS84 坐标，或在地图上选点";
}
function beginPick() {
  $("city").disabled = true;
  picking = true;
  $("modal").close();
  $("pick").hidden = false;
  $("pick").innerHTML =
    '点击地图选择位置<button class="primary" onclick="cancelPick()">取消</button>';
  document.body.classList.add("picking");
  $("map").closest("main").scrollTop = 0;
  document.querySelector(".modes").hidden = $("prefs").hidden = true;
  map.invalidateSize();
}
function stopPick() {
  $("city").disabled = false;
  picking = null;
  $("pick").hidden = true;
  document.body.classList.remove("picking");
  document.querySelector(".modes").hidden = $("prefs").hidden = false;
  map.invalidateSize();
}
function cancelPick() {
  stopPick();
  $("modal").showModal();
}
function takePick({ x, y }) {
  draft.p = { x, y };
  $("matches").innerHTML = "";
  $("query").value = "";
  pickedText();
  cancelPick();
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && picking) cancelPick();
});
function removeItem() {
  let { id, work } = draft,
    arr = work ? state.works : state.homes;

  if (
    work &&
    state.formula &&
    Formula.compile(
      state.formula,
      Object.keys(Scoring.variables(state.works)),
    ).used.some((v) => v.startsWith(arr[id].code))
  ) {
    show(
      "地点仍在使用",
      `<p>排序公式引用了 ${arr[id].code}。请先移除该变量或恢复自动评分，再删除地点。</p><div class="actions"><button class="primary" onclick="openFormula()">编辑公式</button></div>`,
    );
    return;
  }
  show(
    "删除" + (work ? "关注点" : "房源"),
    `<p>确定删除「${esc(arr[id].name)}」并重新评分吗？</p><div class="actions"><div class="fill"></div><button onclick="$('modal').close()">取消</button><button class="danger" id="confirmDel">确认删除</button></div>`,
  );
  $("confirmDel").onclick = () => {
    if (work)
      for (const h of state.homes)
        if (h.minutes) delete h.minutes[arr[id].code];
    arr.splice(id, 1);
    $("modal").close();
    fit();
    render();
  };
}

const nextCode = () => Records.freeCode(state.works);
function pointEditor(original, p) {
  const role = original?.role || groups[p?.k] || "工作";
  return `<label>地点类别<select id="role">${roles.map((m) => `<option ${m === role ? "selected" : ""}>${m}</option>`).join("")}</select></label>
 <label>偏好<select id="direction"><option value="near">越近越好</option><option value="far" ${original?.direction === "far" ? "selected" : ""}>越远越好</option></select></label>
 ${field("importance", "重要度（倍）", original?.importance ?? 1, 0.1, 10, 0.1)}
 ${field("pointQuality", "质量（0–100）", original?.quality ?? 100, 0, 100)}
 <label class="full">目标用时（分钟）<input id="targetTime" type="number" min="1" max="360" value="${original?.target ?? ""}" placeholder="跟随全局目标 · ${state.limit} 分钟"></label>
 <p class="full">公式用 ${original?.code || nextCode()} 表示此地点。重要度与每周频次相乘，质量越低，地点得分折减越多。更改位置或方式将清除该点的实测时间。</p>`;
}
function pointData(original) {
  return {
    code: original?.code || nextCode(),
    role: $("role").value,
    direction: $("direction").value,
    importance: +$("importance").value,
    quality: +$("pointQuality").value,
    target: +$("targetTime").value || null,
  };
}
