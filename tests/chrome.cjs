// Drives an installed Chrome or Edge over the DevTools protocol, so browser tests need no npm packages.
// Requires Node 22+ for the built-in WebSocket. Set CHROME to choose a binary, CHROME_ARGS for extra flags.
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const root = path.join(__dirname, "..");
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".jpg": "image/jpeg",
  ".png": "image/png",
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function findChrome() {
  const names = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"];
  const dirs = (process.env.PATH || "").split(path.delimiter);
  return [
    process.env.CHROME,
    ...names.flatMap((name) => dirs.map((dir) => path.join(dir, name))),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  ].find((file) => file && fs.existsSync(file));
}

function serve() {
  const server = http.createServer((request, response) => {
    const name = decodeURIComponent(request.url.split("?")[0]).replace(/\/$/, "/index.html");
    const file = path.join(root, name);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile())
      return response.writeHead(404).end();
    response.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(response);
  });
  return new Promise((done) => server.listen(0, "127.0.0.1", () => done(server)));
}

async function launch() {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}/`;
  const profile = fs.mkdtempSync(path.join(process.env.CHROME_TMP || os.tmpdir(), "yiju-test-"));
  const browser = spawn(
    findChrome(),
    [
      "--headless",
      "--disable-gpu",
      "--no-first-run",
      "--remote-debugging-port=0",
      "--user-data-dir=" + profile,
      // Tests never reach the network.
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
      ...(process.env.CHROME_ARGS || "").split(" ").filter(Boolean),
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  const address = await new Promise((done, fail) => {
    let output = "";
    browser.stderr.on("data", (chunk) => {
      output += chunk;
      const match = output.match(/ws:\/\/\S+/);
      if (match) done(match[0]);
    });
    browser.on("error", fail);
    browser.on("exit", () => fail(Error("Chrome did not start\n" + output)));
  }).catch((error) => {
    server.close(); // or the test run would never end
    fs.rmSync(profile, { recursive: true, force: true });
    throw error;
  });
  const socket = new WebSocket(address);
  await new Promise((done, fail) => {
    socket.onopen = done;
    socket.onerror = fail;
  });
  let id = 0;
  const waiting = new Map(),
    listeners = [];
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (!message.id) return listeners.forEach((listen) => listen(message));
    const { done, fail } = waiting.get(message.id);
    waiting.delete(message.id);
    if (message.error) fail(Error(message.error.message));
    else done(message.result);
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((done, fail) => {
      waiting.set(++id, { done, fail });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });

  const contexts = new Set();
  const reset = async () => {
    for (const browserContextId of contexts) await send("Target.disposeBrowserContext", { browserContextId });
    contexts.clear();
  };
  // Pages in the same context share localStorage, like tabs of one browser.
  async function open({ context, width = 1280, height = 800, mobile = false, before = "" } = {}) {
    context ??= (await send("Target.createBrowserContext")).browserContextId;
    contexts.add(context);
    const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId: context });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const call = (method, params) => send(method, params, sessionId);
    const errors = [],
      requests = [];
    listeners.push(({ sessionId: from, method, params }) => {
      if (from !== sessionId) return;
      if (method === "Runtime.exceptionThrown")
        errors.push(params.exceptionDetails.exception?.description || params.exceptionDetails.text);
      if (method === "Network.requestWillBeSent") requests.push(params.request.url.replace(base, ""));
    });
    for (const domain of ["Page", "Runtime", "Network"]) await call(domain + ".enable");
    await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
    if (before) await call("Page.addScriptToEvaluateOnNewDocument", { source: before });
    async function run(expression) {
      const { result, exceptionDetails } = await call("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
        userGesture: true,
      });
      if (exceptionDetails) throw Error(exceptionDetails.exception?.description || exceptionDetails.text);
      return result.value;
    }
    async function until(expression) {
      for (let tries = 0; tries < 300; tries++) {
        if (await run(expression).catch(() => false)) return;
        await sleep(50);
      }
      throw Error("Timed out waiting for " + expression + "\n" + errors.join("\n"));
    }
    const mouse = (type, x, y) =>
      call("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        button: "left",
        buttons: type === "mouseReleased" ? 0 : 1,
        clickCount: 1,
      });
    return {
      context,
      errors,
      requests,
      call,
      run,
      until,
      mouse,
      async goto(name = "", ready = "typeof loading !== 'undefined' && !loading") {
        await call("Page.navigate", { url: base + name });
        await until(ready);
      },
      block: (urls) => call("Network.setBlockedURLs", { urls }),
    };
  }
  async function close() {
    browser.removeAllListeners("exit");
    const gone = new Promise((done) => browser.once("exit", done));
    browser.kill();
    await gone;
    socket.close();
    server.close();
    server.closeAllConnections();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
  return { open, reset, close };
}

module.exports = {
  launch,
  sleep,
  missing: !findChrome()
    ? "Chrome or Edge not found; set CHROME to its path"
    : typeof WebSocket === "undefined"
      ? "Needs Node 22+"
      : false,
};
