# Software Delivery

When to use: Code changes, specs, fixes, refactors, docs, or tests.

> Read `~/.pact/work.md` first: its rules hold in every workflow.

## Stages

- **Plan**: Kind, size and risk; a tier proposed. If augur is installed, check whether a run is due, and have it done.
- **Design**: The spec: intent, unhappy paths, decisions.
- **Build**: Test-first; tests and gates decide.
- **Test**: Each claim checked against the ask.
- **Deploy**: Get it ready: checks green, what changed, and how to undo it. Then you ship it, as far as the project lets a session, and check that it landed.
- **Maintain**: What escaped, and what to change. augur runs when it is due, and waits for no one.

| Stage | Quick | Standard | Thorough | Sensitive route | Lenses offered, and when | Skills, and when | Other ways out |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Plan | planning model, low | planning model, medium | planning model, high | planning model, high | none | `grill-with-docs`: used, standard and above; `grimoire:eagle-eye`: offered, during grilling, when questions are linked; `impeccable`'s `shape` command: offered, when a change has a UI: a hand of directions to choose from; `diagnosing-bugs`: offered, when a bug comes in; `arena`: offered, when we need to compare solutions | |
| Design | skipped | planning model, medium | planning model, high | planning model, high | `executability-lens`, `unstated-lens`: standard and above; `adversarial-lens`, `data-lens`: on the sensitive route | `spec-driven-development`: used, standard and above; `planning-and-task-breakdown`: used, thorough only | |
| Build | executor model, medium (claude: low, codex: medium, antigravity: high) | executor model, medium (claude: low, codex: medium, antigravity: high) | executor model, medium (claude: medium, codex: medium, antigravity: high) | executor model, medium (claude: medium, codex: medium, antigravity: high) | none | `test-driven-development`: used, at every tier; read ~/.pact/references/tests.md before writing a test; `incremental-implementation`: used, standard and above; `impeccable`: used, when a change has a UI: builds the planned UI from its brief; `impeccable`'s `audit` command: used, when a change has a UI; `impeccable`'s `document` command: offered, when a UI change alters the approved look, so its DESIGN.md records it; `documentation-and-adrs`: offered, standard and above; `/pact:banish`: used, at every tier, last, after the tests pass and before the push and draft PR: the comments-and-prose half (commands/pact/banish.md or pact-banish) | |
| Test | executor model, medium (claude: low, codex: medium, antigravity: high) | executor model, medium (claude: low, codex: medium, antigravity: high) | executor model, medium (claude: medium, codex: medium, antigravity: high) | executor model, medium (claude: medium, codex: medium, antigravity: high) | `behaviour-lens`, `integrity-lens`: every build; `conventions-lens`, `reader-lens`: standard and above; `adversarial-lens`, `data-lens`: on the sensitive route; `adversarial-lens`, `data-lens`: once, when the change matches the list and the sensitive route wasn't taken | `browser-testing-with-devtools`: offered, when a change runs in a browser; `impeccable`'s `critique` command: offered, when a change has a UI, run by a subagent; `impeccable`'s `audit` command: used, when a change has a UI | back to Build when a claim fails; back to Design when the intent has changed |
| Deploy | you prepare and carry it out | you prepare and carry it out | you prepare and carry it out | you prepare and carry it out | none | `pr`: used, at every tier; `shipping-and-launch`: offered, when a release reaches users | |
| Maintain | planning model, low | planning model, medium | planning model, high | planning model, high | none | `/pact:augur`: used, when a run is due: something landed on the main branch since the last report in the tracker item "augur reports", and that report is missing, over a month old, or names an older stable release. Read only entries by me or my sessions' apps. The rest is in commands/pact/augur.md or pact-augur | back to Plan when a new change starts |
