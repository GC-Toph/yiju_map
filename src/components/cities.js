let gazetteer = [],
  gazetteerKeys, // [normalised name, lower-case aliases] of each gazetteer row
  cityList = [],
  towns = [],
  cityIndex = [];
const defaultCities = ["sh", "bj", "gz", "sz", "hz"];
// Adds areas this tab does not list yet and returns what is stored.
function readAreas() {
  const stored = parse(read("yiju-areas")) ?? [];
  for (const item of stored)
    if (!cityList.some((a) => a.id === item.id)) {
      cityList.push(item);
      addCityOption(item);
    }
  return stored;
}
// Areas are only ever added, so uniting the lists of several tabs loses nothing.
function saveAreas() {
  return (
    readAreas().length === cityList.length ||
    write("yiju-areas", JSON.stringify(cityList))
  );
}
function addCityOption(item) {
  $("city").insertBefore(new Option(item.name, item.id), $("newOption"));
}
function validCoords(lon, lat) {
  return (
    Number.isFinite(lon) &&
    Number.isFinite(lat) &&
    Math.abs(lon) <= 180 &&
    Math.abs(lat) <= 85.05112878
  );
}
function coords(text) {
  const m = text
    .trim()
    .match(/^([+-]?\d{1,3}(?:\.\d+)?)\s*[,，\s]\s*([+-]?\d{1,2}(?:\.\d+)?)$/);
  if (m && validCoords(+m[1], +m[2])) return { lon: +m[1], lat: +m[2] };
}
function cityMatches(text) {
  let term = compact(text).replace(/市$/, "");
  if (!term) return [];
  gazetteerKeys ??= gazetteer.map(([name, , , , , alias]) => [
    compact(name).replace(/市$/, ""),
    alias.toLowerCase(),
  ]);
  const exact = [],
    rest = [];
  for (let i = 0; i < gazetteer.length; i++) {
    const [n, alias] = gazetteerKeys[i],
      aliased = alias.includes(term);
    if (!aliased && !n.includes(term)) continue;
    const [name, lon, lat, cc] = gazetteer[i],
      hit = n === term || (aliased && alias.split(" ").includes(term));
    let list = hit ? exact : rest;
    if (
      list.length < 10 &&
      !list.some(
        (t) =>
          t.place === name &&
          Math.abs(t.lat - lat) < 1 &&
          Math.abs(t.lon - lon) < 1,
      )
    )
      list.push({ place: name, lon, lat, cc, area: true });
    if (exact.length === 10) break;
  }
  return [...exact, ...rest].slice(0, 10);
}
function askCity(initial = "", position = null) {
  if (loading) return;
  const center = position || coords(initial) || map.getCenter();
  let name = position?.place || (coords(initial) ? "" : initial);
  show(
    "添加城市或区域",
    `<form id="newArea">
 <label>城市或自定义区域名称<input autocomplete="off" required maxlength="48" id="areaName" placeholder="例如 成都、昆山或自定义片区" value="${esc(name)}"></label>
 <div id="areaMatches"></div>
 <p>选中地名会填入中心坐标。未收录的区域可手填 WGS84 坐标，或使用当前地图中心。</p>
 <div class="grid">${field("centerLon", "经度", center.lon ?? "", -180, 180, "any", true)}${field("centerLat", "纬度", center.lon != null ? center.lat : "", -85.05112878, 85.05112878, "any", true)}</div>
 <button type="button" class="link" id="useMapCenter">使用当前地图中心</button>
 <label><input type="checkbox" id="areaOnline" checked> 使用在线街道底图</label>
 <p>开启后会向 OpenFreeMap 请求当前视野的图块。离线仍可使用地名、坐标和自录数据。</p>
 <p class="danger" id="areaError"></p>
 <div class="actions"><button type="button" onclick="$('modal').close()">取消</button><div class="fill"></div><button class="primary">进入区域</button></div></form>`,
  );
  const input = $("areaName");
  for (let el of [$("centerLon"), $("centerLat")])
    el.placeholder = "选地名或手填";
  function fill(lon, lat) {
    $("centerLon").value = lon;
    $("centerLat").value = lat;
    $("areaMatches").innerHTML = "";
    $("areaError").textContent = "";
  }
  function suggest() {
    $("areaMatches").innerHTML = "";
    const matches = cityMatches(input.value);
    if (!matches.length && input.value.trim())
      $("areaMatches").textContent = "未找到匹配地名，可以自行填写中心坐标。";
    for (const p of matches) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = p.place + " · " + p.cc + "  " + p.lon + ", " + p.lat;
      b.onclick = () => {
        input.value = p.place;
        fill(p.lon, p.lat);
      };
      $("areaMatches").appendChild(b);
    }
  }
  input.oninput = suggest;
  if (name && !position) suggest();
  $("useMapCenter").onclick = () => {
    const c = map.getCenter();
    fill(c.lng.toFixed(6), c.lat.toFixed(6));
  };
  $("newArea").onsubmit = (e) => {
    e.preventDefault();
    let name = input.value.trim(),
      lon = $("centerLon").valueAsNumber,
      lat = $("centerLat").valueAsNumber;
    if (!name || !validCoords(lon, lat))
      return ($("areaError").textContent =
        "请填写区域名并选择地名或输入完整坐标。");
    const existing = cityList.find(
      (a) => a.name === name && a.lon === lon && a.lat === lat,
    );
    const builtin = defaultCities.find(
      (id) =>
        [...$("city").options]
          .find((o) => o.value === id)
          .text.replace(/市$/, "") === name.replace(/市$/, "") &&
        Math.abs(lon - cityIndex.find((a) => a.id === id).lon) < 0.15 &&
        Math.abs(lat - cityIndex.find((a) => a.id === id).lat) < 0.15,
    );
    let item = existing || {
      name,
      lon,
      lat,
      id: "u" + Date.now(),
      online: $("areaOnline").checked,
    };
    if (!existing && !builtin) {
      cityList.push(item);
      addCityOption(item);
    }
    $("modal").close();
    $("city").value = builtin || item.id;
    loadCity($("city").value);
  };
  input.focus();
}
function blankData(item) {
  return {
    ...item,
    geo: Array.from({ length: 9 }, () => []),
    labels: [],
    search: [],
    poi: groups.map(() => []),
  };
}
function setupTowns() {
  towns = [];
  for (const [name, lon, lat] of gazetteer) {
    if (Math.abs(data.lat - lat) > 2 || Math.abs(data.lon - lon) > 3) continue;
    const { x, y } = xy({ lat, lng: lon });
    towns.push([name, x, y, -1]);
  }
  if (data.id) towns.unshift([data.name, 0, 0, -1]);
}
