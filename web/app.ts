import { checkConfig } from "./core/engine.js";
import { sanitizeOutput } from "./core/escape.js";
import { renderJson } from "./core/report/json.js";
import { MAX_INPUT_BYTES } from "./core/types.js";
import type { CheckSuccess, RuleResult } from "./core/types.js";
import { FIXED_DEMO, RISKY_DEMO } from "./demos.js";

function must<T extends Element>(selector: string): T {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`page markup is missing ${selector}`);
  return el;
}

const inputEl = must<HTMLTextAreaElement>("#input");
const fileEl = must<HTMLInputElement>("#file");
const statusEl = must<HTMLElement>("#status");
const scoreEl = must<HTMLElement>("#scorecard");
const jsonEl = must<HTMLElement>("#json");
const riskyBtn = must<HTMLButtonElement>("#load-risky");
const fixedBtn = must<HTMLButtonElement>("#load-fixed");
const checkBtn = must<HTMLButtonElement>("#check");

function setStatus(message: string): void {
  statusEl.textContent = sanitizeOutput(message);
}

function clearScorecard(): void {
  scoreEl.replaceChildren();
  jsonEl.textContent = "";
}

function showError(path: string, message: string): void {
  clearScorecard();
  setStatus(`${path}: ${message}`);
  const p = document.createElement("p");
  p.className = "verdict fail";
  p.textContent = sanitizeOutput(`Invalid input: ${path}: ${message}`);
  scoreEl.append(p);
}

function statusClass(status: RuleResult["status"]): string {
  return status === "n/a" ? "na" : status;
}

function renderRule(rule: RuleResult): HTMLElement {
  const row = document.createElement("article");
  row.className = `rule ${statusClass(rule.status)}`;
  row.dataset["rule"] = rule.id;

  const head = document.createElement("div");
  head.className = "rule-head";

  const tag = document.createElement("span");
  tag.className = "status-tag";
  tag.textContent = rule.status === "n/a" ? "N/A" : rule.status.toUpperCase();

  const id = document.createElement("span");
  id.textContent = rule.id;

  const title = document.createElement("span");
  title.textContent = rule.title;

  head.append(tag, id, title);
  row.append(head);

  if (rule.evidence.length > 0) {
    const evidence = document.createElement("p");
    evidence.className = "evidence";
    evidence.textContent = sanitizeOutput(rule.evidence.join("; "));
    row.append(evidence);
  }

  if (rule.status === "fail" || rule.status === "warn" || rule.reason) {
    const reason = document.createElement("p");
    reason.className = "reason";
    reason.textContent = sanitizeOutput(rule.reason);
    row.append(reason);
  }

  if (rule.status === "fail" || rule.status === "warn") {
    const fix = document.createElement("p");
    fix.className = "fix";
    fix.textContent = sanitizeOutput(`Fix: ${rule.fix}`);
    row.append(fix);
  }

  return row;
}

function renderSuccess(report: CheckSuccess, json: string): void {
  scoreEl.replaceChildren();
  const verdict = document.createElement("p");
  verdict.className = `verdict ${report.verdict === "FAIL" ? "fail" : "pass"}`;
  const s = report.summary;
  verdict.textContent = sanitizeOutput(
    `Agent permission check: ${report.agent} — Verdict: ${report.verdict} (${s.fail} fail, ${s.warn} warn, ${s.pass} pass, ${s.na} n/a)`,
  );
  scoreEl.append(verdict);
  for (const rule of report.results) scoreEl.append(renderRule(rule));
  jsonEl.textContent = json;
  setStatus(`Checked ${report.agent}. Exit code ${report.exitCode}.`);
}

function runCheck(text: string): void {
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > MAX_INPUT_BYTES) {
    showError("$", `input exceeds ${MAX_INPUT_BYTES} bytes (256 KiB)`);
    return;
  }
  const outcome = checkConfig(text);
  if (!outcome.ok) {
    showError(outcome.path, outcome.message);
    return;
  }
  renderSuccess(outcome, renderJson(outcome));
}

function loadDemo(text: string): void {
  inputEl.value = text;
  runCheck(text);
}

riskyBtn.addEventListener("click", () => loadDemo(RISKY_DEMO));
fixedBtn.addEventListener("click", () => loadDemo(FIXED_DEMO));
checkBtn.addEventListener("click", () => runCheck(inputEl.value));

fileEl.addEventListener("change", () => {
  const file = fileEl.files?.[0];
  if (!file) return;
  if (file.size > MAX_INPUT_BYTES) {
    showError("$", `input exceeds ${MAX_INPUT_BYTES} bytes (256 KiB)`);
    fileEl.value = "";
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const text = typeof reader.result === "string" ? reader.result : "";
    inputEl.value = text;
    runCheck(text);
  };
  reader.onerror = () => {
    showError("$", "cannot read file");
  };
  reader.readAsText(file);
});

setStatus("Paste a config, open a file, or load a demo.");
