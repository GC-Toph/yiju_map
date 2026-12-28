function ll(p) {
  return L.latLng(data.lat + p.y / 111320, data.lon + p.x / scale);
}
function xy(p) {
  return {
    x: Math.round((p.lng - data.lon) * scale),
    y: Math.round((p.lat - data.lat) * 111320),
  };
}
const center = { x: 0, y: 0 };
function inside(p) {
  const geo = ll(p);
  return validCoords(geo.lng, geo.lat);
}
function indexPlaces() {
  cache.clear();
  // Build once on city change or point edits. String keys work outside the old city bounds.
  function index(rows) {
    const cells = new Map();
    for (const q of rows) {
      const key = Math.floor(q[0] / 1500) + "," + Math.floor(q[1] / 1500);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(q);
    }
    return { cells, rows };
  }
  indices = groups.map((_, i) => ({
    base: index(data.poi[i]),
    manual: index(
      state.pois
        .filter((p) => p.k === i)
        .map((p) => [p.x, p.y, p.name, 0, p.quality]),
    ),
  }));
}
function nearest(x, y, i) {
  let dist = Infinity,
    p = null;
  function probe(q) {
    const d = (q[0] - x) ** 2 + (q[1] - y) ** 2;
    if (d < dist) {
      dist = d;
      p = q;
    }
  }
  const lists = [indices[i].manual];
  // This condition only controls coverage of the legacy pack, not point selection.
  if (!data.id && Math.max(Math.abs(x), Math.abs(y)) <= 22300)
    lists.push(indices[i].base);
  const gx = Math.floor(x / 1500),
    gy = Math.floor(y / 1500);
  for (const { cells, rows } of lists) {
    if (rows.length < 40) {
      for (const q of rows) probe(q);
      continue;
    }
    for (let a = gx - 1; a <= gx + 1; a++)
      for (let b = gy - 1; b <= gy + 1; b++) {
        const cell = cells.get(a + "," + b);
        if (cell) for (const q of cell) probe(q);
      }
    if (dist > 1500 ** 2) for (const q of rows) probe(q);
  }
  return { dist: Math.sqrt(dist), p };
}
function local(x, y) {
  const key = x + "," + y;
  if (cache.has(key)) return cache.get(key);
  const a = groups.map((_, i) => {
    const { dist, p } = nearest(x, y, i);
    if (!p) return { p: null, dist: null, score: null };
    const extra = p[3],
      bonus =
        i === 3 ? Math.min(8, extra / 15000) : i === 1 ? 0 : extra ? 6 : 0;
    let score = Math.min(100, Scoring.distanceScore(dist, i) + bonus);
    if (p[4] != null) score = score * 0.7 + p[4] * 0.3;
    return { p, dist, score };
  });
  if (cache.size > 45000) cache.clear();
  cache.set(key, a);
  return a;
}
function evaluate(h) {
  return Scoring.score(h, state, local);
}
function displayNumber(n, precision = 0) {
  return Number.isFinite(n) ? n.toFixed(precision) : "待补充";
}
