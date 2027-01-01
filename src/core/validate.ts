import { clipErrorText, fail, quoteKey } from "./errors.js";
import { isPlainObject } from "./plain.js";
import {
  APPROVALS,
  CAPABILITIES,
  DATA_CLASSES,
  ENVIRONMENTS,
  MAX_DESCRIPTION,
  MAX_INSTRUCTIONS,
  MAX_NAME,
  SOURCE_KINDS,
  TOOL_KINDS,
  TRUST_LEVELS,
  type AgentModel,
  type Approval,
  type Capability,
  type DataClass,
  type Environment,
  type Limits,
  type Source,
  type SourceKind,
  type Tool,
  type ToolKind,
  type Trust,
} from "./types.js";

export function validateAgentConfig(value: unknown): AgentModel {
  const root = expectObject(value, "$");
  rejectUnknown(root, ["schemaVersion", "agent", "instructions", "sources", "tools", "limits"], "$");
  if (!("schemaVersion" in root)) fail("schemaVersion", "missing required field");
  if (root["schemaVersion"] !== 1) fail("schemaVersion", "schemaVersion must be 1");

  if (!("agent" in root)) fail("agent", "missing required field");
  const agentObj = expectObject(root["agent"], "agent");
  rejectUnknown(agentObj, ["name", "description"], "agent");
  const name = expectString(agentObj["name"], "agent.name", 1, MAX_NAME);

  const agent: AgentModel["agent"] = { name };
  if ("description" in agentObj) {
    agent.description = expectString(agentObj["description"], "agent.description", 0, MAX_DESCRIPTION);
  }

  if (!("instructions" in root)) fail("instructions", "missing required field");
  const instructions = expectString(root["instructions"], "instructions", 0, MAX_INSTRUCTIONS);

  if (!("sources" in root)) fail("sources", "missing required field");
  const sources = expectArray(root["sources"], "sources").map((item, i) => validateSource(item, `sources[${i}]`));

  if (!("tools" in root)) fail("tools", "missing required field");
  const tools = expectArray(root["tools"], "tools").map((item, i) => validateTool(item, `tools[${i}]`));

  const model: AgentModel = {
    schemaVersion: 1,
    agent,
    instructions,
    sources,
    tools,
  };

  if ("limits" in root) {
    model.limits = validateLimits(root["limits"], "limits");
  }
  return model;
}

function validateSource(value: unknown, path: string): Source {
  const obj = expectObject(value, path);
  rejectUnknown(obj, ["id", "kind", "trust", "data"], path);
  return {
    id: expectString(req(obj, "id", path), `${path}.id`, 1, MAX_NAME),
    kind: expectEnum(req(obj, "kind", path), `${path}.kind`, SOURCE_KINDS) as SourceKind,
    trust: expectEnum(req(obj, "trust", path), `${path}.trust`, TRUST_LEVELS) as Trust,
    data: expectEnum(req(obj, "data", path), `${path}.data`, DATA_CLASSES) as DataClass,
  };
}

function validateTool(value: unknown, path: string): Tool {
  const obj = expectObject(value, path);
  rejectUnknown(obj, ["id", "kind", "capabilities", "environment", "data", "approval", "egressAllowlist"], path);
  const capabilities = expectArray(req(obj, "capabilities", path), `${path}.capabilities`).map((c, i) =>
    expectEnum(c, `${path}.capabilities[${i}]`, CAPABILITIES),
  ) as Capability[];
  const seen = new Set<string>();
  for (const c of capabilities) {
    if (seen.has(c)) fail(`${path}.capabilities`, `duplicate capability ${JSON.stringify(c)}`);
    seen.add(c);
  }
  const tool: Tool = {
    id: expectString(req(obj, "id", path), `${path}.id`, 1, MAX_NAME),
    kind: expectEnum(req(obj, "kind", path), `${path}.kind`, TOOL_KINDS) as ToolKind,
    capabilities,
    environment: expectEnum(req(obj, "environment", path), `${path}.environment`, ENVIRONMENTS) as Environment,
    data: "data" in obj ? (expectEnum(obj["data"], `${path}.data`, DATA_CLASSES) as DataClass) : "internal",
    approval: expectEnum(req(obj, "approval", path), `${path}.approval`, APPROVALS) as Approval,
    egressAllowlist: [],
  };
  if ("egressAllowlist" in obj) {
    tool.egressAllowlist = expectArray(obj["egressAllowlist"], `${path}.egressAllowlist`).map((h, i) =>
      expectString(h, `${path}.egressAllowlist[${i}]`, 1, 253),
    );
  }
  return tool;
}

function validateLimits(value: unknown, path: string): Limits {
  const obj = expectObject(value, path);
  rejectUnknown(obj, ["spend", "rate"], path);
  const limits: Limits = {};
  if ("spend" in obj) limits.spend = expectBoolean(obj["spend"], `${path}.spend`);
  if ("rate" in obj) limits.rate = expectBoolean(obj["rate"], `${path}.rate`);
  return limits;
}

function req(obj: Record<string, unknown>, key: string, path: string): unknown {
  if (!(key in obj)) fail(`${path}.${key}`, "missing required field");
  return obj[key];
}

function expectObject(value: unknown, path: string): Record<string, unknown> {
  if (!isPlainObject(value)) fail(path, "expected object");
  return value;
}

function expectArray(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) fail(path, "expected array");
  return value;
}

function expectString(value: unknown, path: string, min: number, max: number): string {
  if (typeof value !== "string") fail(path, "expected string");
  if (value.length < min) fail(path, min === 1 ? "must be a non-empty string" : `shorter than ${min}`);
  if (value.length > max) fail(path, `longer than ${max} characters`);
  return value;
}

function expectBoolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") fail(path, "expected boolean");
  return value;
}

function expectEnum(value: unknown, path: string, allowed: readonly string[]): string {
  if (typeof value !== "string" || !allowed.includes(value)) {
    fail(path, `expected one of: ${allowed.join(", ")}`);
  }
  return value;
}

function rejectUnknown(obj: Record<string, unknown>, allowed: string[], path: string): void {
  const allow = new Set(allowed);
  for (const key of Object.keys(obj)) {
    if (!allow.has(key)) {
      const clipped = clipErrorText(key);
      const p = path === "$" ? clipped : `${path}.${clipped}`;
      fail(p, `unknown key ${quoteKey(key)}`);
    }
  }
}
