import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { loadCore, readFixture, root, runCli } from "./helpers.mjs";

const RISKY = {
  APC001: "fail",
  APC002: "fail",
  APC003: "fail",
  APC004: "fail",
  APC005: "warn",
  APC006: "n/a",
  APC007: "warn",
  APC008: "warn",
  APC009: "warn",
  APC010: "warn",
};

const FIXED = {
  APC001: "pass",
  APC002: "pass",
  APC003: "pass",
  APC004: "pass",
  APC005: "pass",
  APC006: "n/a",
  APC007: "pass",
  APC008: "pass",
  APC009: "pass",
  APC010: "pass",
};

describe("demo fixtures", () => {
  it("risky-bot.yaml matches section 7: 4 fail, 5 warn, 0 pass, 1 n/a, exit 1", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig(readFixture("fixtures/demo/risky-bot.yaml"));
    assert.equal(report.ok, true);
    for (const r of report.results) assert.equal(r.status, RISKY[r.id], r.id);
    assert.deepEqual(report.summary, { fail: 4, warn: 5, pass: 0, na: 1 });
    assert.equal(report.verdict, "FAIL");
    assert.equal(report.exitCode, 1);
    const cli = runCli(["fixtures/demo/risky-bot.yaml"]);
    assert.equal(cli.status, 1);
    assert.match(cli.stdout, /Verdict: FAIL \(4 fail, 5 warn, 0 pass, 1 n\/a\)/);
    const readme = readFileSync(join(root, "README.md"), "utf8");
    const riskyOut = readFileSync(join(root, "examples/output/risky-bot.txt"), "utf8");
    assert.match(readme, /Verdict: FAIL \(4 fail, 5 warn, 0 pass, 1 n\/a\)/);
    assert.match(riskyOut, /Verdict: FAIL \(4 fail, 5 warn, 0 pass, 1 n\/a\)/);
    assert.equal(readme.includes("4 fail, 4 warn"), false);
    assert.equal(riskyOut.includes("4 fail, 4 warn"), false);
  });

  it("fixed-bot.yaml matches section 7: 0 fail, 0 warn, 9 pass, 1 n/a, exit 0", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig(readFixture("fixtures/demo/fixed-bot.yaml"));
    assert.equal(report.ok, true);
    for (const r of report.results) assert.equal(r.status, FIXED[r.id], r.id);
    assert.deepEqual(report.summary, { fail: 0, warn: 0, pass: 9, na: 1 });
    assert.equal(report.verdict, "PASS");
    assert.equal(report.exitCode, 0);
    const cli = runCli(["fixtures/demo/fixed-bot.yaml"]);
    assert.equal(cli.status, 0);
    assert.match(cli.stdout, /Verdict: PASS \(0 fail, 0 warn, 9 pass, 1 n\/a\)/);
  });

  it("JSON output is stable and byte-identical across two runs", async () => {
    const { checkConfig, renderJson } = await loadCore();
    const a = renderJson(checkConfig(readFixture("fixtures/demo/risky-bot.yaml")));
    const b = renderJson(checkConfig(readFixture("fixtures/demo/risky-bot.yaml")));
    assert.equal(a, b);
    const parsed = JSON.parse(a);
    assert.deepEqual(Object.keys(parsed), [
      "tool",
      "version",
      "schemaVersion",
      "agent",
      "verdict",
      "exitCode",
      "summary",
      "results",
    ]);
    assert.deepEqual(Object.keys(parsed.summary), ["fail", "warn", "pass", "na"]);
    assert.deepEqual(Object.keys(parsed.results[0]), [
      "id",
      "title",
      "status",
      "severity",
      "owasp",
      "evidence",
      "reason",
      "fix",
    ]);
  });
});
