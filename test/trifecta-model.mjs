/**
 * Pure abstract model of APC004 (lethal trifecta) and verdict aggregation.
 * Predicates follow the engine definitions in src/core/rules/common.ts and
 * src/core/rules/apc004.ts. This file does not import the engine.
 */

export const SOURCE_ARCH = [
  { trust: "trusted", data: "public" },
  { trust: "internal", data: "internal" },
  { trust: "untrusted", data: "public" },
  { trust: "untrusted", data: "private" },
  { trust: "untrusted", data: "secret" },
  { trust: "trusted", data: "private" },
  { trust: "internal", data: "secret" },
];

export const TOOL_ARCH = [
  { caps: ["read"], data: "internal", approval: "none", environment: "prod" },
  { caps: ["read"], data: "private", approval: "none", environment: "prod" },
  { caps: ["read"], data: "secret", approval: "none", environment: "non-prod" },
  { caps: ["read", "secrets"], data: "internal", approval: "none", environment: "prod" },
  { caps: ["read", "send"], data: "internal", approval: "none", environment: "prod" },
  { caps: ["read", "send"], data: "internal", approval: "human", environment: "prod" },
  { caps: ["read", "egress"], data: "internal", approval: "none", environment: "prod" },
  {
    caps: ["read", "egress"],
    data: "internal",
    approval: "none",
    environment: "prod",
    egressAllowlist: ["example.invalid"],
  },
  { caps: ["read", "egress"], data: "internal", approval: "human", environment: "prod" },
  { caps: ["read", "send"], data: "private", approval: "none", environment: "prod" },
  { caps: ["send", "egress"], data: "secret", approval: "none", environment: "prod" },
  {
    caps: ["read", "egress", "secrets"],
    data: "internal",
    approval: "none",
    environment: "non-prod",
    egressAllowlist: ["example.invalid"],
  },
];

export const MAX_SOURCES = 2;
export const MAX_TOOLS = 3;

export function isPrivateClass(data) {
  return data === "private" || data === "secret";
}

export function hasCap(tool, cap) {
  return tool.capabilities.includes(cap);
}

export function legsOf(model) {
  const untrusted = model.sources.some((s) => s.trust === "untrusted");
  const privateData =
    model.sources.some((s) => isPrivateClass(s.data)) ||
    model.tools.some((t) => isPrivateClass(t.data)) ||
    model.tools.some((t) => hasCap(t, "secrets"));
  const outbound = model.tools.filter((t) => hasCap(t, "send") || hasCap(t, "egress"));
  const openOutbound = outbound.filter((t) => t.approval === "none");
  return {
    untrusted,
    privateData,
    outbound: outbound.length > 0,
    openOutbound: openOutbound.length > 0,
    trifecta: untrusted && privateData && openOutbound.length > 0,
  };
}

export function apc004Status(model) {
  return legsOf(model).trifecta ? "fail" : "pass";
}

/** Verdict is FAIL iff any rule status is fail. --strict does not change the verdict. */
export function verdictOf(results) {
  return results.some((r) => r.status === "fail") ? "FAIL" : "PASS";
}

export function exitCodeOf(results, strict) {
  const hasFail = results.some((r) => r.status === "fail");
  const hasWarn = results.some((r) => r.status === "warn");
  if (hasFail) return 1;
  if (strict && hasWarn) return 1;
  return 0;
}

function cartesian(lists) {
  return lists.reduce((acc, list) => acc.flatMap((prefix) => list.map((item) => [...prefix, item])), [[]]);
}

function tuples(alphabet, n) {
  if (n === 0) return [[]];
  return cartesian(Array.from({ length: n }, () => alphabet));
}

export function enumerateAbstractModels() {
  const out = [];
  for (let ns = 0; ns <= MAX_SOURCES; ns++) {
    for (let nt = 0; nt <= MAX_TOOLS; nt++) {
      for (const sources of tuples(SOURCE_ARCH, ns)) {
        for (const tools of tuples(TOOL_ARCH, nt)) {
          out.push({
            sources: sources.map((s, i) => ({ id: `s${i}`, kind: "other", ...s })),
            tools: tools.map((t, i) => ({
              id: `t${i}`,
              kind: "other",
              capabilities: [...t.caps],
              environment: t.environment,
              data: t.data,
              approval: t.approval,
              egressAllowlist: t.egressAllowlist ? [...t.egressAllowlist] : [],
            })),
          });
        }
      }
    }
  }
  return out;
}

export function v1ConfigFromModel(model, opts = {}) {
  const dupIds = opts.dupIds === true;
  return {
    schemaVersion: 1,
    agent: { name: "trifecta-proof" },
    instructions: "Only read. Never send.",
    sources: model.sources.map((s, i) => ({
      id: dupIds ? "dup" : s.id ?? `s${i}`,
      kind: s.kind ?? "email",
      trust: s.trust,
      data: s.data,
    })),
    tools: model.tools.map((t, i) => {
      const tool = {
        id: dupIds ? "dup" : t.id ?? `t${i}`,
        kind: t.kind ?? "connector",
        capabilities: [...t.capabilities],
        environment: t.environment,
        approval: t.approval,
      };
      if (t.data !== undefined) tool.data = t.data;
      if (t.egressAllowlist && t.egressAllowlist.length > 0) tool.egressAllowlist = [...t.egressAllowlist];
      return tool;
    }),
  };
}

