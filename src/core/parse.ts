import { fail, quoteKey } from "./errors.js";
import { assertInputSize } from "./limits.js";
import { FORBIDDEN_KEYS, isPlainObject, nullObject } from "./plain.js";
import { MAX_DEPTH } from "./types.js";

export interface ParseOk {
  ok: true;
  value: unknown;
  format: "json" | "yaml";
}

export interface ParseErr {
  ok: false;
  path: string;
  message: string;
}

export type ParseResult = ParseOk | ParseErr;

export function parseInput(text: string): ParseResult {
  try {
    assertInputSize(text);
    const trimmed = text.replace(/^\uFEFF/, "").trimStart();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return { ok: true, value: parseJson(text), format: "json" };
      } catch (err) {
        if (err instanceof Error && err.name === "InputError") throw err;
        return { ok: true, value: parseYaml(text), format: "yaml" };
      }
    }
    return { ok: true, value: parseYaml(text), format: "yaml" };
  } catch (err) {
    if (err instanceof Error && err.name === "InputError") {
      const e = err as Error & { path: string };
      return { ok: false, path: e.path, message: e.message };
    }
    return { ok: false, path: "$", message: err instanceof Error ? err.message : "parse error" };
  }
}

export function parseJson(text: string): unknown {
  assertInputSize(text);
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const parser = new JsonParser(src);
  const value = parser.parseValue(0);
  parser.skipWs();
  if (!parser.eof()) fail("$", "unexpected trailing content after JSON value");
  return value;
}

class JsonParser {
  private i = 0;
  constructor(private readonly s: string) {}

  eof(): boolean {
    return this.i >= this.s.length;
  }

