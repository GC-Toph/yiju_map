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

  const near = (a, b, metres) => Math.hypot(a.x - b.x, a.y - b.y) < metres;
  const same = (a, b) => a.name === b.name && near(a, b, 50);
  // Holds nothing but the bundled samples and default preferences.
  function untouched(record, settings) {
    return (
      record.homes.every((h) => h.img) &&
      record.works.every((w) => w.demo) &&
      !record.pois.length &&
      !record.imports.length &&
      !record.formula &&
      text(record.weights) === text(settings.weights) &&
      record.budget === settings.budget &&
      record.limit === settings.limit
    );
  }
  // Adds a file's points, homes and facilities to `mine`, except its samples. Nothing of ours is
  // removed, and our preferences stay.
  function combine(mine, file) {
    const points = file.works.filter((w) => !w.demo),
      homes = file.homes.filter((h) => !h.img),
      added = { homes: 0, updated: 0, points: 0, facilities: 0, skipped: 0 };
    const out = {
      ...mine,
      works: [...mine.works],
      homes: [...mine.homes],
      pois: [...mine.pois],
      imports: [
        ...mine.imports,
        ...file.imports.filter((b) => !mine.imports.some((a) => a.id === b.id)),
      ],
    };
    const codes = {}; // the file's point codes, translated to ours
    for (const point of points) {
      const known = out.works.find((w) => same(w, point));
      if (known) {
        // Measured times only carry over between points reached the same way.
        if (known.mode === point.mode) codes[point.code] = known.code;
        continue;
      }
      const code = freeCode(out.works);
      if (!code) {
        added.skipped++;
        continue;
      }
      codes[point.code] = code;
      out.works.push({ ...point, code });
      added.points++;
    }
    for (const home of homes) {
      const minutes = Object.fromEntries(
        Object.entries(home.minutes ?? {})
          .filter(([code, value]) => codes[code] && value != null)
          .map(([code, value]) => [codes[code], value]),
      );
      const i = out.homes.findIndex((h) => same(h, home)),
        old = out.homes[i];
      if (!old) {
        out.homes.push({ ...home, minutes });
        added.homes++;
      } else if ((home.updated ?? 0) > (old.updated ?? 0)) {
        out.homes[i] = { ...home, minutes: { ...old.minutes, ...minutes } };
        added.updated++;
      }
    }
    for (const p of file.pois)
      if (!mine.pois.some((q) => q.k === p.k && near(q, p, 100))) {
        out.pois.push(p);
        added.facilities++;
      }
    return { record: out, added };
  }

  const version = 1;
  function pack(cities, areas) {
    return { app: "yiju", version, savedAt: new Date().toISOString(), areas, cities };
  }
  // Reads a backup or shared file. It may come from anyone, so only known fields of the right type get through.
  function unpack(source, { modes, roles, builtin, settings }) {
    let file;
    try {
      file = JSON.parse(source.replace(/^\uFEFF/, ""));
    } catch {
      throw Error("文件不是有效的 JSON");
    }
    if (Array.isArray(file))
      throw Error("这是配套清单，请在「补充配套」里导入");
    if (file?.app !== "yiju" || !file.cities)
      throw Error("这不是宜居地图的备份文件");
    if (file.version > version)
      throw Error("文件来自更新的版本，请先更新宜居地图");

    const number = (v, fallback) => (Number.isFinite(v) ? v : fallback);
    const pick = (v, options) => (options.includes(v) ? v : options[0]);
    const need = (ok) => {
      if (!ok) throw Error();
    };
    const place = ({ name, x, y }) => {
      need(typeof name === "string" && name.trim() && name.length <= 200);
      need(Math.abs(x) <= 5e7 && Math.abs(y) <= 5e7);
      need(Number.isFinite(x) && Number.isFinite(y));
      return { name, x, y };
    };
    const five = (v) => Array.from({ length: 5 }, (_, i) => number(v[i], null));
    const point = (p) => {
      need(/^[A-L]$/.test(p.code));
      return {
        ...place(p),
        code: p.code,
        mode: pick(p.mode, modes),
        role: pick(p.role, roles),
        direction: pick(p.direction, ["near", "far"]),
        days: number(p.days, 5),
        importance: number(p.importance, 1),
        quality: number(p.quality, 100),
        target: number(p.target, null),
        ...(p.demo && { demo: 1 }),
      };
    };
    const home = (h) => {
      need([h.price, h.area, h.rooms].every(Number.isFinite));
      return {
        ...place(h),
        price: h.price,
        area: h.area,
        rooms: h.rooms,
        rent: number(h.rent, null),
        ...(h.minutes && {
          minutes: Object.fromEntries(
            [..."ABCDEFGHIJKL"]
              .filter((code) => Number.isFinite(h.minutes[code]))
              .map((code) => [code, h.minutes[code]]),
          ),
        }),
        ...(h.distances && { distances: five(h.distances) }),
        ...(h.quality && { quality: five(h.quality) }),
        ...([1, 2, 3, 4, 5, 6].includes(h.img) && { img: h.img }),
        ...(Number.isFinite(h.updated) && { updated: h.updated }),
      };
    };
    const facility = (p) => {
      need([0, 1, 2, 3, 4, 5].includes(p.k));
      return {
        ...place(p),
        k: p.k,
        quality: number(p.quality, null),
        ...(Number.isFinite(p.batch) && { batch: p.batch }),
      };
    };
    const view = ({ id, box }) => {
      need(Number.isFinite(id) && box.length === 4 && box.every(Number.isFinite));
      return { id, box: [...box] };
    };
    const area = ({ id, name, lon, lat, online }) => {
      need(/^u\d+$/.test(id) && typeof name === "string" && name.trim());
      need(Number.isFinite(lon) && Number.isFinite(lat) && name.length <= 200);
      need(Math.abs(lon) <= 180 && Math.abs(lat) <= 85.05112878);
      return { id, name, lon, lat, online: !!online };
    };
    const list = (items, read, what) =>
      (Array.isArray(items) ? items : []).map((item, i) => {
        try {
          return read(item);
        } catch {
          throw Error(`文件内容有误：第 ${i + 1} 个${what}无法识别`);
        }
      });
    const record = (r) => {
      if (!Array.isArray(r.works) || !Array.isArray(r.homes))
        throw Error("文件内容有误：缺少关注地点或房源");
      const works = list(r.works, point, "关注地点");
      if (new Set(works.map((w) => w.code)).size < works.length)
        throw Error("文件内容有误：关注地点的代号重复");
      return {
        works,
        homes: list(r.homes, home, "房源"),
        pois: list(r.pois, facility, "设施"),
        imports: list(r.imports, view, "导入范围"),
        weights:
          Array.isArray(r.weights) &&
          r.weights.length === 8 &&
          r.weights.every((w) => Number.isFinite(w) && w >= 0 && w <= 100)
            ? [...r.weights]
            : [...settings.weights],
        budget: r.budget > 0 ? number(r.budget, settings.budget) : settings.budget,
        limit: r.limit > 0 ? number(r.limit, settings.limit) : settings.limit,
        sort: pick(r.sort, ["total", "commute", "life", "yield", "price", "custom"]),
        formula:
          typeof r.formula === "string" && r.formula.length <= 600
            ? r.formula
            : "",
        online: !!r.online,
      };
    };
    const areas = list(file.areas, area, "区域"),
      cities = {};
    for (const id of [...builtin, ...areas.map((a) => a.id)])
      if (file.cities[id]) cities[id] = record(file.cities[id]);
    if (!areas.length && !Object.keys(cities).length)
      throw Error("文件里没有可导入的数据");
    return { savedAt: new Date(file.savedAt), areas, cities };
  }
  return { freeCode, merge, untouched, combine, pack, unpack };
})();
if (typeof module !== "undefined") module.exports = Records;
