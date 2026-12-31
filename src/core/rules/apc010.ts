import type { Rule } from "../types.js";
import { na, pass, result } from "./common.js";

export const apc010: Rule = {
  id: "APC010",
  severity: "warn",
  title: "Spend or rate limits disabled",
  owasp: ["LLM10"],
  check(model) {
    if (model.limits === undefined) return na("limits is absent.");
    const evidence: string[] = [];
    if (model.limits.spend === false) evidence.push("limits.spend: false");
    if (model.limits.rate === false) evidence.push("limits.rate: false");
    if (evidence.length > 0) {
      return result(
        "warn",
        evidence,
        "A loop or injected task can burn quota or money without bound.",
        "Set spend and rate limits.",
      );
    }
    return pass("Spend and rate limits are not disabled.");
  },
};
