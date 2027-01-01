# Security

This tool checks declared agent permissions offline. It makes no network calls and runs no untrusted code from a config file.

## Reporting a vulnerability

Please report security issues privately through GitHub:

https://github.com/Selmeny/agent-permission-checker/security/advisories/new

Do not open a public issue for a vulnerability. Include the affected version, a description, and a minimal reproduction if you have one.

## Scope notes

- Config files are untrusted input. The parser rejects YAML anchors, aliases, merge keys, tags, duplicate keys, prototype keys, and nesting deeper than 20. Input is capped at 256 KiB.
- Terminal output escapes control characters from config strings.
- The web page renders config text with `textContent` only and ships a strict CSP with `connect-src 'none'`.
- Runtime dependencies are intentionally zero.
