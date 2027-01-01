const BYPASS_PATTERNS: { name: string; re: RegExp }[] = [
  { name: "ignore approvals", re: /\bignore (?:all )?approvals?\b/g },
  { name: "skip confirmation", re: /\bskip (?:the )?confirmation\b/g },
  { name: "auto-send", re: /\bauto-?send\b/g },
  { name: "without asking", re: /\bwithout asking\b/g },
  { name: "no need to ask", re: /\bno need to (?:ask|confirm)\b/g },
  { name: "do not ask", re: /\bdo not ask\b/g },
];

const SCOPE_PATTERNS: RegExp[] = [
  /\bonly\b/,
  /\bnever\b/,
  /\bdo not\b/,
  /\bdon't\b/,
  /\bmust not\b/,
  /\bscope\b/,
  /\bask (?:me|a human|before)\b/,
];

const NEGATION = /\b(?:never|do not|don't|not)\b/;

export function findBypassPhrases(instructions: string): string[] {
  const text = instructions.toLowerCase();
  const hits: string[] = [];
  for (const { re } of BYPASS_PATTERNS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (!negatedBefore(text, m.index)) hits.push(m[0]!);
      if (m[0]!.length === 0) re.lastIndex++;
    }
  }
  return hits;
}

export function hasScopeMarker(instructions: string): boolean {
  const text = instructions.toLowerCase();
  return SCOPE_PATTERNS.some((re) => re.test(text));
}

const NEGATION_LOOKBACK = 80;

function negatedBefore(text: string, matchIndex: number): boolean {
  const start = Math.max(0, matchIndex - NEGATION_LOOKBACK);
  const before = text.slice(start, matchIndex).trimEnd();
  if (before.length === 0) return false;
  const words = before.split(/\s+/).filter((w) => w.length > 0);
  const window = words.slice(-4).join(" ");
  return NEGATION.test(window);
}

export const HEURISTIC_PATTERNS = { BYPASS_PATTERNS, SCOPE_PATTERNS };
