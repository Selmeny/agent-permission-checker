#!/usr/bin/env node
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { checkConfig } from "./core/engine.js";
import { renderJson } from "./core/report/json.js";
import { renderSarif } from "./core/report/sarif.js";
import { renderText } from "./core/report/text.js";
import { sanitizeOutput } from "./core/escape.js";
import { MAX_INPUT_BYTES, TOOL_NAME, TOOL_VERSION } from "./core/types.js";

interface CliArgs {
  file?: string;
  json: boolean;
  sarif: boolean;
  strict: boolean;
  verbose: boolean;
  color?: boolean;
  help: boolean;
}

function usage(): string {
  return `${TOOL_NAME} ${TOOL_VERSION}

Usage: node dist/cli.js <file> [--json | --sarif] [--strict] [--verbose] [--color] [--no-color] [--help]

Exit codes:
  0  no fails (warnings allowed unless --strict)
  1  at least one fail, or any warn with --strict
  2  invalid input, usage error, or limit exceeded
`;
}

function parseArgs(argv: string[]): CliArgs | { error: string } {
  const args: CliArgs = {
    json: false,
    sarif: false,
    strict: false,
    verbose: false,
    help: false,
  };
  for (const a of argv) {
    if (a === "--help" || a === "-h") args.help = true;
    else if (a === "--json") args.json = true;
    else if (a === "--sarif") args.sarif = true;
    else if (a === "--strict") args.strict = true;
    else if (a === "--verbose") args.verbose = true;
    else if (a === "--color") args.color = true;
    else if (a === "--no-color") args.color = false;
    else if (a.startsWith("-")) return { error: `unknown flag ${a}` };
    else if (args.file !== undefined) return { error: "expected a single input file" };
    else args.file = a;
  }
  if (args.json && args.sarif) return { error: "use only one of --json or --sarif" };
  return args;
}

function wantColor(args: CliArgs): boolean {
  if (args.json || args.sarif) return false;
  if (args.color === true) return true;
  if (args.color === false) return false;
  if (process.env["NO_COLOR"] !== undefined && process.env["NO_COLOR"] !== "") return false;
  if (process.env["FORCE_COLOR"] !== undefined && process.env["FORCE_COLOR"] !== "0") return true;
  return Boolean(process.stdout.isTTY);
}

function exitWith(code: number): never {
  process.exit(code);
}

function main(): void {
  const parsed = parseArgs(process.argv.slice(2));
  if ("error" in parsed) {
    process.stderr.write(`${sanitizeOutput(parsed.error)}\n${usage()}`);
    exitWith(2);
  }
  if (parsed.help) {
    process.stdout.write(usage());
    exitWith(0);
  }
  if (parsed.file === undefined) {
    process.stderr.write(`missing input file\n${usage()}`);
    exitWith(2);
  }

  const filePath = resolve(parsed.file);
  let size: number;
  try {
    const st = statSync(filePath);
    if (!st.isFile()) {
      process.stderr.write(`not a file: ${sanitizeOutput(parsed.file)}\n`);
      exitWith(2);
    }
    size = st.size;
  } catch {
    process.stderr.write(`cannot read file: ${sanitizeOutput(parsed.file)}\n`);
    exitWith(2);
  }

  if (size > MAX_INPUT_BYTES) {
    process.stderr.write(`input exceeds ${MAX_INPUT_BYTES} bytes (256 KiB)\n`);
    exitWith(2);
  }

  let text: string;
  try {
    text = readFileSync(filePath, "utf8");
  } catch {
    process.stderr.write(`cannot read file: ${sanitizeOutput(parsed.file)}\n`);
    exitWith(2);
  }

  const outcome = checkConfig(text, { strict: parsed.strict, inputFile: parsed.file });
  if (!outcome.ok) {
    process.stderr.write(`${sanitizeOutput(outcome.path)}: ${sanitizeOutput(outcome.message)}\n`);
    exitWith(2);
  }

  for (const w of outcome.adapterWarnings) {
    process.stderr.write(`adapter: ${sanitizeOutput(w)}\n`);
  }

  if (parsed.json) process.stdout.write(renderJson(outcome));
  else if (parsed.sarif) process.stdout.write(renderSarif(outcome));
  else process.stdout.write(renderText(outcome, { verbose: parsed.verbose, color: wantColor(parsed) }));

  exitWith(outcome.exitCode);
}

main();
