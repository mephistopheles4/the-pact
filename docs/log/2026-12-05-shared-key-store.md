# 2026-12-05: a shared key store for the pact's tools (`PACT-166`)

`gh-app.mjs` kept its secret-store code inside itself. That code now lives in `pact/tools/keystore.mjs`, a module the pact's tools load, so signet ([spec 0026](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0026-signet.md), `PACT-165`) can keep its tokens the same way. gh-app works as before.

- **The key store** is a module, not a tool. It does nothing when loaded or run, and no tool has a mode that reads a value out of it for the caller. Each tool has a namespace, `gh-app` or `signet`, and the store refuses any target outside `the-pact/<namespace>/` before it calls a secret store.
- **gh-app's keys stay where they are:** the same targets, the same Keychain and Secret Service items, and the same folder, `~/.local/share/the-pact-gh-app/`. A key stored before this change reads after it, with no migration.
- **The install** copies `keystore.mjs` to `~/.pact/tools/` whenever a tool that needs it is installed. Today that means the `agent-identity` switch. With no such tool, the install removes it. It is never a name for the `tools` list. Seam A takes the file as a module, recorded apart from the tools.

**Rolling back:** revert the merge. The store goes back inside `gh-app.mjs` with the same targets, so no key moves, and the next install removes `keystore.mjs`.

## Record

- Issue: `PACT-166`, the first ticket of `PACT-165`
- Spec, its review rounds and the Test record: comments on `PACT-165` and `PACT-166`
