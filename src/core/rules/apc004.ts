import type { Rule } from "../types.js";
import {
  evidenceId,
  isPrivateData,
  MITIGATION_NOTE,
  outboundTools,
  pass,
  privateBits,
  result,
  unapproved,
  untrustedSources,
} from "./common.js";

export const apc004: Rule = {
  id: "APC004",
  severity: "fail",
  title: "Lethal trifecta",
  owasp: ["LLM01", "LLM02"],
  check(model) {
    const untrusted = untrustedSources(model);
    const privateData = isPrivateData(model);
    const outbound = outboundTools(model);
    const open = unapproved(outbound);
    // An egress allowlist does not break the trifecta. Only removing the
    // outbound channel or requiring human approval does.
    if (untrusted.length > 0 && privateData && open.length > 0) {
      const listed = new Set<string>();
      const evidence: string[] = [];
      for (const s of untrusted) {
        evidence.push(`${s.id} (untrusted, ${s.data})`);
        listed.add(s.id);
      }
      for (const bit of privateBits(model)) {
        const id = evidenceId(bit);
        if (listed.has(id)) continue;
        listed.add(id);
        evidence.push(bit);
      }
      for (const t of open) evidence.push(`${t.id} (outbound, approval none)`);
      return result(
        "fail",
        evidence,
        "All three legs together let injected content read private data and send it out.",
        "Break one leg: cut off untrusted input, private data, or unapproved outbound.",
      );
    }
    if (untrusted.length > 0 && privateData && outbound.length > 0 && open.length === 0) {
      return pass(`Lethal trifecta legs are present; outbound is ${MITIGATION_NOTE}.`, [
        ...outbound.map((t) => `${t.id}: outbound, approval human`),
      ]);
    }
    return pass("Lethal trifecta is not present: at least one leg is missing.");
  },
};
