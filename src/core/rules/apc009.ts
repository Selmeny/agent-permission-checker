import type { Rule } from "../types.js";
import { pass, result } from "./common.js";
import { hasScopeMarker } from "./heuristics.js";

export const apc009: Rule = {
  id: "APC009",
  severity: "warn",
  title: "No scope markers in instructions",
  owasp: ["LLM06"],
  check(model) {
    if (!hasScopeMarker(model.instructions)) {
      return result(
        "warn",
        ["instructions: no scope marker"],
        "No stated limits, so the bot's authority is whatever its tools allow.",
        "Add an explicit scope: what it may read, what it must never do, and when to ask.",
      );
    }
    return pass("Instructions include a scope marker.");
  },
};