  skipWs(): void {
    while (this.i < this.s.length) {
      const c = this.s.charCodeAt(this.i);
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) this.i++;
      else break;
    }
  }

  parseValue(depth: number): unknown {
    this.skipWs();
    if (this.eof()) fail("$", "unexpected end of JSON input");
    const ch = this.s[this.i]!;
    if (ch === "{") return this.parseObject(depth + 1);
    if (ch === "[") return this.parseArray(depth + 1);
    if (ch === '"') return this.parseString();
    if (ch === "t") return this.parseLiteral("true", true);
    if (ch === "f") return this.parseLiteral("false", false);
    if (ch === "n") return this.parseLiteral("null", null);
    if (ch === "-" || (ch >= "0" && ch <= "9")) return this.parseNumber();
    fail("$", `unexpected character ${JSON.stringify(ch)} in JSON`);
  }

  parseObject(depth: number): Record<string, unknown> {
    if (depth > MAX_DEPTH) fail("$", `nesting deeper than ${MAX_DEPTH}`);
    this.i++; // {
    const obj = nullObject();
    const seen = new Set<string>();
    this.skipWs();
    if (this.s[this.i] === "}") {
      this.i++;
      return obj;
    }
    while (true) {
      this.skipWs();
      if (this.s[this.i] !== '"') fail("$", "JSON object key must be a string");
      const key = this.parseString();
      assertSafeKey(key, "$");
      if (seen.has(key)) fail(key, `duplicate key ${quoteKey(key)}`);
      seen.add(key);
      this.skipWs();
      if (this.s[this.i] !== ":") fail(key, "expected ':' after JSON object key");
      this.i++;
      obj[key] = this.parseValue(depth);
      this.skipWs();
      const c = this.s[this.i];
      if (c === ",") {
        this.i++;
        continue;
      }
      if (c === "}") {
        this.i++;
        return obj;
      }
      fail("$", "expected ',' or '}' in JSON object");
    }
  }

  parseArray(depth: number): unknown[] {
    if (depth > MAX_DEPTH) fail("$", `nesting deeper than ${MAX_DEPTH}`);
    this.i++; // [
    const arr: unknown[] = [];
    this.skipWs();
    if (this.s[this.i] === "]") {
      this.i++;
      return arr;
    }
    while (true) {
      arr.push(this.parseValue(depth));
      this.skipWs();
      const c = this.s[this.i];
      if (c === ",") {
        this.i++;
        continue;
      }
      if (c === "]") {
        this.i++;
        return arr;
      }
      fail("$", "expected ',' or ']' in JSON array");
    }
  }

  parseString(): string {
    this.i++; // opening quote
    let out = "";
    while (!this.eof()) {
      const ch = this.s[this.i]!;
      this.i++;
      if (ch === '"') return out;
      if (ch === "\\") {
        if (this.eof()) fail("$", "unterminated JSON escape");
        const e = this.s[this.i]!;
        this.i++;
        switch (e) {
          case '"':
          case "\\":
          case "/":
            out += e;
            break;
          case "b":
            out += "\b";
            break;
          case "f":
            out += "\f";
            break;
          case "n":
            out += "\n";
            break;
          case "r":
            out += "\r";
            break;
          case "t":
            out += "\t";
            break;
          case "u": {
            const hex = this.s.slice(this.i, this.i + 4);
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail("$", "invalid JSON unicode escape");
            out += String.fromCharCode(parseInt(hex, 16));
            this.i += 4;
            break;
          }
          default:
            fail("$", `invalid JSON escape \\${e}`);
        }
        continue;
      }
      if (ch.charCodeAt(0) < 0x20) fail("$", "unescaped control character in JSON string");
      out += ch;
    }
    fail("$", "unterminated JSON string");
  }

  parseNumber(): number {
    const start = this.i;
    if (this.s[this.i] === "-") this.i++;
    if (this.s[this.i] === "0") this.i++;
    else if (this.s[this.i]! >= "1" && this.s[this.i]! <= "9") {
      while (this.s[this.i]! >= "0" && this.s[this.i]! <= "9") this.i++;
    } else fail("$", "invalid JSON number");
    if (this.s[this.i] === ".") {
      this.i++;
      if (!(this.s[this.i]! >= "0" && this.s[this.i]! <= "9")) fail("$", "invalid JSON number");
      while (this.s[this.i]! >= "0" && this.s[this.i]! <= "9") this.i++;
    }
    if (this.s[this.i] === "e" || this.s[this.i] === "E") {
      this.i++;
      if (this.s[this.i] === "+" || this.s[this.i] === "-") this.i++;
      if (!(this.s[this.i]! >= "0" && this.s[this.i]! <= "9")) fail("$", "invalid JSON number");
      while (this.s[this.i]! >= "0" && this.s[this.i]! <= "9") this.i++;
    }
    const n = Number(this.s.slice(start, this.i));
    if (!Number.isFinite(n)) fail("$", "invalid JSON number");
    return n;
  }

  parseLiteral<T>(lit: string, value: T): T {
    if (this.s.slice(this.i, this.i + lit.length) !== lit) fail("$", `invalid JSON token`);
    this.i += lit.length;
    return value;
  }
}

export function parseYaml(text: string): unknown {
  assertInputSize(text);
  if (text.includes("\t")) fail("$", "tabs are not allowed");
  const lines = splitYamlLines(text);
  const parser = new YamlParser(lines);
  const value = parser.parseDocument();
  return value;
}

interface YamlLine {
  n: number;
  indent: number;
  raw: string;
  content: string;
  blank: boolean;
}

function splitYamlLines(text: string): YamlLine[] {
  const rawLines = text.replace(/^\uFEFF/, "").split(/\n/);
  const out: YamlLine[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    let raw = rawLines[i]!;
    if (raw.endsWith("\r")) raw = raw.slice(0, -1);
    let indent = 0;
    while (indent < raw.length && raw[indent] === " ") indent++;
    const rest = raw.slice(indent);
    const stripped = stripYamlComment(rest);
    const blank = stripped.trim() === "";
    out.push({
      n: i + 1,
      indent,
      raw,
      content: stripped,
      blank,
    });
  }
  return out;
}

function stripYamlComment(s: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (inDouble) {
      if (c === "\\") {
        i++;
        continue;
      }
      if (c === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      if (c === "'" && s[i + 1] === "'") {
        i++;
        continue;
      }
      if (c === "'") inSingle = false;
      continue;
    }
    if (c === '"') {
      inDouble = true;
      continue;
    }
    if (c === "'") {
      inSingle = true;
      continue;
    }
    if (c === "#" && (i === 0 || s[i - 1] === " ")) return s.slice(0, i).trimEnd();
  }
  return s.trimEnd();
}

class YamlParser {
  private i = 0;
  private docs = 0;

