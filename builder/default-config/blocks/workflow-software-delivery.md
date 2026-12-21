# Software Delivery

When to use: Code changes, specs, fixes, refactors, docs, or tests.

> Shared rules hold across every workflow: `The moves`, `How much checking`, `Lenses`, `Qualities`, `Cost limits`, and `Guards` in the loaded rules file. Follow `A skill I can't invoke.` and `Skill order.` for every skill below.

## Stages

- **Plan**: Kind, size and risk; a tier proposed.
- **Design**: The spec: intent, unhappy paths, decisions.
- **Build**: Test-first; tests and gates decide.
- **Test**: Each claim checked against the ask.
- **Deploy**: I accept and ship; nothing promotes itself.
- **Maintain**: What escaped, and what to change.

| Stage | Quick | Standard | Thorough | Sensitive route | Lenses offered, and when | Skills, and when | Other ways out |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Plan | planning model, low | planning model, medium | planning model, high | planning model, high | none | `grill-with-docs`: used, standard and above; `grimoire:eagle-eye`: offered, during grilling, when questions are linked; `impeccable`'s `shape` command: offered, when a change has a UI: a hand of directions to choose from; `diagnosing-bugs`: offered, when a bug comes in; `arena`: offered, when we need to compare solutions | |
| Design | skipped | planning model, medium | planning model, high | planning model, high | `executability-lens`, `unstated-lens`: standard and above; `adversarial-lens`, `data-lens`: on the sensitive route | `spec-driven-development`: used, standard and above; `planning-and-task-breakdown`: used, thorough only | |
| Build | executor model, medium | executor model, medium | executor model, medium | executor model, medium | none | `test-driven-development`: used, at every tier; read ~/.pact/references/tests.md before writing a test; `incremental-implementation`: used, standard and above; `impeccable`: used, when a change has a UI: builds the planned UI from its brief; `impeccable`'s `audit` command: used, when a change has a UI; `/pact:banish`: used, at every tier, last, after the tests pass and before the push and draft PR: the comments-and-prose half (commands/pact/banish.md or pact-banish) | |
| Test | executor model, medium | executor model, medium | executor model, medium | executor model, medium | `behaviour-lens`, `integrity-lens`: every build; `conventions-lens`, `reader-lens`: standard and above; `adversarial-lens`, `data-lens`: on the sensitive route; `adversarial-lens`, `data-lens`: once, when the change matches the list and the sensitive route wasn't taken | `browser-testing-with-devtools`: offered, when a change runs in a browser; `impeccable`'s `critique` command: offered, when a change has a UI, run by a subagent; `impeccable`'s `audit` command: used, when a change has a UI | back to Build when a claim fails; back to Design when the intent has changed |
| Deploy | I decide | I decide | I decide | I decide | none | `pr`: used, at every tier; `shipping-and-launch`: offered, when a release reaches users | |
| Maintain | planning model, low | planning model, medium | planning model, high | planning model, high | none | `impeccable`'s `document` command: offered, after a UI change ships, so its DESIGN.md records the approved look; `documentation-and-adrs`: offered, standard and above; `/pact:augur`: offered, after a change ships, for you to type: finds repeated mistake classes and files at most two as Plan items (commands/pact/augur.md or pact-augur) | back to Plan when a new change starts |
