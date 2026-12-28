function clearSamples() {
  show(
    "移除示例房源",
    `<p>将移除当前城市的所有示例房源，保留自行添加或编辑过的房源、关注点和评分偏好。</p><div class="actions"><div class="fill"></div><button onclick="$('modal').close()">取消</button><button class="danger" id="clear">确认移除</button></div>`,
  );
  $("clear").onclick = () => {
    state.homes = state.homes.filter((p) => !p.img);
    $("modal").close();
    fit();
    render();
  };
}
// Shows the saved record everywhere it appears.
function render() {
  save();
  pointMarks.clearLayers();
  $("wc").textContent = state.works.length;
  $("jobs").innerHTML = state.works
    .map((p, i) => {
      let color = colors[i % colors.length],
        ch = p.code;
      L.marker(ll(p), {
        title: p.name,
        icon: L.divIcon({
          className: "marker",
          iconSize: [40, 40],
          iconAnchor: [20, 44],
          html: `<div class="workpin" style="--c:${color}">${ch}<span>${esc(p.name)}</span></div>`,
        }),
        zIndexOffset: 900,
      })
        .on("click", () => atMark(p, () => edit("work", i)))
        .addTo(pointMarks);
      return `<button class="job" onclick="edit('work',${i})"><span class="letter" style="--c:${color}">${ch}</span><div class="fill"><strong style="display:block">${esc(p.name)} <span class="role">${p.role} · ${p.direction === "far" ? "远离" : "靠近"}</span></strong><small>${icon(p.mode, 15)}${p.mode}<i></i>${p.days} 天/周<i></i>${p.importance} 倍</small></div>${icon("edit", 17)}</button>`;
    })
    .join("");
  if (!state.works.length)
    $("jobs").innerHTML =
      '<p class="note">搜索或在地图选点，添加工作地点、学校等常去的地方。</p>';
  markFacilities();
  renderRanking();
  $("legend").hidden =
    !hot || (!state.works.length && !state.pois.length && !!data.id);
  paint();
}
// Sorting and formulas change only the ranking, never the points or map colours.
function rerank() {
  if (save()) render();
  else renderRanking();
}
function renderRanking() {
  active = null;
  homeMarks.clearLayers();
  map.closePopup();
  $("hc").textContent = state.homes.length;
  rank = orderedHomes();
  $("sort").value = state.sort;
  $("formulaStatus").hidden = !state.formula;
  $("formulaText").textContent = state.formula;
  $("customOption").disabled = !state.formula;
  $("formulaStatus").classList.toggle("paused", state.sort !== "custom");
  $("formulaLabel").textContent =
    state.sort === "custom"
      ? "公式排序中"
      : state.formula
        ? "已存公式"
        : "自动加权";

  $("cards").innerHTML =
    rank
      .map((p, i) => {
        let n = scoreText(p);
        let el = L.marker(ll(p), {
          title: p.name + " " + n + "分",
          icon: L.divIcon({
            className: "marker " + (i ? "" : "best"),
            iconSize: [63, 34],
            iconAnchor: [31, 39],
            html: `<div class="housepin">${icon("home", 17)}${n}</div>`,
          }),
          zIndexOffset: i ? 100 : 600,
        })
          .on("click", () => atMark(p, () => detail(i)))
          .addTo(homeMarks);
        p.marker = el;
        return `<button id="r${i}" class="card" onclick="detail(${i})"><div class="photo">${p.img ? `<img alt="" src="${photo(p.img)}">` : icon("home", 28)}<b>${i + 1}</b></div><div class="fill"><h3>${esc(p.name)}</h3><div class="meta">${p.rooms} 室<i></i>${p.area} ㎡<i></i>${p.yield == null ? "租金待补" : p.yield.toFixed(2) + "%"}</div><div class="price">${p.price}<small>万</small>${p.price > state.budget ? '<span class="pill">超预算</span>' : p.points.some((v, j) => state.works[j].direction !== "far" && v.time > v.target) ? '<span class="pill">超时</span>' : p.life == null ? '<span class="pill">配套待补</span>' : ""}</div></div><div class="score">${n}<small>${state.sort === "custom" ? "公式值" : "分"}</small></div></button>`;
      })
      .join("") || '<div class="empty">点击下方按钮添加第一套房源</div>';
  if (rank.some((p) => p.img))
    $("cards").insertAdjacentHTML(
      "beforeend",
      '<button class="muted" style="margin:12px auto" onclick="clearSamples()">移除示例房源</button>',
    );
  if ($("demo")) $("demo").hidden = !rank.some((p) => p.img);
  $("export").disabled = !rank.length;
}
function atMark(p, fn) {
  if (picking) takePick(p);
  else fn();
}
function detail(i) {
  let p = rank[i];
  if (active != null) {
    $("r" + active)?.classList.remove("chosen");
    rank[active]?.marker.getElement()?.classList.remove("selected");
  }
  active = i;
  $("r" + i).classList.add("chosen");
  p.marker.getElement().classList.add("selected");
  let el = $("r" + i),
    list = $("cards");
  if (
    el.offsetTop < list.scrollTop ||
    el.getBoundingClientRect().bottom > list.getBoundingClientRect().bottom ||
    el.getBoundingClientRect().top < list.getBoundingClientRect().top
  )
    list.scrollTop +=
      el.getBoundingClientRect().top - list.getBoundingClientRect().top - 8;
  map.panTo(ll(p), { animate: false });
  show(
    esc(p.name),
    `<p>${p.rooms} 室 · ${p.area} ㎡ · 总价 ${p.price} 万 · 月租 ${p.rent == null ? "待补充" : p.rent + " 元"}</p>
 ${formulaDetail(p)}<div class="box"><div class="row"><b>默认综合评分</b><div class="fill"></div><span class="score">${p.total == null ? "待补充" : displayNumber(p.total, 1) + " 分"}</span></div>
 ${["关注地点", "生活配套", "房产性价比"].map((n, j) => `<div class="row">${n}<span class="muted">权重 ${state.weights[j]}</span><div class="fill"></div><strong>${displayNumber([p.commute, p.life, p.value][j], 1)}</strong></div>`).join("")}</div>
 <h3>关注地点与单程估算</h3>${state.works.map((w, j) => `<p>${w.code} · ${esc(w.name)} · ${w.mode}${p.minutes?.[w.code] != null ? "（实测）" : "约"} ${p.times[j]} 分钟  · ${p.points[j].km.toFixed(2)} km · ${p.points[j].score.toFixed(1)} 分</p>`).join("")}
 <h3>最近的生活配套</h3>${p.scores
   .map((s, j) => {
     let n = p.near[j];
     return `<div class="row" style="margin:8px 0"><p class="fill">${groups[j]} · ${n.manual ? "自填距离" : esc(n.p?.[2] || (n.p ? "未命名" : "暂无设施数据"))} ${n.dist == null ? "" : distance(n.dist)}${p.quality?.[j] != null ? "（已自评）" : ""}</p><b style="font-size:14px">${s == null ? "待补充" : Math.round(s) + " 分"}</b></div>`;
   })
   .join("")}
 <p>年租售比 ${p.yield == null ? "租金待补" : p.yield.toFixed(2) + "%"} · ${p.price > state.budget ? "超过预算 " + (p.price - state.budget).toFixed(1) + " 万" : "预算内"} </p>
 <p class="tiny">${p.img ? "示例房源及配图，价格为模拟数据。" : ""}距离为直线估算，设施数据可能缺失。</p>
 <div class="actions"><button class="link" onclick="locate(${i})">${icon("target")}地图定位</button><div class="fill"></div><button class="primary" onclick="edit('house',${p.id})">编辑房源</button></div>`,
  );
}
function locate(i) {
  $("modal").close();
  map.setView(ll(rank[i]), 14.5);
}