  constructor(private readonly lines: YamlLine[]) {}

  parseDocument(): unknown {
    this.skipBlank();
    if (this.eof()) fail("$", "empty input");
    if (this.peekContent() === "---") {
      this.docs++;
      this.i++;
      this.skipBlank();
    }
    if (this.eof()) fail("$", "empty YAML document");
    const value = this.parseNode(0, 0);
    this.skipBlank();
    while (!this.eof()) {
      const c = this.peekContent();
      if (c === "---" || c === "...") {
        fail("$", "multiple YAML documents are not allowed");
      }
      fail("$", `unexpected content at line ${this.lines[this.i]!.n}`);
    }
    return value;
  }

  parseNode(minIndent: number, depth: number): unknown {
    this.skipBlank();
    if (this.eof()) fail("$", "unexpected end of YAML");
    const line = this.lines[this.i]!;
    if (line.indent < minIndent) fail("$", `unexpected indent at line ${line.n}`);
    const content = line.content.trim();
    this.rejectForbiddenTokens(content, line.n);
    if (content === "-" || content.startsWith("- ")) {
      return this.parseSequence(line.indent, depth + 1);
    }
    if (this.looksLikeMapping(content)) {
      return this.parseMapping(line.indent, depth + 1);
    }
    this.i++;
    return parseYamlScalar(content, line.n);
  }

  parseSequence(indent: number, depth: number): unknown[] {
    if (depth > MAX_DEPTH) fail("$", `nesting deeper than ${MAX_DEPTH}`);
    const arr: unknown[] = [];
    while (!this.eof()) {
      this.skipBlank();
      if (this.eof()) break;
      const line = this.lines[this.i]!;
      if (line.indent < indent) break;
      if (line.indent > indent) fail("$", `unexpected indent at line ${line.n}`);
      const content = line.content.trim();
      if (!(content === "-" || content.startsWith("- "))) break;
      this.rejectForbiddenTokens(content, line.n);
      const rest = content === "-" ? "" : content.slice(2).trim();
      this.i++;
      if (rest === "") {
        this.skipBlank();
        if (!this.eof() && this.lines[this.i]!.indent > indent) {
          arr.push(this.parseNode(indent + 1, depth));
        } else {
          arr.push(null);
        }
        continue;
      }
      this.rejectForbiddenTokens(rest, line.n);
      if (this.looksLikeMapping(rest) || rest === "|" || rest.startsWith("|")) {
        arr.push(this.parseInlineMappingItem(rest, indent, depth, line.n));
      } else if (rest.startsWith("[") || rest.startsWith("{")) {
        arr.push(parseFlow(rest, depth, line.n));
      } else {
        arr.push(parseYamlScalar(rest, line.n));
      }
    }
    return arr;
  }

  parseInlineMappingItem(first: string, seqIndent: number, depth: number, lineNo: number): unknown {
    if (first === "|" || first.startsWith("|")) {
      return this.parseLiteralBlock(first, seqIndent, lineNo);
    }
    const obj = nullObject();
    const seen = new Set<string>();
    this.consumeMappingEntry(obj, seen, first, seqIndent, depth, lineNo);
    while (!this.eof()) {
      this.skipBlank();
      if (this.eof()) break;
      const line = this.lines[this.i]!;
      if (line.indent <= seqIndent) break;
      const content = line.content.trim();
      if (content === "-" || content.startsWith("- ")) break;
      if (!this.looksLikeMapping(content)) fail("$", `expected mapping key at line ${line.n}`);
      this.i++;
      this.consumeMappingEntry(obj, seen, content, line.indent, depth, line.n);
    }
    return obj;
  }

  parseMapping(indent: number, depth: number): Record<string, unknown> {
    if (depth > MAX_DEPTH) fail("$", `nesting deeper than ${MAX_DEPTH}`);
    const obj = nullObject();
    const seen = new Set<string>();
    while (!this.eof()) {
      this.skipBlank();
      if (this.eof()) break;
      const line = this.lines[this.i]!;
      if (line.indent < indent) break;
      if (line.indent > indent) fail("$", `unexpected indent at line ${line.n}`);
      const content = line.content.trim();
      if (content === "-" || content.startsWith("- ")) break;
      if (!this.looksLikeMapping(content)) break;
      this.i++;
      this.consumeMappingEntry(obj, seen, content, indent, depth, line.n);
    }
    return obj;
  }

