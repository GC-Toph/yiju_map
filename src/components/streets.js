// Leaflet requests visible OpenFreeMap vector tiles only when the user enables this layer.
let streetLayer = null,
  onlineSeq = 0,
  streetTiles = new Map(); // "z/x/y" to the named places of that tile: [name, x, y, category]
const deepest = 14; // the closest zoom OpenFreeMap has tiles for, and the only one with every facility
const streetPlaces = () => [...streetTiles.values()].flat();
function switchStreets() {
  if (loading) return;
  state.online = !state.online;
  save();
  setStreets(state.online);
}
function setStreets(enabled) {
  const token = ++onlineSeq;
  if (streetLayer) map.removeLayer(streetLayer);
  streetLayer = null;
  streetTiles.clear();
  $("streets").classList.toggle("enabled", enabled);
  $("streets").setAttribute("aria-pressed", String(enabled));
  if (!loading) paint();
  if (!enabled) return;
  if (!navigator.onLine) {
    toast("当前离线，已使用地名与坐标网格");
    return;
  }
  async function attach() {
    try {
      const resp = await fetch("https://tiles.openfreemap.org/planet", {
        signal: AbortSignal.timeout(12000),
      });
      if (!resp.ok) throw Error();
      const url = (await resp.json()).tiles[0];
      if (!url.startsWith("https://tiles.openfreemap.org/")) throw Error();
      if (token !== onlineSeq) return;
      let warned = false,
        loaded = 0;
      const sources = new Map(); // tiles by key, least recently used first
      function source(z, x, y) {
        const key = z + "/" + x + "/" + y,
          tile = sources.get(key) ?? fetchTile(z, x, y);
        sources.delete(key);
        sources.set(key, tile);
        if (sources.size > 60) sources.delete(sources.keys().next().value);
        tile.catch(() => sources.delete(key));
        return tile;
      }
      async function fetchTile(z, x, y) {
        const r = await fetch(L.Util.template(url, { z, x, y }), {
          signal: AbortSignal.timeout(15000),
        });
        if (!r.ok) throw Error();
        const layers = decodeMapTile(new Uint8Array(await r.arrayBuffer())),
          labels = tileLabels(layers);
        if (token === onlineSeq) rememberTile({ z, x, y }, labels);
        return { shapes: tileShapes(layers, z), labels };
      }
      const Streets = L.GridLayer.extend({
        createTile({ x, y, z }, done) {
          const tile = document.createElement("canvas");
          tile.width = tile.height = 512;
          const depth = Math.max(0, z - deepest);
          source(z - depth, x >> depth, y >> depth)
            .then((content) => {
              if (token === onlineSeq) {
                const mask = 2 ** depth - 1;
                drawTile(tile, content, depth, x & mask, y & mask);
                loaded++;
              }
              done(null, tile);
            })
            .catch((err) => {
              if (token === onlineSeq && !warned) {
                warned = true;
                toast("部分街道图块未加载，可继续使用坐标与手动补录");
              }
              done(err, tile);
            });
          return tile;
        },
      });
      streetLayer = new Streets({
        noWrap: true,
        updateWhenIdle: true,
        keepBuffer: 1,
        attribution:
          '<a href="https://openfreemap.org/">OpenFreeMap</a> · © <a href="https://openmaptiles.org/">OpenMapTiles</a>',
      });
      streetLayer.on("load", () => {
        if (token === onlineSeq && !loaded && warned && streetLayer) {
          const failed = streetLayer;
          streetLayer = null;
          map.removeLayer(failed);
          paint();
          toast("街道图块未加载，已切换为离线底图");
        }
      });
      streetLayer.addTo(map);
      paint();
    } catch {
      if (token === onlineSeq) toast("街道底图连接失败，已保留离线地图");
    }
  }
  attach();
}
// Street-tile subclasses that count as facilities, by index in `groups`. Clinics and nursing
// homes share the hospital class, so the class alone is not enough.
const tileCategories = {
  hospital: 0,
  school: 1,
  kindergarten: 1,
  convenience: 2,
  park: 3,
  supermarket: 4,
  subway: 5,
};
// Named features anchored inside a tile, positioned in its 512 px canvas.
function tileLabels(layers) {
  const labels = [];
  for (const id of ["place", "transportation_name", "poi"])
    for (let i = 0; i < (layers[id]?.length ?? 0); i++) {
      const f = layers[id].feature(i),
        name = f.properties["name:zh"] || f.properties.name,
        path = f.loadGeometry()[0];
      if (!name || name.length > 60 || !path?.length) continue;
      const p = path[Math.floor(path.length / 2)],
        x = (p.x * 512) / f.extent,
        y = (p.y * 512) / f.extent;
      if (x < 0 || x >= 512 || y < 0 || y >= 512) continue;
      const k = id === "poi" ? tileCategories[f.properties.subclass] : null;
      labels.push({ id, name, x, y, k: k ?? -1 });
    }
  return labels;
}
function rememberTile(pt, labels) {
  if (streetTiles.size >= 400)
    streetTiles.delete(streetTiles.keys().next().value);
  streetTiles.set(
    pt.z + "/" + pt.x + "/" + pt.y,
    labels.map(({ name, x, y, k }) => {
      const pos = xy(
        map.unproject(L.point(pt.x * 256 + x / 2, pt.y * 256 + y / 2), pt.z),
      );
      return [name, pos.x, pos.y, k];
    }),
  );
}
// All places in the tiles covering the view, or null unless every one is loaded at the deepest zoom.
// Tiles farther out leave out everything but stations.
function placesInView() {
  const bounds = map.getBounds(),
    at = (corner) => map.project(corner, deepest).divideBy(256).floor(),
    from = at(bounds.getNorthWest()),
    to = at(bounds.getSouthEast()),
    places = [];
  for (let x = from.x; x <= to.x; x++)
    for (let y = from.y; y <= to.y; y++) {
      const tile = streetTiles.get(deepest + "/" + x + "/" + y);
      if (!tile) return null;
      places.push(...tile);
    }
  return places;
}
// Outlines of a tile in drawing order, on a 512 px square. Lines of one style share a path.
function tileShapes(layers, z) {
  const shapes = [];
  for (const id of [
    "landcover",
    "landuse",
    "park",
    "water",
    "waterway",
    "building",
    "transportation",
  ]) {
    if (id === "building" && z < deepest) continue;
    const lines = new Map();
    for (let i = 0; i < (layers[id]?.length ?? 0); i++) {
      const f = layers[id].feature(i),
        kind = f.properties.class,
        k = 512 / f.extent;
      const color = {
        landcover: "#dcead5",
        landuse: ["grass", "forest", "park"].includes(kind)
          ? "#cfe5bc"
          : "#eceae4",
        park: "#cde7c7",
        water: "#a9d9ef",
        waterway: "#add9ef",
        building: "#dfded9",
        transportation: ["motorway", "trunk", "primary"].includes(kind)
          ? "#ffdb94"
          : "#ffffff",
      }[id];
      const width =
        f.type === 3
          ? 0
          : kind === "motorway"
            ? 7
            : ["primary", "secondary", "trunk"].includes(kind)
              ? 5
              : kind === "tertiary"
                ? 3
                : 1.8;
      let shape = lines.get(color + width);
      if (!shape) {
        shape = { color, width, path: new Path2D() };
        shapes.push(shape);
        if (width) lines.set(color + width, shape);
      }
      for (const part of f.loadGeometry())
        part.forEach((p, j) => {
          if (j === 0) shape.path.moveTo(p.x * k, p.y * k);
          else shape.path.lineTo(p.x * k, p.y * k);
        });
    }
  }
  return shapes;
}
// Draws the part of a source tile at column x, row y after `depth` halvings.
function drawTile(tile, { shapes, labels }, depth, column, row) {
  const ctx = tile.getContext("2d"),
    scale = 2 ** depth;
  ctx.fillStyle = "#f4f2eb";
  ctx.fillRect(0, 0, 512, 512);
  ctx.save();
  ctx.translate(-column * 512, -row * 512);
  ctx.scale(scale, scale);
  ctx.lineCap = ctx.lineJoin = "round";
  for (const { color, width, path } of shapes)
    if (width) {
      ctx.strokeStyle = color;
      // Streets widen by half with each zoom step, less than the map itself.
      ctx.lineWidth = (width * 1.5 ** depth) / scale;
      ctx.stroke(path);
    } else {
      ctx.fillStyle = color;
      ctx.fill(path, "evenodd");
    }
  ctx.restore();
  const placed = [];
  for (const label of labels) {
    const { id, name } = label,
      x = label.x * scale - column * 512,
      y = label.y * scale - row * 512,
      sz = id === "place" ? 27 : 22,
      width = (sz * name.length) / 2;
    if (
      x < width ||
      x > 512 - width ||
      y < 20 ||
      y > 494 ||
      placed.some(
        (q) =>
          Math.abs(q.x - x) < width + q.width + 18 && Math.abs(q.y - y) < 50,
      )
    )
      continue;
    placed.push({ x, y, width });
    ctx.textAlign = "center";
    ctx.lineJoin = "round";
    ctx.font = sz + "px sans-serif";
    ctx.fillStyle = id === "poi" ? "#446875" : "#485563";
    ctx.strokeStyle = "#fffe";
    ctx.lineWidth = 5;
    ctx.strokeText(name, x, y);
    ctx.fillText(name, x, y);
  }
}
