// Regression tests that run the real page in an installed Chrome or Edge. Skipped when there is none.
const { test, before, after, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { launch, sleep, missing } = require("./chrome.cjs");

// CI must not pass by quietly skipping these.
if (missing && process.env.CI) throw Error(missing);
let browser;
const app = (name, body) => test(name, { skip: missing }, body);
before(async () => {
  if (!missing) browser = await launch();
});
afterEach(() => browser?.reset());
after(() => browser?.close());

// Stands in for OpenFreeMap: like the real tiles, only zoom 14 carries more than stations.
const fakeTiles = (places) => `{
  const places = ${JSON.stringify(places)}, host = "https://tiles.openfreemap.org/", real = window.fetch;
  window.tileRequests = [];
  window.fetch = async (url, options) => {
    if (!String(url).startsWith(host)) return real(url, options);
    if (url === host + "planet") return Response.json({ tiles: [host + "{z}/{x}/{y}"] });
    tileRequests.push(url.slice(host.length));
    return new Response(url.slice(host.length));
  };
  const decode = (bytes) => {
    const [z, x, y] = new TextDecoder().decode(bytes).split("/").map(Number), n = 2 ** z;
    const poi = places.flatMap(({ lon, lat, ...properties }) => {
      const px = ((lon + 180) / 360) * n - x,
        py = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n - y;
      return px >= 0 && px < 1 && py >= 0 && py < 1 && (z >= 14 || properties.subclass === "subway")
        ? [{ type: 1, extent: 4096, properties, loadGeometry: () => [[{ x: px * 4096, y: py * 4096 }]] }]
        : [];
    });
    return { poi: { length: poi.length, feature: (i) => poi[i] } };
  };
  Object.defineProperty(window, "decodeMapTile", { get: () => decode, set() {} });
}`;
const chengdu = { lon: 104.0665, lat: 30.6595 };
const at = (x, y, subclass, name = subclass, center = chengdu) => ({
  lon: center.lon + x / (111320 * Math.cos((center.lat * Math.PI) / 180)),
  lat: center.lat + y / 111320,
  class: subclass === "clinic" ? "hospital" : subclass,
  subclass,
  name,
});
const addHome = (name, x, y) =>
  `edit("house", -1, { x: ${x}, y: ${y}, place: "${name}" });
   $("price").value = 300; $("area").value = 90; $("rooms").value = 3; $("rent").value = 5000;
   $("editor").requestSubmit(); 0`;
const look = (x, y, zoom) =>
  `map.setView(ll({ x: ${x}, y: ${y} }), ${zoom}, { animate: false }); 0`;
const total = (name) => `rank.find((h) => h.name === "${name}").total`;
const stored = (id) => `JSON.parse(localStorage.getItem("yiju5-${id}"))`;

app("自建区域批量导入后，范围外的房源不受影响，且可以撤销", async () => {
  const kinds = ["hospital", "school", "convenience", "park", "supermarket", "subway"];
  const page = await browser.open({
    before: fakeTiles([...kinds.map((k, i) => at(i * 150, 200, k)), at(-300, 0, "clinic")]),
  });
  await page.goto();
  await page.run(
    `askCity("成都", { place: "成都", lon: ${chengdu.lon}, lat: ${chengdu.lat} }); $("newArea").requestSubmit(); 0`,
  );
  await page.until("!loading && data.name === '成都' && !!streetLayer");
  await page.run(`edit("work", -1, { x: 3000, y: 0, place: "公司" }); $("editor").requestSubmit(); 0`);
  await page.run(addHome("甲", 0, 0));
  await page.run(addHome("乙", 6000, 0));
  const before = await page.run(total("乙"));

  await page.run(look(0, 0, 13));
  await page.until("streetTiles.size > 0");
  await page.run("facilities()");
  assert.equal(await page.run("!!$('importAllPois')"), false, "低缩放级别的图块不全，不能算查全");
  await page.run(`$("modal").close(); ${look(0, 0, 14)}`);
  await page.until("!!placesInView()");
  await page.run("facilities(); $('importAllPois').click(); 0");
  assert.equal(await page.run("state.pois.length"), 6, "诊所不算医院");
  assert.equal(await page.run(total("乙")), before);
  assert.equal(await page.run("rank.find((h) => h.name === '乙').life"), null);
  assert(await page.run("rank.find((h) => h.name === '甲').life > 80"));
  assert.match(await page.run("$('cards').textContent"), /配套待补/);

  await page.run("window.confirm = () => true; $('undoImport').click(); 0");
  assert.deepEqual(await page.run("[state.pois.length, state.imports.length]"), [0, 0]);
  assert.deepEqual(page.errors, []);
});

app("手动补充的设施只影响附近的位置", async () => {
  const page = await browser.open();
  await page.goto();
  await page.run(
    `askCity("成都", { place: "成都", lon: ${chengdu.lon}, lat: ${chengdu.lat} }); $("areaOnline").checked = false; $("newArea").requestSubmit(); 0`,
  );
  await page.until("!loading && data.name === '成都'");
  await page.run(`edit("work", -1, { x: 3000, y: 0, place: "公司" }); $("editor").requestSubmit(); 0`);
  await page.run(addHome("甲", 0, 0));
  await page.run(addHome("乙", 6000, 0));
  await page.run(
    `editFacility(-1, { x: 2000, y: 0, place: "医院", k: 0 }); $("poiForm").requestSubmit(); 0`,
  );
  assert(await page.run("rank.find((h) => h.name === '甲').life > 0"));
  assert.equal(await page.run("rank.find((h) => h.name === '乙').life"), null);
});

app("内置城市导入时跳过离线包已有的设施，配套分不会因重复而下降", async () => {
  const pack = require("../data/cities/sh.json");
  const center = { lon: pack.lon, lat: pack.lat };
  const near = (k) =>
    pack.poi[k].filter(([x, y, name, extra]) => name && extra && Math.hypot(x, y) < 1500);
  const copies = [
    ...near(0).map(([x, y, name]) => at(x - 3, y, "hospital", name, center)),
    ...near(3).map(([x, y, name]) => at(x - 3, y, "park", name, center)),
  ];
  assert(copies.length > 5);
  const spot = [-900, -600, -300, 300, 600, 900].find((x) =>
    pack.poi[5].every((p) => Math.hypot(p[0] - x, p[1] - x) > 300),
  );
  const page = await browser.open({
    before: fakeTiles([...copies, at(spot, spot, "subway", "新站", center)]),
  });
  await page.goto();
  const life = `(() => { const out = []; for (let x = -1500; x <= 1500; x += 100) for (let y = -1500; y <= 1500; y += 100) out.push(evaluate({ x, y }).life); return out; })()`;
  const before = await page.run(life);
  await page.run(`${look(0, 0, 14)}; switchStreets(); 0`);
  await page.until("!!streetLayer && !!placesInView()");
  await page.run("facilities(); $('importAllPois').click(); 0");
  assert.deepEqual(await page.run("state.pois.map((p) => p.name)"), ["新站"]);
  assert.deepEqual(await page.run(life), before);
});

app("无法保存时持续提示，恢复后自动消失", async () => {
  const page = await browser.open();
  await page.goto();
  assert.equal(await page.run("$('unsaved').hidden"), true);
  await page.run("window.put = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw Error('full'); }; 0");
  await page.run(addHome("测试房源", 100, 100));
  assert.equal(await page.run("$('unsaved').hidden"), false);
  await page.run("Storage.prototype.setItem = put; render()");
  assert.equal(await page.run("$('unsaved').hidden"), true);
  assert.equal(await page.run(stored("sh") + ".homes.length"), 7);
});

app("两个标签页的修改都会保留", async () => {
  const one = await browser.open();
  const two = await browser.open({ context: one.context });
  await one.goto();
  await two.goto();
  await one.run(addHome("标签页一", 100, 100));
  await two.until("state.homes.length === 7");
  // The other tab is mid-edit, so it cannot follow at once and has to merge when it saves.
  await two.run(`edit("house", -1, { x: 200, y: 200, place: "标签页二" }); 0`);
  await one.run(`${addHome("又一套", 300, 300)}`);
  await one.run("state.homes = state.homes.filter((h) => h.name !== '锦绣华庭'); render()");
  await sleep(200);
  assert.equal(await two.run("state.homes.length"), 7, "编辑中不应替换数据");
  await two.run(`$("price").value = 300; $("area").value = 90; $("rooms").value = 3; $("editor").requestSubmit(); 0`);
  const names = await two.run(stored("sh") + ".homes.map((h) => h.name)");
  for (const name of ["标签页一", "标签页二", "又一套"]) assert(names.includes(name), name);
  assert(!names.includes("锦绣华庭"));
  await one.until("state.homes.some((h) => h.name === '标签页二')");
  assert.deepEqual([...one.errors, ...two.errors], []);
});

app("拖选文字时在弹窗外松手不会丢失表单", async () => {
  const page = await browser.open();
  await page.goto();
  await page.run(`edit("house"); $("name").value = "填了一半"; 0`);
  const [x, y, out] = await page.run(
    "(() => { const r = $('name').getBoundingClientRect(); return [r.x + 60, r.y + r.height / 2, $('modal').getBoundingClientRect().x - 40]; })()",
  );
  await page.mouse("mousePressed", x, y);
  await page.mouse("mouseMoved", out, y);
  await page.mouse("mouseReleased", out, y);
  assert.deepEqual(await page.run("[$('modal').open, $('name').value]"), [true, "填了一半"]);
  await page.mouse("mousePressed", out, y);
  await page.mouse("mouseReleased", out, y);
  assert.equal(await page.run("$('modal').open"), false, "点击背景仍可关闭");
});

app("平移后水体不留残影", async () => {
  const page = await browser.open();
  await page.goto();
  const pixels = "new Promise((r) => canvas.toBlob(async (b) => r((await b.text()).length + ':' + [...new Uint8Array(await crypto.subtle.digest('SHA-1', await b.arrayBuffer()))].join())))";
  await page.run(`setHeat(false); ${look(0, 0, 13)}`);
  await sleep(100);
  const direct = await page.run(pixels);
  await page.run("map.panBy([260, 170], { animate: false }); 0");
  await sleep(100);
  assert.notEqual(await page.run(pixels), direct);
  await page.run("map.panBy([-260, -170], { animate: false }); 0");
  await sleep(100);
  assert.equal(await page.run(pixels), direct);
});

app("加载失败后重试的是所选城市", async () => {
  const page = await browser.open();
  await page.block(["*data/places.json"]);
  await page.goto("", "!!document.querySelector('#loader button')");
  await page.block([]);
  await page.run("document.querySelector('#loader button').click(); 0");
  await page.until("!loading && city === 'sh'");
  await page.block(["*cities/bj.json"]);
  await page.run("$('city').value = 'bj'; $('city').onchange({ target: $('city') }); 0");
  await page.until("!!document.querySelector('#loader button')");
  await page.block([]);
  await page.run("document.querySelector('#loader button').click(); 0");
  await page.until("!loading && city === 'bj'");
  assert.equal(await page.run("$('city').value"), "bj");
});

app("旧记录缺少字段时仍能打开", async () => {
  const page = await browser.open();
  await page.goto();
  await page.run(`localStorage.setItem("yiju5-sh", JSON.stringify({ homes: state.homes, weights: state.weights })); 0`);
  await page.goto();
  assert.equal(await page.run("rank.length"), 6);
});

app("最近设施的查找结果与逐个比较一致", async () => {
  const page = await browser.open();
  await page.goto();
  const wrong = await page.run(`(() => {
    let wrong = 0;
    for (let n = 0; n < 400; n++) {
      const x = ((n * 7919) % 48000) - 24000, y = ((n * 104729) % 48000) - 24000, i = n % 6;
      const best = Math.min(...data.poi[i].map((p) => Math.hypot(p[0] - x, p[1] - y)));
      if (Math.abs(nearest(x, y, i, true).dist - best) > 1e-6) wrong++;
    }
    return wrong;
  })()`);
  assert.equal(wrong, 0);
});

app("保存只重画一次地图，换排序不重画", async () => {
  const page = await browser.open();
  await page.goto();
  await sleep(200);
  const draws = (action) =>
    page.run(`(async () => {
      let count = 0;
      const draw = drawMap;
      drawMap = () => { count++; draw(); };
      ${action};
      for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
      drawMap = draw;
      return count;
    })()`);
  assert.equal(await draws(addHome("新房源", 9000, 9000)), 1);
  assert.equal(await draws("$('sort').value = 'price'; $('sort').onchange({ target: $('sort') })"), 0);
  assert.equal(await page.run("rank[0].name"), "新房源");
  assert.equal(await page.run(stored("sh") + ".sort"), "price");
});

app("拼音未选字时不搜索，选字后立即搜索", async () => {
  const page = await browser.open();
  await page.goto();
  const type = (value, event) =>
    page.run(`$("placeSearch").value = "${value}"; $("placeSearch").dispatchEvent(${event}); $("suggestions").textContent`);
  assert.equal(await type("cheng", 'new InputEvent("input", { isComposing: true })'), "");
  assert.match(await type("成都", 'new CompositionEvent("compositionend")'), /成都市/);
});

app("街道底图放大后重画原图块，批量导入的标记放大后才显示", async () => {
  const page = await browser.open({ before: fakeTiles([at(100, 100, "hospital")]) });
  await page.goto();
  await page.run(
    `askCity("成都", { place: "成都", lon: ${chengdu.lon}, lat: ${chengdu.lat} }); $("newArea").requestSubmit(); 0`,
  );
  await page.until("!loading && data.name === '成都' && !!streetLayer");
  await page.run(look(0, 0, 16));
  await page.until("!!placesInView() && !streetLayer.isLoading()");
  assert(await page.run("document.querySelectorAll('canvas.leaflet-tile').length > 4"));
  assert(await page.run("tileRequests.every((name) => +name.split('/')[0] <= 14)"));
  await page.run("facilities(); $('importAllPois').click(); $('modal').close(); 0");
  const markers = "document.querySelectorAll('.userPoi').length";
  assert.equal(await page.run(markers), 1);
  await page.run(look(0, 0, 12));
  assert.equal(await page.run(markers), 0);
});

// Replaces the download so a test can read the file, and feeds one to the import dialog.
const capture = "saveFile = (name, content) => { window.saved_ = { name, content }; }; 0";
const feed = (content, button) => `(async () => {
  backups();
  await readBackup(new File([${JSON.stringify(content)}], "backup.json"));
  window.preview = $("modal").textContent;
  window.confirm = () => true;
  $("${button}").click();
})()`;
const settled = "!loading && !$('modal').open";

app("备份能在另一台设备上完整恢复", async () => {
  const one = await browser.open({ before: fakeTiles([at(200, 0, "hospital"), at(400, 0, "park")]) });
  await one.goto();
  await one.run(addHome("上海的家", 500, 500));
  await one.run(
    `askCity("成都", { place: "成都", lon: ${chengdu.lon}, lat: ${chengdu.lat} }); $("newArea").requestSubmit(); 0`,
  );
  await one.until("!loading && data.name === '成都' && !!streetLayer");
  await one.run(`edit("work", -1, { x: 3000, y: 0, place: "公司" }); $("editor").requestSubmit(); 0`);
  await one.run(addHome("成都的家", 0, 0));
  await one.run(look(0, 0, 14));
  await one.until("!!placesInView()");
  await one.run("facilities(); $('importAllPois').click(); $('modal').close(); 0");
  await one.run("state.formula = '地点分 + 配套分'; state.sort = 'custom'; render()");
  await one.run(`${capture}; saveBackup(); 0`);
  const { name, content } = await one.run("saved_");
  assert.match(name, /^宜居地图-全部备份-\d{4}-\d\d-\d\d\.json$/);
  assert.deepEqual(Object.keys(JSON.parse(content).cities).length, 2, "只看过的城市不进备份");

  const two = await browser.open();
  await two.goto();
  await two.run(feed(content, "combineAll"));
  await two.until(settled);
  assert.match(await two.run("preview"), /上海市.*7 套房源.*成都.*1 套房源 · 1 个关注地点 · 2 处配套 · 排序公式/s);
  const view = "({ city: $('city').selectedOptions[0].text, rank: rank.map((h) => [h.name, h.total, h.custom]), pois: state.pois, imports: state.imports })";
  await two.run("loadCity(cityList[0].id); $('city').value = cityList[0].id; 0");
  await two.until("!loading && data.name === '成都'");
  assert.deepEqual(await two.run(view), await one.run(view));
  assert.equal(await two.run(stored("sh") + ".homes.length"), 7);
  assert.deepEqual([...one.errors, ...two.errors], []);
});

app("合并分享文件时保留双方的房源，实测时间跟随正确的地点", async () => {
  const [one, two] = [await browser.open(), await browser.open()];
  for (const page of [one, two]) await page.goto();
  const reset = "state.homes = []; state.works = []; render(); 0";
  const point = (name, x) => `edit("work", -1, { x: ${x}, y: 0, place: "${name}" }); $("editor").requestSubmit(); 0`;
  // Each side calls the shared office by a different code.
  await one.run(reset);
  await one.run(point("公司", 1000));
  await one.run(addHome("共同看中", 0, 0));
  await one.run(addHome("对方找的", 600, 600));
  await one.run(`edit("house", 1); $("tA").value = 33; $("editor").requestSubmit(); 0`);
  await two.run(reset);
  await two.run(point("学校", -2000));
  await two.run(point("公司", 1000));
  await two.run(addHome("自己找的", 300, 300));
  await two.run(addHome("共同看中", 0, 0));
  await two.run(`state.budget = 500; render(); ${capture}`);
  await one.run(`${capture}; shareCity()`);
  await one.until("!!window.saved_");
  await two.run(feed(await one.run("saved_.content"), "combineAll"));
  await two.until(settled);
  assert.deepEqual(await two.run("state.homes.map((h) => h.name).sort()"), ["共同看中", "对方找的", "自己找的"].sort());
  assert.deepEqual(await two.run("state.works.map((w) => w.code + w.name)"), ["A学校", "B公司"]);
  assert.deepEqual(await two.run("state.homes.find((h) => h.name === '对方找的').minutes"), { B: 33 });
  assert.equal(await two.run("state.budget"), 500);

  const before = await two.run("localStorage.getItem('yiju5-sh')");
  await two.run(feed(await one.run("saved_.content"), "combineAll"));
  await two.until(settled);
  assert.match(await two.run("$('toast').textContent"), /都有了/);
  assert.equal(await two.run("localStorage.getItem('yiju5-sh')"), before, "重复合并不应有变化");

  await two.run(feed(await one.run("saved_.content"), "replaceAll"));
  await two.until(settled);
  assert.deepEqual(await two.run("state.homes.map((h) => h.name)"), ["共同看中", "对方找的"]);
});

app("导入失败时不改动现有数据，文件里的代码不会执行", async () => {
  const page = await browser.open();
  await page.goto();
  await page.run(addHome("自己的房源", 100, 100));
  const attack = '<img src=x onerror="window.hacked=1">';
  const file = (cities) => JSON.stringify({ app: "yiju", version: 1, areas: [], cities });
  const shared = {
    works: [{ name: attack, x: 0, y: 0, code: "A", role: attack, mode: attack, days: attack }],
    homes: [{ name: attack, x: 0, y: 0, price: 1, area: 1, rooms: 1, rent: attack, img: attack }],
    formula: attack,
  };
  const both = file({ sh: shared, bj: shared });
  const before = await page.run("localStorage.getItem('yiju5-sh')");
  // Room for the first city only.
  await page.run(`window.put = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "yiju5-bj") throw Error("full");
      put.call(this, key, value);
    }; 0`);
  await page.run(feed(both, "replaceAll"));
  assert.match(await page.run("$('backupError').textContent"), /没有导入任何内容/);
  await page.run("Storage.prototype.setItem = put; $('modal').close(); 0");
  assert.equal(await page.run("localStorage.getItem('yiju5-sh')"), before);
  assert.equal(await page.run("localStorage.getItem('yiju5-bj')"), null);

  await page.run(feed(file({ sh: shared }), "replaceAll"));
  await page.until(settled);
  await page.run("detail(0)");
  await sleep(200);
  assert.equal(await page.run("window.hacked"), undefined);
  assert.equal(await page.run("rank.length"), 1);
});

app("公式缺少数据时只暂停，补齐后可以继续使用", async () => {
  const page = await browser.open();
  await page.goto();
  await page.run("state.formula = '-月租'; state.sort = 'custom'; state.homes[0].rent = null; render()");
  assert.deepEqual(await page.run("[state.sort, state.formula]"), ["total", "-月租"]);
  await page.run(`edit("house", 0); $("rent").value = 9000; $("editor").requestSubmit(); 0`);
  await page.run("$('sort').value = 'custom'; $('sort').onchange({ target: $('sort') }); 0");
  assert.equal(await page.run("state.sort"), "custom");
});
