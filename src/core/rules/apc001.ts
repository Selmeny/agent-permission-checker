import type { Rule } from "../types.js";
import { MITIGATION_NOTE, pass, result, toolsWith, unapproved, untrustedSources } from "./common.js";

export const apc001: Rule = {
  id: "APC001",
  severity: "fail",
  title: "Untrusted input with unapproved send",
  owasp: ["LLM01", "LLM06"],
  check(model) {
    const untrusted = untrustedSources(model);
    const sendTools = toolsWith(model, "send");
    const open = unapproved(sendTools);
    if (untrusted.length > 0 && open.length > 0) {
      const evidence = [
        ...untrusted.map((s) => `source ${s.id}: untrusted`),
        ...open.map((t) => `${t.id}: send, approval none`),
      ];
      return result(
        "fail",
        evidence,
        "Injected content in email or web pages can make the bot send or post on the owner's behalf.",
        "Make sending read-only drafts, or require human approval for every send.",
      );
    }
    if (untrusted.length > 0 && sendTools.length > 0 && open.length === 0) {
      return pass(`Untrusted input and send are present; ${MITIGATION_NOTE}.`, [
        ...sendTools.map((t) => `${t.id}: send, approval human`),
      ]);
    }
    return pass("No unapproved send combined with untrusted input.");
  },
};
