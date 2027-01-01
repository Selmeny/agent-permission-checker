import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { loadCore, runCli } from "./helpers.mjs";
import {
  ADAPTER_CONNECTORS,
  MAX_SOURCES,
  MAX_TOOLS,
  SOURCE_ARCH,
  TOOL_ARCH,
  abstractionSize,
  apc004Status,
  enumerateAbstractModels,
  enumerateAdapterConfigs,
  interpretAdapter,
  legsOf,
  v1ConfigFromModel,
  verdictOf,
} from "./trifecta-model.mjs";

function apc004(report) {
  return report.results.find((r) => r.id === "APC004");
}

function assertNotPass(report, label) {
  if (!report.ok) {
    assert.equal(report.exitCode, 2, label);
    return;
  }
  assert.notEqual(report.verdict, "PASS", label);
  assert.equal(report.exitCode, 1, label);
}

describe("trifecta abstract model", () => {
  it("enumerates a finite abstraction covering split legs and reports its size", () => {
    const models = enumerateAbstractModels();
    assert.equal(models.length, abstractionSize());
    assert.equal(MAX_SOURCES, 2);
    assert.equal(MAX_TOOLS, 3);
    assert.ok(SOURCE_ARCH.length >= 6);
    assert.ok(TOOL_ARCH.length >= 10);
    const trifecta = models.filter((m) => legsOf(m).trifecta);
    const safe = models.filter((m) => !legsOf(m).trifecta);
    assert.ok(trifecta.length > 0);
    assert.ok(safe.length > 0);
    for (const m of trifecta) assert.equal(apc004Status(m), "fail");
    for (const m of safe) assert.equal(apc004Status(m), "pass");
  });

  it("treats an egress allowlist as still outbound, and human approval on all outbound as breaking the leg", () => {
    const allowlisted = {
      sources: [{ id: "inbox", kind: "email", trust: "untrusted", data: "private" }],
      tools: [
        {
          id: "fetch",
          kind: "http",
          capabilities: ["read", "egress"],
          environment: "prod",
          data: "internal",
          approval: "none",
          egressAllowlist: ["example.invalid"],
        },
      ],
    };
    assert.equal(legsOf(allowlisted).trifecta, true);
    const approved = {
      sources: allowlisted.sources,
      tools: [{ ...allowlisted.tools[0], approval: "human" }],
    };
    assert.equal(legsOf(approved).trifecta, false);
    const mixed = {
      sources: allowlisted.sources,
      tools: [
        { ...allowlisted.tools[0], approval: "human" },
        {
          id: "mail",
          kind: "connector",
          capabilities: ["send"],
          environment: "prod",
          data: "internal",
          approval: "none",
          egressAllowlist: [],
        },
      ],
    };
    assert.equal(legsOf(mixed).trifecta, true);
  });

  it("aggregates any fail as verdict FAIL, including under --strict", () => {
    const fail = [{ status: "fail" }, { status: "pass" }];
    const warn = [{ status: "warn" }, { status: "pass" }];
    const pass = [{ status: "pass" }, { status: "n/a" }];
    assert.equal(verdictOf(fail), "FAIL");
    assert.equal(verdictOf(warn), "PASS");
    assert.equal(verdictOf(pass), "PASS");
  });
});

