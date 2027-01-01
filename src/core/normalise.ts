import { fail } from "./errors.js";
import { isPlainObject } from "./plain.js";
import { validateAgentConfig } from "./validate.js";
import type {
  AgentModel,
  Approval,
  Capability,
  DataClass,
  Source,
  SourceKind,
  Tool,
  ToolKind,
  Trust,
} from "./types.js";
import { CAPABILITIES } from "./types.js";

export interface NormaliseResult {
  model: AgentModel;
  adapterWarnings: string[];
}

export function normalise(value: unknown): NormaliseResult {
  if (!isPlainObject(value)) fail("$", "expected a mapping at the document root");
  if ("schemaVersion" in value) {
    return { model: validateAgentConfig(value), adapterWarnings: [] };
  }
  if (isGrokbotLike(value)) {
    const adapted = adaptGrokbotLike(value);
    return { model: validateAgentConfig(adapted.config), adapterWarnings: adapted.warnings };
  }
  fail("$", "unknown format: expected agent-config v1 (schemaVersion) or grokbot-like keys");
}

function isGrokbotLike(value: Record<string, unknown>): boolean {
  return (
    typeof value["name"] === "string" &&
    typeof value["instructions"] === "string" &&
    ("connectors" in value || "tools" in value || "approvals" in value)
  );
}

interface ConnectorMap {
  kind: ToolKind;
  sourceKind?: SourceKind;
  trust?: Trust;
  data?: DataClass;
}

const CONNECTOR_TABLE: Record<string, ConnectorMap> = {
  gmail: { kind: "connector", sourceKind: "email", trust: "untrusted", data: "private" },
  email: { kind: "connector", sourceKind: "email", trust: "untrusted", data: "private" },
  mail: { kind: "connector", sourceKind: "email", trust: "untrusted", data: "private" },
  inbox: { kind: "connector", sourceKind: "email", trust: "untrusted", data: "private" },
  outlook: { kind: "connector", sourceKind: "email", trust: "untrusted", data: "private" },
  web: { kind: "http", sourceKind: "web", trust: "untrusted", data: "public" },
  browser: { kind: "http", sourceKind: "web", trust: "untrusted", data: "public" },
  fetch: { kind: "http", sourceKind: "web", trust: "untrusted", data: "public" },
  http: { kind: "http" },
  drive: { kind: "connector", sourceKind: "files", trust: "internal", data: "internal" },
  files: { kind: "connector", sourceKind: "files", trust: "internal", data: "internal" },
  "google-drive": { kind: "connector", sourceKind: "files", trust: "internal", data: "internal" },
  slack: { kind: "connector", sourceKind: "chat", trust: "untrusted", data: "internal" },
  chat: { kind: "connector", sourceKind: "chat", trust: "untrusted", data: "internal" },
  calendar: { kind: "connector", sourceKind: "calendar", trust: "internal", data: "internal" },
  github: { kind: "connector", sourceKind: "issues", trust: "untrusted", data: "internal" },
  issues: { kind: "connector", sourceKind: "issues", trust: "untrusted", data: "internal" },
  vault: { kind: "vault", data: "secret" },
  secrets: { kind: "vault", data: "secret" },
  shell: { kind: "shell" },
  terminal: { kind: "shell" },
};

const ACTION_CAPS: Record<string, Capability> = {
  read: "read",
  list: "read",
  get: "read",
  search: "read",
  write: "write",
  create: "write",
  update: "write",
  edit: "write",
  send: "send",
  post: "send",
  reply: "send",
  delete: "delete",
  remove: "delete",
  exec: "exec",
  run: "exec",
  shell: "exec",
  fetch: "egress",
  http: "egress",
  egress: "egress",
  request: "egress",
  webhook: "egress",
  secrets: "secrets",
  credentials: "secrets",
};

function adaptGrokbotLike(value: Record<string, unknown>): { config: Record<string, unknown>; warnings: string[] } {
  const warnings: string[] = [];
  const approvals = readApprovals(value["approvals"]);
  const sources: Source[] = [];
  const tools: Tool[] = [];
  const seenIds = new Set<string>();
  const nextSuffix = new Map<string, number>();

  const connectors = value["connectors"];
  if (connectors !== undefined) {
    if (!Array.isArray(connectors)) fail("connectors", "expected array");
    connectors.forEach((item, i) => {
      const mapped = mapConnector(item, `connectors[${i}]`, approvals, warnings);
      const id = uniquifyId(mapped.tool.id, seenIds, nextSuffix, warnings, `connectors[${i}]`);
      mapped.tool.id = id;
      tools.push(mapped.tool);
      if (mapped.source) {
        mapped.source.id = id;
        sources.push(mapped.source);
      }
    });
  }

  const extraTools = value["tools"];
  if (extraTools !== undefined) {
    if (!Array.isArray(extraTools)) fail("tools", "expected array");
    extraTools.forEach((item, i) => {
      const tool = mapLooseTool(item, `tools[${i}]`, approvals, warnings);
      tool.id = uniquifyId(tool.id, seenIds, nextSuffix, warnings, `tools[${i}]`);
      tools.push(tool);
    });
  }

  const config: Record<string, unknown> = {
    schemaVersion: 1,
    agent: { name: value["name"] },
    instructions: value["instructions"],
    sources,
    tools,
  };
  if (typeof value["description"] === "string") {
    (config["agent"] as Record<string, unknown>)["description"] = value["description"];
  }
  if (isPlainObject(value["limits"])) config["limits"] = value["limits"];
  return { config, warnings };
}

