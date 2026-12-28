function preferences() {
  if (!state || loading) return;
  let names = ["关注地点", "生活配套", "房产性价比", ...groups.slice(0, 5)];
  function slider(n, i) {
    return `<label><output id="o${i}">${state.weights[i]}</output>${n}<input id="w${i}" type="range" min="0" max="100" value="${state.weights[i]}" oninput="$('o${i}').value=this.value"></label>`;
  }
  show(
    "评分偏好",
    `<form id="settings"><div class="grid">${field("budget", "总价预算（万元）", state.budget, 1, 999999, 0.01)}${field("limit", "默认目标（分钟）", state.limit, 5, 300)}</div>
 <h3>综合评分权重</h3><p>${state.sort === "custom" ? "自定义公式生效中，顶层权重仅影响默认分和热力图。" : ""}权重自动归一化。热力图使用地点与配套两项。</p>${names.slice(0, 3).map(slider).join("")}
 <details><summary>调整五类生活配套权重</summary>${names
   .slice(3)
   .map((s, j) => slider(s, j + 3))
   .join("")}</details>
 <p id="error" class="danger"></p><div class="actions"><button type="button" id="reset">恢复默认</button><div class="fill"></div><button class="primary">应用偏好</button></div></form>`,
  );
  $("reset").onclick = () => {
    defaults.forEach((w, i) => ($("w" + i).value = $("o" + i).value = w));
    $("budget").value = settings.budget;
    $("limit").value = settings.limit;
  };
  $("settings").onsubmit = (e) => {
    e.preventDefault();
    let w = names.map((_, i) => +$("w" + i).value);
    if ((!w[0] && !w[1]) || !w.slice(3).some(Boolean))
      return ($("error").textContent =
        "地点与配套至少保留一项，五类配套也至少保留一项。");
    if (state.sort === "custom") {
      try {
        calculateCustom(state.formula, {
          ...state,
          weights: w,
          budget: +$("budget").value,
          limit: +$("limit").value,
        });
      } catch (err) {
        return ($("error").textContent = err.message);
      }
    }
    state.weights = w;
    state.budget = +$("budget").value;
    state.limit = +$("limit").value;
    $("modal").close();
    render();
    toast("已按新偏好重新评分");
  };
}
function about() {
  if (!state || loading) return;
  show(
    "评分说明",
    `<p>内置房源名称、位置、价格和配图均为演示，录入自己的房源后可作初筛。缺项不作零分，按已有项目的权重重新分配。不同房源数据完整度不同时，请先核实再比较。</p>
 <h3>热力图与地点分</h3><p>暖色表示区域适宜度高。仅使用地点和配套分，点地图可查看该点估算。每人单程按直线距离、出行速度和固定开销估算，地铁参考两端最近站距离，未计算线路、换乘、拥堵或过江绕行。</p>
 <p>靠近型地点在目标用时处得 30 分，超时继续扣分，最低 0 分。远离型取反。质量每降低 10 分，折减原始分的 3%。地点分取 60% 的加权平均分与 40% 的最低分，权重为每周频次乘以重要度。</p>
 <p>自定义公式只用于候选房源。热力图始终使用地点与配套权重，不推测未知房价。公式值越高排名越前，不强制限制在 0–100 分。</p>
 <h3>配套距离与质量</h3><p>医院、教育、便利店、公园、超市取最近设施，基准距离分别为 1600、850、600、1000、1100 米。距离得分为 100 ÷ [1 +（距离 ÷ 基准距离）的 1.65 次方]。急诊、全天营业和公园面积最多加 8 分，封顶 100。房源自评可占该类 30%。学校含幼儿园，未核验学区、入学资格及医院等级。没有查全配套的位置只参考附近手动补充的设施，其余显示待补充，热力图用浅色表示。</p>
 <h3>房产性价比</h3><p>列表百分比为年租售比（月租 × 12 ÷ 总价）。性价比中年租售比占 60%，达到 3% 得满分。预算占 40%，总价在预算七成以内给满分，此后每增加预算的 10% 扣 12 分，最低 0 分。以上均为演示假设。</p>
 <h3>地图数据</h3><p>© <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap 贡献者</a>，地名来自 <a href="https://www.geonames.org/">GeoNames</a>。在线街道底图来自 OpenFreeMap，用于定位与选取设施。保存后才参与评分。${data.id ? "" : data.date + ' Geofabrik 离线数据。<a href="#" onclick="downloadData();return false">下载本市衍生数据（ODbL）</a>'}配图来自 Unsplash。工作地点与房源保存在当前浏览器中。</p>

 <div class="actions"><div class="fill"></div><button class="primary" onclick="preferences()">评分偏好</button></div>`,
  );
}
