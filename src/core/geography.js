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
const cellSize = 1500;
const cellKey = (a, b) => a * 65536 + b;
function inside(p) {
  const geo = ll(p);
  return validCoords(geo.lng, geo.lat);
}
function indexPlaces() {
  cache.clear();
  // Built once per city change or facility edit.
  function index(rows) {
    const cells = new Map();
    for (const q of rows) {
      const key = cellKey(
        Math.floor(q[0] / cellSize),
        Math.floor(q[1] / cellSize),
      );
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(q);
    }
    return { cells, rows };
  }
  const rows = (i, imported) =>
    state.pois
      .filter((p) => p.k === i && !p.batch === !imported)
      .map((p) => [p.x, p.y, p.name, 0, p.quality]);
  indices = groups.map((_, i) => ({
    manual: index(rows(i, false)),
    survey: index([...data.poi[i], ...rows(i, true)]),
  }));
}
// Facilities are fully recorded here: inside the bundled pack, or a view imported from the street layer.
function surveyed(x, y) {
  return (
    (!data.id && Math.max(Math.abs(x), Math.abs(y)) <= 22300) ||
    state.imports.some(
      ({ box: [l, b, r, t] }) => x >= l && x <= r && y >= b && y <= t,
    )
  );
}
function nearest(x, y, i, complete = surveyed(x, y)) {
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
  // Bulk data ends at the edge of its survey. Past it, the nearest entry would only look like a long way to go.
  if (complete) lists.push(indices[i].survey);
  const gx = Math.floor(x / cellSize),
    gy = Math.floor(y / cellSize);
  for (const { cells, rows } of lists)
    // Search outward ring by ring. Past ring r, everything left is at least r cells away.
    for (let r = 0; dist > (Math.max(0, r - 1) * cellSize) ** 2; r++) {
      if ((2 * r + 1) ** 2 > rows.length) {
        for (const q of rows) probe(q);
        break;
      }
      for (let a = gx - r; a <= gx + r; a++) {
        const step = Math.abs(a - gx) === r ? 1 : 2 * r;
        for (let b = gy - r; b <= gy + r; b += step) {
          const cell = cells.get(cellKey(a, b));
          if (cell) for (const q of cell) probe(q);
        }
      }
    }
  return { dist: Math.sqrt(dist), p };
}
function local(x, y) {
  const key = x + "," + y;
  if (cache.has(key)) return cache.get(key);
  const complete = surveyed(x, y);
  const a = groups.map((_, i) => {
    const { dist, p } = nearest(x, y, i, complete);
    if (!p || (!complete && dist > Scoring.reach(i)))
      return { p: null, dist: null, score: null };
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
