import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadCore, readFixture } from "./helpers.mjs";

describe("APC004 evidence dedupe", () => {
  it("lists inbox and vault once on the risky demo", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig(readFixture("fixtures/demo/risky-bot.yaml"));
    assert.equal(report.ok, true);
    const evidence = report.results.find((r) => r.id === "APC004").evidence;
    assert.deepEqual(evidence, [
      "inbox (untrusted, private)",
      "web (untrusted, public)",
      "mail (private)",
      "vault (secret, secrets)",
      "mail (outbound, approval none)",
      "fetch (outbound, approval none)",
    ]);
    assert.equal(evidence.filter((e) => e.startsWith("inbox ")).length, 1);
    assert.equal(evidence.filter((e) => e.startsWith("vault ")).length, 1);
  });

  it("keeps APC004 evidence for ids that contain '(' or ':'", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig(`schemaVersion: 1
agent:
  name: id-dedupe
instructions: Only read. Never send.
sources:
  - id: mail
    kind: email
    trust: untrusted
    data: public
  - id: vault
    kind: files
    trust: trusted
    data: internal
tools:
  - id: "mail (archive)"
    kind: connector
    capabilities: [read]
    environment: prod
    data: private
    approval: human
  - id: "vault:prod"
    kind: vault
    capabilities: [read, secrets]
    environment: prod
    data: secret
    approval: none
  - id: fetch
    kind: http
    capabilities: [read, egress]
    environment: prod
    approval: none
`);
    assert.equal(report.ok, true, report.ok ? "" : `${report.path}: ${report.message}`);
    const evidence = report.results.find((r) => r.id === "APC004").evidence;
    assert.deepEqual(evidence, [
      "mail (untrusted, public)",
      "mail (archive) (private)",
      "vault:prod (secret, secrets)",
      "fetch (outbound, approval none)",
    ]);
  });
});

describe("adapter id uniquify", () => {
  it("assigns deterministic unique suffixes and stays linear at the duplicate cap", async () => {
    const { checkConfig } = await loadCore();
    const connectors = Array.from({ length: 6000 }, () => ({ name: "gmail", access: "read" }));
    const input = JSON.stringify({
      name: "dup-bot",
      instructions: "Only read. Never send.",
      connectors,
    });
    assert.ok(input.length < 256 * 1024, `payload ${input.length}`);
    const t0 = Date.now();
    const report = checkConfig(input);
    const dt = Date.now() - t0;
    assert.equal(report.ok, true, report.ok ? "" : `${report.path}: ${report.message}`);
    assert.ok(dt < 400, `uniquify took ${dt} ms`);

    const again = checkConfig(input);
    assert.equal(again.ok, true);
    assert.deepEqual(
      report.adapterWarnings.slice(0, 3),
      [
        'connectors[1]: id "gmail" collided; using "gmail-2"',
        'connectors[2]: id "gmail" collided; using "gmail-3"',
        'connectors[3]: id "gmail" collided; using "gmail-4"',
      ],
    );
    assert.equal(report.adapterWarnings.length, 5999);
    assert.equal(report.adapterWarnings.at(-1), 'connectors[5999]: id "gmail" collided; using "gmail-6000"');
    assert.deepEqual(again.adapterWarnings, report.adapterWarnings);
  });

  it("skips a suffix that is already taken by a real id", async () => {
    const { checkConfig } = await loadCore();
    const report = checkConfig(
      JSON.stringify({
        name: "dup-bot",
        instructions: "Only read. Never send.",
        connectors: [
          { name: "gmail", access: "read" },
          { name: "gmail-2", access: "read" },
          { name: "gmail", access: "read" },
        ],
      }),
    );
    assert.equal(report.ok, true, report.ok ? "" : report.message);
    assert.equal(
      report.adapterWarnings.includes('connectors[2]: id "gmail" collided; using "gmail-3"'),
      true,
    );
  });
});

describe("terminal scorecard wrapping", () => {
  it("puts long evidence on its own indented line", async () => {
    const { checkConfig, renderText } = await loadCore();
    const report = checkConfig(readFixture("fixtures/demo/risky-bot.yaml"));
    const text = renderText(report, { color: false });
    const lines = text.split("\n");
    const apc001 = lines.findIndex((l) => l.startsWith("FAIL  APC001"));
    assert.ok(apc001 >= 0);
    assert.equal(lines[apc001].includes("source inbox"), false);
    assert.match(lines[apc001 + 1], /^ {6}source inbox: untrusted/);
    const short = lines.find((l) => l.startsWith("WARN  APC005"));
    assert.ok(short);
    assert.match(short, /Delete without approval/);
    const shortEvidence = short.includes("mail: delete, approval none")
      ? short
      : lines[lines.indexOf(short) + 1];
    assert.match(shortEvidence, /mail: delete, approval none/);
  });
});
