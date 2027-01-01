import { sanitizeOutput } from "../escape.js";
import type { CheckSuccess, RuleResult } from "../types.js";

const HELP_BASE = "https://github.com/Selmeny/agent-permission-checker#";

export function encodeArtifactUri(path: string): string {
  if (path === "stdin") return path;
  return path
    .split(/[/\\]/)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

export function renderSarif(report: CheckSuccess): string {
  const uri = encodeArtifactUri(report.inputFile ?? "stdin");
  const rules = report.results.map((r) => ({
    id: r.id,
    name: r.id,
    shortDescription: { text: r.title },
    fullDescription: { text: r.reason },
    help: { text: r.fix },
    helpUri: `${HELP_BASE}${r.id.toLowerCase()}`,
    defaultConfiguration: {
      level: r.severity === "fail" ? "error" : "warning",
    },
    properties: { owasp: r.owasp },
  }));

  const results = report.results
    .filter((r) => r.status === "fail" || r.status === "warn")
    .map((r) => sarifResult(r, uri));

  const doc = {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: report.tool,
            version: report.version,
            informationUri: "https://github.com/Selmeny/agent-permission-checker",
            rules,
          },
        },
        results,
      },
    ],
  };
  return `${JSON.stringify(doc, null, 2)}\n`;
}

function sarifResult(r: RuleResult, uri: string): Record<string, unknown> {
  const logical = r.evidence[0] ?? r.id;
  return {
    ruleId: r.id,
    level: r.status === "fail" ? "error" : "warning",
    message: { text: sanitizeOutput(`${r.reason} ${r.evidence.join("; ")}`.trim()) },
    locations: [
      {
        physicalLocation: {
          artifactLocation: { uri },
        },
        logicalLocations: [{ name: sanitizeOutput(logical), kind: "member" }],
      },
    ],
  };
}
