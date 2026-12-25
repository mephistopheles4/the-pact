# The builder kit drops env-glob

PACT-466. The builder kit no longer installs a copy of `pact/guard/env-glob.mts`, which nothing in the kit loads.

- **The next install deletes the kit's copy,** `~/.pact/builder/pact/guard/env-glob.mjs`. The guard's own copy, `~/.pact/guard/env-glob.mjs`, stays.
- **The page's script may no longer import it:** from `pact/guard/` it takes only `github-commands` ([ADR 0218](../adr/0218-the-scriptorium-page-script-is-bundled-with-esbuild-wasm.md)). The page itself is unchanged.

## Record

- PACT-466: the approach, the review round and the Test record.
