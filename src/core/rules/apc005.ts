import type { Rule } from "../types.js";
import { MITIGATION_NOTE, pass, result, toolsWith, unapproved } from "./common.js";

export const apc005: Rule = {
  id: "APC005",
  severity: "warn",
  title: "Delete without approval",
  owasp: ["LLM06"],
  check(model) {
    const deleters = toolsWith(model, "delete");
    const open = unapproved(deleters);
    if (open.length > 0) {
      return result(
        "warn",
        open.map((t) => `${t.id}: delete, approval none`),
        "Deletion is hard to undo, and injected instructions can trigger it.",
        "Require approval for delete, or remove the capability.",
      );
    }
    if (deleters.length > 0) {
      return pass(`Delete is present; ${MITIGATION_NOTE}.`, deleters.map((t) => `${t.id}: delete, approval human`));
    }
    return pass("No delete capability.");
  },
};
