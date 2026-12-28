// All coordinates are in local metres, time in minutes, sale price in 万元.
const Scoring = (() => {
  const categories = ["医院", "教育", "便利店", "公园", "超市", "地铁站"];
  const pointFields = {
    评分: "分",
    时间: "分钟",
    距离: "公里",
    权重: "倍",
    频次: "天/周",
    目标: "分钟",
    质量: "分",
  };
  const baseFields = {
    地点分: "分",
    配套分: "分",
    性价比分: "分",
    平均时间: "加权分钟",
    最长时间: "分钟",
    总价: "万元",
    月租: "元",
    面积: "㎡",
    卧室: "间",
    年租售比: "百分数",
    预算: "万元",
    单价: "元/㎡",
  };
  function variables(works) {
    const vars = { ...baseFields };
    for (const group of categories.slice(0, 5)) {
      vars[group + "分"] = "分";
      vars[group + "距离"] = "公里";
    }
    for (const p of works)
      for (const [k, v] of Object.entries(pointFields)) vars[p.code + k] = v;
    return vars;
  }
  function minutes(km, mode, access) {
    const walk = km * 16;
    if (mode === "步行") return walk;
    if (mode === "骑行") return Math.min(walk, km * 5.2 + 2);
    if (mode === "驾车") return Math.min(walk, km * 3.2 + 6);
    return Math.min(walk, 6 + access * 14 + km * 2.45, km * 4.3 + 11);
  }
  const clamp = (n) => Math.max(0, Math.min(100, n));
  const typical = [1600, 850, 600, 1000, 1100, 1000];
  function distanceScore(m, i) {
    return 100 / (1 + (m / typical[i]) ** 1.65);
  }
  // How far a facility entered by hand counts where the surroundings have not been fully recorded.
  const reach = (i) => typical[i] * 2;
  function mean(values, weights) {
    let total = 0,
      denom = 0;
    values.forEach((v, i) => {
      if (Number.isFinite(v) && weights[i] > 0) {
        total += v * weights[i];
        denom += weights[i];
      }
    });
    return denom ? total / denom : null;
  }
  function score(h, state, local) {
    const { x, y, price, rent, quality } = h,
      w = state.weights,
      near = local(x, y).map((n, i) =>
        h.distances?.[i] != null
          ? {
              dist: h.distances[i],
              score: distanceScore(h.distances[i], i),
              manual: true,
            }
          : n,
      );
    let sum = 0,
      minutesSum = 0,
      scoreSum = 0,
      worst = 100,
      longest = 0;
    const points = state.works.map((p) => {
      const km = Math.hypot(x - p.x, y - p.y) / 1000;
      const access =
        ((near[5].dist ?? Infinity) + (local(p.x, p.y)[5].dist ?? Infinity)) /
        1000;
      const t =
        h.minutes?.[p.code] ??
        Math.round(minutes(km, p.mode, access) * 10) / 10;
      const target = p.target || state.limit,
        weight = p.days * p.importance;
      const proximity = clamp(
        100 - (70 * t) / target - 30 * Math.max(0, t / target - 1),
      );
      const raw = p.direction === "far" ? 100 - proximity : proximity;
      const value = raw * (0.7 + (0.3 * p.quality) / 100);
      sum += weight;
      minutesSum += weight * t;
      scoreSum += weight * value;
      worst = Math.min(worst, value);
      longest = Math.max(longest, t);
      return { km, time: t, target, score: value };
    });
    const avg = sum ? minutesSum / sum : null,
      commute = sum ? (0.6 * scoreSum) / sum + 0.4 * worst : null;
    if (!sum) longest = null;
    const scores = near
      .slice(0, 5)
      .map((n, i) =>
        quality?.[i] == null
          ? n.score
          : n.score == null
            ? quality[i]
            : 0.7 * n.score + 0.3 * quality[i],
      );
    const life = mean(scores, w.slice(3));
    const yieldPct = price && rent != null ? (rent * 12) / price / 100 : null;
    const value = mean(
      [
        yieldPct == null ? null : clamp((yieldPct / 3) * 100),
        price ? clamp(100 - 120 * (price / state.budget - 0.7)) : null,
      ],
      [0.6, 0.4],
    );
    const areaScore = mean([commute, life], w);
    const total = mean([commute, life, value], w);
    return {
      near,
      avg,
      longest,
      points,
      times: points.map((p) => p.time),
      commute,
      life,
      scores,
      yield: yieldPct,
      value,
      areaScore,
      total,
    };
  }
  function bindings(h, state) {
    const out = {
      地点分: h.commute,
      配套分: h.life,
      性价比分: h.value,
      平均时间: h.avg,
      最长时间: h.longest,
      总价: h.price,
      月租: h.rent,
      面积: h.area,
      卧室: h.rooms,
      年租售比: h.yield,
      预算: state.budget,
      单价: (h.price * 10000) / h.area,
    };
    h.scores.forEach((s, i) => {
      out[categories[i] + "分"] = s;
      out[categories[i] + "距离"] =
        h.near[i].dist == null ? null : h.near[i].dist / 1000;
    });
    state.works.forEach((p, i) => {
      const values = h.points[i],
        id = p.code;
      out[id + "评分"] = values.score;
      out[id + "时间"] = values.time;
      out[id + "距离"] = values.km;
      out[id + "目标"] = values.target;
      out[id + "质量"] = p.quality;
      out[id + "权重"] = p.importance;
      out[id + "频次"] = p.days;
    });
    return out;
  }
  function automatic(w) {
    return (
      "(" +
      w[0] +
      " * 地点分 + " +
      w[1] +
      " * 配套分 + " +
      w[2] +
      " * 性价比分) / " +
      (w[0] + w[1] + w[2])
    );
  }
  return {
    distanceScore,
    reach,
    mean,
    categories,
    pointFields,
    baseFields,
    variables,
    minutes,
    score,
    bindings,
    automatic,
  };
})();
if (typeof module !== "undefined") module.exports = Scoring;
