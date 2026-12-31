import { sanitizeOutput } from "../escape.js";
import type { CheckSuccess, RuleResult } from "../types.js";

export interface TextOptions {
  verbose?: boolean;
  color?: boolean;
}

const RESET = "\u001B[0m";
const RED = "\u001B[31m";
const YELLOW = "\u001B[33m";
const GREEN = "\u001B[32m";
const DIM = "\u001B[2m";
const BOLD = "\u001B[1m";

export function renderText(report: CheckSuccess, options: TextOptions = {}): string {
  const color = options.color === true;
  const lines: string[] = [];
  lines.push(`Agent permission check: ${sanitizeOutput(report.agent)}`);
  lines.push("");

  for (const r of report.results) {
    lines.push(formatRuleLine(r, color));
    if (r.status === "fail" || r.status === "warn") {
      if (options.verbose) {
        lines.push(`      Reason: ${sanitizeOutput(r.reason)}`);
      }
      lines.push(`      Fix: ${sanitizeOutput(r.fix)}`);
    } else if (options.verbose && r.reason) {
      lines.push(`      ${sanitizeOutput(r.reason)}`);
    }
  }

  lines.push("");
  const s = report.summary;
  const verdict = `Verdict: ${report.verdict} (${s.fail} fail, ${s.warn} warn, ${s.pass} pass, ${s.na} n/a)`;
  if (color) {
    const painted = report.verdict === "FAIL" ? `${BOLD}${RED}${verdict}${RESET}` : `${BOLD}${GREEN}${verdict}${RESET}`;
    lines.push(painted);
  } else {
    lines.push(verdict);
  }
  return `${lines.join("\n")}\n`;
}

function formatRuleLine(r: RuleResult, color: boolean): string {
  const status = r.status === "n/a" ? "N/A " : r.status.toUpperCase().padEnd(4, " ");
  const title = r.title.padEnd(42, " ");
  const evidence = r.evidence.length > 0 ? sanitizeOutput(r.evidence.join("; ")) : "";
  const plain = `${status}  ${r.id}  ${title}${evidence}`.trimEnd();
  if (!color) return plain;
  return `${paintStatus(r.status)}${plain}${RESET}`;
}

function paintStatus(status: RuleResult["status"]): string {
  if (status === "fail") return `${BOLD}${RED}`;
  if (status === "warn") return YELLOW;
  if (status === "pass") return GREEN;
  return DIM;
}

export function summaryLine(report: CheckSuccess): string {
  const s = report.summary;
  return `Verdict: ${report.verdict} (${s.fail} fail, ${s.warn} warn, ${s.pass} pass, ${s.na} n/a)`;
}
