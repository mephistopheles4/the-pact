# Strict JSON, the render diff and HTML5 names from packages

PACT-294, from rows 14, 17, 19 and 20 of the PACT-288 scan. Three hand-written pieces of the gate and the poster now use npm packages carried in `pact/deps`. The two copies of `envGlob` are now one.

- **`readStrictJson`** (`gate/shared.mjs`) walks the text with `jsonc-parser`'s `visit`, with comments, trailing commas and empty content refused. The walk keeps the case-folded duplicate-key test and the 64-deep cap; `JSON.parse` still reads the value.
- **The render's diff** (`gate/render-core.mjs`) comes from `diff`'s `structuredPatch`, with up to three lines of context. Its hunks can sit a line differently from the old swap-driven diff (an inserted blank line may land after the notice instead of before it), and every diff still applies to give the configured render.
- **The poster's scan** decodes HTML5's named references with `entities`' `decodeHTMLStrict`, in their own case, as GitHub's renderer reads them. The 16-line table of hidden names is gone. The poster's own decoder still reads numbers and the floor's names: `decodeHTMLStrict` maps `&#128;` to `&#159;` to Windows-1252 characters a reader sees, where the scan needs the C1 control the strip removes.
- **`envGlob`** is `pact/guard/env-glob.mjs`, imported by the guard and the install. It installs with the guard and in the builder kit, and seam A refuses a stage without it when the guard installs.
- **`depsRequire`** (`gate/shared.mjs`) loads a package for the gate: from `pact/deps` in a clone or the install's stage, else from `~/.pact/deps` for the builder kit under `~/.pact/builder/gate/`. With neither, it refuses with a `NEXT:` line, and the builder, the renderer and the poster each pass that on.

Rows 12 (`ajv`) and 18 (`@inquirer/password`) keep the hand-written code. Scriptorium's page inlines the config checks under a CSP that blocks `ajv`'s compiled validators. `signet.mjs`'s 34-line hidden reader stays off a package tree on the live-token path.

## Record

- PACT-294: the spec, Design rounds 1 and 2 (the security pair in round 2), the build record, and the Test record.
- PACT-288: the scan.
