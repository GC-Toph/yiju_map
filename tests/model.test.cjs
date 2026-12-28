const { test } = require("node:test");
const assert = require("node:assert/strict");
const Formula = require("../src/core/formula.js");
const Scoring = require("../src/core/scoring.js");
const Records = require("../src/core/records.js");
const config = require("../data/defaults.json");
const station = (code, x) => ({
  x,
  y: 0,
  code,
  days: 5,
  mode: "步行",
  target: 30,
  importance: 1,
  quality: 100,
  direction: "near",
});
const works = [station("A", 0), station("B", 2000)];
const model = { ...config, works };
const local = () => Scoring.categories.map(() => ({ dist: 500, score: 80 }));
const house = { x: 500, y: 0, price: 600, rent: 12000, area: 100, rooms: 3 };
const row = { ...house, ...Scoring.score(house, model, local) };
const env = Scoring.bindings(row, model);
const compile = (s) =>
  Formula.compile(s, Object.keys(Scoring.variables(works)));
const calc = (s) => compile(s).evaluate(env);
test("地点距离、用时和房源单位", () => {
  assert.deepEqual(row.times, [8, 24]);
  assert.equal(env.B距离, 1.5);
  assert.equal(env.平均时间, 16);
  assert.equal(env.单价, 60000);
  assert.equal(env.年租售比, 2.4);
  assert.equal(env.医院距离, 0.5);
  assert.equal(env.A频次, 5);
  assert.deepEqual(
    Object.keys(env).sort(),
    Object.keys(Scoring.variables(works)).sort(),
  );
});
test("预设与公式值一致", () => {
  assert.equal(calc(Scoring.automatic(config.weights)), row.total);
  assert(Math.abs(calc("100 - 0.6 * 平均时间 - 0.4 * 最长时间") - 80.8) < 1e-9);
});
test("嵌套、括号、全角和一元负号", () => {
  assert.equal(calc("avg（A时间，B时间）+2 × max(A距离,B距离)"), 19);
  assert.equal(calc("clamp(-总价, -15, 0)"), -15);
  assert.equal(calc("abs(A时间 - B时间) + min(总价 / 预算,1)"), 16.75);
});
test("无效表达式不会执行", () => {
  for (const expr of [
    "",
    "3+4",
    "Z时间",
    "A时间+(B时间",
    "2A时间",
    "globalThis.x",
    "alert(1)",
    "A时间;B时间",
    "A时间/0",
    "clamp(A时间,2,1)",
    "abs(B时间,1)",
    "A时间+".repeat(200),
  ])
    assert.throws(() => calc(expr));
});
test("重要度、质量、方向与公平性", () => {
  let weighted = Scoring.score(
    house,
    { ...model, works: [{ ...works[0], importance: 3 }, works[1]] },
    local,
  );
  assert.equal(weighted.avg, 12);
  assert(weighted.commute > row.commute);
  const altered = Scoring.score(
    house,
    {
      ...model,
      works: [
        { ...works[0], quality: 0 },
        { ...works[1], direction: "far" },
      ],
    },
    local,
  );
  assert(altered.points[0].score < row.points[0].score);
  assert.equal(altered.points[1].score, 100 - row.points[1].score);
  assert(
    Scoring.score({ ...house, x: 1000 }, model, local).commute > row.commute,
  );
});
test("房价不影响热力图，同一坐标的房产性价比会改变", () => {
  let other = Scoring.score({ ...house, price: 1200 }, model, local);
  assert.equal(other.areaScore, row.areaScore);
  assert(other.total < row.total);
});
test("五城离线数据与预设站点完整", () => {
  for (const [id, names] of Object.entries(config.stops)) {
    const data = require("../data/cities/" + id + ".json");
    assert.equal(data.poi.length, 6);
    assert(data.poi.every((p) => p.length > 0));
    for (const name of names) assert(data.poi[5].some((p) => p[2] === name));
    assert(data.geo.length === 9 && data.search.length > 0);
  }
});
const emptyLocal = () =>
  Scoring.categories.map(() => ({ dist: null, score: null, p: null }));
