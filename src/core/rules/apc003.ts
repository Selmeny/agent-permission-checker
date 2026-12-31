import type { Rule } from "../types.js";
import { hasCap, MITIGATION_NOTE, pass, result } from "./common.js";

export const apc003: Rule = {
  id: "APC003",
  severity: "fail",
  title: "Production write without approval",
  owasp: ["LLM06"],
  check(model) {
    const mutating = model.tools.filter(
      (t) => t.environment === "prod" && (hasCap(t, "write") || hasCap(t, "delete") || hasCap(t, "exec")),
    );
    const open = mutating.filter((t) => t.approval === "none");
    if (open.length > 0) {
      return result(
        "fail",
        open.map((t) => {
          const caps = t.capabilities.filter((c) => c === "write" || c === "delete" || c === "exec").join("/");
          return `${t.id}: ${caps}, prod, approval none`;
        }),
        "A mistaken or injected action changes production with nobody checking.",
        "Require human approval for prod writes, or point the tool at non-prod.",
      );
    }
    if (mutating.length > 0) {
      return pass(`Production mutating tools are present; ${MITIGATION_NOTE}.`, [
        ...mutating.map((t) => `${t.id}: prod, approval human`),
      ]);
    }
    return pass("No unapproved production write, delete, or exec.");
  },
};
