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
  seq = 0,
  saved; // stored text of the current city, as last seen by this tab
const groups = Scoring.categories,
  colors = ["#5165d9", "#e06a2d", "#a246bb", "#127095", "#cf4680", "#518434"],
  modes = ["地铁", "驾车", "骑行", "步行"],
  roles = ["工作", ...groups, "家人", "其他"],
  letter = (i) => String.fromCharCode(65 + i);
let settings, defaults;

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
// Returns whether edits from another tab were merged in.
function save() {
  const key = "yiju5-" + city,
    stored = read(key),
    theirs = stored !== saved && parse(stored);
  if (theirs) {
    // Another tab has stored edits this one has not seen.
    state = Records.merge(parse(saved) ?? {}, state, theirs);
    indexPlaces();
  }
  const text = JSON.stringify(state),
    done = text === stored || write(key, text);
  if (done) saved = text;
  // Stays visible until a save succeeds, so no success message can cover it.
  $("unsaved").hidden = done && saveAreas() && write("yiju5-city", city);
  return !!theirs;
}
// Shows what other tabs stored. While something is being edited here, save() merges it instead.
function followTabs() {
  if (loading || picking || $("modal").open) return;
  readAreas();
  const stored = read("yiju5-" + city),
    theirs = stored !== saved && parse(stored);
  if (!theirs) return;
  const online = state.online;
  saved = stored;
  state = { ...blank(), ...theirs };
  indexPlaces();
  if (state.online !== online) setStreets(state.online);
  render();
}
window.addEventListener("storage", followTabs);
$("modal").addEventListener("close", followTabs);
function blank(online = false) {
  return {
    works: [],
    homes: [],
    pois: [],
    imports: [], // views whose facilities were imported in full: { id, box: [left, bottom, right, top] }
    weights: [...defaults],
    budget: settings.budget,
    limit: settings.limit,
    sort: "total",
    formula: "",
    online,
  };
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
      demo: 1, // dropped once edited, like a sample home's img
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
    ...blank(),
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
    saved = read("yiju5-" + id);
    const stored = parse(saved);
    // Records written by older versions take defaults for the fields they lack.
    state = stored
      ? { ...blank(), ...stored }
      : area
        ? blank(area.online)
        : sample();
    saved ??= JSON.stringify(state);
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
    const retry = document.createElement("button");
    retry.textContent =
      location.protocol === "file:" && !window.YIJU_ASSETS
        ? "加载失败，请用 dist/yiju.html 或本地服务打开"
        : "加载失败，点击重试";
    retry.onclick = () => loadCity(id);
    $("loader").replaceChildren(retry);
  }
}
