import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { describe, it } from "node:test";
import { gzipSync } from "node:zlib";
import { readFixture, root, runCli } from "./helpers.mjs";

const WEB = join(root, "web-dist");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

function startStaticServer() {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    let rel = decodeURIComponent(url.pathname);
    if (rel === "/") rel = "/index.html";
    const file = join(WEB, rel.replace(/^\/+/, ""));
    if (!file.startsWith(WEB)) {
      res.writeHead(403);
      res.end();
      return;
    }
    try {
      const body = readFileSync(file);
      res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end("not found");
    }
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

function chromeBinary() {
  for (const bin of ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/local/bin/google-chrome", "google-chrome"]) {
    try {
      if (bin.startsWith("/") && !statSync(bin).isFile()) continue;
      return bin;
    } catch {
      // try next
    }
  }
  throw new Error("Chrome is required for the CLI/web parity test");
}

async function waitForJson(url, timeoutMs = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch {
      // chrome is still starting
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for ${url}`);
}

async function waitForDebugPort(userDir, timeoutMs = 20000) {
  const file = join(userDir, "DevToolsActivePort");
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const port = Number(readFileSync(file, "utf8").split("\n")[0]);
      if (Number.isInteger(port) && port > 0) return port;
    } catch {
      // Chrome has not written the port file yet
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for ${file}`);
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.next = 1;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }

  send(method, params = {}) {
    const id = this.next++;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
  }
}

async function withPage(run) {
  const { server, port } = await startStaticServer();
  const userDir = mkdtempSync(join(tmpdir(), "apc-chrome-"));
  const chrome = spawn(
    chromeBinary(),
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--no-first-run",
      "--no-default-browser-check",
      `--user-data-dir=${userDir}`,
      "--remote-debugging-port=0",
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  try {
    const debugPort = await waitForDebugPort(userDir);
    const version = await waitForJson(`http://127.0.0.1:${debugPort}/json/version`);
    const ws = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve);
      ws.addEventListener("error", reject);
    });
    const browser = new Cdp(ws);
    const { targetId } = await browser.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });

    const session = {
      send(method, params = {}) {
        const id = browser.next++;
        browser.ws.send(JSON.stringify({ id, method, params, sessionId }));
        return new Promise((resolve, reject) => {
          browser.pending.set(id, { resolve, reject });
        });
      },
    };

    await session.send("Page.enable");
    await session.send("Runtime.enable");
    await session.send("Network.enable");
    await session.send("Log.enable");
    const pageUrl = `http://127.0.0.1:${port}/`;
    await session.send("Page.navigate", { url: pageUrl });
    await session.send("Runtime.evaluate", {
      expression: "document.readyState === 'complete' ? true : new Promise(r => window.addEventListener('load', () => r(true)))",
      awaitPromise: true,
    });
    await run({ session, browser, pageUrl });
    ws.close();
  } finally {
    chrome.kill("SIGKILL");
    server.close();
  }
}

async function evaluate(session, expression) {
  const result = await session.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text ?? "evaluate failed");
  }
  return result.result.value;
}

describe("web bundle", () => {
  it("stays within the size target and has no network APIs", () => {
    const files = walk(WEB).filter((p) => /\.(html|css|js)$/.test(p));
    const chunks = files.map((p) => readFileSync(p));
    const raw = chunks.reduce((n, b) => n + b.length, 0);
    const gz = gzipSync(Buffer.concat(chunks)).length;
    assert.ok(raw <= 60 * 1024, `uncompressed ${raw}`);
    assert.ok(gz <= 20 * 1024, `gzip ${gz}`);
    const js = files.filter((p) => p.endsWith(".js")).map((p) => readFileSync(p, "utf8")).join("\n");
    const banned = [
      "fetch(",
      "XMLHttpRequest",
      "sendBeacon",
      "WebSocket",
      "ev" + "al(",
      "inner" + "HTML",
      "outer" + "HTML",
      "insertAdjacent" + "HTML",
      "java" + "script:",
    ];
    for (const token of banned) {
      assert.equal(js.includes(token), false, token);
    }
    const html = readFileSync(join(WEB, "index.html"), "utf8");
    assert.match(html, /Content-Security-Policy/);
    assert.match(html, /connect-src 'none'/);
    assert.equal(html.includes("unsafe-inline"), false);
    assert.equal(html.includes("frame-ancestors"), false);
    assert.match(html, /rel="icon"/);
    const headers = readFileSync(join(WEB, "_headers"), "utf8");
    assert.match(headers, /frame-ancestors 'none'/);
  });
});

async function pasteAndCheck(session, text) {
  await evaluate(
    session,
    `document.querySelector('#input').value = ${JSON.stringify(text)}; document.querySelector('#check').click(); true`,
  );
}

function fixtureList(dir) {
  return readdirSync(join(root, dir))
    .filter((name) => name.endsWith(".yaml") || name.endsWith(".yml") || name.endsWith(".json"))
    .sort()
    .map((name) => `${dir}/${name}`);
}

