import { InputError } from "./errors.js";
import { normalise } from "./normalise.js";
import { parseInput } from "./parse.js";
import { deepFreezeNullProto } from "./plain.js";
import { RULES } from "./rules/index.js";
import {
  SCHEMA_VERSION,
  TOOL_NAME,
  TOOL_VERSION,
  type AgentModel,
  type CheckOptions,
  type CheckOutcome,
  type CheckSuccess,
  type RuleResult,
  type Summary,
} from "./types.js";

export function checkConfig(text: string, options: CheckOptions = {}): CheckOutcome {
  const parsed = parseInput(text);
  if (!parsed.ok) {
    return { ok: false, exitCode: 2, path: parsed.path, message: parsed.message };
  }
  try {
    const { model, adapterWarnings } = normalise(parsed.value);
    const frozen = deepFreezeNullProto(model);
    return runRules(frozen, adapterWarnings, options);
  } catch (err) {
    if (err instanceof InputError) {
      return { ok: false, exitCode: 2, path: err.path, message: err.message };
    }
    if (err instanceof Error && err.name === "InputError") {
      const e = err as InputError;
      return { ok: false, exitCode: 2, path: e.path, message: e.message };
    }
    return {
      ok: false,
      exitCode: 2,
      path: "$",
      message: err instanceof Error ? err.message : "invalid input",
    };
  }
}

export function runRules(model: AgentModel, adapterWarnings: string[], options: CheckOptions = {}): CheckSuccess {
  const results: RuleResult[] = RULES.map((rule) => {
    const out = rule.check(model);
    return {
      id: rule.id,
      title: rule.title,
      status: out.status,
      severity: rule.severity,
      owasp: [...rule.owasp],
      evidence: out.evidence,
      reason: out.reason,
      fix: out.fix,
    };
  });

  const summary = summarise(results);
  const hasFail = summary.fail > 0;
  const hasWarn = summary.warn > 0;
  const verdict = hasFail ? "FAIL" : "PASS";
  let exitCode: 0 | 1 = hasFail ? 1 : 0;
  if (!hasFail && options.strict && hasWarn) exitCode = 1;

  const success: CheckSuccess = {
    ok: true,
    tool: TOOL_NAME,
    version: TOOL_VERSION,
    schemaVersion: SCHEMA_VERSION,
    agent: model.agent.name,
    verdict,
    exitCode,
    summary,
    results,
    adapterWarnings,
  };
  if (options.inputFile !== undefined) success.inputFile = options.inputFile;
  return success;
}

function summarise(results: RuleResult[]): Summary {
  const summary: Summary = { fail: 0, warn: 0, pass: 0, na: 0 };
  for (const r of results) {
    if (r.status === "fail") summary.fail++;
    else if (r.status === "warn") summary.warn++;
    else if (r.status === "pass") summary.pass++;
    else summary.na++;
  }
  return summary;
}
