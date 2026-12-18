# Argument parsing goes through node:util parseArgs

PACT-289, row 3 of the PACT-288 scan. Nine tools walked their command lines by hand: the install, the cleaner, the poster, the test runner, seam A, signet, linear-app, coverage and the release bootstrap. Each one now reads its words from `node:util` `parseArgs` tokens, in non-strict mode, so every fault is still the tool's own refusal with its own `NEXT:` line. No dependency is added.

- **Node's conventions are adopted** (the lead's decision 122). A valued option takes `--name=value`, and `--` ends the options. No tool defines a short option, so `-x` is refused by each tool's list of the flags it takes.
- **Refusals kept, each for a reason.** A switch given a value is refused, because `--apply=false` would otherwise read as on. signet and linear-app refuse a value that starts with a dash, so no flag is ever swallowed as a secret's reason. The poster refuses a `--post` value starting with `--`, so `--post --dry-run` can't swallow the dry run and post for real. The runner takes `--host-fallback` only as one `=` token, which the athanor hook matches. Each tool keeps its own rules: which flags exist, each once, which go together, and the value checks.
- The scan estimated about 180 lines removed, but the tools' own rules make up most of each parser and they stay. The code changed by about +10 lines net.
- `gate/install-core.mjs` now imports `node:util`, and its header comment says so.
- [ADR 0039](../adr/0039-the-install-is-a-node-bootstrap-and-a-staged-runner.md) is amended in place: the install's command line takes `--name=value` and `--`.

**Rolling back:** revert the merge commit. The installed tools take the old parsers on the next install.

## Record

- PACT-289: the item, its spec document, the lead's decision 122, the status comments and the Test record.
