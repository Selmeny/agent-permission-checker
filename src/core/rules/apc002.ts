import type { Rule } from "../types.js";
import { MITIGATION_NOTE, outboundTools, pass, result, toolsWith, unapproved } from "./common.js";

export const apc002: Rule = {
  id: "APC002",
  severity: "fail",
  title: "Secrets readable with unapproved outbound",
  owasp: ["LLM02"],
  check(model) {
    const secretTools = toolsWith(model, "secrets");
    const outbound = outboundTools(model);
    const open = unapproved(outbound);
    if (secretTools.length > 0 && open.length > 0) {
      return result(
        "fail",
        [
          ...secretTools.map((t) => `${t.id}: secrets`),
          ...open.map((t) => `${t.id}: ${t.capabilities.filter((c) => c === "send" || c === "egress").join("/")}, approval none`),
        ],
        "Credentials the bot can read can leave through egress or a message.",
        "Remove secret access, remove egress, or require approval and an egress allowlist.",
      );
    }
    if (secretTools.length > 0 && outbound.length > 0 && open.length === 0) {
      return pass(`Secrets and outbound are present; ${MITIGATION_NOTE}.`, [
        ...outbound.map((t) => `${t.id}: outbound, approval human`),
      ]);
    }
    return pass("No unapproved outbound channel combined with secret access.");
  },
};
