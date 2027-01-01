import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { loadCore, root } from "./helpers.mjs";

describe("JSON goldens", () => {
  it("demo and rule fixtures match committed JSON snapshots", async () => {
    const { checkConfig, renderJson } = await loadCore();
    const goldens = readdirSync(join(root, "test/goldens")).filter((f) => f.endsWith(".json"));
    assert.ok(goldens.length >= 22);
    for (const g of goldens) {
      const base = g.replace(/\.json$/, "");
      const fixture = base === "risky-bot" || base === "fixed-bot"
        ? `fixtures/demo/${base}.yaml`
        : `fixtures/rules/${base}.yaml`;
      const report = checkConfig(readFileSync(join(root, fixture), "utf8"));
      assert.equal(report.ok, true, fixture);
      const actual = renderJson(report);
      const expected = readFileSync(join(root, "test/goldens", g), "utf8");
      assert.equal(actual, expected, fixture);
    }
  });
});
