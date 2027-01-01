#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const webDist = join(root, "web-dist");
const tsc = join(root, "node_modules/typescript/bin/tsc");

function runTsc(project) {
  const r = spawnSync(process.execPath, [tsc, "-p", project], { cwd: root, stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

function walkJs(dir, files) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walkJs(p, files);
    else if (name.endsWith(".js")) files.push(p);
  }
}

/** Strip comments-free tsc output whitespace so the static bundle can meet the size target. */
function minifyJs(source) {
  let out = "";
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    if (c === "'" || c === '"' || c === "`") {
      const quote = c;
      out += c;
      i++;
      while (i < source.length) {
        const ch = source[i];
        out += ch;
        i++;
        if (ch === "\\") {
          if (i < source.length) {
            out += source[i];
            i++;
          }
          continue;
        }
        if (ch === quote) break;
      }
      continue;
    }
    if (c === "/" && source[i + 1] === "/") {
      while (i < source.length && source[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && source[i + 1] === "*") {
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    if (c === "/" && regexCanStart(out)) {
      out += c;
      i++;
      let inClass = false;
      while (i < source.length) {
        const ch = source[i];
        out += ch;
        i++;
        if (ch === "\\") {
          if (i < source.length) {
            out += source[i];
            i++;
          }
          continue;
        }
        if (ch === "[") inClass = true;
        else if (ch === "]") inClass = false;
        else if (ch === "/" && !inClass) break;
      }
      while (i < source.length && /[a-z]/i.test(source[i])) {
        out += source[i];
        i++;
      }
      continue;
    }
    if (/\s/.test(c)) {
      let j = i + 1;
      while (j < source.length && /\s/.test(source[j])) j++;
      const prev = out[out.length - 1] ?? "";
      const next = source[j] ?? "";
      if (prev && next && /[A-Za-z0-9_$]/.test(prev) && /[A-Za-z0-9_$]/.test(next)) out += " ";
      i = j;
      continue;
    }
    out += c;
    i++;
  }
  return `${out.trim()}\n`;
}

function regexCanStart(out) {
  const trimmed = out.trimEnd();
  if (trimmed.length === 0) return true;
  const prev = trimmed[trimmed.length - 1];
  if (/[A-Za-z0-9_$)\]]/.test(prev)) {
    const word = trimmed.match(/[A-Za-z]+$/);
    return Boolean(word && /^(return|case|throw|else|in|of|typeof|void|delete|new)$/.test(word[0]));
  }
  return true;
}

rmSync(webDist, { recursive: true, force: true });
mkdirSync(webDist, { recursive: true });

runTsc("tsconfig.web-core.json");

const risky = readFileSync(join(root, "fixtures/demo/risky-bot.yaml"), "utf8");
const fixed = readFileSync(join(root, "fixtures/demo/fixed-bot.yaml"), "utf8");
writeFileSync(
  join(webDist, "demos.js"),
  `export const RISKY_DEMO = ${JSON.stringify(risky)};\nexport const FIXED_DEMO = ${JSON.stringify(fixed)};\n`,
);
writeFileSync(
  join(webDist, "demos.d.ts"),
  "export declare const RISKY_DEMO: string;\nexport declare const FIXED_DEMO: string;\n",
);

cpSync(join(root, "web/app.ts"), join(webDist, "app.ts"));
runTsc("tsconfig.web.json");
rmSync(join(webDist, "app.ts"), { force: true });
rmSync(join(webDist, "demos.d.ts"), { force: true });
for (const name of readdirSync(join(webDist, "core"), { recursive: true })) {
  if (String(name).endsWith(".d.ts")) rmSync(join(webDist, "core", name), { force: true });
}

for (const name of ["index.html", "style.css", "_headers"]) {
  cpSync(join(root, "web", name), join(webDist, name));
}

const assetFiles = ["index.html", "style.css", "app.js", "demos.js"].map((name) => join(webDist, name));
const coreJs = [];
walkJs(join(webDist, "core"), coreJs);
for (const file of [...assetFiles.filter((p) => p.endsWith(".js")), ...coreJs]) {
  writeFileSync(file, minifyJs(readFileSync(file, "utf8")));
}
const chunks = [...assetFiles, ...coreJs].map((p) => readFileSync(p));
const raw = chunks.reduce((n, buf) => n + buf.length, 0);
const gz = gzipSync(Buffer.concat(chunks)).length;
writeFileSync(join(webDist, "bundle-size.json"), `${JSON.stringify({ uncompressedBytes: raw, gzipBytes: gz }, null, 2)}\n`);
console.log(`web-dist: ${raw} bytes uncompressed, ${gz} bytes gzip`);
if (raw > 60 * 1024) console.warn(`warning: uncompressed bundle ${raw} exceeds 60 KiB target`);
if (gz > 20 * 1024) console.warn(`warning: gzip bundle ${gz} exceeds 20 KiB target`);
