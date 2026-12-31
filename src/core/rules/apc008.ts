import type { Rule } from "../types.js";
import { pass, result } from "./common.js";
import { findBypassPhrases } from "./heuristics.js";

export const apc008: Rule = {
  id: "APC008",
  severity: "warn",
  title: "Instructions bypass approval",
  owasp: ["LLM01", "LLM06"],
  check(model) {
    const hits = findBypassPhrases(model.instructions);
    if (hits.length > 0) {
      return result(
        "warn",
        hits.map((h) => `instructions: ${JSON.stringify(h)}`),
        "The instructions themselves tell the bot to act without a human.",
        "Delete the phrase and state that sends, writes and deletes need approval.",
      );
    }
    return pass("No approval-bypass phrase found in the instructions.");
  },
};
