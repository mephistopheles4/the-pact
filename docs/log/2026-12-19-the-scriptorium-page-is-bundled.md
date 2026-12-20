# The Scriptorium page is bundled with esbuild-wasm

PACT-320. `builder/build.mjs` bundles the page's own script with `esbuild-wasm` 0.28.2, now in `pact/deps`, in place of text copying ([ADR 0218](../adr/0218-the-scriptorium-page-script-is-bundled-with-esbuild-wasm.md)).

- **Gate code:** `gate/harness-render.mjs` counts bytes with `TextEncoder`, since the page has no `Buffer`. `readStrictJson` moved from `gate/shared.mjs` to the new `gate/strict-json.mjs` (the lead's decision 428), which the builder kit now carries. Its importers changed with it; what it does is unchanged.
- **New refusals,** each with a `NEXT:` line: a page module that won't bundle, an export, an input from outside the kit's folders, and a data slot that is missing or doubled.
- **An installed kit** needs `esbuild-wasm` in `~/.pact/deps`. The next install puts it there, with `--fetch` if npm's cache lacks it.

## Record

- PACT-320: the spec (revision 4), decision 428's spec change, and the Test record.
