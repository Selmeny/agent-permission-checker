import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { loadCore, runCli } from "./helpers.mjs";

function grok(overrides) {
  return JSON.stringify({
    name: "demo-inbox-assistant",
    instructions: "Handle the demo inbox.",
    ...overrides,
  });
}

describe("adapter id collisions", () => {
  it("keeps a later Gmail tool with send+exec and fails", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig(
      grok({
        connectors: [{ name: "gmail", access: "read", actions: ["read"] }],
        tools: [{ name: "Gmail", capabilities: ["send", "exec"] }],
      }),
    );
    assert.equal(report.ok, true, report.ok ? "" : report.message);
    assert.equal(report.results.find((r) => r.id === "APC001").status, "fail");
    assert.equal(report.exitCode, 1);
  });

  it("keeps a second slack connector that can send and fails", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig(
      grok({
        connectors: [
          { name: "slack", access: "read", actions: ["read"] },
          { name: "slack", access: "write", actions: ["send"] },
        ],
      }),
    );
    assert.equal(report.ok, true, report.ok ? "" : report.message);
    assert.equal(report.results.find((r) => r.id === "APC001").status, "fail");
    assert.equal(report.exitCode, 1);
  });

  it("keeps gmail! after Gmail and fails", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig(
      grok({
        connectors: [
          { name: "Gmail", access: "read", actions: ["read"] },
          { name: "gmail!", access: "write", actions: ["send"] },
        ],
      }),
    );
    assert.equal(report.ok, true, report.ok ? "" : report.message);
    assert.equal(report.results.find((r) => r.id === "APC001").status, "fail");
    assert.equal(report.exitCode, 1);
  });

  it("keeps distinct non-ASCII connector names and fails when the later one sends", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig(
      grok({
        connectors: [
          { name: "gmail", access: "read", actions: ["read"] },
          { name: "邮件", access: "read", actions: ["read"] },
          { name: "送信", access: "write", actions: ["send"] },
        ],
      }),
    );
    assert.equal(report.ok, true, report.ok ? "" : report.message);
    const apc001 = report.results.find((r) => r.id === "APC001");
    assert.equal(apc001.status, "fail");
    assert.equal(apc001.evidence.some((e) => e.includes("unnamed")), true);
    assert.equal(report.exitCode, 1);
  });
});

describe("parser review fixes", () => {
  it("allows & and * inside quoted scalars", async () => {
    const { parseInput } = await loadCore();
    const amp = parseInput(
      'schemaVersion: 1\nagent:\n  name: "Use &foo here"\ninstructions: Only read.\nsources: []\ntools: []\n',
    );
    assert.equal(amp.ok, true, amp.ok ? "" : amp.message);
    assert.equal(amp.value.agent.name, "Use &foo here");
    const star = parseInput(
      "schemaVersion: 1\nagent:\n  name: '*bold*'\ninstructions: Only read.\nsources: []\ntools: []\n",
    );
    assert.equal(star.ok, true, star.ok ? "" : star.message);
    assert.equal(star.value.agent.name, "*bold*");
    const escaped = parseInput(
      'schemaVersion: 1\nagent:\n  name: "Use \\"&foo\\" here"\ninstructions: Only read.\nsources: []\ntools: []\n',
    );
    assert.equal(escaped.ok, true, escaped.ok ? "" : escaped.message);
  });

  it("still rejects real anchors and aliases", async () => {
    const { parseInput } = await loadCore();
    const anchor = parseInput("schemaVersion: 1\nagent: &a\n  name: a\ninstructions: x\nsources: []\ntools: []\n");
    assert.equal(anchor.ok, false);
    assert.match(anchor.message, /anchor/i);
    const alias = parseInput("schemaVersion: 1\nagent:\n  name: *a\ninstructions: x\nsources: []\ntools: []\n");
    assert.equal(alias.ok, false);
    assert.match(alias.message, /alias/i);
  });

  it("strips a leading BOM in JSON", async () => {
    const { parseJson, parseInput, checkConfig } = await loadCore();
    const body =
      '{"schemaVersion":1,"agent":{"name":"bom-bot"},"instructions":"Only read.","sources":[],"tools":[]}';
    const parsed = parseJson(`\uFEFF${body}`);
    assert.equal(parsed.agent.name, "bom-bot");
    const input = parseInput(`\uFEFF${body}`);
    assert.equal(input.ok, true);
    const report = checkConfig(`\uFEFF${body}`);
    assert.equal(report.ok, true, report.ok ? "" : report.message);
  });

  it("JSON and YAML share the depth limit of 20", async () => {
    const { parseJson, parseYaml } = await loadCore();
    const nestJson = (n) => {
      let s = "1";
      for (let i = 0; i < n; i++) s = `{"k":${s}}`;
      return s;
    };
    const nestYaml = (n) => {
      const lines = [];
      for (let i = 0; i < n - 1; i++) lines.push(`${"  ".repeat(i)}k:`);
      lines.push(`${"  ".repeat(n - 1)}k: 1`);
      return `${lines.join("\n")}\n`;
    };
    parseJson(nestJson(20));
    parseYaml(nestYaml(20));
    assert.throws(() => parseJson(nestJson(21)), /deeper than 20/);
    assert.throws(() => parseYaml(nestYaml(21)), /deeper than 20/);
  });

  it("truncates long key names in error paths and messages", async () => {
    const { checkConfig } = await loadCore();
    const long = `k${"x".repeat(200_000)}`;
    const yaml = `schemaVersion: 1\nagent:\n  name: a\ninstructions: Only read.\nsources: []\ntools: []\n${long}: true\n`;
    const report = checkConfig(yaml);
    assert.equal(report.ok, false);
    assert.ok(report.path.length <= 83, `path length ${report.path.length}`);
    assert.ok(report.message.length < 200, report.message);
    assert.match(report.message, /\.\.\./);
    assert.equal(report.path.includes("x".repeat(100)), false);
  });
});

