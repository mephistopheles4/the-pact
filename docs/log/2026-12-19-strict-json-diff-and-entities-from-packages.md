# Strict JSON, the render diff, HTML5 names and the hidden prompt from packages

PACT-294, from rows 14, 17, 18, 19 and 20 of the PACT-288 scan. Four hand-written pieces of the gate, the poster and signet now use npm packages carried in `pact/deps`. The two copies of `envGlob` are now one.

- **`readStrictJson`** (`gate/shared.mjs`) walks the text with `jsonc-parser`'s `visit`, with comments, trailing commas and empty content refused. The walk keeps the case-folded duplicate-key test and the 64-deep cap; `JSON.parse` still reads the value.
- **The render's diff** (`gate/render-core.mjs`) comes from `diff`'s `structuredPatch`, with up to three lines of context. Its hunks can sit a line differently from the old swap-driven diff (an inserted blank line may land after the notice instead of before it), and every diff still applies to give the configured render.
- **The poster's scan** looks HTML5's named references up with `entities`' `decodeHTMLStrict`, in their own case, as GitHub's renderer reads them, and decodes one only when its value holds a character the strip removes. The 16-line table of hidden names is gone. A name whose value shows on the page stays as written: decoded, `&nvgt;`, `&bopf;` or the bracket names could build a tag or a link around a secret in the scan's copy only, which the Test round's data lens found. The poster's own decoder still reads numbers, now with any leading zeros, the floor's names, and a bare `&shy`. `decodeHTMLStrict` maps `&#128;` to `&#159;` to Windows-1252 characters a reader sees, where the scan needs the C1 control the strip removes. The poster loads `entities` before it reads the post.
- **`envGlob`** is `pact/guard/env-glob.mjs`, imported by the guard and the install. It installs with the guard and in the builder kit, and seam A refuses a stage without it when the guard installs.
- **`depsRequire`** (`gate/shared.mjs`) loads a package for the gate: from `pact/deps` in a clone or the install's stage, else from `~/.pact/deps` for the builder kit under `~/.pact/builder/gate/`. With neither, it refuses with a `NEXT:` line, and the builder, the renderer and the poster each pass that on.

- **signet's hidden reader** reads the token through `@inquirer/password`, loaded before setup prints a line, with its mask toggle off and what it renders sent to a sink, so setup's own prompt on stderr is the only one. It reads a stream of signet's own that passes the terminal's input on, so readline turns raw mode on before the first render and before a key is read, Ctrl+D anywhere in the line refuses, and no listener stays on the terminal's input.

Row 12 (`ajv`) keeps the hand-written code: Scriptorium's page inlines the config checks under a CSP that blocks `ajv`'s compiled validators.

## Record

- PACT-294: the spec, Design rounds 1 and 2 (the security pair in round 2), the build record, and the Test record.
- PACT-288: the scan.