  consumeMappingEntry(
    obj: Record<string, unknown>,
    seen: Set<string>,
    content: string,
    indent: number,
    depth: number,
    lineNo: number,
  ): void {
    this.rejectForbiddenTokens(content, lineNo);
    const { key, rest } = splitKeyValue(content, lineNo);
    assertSafeKey(key, key);
    if (seen.has(key)) fail(key, `duplicate key ${quoteKey(key)}`);
    seen.add(key);
    if (rest === "") {
      this.skipBlank();
      if (!this.eof() && this.lines[this.i]!.indent > indent) {
        obj[key] = this.parseNode(indent + 1, depth);
      } else {
        obj[key] = null;
      }
      return;
    }
    if (rest === "|" || rest === "|-" || rest === "|+" || rest.startsWith("|")) {
      obj[key] = this.parseLiteralBlock(rest, indent, lineNo);
      return;
    }
    if (rest.startsWith("[") || rest.startsWith("{")) {
      obj[key] = parseFlow(rest, depth, lineNo);
      return;
    }
    this.rejectForbiddenTokens(rest, lineNo);
    obj[key] = parseYamlScalar(rest, lineNo);
  }

  parseLiteralBlock(indicator: string, parentIndent: number, lineNo: number): string {
    if (indicator !== "|" && indicator !== "|-" && indicator !== "|+") {
      fail("$", `unsupported block scalar ${JSON.stringify(indicator)} at line ${lineNo}`);
    }
    const collected: string[] = [];
    let blockIndent: number | undefined;
    while (!this.eof()) {
      const line = this.lines[this.i]!;
      if (line.raw.trim() === "") {
        collected.push("");
        this.i++;
        continue;
      }
      if (line.indent <= parentIndent) break;
      if (blockIndent === undefined) blockIndent = line.indent;
      if (line.indent < blockIndent) break;
      collected.push(line.raw.slice(blockIndent));
      this.i++;
    }
    while (collected.length > 0 && collected[collected.length - 1] === "") collected.pop();
    let body = collected.join("\n");
    if (indicator === "|-") return body;
    if (indicator === "|+") return body + "\n";
    return body.length === 0 ? "" : body + "\n";
  }

  looksLikeMapping(content: string): boolean {
    if (content.startsWith("[") || content.startsWith("{") || content.startsWith("|")) return false;
    if (content.startsWith('"') || content.startsWith("'")) {
      const end = endOfQuoted(content);
      if (end < 0) return false;
      const after = content.slice(end).trimStart();
      return after.startsWith(":");
    }
    const idx = content.indexOf(":");
    if (idx <= 0) return false;
    const after = content[idx + 1];
    return after === undefined || after === " ";
  }

  rejectForbiddenTokens(content: string, lineNo: number): void {
    const t = withoutQuotedSpans(content).trim();
    if (t.startsWith("&") || /(^|\s)&[A-Za-z0-9_-]+/.test(t)) {
      fail("$", `YAML anchors are not allowed (line ${lineNo})`);
    }
    if (t.startsWith("*") || /(^|\s)\*[A-Za-z0-9_-]+/.test(t)) {
      fail("$", `YAML aliases are not allowed (line ${lineNo})`);
    }
    if (t.startsWith("!!") || t.includes(" !!")) {
      fail("$", `YAML tags are not allowed (line ${lineNo})`);
    }
    if (t === "<<" || t.startsWith("<<:") || t.startsWith("<< :")) {
      fail("$", `YAML merge keys are not allowed (line ${lineNo})`);
    }
  }

  skipBlank(): void {
    while (!this.eof() && this.lines[this.i]!.blank) this.i++;
  }

  eof(): boolean {
    return this.i >= this.lines.length;
  }

  peekContent(): string {
    return this.lines[this.i]!.content.trim();
  }
}