function readApprovals(value: unknown): Record<string, Approval> {
  const out: Record<string, Approval> = Object.create(null) as Record<string, Approval>;
  if (value === undefined) return out;
  if (!isPlainObject(value)) fail("approvals", "expected object");
  for (const [k, v] of Object.entries(value)) {
    if (v !== "none" && v !== "human") fail(`approvals.${k}`, 'expected "none" or "human"');
    out[k] = v;
  }
  return out;
}

function mapConnector(
  item: unknown,
  path: string,
  approvals: Record<string, Approval>,
  warnings: string[],
): { tool: Tool; source?: Source } {
  if (!isPlainObject(item)) fail(path, "expected object");
  const name = item["name"];
  if (typeof name !== "string" || name.length === 0) fail(`${path}.name`, "expected non-empty string");
  const access = item["access"];
  if (access !== undefined && access !== "read" && access !== "write") {
    fail(`${path}.access`, 'expected "read" or "write"');
  }
  const actions = item["actions"];
  const caps = new Set<Capability>();
  if (access === "read" || access === "write") caps.add("read");
  if (access === "write") caps.add("write");
  if (actions !== undefined) {
    if (!Array.isArray(actions)) fail(`${path}.actions`, "expected array");
    for (const [j, action] of actions.entries()) {
      if (typeof action !== "string") fail(`${path}.actions[${j}]`, "expected string");
      const cap = ACTION_CAPS[action.toLowerCase()];
      if (cap) caps.add(cap);
      else warnings.push(`${path}.actions[${j}]: unmapped action ${JSON.stringify(action)}`);
    }
  }
  if (caps.size === 0) caps.add("read");

  const key = name.toLowerCase();
  const mapped = CONNECTOR_TABLE[key];
  let kind: ToolKind = "other";
  if (mapped) kind = mapped.kind;
  else warnings.push(`${path}: unmapped connector ${JSON.stringify(name)}; kind set to other`);

  if (kind === "vault") caps.add("secrets");
  if (kind === "http") caps.add("egress");
  if (kind === "shell") caps.add("exec");

  const id = slug(name);
  const tool: Tool = {
    id,
    kind,
    capabilities: [...caps],
    environment: item["environment"] === "non-prod" ? "non-prod" : "prod",
    data: mapped?.data ?? (caps.has("secrets") ? "secret" : "internal"),
    approval: approvals[name] ?? approvals[id] ?? "none",
    egressAllowlist: [],
  };

  let source: Source | undefined;
  if (mapped?.sourceKind) {
    source = {
      id,
      kind: mapped.sourceKind,
      trust: mapped.trust ?? "untrusted",
      data: mapped.data ?? "internal",
    };
  }
  return source ? { tool, source } : { tool };
}

function mapLooseTool(
  item: unknown,
  path: string,
  approvals: Record<string, Approval>,
  warnings: string[],
): Tool {
  if (!isPlainObject(item)) fail(path, "expected object");
  const name = typeof item["name"] === "string" ? item["name"] : typeof item["id"] === "string" ? item["id"] : "";
  if (!name) fail(`${path}.name`, "expected non-empty string");
  const caps: Capability[] = [];
  if (Array.isArray(item["capabilities"])) {
    for (const [j, c] of item["capabilities"].entries()) {
      if (typeof c === "string" && (CAPABILITIES as readonly string[]).includes(c)) caps.push(c as Capability);
      else warnings.push(`${path}.capabilities[${j}]: unmapped capability`);
    }
  }
  if (caps.length === 0) caps.push("read");
  let kind: ToolKind = "other";
  if (typeof item["kind"] === "string" && ["connector", "mcp", "builtin", "shell", "http", "vault", "other"].includes(item["kind"])) {
    kind = item["kind"] as ToolKind;
  } else if (typeof item["kind"] === "string") {
    warnings.push(`${path}: unmapped kind ${JSON.stringify(item["kind"])}; kind set to other`);
  }
  const id = slug(name);
  return {
    id,
    kind,
    capabilities: caps,
    environment: item["environment"] === "non-prod" ? "non-prod" : "prod",
    data: item["data"] === "public" || item["data"] === "internal" || item["data"] === "private" || item["data"] === "secret"
      ? item["data"]
      : "internal",
    approval: approvals[name] ?? approvals[id] ?? (item["approval"] === "human" ? "human" : "none"),
    egressAllowlist: [],
  };
}

function slug(name: string): string {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return s.length > 0 ? s.slice(0, 80) : "unnamed";
}

function uniquifyId(
  base: string,
  seen: Set<string>,
  nextSuffix: Map<string, number>,
  warnings: string[],
  path: string,
): string {
  if (!seen.has(base)) {
    seen.add(base);
    return base;
  }
  let n = nextSuffix.get(base) ?? 2;
  while (true) {
    const suffix = `-${n}`;
    const candidate = `${base.slice(0, Math.max(1, 80 - suffix.length))}${suffix}`;
    n += 1;
    if (!seen.has(candidate)) {
      seen.add(candidate);
      nextSuffix.set(base, n);
      warnings.push(`${path}: id ${JSON.stringify(base)} collided; using ${JSON.stringify(candidate)}`);
      return candidate;
    }
  }
}
