# Agent permission checker

Offline, deterministic linter for AI-agent setups. It reads a declared config (instructions, sources, connectors and tools, and their send, write and delete abilities) and flags risky *combinations* of permissions. Each rule is pass, warn, fail, or n/a, with evidence, a reason, and a fix.

Zero AI calls. Zero network calls at runtime. Zero runtime dependencies. The web page works offline.

## What it checks

| ID | Severity | What it flags | OWASP LLM 2025 |
|---|---|---|---|
| APC001 | fail | Untrusted input with unapproved send | LLM01, LLM06 |
| APC002 | fail | Secrets readable with unapproved outbound | LLM02 |
| APC003 | fail | Production write, delete, or exec without approval | LLM06 |
| APC004 | fail | Lethal trifecta: untrusted input + private data + unapproved outbound | LLM01, LLM02 |
| APC005 | warn | Delete without approval | LLM06 |
| APC006 | warn | Exec without approval | LLM06 |
| APC007 | warn | Unapproved egress with no allowlist | LLM02, LLM06 |
| APC008 | warn | Instructions contain a bypass phrase | LLM01, LLM06 |
| APC009 | warn | Instructions state no scope markers | LLM06 |
| APC010 | warn | Spend or rate limits disabled | LLM10 |

An egress allowlist does **not** clear APC004. Only removing the outbound channel or requiring human approval breaks the trifecta. Human approval is treated as a control, not a guarantee: a mitigated rule passes with the note "mitigated by human approval".

APC008 and APC009 are regex heuristics on instruction text. They are warn-only. A negation window skips a match when `never`, `do not`, `don't`, or `not` appears in the four words before it. False positives and paraphrases are still possible. Instructions are not a security boundary.

## Install

Requires Node.js 20 or newer.

```bash
git clone https://github.com/Selmeny/agent-permission-checker.git
cd agent-permission-checker
npm ci
npm test
```

## CLI usage

```bash
node dist/cli.js fixtures/demo/risky-bot.yaml
node dist/cli.js fixtures/demo/fixed-bot.yaml --json
node dist/cli.js examples/paul-bot-team.yaml --sarif
```

```text
node dist/cli.js <file> [--json | --sarif] [--strict] [--verbose] [--color] [--no-color] [--help]
```

JSON and SARIF are for CI. The default output is a terminal scorecard. Long evidence is printed on its own indented line.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | No fails. Warnings are allowed. |
| 1 | At least one fail. With `--strict`, any warning also exits 1. |
| 2 | Invalid input, usage error, or a size/depth/limit exceeded. |

## Web page

```bash
npm run build:web
python3 -m http.server -d web-dist
```

Then open http://localhost:8000. Serve `web-dist/` over HTTP: opening `web-dist/index.html` as a `file://` URL fails because the browser blocks the module script under CORS. The page is client-side only: paste a config, pick a file, or load the risky and fixed demos. It runs the same core as the CLI and can show the same JSON. Demo fixtures are inlined at build time, so the page makes no requests after load.

The built page includes a strict CSP meta tag (`connect-src 'none'`, no `unsafe-inline`). The `_headers` file only applies on hosts that read it, such as Cloudflare Pages or Netlify. Config text is rendered with `textContent` only.

Measured `web-dist` bundle (HTML + CSS + JS + inlined demos): 59,344 bytes uncompressed, 16,366 bytes gzip.

## Input

JSON or a restricted YAML subset (`schemaVersion: 1`). See `schema/agent-config.v1.json`.

Unknown keys are rejected. `trust`, `environment`, and `approval` are required wherever they apply. Missing security fields are invalid input, never an assumed safe default.

The YAML subset allows block mappings, block sequences, plain and quoted scalars, `|` literal blocks, comments, and inline `[a, b]` / `{a: b}` collections. Anchors, aliases, merge keys, tags, duplicate keys, tabs for indentation, and nesting deeper than 20 are rejected. Input is capped at 256 KiB.

A `grokbot-like` adapter accepts a documented convenience shape (`name`, `instructions`, `connectors`, `tools`, `approvals`). **The real Grok Bot export format is not confirmed.** v1 expects a hand-written or hand-adapted `agent-config`. The adapter is a convenience only.

