#!/usr/bin/env node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const banned = [
  { re: /\beval\s*\(/, name: "eval(" },
  { re: /\bnew\s+Function\b/, name: "new Function" },
  { re: /\binnerHTML\b/, name: "innerHTML" },
  { re: /\bouterHTML\b/, name: "outerHTML" },
  { re: /\binsertAdjacentHTML\b/, name: "insertAdjacentHTML" },
  { re: /\bdocument\.write\b/, name: "document.write" },
  { re: /\bjavascript\s*:/i, name: "javascript:" },
  { re: /\bsetAttribute\s*\(\s*(['"`])(?:on[\w:-]*|href|src)\1/i, name: "setAttribute on*/href/src" },
];

const skipDirs = new Set(["node_modules", "dist", "web-dist", ".git", "scripts"]);
const exts = new Set([".ts", ".js", ".mjs", ".cjs", ".html"]);

function walk(dir, out) {
  for (const name of readdirSync(dir)) {
    if (skipDirs.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else out.push(p);
  }
}

const files = [];
walk(root, files);

let failed = false;
for (const file of files) {
  const ext = file.slice(file.lastIndexOf("."));
  if (!exts.has(ext)) continue;
  const text = readFileSync(file, "utf8");
  const rel = relative(root, file);
  for (const ban of banned) {
    if (ban.re.test(text)) {
      console.error(`lint: ${rel} contains banned ${ban.name}`);
      failed = true;
    }
  }
}

const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0) {
  console.error("lint: runtime dependencies are not allowed");
  failed = true;
}
if (pkg.optionalDependencies && Object.keys(pkg.optionalDependencies).length > 0) {
  console.error("lint: optional runtime dependencies are not allowed");
  failed = true;
}

if (failed) process.exit(1);
console.log("lint: ok");
