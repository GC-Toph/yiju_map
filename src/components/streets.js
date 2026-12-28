// Leaflet requests visible OpenFreeMap vector tiles only when the user enables this layer.
let streetLayer = null,
  onlineSeq = 0,
  streetTiles = new Map(); // "z/x/y" to the named places of that tile: [name, x, y, category]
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
      const Streets = L.GridLayer.extend({
        createTile(pt, done) {
          const tile = document.createElement("canvas");
          tile.width = tile.height = 512;
          const path = L.Util.template(url, pt);
          fetch(path, { signal: AbortSignal.timeout(15000) })
            .then(async (r) => {
              if (!r.ok) throw Error();
              let layers = decodeMapTile(new Uint8Array(await r.arrayBuffer()));
              if (token === onlineSeq) {
                const labels = tileLabels(layers);
                rememberTile(pt, labels);
                drawTile(tile, layers, labels, pt);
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
        maxNativeZoom: 14,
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
// All places in the tiles covering the view, or null unless every one is loaded at zoom 14.
// Tiles of lower zooms leave out everything but stations.
function placesInView() {
  const bounds = map.getBounds(),
    at = (corner) => map.project(corner, 14).divideBy(256).floor(),
    from = at(bounds.getNorthWest()),
    to = at(bounds.getSouthEast()),
    places = [];
  for (let x = from.x; x <= to.x; x++)
    for (let y = from.y; y <= to.y; y++) {
      const tile = streetTiles.get("14/" + x + "/" + y);
      if (!tile) return null;
      places.push(...tile);
    }
  return places;
}
function drawTile(tile, layers, labels, pt) {
  const ctx = tile.getContext("2d");
  ctx.fillStyle = "#f4f2eb";
  ctx.fillRect(0, 0, 512, 512);
  ctx.lineCap = ctx.lineJoin = "round";
  function forLayer(id, cb) {
    const layer = layers[id];
    if (!layer) return;
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      cb(f.properties, f, 512 / f.extent);
    }
  }
  for (let id of [
    "landcover",
    "landuse",
    "park",
    "water",
    "waterway",
    "building",
    "transportation",
  ]) {
    if (id === "building" && pt.z < 14) continue;
    forLayer(id, (props, f, k) => {
      let kind = props.class;
      let color = {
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
      ctx.beginPath();
      for (let part of f.loadGeometry())
        part.forEach((p, i) => {
          if (i === 0) ctx.moveTo(p.x * k, p.y * k);
          else ctx.lineTo(p.x * k, p.y * k);
        });
      if (f.type === 3) {
        ctx.fillStyle = color;
        ctx.fill("evenodd");
      } else {
        ctx.strokeStyle = color;
        ctx.lineWidth =
          kind === "motorway"
            ? 7
            : ["primary", "secondary", "trunk"].includes(kind)
              ? 5
              : kind === "tertiary"
                ? 3
                : 1.8;
        ctx.stroke();
      }
    });
  }
  let placed = [];
  for (const { id, name, x, y } of labels) {
    const sz = id === "place" ? 27 : 22,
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
    ctx.font = sz + "px sans-serif";
    ctx.fillStyle = id === "poi" ? "#446875" : "#485563";
    ctx.strokeStyle = "#fffe";
    ctx.lineWidth = 5;
    ctx.strokeText(name, x, y);
    ctx.fillText(name, x, y);
  }
}
