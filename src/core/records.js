// Pure operations on the saved record of a city: its points, homes, facilities and preferences.
const Records = (() => {
  const lists = ["works", "homes", "pois", "imports"];
  const text = JSON.stringify;
  const freeCode = (works) =>
    [..."ABCDEFGHIJKL"].find((c) => !works.some((w) => w.code === c));

  // Combines the edits of two tabs. `base` is the version this tab last saw stored.
  function merge(base, mine, theirs) {
    const out = { ...mine, ...theirs };
    for (const key of Object.keys(mine)) {
      if (!lists.includes(key)) {
        if (text(mine[key]) !== text(base[key])) out[key] = mine[key];
        continue;
      }
      const before = new Set((base[key] ?? []).map(text));
      const now = new Set(mine[key].map(text));
      const kept = (theirs[key] ?? []).filter(
        (item) => now.has(text(item)) || !before.has(text(item)),
      );
      const present = new Set(kept.map(text));
      const added = mine[key].filter(
        (item) => !before.has(text(item)) && !present.has(text(item)),
      );
      out[key] = key === "works" ? addPoints(kept, added, base) : [...kept, ...added];
    }
    return out;
  }
  // A code identifies a point in formulas and measured times, so it must stay unique.
  function addPoints(kept, added, base) {
    const out = [...kept];
    for (const point of added) {
      const same = out.findIndex((w) => w.code === point.code);
      if (same < 0) out.push(point);
      else if (base.works?.some((w) => w.code === point.code)) out[same] = point;
      else if (freeCode(out)) out.push({ ...point, code: freeCode(out) });
    }
    return out;
  }
  return { freeCode, merge };
})();
if (typeof module !== "undefined") module.exports = Records;
