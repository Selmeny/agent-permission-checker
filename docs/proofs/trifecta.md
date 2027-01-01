# Lethal trifecta never PASSes

Property: any input that the engine accepts and that contains the lethal trifecta, under the engine's own definitions, never receives verdict `PASS`.

The trifecta is present when all three legs hold on the normalised `AgentModel`:

1. **Untrusted input.** At least one source with `trust === "untrusted"` (`untrustedSources` in `src/core/rules/common.ts`).
2. **Private data or secrets.** At least one source or tool with `data` of `private` or `secret`, or at least one tool with the `secrets` capability (`isPrivateData`).
3. **Unapproved outbound.** At least one tool with `send` or `egress` and `approval === "none"` (`outboundTools` + `unapproved`).

An egress allowlist does not clear leg 3. APC004 ignores `egressAllowlist`. Human approval on every outbound tool does break leg 3, matching `src/core/rules/apc004.ts`.

Invalid input that exits 2 is not a `PASS`.

## Approach

A pure abstract model in `test/trifecta-model.mjs` restates the three predicates and verdict aggregation. `test/trifecta-proof.test.mjs` enumerates the finite abstraction, builds real config files, and runs the real engine (`parse`, `validate`, `normalise`, rules, verdict). A CLI subset checks exit codes, including `--strict`.

Abstraction:

| Axis | Values | Count |
|---|---|---|
| Source archetypes | trust × data representatives, including untrusted, private, and secret | 7 |
| Tool archetypes | idle, private data, secret data, secrets cap, open/approved send, open/allowlisted/approved egress, combined legs | 12 |
| Sources per config | 0..2 | `MAX_SOURCES = 2` |
| Tools per config | 0..3 | `MAX_TOOLS = 3` |

That is **107,445** v1 models, of which **57,222** are trifecta cases. `N = 3` tools plus 2 sources is enough to place each leg on a different entity and still keep a colliding extra tool. Adapter enumeration covers 1..3 connectors drawn from 9 collision-oriented names (`gmail` / `Gmail` / `gmail!`, `slack` twice, `vault`, `web`, non-ASCII `邮件` / `送信`), with and without a human-approval map: **1,638** grokbot-like configs.

Named adversarial cases are included separately: Gmail/`gmail!`, slack twice, legs split across colliding names, non-ASCII slugs, and the egress allowlist.

## Why the finite abstraction covers the unbounded case

Each leg is an existential check over the source and tool arrays. Adding a source or a tool can only keep a leg true or make it true. It cannot clear a leg that is already present. APC004 fails exactly when all three legs hold, so the trifecta predicate is monotone in the set of sources and tools.

Verdict aggregation is an any-fail check: `verdict = FAIL` iff any rule status is `fail`. APC004 has severity `fail`. `--strict` can change the exit code from 0 to 1 when warnings exist, and it does not change a `PASS` verdict into something else or a `FAIL` verdict into `PASS`. Therefore, if APC004 fails, the overall verdict is `FAIL`.

If a config with more than 2 sources or more than 3 tools contains the trifecta, some sub-collection of at most 2 sources and 3 tools already contains the three legs (one witness entity per leg, or fewer when one entity carries two legs). The enumerated set includes those witnesses' archetypes. Because extra entities cannot remove a leg, a PASS on the large config would require a PASS on the witness sub-config, which the enumeration rules out, provided normalisation does not drop or merge entities.

Normalisation drop/merge is checked separately:

- v1 validation copies sources and tools; duplicate ids are allowed and do not collapse array entries. The proof re-runs the enumeration with every id set to `dup`.
- The grokbot-like adapter uniquifies colliding slugs (`gmail` / `Gmail` / `gmail!`, repeated `slack`, non-ASCII names that slug to `unnamed`) and keeps one tool per connector or loose tool. The test asserts source and tool counts, and that each of the three legs on an independent adapter interpretation is still present after the real `normalise`.
- Duplicate capabilities are rejected (exit 2) on both paths.
- Adapter defaults are `approval: none` and `environment: prod`. v1 defaults omitted tool `data` to `internal`. Missing v1 `approval` or `environment` is invalid input.

## Assumptions

- The engine definitions in `common.ts`, `apc004.ts`, `engine.ts`, `normalise.ts`, and `validate.ts` are the spec.
- `PASS` means a successful check whose `verdict` is `PASS`. Exit 2 is out of scope except as "not PASS".
- Source trust and data, tool data, capabilities, approval, and `egressAllowlist` are the only attributes APC004 reads. Kind, environment, instructions, and limits do not affect APC004.
- The independent adapter interpreter in the test is a second reading of the same tables and defaults. Named collision cases also assert legs on the model produced by the real `normalise`.

## What is not proven

- Correctness of rules other than APC004, except that any `fail` forces verdict `FAIL`.
- Parser acceptance of every YAML/JSON edge; enumeration uses JSON, and the allowlist case uses YAML.
- That human approval is an effective control in a live agent.
- Runtime enforcement, sandboxing, or instruction-following.
- Completeness of the grokbot-like connector table for names the adapter does not map: those become `kind: other` with no source.
- Configs that exceed size, depth, or schema limits (they exit 2).
- Bit-exact equivalence of the test's adapter interpreter with `normalise.ts` on fields APC004 does not read.
