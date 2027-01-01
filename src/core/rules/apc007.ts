import type { Rule } from "../types.js";
import { MITIGATION_NOTE, pass, result, toolsWith } from "./common.js";

export const apc007: Rule = {
  id: "APC007",
  severity: "warn",
  title: "Unrestricted unapproved egress",
  owasp: ["LLM02", "LLM06"],
  check(model) {
    const egress = toolsWith(model, "egress");
    const open = egress.filter((t) => t.approval === "none" && t.egressAllowlist.length === 0);
    if (open.length > 0) {
      return result(
        "warn",
        open.map((t) => `${t.id}: egress, no allowlist, approval none`),
        "Unrestricted egress is an exfiltration path and a way to reach internal services.",
        "Add an allowlist of hosts, or require approval.",
      );
    }
    if (egress.length > 0) {
      const mitigated = egress.every((t) => t.approval === "human");
      return pass(
        mitigated
          ? `Egress is present; ${MITIGATION_NOTE}.`
          : "Egress is present and restricted by an allowlist or approval.",
        egress.map((t) =>
          t.approval === "human"
            ? `${t.id}: egress, approval human`
            : `${t.id}: egress, allowlist ${t.egressAllowlist.join(",")}`,
        ),
      );
    }
    return pass("No egress capability.");
  },
};
