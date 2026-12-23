# One source for the GitHub commands the pact teaches

PACT-378, from the first augur run. The `gh` form, Antigravity's `git` form and the poster command were each spelled by hand in the rules text, the guard and the allow rules. When one place changed and another didn't, a correct command was refused or prompted the owner: PACT-215, 246, 309, 369 and 372.

- **`pact/guard/github-commands.mjs`** holds each command once, as text, as the guard matches it, and as the start of an allow rule's pattern. The guard, the install, both renderers and the page builder import it. It imports nothing, and it installs beside the guard and in the builder kit, as `env-glob.mjs` does. Seam A refuses a stage without it when the guard installs.
- **Nothing a session, the guard or an allow rule does changes.** The rendered rules, the grants, Codex's rules file, the guard's table and answers, and the page's text are byte for byte what they were.
- **The guard's no-chaining check** runs over the module's list, with one matcher per command, so a new command without a matcher fails the type check.
- **The page builder** fills `${GH_FORM}` in the renderer's template, and stops on a name it can't fill. The page script may now take `pact/guard/github-commands.mjs`, beside the `env-glob.mjs` that [ADR 0218](../adr/0218-the-scriptorium-page-script-is-bundled-with-esbuild-wasm.md) names.
- **Kept by hand:** the patterns by which an install knows the grants it wrote, since an older install's grants don't change when a form does.
- **Tests.** `guard.test.mjs` runs each command from the text that teaches it, on each harness, against the guard and that harness's allow rule, and chained in Antigravity. `taught-commands.test.mjs` holds each document that spells a command to the module, and the grants to the patterns that recognise them.

## Record

- PACT-378: the spec (revision 3, approved by the lead, decision 1026), its two review rounds, the builder's hand-off, and the Test record.
