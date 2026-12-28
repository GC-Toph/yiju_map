// Backups hold every city, shared files only the current one. Both are read back the same way.
const cityName = (id) =>
  [...$("city").options].find((o) => o.value === id)?.text ?? id;
const storedRecord = (id) => {
  const record = id === city ? state : parse(read("yiju5-" + id));
  return record && { ...blank(), ...record };
};
function saveFile(name, content) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([content], { type: "application/json" }),
  );
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}
function backupFile(ids, title) {
  const cities = {};
  for (const id of ids) {
    const record = storedRecord(id);
    if (record && !Records.untouched(record, settings)) cities[id] = record;
  }
  const areas = cityList.filter((a) => ids.includes(a.id));
  if (!areas.length && !Object.keys(cities).length) return null;
  const now = new Date(),
    day = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map((n) => String(n).padStart(2, "0"))
      .join("-");
  return {
    name: `宜居地图-${title}-${day}`,
    content: JSON.stringify(Records.pack(cities, areas)),
  };
}
function saveBackup() {
  if (loading) return;
  const file = backupFile(
    [...defaultCities, ...cityList.map((a) => a.id)],
    "全部备份",
  );
  if (!file) return toast("目前只有示例数据，还不需要备份");
  saveFile(file.name + ".json", file.content);
}
async function shareCity() {
  const file = backupFile([city], cityName(city));
  if (!file) return toast("目前只有示例数据，先添加自己的房源或关注地点");
  // Share sheets differ in the file types they take. Many refuse .json but accept the same content as .txt.
  for (const [ending, type] of [
    [".json", "application/json"],
    [".txt", "text/plain"],
  ]) {
    const files = [new File([file.content], file.name + ending, { type })];
    if (!navigator.canShare?.({ files })) continue;
    try {
      return await navigator.share({ files });
    } catch (e) {
      if (e.name === "AbortError") return;
    }
  }
  saveFile(file.name + ".json", file.content);
}
function backups() {
  if (!state || loading) return;
  show(
    "备份与分享",
    `<p>数据只保存在当前浏览器。换设备、换浏览器或清理浏览数据前，请先备份。</p>
 <h3>备份全部城市</h3><p>包含房源、关注地点、补充配套、权重和排序公式。</p>
 <div class="actions"><button class="primary" onclick="saveBackup()">下载备份</button></div>
 <h3>分享当前城市</h3><p>只包含${esc(cityName(city))}。家人在这里导入收到的文件，就能看到同样的列表和评分。文件里有你填写的地点名称和坐标，请只发给信任的人。</p>
 <div class="actions"><button class="outline" onclick="shareCity()">分享${esc(cityName(city))}</button></div>
 <h3>导入文件</h3><p>选择备份或收到的分享文件，看过内容后再决定合并还是覆盖。</p>
 <div class="actions"><button class="outline" onclick="$('backupInput').click()">选择文件</button></div>
 <input type="file" id="backupInput" accept=".json,.txt" hidden><p id="backupError" class="danger"></p>`,
  );
  $("backupInput").onchange = (e) => readBackup(e.target.files[0]);
}
async function readBackup(file) {
  if (!file) return;
  try {
    if (file.size > 20000000) throw Error("文件超过 20 MB");
    previewBackup(
      Records.unpack(await file.text(), {
        modes,
        roles,
        builtin: defaultCities,
        settings,
      }),
    );
  } catch (e) {
    $("backupError").textContent = e.message;
    $("backupInput").value = "";
  }
}
// The same area made on two devices has different ids but the same name and centre.
function localArea(area) {
  return cityList.find(
    (a) => a.name === area.name && a.lon === area.lon && a.lat === area.lat,
  );
}
function previewBackup(file) {
  const areaOf = (id) => file.areas.find((a) => a.id === id),
    ids = [...new Set([...Object.keys(file.cities), ...file.areas.map((a) => a.id)])],
    online = ids.filter((id) => (file.cities[id] ?? areaOf(id)).online),
    name = (id) => esc(areaOf(id)?.name ?? cityName(id));
  const rows = ids.map((id) => {
    const r = file.cities[id],
      parts = r
        ? [
            `${r.homes.length} 套房源`,
            `${r.works.length} 个关注地点`,
            ...(r.pois.length ? [`${r.pois.length} 处配套`] : []),
            ...(r.formula ? ["排序公式"] : []),
          ]
        : ["暂无内容"];
    return `<div class="row"><b class="fill">${name(id)}</b>${parts.join(" · ")}</div>`;
  });
  show(
    "导入文件",
    `<p>${isNaN(file.savedAt) ? "" : `保存于 ${file.savedAt.toLocaleString("zh-CN")}，`}包含以下内容：</p>
 <div class="box">${rows.join("")}</div>
 <p><b>合并</b>：加入文件里的房源、关注地点和配套。同名同位置的房源保留较新的一份，你的权重、预算和公式不变。文件里的示例数据不会加入。</p>
 <p><b>覆盖</b>：以上城市换成文件里的内容，其他城市不受影响。</p>
 ${online.length ? `<p>${online.map(name).join("、")}使用在线街道底图，浏览时会向 OpenFreeMap 请求所在区域的图块。</p>` : ""}
 <p id="backupError" class="danger"></p>
 <div class="actions"><button onclick="$('modal').close()">取消</button><div class="fill"></div><button class="danger" id="replaceAll">覆盖</button><button class="primary" id="combineAll">合并</button></div>`,
  );
  const run = (replace) => () => {
    try {
      importBackup(file, replace);
    } catch (e) {
      $("backupError").textContent = e.message;
    }
  };
  $("combineAll").onclick = run(false);
  $("replaceAll").onclick = () => {
    if (confirm("现有内容会被文件替换，无法撤销。确定覆盖吗？")) run(true)();
  };
}
function importBackup(file, replace) {
  const target = {}, // ids in the file to ids here
    areas = [],
    records = {},
    total = { homes: 0, updated: 0, points: 0, facilities: 0, skipped: 0 };
  let fresh = Date.now(),
    whole = 0;
  for (const area of file.areas) {
    const known = localArea(area),
      taken = cityList.some((a) => a.id === area.id),
      id = known?.id ?? (taken ? "u" + fresh++ : area.id);
    target[area.id] = id;
    if (!known) areas.push({ ...area, id });
  }
  for (const [from, incoming] of Object.entries(file.cities)) {
    const to = target[from] ?? from,
      mine = storedRecord(to);
    if (replace || !mine || Records.untouched(mine, settings)) {
      records[to] = incoming;
      whole++;
    } else {
      const { record, added } = Records.combine(mine, incoming);
      records[to] = record;
      for (const key in total) total[key] += added[key];
    }
  }
  // All or nothing: a half-written import would be hard to notice.
  const written = [];
  for (const id in records) {
    const key = "yiju5-" + id,
      old = read(key);
    if (write(key, JSON.stringify(records[id]))) {
      written.push([key, old]);
      continue;
    }
    for (const [key, old] of written)
      if (old == null) localStorage.removeItem(key);
      else write(key, old);
    throw Error("浏览器无法保存这些数据，没有导入任何内容");
  }
  for (const area of areas) {
    cityList.push(area);
    addCityOption(area);
  }
  saveAreas();
  $("modal").close();
  const ids = [...Object.keys(records), ...Object.values(target)],
    next = ids.includes(city) ? city : ids[0];
  $("city").value = next;
  loadCity(next);
  const empty = areas.filter((a) => !records[a.id]).length;
  const news = [
    whole && `载入 ${whole} 个城市`,
    empty && `新增 ${empty} 个空白区域`,
    total.homes && `新增 ${total.homes} 套房源`,
    total.updated && `更新 ${total.updated} 套房源`,
    total.points && `新增 ${total.points} 个关注地点`,
    total.facilities && `新增 ${total.facilities} 处配套`,
    total.skipped && `关注地点已满，${total.skipped} 个未加入`,
  ].filter(Boolean);
  toast(news.join("，") || "文件里的内容这里都有了");
}
