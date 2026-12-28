const map = L.map("map", {
  zoomControl: false,
  zoomSnap: 0.1,
  zoomDelta: 0.5,
  minZoom: 3,
  maxZoom: 18,
  attributionControl: false,
  zoomAnimation: false,
  markerZoomAnimation: false,
  doubleClickZoom: false,
});
L.control
  .attribution({ prefix: false })
  .addTo(map)
  .addAttribution(
    '<span id="demo">示例房源 · </span>通勤估算 | <a href="https://leafletjs.com/" target="_blank">Leaflet</a> · © <a href="https://openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> 贡献者',
  );
const pointMarks = L.layerGroup().addTo(map),
  homeMarks = L.layerGroup().addTo(map),
  facilityMarks = L.layerGroup().addTo(map),
  importedMarks = L.layerGroup(), // on the map only when zoomed in, see showImported()
  detailZoom = 14.4, // facility names and imported facilities appear from here
  canvas = L.DomUtil.create(
    "canvas",
    "leaflet-layer",
    map.getPane("overlayPane"),
  );
canvas.style.pointerEvents = "none";
function fit() {
  if (!data || loading) return;
  let arr = [...state.works, ...state.homes];
  if (!arr.length) arr = state.pois.length ? state.pois : [center];
  if (
    data.id ||
    arr.some((p) => Math.abs(p.x) > 22500 || Math.abs(p.y) > 22500)
  ) {
    map.fitBounds(L.latLngBounds(arr.map(ll)), {
      padding: [60, 70],
      maxZoom: 13,
      animate: false,
    });
    return;
  }
  let size = map.getSize(),
    xs = arr.map((p) => p.x),
    ys = arr.map((p) => p.y),
    x = (Math.min(...xs) + Math.max(...xs)) / 2,
    y = (Math.min(...ys) + Math.max(...ys)) / 2;
  let span = Math.max(
    12800,
    (Math.max(...xs) - Math.min(...xs)) * 1.55,
    (((Math.max(...ys) - Math.min(...ys)) * size.x) / size.y) * 1.65,
    (9900 * size.x) / size.y,
  );
  let z = Math.log2(
    (40075017 * Math.cos((data.lat * Math.PI) / 180) * size.x) / (span * 256),
  );
  map.setView(ll({ x, y }), z, { animate: false });
}
let frame = 0;
// One action can ask for several repaints, such as refitting the view and re-ranking. Draw once per frame.
function paint() {
  frame ||= requestAnimationFrame(() => {
    frame = 0;
    drawMap();
  });
}
function drawMap() {
  if (loading || !data) return;
  let z = map.getZoom(),
    size = map.getSize(),
    w = size.x + 200,
    h = size.y + 200,
    dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.style.width = w + "px";
  canvas.style.height = h + "px";
  L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([-100, -100]));
  let c = canvas.getContext("2d");
  c.scale(dpr, dpr);
  const showLocal = !streetLayer;
  if (showLocal) {
    c.fillStyle = "#f1f3ef";
    c.fillRect(0, 0, w, h);
    c.strokeStyle = "#d9dfdb";
    c.lineWidth = 1;
    const spacing = 360 / 2 ** (Math.floor(z) + 1);
    let { lng, lat } = map.getCenter();
    c.fillStyle = "#7c898a";
    c.font = "12px sans-serif";
    for (let i = -15; i <= 15; i++) {
      let lon = (Math.floor(lng / spacing) + i) * spacing,
        latitude = (Math.floor(lat / spacing) + i) * spacing;
      let pt = map.latLngToContainerPoint([latitude, lon]);
      let xx = pt.x + 100,
        yy = pt.y + 100;
      c.beginPath();
      c.moveTo(xx, 0);
      c.lineTo(xx, h);
      c.moveTo(0, yy);
      c.lineTo(w, yy);
      c.stroke();
      if (
        data.id ||
        Math.abs(lat - data.lat) > 0.2 ||
        Math.abs(lng - data.lon) > 0.25
      ) {
        c.fillText(lon.toFixed(4) + "°", xx + 4, h - 123);
        c.fillText(latitude.toFixed(4) + "°", 105, yy - 3);
      }
    }
  }
  const a = map.latLngToContainerPoint(ll(center)),
    k = (256 * 2 ** z) / (40075017 * Math.cos((data.lat * Math.PI) / 180)),
    ox = a.x + 100,
    oy = a.y + 100,
    X = (x) => ox + x * k,
    Y = (y) => oy - y * k;
  const left = -ox / k,
    right = (w - ox) / k,
    top = oy / k,
    bt = (oy - h) / k;
  c.lineJoin = c.lineCap = "round";
  const drawn = []; // each layer's path in this view, shared by its passes below
  function draw(g, color, l = 0) {
    if (!drawn[g]) {
      let pp = new Path2D();
      for (let arr of data.geo[g]) {
        let [x, y, r, t] = arr.rect;
        if (r < left || x > right || y > top || t < bt) continue;
        // Areas need no closePath(): fill() closes them, while each call here re-measures the whole path.
        pp.moveTo(X(arr[0]), Y(arr[1]));
        for (let i = 2; i < arr.length; i += 2)
          pp.lineTo(X(arr[i]), Y(arr[i + 1]));
      }
      drawn[g] = pp;
    }
    if (l) {
      c.strokeStyle = color;
      c.lineWidth = l;
      c.stroke(drawn[g]);
    } else {
      c.fillStyle = color;
      c.fill(drawn[g]);
    }
  }
  if (showLocal && !data.id && z > 8) {
    c.fillStyle = "#f1efe9";
    c.fillRect(X(-24700), Y(24700), 49400 * k, 49400 * k);
    draw(0, "#cce7c7");
    draw(1, "#a6d7ed");
    draw(2, "#a6d7ed", Math.max(1.5, k * 25));
    let sf = Math.min(2, Math.max(0.68, Math.sqrt(k * 15)));
    if (z > 12.5) draw(3, "#fff", 1.15 * sf);
    draw(4, "#fff", 1.7 * sf);
    draw(5, "#fff", 2.25 * sf);
    for (let i = 6; i < 9; i++)
      draw(i, i === 8 ? "#d8c9ad" : "#d9d8d0", (i - 1.8) * sf);
    for (let i = 6; i < 9; i++)
      draw(i, i === 8 ? "#fff2c9" : "#fff", (i - 3) * sf);
  }
  let faded = false;
  if (hot && z >= 8 && (state.works.length || state.pois.length || !data.id)) {
    const step = Math.max(135, Math.round(18 / k / 50) * 50),
      x0 = Math.floor(left / step) * step,
      y0 = Math.ceil(top / step) * step;
    const grid = document.createElement("canvas");
    let nx = (grid.width = Math.ceil((right - x0) / step) + 1),
      ny = (grid.height = Math.ceil((y0 - bt) / step) + 1),
      ctx = grid.getContext("2d"),
      img = ctx.createImageData(nx, ny),
      buf = img.data;
    let stops = [
      [69, 155, 250, 0],
      [65, 164, 252, 100],
      [16, 212, 204, 127],
      [70, 220, 136, 132],
      [208, 237, 65, 143],
      [255, 212, 33, 158],
      [255, 130, 28, 170],
      [251, 55, 41, 184],
      [235, 39, 42, 194],
    ];
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        let x = x0 + i * step,
          y = y0 - j * step;
        if (!inside({ x, y })) continue;
        const pos = xy(map.containerPointToLatLng([X(x) - 100, Y(y) - 100]));
        const { areaScore: s, life } = evaluate(pos);
        if (s == null) continue;
        // Without facility data nearby the colour rests on the chosen places alone, so it is drawn fainter.
        const unknown = life == null && (state.pois.length || !data.id);
        if (unknown) faded = true;
        let v = Math.max(0, Math.min(7.99, (s - 54) / 4.35)),
          r = Math.floor(v);
        for (let t = 0; t < 4; t++)
          buf[(j * nx + i) * 4 + t] =
            (stops[r][t] * (1 - v + r) + stops[r + 1][t] * (v - r)) *
            (unknown && t === 3 ? 0.4 : 1);
      }
    ctx.putImageData(img, 0, 0);
    let cell = step * k;
    c.save();
    c.filter = "blur(" + Math.max(8, Math.min(32, cell * 0.73)) * dpr + "px)";
    c.drawImage(grid, X(x0) - cell / 2, Y(y0) - cell / 2, nx * cell, ny * cell);
    c.restore();
  }
  $("faded").hidden = !faded;
  if (!showLocal) return;
  c.save();
  c.globalAlpha = 0.88;
  draw(1, "#a4d6f0");
  c.restore();
  let labels = [],
    seen = new Set();
  function label(name, x, y, sz, col, angle = 0, weight = 500, sep = 10) {
    if (
      !name ||
      x < 0 ||
      x > w ||
      y < 0 ||
      y > h ||
      name.length > 13 ||
      seen.has(name)
    )
      return;
    let width = (name.length * sz) / 2;
    if (
      labels.some(
        ([a, b, u]) =>
          Math.abs(a - x) < width + u + sep && Math.abs(b - y) < sz + sep,
      )
    )
      return;
    labels.push([x, y, width]);
    seen.add(name);
    c.save();
    c.translate(x, y);
    c.rotate((angle * Math.PI) / 180);
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = weight + " " + sz + 'px "Microsoft YaHei",sans-serif';
    c.strokeStyle = "rgba(255,255,255,.84)";
    c.lineWidth = 3;
    c.strokeText(name, 0, 0);
    c.fillStyle = col;
    c.fillText(name, 0, 0);
    c.restore();
  }
  const special = {
    sh: [
      ["静安区", -2840, 1890],
      ["黄浦区", 490, -460],
      ["徐汇区", -4150, -4880],
      ["浦东新区", 5620, -1940],
      ["虹口区", 1930, 4350],
      ["长宁区", -6660, -1320],
      ["普陀区", -5780, 3510],
      ["杨浦区", 6300, 4300],
      ["黄 浦 江", 1820, 1880],
    ],
    bj: [
      ["东城区", 1740, 1400],
      ["西城区", -3520, 1670],
      ["朝阳区", 6180, 2480],
    ],
    hz: [
      ["西 湖", -3340, -2430],
      ["上城区", 3260, -1980],
      ["拱墅区", -1150, 3590],
    ],
    sz: [
      ["福田区", 2340, -2220],
      ["南山区", -9800, -2520],
    ],
    gz: [
      ["越秀区", -2170, 1380],
      ["海珠区", -1210, -4300],
      ["天河区", 5000, 2370],
    ],
  };
  if (
    data.id ||
    z <= 10 ||
    Math.abs(map.getCenter().lat - data.lat) > 0.18 ||
    Math.abs(map.getCenter().lng - data.lon) > 0.2
  ) {
    const bounds = map.getBounds();
    if (data.id) label(data.name, ox, oy, 17, "#33484d", 0, 650);
    for (const [name, lon, lat, cc, level] of gazetteer) {
      if (
        level > Math.max(0, z - 6) ||
        lat < bounds.getSouth() ||
        lat > bounds.getNorth() ||
        lon < bounds.getWest() ||
        lon > bounds.getEast()
      )
        continue;
      const pt = map.latLngToContainerPoint([lat, lon]);
      label(
        name,
        pt.x + 100,
        pt.y + 100,
        level < 3 ? 15 : 13,
        "#4a6364",
        0,
        550,
        32,
      );
    }
  }
  if (z < 10 || data.id) return;
  for (let [s, x, y] of special[city] || [])
    label(
      s,
      X(x),
      Y(y),
      s.includes(" ") ? 14 : 17,
      s.includes(" ") ? "#4e98b5" : "#47525c",
      s.includes("江") ? -37 : 0,
      650,
      25,
    );
  for (let [s, x, y, t, b] of data.labels) {
    if (x < left || x > right || y < bt || y > top) continue;
    if (
      (t === 3 && z < 14) ||
      (t === 0 && z > 14.9) ||
      (t === 2 && z < 12) ||
      (t === 4 && z < 12.3)
    )
      continue;
    if (t === 0) s = s.replace(/街道$/, "");
    label(
      s,
      X(x),
      Y(y),
      t === 0 ? 14 : t === 4 ? 12 : 13,
      ["#54626a", "#408354", "#515f6b", "#666e73", "#7d858b"][t],
      t === 4 ? ((b + 270) % 180) - 90 : 0,
      t === 0 ? 600 : 500,
      (z < 12.7 ? 42 : z < 13.8 ? 29 : 18) + (t === 0 ? 11 : 0),
    );
  }
  if (z >= detailZoom)
    for (let [i, list] of data.poi.entries())
      for (let [x, y, n] of list) {
        if (x < left || x > right || y < bt || y > top) continue;
        label(
          n || groups[i],
          X(x),
          Y(y),
          12,
          ["#ac5465", "#675b8b", "#347e92", "#408354", "#966c32", "#2a7291"][i],
          0,
          500,
          8,
        );
      }
}
map.on("moveend", paint);
// Hundreds of imported facilities would hide a zoomed-out map.
function showImported() {
  if (map.getZoom() >= detailZoom) importedMarks.addTo(map);
  else importedMarks.remove();
}
map.on("zoomend", showImported);
new ResizeObserver(() => {
  map.invalidateSize({ pan: false });
  paint();
}).observe($("map"));
function setHeat(b) {
  hot = b;
  $("heat").classList.toggle("active", b);
  $("plain").classList.toggle("active", !b);
  $("legend").hidden = !b;
  paint();
}
