import { jsonEscapeControls } from "../escape.js";
import type { CheckSuccess, RuleResult } from "../types.js";

export function renderJson(report: CheckSuccess): string {
  const body = {
    tool: report.tool,
    version: report.version,
    schemaVersion: report.schemaVersion,
    agent: report.agent,
    verdict: report.verdict,
    exitCode: report.exitCode,
    summary: {
      fail: report.summary.fail,
      warn: report.summary.warn,
      pass: report.summary.pass,
      na: report.summary.na,
    },
    results: report.results.map(serialiseResult),
  };
  return `${JSON.stringify(body, jsonReplacer, 2)}\n`;
}

function serialiseResult(r: RuleResult): Record<string, unknown> {
  return {
    id: r.id,
    title: r.title,
    status: r.status,
    severity: r.severity,
    owasp: r.owasp,
    evidence: r.evidence,
    reason: r.reason,
    fix: r.fix,
  };
}

function jsonReplacer(_key: string, value: unknown): unknown {
  if (typeof value === "string") return jsonEscapeControls(value);
  return value;
}
