# A tool's secrets live in the platform's secret store

`signet` and `linear-app` keep their tokens in Credential Manager, the Keychain or a Secret Service, through one module, `pact/tools/keystore.mts`. Each tool has a namespace, and the module refuses a target outside it. On Linux, a folder of files is used only when the owner asks for one with `setup --store file`. How it works today is in [signet](../signet.md) and [linear-app](../linear-app.md).

The agent app's key is not in this store: gh-app-auth keeps it in the platform's keyring ([ADR 0216](0216-agent-identity-comes-from-gh-app-auth.md)).

## Why

- **One module, not a copy per tool,** so each platform's store is handled in one place.
- **The folder sits outside `~/.pact`,** which sessions read as routine.

## What was weighed

- **Writing a file when no Secret Service answers,** without saying so. Not taken: setup refuses.
- **An owner, mode or link check on each read.** Not taken: the threat model puts other local accounts out of scope.
- **An access list per app.** Not taken: it differs per platform, and a Node script has no signed identity.
- **Bridging WSL to Windows Credential Manager.** Not taken: a Linux container can't test it.
- **Running the real keyring tests only in athanor.** Not taken: a run there is never Test evidence. The cost is that CI's Linux job fetches unpinned `apt` packages.

## How this was decided

- **PACT-37 and PACT-166,** by specs [0024](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0024-gh-app-unix-stores.md) and [0026](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0026-signet.md), which the repo no longer holds. The module came out of `gh-app`, the pact's own GitHub helper.
- **2026-12-18.** PACT-287 removed `gh-app` and its namespace.
- **2026-12-23.** PACT-407 rewrote the page to say what holds.
