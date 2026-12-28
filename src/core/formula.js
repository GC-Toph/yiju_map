// Arithmetic expressions only. The parser never evaluates JavaScript source.
const Formula = (() => {
  const functions = new Map([
    ["min", [1, Infinity, Math.min]],
    ["max", [1, Infinity, Math.max]],
    ["avg", [1, Infinity, (...a) => a.reduce((s, x) => s + x, 0) / a.length]],
    ["abs", [1, 1, Math.abs]],
    [
      "clamp",
      [
        3,
        3,
        (v, lo, hi) => {
          if (lo > hi) throw Error("下界不能大于上界");
          return Math.max(lo, Math.min(hi, v));
        },
      ],
    ],
  ]);
  const checked = (v) => {
    if (!Number.isFinite(v)) throw Error("结果超出数值范围或缺少数据");
    return v;
  };
  function compile(text, names) {
    if (!text.trim()) throw Error("请填写排序公式");
    if (text.length > 600) throw Error("排序公式最长为 600 字符");
    const allowed = new Set(names),
      used = new Set();
    const tokens = text
      .replaceAll("×", "*")
      .replaceAll("÷", "/")
      .replaceAll("（", "(")
      .replaceAll("）", ")")
      .replaceAll("，", ",")
      .match(
        /(?:\d+\.?\d*|\.\d+)|[A-Za-z_\u4e00-\u9fff][A-Za-z_0-9\u4e00-\u9fff]*|[^\s]/gu,
      );
    let pos = 0;
    const peek = () => tokens[pos];
    const take = (t) => {
      if (peek() === t) {
        pos++;
        return true;
      }
      return false;
    };
    function expect(t) {
      if (!take(t)) throw Error("缺少 " + t + "，请检查括号和参数");
    }
    function atom() {
      if (take("-")) {
        const a = atom();
        return (env) => -a(env);
      }
      if (take("+")) return atom();
      if (take("(")) {
        const a = expression();
        expect(")");
        return a;
      }
      const token = tokens[pos++];
      if (!token) throw Error("公式未完成");
      if (!Number.isNaN(Number(token))) {
        const value = checked(Number(token));
        return () => value;
      }
      if (functions.has(token)) {
        const [lo, hi, fn] = functions.get(token),
          args = [];
        expect("(");
        do {
          args.push(expression());
        } while (take(","));
        expect(")");
        if (args.length < lo || args.length > hi)
          throw Error(token + " 参数数量有误");
        return (env) => checked(fn(...args.map((a) => a(env))));
      }
      if (!allowed.has(token)) throw Error("未知变量或符号「" + token + "」");
      used.add(token);
      return (env) => {
        if (env[token] == null)
          throw Error("请补充「" + token + "」或换用其他变量");
        return checked(env[token]);
      };
    }
    function product() {
      let expr = atom();
      while (peek() === "*" || peek() === "/") {
        const op = tokens[pos++],
          a = expr,
          b = atom();
        expr = (env) => {
          const x = a(env),
            y = b(env);
          if (op === "/" && y === 0)
            throw Error("除数为 0，请用 max(分母, 0.01) 等方式处理");
          return checked(op === "*" ? x * y : x / y);
        };
      }
      return expr;
    }
    function expression() {
      let expr = product();
      while (peek() === "+" || peek() === "-") {
        const op = tokens[pos++],
          a = expr,
          b = product();
        expr = (env) => checked(a(env) + (op === "+" ? 1 : -1) * b(env));
      }
      return expr;
    }
    const evaluate = expression();
    if (peek()) throw Error("请检查「" + peek() + "」附近的运算符");
    if (!used.size) throw Error("请至少加入一个变量");
    return { used: [...used], evaluate };
  }
  return { compile };
})();
if (typeof module !== "undefined") module.exports = Formula;
