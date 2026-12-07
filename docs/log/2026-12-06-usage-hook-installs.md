# 2026-12-06: the usage hook installs into every harness (`PACT-152`)

The usage hook script (spec 0030, #803, #804) was in the pact, but no setting called it. Now the install wires it into each harness that is in while either usage line is set. That covers tickets T4 and T5 of spec 0030, claims C12 and C13.

- **Its own switch.** Seam A takes `--usage on|off` beside `--compact`, and lists `usage-pause.mjs` only with it on. `statusLine` stays banned in the overlay, except for the pact's own exact snapshot command.
- **Claude Code.** `settings.json` gets the hook on `UserPromptSubmit` and `PostToolUse`, and `statusLine` becomes the snapshot command. That command wraps an owner's own status line command as base64url after `--wrap`: the owner's command runs with the same input and its output shows. Turning usage-pause off, or taking Claude Code out, puts the owner's line back byte for byte. The original is read back from the wrap itself, so there is no wrap file to drift.
- **Codex and Antigravity.** The guard's keyed merge now takes any pact hook by its record key. Codex's `hooks.json` gets `pact-usage` on `UserPromptSubmit` and `PostToolUse`, with its own trust step. Antigravity's `hooks.json` gets a `pact-usage` group on `PreInvocation`. The Antigravity CLI's `settings.json` gets the same wrapped `statusLine`, stacked below the CLI's own line.
- **Write order.** A hooks file that only loses entries, and Claude Code's `settings.json` when the usage hook leaves, are written before the script is deleted, so no entry names a missing script.
- **Docs.** `install.md` has a section, "The usage hook", and a rollback step. `rule-reasons.md` says what the hook adds to the Usage guard.

## Record

- Issue: `PACT-152`. Its spec, the review rounds and the lens reports are comments on it.
- Pull requests: #805 (T4a, T4b), then T4c, stacked on it.
- Notes for the owner, not filed: a 0 to 10 s throttle on the Codex transcript read; no test for a project install or a no-harness install; C2's keyed-merge cases run only for the window's script.