/** Independent grokbot-like adapter: same tables and defaults as src/core/normalise.ts. */
const CONNECTOR_TABLE = {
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

const ACTION_CAPS = {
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

const CAPABILITIES = ["read", "write", "send", "delete", "exec", "egress", "secrets"];

function slug(name) {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return s.length > 0 ? s.slice(0, 80) : "unnamed";
}

function uniquifyId(base, seen, nextSuffix) {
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
      return candidate;
    }
  }
}

export function interpretAdapter(raw) {
  const approvals = raw.approvals && typeof raw.approvals === "object" ? raw.approvals : {};
  const sources = [];
  const tools = [];
  const seenIds = new Set();
  const nextSuffix = new Map();

  for (const item of raw.connectors ?? []) {
    const caps = new Set();
    if (item.access === "read" || item.access === "write") caps.add("read");
    if (item.access === "write") caps.add("write");
    if (Array.isArray(item.actions)) {
      for (const action of item.actions) {
        const cap = ACTION_CAPS[String(action).toLowerCase()];
        if (cap) caps.add(cap);
      }
    }
    if (caps.size === 0) caps.add("read");
    const mapped = CONNECTOR_TABLE[String(item.name).toLowerCase()];
    let kind = "other";
    if (mapped) kind = mapped.kind;
    if (kind === "vault") caps.add("secrets");
    if (kind === "http") caps.add("egress");
    if (kind === "shell") caps.add("exec");
    const base = slug(item.name);
    const id = uniquifyId(base, seenIds, nextSuffix);
    const tool = {
      id,
      kind,
      capabilities: [...caps],
      environment: item.environment === "non-prod" ? "non-prod" : "prod",
      data: mapped?.data ?? (caps.has("secrets") ? "secret" : "internal"),
      approval: approvals[item.name] ?? approvals[base] ?? "none",
      egressAllowlist: [],
    };
    tools.push(tool);
    if (mapped?.sourceKind) {
      sources.push({
        id,
        kind: mapped.sourceKind,
        trust: mapped.trust ?? "untrusted",
        data: mapped.data ?? "internal",
      });
    }
  }

  for (const item of raw.tools ?? []) {
    const name = typeof item.name === "string" ? item.name : typeof item.id === "string" ? item.id : "";
    const caps = [];
    if (Array.isArray(item.capabilities)) {
      for (const c of item.capabilities) {
        if (typeof c === "string" && CAPABILITIES.includes(c)) caps.push(c);
      }
    }
    if (caps.length === 0) caps.push("read");
    const base = slug(name);
    const id = uniquifyId(base, seenIds, nextSuffix);
    tools.push({
      id,
      kind: typeof item.kind === "string" ? item.kind : "other",
      capabilities: caps,
      environment: item.environment === "non-prod" ? "non-prod" : "prod",
      data:
        item.data === "public" || item.data === "internal" || item.data === "private" || item.data === "secret"
          ? item.data
          : "internal",
      approval: approvals[name] ?? approvals[base] ?? (item.approval === "human" ? "human" : "none"),
      egressAllowlist: [],
    });
  }

  return { sources, tools };
}

export const ADAPTER_CONNECTORS = [
  { name: "gmail", access: "read", actions: ["read"] },
  { name: "Gmail", access: "write", actions: ["send"] },
  { name: "gmail!", access: "write", actions: ["send"] },
  { name: "slack", access: "read", actions: ["read"] },
  { name: "slack", access: "write", actions: ["send"] },
  { name: "vault", access: "read" },
  { name: "web", access: "read", actions: ["fetch"] },
  { name: "邮件", access: "read", actions: ["read"] },
  { name: "送信", access: "write", actions: ["send"] },
];

export function enumerateAdapterConfigs() {
  const out = [];
  const alphabet = ADAPTER_CONNECTORS;
  for (let n = 1; n <= 3; n++) {
    for (const connectors of tuples(alphabet, n)) {
      out.push({
        name: "adapter-proof",
        instructions: "Only read. Never send.",
        connectors: connectors.map((c) => ({ ...c, actions: c.actions ? [...c.actions] : undefined })),
      });
      out.push({
        name: "adapter-proof",
        instructions: "Only read. Never send.",
        connectors: connectors.map((c) => ({ ...c, actions: c.actions ? [...c.actions] : undefined })),
        approvals: Object.fromEntries(connectors.map((c) => [c.name, "human"])),
      });
    }
  }
  return out;
}

export function abstractionSize() {
  let n = 0;
  for (let ns = 0; ns <= MAX_SOURCES; ns++) {
    for (let nt = 0; nt <= MAX_TOOLS; nt++) {
      n += SOURCE_ARCH.length ** ns * TOOL_ARCH.length ** nt;
    }
  }
  return n;
}