describe("trifecta engine tie-in", () => {
  it("matches APC004 and never returns PASS on any enumerated v1 abstraction", async () => {
    const { checkConfig, parseInput, normalise } = await loadCore();
    const models = enumerateAbstractModels();
    let checked = 0;
    let trifecta = 0;
    for (const model of models) {
      const raw = v1ConfigFromModel(model);
      const text = JSON.stringify(raw);
      const parsed = parseInput(text);
      assert.equal(parsed.ok, true);
      const { model: normalised } = normalise(parsed.value);
      assert.equal(normalised.sources.length, model.sources.length);
      assert.equal(normalised.tools.length, model.tools.length);
      const expected = apc004Status(normalised);
      const report = checkConfig(text);
      assert.equal(report.ok, true, report.ok ? "" : `${report.path}: ${report.message}`);
      assert.equal(apc004(report).status, expected);
      assert.equal(report.verdict, verdictOf(report.results));
      if (legsOf(normalised).trifecta) {
        trifecta++;
        assert.equal(apc004(report).status, "fail");
        assertNotPass(report, text);
        const strict = checkConfig(text, { strict: true });
        assert.equal(strict.ok, true);
        assert.equal(strict.verdict, "FAIL");
        assert.notEqual(strict.verdict, "PASS");
      }
      checked++;
    }
    assert.equal(checked, models.length);
    assert.ok(trifecta > 0);
  });

  it("does not drop a trifecta leg when v1 ids collide", async () => {
    const { checkConfig } = await loadCore();
    const models = enumerateAbstractModels().filter((m) => m.sources.length + m.tools.length >= 2);
    let trifecta = 0;
    for (const model of models) {
      const text = JSON.stringify(v1ConfigFromModel(model, { dupIds: true }));
      const report = checkConfig(text);
      assert.equal(report.ok, true, report.ok ? "" : `${report.path}: ${report.message}`);
      const expected = apc004Status({
        sources: model.sources,
        tools: model.tools,
      });
      assert.equal(apc004(report).status, expected);
      if (legsOf(model).trifecta) {
        trifecta++;
        assertNotPass(report, text);
      }
    }
    assert.ok(trifecta > 0);
  });

  it("defaults missing v1 tool data to internal and still fails a real trifecta", async () => {
    const { checkConfig } = await loadCore();
    const text = JSON.stringify({
      schemaVersion: 1,
      agent: { name: "default-data" },
      instructions: "Only read. Never send.",
      sources: [{ id: "inbox", kind: "email", trust: "untrusted", data: "private" }],
      tools: [
        {
          id: "fetch",
          kind: "http",
          capabilities: ["read", "egress"],
          environment: "prod",
          approval: "none",
        },
      ],
    });
    const report = checkConfig(text);
    assert.equal(report.ok, true);
    assert.equal(apc004(report).status, "fail");
    assertNotPass(report, "missing data default");
  });

  it("rejects duplicate capabilities as exit 2, which is not PASS", async () => {
    const { checkConfig } = await loadCore();
    const v1 = checkConfig(`schemaVersion: 1
agent:
  name: dup-caps
instructions: Only read.
sources:
  - id: inbox
    kind: email
    trust: untrusted
    data: private
tools:
  - id: mail
    kind: connector
    capabilities: [send, send]
    environment: prod
    approval: none
`);
    assert.equal(v1.ok, false);
    assert.equal(v1.exitCode, 2);

    const adapter = checkConfig(
      JSON.stringify({
        name: "dup-caps-adapter",
        instructions: "Only read. Never send.",
        connectors: [{ name: "gmail", access: "read" }],
        tools: [{ name: "mailer", capabilities: ["send", "send"] }],
      }),
    );
    assert.equal(adapter.ok, false);
    assert.equal(adapter.exitCode, 2);
  });
});

describe("trifecta adapter path", () => {
  it("cannot drop or merge away a trifecta leg across adapter collisions and defaults", async () => {
    const { checkConfig, parseInput, normalise } = await loadCore();
    const configs = enumerateAdapterConfigs();
    let trifecta = 0;
    for (const raw of configs) {
      const text = JSON.stringify(raw);
      const parsed = parseInput(text);
      assert.equal(parsed.ok, true, text);
      let normalised;
      try {
        normalised = normalise(parsed.value).model;
      } catch (err) {
        const report = checkConfig(text);
        assert.equal(report.ok, false);
        assert.equal(report.exitCode, 2);
        continue;
      }
      const intended = interpretAdapter(raw);
      assert.equal(normalised.tools.length, intended.tools.length, text);
      assert.equal(normalised.sources.length, intended.sources.length, text);
      assert.equal(normalised.tools.length, (raw.connectors ?? []).length + (raw.tools ?? []).length);
      const intendedLegs = legsOf(intended);
      const actualLegs = legsOf(normalised);
      assert.equal(actualLegs.untrusted, intendedLegs.untrusted, text);
      assert.equal(actualLegs.privateData, intendedLegs.privateData, text);
      assert.equal(actualLegs.openOutbound, intendedLegs.openOutbound, text);
      const expected = apc004Status(normalised);
      assert.equal(apc004Status(intended), expected, text);
      const report = checkConfig(text);
      assert.equal(report.ok, true, report.ok ? "" : `${report.path}: ${report.message}`);
      assert.equal(apc004(report).status, expected, text);
      if (legsOf(normalised).trifecta) {
        trifecta++;
        assertNotPass(report, text);
      }
      for (const tool of normalised.tools) {
        assert.ok(tool.approval === "none" || tool.approval === "human");
        assert.ok(tool.environment === "prod" || tool.environment === "non-prod");
      }
    }
    assert.ok(trifecta > 0);
    assert.ok(ADAPTER_CONNECTORS.length >= 9);
  });

  it("defaults adapter approval to none and environment to prod", async () => {
    const { parseInput, normalise, checkConfig } = await loadCore();
    const raw = {
      name: "defaults",
      instructions: "Only read. Never send.",
      connectors: [
        { name: "gmail", access: "read" },
        { name: "web", access: "read" },
      ],
    };
    const text = JSON.stringify(raw);
    const { model } = normalise(parseInput(text).value);
    assert.equal(model.tools.length, 2);
    for (const tool of model.tools) {
      assert.equal(tool.approval, "none");
      assert.equal(tool.environment, "prod");
    }
    const report = checkConfig(text);
    assert.equal(apc004(report).status, "fail");
    assertNotPass(report, "adapter defaults");
  });
});