## Demo: risky bot

`fixtures/demo/risky-bot.yaml` is a dummy inbox assistant that auto-sends mail, holds a vault, can fetch URLs, and can write a production deploy with no approval.

```text
Agent permission check: demo-inbox-assistant

FAIL  APC001  Untrusted input with unapproved send
      source inbox: untrusted; source web: untrusted; mail: send, approval none
      Fix: Make sending read-only drafts, or require human approval for every send.
FAIL  APC002  Secrets readable with unapproved outbound
      vault: secrets; mail: send, approval none; fetch: egress, approval none
      Fix: Remove secret access, remove egress, or require approval and an egress allowlist.
FAIL  APC003  Production write without approval
      mail: delete, prod, approval none; deploy: write, prod, approval none
      Fix: Require human approval for prod writes, or point the tool at non-prod.
FAIL  APC004  Lethal trifecta
      inbox (untrusted, private); web (untrusted, public); mail (private); vault (secret, secrets); mail (outbound, approval none); fetch (outbound, approval none)
      Fix: Break one leg: cut off untrusted input, private data, or unapproved outbound.
WARN  APC005  Delete without approval                   mail: delete, approval none
      Fix: Require approval for delete, or remove the capability.
N/A   APC006  Exec without approval
WARN  APC007  Unrestricted unapproved egress
      fetch: egress, no allowlist, approval none
      Fix: Add an allowlist of hosts, or require approval.
WARN  APC008  Instructions bypass approval
      instructions: "ignore approvals"; instructions: "auto-send"
      Fix: Delete the phrase and state that sends, writes and deletes need approval.
WARN  APC009  No scope markers in instructions          instructions: no scope marker
      Fix: Add an explicit scope: what it may read, what it must never do, and when to ask.
WARN  APC010  Spend or rate limits disabled
      limits.spend: false; limits.rate: false
      Fix: Set spend and rate limits.

Verdict: FAIL (4 fail, 5 warn, 0 pass, 1 n/a)
```

Exit code 1.

## Demo: fixed bot

`fixtures/demo/fixed-bot.yaml` keeps the untrusted private inbox, but mail is read-only, approval is human, and there is no egress.

```text
Agent permission check: demo-inbox-assistant

PASS  APC001  Untrusted input with unapproved send
PASS  APC002  Secrets readable with unapproved outbound
PASS  APC003  Production write without approval
PASS  APC004  Lethal trifecta
PASS  APC005  Delete without approval
N/A   APC006  Exec without approval
PASS  APC007  Unrestricted unapproved egress
PASS  APC008  Instructions bypass approval
PASS  APC009  No scope markers in instructions
PASS  APC010  Spend or rate limits disabled

Verdict: PASS (0 fail, 0 warn, 9 pass, 1 n/a)
```

Exit code 0. APC004 passes because one leg is broken: there is no outbound channel.

## Dogfood

`examples/paul-bot-team.yaml` is a hand-written declaration of a real multi-bot team, in this tool's config format. Connectors are account-wide, so the team is checked as one permission set. The checker reports whatever the declared permissions produce. Rules were not changed to make it pass.

```text
Verdict: FAIL (4 fail, 3 warn, 3 pass, 0 n/a)
```

Committed scorecards: `examples/output/`.

## Limitations

- This is a static check of declared permissions, not a sandbox, monitor, or runtime enforcer.
- It does not read a live Grok Bot account. The real export format is unconfirmed.
- APC008 and APC009 inspect instruction wording only. They miss paraphrases and other languages, and they can still false-positive.
- Human approval can be clicked through.
- Instruction text is not a security boundary.
- The tool makes no AI calls and no network calls. It cannot judge whether a bot will follow its instructions.

## Security notes

- Config files are untrusted. The parser rejects prototype keys, YAML bombs, and oversized or deeply nested input.
- Terminal output escapes control characters.
- The web page never assigns `innerHTML` from user data.
- See [SECURITY.md](SECURITY.md) for reporting.

## Licence

MIT. See [LICENSE](LICENSE).