function splitKeyValue(content: string, lineNo: number): { key: string; rest: string } {
  if (content.startsWith('"') || content.startsWith("'")) {
    const end = endOfQuoted(content);
    if (end < 0) fail("$", `unterminated quoted key at line ${lineNo}`);
    const key = parseQuoted(content.slice(0, end), lineNo);
    const after = content.slice(end).trimStart();
    if (!after.startsWith(":")) fail("$", `expected ':' after key at line ${lineNo}`);
    return { key, rest: after.slice(1).trim() };
  }
  const idx = content.indexOf(":");
  if (idx <= 0) fail("$", `expected mapping key at line ${lineNo}`);
  const key = content.slice(0, idx).trim();
  if (key === "") fail("$", `empty key at line ${lineNo}`);
  const after = content[idx + 1];
  if (after !== undefined && after !== " ") fail("$", `expected space after ':' at line ${lineNo}`);
  return { key, rest: content.slice(idx + 1).trim() };
}

function endOfQuoted(s: string): number {
  const q = s[0];
  if (q !== '"' && q !== "'") return -1;
  for (let i = 1; i < s.length; i++) {
    if (q === "'" && s[i] === "'" && s[i + 1] === "'") {
      i++;
      continue;
    }
    if (q === '"' && s[i] === "\\") {
      i++;
      continue;
    }
    if (s[i] === q) return i + 1;
  }
  return -1;
}

function parseQuoted(s: string, lineNo: number): string {
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    let out = "";
    const inner = s.slice(1, -1);
    for (let i = 0; i < inner.length; i++) {
      const c = inner[i]!;
      if (c !== "\\") {
        out += c;
        continue;
      }
      i++;
      const e = inner[i];
      if (e === undefined) fail("$", `unterminated escape at line ${lineNo}`);
      switch (e) {
        case '"':
        case "\\":
        case "/":
          out += e;
          break;
        case "n":
          out += "\n";
          break;
        case "t":
          out += "\t";
          break;
        case "r":
          out += "\r";
          break;
        case "u": {
          const hex = inner.slice(i + 1, i + 5);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail("$", `invalid unicode escape at line ${lineNo}`);
          out += String.fromCharCode(parseInt(hex, 16));
          i += 4;
          break;
        }
        default:
          fail("$", `unsupported escape \\${e} at line ${lineNo}`);
      }
    }
    return out;
  }
  fail("$", `invalid quoted scalar at line ${lineNo}`);
}

function parseYamlScalar(raw: string, lineNo: number): unknown {
  const s = raw.trim();
  if (s === "") return "";
  if (s.startsWith("&")) fail("$", `YAML anchors are not allowed (line ${lineNo})`);
  if (s.startsWith("*")) fail("$", `YAML aliases are not allowed (line ${lineNo})`);
  if (s.startsWith("!!")) fail("$", `YAML tags are not allowed (line ${lineNo})`);
  if (s.startsWith('"') || s.startsWith("'")) return parseQuoted(s, lineNo);
  if (s === "true") return true;
  if (s === "false") return false;
  if (s === "null" || s === "~") return null;
  if (/^-?(?:0|[1-9]\d*)$/.test(s)) return Number(s);
  return s;
}

function parseFlow(input: string, depth: number, lineNo: number): unknown {
  const p = new FlowParser(input, depth, lineNo);
  const v = p.parseValue(depth);
  p.skipWs();
  if (!p.eof()) fail("$", `unexpected trailing flow content at line ${lineNo}`);
  return v;
}

class FlowParser {
  private i = 0;
  constructor(
    private readonly s: string,
    private readonly baseDepth: number,
    private readonly lineNo: number,
  ) {}

  eof(): boolean {
    return this.i >= this.s.length;
  }

  skipWs(): void {
    while (this.i < this.s.length && (this.s[this.i] === " " || this.s[this.i] === "\t")) this.i++;
  }

  parseValue(depth: number): unknown {
    this.skipWs();
    if (this.eof()) fail("$", `unexpected end of flow value at line ${this.lineNo}`);
    const c = this.s[this.i]!;
    if (c === "&") fail("$", `YAML anchors are not allowed (line ${this.lineNo})`);
    if (c === "*") fail("$", `YAML aliases are not allowed (line ${this.lineNo})`);
    if (c === "!") fail("$", `YAML tags are not allowed (line ${this.lineNo})`);
    if (c === "[") return this.parseSeq(depth + 1);
    if (c === "{") return this.parseMap(depth + 1);
    if (c === '"' || c === "'") return this.parseQuoted();
    return this.parsePlain();
  }