describe("SARIF URI encoding", () => {
  it("percent-encodes spaces and U+202E in artifactLocation.uri", async () => {
    const { checkConfig, renderSarif } = await loadCore();
    const report = checkConfig(
      "schemaVersion: 1\nagent:\n  name: a\ninstructions: Auto-send replies.\nsources: []\ntools: []\nlimits:\n  spend: false\n  rate: true\n",
      { inputFile: "dir/bot \u202Ename.yaml" },
    );
    assert.equal(report.ok, true, report.ok ? "" : report.message);
    const sarif = JSON.parse(renderSarif(report));
    const uri = sarif.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri;
    assert.equal(uri.includes("\u202E"), false);
    assert.equal(uri.includes(" "), false);
    assert.match(uri, /%20/);
    assert.match(uri, /%E2%80%AE/i);

    const dir = mkdtempSync(join(tmpdir(), "apc-"));
    const file = join(dir, "bot \u202Ename.yaml");
    writeFileSync(
      file,
      "schemaVersion: 1\nagent:\n  name: a\ninstructions: Auto-send replies.\nsources: []\ntools: []\nlimits:\n  spend: false\n  rate: true\n",
    );
    const cli = runCli([file, "--sarif"]);
    const doc = JSON.parse(cli.stdout);
    const cliUri = doc.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri;
    assert.equal(cliUri.includes("\u202E"), false);
    assert.match(cliUri, /%20/);
    assert.match(cliUri, /%E2%80%AE/i);
  });
});

describe("mutant killers", () => {
  it("APC001 passes when send is unapproved but no source is untrusted", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig(`schemaVersion: 1
agent:
  name: trusted-send
instructions: Only send drafts. Never post publicly. Ask me first.
sources:
  - id: docs
    kind: files
    trust: trusted
    data: internal
tools:
  - id: mail
    kind: connector
    capabilities: [send]
    environment: non-prod
    approval: none
limits:
  spend: true
  rate: true
`);
    assert.equal(report.ok, true, report.ok ? "" : report.message);
    assert.equal(report.results.find((r) => r.id === "APC001").status, "pass");
  });

  it("APC010 is n/a when limits are absent", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig(`schemaVersion: 1
agent:
  name: no-limits
instructions: Only read. Never write.
sources: []
tools: []
`);
    assert.equal(report.ok, true, report.ok ? "" : report.message);
    assert.equal(report.results.find((r) => r.id === "APC010").status, "n/a");
  });

  it("APC004 passes with the human-approval mitigation note", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig(`schemaVersion: 1
agent:
  name: trifecta-approved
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
limits:
  spend: true
  rate: true
`);
    assert.equal(report.ok, true, report.ok ? "" : report.message);
    const rule = report.results.find((r) => r.id === "APC004");
    assert.equal(rule.status, "pass");
    assert.match(rule.reason, /mitigated by human approval/);
  });

  it("rejects duplicate capabilities", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig(`schemaVersion: 1
agent:
  name: dup-caps
instructions: Only read.
sources: []
tools:
  - id: mail
    kind: connector
    capabilities: [read, read]
    environment: prod
    approval: none
`);
    assert.equal(report.ok, false);
    assert.equal(report.exitCode, 2);
    assert.match(`${report.path} ${report.message}`, /duplicate capability/);
  });

  it("adapter defaults approval to none and environment to prod", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig(
      grok({
        connectors: [{ name: "gmail", access: "write", actions: ["send", "write"] }],
      }),
    );
    assert.equal(report.ok, true, report.ok ? "" : report.message);
    assert.equal(report.results.find((r) => r.id === "APC001").status, "fail");
    assert.equal(report.results.find((r) => r.id === "APC003").status, "fail");
    assert.equal(report.exitCode, 1);
  });
});
