// Only the housing list uses a custom expression. No hypothetical prices on the heatmap.
function calculateCustom(text, model = state) {
  const program = Formula.compile(
    text,
    Object.keys(Scoring.variables(model.works)),
  );
  const homes = model.homes.map((h, id) => {
    const row = { ...h, id, ...Scoring.score(h, model, local) };
    const env = Scoring.bindings(row, model);
    try {
      row.custom = program.evaluate(env);
    } catch (err) {
      throw Error(h.name + " · " + err.message);
    }
    row.used = program.used.map((k) => [k, env[k]]);
    return row;
  });
  return homes.sort(
    (a, b) => b.custom - a.custom || b.total - a.total || a.id - b.id,
  );
}
function orderedHomes() {
  let homes;
  if (state.formula) {
    try {
      homes = calculateCustom(state.formula);
    } catch (err) {
      // Kept but paused, so filling in what is missing brings it back.
      if (state.sort === "custom") {
        toast("排序公式已暂停。" + err.message);
        state.sort = "total";
        save();
      }
    }
  }
  homes ??= state.homes.map((h, id) => ({ ...h, id, ...evaluate(h) }));
  if (!state.formula && state.sort === "custom") state.sort = "total";
  if (state.sort !== "custom")
    homes.sort((a, b) =>
      state.sort === "price"
        ? a.price - b.price
        : (b[state.sort] ?? -Infinity) - (a[state.sort] ?? -Infinity) ||
          (b.total ?? -Infinity) - (a.total ?? -Infinity) ||
          a.id - b.id,
    );
  return homes;
}
function fmt(n) {
  if (Math.abs(n) >= 1e6 || (n !== 0 && Math.abs(n) < 0.001))
    return n.toExponential(2);
  return Number(n.toFixed(3)).toString();
}
function scoreText(row) {
  if (state.sort !== "custom")
    return row.total == null ? "—" : Math.round(row.total);
  const n = row.custom;
  return Math.abs(n) >= 10000
    ? n.toExponential(1)
    : Number(n.toFixed(2)).toString();
}
function formulaDetail(p) {
  if (!p.used) return "";
  return `<div class="formulaBreakdown"><b>公式值 · ${fmt(p.custom)}</b><code>${esc(state.formula)}</code>
 <p>${p.used.map(([k, v]) => esc(k) + " = " + fmt(v)).join("　")}</p></div>`;
}
function openFormula() {
  if (loading) return;
  const available = state.homes.map((h) => evaluate(h));
  const coefficients = state.weights
    .slice(0, 3)
    .map((w, i) =>
      available.every((h) => [h.commute, h.life, h.value][i] != null) ? w : 0,
    );
  const automatic = coefficients.some(Boolean)
      ? Scoring.automatic(coefficients)
      : "性价比分",
    points = state.works;
  const chips = (keys) =>
    keys
      .map((k) => `<button type="button" data-var="${k}">${k}</button>`)
      .join("");
  const groupVars = groups.slice(0, 5).flatMap((g) => [g + "分", g + "距离"]);
  show(
    "排序公式",
    `<div class="builder">
 <p>公式值越大，房源越靠前。热力图只用地点和配套。</p>
 <div class="presets"><button id="defaultExpr">当前权重</button><button id="timeExpr">兼顾最远通勤</button><button id="pointExpr">按地点加权</button></div>
 <textarea aria-label="排序公式" id="expression" rows="3" maxlength="600" spellcheck="false">${esc(state.formula || automatic)}</textarea>
 <div class="operators">${chips(["+", "-", "*", "/", "(", ")", ",", "min(", "max(", "avg(", "abs(", "clamp("])}<button id="clearExpr">清空</button></div>
 <div id="preview" aria-live="polite"></div>
 <div class="row varTitle"><b>插入变量</b><div class="fill"></div><select id="varGroup" aria-label="变量分组">
 ${points.map((p, i) => `<option value="${i}">${p.code} · ${esc(p.name)}</option>`).join("")}
 <option value="house">房源与综合分</option><option value="poi">周边配套</option></select></div>
 <div id="variables" class="variables"></div><p id="units"></p>
 <details><summary>函数与单位</summary><p>支持四则运算、小括号、min、max、avg、abs 和 clamp(值, 下界, 上界)。距离按公里，用时按分钟，总价和预算按万元，月租和单价按元。年租售比 2.5% 在公式中取 2.5。用负号可让较小的数值排在前面。</p></details>
 <div class="actions"><button id="restore">恢复自动加权</button><div class="fill"></div><button class="primary" id="applyExpr">应用公式</button></div></div>`,
  );
  const input = $("expression"),
    preview = $("preview");
  function previewFormula() {
    try {
      const list = calculateCustom(input.value);
      preview.innerHTML =
        "<b>排名预览</b>" +
        (list.length
          ? list
              .slice(0, 3)
              .map(
                (p, j) =>
                  `<div class="row"><span class="fill">${j + 1}. ${esc(p.name)}</span><strong>${fmt(p.custom)}</strong></div>`,
              )
              .join("")
          : "<p>添加房源后可预览排名</p>");
      $("applyExpr").disabled = false;
    } catch (err) {
      preview.innerHTML = '<p class="danger">' + esc(err.message) + "</p>";
      $("applyExpr").disabled = true;
    }
  }
  function variables() {
    const g = $("varGroup").value,
      p = points[g];
    $("variables").innerHTML = chips(
      p
        ? Object.keys(Scoring.pointFields).map((k) => p.code + k)
        : g === "poi"
          ? groupVars
          : Object.keys(Scoring.baseFields),
    );
    $("units").textContent = p
      ? `${p.role} · ${p.mode} · ${p.days} 天/周 · 重要度 ${p.importance} 倍 · 目标 ${p.target || state.limit} 分钟 · 质量 ${p.quality} 分 · ${p.direction === "far" ? "远离" : "靠近"}`
      : g === "poi"
        ? "各类最近设施的距离（公里）与分数（0–100）。"
        : "总价与预算为万元，月租为元，单价为元/㎡。";
  }
  function set(value) {
    input.value = value;
    input.focus();
    previewFormula();
  }
  $("varGroup").onchange = variables;
  $("defaultExpr").onclick = () => set(automatic);
  $("timeExpr").onclick = () => set("100 - 0.6 * 平均时间 - 0.4 * 最长时间");
  $("pointExpr").disabled = !points.length;
  $("timeExpr").disabled = !points.length;
  $("pointExpr").onclick = () => {
    const weights = points.map((p) => p.code + "权重*" + p.code + "频次");
    set(
      "(" +
        points.map((p, i) => p.code + "评分*" + weights[i]).join(" + ") +
        ") / (" +
        weights.join(" + ") +
        ")",
    );
  };
  $("clearExpr").onclick = () => set("");
  input.oninput = previewFormula;
  document.querySelector(".builder").onclick = (e) => {
    const v = e.target.dataset.var;
    if (!v) return;
    input.setRangeText(v, input.selectionStart, input.selectionEnd, "end");
    input.focus();
    previewFormula();
  };
  function apply(expression) {
    state.formula = expression;
    state.sort = expression ? "custom" : "total";
    $("modal").close();
    rerank();
    $("cards").scrollTop = 0;
    toast(expression ? "已按公式从高到低排序" : "已恢复自动加权");
  }
  $("restore").onclick = () => apply("");
  $("applyExpr").onclick = () => {
    previewFormula();
    if (!$("applyExpr").disabled) apply(input.value.trim());
  };
  variables();
  previewFormula();
}
