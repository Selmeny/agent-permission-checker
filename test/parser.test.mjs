import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadCore, readFixture, runCli } from "./helpers.mjs";

describe("invalid input", () => {
  const cases = [
    ["fixtures/invalid/unknown-key.yaml", /aproval/],
    ["fixtures/invalid/missing-trust.yaml", /trust/],
    ["fixtures/invalid/bad-enum.yaml", /trust/],
    ["fixtures/invalid/duplicate-key.yaml", /duplicate/],
    ["fixtures/invalid/unknown-schema.yaml", /schemaVersion/],
  ];
  for (const [file, re] of cases) {
    it(`${file} exits 2 with a path`, async () => {
      const { checkConfig } = await loadCore();
      const report = checkConfig(readFixture(file));
      assert.equal(report.ok, false);
      assert.equal(report.exitCode, 2);
      assert.ok(report.path);
      assert.match(`${report.path} ${report.message}`, re);
      const cli = runCli([file]);
      assert.equal(cli.status, 2);
    });
  }
});

describe("parser attacks", () => {
  it("rejects anchors", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig(readFixture("fixtures/invalid/anchor.yaml"));
    assert.equal(report.ok, false);
    assert.match(report.message, /anchor/i);
  });

  it("rejects aliases", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig("schemaVersion: 1\nagent:\n  name: *a\ninstructions: x\nsources: []\ntools: []\n");
    assert.equal(report.ok, false);
    assert.match(report.message, /alias/i);
  });

  it("rejects merge keys", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig("schemaVersion: 1\n<<: {name: x}\nagent:\n  name: a\ninstructions: x\nsources: []\ntools: []\n");
    assert.equal(report.ok, false);
    assert.match(report.message, /merge/i);
  });

  it("rejects tags", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig("schemaVersion: !!int 1\nagent:\n  name: a\ninstructions: x\nsources: []\ntools: []\n");
    assert.equal(report.ok, false);
    assert.match(report.message, /tag/i);
  });

  it("rejects multiple documents", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig("---\nschemaVersion: 1\n---\nschemaVersion: 1\n");
    assert.equal(report.ok, false);
    assert.match(report.message, /multiple/i);
  });

  it("rejects prototype keys and does not pollute", async () => {
    const { checkConfig } = await loadCore();
    for (const key of ["__proto__", "constructor", "prototype"]) {
      const yaml = `schemaVersion: 1\n${key}: {polluted: true}\nagent:\n  name: a\ninstructions: x\nsources: []\ntools: []\n`;
      const report = checkConfig(yaml);
      assert.equal(report.ok, false, key);
      assert.equal({}.polluted, undefined);
    }
    const json = '{"schemaVersion":1,"__proto__":{"polluted":true},"agent":{"name":"a"},"instructions":"x","sources":[],"tools":[]}';
    const report = checkConfig(json);
    assert.equal(report.ok, false);
    assert.equal({}.polluted, undefined);
  });

  it("rejects depth 21", async () => {
    const { parseYaml } = await loadCore();
    let yaml = "a:\n";
    for (let i = 1; i <= 21; i++) yaml += `${"  ".repeat(i)}k:\n`;
    yaml += `${"  ".repeat(22)}v: 1\n`;
    assert.throws(() => parseYaml(yaml), /deeper than 20/);
  });

  it("rejects 256 KiB + 1 byte", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig("x".repeat(256 * 1024 + 1));
    assert.equal(report.ok, false);
    assert.match(report.message, /256 KiB/);
  });

  it("rejects tabs", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig("schemaVersion:\t1\n");
    assert.equal(report.ok, false);
    assert.match(report.message, /tab/i);
  });

  it("alias bomb payload is rejected", async () => {
    const { checkConfig } = await loadCore();
    const bomb = `a: &a [x,x,x,x,x,x,x,x,x]\nb: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]\n`;
    const report = checkConfig(bomb);
    assert.equal(report.ok, false);
  });
});

describe("parser fuzz", () => {
  it("seeded random and mutated inputs never throw uncaught or hang", async () => {
    const { parseInput, checkConfig } = await loadCore();
    const seed = 20270101;
    let state = seed;
    const rand = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state;
    };
    const valid = readFixture("fixtures/demo/risky-bot.yaml");
    for (let i = 0; i < 2000; i++) {
      const t0 = Date.now();
      let input;
      if (i % 2 === 0) {
        const len = rand() % 200;
        const bytes = Buffer.alloc(len);
        for (let j = 0; j < len; j++) bytes[j] = rand() & 0xff;
        input = bytes.toString("utf8");
      } else {
        const chars = valid.split("");
        const flips = 1 + (rand() % 8);
        for (let f = 0; f < flips; f++) {
          const idx = rand() % chars.length;
          chars[idx] = String.fromCharCode(32 + (rand() % 95));
        }
        input = chars.join("");
      }
      let parsed;
      let checked;
      try {
        parsed = parseInput(input);
        checked = checkConfig(input);
      } catch (err) {
        assert.fail(`uncaught on case ${i}: ${err}`);
      }
      assert.ok(parsed && typeof parsed.ok === "boolean");
      assert.ok(checked && (checked.ok === true || checked.exitCode === 2));
      assert.ok(Date.now() - t0 < 1000, `case ${i} hung`);
    }
  });
});
