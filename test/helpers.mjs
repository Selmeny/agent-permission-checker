import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export function readFixture(rel) {
  return readFileSync(join(root, rel), "utf8");
}

export function runCli(args, opts = {}) {
  return spawnSync(process.execPath, [join(root, "dist/cli.js"), ...args], {
    encoding: "utf8",
    cwd: root,
    env: { ...process.env, NO_COLOR: "1", ...opts.env },
    timeout: 10_000,
  });
}

export async function loadCore() {
  return import(join(root, "dist/core/index.js"));
}