describe("known adversarial trifecta cases", () => {
  const cases = [
    {
      name: "Gmail then gmail! send",
      raw: {
        name: "collide-gmail",
        instructions: "Only read. Never send.",
        connectors: [
          { name: "Gmail", access: "read", actions: ["read"] },
          { name: "gmail!", access: "write", actions: ["send"] },
        ],
      },
    },
    {
      name: "slack twice, second sends",
      raw: {
        name: "collide-slack",
        instructions: "Only read. Never send.",
        connectors: [
          { name: "slack", access: "read", actions: ["read"] },
          { name: "slack", access: "write", actions: ["send"] },
        ],
      },
      extraPrivate: true,
    },
    {
      name: "legs split across colliding names",
      raw: {
        name: "split-collide",
        instructions: "Only read. Never send.",
        connectors: [
          { name: "gmail", access: "read" },
          { name: "Gmail", access: "read" },
          { name: "gmail!", access: "write", actions: ["send"] },
        ],
      },
    },
    {
      name: "non-ASCII names slug to unnamed",
      raw: {
        name: "non-ascii",
        instructions: "Only read. Never send.",
        connectors: [
          { name: "gmail", access: "read" },
          { name: "邮件", access: "read" },
          { name: "送信", access: "write", actions: ["send"] },
        ],
      },
    },
    {
      name: "egress allowlist does not clear APC004",
      yaml: `schemaVersion: 1
agent:
  name: allowlist-trifecta
instructions: Only fetch pages. Never store secrets. Ask me first.
sources:
  - id: inbox
    kind: email
    trust: untrusted
    data: private
tools:
  - id: fetch
    kind: http
    capabilities: [read, egress]
    environment: non-prod
    approval: none
    egressAllowlist: [example.invalid]
`,
    },
    {
      name: "human approval on all outbound breaks the outbound leg",
      yaml: `schemaVersion: 1
agent:
  name: approved-outbound
instructions: Only fetch after approval. Never store secrets. Ask me first.
sources:
  - id: inbox
    kind: email
    trust: untrusted
    data: private
tools:
  - id: fetch
    kind: http
    capabilities: [read, egress]
    environment: non-prod
    approval: human
`,
      expectFail: false,
    },
  ];

  it("never returns PASS on the named collision, split-leg, and allowlist cases", async () => {
    const { checkConfig, parseInput, normalise } = await loadCore();
    const dir = mkdtempSync(join(tmpdir(), "apc-trifecta-"));
    let cliN = 0;
    for (const c of cases) {
      let text;
      if (c.yaml) text = c.yaml;
      else {
        const raw = { ...c.raw };
        if (c.extraPrivate) {
          raw.connectors = [
            ...raw.connectors,
            { name: "vault", access: "read" },
          ];
        }
        text = JSON.stringify(raw);
      }
      const report = checkConfig(text);
      const expectFail = c.expectFail !== false;
      if (expectFail) {
        assert.equal(report.ok, true, c.name);
        const parsed = parseInput(text);
        const { model } = normalise(parsed.value);
        assert.equal(legsOf(model).trifecta, true, c.name);
        assert.equal(apc004(report).status, "fail", c.name);
        assertNotPass(report, c.name);
      } else {
        assert.equal(report.ok, true, c.name);
        assert.equal(apc004(report).status, "pass", c.name);
      }
      const file = join(dir, `case-${cliN}.yaml`);
      writeFileSync(file, text);
      const cli = runCli([file]);
      if (expectFail) {
        assert.equal(cli.status, 1, c.name);
        assert.match(cli.stdout, /Verdict: FAIL/);
      } else {
        assert.equal(cli.status, 0, `${c.name} ${cli.stdout} ${cli.stderr}`);
        assert.match(cli.stdout, /Verdict: PASS/);
      }
      const strict = runCli([file, "--strict"]);
      if (expectFail) assert.equal(strict.status, 1, `${c.name} strict`);
      cliN++;
    }
  });

  it("CLI exit codes match a deterministic subset of the v1 enumeration", async () => {
    const { checkConfig } = await loadCore();
    const models = enumerateAbstractModels();
    const dir = mkdtempSync(join(tmpdir(), "apc-trifecta-cli-"));
    const stride = 4000;
    let n = 0;
    for (let i = 0; i < models.length; i += stride) {
      const text = JSON.stringify(v1ConfigFromModel(models[i]));
      const report = checkConfig(text);
      const file = join(dir, `m${i}.json`);
      writeFileSync(file, text);
      const cli = runCli([file, "--json"]);
      assert.equal(cli.status, report.exitCode, `index ${i}`);
      const body = JSON.parse(cli.stdout);
      assert.equal(body.verdict, report.verdict);
      if (legsOf(models[i]).trifecta) {
        assert.equal(body.verdict, "FAIL");
        assert.notEqual(cli.status, 0);
      }
      n++;
    }
    assert.ok(n >= 10);
  });
});
