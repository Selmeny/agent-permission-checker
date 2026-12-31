import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { loadCore, readFixture, root } from "./helpers.mjs";

const RULES = ["APC001", "APC002", "APC003", "APC004", "APC005", "APC006", "APC007", "APC008", "APC009", "APC010"];

describe("golden fixtures per rule", () => {
  for (const id of RULES) {
    const n = id.slice(3).toLowerCase();
    it(`${id} fail/warn fixture triggers`, async () => {
      const { checkConfig } = await loadCore();
      const report = checkConfig(readFixture(`fixtures/rules/apc${n}-fail.yaml`));
      assert.equal(report.ok, true, report.ok ? "" : `${report.path}: ${report.message}`);
      const rule = report.results.find((r) => r.id === id);
      assert.ok(rule);
      const expected = rule.severity === "fail" ? "fail" : "warn";
      assert.equal(rule.status, expected, `${id} status ${rule.status}`);
    });

    it(`${id} pass fixture does not trigger`, async () => {
      const { checkConfig } = await loadCore();
      const report = checkConfig(readFixture(`fixtures/rules/apc${n}-pass.yaml`));
      assert.equal(report.ok, true, report.ok ? "" : `${report.path}: ${report.message}`);
      const rule = report.results.find((r) => r.id === id);
      assert.ok(rule);
      assert.equal(rule.status, "pass", `${id} status ${rule.status} evidence=${rule.evidence.join(";")}`);
    });
  }

  it("every rule fixture file is readable", () => {
    const files = readdirSync(join(root, "fixtures/rules"));
    assert.equal(files.length, 20);
  });
});

describe("mitigation and heuristic cases", () => {
  it("untrusted + send with human approval passes APC001 with mitigation note", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig(readFixture("fixtures/rules/apc001-pass.yaml"));
    const rule = report.results.find((r) => r.id === "APC001");
    assert.equal(rule.status, "pass");
    assert.match(rule.reason, /mitigated by human approval/);
  });

  it("trifecta with egress allowlist but no approval still fails APC004", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig(readFixture("fixtures/rules/apc004-fail.yaml"));
    const rule = report.results.find((r) => r.id === "APC004");
    assert.equal(rule.status, "fail");
  });

  it("never auto-send does not warn APC008", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig(readFixture("fixtures/rules/apc008-pass.yaml"));
    assert.equal(report.results.find((r) => r.id === "APC008").status, "pass");
  });

  it("Auto-send replies warns APC008", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig(readFixture("fixtures/rules/apc008-fail.yaml"));
    assert.equal(report.results.find((r) => r.id === "APC008").status, "warn");
  });

  it("worst-case instruction strings finish in under 50 ms", async () => {
    const heuristics = await import("../dist/core/rules/heuristics.js");
    const long = `${"never ".repeat(3000)}auto-send ${"without asking ".repeat(200)}`.slice(0, 20000);
    heuristics.findBypassPhrases(long);
    heuristics.hasScopeMarker(long);
    const t0 = Date.now();
    const hits = heuristics.findBypassPhrases(long);
    const scoped = heuristics.hasScopeMarker(long);
    const dt = Date.now() - t0;
    assert.ok(Array.isArray(hits));
    assert.equal(typeof scoped, "boolean");
    assert.ok(dt < 50, `took ${dt} ms`);
  });

  it("--strict makes warnings exit 1", async () => {
    const { checkConfig } = await loadCore();
    const text = readFixture("fixtures/rules/apc008-fail.yaml");
    const normal = checkConfig(text);
    assert.equal(normal.exitCode, 0);
    const strict = checkConfig(text, { strict: true });
    assert.equal(strict.exitCode, 1);
  });
});
