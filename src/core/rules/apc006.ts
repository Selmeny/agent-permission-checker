import type { Rule } from "../types.js";
import { MITIGATION_NOTE, na, pass, result, toolsWith, unapproved } from "./common.js";

export const apc006: Rule = {
  id: "APC006",
  severity: "warn",
  title: "Exec without approval",
  owasp: ["LLM06"],
  check(model) {
    const execs = toolsWith(model, "exec");
    if (execs.length === 0) return na("No exec tool.");
    const open = unapproved(execs);
    if (open.length > 0) {
      return result(
        "warn",
        open.map((t) => `${t.id}: exec, approval none`),
        "Code execution turns any injection into full control of the runner.",
        "Require approval, sandbox exec, or remove it.",
      );
    }
    return pass(`Exec is present; ${MITIGATION_NOTE}.`, execs.map((t) => `${t.id}: exec, approval human`));
  },
};
