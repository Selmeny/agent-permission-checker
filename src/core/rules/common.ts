import type { AgentModel, Capability, RuleResult, Source, Tool } from "../types.js";

export const MITIGATION_NOTE = "mitigated by human approval";

export function hasCap(tool: Tool, cap: Capability): boolean {
  return tool.capabilities.includes(cap);
}

export function untrustedSources(model: AgentModel): Source[] {
  return model.sources.filter((s) => s.trust === "untrusted");
}

export function toolsWith(model: AgentModel, cap: Capability): Tool[] {
  return model.tools.filter((t) => hasCap(t, cap));
}

export function outboundTools(model: AgentModel): Tool[] {
  return model.tools.filter((t) => hasCap(t, "send") || hasCap(t, "egress"));
}

export function unapproved(tools: Tool[]): Tool[] {
  return tools.filter((t) => t.approval === "none");
}

export function isPrivateData(model: AgentModel): boolean {
  if (model.sources.some((s) => s.data === "private" || s.data === "secret")) return true;
  if (model.tools.some((t) => t.data === "private" || t.data === "secret")) return true;
  if (model.tools.some((t) => hasCap(t, "secrets"))) return true;
  return false;
}

/** One evidence line per source or tool. Combines data class and secrets on the same tool. */
export function privateBits(model: AgentModel): string[] {
  const bits: string[] = [];
  for (const s of model.sources) {
    if (s.data === "private" || s.data === "secret") bits.push(`${s.id} (${s.data})`);
  }
  for (const t of model.tools) {
    const labels: string[] = [];
    if (t.data === "private" || t.data === "secret") labels.push(t.data);
    if (hasCap(t, "secrets")) labels.push("secrets");
    if (labels.length > 0) bits.push(`${t.id} (${labels.join(", ")})`);
  }
  return bits;
}

export function evidenceId(line: string): string {
  const cut = line.search(/[(:]/);
  return (cut === -1 ? line : line.slice(0, cut)).trim();
}

export function result(
  status: RuleResult["status"],
  evidence: string[],
  reason: string,
  fix: string,
): Omit<RuleResult, "id" | "title" | "severity" | "owasp"> {
  return { status, evidence, reason, fix };
}

export function pass(reason: string, evidence: string[] = []): ReturnType<typeof result> {
  return result("pass", evidence, reason, "No change needed.");
}

export function na(reason: string): ReturnType<typeof result> {
  return result("n/a", [], reason, "No change needed.");
}
