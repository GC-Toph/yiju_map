function downloadCSV() {
  if (!state || loading) return;
  const vars = Scoring.variables(state.works);
  const keys = Object.keys(vars);
  const names = Object.fromEntries(state.works.map((p) => [p.code, p.name]));
  const headers = keys.map(
    (k) => (names[k[0]] ? names[k[0]] + " · " : "") + k + " (" + vars[k] + ")",
  );
  const rows = [
    [
      "排名",
      "房源名称",
      "来源",
      "当前排序",
      "排序公式",
      "公式值",
      "综合分",
      ...headers,
    ],
    ...rank.map((p, i) => {
      const env = Scoring.bindings(p, state);
      return [
        i + 1,
        p.name,
        p.img ? "演示" : "自填",
        $("sort").selectedOptions[0].textContent.trim(),
        state.formula || "",
        p.custom ?? "",
        displayNumber(p.total, 2),
        ...keys.map((k) => (env[k] == null ? "" : Number(env[k].toFixed(4)))),
      ];
    }),
  ];
  const quoteCell = (v) => {
    let s = String(v);
    if (typeof v === "string" && /^\s*[=+@-]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  let url = URL.createObjectURL(
    new Blob(
      ["\uFEFF" + rows.map((r) => r.map(quoteCell).join(",")).join("\r\n")],
      { type: "text/csv;charset=utf-8" },
    ),
  );
  let a = document.createElement("a");
  a.href = url;
  a.download = $("city").selectedOptions[0].text + "-房源排名.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
