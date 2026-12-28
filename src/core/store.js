// State shared by the ordered, classic scripts in index.html.
let data,
  state,
  city,
  scale,
  rank = [],
  loading = true,
  hot = true,
  picking = null,
  active = null,
  timer,
  cache = new Map(),
  indices,
  seq = 0;
const groups = Scoring.categories,
  colors = ["#5165d9", "#e06a2d", "#a246bb", "#127095", "#cf4680", "#518434"],
  modes = ["地铁", "驾车", "骑行", "步行"],
  letter = (i) => String.fromCharCode(65 + i);
let settings, defaults;

function save() {
  try {
    localStorage.setItem("yiju5-" + city, JSON.stringify(state));
    localStorage.setItem("yiju5-city", city);
  } catch {
    toast("浏览器无法保存，当前修改仅本次有效");
  }
}
function sample() {
  const stops = settings.stops[city];
  const works = stops.map((name, i) => {
    let p =
      data.poi[5].find((q) => q[2] === name) ||
      data.poi[5]
        .slice()
        .sort(
          (a, b) =>
            Math.hypot(a[0] - (i ? 3800 : -3800), a[1]) -
            Math.hypot(b[0] - (i ? 3800 : -3800), b[1]),
        )[0];
    return {
      name: p[2],
      x: p[0],
      y: p[1],
      mode: "地铁",
      days: 5,
      code: letter(i),
      role: "工作",
      importance: 1,
      target: null,
      quality: 100,
      direction: "near",
    };
  });
  const rows = settings.homes.map((row) => [...row]);
  if (city !== "sh") {
    let used = works.slice();
    for (let r of rows) {
      let best = Infinity,
        p;
      for (let [x, y] of data.poi[5]) {
        let dist = Math.hypot(x - r[1], y - r[2]);
        if (
          dist < best &&
          used.every((t) => Math.hypot(x - t.x, y - t.y) > 1450)
        ) {
          best = dist;
          p = { x, y };
        }
      }
      if (p) {
        used.push(p);
        r[1] = p.x + 145;
        r[2] = p.y + 135;
      }
    }
  }
  return {
    works,
    homes: rows.map(([name, x, y, area, rooms, price, rent], i) => ({
      name:
        city === "sh"
          ? name
          : [
              "悦景花园",
              "城市雅苑",
              "滨河家园",
              "春晓华庭",
              "云栖公馆",
              "阳光新城",
            ][i],
      x,
      y,
      area,
      rooms,
      price,
      rent,
      img: i + 1,
    })),
    weights: [...defaults],
    budget: settings.budget,
    limit: settings.limit,
    sort: "total",
    formula: "",
  };
}
async function loadCity(id) {
  let token = ++seq;
  loading = true;
  $("loader").hidden = false;
  $("loader").textContent = "正在加载城市地图…";
  picking = null;
  stopPick();
  map.closePopup();
  try {
    settings ??= await readData("defaults");
    defaults = settings.weights;
    cityIndex = settings.centers;
    if (!gazetteer.length) gazetteer = await readData("places");
    const area = cityList.find((a) => a.id === id);
    let d = area ? blankData(area) : await readData("cities/" + id);
    if (token !== seq) return;
    data = d;
    city = id;
    scale = 111320 * Math.cos((d.lat * Math.PI) / 180);
    cache.clear();
    d.geo.forEach((g) =>
      g.forEach((a) => {
        let l = Infinity,
          r = -Infinity,
          b = Infinity,
          t = -Infinity;
        for (let i = 0; i < a.length; i += 2) {
          l = Math.min(l, a[i]);
          r = Math.max(r, a[i]);
          b = Math.min(b, a[i + 1]);
          t = Math.max(t, a[i + 1]);
        }
        a.rect = [l, b, r, t];
      }),
    );
    d.labels.sort((a, b) => a[3] - b[3]);
    d.search.sort(
      (a, b) => (b[3] === 5) - (a[3] === 5) || a[0].length - b[0].length,
    );
    state = null;
    try {
      state = JSON.parse(localStorage.getItem("yiju5-" + id));
    } catch {}
    state =
      state ||
      (area
        ? {
            works: [],
            homes: [],
            weights: [...defaults],
            budget: settings.budget,
            limit: settings.limit,
            sort: "total",
            formula: "",
            online: area.online,
          }
        : sample());
    state.pois ??= [];
    setupTowns();
    indexPlaces();
    resetSearch();
    $("sort").value = state.sort;
    setStreets(!!state.online);
    loading = false;
    fit();
    render();
    $("loader").hidden = true;
  } catch (e) {
    if (token !== seq) return;
    console.error(e);
    $("loader").innerHTML =
      '<button onclick="loadCity(city)">加载失败，请用 dist/yiju.html 或本地服务打开</button>';
  }
}
