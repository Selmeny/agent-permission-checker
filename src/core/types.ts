export const TOOL_NAME = "agent-permission-checker";
export const TOOL_VERSION = "0.1.0";
export const SCHEMA_VERSION = 1;
export const MAX_INPUT_BYTES = 256 * 1024;
/** Each mapping or sequence increases nesting by 1. Depth 20 is allowed; 21 is rejected. */
export const MAX_DEPTH = 20;
export const MAX_INSTRUCTIONS = 20_000;
export const MAX_NAME = 80;
export const MAX_DESCRIPTION = 500;

export const SOURCE_KINDS = ["email", "web", "files", "chat", "calendar", "issues", "other"] as const;
export const TOOL_KINDS = ["connector", "mcp", "builtin", "shell", "http", "vault", "other"] as const;
export const TRUST_LEVELS = ["trusted", "internal", "untrusted"] as const;
export const DATA_CLASSES = ["public", "internal", "private", "secret"] as const;
export const CAPABILITIES = ["read", "write", "send", "delete", "exec", "egress", "secrets"] as const;
export const ENVIRONMENTS = ["prod", "non-prod"] as const;
export const APPROVALS = ["none", "human"] as const;

export type SourceKind = (typeof SOURCE_KINDS)[number];
export type ToolKind = (typeof TOOL_KINDS)[number];
export type Trust = (typeof TRUST_LEVELS)[number];
export type DataClass = (typeof DATA_CLASSES)[number];
export type Capability = (typeof CAPABILITIES)[number];
export type Environment = (typeof ENVIRONMENTS)[number];
export type Approval = (typeof APPROVALS)[number];

export type RuleStatus = "pass" | "warn" | "fail" | "n/a";
export type Verdict = "PASS" | "FAIL";

export interface AgentInfo {
  name: string;
  description?: string;
}

export interface Source {
  id: string;
  kind: SourceKind;
  trust: Trust;
  data: DataClass;
}

export interface Tool {
  id: string;
  kind: ToolKind;
  capabilities: Capability[];
  environment: Environment;
  data: DataClass;
  approval: Approval;
  egressAllowlist: string[];
}

export interface Limits {
  spend?: boolean;
  rate?: boolean;
}

export interface AgentModel {
  schemaVersion: 1;
  agent: AgentInfo;
  instructions: string;
  sources: Source[];
  tools: Tool[];
  limits?: Limits;
}

export interface RuleResult {
  id: string;
  title: string;
  status: RuleStatus;
  severity: "fail" | "warn";
  owasp: string[];
  evidence: string[];
  reason: string;
  fix: string;
}

export interface Summary {
  fail: number;
  warn: number;
  pass: number;
  na: number;
}

export interface CheckSuccess {
  ok: true;
  tool: string;
  version: string;
  schemaVersion: 1;
  agent: string;
  verdict: Verdict;
  exitCode: 0 | 1;
  summary: Summary;
  results: RuleResult[];
  adapterWarnings: string[];
  inputFile?: string;
}

export interface CheckFailure {
  ok: false;
  exitCode: 2;
  path: string;
  message: string;
}

export type CheckOutcome = CheckSuccess | CheckFailure;

export interface CheckOptions {
  strict?: boolean;
  inputFile?: string;
}

export interface Rule {
  id: string;
  severity: "fail" | "warn";
  title: string;
  owasp: string[];
  check(model: AgentModel): Omit<RuleResult, "id" | "title" | "severity" | "owasp">;
}
