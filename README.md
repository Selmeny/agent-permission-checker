# Agent permission checker

Offline, deterministic linter for AI-agent setups. It reads a declared config (instructions, sources, tools) and flags risky *combinations* of permissions. Zero AI calls, zero network calls, zero runtime dependencies.

This is PR 1: core, CLI, rules, fixtures, and CI. The static web page and full README land in PR 2.

## Run

Requires Node.js 20 or newer.

```bash
npm ci
npm test
node dist/cli.js fixtures/demo/risky-bot.yaml
node dist/cli.js fixtures/demo/fixed-bot.yaml --json
```

```text
node dist/cli.js <file> [--json | --sarif] [--strict] [--verbose] [--color] [--help]
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | No fails. Warnings are allowed. |
| 1 | At least one fail. With `--strict`, any warning also exits 1. |
| 2 | Invalid input, usage error, or a size/depth/limit exceeded. |

## Input

JSON or a restricted YAML subset (`schemaVersion: 1`). See `schema/agent-config.v1.json`.

A `grokbot-like` adapter accepts a documented convenience shape (`name`, `instructions`, `connectors`, `tools`, `approvals`). **The real Grok Bot export format is not confirmed.** v1 expects a hand-written or hand-adapted `agent-config`. The adapter is a convenience only.

## Rules

| ID | Severity | What it flags |
|---|---|---|
| APC001 | fail | Untrusted input with unapproved send |
| APC002 | fail | Secrets readable with unapproved outbound |
| APC003 | fail | Production write/delete/exec without approval |
| APC004 | fail | Lethal trifecta (untrusted input + private data + unapproved outbound) |
| APC005 | warn | Delete without approval |
| APC006 | warn | Exec without approval |
| APC007 | warn | Unapproved egress with no allowlist |
| APC008 | warn | Instructions contain a bypass phrase |
| APC009 | warn | Instructions state no scope markers |
| APC010 | warn | Spend or rate limits disabled |

An egress allowlist does **not** clear APC004. Only removing the outbound channel or requiring human approval breaks the trifecta.

APC008 and APC009 are regex heuristics on instruction text. They are warn-only. Instructions are not a security boundary.

## Licence

MIT. See [LICENSE](LICENSE).