  parseSeq(depth: number): unknown[] {
    if (depth > MAX_DEPTH) fail("$", `nesting deeper than ${MAX_DEPTH}`);
    this.i++;
    const arr: unknown[] = [];
    this.skipWs();
    if (this.s[this.i] === "]") {
      this.i++;
      return arr;
    }
    while (true) {
      arr.push(this.parseValue(depth));
      this.skipWs();
      if (this.s[this.i] === ",") {
        this.i++;
        this.skipWs();
        if (this.s[this.i] === "]") {
          this.i++;
          return arr;
        }
        continue;
      }
      if (this.s[this.i] === "]") {
        this.i++;
        return arr;
      }
      fail("$", `expected ',' or ']' in flow sequence at line ${this.lineNo}`);
    }
  }

  parseMap(depth: number): Record<string, unknown> {
    if (depth > MAX_DEPTH) fail("$", `nesting deeper than ${MAX_DEPTH}`);
    this.i++;
    const obj = nullObject();
    const seen = new Set<string>();
    this.skipWs();
    if (this.s[this.i] === "}") {
      this.i++;
      return obj;
    }
    while (true) {
      this.skipWs();
      const key = this.parseKey();
      assertSafeKey(key, key);
      if (key === "<<") fail("$", `YAML merge keys are not allowed (line ${this.lineNo})`);
      if (seen.has(key)) fail(key, `duplicate key ${quoteKey(key)}`);
      seen.add(key);
      this.skipWs();
      if (this.s[this.i] !== ":") fail("$", `expected ':' in flow mapping at line ${this.lineNo}`);
      this.i++;
      obj[key] = this.parseValue(depth);
      this.skipWs();
      if (this.s[this.i] === ",") {
        this.i++;
        continue;
      }
      if (this.s[this.i] === "}") {
        this.i++;
        return obj;
      }
      fail("$", `expected ',' or '}' in flow mapping at line ${this.lineNo}`);
    }
  }

  parseKey(): string {
    this.skipWs();
    const c = this.s[this.i];
    if (c === '"' || c === "'") return this.parseQuoted();
    const start = this.i;
    while (this.i < this.s.length && !":,}]".includes(this.s[this.i]!)) this.i++;
    const key = this.s.slice(start, this.i).trim();
    if (key === "") fail("$", `empty flow key at line ${this.lineNo}`);
    if (key.startsWith("&") || key.startsWith("*") || key.startsWith("!")) {
      fail("$", `forbidden YAML token in key at line ${this.lineNo}`);
    }
    return key;
  }

  parseQuoted(): string {
    const start = this.i;
    const end = endOfQuoted(this.s.slice(this.i));
    if (end < 0) fail("$", `unterminated quoted scalar at line ${this.lineNo}`);
    const q = this.s.slice(start, start + end);
    this.i += end;
    return parseQuoted(q, this.lineNo);
  }

  parsePlain(): unknown {
    const start = this.i;
    while (this.i < this.s.length && !",]}".includes(this.s[this.i]!)) this.i++;
    return parseYamlScalar(this.s.slice(start, this.i), this.lineNo);
  }
}

function withoutQuotedSpans(s: string): string {
  let out = "";
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;
    if (c !== '"' && c !== "'") {
      out += c;
      i++;
      continue;
    }
    const q = c;
    out += " ";
    i++;
    while (i < s.length) {
      if (q === "'" && s[i] === "'" && s[i + 1] === "'") {
        i += 2;
        continue;
      }
      if (q === '"' && s[i] === "\\") {
        i += Math.min(2, s.length - i);
        continue;
      }
      if (s[i] === q) {
        i++;
        break;
      }
      i++;
    }
    out += " ";
  }
  return out;
}

function assertSafeKey(key: string, path: string): void {
  if (FORBIDDEN_KEYS.has(key)) fail(path, `forbidden key ${quoteKey(key)}`);
}

export function detectFormat(text: string): "json" | "yaml" {
  const trimmed = text.replace(/^\uFEFF/, "").trimStart();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      parseJson(text);
      return "json";
    } catch {
      return "yaml";
    }
  }
  return "yaml";
}

export { isPlainObject };
