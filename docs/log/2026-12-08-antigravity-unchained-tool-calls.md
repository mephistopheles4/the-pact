# Antigravity guard: deny chained `gh-app.mjs` and `poster.mjs` calls

Antigravity sessions with single-command `globalPermissionGrants.allow` regex rules for `gh-app.mjs` and `poster.mjs` were still prompting whenever a session chained multiple calls with `;`, `&&`, or `|` (for example, `Set-Location ...; node .../poster.mjs ...` or chaining `gh-app.mjs gh` commands).

## What changed

- Added an Antigravity-only `antigravity-chained-tool` deny check in `pact/guard/guard.mjs` (`answerCall()`) that triggers when a compound shell command (any `;`, `&&`, `||`, `|`, `&`, subshell, or newline) invokes `node ... gh-app.mjs` or `node ... poster.mjs`, scoped to the active shell mode (`powershell`, `bash`, or both when unknown) and ordered after table denies and identity answers and before table asks. Its reason includes a `NEXT:` line telling the session to run each call as its own unchained command and pass the full scratch path directly to `poster.mjs --post <file>`.
- Updated Antigravity's rendered `Use your pinned GitHub App` bullet in `gate/harness-render.mjs` to say `, each as its own unchained command (no \`;\`, \`&&\`, or \`|\`)`, and qualified `pact/review.md`'s poster folder guidance for Antigravity.
- Documented the UX/prompt-avoidance nudge in `docs/threat-model.md`, rebuilt `builder/scriptorium.html`, and added unit and wrapper end-to-end coverage in `gate/tests/guard.test.mjs` and `gate/tests/harness-render.test.mjs`.

## Record

- Issue: `PACT-246` (Linear, team `PACT`, project `the-pact`) — spec, Design round 1, Test round 1, and status comments.
