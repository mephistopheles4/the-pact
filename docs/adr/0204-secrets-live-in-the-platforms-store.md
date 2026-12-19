# A tool's secrets live in the platform's secret store

Amended by [ADR 0216](0216-agent-identity-comes-from-gh-app-auth.md) (`PACT-287`, 2026-12-18): `gh-app` and its namespace are gone; gh-app-auth keeps the app's key in the keyring. The store stays for `signet` and `linear-app`.

PACT-37 and PACT-166. This gathers the reasons and the rejected options of specs [0024](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0024-gh-app-unix-stores.md) and [0026](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0026-signet.md), which the repo no longer holds (PACT-269). How it works today is in [Where the key is kept](../agent-identity.md#where-the-key-is-kept).

## Decision

`gh-app`, `signet` and `linear-app` keep their keys and tokens in Credential Manager, the Keychain or a Secret Service, through one module, `keystore.mjs`. Each tool has a namespace and can't name a target outside it. A folder of files is used only when the owner asks for one with `--store file`.

## Why

- **One module, not a copy per tool.** It came out of `gh-app` with that tool's targets, items and folder unchanged, so nobody's key had to move.
- **The folder sits outside `~/.pact`,** which sessions read as routine.

## What was weighed

- **Writing a file when no Secret Service answers,** without saying so. Not taken: setup refuses.
- **An owner, mode or link check on each read.** Not taken: the threat model puts other local accounts out of scope.
- **An access list per app.** Not taken: it differs per platform, and a Node script has no signed identity.
- **Bridging WSL to Windows Credential Manager.** Not taken: a Linux container can't test it.
- **Running the real keyring tests only in athanor.** Not taken: a run there is never Test evidence. The cost is that CI fetches unpinned `apt` packages, after the suite.