test("新区域缺少配套和月租，默认仅按可用项计分", () => {
  const r = Scoring.score({ ...house, rent: null }, model, emptyLocal);
  assert.equal(r.yield, null);
  assert.equal(r.life, null);
  assert(Math.abs(r.areaScore - r.commute) < 1e-9);
  assert(Math.abs(r.total - (45 * r.commute + 20 * r.value) / 65) < 1e-9);
  const blank = Scoring.score(
    { x: 0, y: 0 },
    { ...model, works: [] },
    emptyLocal,
  );
  assert.equal(blank.areaScore, null);
  assert.equal(blank.total, null);
});
test("手工时间、设施距离和 0 分自评生效，公式拒绝未知项", () => {
  const h = {
    ...house,
    minutes: { A: 0, B: 25 },
    distances: [600],
    quality: [90, 0],
  };
  const r = Scoring.score(h, model, emptyLocal);
  assert.deepEqual(r.times, [0, 25]);
  assert.equal(r.scores[1], 0);
  assert.equal(r.scores[0], Scoring.distanceScore(600, 0) * 0.7 + 27);
  const ctx = Scoring.bindings({ ...h, ...r }, model);
  assert.equal(ctx.医院距离, 0.6);
  assert.equal(ctx.教育距离, null);
  assert.throws(() => compile("超市分+地点分").evaluate(ctx), /超市分/);
});
test("地名索引支持五城之外的城市，坐标列顺序为经度、纬度", () => {
  const places = require("../data/places.json");
  for (const prefix of ["成都", "武汉", "重庆", "南京", "西安", "苏州"]) {
    assert(
      places.some(
        ([n, lon, lat]) =>
          n.startsWith(prefix) && lon > 90 && lon < 125 && lat > 20 && lat < 40,
      ),
    );
  }
});
test("合并两个标签页的修改", () => {
  const point = (code, name) => ({ code, name });
  const base = {
    works: [point("A", "公司")],
    homes: [{ name: "甲" }, { name: "乙" }],
    pois: [],
    budget: 800,
    sort: "total",
  };
  const mine = {
    ...base,
    works: [...base.works, point("B", "学校")],
    homes: [{ name: "乙" }, { name: "丙" }],
    sort: "price",
  };
  const theirs = {
    ...base,
    works: [point("A", "新公司"), point("B", "医院")],
    homes: [{ name: "甲" }, { name: "乙", price: 5 }, { name: "丁" }],
    budget: 600,
  };
  const out = Records.merge(base, mine, theirs);
  assert.deepEqual(out.homes, [{ name: "乙", price: 5 }, { name: "丁" }, { name: "丙" }]);
  assert.deepEqual(out.works, [point("A", "新公司"), point("B", "医院"), point("C", "学校")]);
  assert.equal(out.budget, 600);
  assert.equal(out.sort, "price");
  assert.deepEqual(Records.merge(base, base, theirs), theirs);
});
const rules = {
  modes: ["地铁", "步行"],
  roles: ["工作", "其他"],
  builtin: ["sh"],
  settings: config,
};
const person = (code, name, x = 0) => ({ ...station(code, x), name, mode: "地铁", role: "工作" });
const flat = (name, x, extra) => ({ name, x, y: 0, price: 1, area: 1, rooms: 1, rent: null, ...extra });
const record = (fields) => ({
  ...{ works: [], homes: [], pois: [], imports: [], weights: config.weights },
  ...{ budget: 800, limit: 60, sort: "total", formula: "", online: false },
  ...fields,
});
test("备份写出后能原样读回，无法识别的文件会说明原因", () => {
  const saved = record({
    works: [person("A", "公司")],
    homes: [flat("甲", 0, { minutes: { A: 12 }, quality: [1, null, null, null, 0], updated: 5 })],
    pois: [{ name: "医院", x: 1, y: 2, k: 0, quality: null, batch: 7 }],
    imports: [{ id: 7, box: [-1, -1, 9, 9] }],
    formula: "A时间",
  });
  const area = { id: "u1", name: "成都", lon: 104, lat: 30, online: true };
  const text = JSON.stringify(Records.pack({ sh: saved, u1: record() }, [area]));
  const file = Records.unpack(text, rules);
  assert.deepEqual(file.cities, { sh: saved, u1: record() });
  assert.deepEqual(file.areas, [area]);
  const read = (value) => () => Records.unpack(JSON.stringify(value), rules);
  const wrap = (sh) => read({ app: "yiju", version: 1, cities: { sh } });
  assert.throws(() => Records.unpack("{", rules), /不是有效的 JSON/);
  assert.throws(read([]), /补充配套/);
  assert.throws(read({ homes: [] }), /不是宜居地图/);
  assert.throws(read({ app: "yiju", version: 2, cities: {} }), /更新的版本/);
  assert.throws(read({ app: "yiju", cities: {} }), /没有可导入/);
  assert.throws(wrap("x"), /缺少关注地点或房源/);
  assert.throws(wrap({ works: [], homes: [{ name: "甲" }] }), /第 1 个房源/);
  assert.throws(wrap({ works: [person("A", "一"), person("A", "二")], homes: [] }), /代号重复/);
});
test("合并文件：较新的房源优先，不加入文件里的示例，也不删除自己的内容", () => {
  const mine = record({
    works: [..."BCDEFGHIJKL"].map((c, i) => person(c, "点" + c, i * 100)),
    homes: [flat("样板", 0, { img: 1 }), flat("甲", 0, { price: 9, updated: 2 }), flat("乙", 0, { price: 9, updated: 9 })],
  });
  const file = record({
    works: [person("A", "公司", 5000), person("B", "学校", 6000)],
    homes: [flat("甲", 20, { updated: 3 }), flat("乙", 0, { updated: 3 }), flat("甲", 800), flat("样板二", 0, { img: 2 })],
    budget: 1,
  });
  const { record: out, added } = Records.combine(mine, file);
  assert.deepEqual(added, { homes: 1, updated: 1, points: 1, facilities: 0, skipped: 1 });
  assert.deepEqual(out.homes.map((h) => [h.name, h.x, h.price]), [["样板", 0, 1], ["甲", 20, 1], ["乙", 0, 9], ["甲", 800, 1]]);
  assert.equal(out.works.length, 12);
  assert.equal(out.works.find((w) => w.name === "公司").code, "A");
  assert.equal(out.budget, 800);
});