describe("CLI/web JSON parity", () => {
  it("risky and fixed demos match CLI --json and make no requests after load", async () => {
    await withPage(async ({ session, browser }) => {
      const requests = [];
      const orig = browser.ws;
      orig.addEventListener("message", (ev) => {
        const msg = JSON.parse(String(ev.data));
        if (msg.method === "Network.requestWillBeSent") requests.push(msg.params.request.url);
      });

      requests.length = 0;
      await evaluate(session, "document.querySelector('#load-risky').click(); true");
      const webRisky = await evaluate(session, "document.querySelector('#json').textContent");
      const cliRisky = runCli(["fixtures/demo/risky-bot.yaml", "--json"]);
      assert.equal(cliRisky.status, 1);
      assert.equal(webRisky, cliRisky.stdout);

      await evaluate(session, "document.querySelector('#load-fixed').click(); true");
      const webFixed = await evaluate(session, "document.querySelector('#json').textContent");
      const cliFixed = runCli(["fixtures/demo/fixed-bot.yaml", "--json"]);
      assert.equal(cliFixed.status, 0);
      assert.equal(webFixed, cliFixed.stdout);

      const verdict = await evaluate(session, "document.querySelector('.verdict').textContent");
      assert.match(verdict, /Verdict: PASS \(0 fail, 0 warn, 9 pass, 1 n\/a\)/);

      const afterLoad = requests.filter((u) => !u.startsWith("http://127.0.0.1:") && !u.startsWith("data:"));
      assert.deepEqual(afterLoad, []);
      const extra = requests.filter((u) => u.includes("risky-bot") || u.includes("fixed-bot") || u.includes("fixtures"));
      assert.deepEqual(extra, []);
    });
  });

  it("matches CLI JSON, exit codes, and invalid-input errors for examples and fixtures", async () => {
    const valid = [
      "examples/paul-bot-team.yaml",
      "fixtures/grokbot-like.yaml",
      ...fixtureList("fixtures/demo"),
      ...fixtureList("fixtures/rules"),
    ];
    const invalid = fixtureList("fixtures/invalid");
    await withPage(async ({ session }) => {
      for (const file of valid) {
        await pasteAndCheck(session, readFixture(file));
        const webJson = await evaluate(session, "document.querySelector('#json').textContent");
        const webStatus = await evaluate(session, "document.querySelector('#status').textContent");
        const cli = runCli([file, "--json"]);
        assert.equal(webJson, cli.stdout, file);
        assert.match(webStatus, new RegExp(`Exit code ${cli.status}\\.`), file);
      }
      for (const file of invalid) {
        await pasteAndCheck(session, readFixture(file));
        const webJson = await evaluate(session, "document.querySelector('#json').textContent");
        const webStatus = await evaluate(session, "document.querySelector('#status').textContent");
        const webScore = await evaluate(session, "document.querySelector('#scorecard').textContent");
        const cli = runCli([file, "--json"]);
        assert.equal(cli.status, 2, file);
        assert.equal(cli.stdout, "", file);
        assert.equal(webJson, "", file);
        assert.equal(webStatus, cli.stderr.trimEnd(), file);
        assert.equal(webScore, `Invalid input: ${cli.stderr.trimEnd()}`, file);
      }
    });
  });

  it("keeps the Open file input keyboard-focusable", async () => {
    await withPage(async ({ session }) => {
      const info = await evaluate(
        session,
        `(() => {
          const input = document.querySelector('#file');
          const label = input.closest('label');
          const style = getComputedStyle(input);
          input.focus();
          return {
            display: style.display,
            visibility: style.visibility,
            tabIndex: input.tabIndex,
            disabled: input.disabled,
            focused: document.activeElement === input,
            labelFocusWithin: label.matches(':focus-within'),
          };
        })()`,
      );
      assert.notEqual(info.display, "none");
      assert.notEqual(info.visibility, "hidden");
      assert.equal(info.disabled, false);
      assert.ok(info.tabIndex >= 0);
      assert.equal(info.focused, true);
      assert.equal(info.labelFocusWithin, true);
    });
  });

  it("escapes bidi and ANSI control characters in the scorecard", async () => {
    await withPage(async ({ session }) => {
      const payload = {
        schemaVersion: 1,
        agent: { name: "bot\u001B[31m\u202Eevil" },
        instructions: "Only read. Never write.",
        sources: [],
        tools: [],
      };
      await pasteAndCheck(session, JSON.stringify(payload));
      const text = await evaluate(session, "document.querySelector('#scorecard').textContent");
      assert.equal(text.includes("\u001B"), false);
      assert.equal(text.includes("\u202E"), false);
      assert.match(text, /\\x1B/);
      assert.match(text, /\\u202E/);
    });
  });

  it("renders an XSS payload as text and creates no injected element", async () => {
    await withPage(async ({ session }) => {
      const payload = `<img src=x onerror=alert(1)>`;
      const yaml = `schemaVersion: 1
agent:
  name: ${JSON.stringify(payload)}
instructions: Only read. Never write.
sources: []
tools: []
`;
      await evaluate(
        session,
        `document.querySelector('#input').value = ${JSON.stringify(yaml)}; document.querySelector('#check').click(); true`,
      );
      const text = await evaluate(session, "document.querySelector('#scorecard').textContent");
      assert.match(text, /<img src=x onerror=alert\(1\)>/);
      const imgs = await evaluate(session, "document.querySelectorAll('img').length");
      assert.equal(imgs, 0);
      const childTags = await evaluate(
        session,
        "Array.from(document.querySelector('#scorecard').querySelectorAll('*')).map(e => e.tagName).join(',')",
      );
      assert.equal(String(childTags).includes("IMG"), false);
    });
  });

});
